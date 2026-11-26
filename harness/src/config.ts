/**
 * The search service under test and its login, from `.env`, plus shared
 * defaults from the repository's root `config.json` (run settings, the
 * Langfuse connection). Compose passes `.env` to the container and mounts
 * `config.json` at `/config.json`.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT } from "./args.ts";

export type Config = {
  /** Short label used in run names and run metadata. */
  name: string;
  /** POST {"query"} here; it answers with the intent and the ranked tables. */
  searchUrl: string;
  /** GET here says which version, prompt and settings are running. Optional. */
  healthUrl?: string;
  /** HTTP basic auth, when the service sits behind a login. */
  login?: { user: string; password: string };
  /** A question passes when an expected code lands within this many results. */
  topN: number;
  /** Questions in parallel. Keep it modest: every call hits the live service. */
  concurrency: number;
};

type ConfigFile = {
  run: { topN: number; concurrency: number };
  langfuse: { url: string; publicUrl?: string; publicKey?: string; secretKey?: string };
};

const CONFIG_PATH = resolve(ROOT, "..", "config.json");

function readConfigFile(): ConfigFile {
  try {
    return JSON.parse(readFileSync(CONFIG_PATH, "utf-8")) as ConfigFile;
  } catch (err) {
    throw new Error(`Could not read ${CONFIG_PATH}: ${err instanceof Error ? err.message : err}`);
  }
}

/** The service under test, with its login, from SEARCH_API_* in the environment (or .env). */
export function loadConfig(): Config {
  const { run } = readConfigFile();
  const env = process.env;
  const searchUrl = env.SEARCH_API_URL;
  if (!searchUrl) throw new Error("SEARCH_API_URL is not set: put the search service's address in .env (see .env.example)");
  let host: string;
  try {
    host = new URL(searchUrl).host;
  } catch {
    throw new Error(`SEARCH_API_URL is not a valid URL: ${searchUrl}`);
  }
  const user = env.SEARCH_API_USER;
  const password = env.SEARCH_API_PASSWORD;
  return {
    name: env.SEARCH_API_NAME || host,
    searchUrl,
    healthUrl: env.SEARCH_API_HEALTH_URL || undefined,
    login: user && password ? { user, password } : undefined,
    topN: run?.topN ?? 3,
    concurrency: run?.concurrency ?? 3,
  };
}

/**
 * Where the harness reaches Langfuse (`url`), where a browser does
 * (`publicUrl`, for printed links), and the project's key pair. The local
 * Langfuse's keys are fixed (langfuse/docker-compose.local.yml), so they live
 * in config.json. LANGFUSE_BASE_URL, LANGFUSE_PUBLIC_URL, LANGFUSE_PUBLIC_KEY
 * and LANGFUSE_SECRET_KEY in the environment (or .env) override them: for
 * running outside Docker, or for another Langfuse such as Langfuse Cloud.
 */
export function langfuseConnection(): { url: string; publicUrl: string; publicKey: string; secretKey: string } {
  const { langfuse } = readConfigFile();
  const env = process.env;
  const trim = (u: string) => u.replace(/\/+$/, "");
  const url = trim(env.LANGFUSE_BASE_URL || langfuse.url);
  const publicKey = env.LANGFUSE_PUBLIC_KEY || langfuse.publicKey;
  const secretKey = env.LANGFUSE_SECRET_KEY || langfuse.secretKey;
  if (!publicKey || !secretKey) throw new Error("config.json is missing langfuse.publicKey or langfuse.secretKey");
  return { url, publicUrl: trim(env.LANGFUSE_PUBLIC_URL || langfuse.publicUrl || url), publicKey, secretKey };
}
