/**
 * `sync-dataset`: make the Langfuse dataset match the CSV.
 *
 * The CSV is the source of truth. Rows are upserted by id, and items whose row
 * was removed from the CSV are archived, so they drop out of later runs while
 * past runs keep their history. Edits made in the Langfuse UI are overwritten.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { getArg } from "../args.ts";
import { runPool } from "../evaluate.ts";
import { initLangfuse } from "../langfuse.ts";
import { parseCsv, parseExpectedCodes } from "../search-core.ts";
import { DEFAULT_CSV, DEFAULT_DATASET, type ItemExpected, type ItemInput, type ItemMetadata } from "./run.ts";

export async function run() {
  const csvPath = getArg("csv", DEFAULT_CSV)!;
  const datasetName = getArg("dataset", DEFAULT_DATASET)!;
  const rows = parseCsv(readFileSync(resolve(csvPath), "utf-8"));
  const lf = await initLangfuse();
  const api = lf.client.api;
  try {
    try {
      await api.datasets.get(datasetName);
    } catch {
      await api.datasets.create({
        name: datasetName,
        description: `Search test questions with their expected table codes. Source: ${csvPath}.`,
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
  } finally {
    await lf.shutdown();
  }
}
