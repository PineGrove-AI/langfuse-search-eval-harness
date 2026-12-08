#!/usr/bin/env tsx
/**
 * AI search test harness: asks the deployed search service the eval questions
 * and records every run in Langfuse.
 *
 * Usage: pnpm h <command> [options]. See AGENTS.md for the full reference.
 */

import { args, loadEnv } from "./args.ts";

type Command = () => Promise<unknown>;

/** A command's options: "value" takes the next argument, "flag" stands alone. */
type Options = Record<string, "value" | "flag">;

const commands: Record<string, { load: () => Promise<Command>; options: Options }> = {
  "sync-dataset": {
    load: async () => (await import("./commands/sync-dataset.ts")).run,
    options: { "--csv": "value", "--dataset": "value" },
  },
  run: {
    load: async () => (await import("./commands/run.ts")).run,
    options: {
      "--dataset": "value",
      "--questions": "value",
      "--sample": "flag",
      "--top": "value",
      "--concurrency": "value",
      "--run-name": "value",
      "--description": "value",
    },
  },
  serve: {
    load: async () => (await import("./commands/serve.ts")).run,
    options: { "--port": "value", "--host": "value" },
  },
};

function usage(out: (line: string) => void) {
  out("Usage: pnpm h <command> [options]\n");
  out("Commands:");
  out("  sync-dataset [--csv <file> [--dataset <name>]]");
  out("      Make Langfuse datasets match the CSV files: each one in datasets/, named after the file.");
  out("  run [--dataset search-eval] [--questions N --sample] [--top N] [--concurrency N] [--run-name X] [--description X]");
  out("      Ask the search service every question in a dataset and record the run in Langfuse.");
  out("  serve [--port 8787] [--host 127.0.0.1]");
  out("      Webhook for starting runs from the Langfuse UI.");
  out("\n--help or -h shows this with any command, and runs nothing.");
}

/** Why the arguments after the command don't fit its options, or undefined when they do. */
function checkOptions(rest: string[], options: Options): string | undefined {
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    const kind = options[arg];
    if (!kind) return arg.startsWith("-") ? `Unknown option ${arg}` : `Unexpected argument ${arg}`;
    if (kind === "value") {
      if (i + 1 >= rest.length || rest[i + 1].startsWith("--")) return `${arg} needs a value`;
      i++;
    }
  }
  return undefined;
}

async function main() {
  const [command, ...rest] = args;
  // Checked before anything else, so `run --help` never starts a run.
  if (args.includes("--help") || args.includes("-h")) {
    usage(console.log);
    process.exit(0);
  }
  if (!command || !(command in commands)) {
    if (command) console.error(`Unknown command ${command}\n`);
    usage(console.error);
    process.exit(1);
  }
  const problem = checkOptions(rest, commands[command].options);
  if (problem) {
    console.error(`${problem}\n`);
    usage(console.error);
    process.exit(1);
  }
  loadEnv();
  const run = await commands[command].load();
  await run();
}

main().catch((err) => {
  console.error(`FATAL: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
