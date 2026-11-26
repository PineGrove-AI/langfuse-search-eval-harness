import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The harness folder: relative paths (datasets, the CSV default) resolve from here. */
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export const args = process.argv.slice(2);

export function getArg(name: string, fallback?: string): string | undefined {
  const flag = name.startsWith("-") ? name : `--${name}`;
  const idx = args.indexOf(flag);
  if (idx !== -1 && args[idx + 1]) return args[idx + 1];
  return fallback;
}

export function hasFlag(name: string): boolean {
  return args.includes(name.startsWith("-") ? name : `--${name}`);
}

// --- .env loading -----------------------------------------------------------

function parseEnvFile(path: string): Record<string, string> {
  const env: Record<string, string> = {};
  let content: string;
  try {
    content = readFileSync(path, "utf-8");
  } catch {
    return env;
  }
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    env[key] = val;
  }
  return env;
}

/**
 * Load the root `.env` when running outside Docker (in a container, compose
 * has already set the variables and the file isn't there). Real environment
 * variables win, so a one-off `KEY=... pnpm h ...` always takes effect.
 */
export function loadEnv(): void {
  for (const [key, val] of Object.entries(parseEnvFile(resolve(ROOT, "..", ".env")))) {
    if (process.env[key] === undefined) process.env[key] = val;
  }
}
