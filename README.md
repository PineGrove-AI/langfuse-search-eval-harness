# AI search test harness

Tests an AI search service with a set of questions and their expected results, and records every run in Langfuse so you can compare quality over time.

The service must accept `POST {"query": "..."}` and answer with its intent and a ranked list of tables, as described in [harness/README.md](harness/README.md). A question passes when an expected table code lands in the top N.

- `langfuse/` is the platform: a local Langfuse in Docker, where runs are stored and compared.
  - In theory, everything can be done here, directly using the Langfuse UI
- `harness/` is the (optional) CLI
  - The CLI can be used to import questions into Langfuse, and to execute test runs in Langfuse via the command line, which is helpful for AI agents.

## Setup

Requires Docker.

1. Copy `.env.example` to `.env` and set `SEARCH_API_URL` to the service you want to test. If it has a login, fill in `SEARCH_API_USER` and `SEARCH_API_PASSWORD`.
2. Run `docker compose up -d`, which spins up Langfuse at <http://localhost:3100>; log in as `admin@example.com` / `ai-search-tests`.
3. (Optional) Run `./search-eval sync-dataset` to load the questions in `harness/datasets/` into Langfuse.

On Windows, use `.\search-eval.ps1` instead of `./search-eval`.

## Run tests

Tests can be run in two ways; either from the Langfuse UI, or via the CLI.

### Langfuse UI

To start a run from the Langfuse UI, open **Datasets → search-eval → Start Experiment → Custom Experiment** and set the webhook URL to `http://harness-serve/run`.
This allows a langfuse experiment to run a test, using the operations provided by the test harness.

### Test runs from CLI

```bash
./search-eval run --questions 10 --sample   # quick check
./search-eval run                            # all questions
```

Each run prints a report and a link to it in Langfuse. To compare runs, open **Evaluation → Experiments** in Langfuse and select several. Each run records which version of the service it tested.

## Configuration

- `.env`: the search service to test, and its login. See `.env.example` for every setting.
- `config.json`: shared defaults that rarely need changing: the pass criterion and parallelism (`run`), and how to reach the bundled Langfuse.

The local Langfuse has a fixed login and keys. It only listens on this machine, so they aren't secrets.

`./search-eval` picks up changes on its own. For the webhook server, run `docker compose up -d --force-recreate harness-serve`.

## Questions

Each CSV file in `harness/datasets/` is a set of questions, and `./search-eval sync-dataset` makes each one a Langfuse
dataset named after the file: `odense.csv` becomes the dataset `odense`. Run it again after changing a file.
`./search-eval run` uses `search-eval` unless you pass `--dataset <name>`.

`search-eval.csv` holds our questions for Statistics Denmark's tables, in Danish. Replace it, or add your own files
next to it. The format is in [harness/README.md](harness/README.md).

## Testing a PxWeb AI Search install

[PxWeb AI Search](https://github.com/PineGrove-AI/pxweb-ai-search) has no test harness of its own. It can answer this
one at `/search-api/search` on PxWeb's address, so the setup above is all it takes:

1. Turn the route on in the install's folder (`demo-stack/` in the repo, or where you unpacked its release zip): set
   `SEARCH_TEST_ROUTES=true` in its `.env`, then run its setup again, or `docker compose up -d search-api` there. It
   is off by default, and then answers 404.
2. Put this in `.env` here:
   ```bash
   SEARCH_API_URL=http://host.docker.internal:8080/search-api/search
   SEARCH_API_HEALTH_URL=http://host.docker.internal:8080/search-api/health
   SEARCH_API_NAME=pxweb-ai-search
   ```
   `host.docker.internal:8080` is an install on this machine with PxWeb at <http://localhost:8080>; use your own port
   if you changed it (`WEB_PORT` in the install's `.env`). The run names start with `SEARCH_API_NAME`, so give each
   install its own if you test more than one.
3. Start Langfuse, load the questions and run them (`.\search-eval.ps1` on Windows):
   ```bash
   docker compose up -d
   ./search-eval sync-dataset
   ./search-eval run --questions 10 --sample
   ```
   `search-eval.csv` holds the questions for Statistics Denmark's tables; put your own in `harness/datasets/`
   ([Questions](#questions)). Every question calls the install's models, so a full run costs a little.
4. When you're done testing, turn the route off again: set `SEARCH_TEST_ROUTES=false` and run
   `docker compose up -d search-api` in the install's folder.

Even when it's on, the install only answers the route on its own machine and internal network (private addresses such
as `10.x`, `172.16-31.x` and `192.168.x`), and refuses everyone else with 403: PxWebApi limits how many AI searches
each visitor makes, and this route skips that. So run the harness on the install's machine, or on a machine on
the same internal network with the install's internal address, such as `http://10.0.0.5:8080/search-api/search`.

On Linux with Docker Engine rather than Docker Desktop, a container can't reach an install that only listens on
127.0.0.1: set `WEB_BIND` in the install's `.env` to the server's internal address, and use that address here.

## More

- [harness/README.md](harness/README.md): all flags, the config, and how UI-started runs work.
- [langfuse/README.md](langfuse/README.md): stopping, resetting and upgrading Langfuse.

## Licence

Apache License 2.0: [LICENSE](LICENSE) and [NOTICE](NOTICE).

The image is published on a tag such as `v1.2.3` (`.github/workflows/image.yml`), as
`ghcr.io/pinegrove-ai/langfuse-search-eval-harness`. It has no questions: mount a folder with your CSV files at
`/app/datasets`, as `docker-compose.yaml` does.
