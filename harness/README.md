# harness/ - the CLI

Asks the AI search service each eval question and records each run in Langfuse.

For each question, the harness sends `POST {"query": "..."}` to the service's search endpoint. The service runs its intent agent and searches the table catalogue, then answers with the intent (`query`, `keywords`, and optionally `years`, `breakdowns` and `frequency`) and up to 10 tables, best first. The harness scores where the expected table code lands, and shows and records the whole intent.

It is read-only. Before each run it also reads the service's health endpoint, which says what is running (version, prompt hash, model, search settings), and records that on the run.

Run it from the project root with `./search-eval <command>` (`.\search-eval.ps1` on Windows). That runs the CLI in a container and rebuilds it first, so changes in this folder always take effect.

## Configuration

- `../.env`: the service under test.
  - `SEARCH_API_URL` (required): its search endpoint. The harness runs in a container, so a service on your own machine is at `host.docker.internal`, not `localhost`: for example `http://host.docker.internal:8000/api/search`.
  - `SEARCH_API_HEALTH_URL` (optional): its health endpoint.
  - `SEARCH_API_NAME` (optional): a label for run names; defaults to the URL's host.
  - `SEARCH_API_USER` and `SEARCH_API_PASSWORD` (optional): its login (HTTP basic auth).
  - To use another Langfuse (e.g. Langfuse Cloud), put its `LANGFUSE_BASE_URL`, `LANGFUSE_PUBLIC_URL`, `LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY` here; they override `config.json`.
- `../config.json` (optional): shared settings. Without it, or for what it leaves out, the defaults apply.
  - `run`: the pass criterion (`topN`, default 3) and `concurrency` (default 3).
  - `langfuse`: the addresses (`url` for the harness, default `http://host.docker.internal:3100`; `publicUrl` for links,
    default `http://localhost:3100`) and the bundled Langfuse's fixed key pair. Without a config.json, the keys must
    come from `LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY`.
- `datasets/*.csv`: the questions, as `id,question,expected_1,expected_2,expected_3`. Each file is a dataset named after it. A question passes when any expected code is in the top N.

## Commands

### `sync-dataset`

```bash
./search-eval sync-dataset
```

Makes a Langfuse dataset match each CSV file in `datasets/`, named after the file: `search-eval.csv` becomes
`search-eval`. The CSV is the source of truth: changed rows are updated, new rows added, and removed rows archived (they
drop out of new runs but stay in old runs' history). Edits made in the Langfuse UI are overwritten. Run it after every
change to a CSV.

`--csv <path>` syncs only that file, as a dataset named after it, or `--dataset <name>`. The container sees only
`harness/datasets/`, so the file must be there: `--csv datasets/<file>`.

### `run`

```bash
./search-eval run --questions 10 --sample     # quick check
./search-eval run                              # full dataset
```

Runs the dataset, records it in Langfuse, and prints a report with the run name and its Langfuse link.

| Flag | Meaning |
|---|---|
| `--questions N --sample` | N questions spread evenly across the dataset. Always use `--sample` with `--questions`: the CSV is grouped by topic, so the first N rows are a biased slice. |
| `--top N` | Pass criterion: an expected code in the top N (default from `config.json`). |
| `--concurrency N` | Questions in parallel. Keep it modest: every call hits the live service. |
| `--run-name X`, `--description X` | Label the run. The default name is `<SEARCH_API_NAME>-<service version>-<timestamp>`. |
| `--dataset X` | Run another dataset (default `search-eval`). |

Each question prints like this:

```
[FAIL] 5
  question: ...
  intent_query: ...
  intent_keywords: ...
  intent_years: 2023
  expected: PRIS01
  rank: #4
  found: (none)
  missing: PRIS01
  got: PRIS02, PRIS111, PRIS113, PRIS01, ...
```

`intent_years`, `intent_breakdowns` and `intent_frequency` only show when the service returns them. The output is followed by a summary: pass rate, how many expected codes landed in the top 1/3/5/10 or were absent, and latency. In Langfuse, each run also records the service's version, prompt hash, model and search settings, the harness version, and the scores `pass_rate`, `top1_share`, `absent_share`, `mrr` and `mean_ms`.

### `serve` (runs from the Langfuse UI)

Runs automatically as the `harness-serve` service when you `docker compose up -d`. It is only reachable on the compose network.

To start a run from the UI, open **Datasets → search-eval → Start Experiment → Custom Experiment** in Langfuse, then:
- Set the webhook URL to `http://harness-serve/run`. Only Langfuse can reach it: the service publishes no port.
- Optionally set a default config, for example `{ "questions": 10, "sample": true }`. Accepted keys: `topN`, `questions`, `sample`, `runName`, `description`.

The server replies at once and runs the experiment in the background, one at a time. Follow it with `docker compose logs -f harness-serve`.

After changing `config.json` or `.env`, restart it with `docker compose up -d --force-recreate harness-serve`. After changing the code, use `docker compose up -d --build harness-serve`.

The server logs every request body. Langfuse doesn't document the exact payload, so if a config key doesn't take effect, check that log and adjust `parseWebhook` in `src/commands/serve.ts`.

## Developing without Docker

With Node 24+ and pnpm: `pnpm install`, then `pnpm h <command>`. `.env` is read automatically. Set `LANGFUSE_BASE_URL=http://localhost:3100` in the environment, because `config.json` holds the compose-network address. `pnpm typecheck` checks types.

## Code

```
src/cli.ts                 entry point
src/config.ts              reads .env and config.json
src/client.ts              the only code that knows the service's API; read-only
src/search-core.ts         scoring, CSV parsing (pure)
src/evaluate.ts            one question → result
src/langfuse.ts            Langfuse connection, scores
src/report.ts              the text report
src/commands/              sync-dataset, run, serve
```
