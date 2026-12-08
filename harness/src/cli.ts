#!/usr/bin/env tsx
/**
 * AI search test harness: asks the deployed search service the eval questions
 * and records every run in Langfuse.
 *
 * Usage: pnpm h <command> [options]. See AGENTS.md for the full reference.
 */

import { args, loadEnv } from "./args.ts";

type Command = () => Promise<unknown>;

const commands: Record<string, () => Promise<Command>> = {
  "sync-dataset": async () => (await import("./commands/sync-dataset.ts")).run,
  run: async () => (await import("./commands/run.ts")).run,
  serve: async () => (await import("./commands/serve.ts")).run,
};

function usage() {
  console.error("Usage: pnpm h <command> [options]\n");
  console.error("Commands:");
  console.error("  sync-dataset [--csv <file> [--dataset <name>]]");
  console.error("      Make Langfuse datasets match the CSV files: each one in datasets/, named after the file.");
  console.error("  run [--dataset search-eval] [--questions N --sample] [--top N] [--concurrency N] [--run-name X] [--description X]");
  console.error("      Ask the search service every question in a dataset and record the run in Langfuse.");
  console.error("  serve [--port 8787] [--host 127.0.0.1]");
  console.error("      Webhook for starting runs from the Langfuse UI.");
}

async function main() {
  const command = args[0];
  if (!command || command.startsWith("-") || !(command in commands)) {
    usage();
    process.exit(1);
  }
  loadEnv();
  const run = await commands[command]();
  await run();
}

main().catch((err) => {
  console.error(`FATAL: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
