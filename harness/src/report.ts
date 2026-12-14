import type { Config } from "./config.ts";
import type { RowResult } from "./evaluate.ts";

export function printHeader(config: Config, about: Record<string, unknown>, lines: string[]) {
  console.log(`# AI Search Test Report`);
  console.log(`  target: ${config.name}`);
  console.log(`  search api: ${config.searchUrl}`);
  for (const [key, value] of Object.entries(about)) {
    console.log(`  service ${key}: ${typeof value === "object" ? JSON.stringify(value) : value}`);
  }
  for (const line of lines) console.log(line);
  console.log(`  date: ${new Date().toISOString()}`);
}

export type Summary = { total: number; passed: number };

export function summarize(results: RowResult[]): Summary {
  return { total: results.length, passed: results.filter((r) => r.hits.length > 0).length };
}

export function printTextResults(results: RowResult[]) {
  console.log();
  for (const r of results) {
    const status = r.error ? "ERROR" : r.hits.length > 0 ? "PASS" : "FAIL";
    console.log(`[${status}] ${r.id}`);
    console.log(`  question: ${r.input}`);
    console.log(`  intent_query: ${r.intent.query}`);
    console.log(`  intent_keywords: ${r.intent.keywords.join(", ") || "(none)"}`);
    if (r.intent.years) console.log(`  intent_years: ${r.intent.years.join(", ") || "(none)"}`);
    if (r.intent.breakdowns) console.log(`  intent_breakdowns: ${r.intent.breakdowns.join(", ") || "(none)"}`);
    if (r.intent.frequency !== undefined) console.log(`  intent_frequency: ${r.intent.frequency ?? "(none)"}`);
    console.log(`  expected: ${r.expectedCodes.join(", ")}`);
    console.log(`  rank: ${r.rank > 0 ? `#${r.rank}` : `not in the ${r.returned.length || "?"} returned`}`);
    console.log(`  found: ${r.hits.join(", ") || "(none)"}`);
    if (r.missing.length) {
      console.log(`  missing: ${r.missing.join(", ")}`);
      console.log(`  got: ${r.returned.join(", ") || "(nothing)"}`);
    }
    if (r.error) console.log(`  error: ${r.error}`);
    console.log();
  }

  const total = results.length;
  const passed = results.filter((r) => r.hits.length > 0).length;
  const pct = (arr: number[], p: number) =>
    arr.length ? arr.slice().sort((a, b) => a - b)[Math.min(arr.length - 1, Math.floor((arr.length * p) / 100))] : 0;
  const ms = results.filter((r) => !r.error).map((r) => r.ms);
  const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  const errors = results.filter((r) => r.error).length;

  console.log(`### Summary`);
  console.log(`  total: ${total}`);
  console.log(`  passed: ${passed} (${((passed / total) * 100).toFixed(1)}%)`);
  console.log(`  failed: ${total - passed} (${(((total - passed) / total) * 100).toFixed(1)}%)${errors ? `, of which ${errors} errors` : ""}`);
  const ranked = results.filter((r) => r.rank > 0).map((r) => r.rank);
  const atOrBefore = (n: number) => ranked.filter((r) => r <= n).length;
  const share = (n: number) => `${n} (${((n / total) * 100).toFixed(1)}%)`;
  console.log(
    `  rank of expected: top1 ${share(atOrBefore(1))}, top3 ${share(atOrBefore(3))}, top5 ${share(atOrBefore(5))}, top10 ${share(atOrBefore(10))}, absent ${share(total - ranked.length)}`
  );
  if (ranked.length)
    console.log(`  mean rank when present: ${(ranked.reduce((a, b) => a + b, 0) / ranked.length).toFixed(1)}`);
  console.log(`  latency: mean ${mean(ms).toFixed(0)}ms, p50 ${pct(ms, 50).toFixed(0)}ms, p95 ${pct(ms, 95).toFixed(0)}ms`);
}
