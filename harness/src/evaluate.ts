import type { Client, SearchIntent, SearchResponse } from "./client.ts";
import { parseExpectedCodes, scoreCodes, type EvalRow } from "./search-core.ts";

export type RowResult = {
  id: string;
  input: string;
  expectedCodes: string[];
  intent: SearchIntent;
  hits: string[];
  missing: string[];
  returned: string[];
  /** 1-based rank of the best-placed expected code, or 0 if absent entirely. */
  rank: number;
  ms: number;
  error?: string;
};

/**
 * A hook around the search call, so a caller can trace it (Langfuse) without
 * the evaluation logic knowing about it. Default: run it as is.
 */
export type SearchWrapper = (question: string, run: () => Promise<SearchResponse>) => Promise<SearchResponse>;

/** Ask the service one question and score its answer. Never throws. */
export async function evaluateQuestion(
  client: Client,
  row: EvalRow,
  topN: number,
  wrap: SearchWrapper = (_q, run) => run()
): Promise<RowResult> {
  const expectedCodes = parseExpectedCodes(row.expected_outputs);
  const t0 = performance.now();
  try {
    const response = await wrap(row.input, () => client.search(row.input));
    const ms = performance.now() - t0;

    // Codes are compared exactly: a substring check would count XNAN1 as a hit for NAN1.
    const returned = response.tables.map((t) => t.code);
    const { rank, hits, passed } = scoreCodes(returned, expectedCodes, topN);

    return {
      id: row.id,
      input: row.input,
      expectedCodes,
      intent: { ...response.intent, query: response.intent?.query ?? "", keywords: response.intent?.keywords ?? [] },
      hits,
      missing: passed ? [] : expectedCodes,
      returned,
      rank,
      ms,
    };
  } catch (err: unknown) {
    return {
      id: row.id,
      input: row.input,
      expectedCodes,
      intent: { query: "", keywords: [] },
      hits: [],
      missing: expectedCodes,
      returned: [],
      rank: 0,
      ms: performance.now() - t0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/** Run `fn` over `items` with at most `concurrency` in flight, preserving order. */
export async function runPool<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, i: number) => Promise<R>,
  label: (item: T) => string = () => ""
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  let done = 0;

  async function worker() {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      results[i] = await fn(items[i], i);
      process.stderr.write(`  [${++done}/${items.length}] ${label(items[i])}...\r`);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  process.stderr.write("\n");
  return results;
}
