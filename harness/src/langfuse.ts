/**
 * Langfuse plumbing: client + OpenTelemetry setup, and the scores a run records.
 */

import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { LangfuseClient, type Evaluator, type RunEvaluator } from "@langfuse/client";
import { LangfuseSpanProcessor } from "@langfuse/otel";
import { NodeSDK } from "@opentelemetry/sdk-node";
import { ROOT } from "./args.ts";
import { langfuseConnection } from "./config.ts";
import type { SearchIntent } from "./client.ts";

export type LangfuseHandle = {
  client: LangfuseClient;
  /** Where people open Langfuse in a browser. */
  publicUrl: string;
  /** Rewrite a link the SDK built from the API address into one a browser can open. */
  link: (url: string) => string;
  /** Deliver buffered spans; call after each run when the process stays alive. */
  flush: () => Promise<void>;
  shutdown: () => Promise<void>;
};

/**
 * Connect to Langfuse. The connection is the whole contract with the platform:
 * its addresses (the browser may reach it at a different address than the
 * harness does) and the project's key pair, all in config.json's `langfuse`.
 */
export async function initLangfuse(): Promise<LangfuseHandle> {
  const { url: baseUrl, publicUrl, publicKey, secretKey } = langfuseConnection();
  try {
    const res = await fetch(`${baseUrl}/api/public/health`);
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  } catch (err) {
    throw new Error(
      `Langfuse is not reachable at ${baseUrl} (${err instanceof Error ? err.message : err}). Is it running? See langfuse/README.md.`
    );
  }

  // The SDK's 5 s default drops spans and score batches on a busy or slow
  // Langfuse. LANGFUSE_TIMEOUT (seconds) still overrides this.
  const timeout = process.env.LANGFUSE_TIMEOUT ? undefined : 30;
  const processor = new LangfuseSpanProcessor({ publicKey, secretKey, baseUrl, timeout });
  const sdk = new NodeSDK({ spanProcessors: [processor] });
  sdk.start();

  const client = new LangfuseClient({ publicKey, secretKey, baseUrl, timeout });

  // Spans go out through the OTel processor, scores through the client's own
  // batch queue; both must be flushed or the tail of a run is silently lost.
  return {
    client,
    publicUrl,
    link: (url) => (url.startsWith(baseUrl) ? publicUrl + url.slice(baseUrl.length) : url),
    flush: async () => {
      await Promise.all([processor.forceFlush(), client.flush()]);
    },
    shutdown: async () => {
      await client.shutdown();
      await sdk.shutdown();
    },
  };
}

/**
 * Hash of the harness code and dependencies, recorded on every run. It is
 * computed from the files rather than from git, because the harness runs in a
 * container without the repository's history.
 */
export function harnessVersion(): string {
  const hash = createHash("sha256");
  const files = [
    ...readdirSync(resolve(ROOT, "src"), { recursive: true, encoding: "utf-8" })
      .filter((f) => f.endsWith(".ts"))
      .map((f) => join("src", f)),
    "package.json",
    "pnpm-lock.yaml",
  ].sort();
  for (const f of files) hash.update(f).update(readFileSync(resolve(ROOT, f)));
  return hash.digest("hex").slice(0, 12);
}

// --- Scores -----------------------------------------------------------------

/** What the experiment task returns; stored as the trace output. */
export type TaskOutput = {
  codes: string[];
  intent: SearchIntent;
  rank: number;
  passed: boolean;
  ms: number;
  error?: string;
};

export function itemEvaluators(topN: number): Evaluator[] {
  return [
    async ({ output }) => {
      const o = output as TaskOutput;
      return [
        { name: `pass@${topN}`, value: o.passed ? 1 : 0, dataType: "NUMERIC" },
        {
          name: "rank",
          value: o.rank,
          dataType: "NUMERIC",
          comment: o.rank ? `expected code at #${o.rank}` : "absent from results",
        },
        { name: "reciprocal_rank", value: o.rank ? 1 / o.rank : 0, dataType: "NUMERIC" },
        { name: "absent", value: o.rank ? 0 : 1, dataType: "NUMERIC" },
      ];
    },
  ];
}

export function runEvaluators(): RunEvaluator[] {
  return [
    async ({ itemResults }) => {
      const outs = itemResults.map((r) => r.output as TaskOutput).filter(Boolean);
      const n = outs.length || 1;
      const ok = outs.filter((o) => !o.error);
      const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
      return [
        { name: "pass_rate", value: outs.filter((o) => o.passed).length / n, dataType: "NUMERIC" },
        { name: "top1_share", value: outs.filter((o) => o.rank === 1).length / n, dataType: "NUMERIC" },
        { name: "absent_share", value: outs.filter((o) => o.rank === 0).length / n, dataType: "NUMERIC" },
        { name: "mrr", value: mean(outs.map((o) => (o.rank ? 1 / o.rank : 0))), dataType: "NUMERIC" },
        { name: "mean_ms", value: mean(ok.map((o) => o.ms)), dataType: "NUMERIC" },
        { name: "errors", value: outs.length - ok.length, dataType: "NUMERIC" },
      ];
    },
  ];
}
