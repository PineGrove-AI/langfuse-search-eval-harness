/**
 * `sync-dataset`: make Langfuse datasets match CSV files.
 *
 * Without --csv, every CSV file in datasets/ becomes a dataset named after the file: datasets/odense.csv becomes
 * the dataset "odense". With --csv, only that file, as a dataset named after it or by --dataset.
 *
 * The CSV is the source of truth. Rows are upserted by id, and items whose row
 * was removed from the CSV are archived, so they drop out of later runs while
 * past runs keep their history. Edits made in the Langfuse UI are overwritten.
 */

import { readdirSync, readFileSync } from "node:fs";
import { basename, extname, resolve } from "node:path";
import { ROOT, getArg } from "../args.ts";
import { runPool } from "../evaluate.ts";
import { initLangfuse } from "../langfuse.ts";
import { parseCsv, parseExpectedCodes } from "../search-core.ts";
import type { LangfuseHandle } from "../langfuse.ts";
import type { ItemExpected, ItemInput, ItemMetadata } from "./run.ts";

/** Where the CSV files are: harness/datasets/ in the repo, /app/datasets in the image. */
export const DATASETS_DIR = resolve(ROOT, "datasets");

type Source = { csvPath: string; datasetName: string };

/** The dataset a CSV file becomes: its name without .csv. */
export function datasetNameOf(csvPath: string): string {
  return basename(csvPath, extname(csvPath));
}

/** Every CSV file in a folder, by name. */
export function csvFilesIn(dir: string): string[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  return names
    .filter((name) => !name.startsWith(".") && extname(name).toLowerCase() === ".csv")
    .sort()
    .map((name) => resolve(dir, name));
}

export async function run() {
  const csv = getArg("csv");
  const dataset = getArg("dataset");
  if (dataset && !csv) {
    throw new Error(
      "--dataset needs --csv. Without --csv, every CSV file in datasets/ becomes a dataset named after the file."
    );
  }
  const sources: Source[] = csv
    ? [{ csvPath: resolve(csv), datasetName: dataset ?? datasetNameOf(csv) }]
    : csvFilesIn(DATASETS_DIR).map((csvPath) => ({ csvPath, datasetName: datasetNameOf(csvPath) }));
  if (sources.length === 0) {
    throw new Error(
      `No CSV files in ${DATASETS_DIR}. Add one, such as search-eval.csv, with the columns ` +
        "id,question,expected_1,expected_2,expected_3. Each file becomes a dataset named after it."
    );
  }

  const lf = await initLangfuse();
  try {
    for (const source of sources) await sync(lf, source);
  } finally {
    await lf.shutdown();
  }
}

async function sync(lf: LangfuseHandle, { csvPath, datasetName }: Source) {
  const rows = parseCsv(readFileSync(csvPath, "utf-8"));
  const api = lf.client.api;
  try {
    await api.datasets.get(datasetName);
  } catch {
    await api.datasets.create({
      name: datasetName,
      description: `Search test questions with their expected table codes. Source: ${basename(csvPath)}.`,
    });
    console.log(`Created dataset "${datasetName}".`);
  }

  // Item ids derive from the CSV id, so re-running updates in place.
  const itemId = (csvId: string) => `${datasetName}-${csvId}`;
  await runPool(
    rows,
    6,
    (row) =>
      lf.client.dataset.createItem({
        datasetName,
        id: itemId(row.id),
        input: { question: row.input } satisfies ItemInput,
        expectedOutput: { codes: parseExpectedCodes(row.expected_outputs) } satisfies ItemExpected,
        metadata: { csvId: row.id } satisfies ItemMetadata,
        status: "ACTIVE",
      }),
    (row) => row.id
  );

  const inCsv = new Set(rows.map((r) => itemId(r.id)));
  const stale = [];
  for (let page = 1; ; page++) {
    const res = await api.datasetItems.list({ datasetName, page, limit: 100 });
    stale.push(...res.data.filter((item) => item.status === "ACTIVE" && !inCsv.has(item.id)));
    if (page >= res.meta.totalPages) break;
  }
  for (const item of stale) {
    await lf.client.dataset.createItem({
      datasetName,
      id: item.id,
      input: item.input,
      expectedOutput: item.expectedOutput,
      metadata: item.metadata,
      status: "ARCHIVED",
    });
  }

  console.log(
    `Synced ${rows.length} items into "${datasetName}" at ${lf.publicUrl}` +
      (stale.length ? `; archived ${stale.length} no longer in the CSV (${stale.map((i) => i.id).join(", ")}).` : ".")
  );
}
