/**
 * `run`: ask the search service every question in the dataset, record it as a
 * Langfuse experiment, and print a text report. `serve` calls `executeRun` too,
 * for runs started from the Langfuse UI.
 */

import { startActiveObservation } from "@langfuse/tracing";
import { getArg, hasFlag } from "../args.ts";
import { createClient, type Client } from "../client.ts";
import { loadConfig, type Config } from "../config.ts";
import { evaluateQuestion, type RowResult, type SearchWrapper } from "../evaluate.ts";
import {
  harnessVersion,
  initLangfuse,
  itemEvaluators,
  runEvaluators,
  type LangfuseHandle,
  type TaskOutput,
} from "../langfuse.ts";
import { printHeader, printTextResults } from "../report.ts";
import { sampleRows, type EvalRow } from "../search-core.ts";

/** The dataset run uses without --dataset: the one sync-dataset makes from datasets/search-eval.csv. */
export const DEFAULT_DATASET = "search-eval";

export type ItemInput = { question: string };
export type ItemExpected = { codes: string[] };
export type ItemMetadata = { csvId?: string };

export type RunConfig = {
  dataset: string;
  topN: number;
  concurrency: number;
  /** Undefined runs the whole dataset. */
  questions?: number;
  sample: boolean;
  runName?: string;
  description?: string;
};

export type RunOutcome = { runName: string; url?: string; results: RowResult[] };

function timestamp(): string {
  return new Date().toISOString().replace(/[:]/g, "").replace(/\.\d+Z$/, "Z");
}

export async function executeRun(
  lf: LangfuseHandle,
  config: Config,
  client: Client,
  cfg: RunConfig
): Promise<RunOutcome> {
  const dataset = await lf.client.dataset.get(cfg.dataset);
  // Archived items are questions removed from the CSV. Keep CSV order, so
  // --questions/--sample pick the same rows every time.
  const all = dataset.items
    .filter((item) => item.status === "ACTIVE")
    .sort(
      (a, b) =>
        Number((a.metadata as ItemMetadata)?.csvId ?? 0) - Number((b.metadata as ItemMetadata)?.csvId ?? 0)
    );
  const n = cfg.questions ?? all.length;
  const items = cfg.sample ? sampleRows(all, n) : all.slice(0, n);

  // What the service says is running, so runs show which version they measured.
  const about = await client.about();
  const runName = cfg.runName ?? `${config.name}-${about.version ?? "unknown"}-${timestamp()}`;

  printHeader(config, about, [
    `  questions: ${items.length}/${all.length} from dataset "${cfg.dataset}"${cfg.sample ? " (evenly sampled)" : ""}`,
    `  pass if an expected code is in the top ${cfg.topN}`,
    `  langfuse: ${lf.publicUrl}`,
  ]);

  const wrap: SearchWrapper = (question, run) =>
    startActiveObservation(
      "search",
      async (span) => {
        span.update({ input: { query: question } });
        const out = await run();
        span.update({ output: out });
        return out;
      },
      { asType: "chain" }
    );

  process.stderr.write(`Running as "${runName}"...\n`);
  const byItem = new Map<string, RowResult>();
  let done = 0;
  // Langfuse can fail during or after the run, for example a slow one timing
  // out on the final flush. The results are kept here regardless, so they are
  // printed first and the Langfuse error is reported after them.
  let langfuseError: unknown;
  const result = await lf.client.experiment.run({
    name: cfg.dataset,
    runName,
    description: cfg.description,
    data: items,
    maxConcurrency: cfg.concurrency,
    metadata: {
      target: config.name,
      searchUrl: config.searchUrl,
      // The service's own account of what is running: version, prompt hash, model, search settings.
      ...Object.fromEntries(
        Object.entries(about).map(([k, v]) => [`service.${k}`, typeof v === "object" ? JSON.stringify(v) : v])
      ),
      topN: cfg.topN,
      questions: items.length,
      harness: harnessVersion(),
    },
    task: async (item): Promise<TaskOutput> => {
      const input = item.input as ItemInput;
      const meta = (item.metadata ?? {}) as ItemMetadata;
      const row: EvalRow = {
        id: meta.csvId ?? "?",
        input: input.question,
        expected_outputs: (item.expectedOutput as ItemExpected | undefined)?.codes ?? [],
      };
      const r = await evaluateQuestion(client, row, cfg.topN, wrap);
      byItem.set(input.question, r);
      process.stderr.write(`  [${++done}/${items.length}] ${row.id}...\r`);
      return {
        codes: r.returned,
        intent: { query: r.intentQuery, keywords: r.keywords },
        rank: r.rank,
        passed: r.hits.length > 0,
        ms: Math.round(r.ms),
        ...(r.error ? { error: r.error } : {}),
      };
    },
    evaluators: itemEvaluators(cfg.topN),
    runEvaluators: runEvaluators(),
  }).catch((err) => {
    langfuseError = err;
    return undefined;
  });
  process.stderr.write("\n");
  await lf.flush().catch((err) => {
    langfuseError ??= err;
  });

  const results = items
    .map((item) => byItem.get((item.input as ItemInput).question))
    .filter((r): r is RowResult => !!r);
  if (results.length || !langfuseError) printTextResults(results);
  const url = result?.experimentUrl && lf.link(result.experimentUrl);
  console.log(`  langfuse run: ${runName}${url ? `\n  url: ${url}` : ""}`);
  if (langfuseError) {
    const message = langfuseError instanceof Error ? langfuseError.message : String(langfuseError);
    throw new Error(
      `Langfuse failed: ${message}. ` +
        (results.length
          ? `The results above are kept (${results.length} of ${items.length} questions), but run "${runName}" in Langfuse may lack traces or scores.`
          : "No results to show."),
      { cause: langfuseError }
    );
  }
  return { runName, url, results };
}

export async function run() {
  const config = loadConfig();
  const client = createClient(config);
  const lf = await initLangfuse();
  const int = (name: string) => (getArg(name) ? parseInt(getArg(name)!, 10) : undefined);
  try {
    await executeRun(lf, config, client, {
      dataset: getArg("dataset", DEFAULT_DATASET)!,
      topN: int("top") ?? config.topN,
      concurrency: Math.max(1, int("concurrency") ?? config.concurrency),
      questions: int("questions"),
      sample: hasFlag("sample"),
      runName: getArg("run-name"),
      description: getArg("description"),
    });
  } catch (err) {
    // Report the run's own error, not a second one from shutting down a Langfuse that already failed.
    await lf.shutdown().catch(() => {});
    throw err;
  }
  await lf.shutdown();
}
