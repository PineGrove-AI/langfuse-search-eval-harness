/**
 * `serve`: a webhook for Langfuse's "Start Experiment → Custom Experiment".
 *
 * Langfuse posts to the URL configured in its UI; this server answers at once
 * (Langfuse only waits ~10s) and runs the experiment in the background, one at
 * a time.
 *
 * Under docker compose this runs as the `harness-serve` service on port 80,
 * reachable only on the compose network at http://harness-serve/run: it
 * publishes no port, so Langfuse is the only thing that can call it. Port 80,
 * because Langfuse refuses webhook URLs on any port but 80 and 443.
 */

import { createServer } from "node:http";
import { getArg } from "../args.ts";
import { createClient } from "../client.ts";
import { loadConfig, type Config } from "../config.ts";
import { initLangfuse, type LangfuseHandle } from "../langfuse.ts";
import { summarize } from "../report.ts";
import { DEFAULT_DATASET, executeRun, type RunConfig } from "./run.ts";

/** Keys a webhook payload may set; anything else is ignored. */
type WebhookConfig = {
  topN?: number;
  questions?: number;
  sample?: boolean;
  runName?: string;
  description?: string;
};

/**
 * Langfuse's payload shape for custom experiments isn't pinned down in its
 * docs, so look for the dataset and the user-editable config in the likely
 * places. The raw body is logged so the real shape is visible.
 */
function parseWebhook(body: Record<string, unknown>): { dataset?: string; datasetId?: string; config: WebhookConfig } {
  let config: unknown = body.payload ?? body.config ?? body.customPayload ?? {};
  if (typeof config === "string") {
    try {
      config = JSON.parse(config);
    } catch {
      config = {};
    }
  }
  const dataset = body.dataset as { name?: string; id?: string } | string | undefined;
  return {
    dataset:
      (body.datasetName as string | undefined) ??
      (typeof dataset === "string" ? dataset : dataset?.name),
    datasetId: (body.datasetId as string | undefined) ?? (typeof dataset === "object" ? dataset?.id : undefined),
    config: config as WebhookConfig,
  };
}

async function resolveDatasetName(lf: LangfuseHandle, name?: string, id?: string): Promise<string> {
  if (name) return name;
  if (id) {
    const list = await lf.client.api.datasets.list({ limit: 100 });
    const match = list.data.find((d) => d.id === id);
    if (match) return match.name;
  }
  return DEFAULT_DATASET;
}

function runConfigFromWebhook(config: Config, dataset: string, c: WebhookConfig): RunConfig {
  return {
    dataset,
    topN: c.topN ?? config.topN,
    concurrency: config.concurrency,
    questions: c.questions,
    sample: c.sample ?? false,
    runName: c.runName,
    description: c.description ?? "Started from the Langfuse UI",
  };
}

export async function run() {
  const config = loadConfig();
  const client = createClient(config);
  const port = parseInt(getArg("port", "8787")!, 10);
  // Loopback by default; the compose service passes --host 0.0.0.0, which
  // stays private because the service publishes no port.
  const host = getArg("host", "127.0.0.1")!;
  // The name Langfuse uses to reach this server, for the printed URL.
  const publicHost = process.env.WEBHOOK_HOST ?? "localhost";
  const lf = await initLangfuse();

  // Runs are queued and executed one at a time; the webhook only enqueues.
  let queue: Promise<unknown> = Promise.resolve();
  let pending = 0;

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (req.method === "GET" && url.pathname === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, target: config.name, pending }));
      return;
    }
    if (req.method !== "POST" || url.pathname !== "/run") {
      res.writeHead(404).end();
      return;
    }
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      let body: Record<string, unknown> = {};
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "body is not JSON" }));
        return;
      }
      console.log(`\n[serve] webhook received: ${raw}`);
      const { dataset, datasetId, config: payload } = parseWebhook(body);

      pending++;
      res.writeHead(202, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ accepted: true, target: config.name, queuedBehind: pending - 1 }));

      queue = queue
        .then(async () => {
          const name = await resolveDatasetName(lf, dataset, datasetId);
          const o = await executeRun(lf, config, client, runConfigFromWebhook(config, name, payload));
          const s = summarize(o.results);
          console.log(`[serve] finished ${o.runName}: ${s.passed}/${s.total} passed${o.url ? ` (${o.url})` : ""}`);
        })
        .catch((err) => console.error(`[serve] run failed: ${err instanceof Error ? err.message : err}`))
        .finally(() => pending--);
    });
  });

  server.listen(port, host, () => {
    console.log(`Listening on http://${host}:${port} for target "${config.name}".`);
    console.log(`Webhook URL for the Langfuse UI:\n  http://${publicHost}${port === 80 ? "" : `:${port}`}/run`);
  });

  const stop = async () => {
    server.close();
    await queue;
    await lf.shutdown();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}
