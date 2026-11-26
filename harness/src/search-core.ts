/**
 * Scoring and the eval CSV. Pure TypeScript: no fetch, no config.
 */

/**
 * 1-based rank of the best-placed expected code, or 0 if none was returned.
 * Codes are compared exactly: a substring test would count XNAN1 as a hit
 * for NAN1, and PPP as a hit for PPP01.
 */
export function rankOfExpected(
  returnedCodes: string[],
  expectedCodes: string[]
): number {
  const ranks = expectedCodes
    .map((code) => returnedCodes.indexOf(code) + 1)
    .filter((rank) => rank > 0);
  return ranks.length ? Math.min(...ranks) : 0;
}

/** A question passes when an expected code lands in the top `topN`. */
export function isHit(rank: number, topN: number): boolean {
  return rank > 0 && rank <= topN;
}

export type RowScore = {
  /** 1-based rank of the best-placed expected code; 0 when none came back. */
  rank: number;
  /** Expected codes that landed within `topN`; empty when the row failed. */
  hits: string[];
  passed: boolean;
};

/** Score one question's results. "Did it pass" is decided here and only here. */
export function scoreCodes(
  returnedCodes: string[],
  expectedCodes: string[],
  topN: number
): RowScore {
  const rank = rankOfExpected(returnedCodes, expectedCodes);
  const passed = isHit(rank, topN);
  return {
    rank,
    passed,
    hits: passed
      ? expectedCodes.filter((code) => returnedCodes.indexOf(code) + 1 === rank)
      : [],
  };
}

// --- Eval CSV -----------------------------------------------------------------

export type EvalRow = {
  id: string;
  input: string;
  /** 1-3 expected table codes (one per CSV column). */
  expected_outputs: string[];
};

export function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;
  for (const ch of line) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === "," && !inQuotes) {
      fields.push(current);
      current = "";
    } else current += ch;
  }
  fields.push(current);
  return fields;
}

export function parseCsv(raw: string): EvalRow[] {
  const lines = raw.trim().split("\n");
  const rows: EvalRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const fields = parseCsvLine(lines[i]);
    if (fields.length >= 3) {
      // Columns: id, question, expected_1, expected_2, expected_3
      const expected_outputs = [fields[2], fields[3], fields[4]]
        .map((s) => s?.trim() ?? "")
        .filter(Boolean);
      rows.push({ id: fields[0].trim(), input: fields[1], expected_outputs });
    }
  }
  return rows;
}

/** Expected codes, with any trailing note in parentheses ("NAN1 (annual)") removed. */
export function parseExpectedCodes(expected: string[]): string[] {
  return expected.map((s) => s.replace(/\s*\(.*?\)\s*$/, "").trim()).filter(Boolean);
}

/**
 * Spread n rows evenly across the file. The CSV is grouped by topic, so
 * taking the first n only ever covers the first few topics.
 */
export function sampleRows<T>(rows: T[], n: number): T[] {
  const count = Math.min(n, rows.length);
  if (count <= 1) return rows.slice(0, count);
  return Array.from(
    { length: count },
    (_, i) => rows[Math.round((i * (rows.length - 1)) / (count - 1))]
  );
}
