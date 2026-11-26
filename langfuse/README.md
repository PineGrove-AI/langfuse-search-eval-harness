# langfuse/ - the platform

A self-hosted Langfuse in Docker. It stores the question dataset, every run with its traces and scores, and is where you browse and compare results. Nothing in here is specific to the harness except one setting: webhooks may call `harness-serve`.

## Files

- `docker-compose.yml`: Langfuse's upstream file, kept verbatim. To upgrade, re-download it from https://github.com/langfuse/langfuse/blob/main/docker-compose.yml.
- `docker-compose.local.yml`: this project's changes. The UI is on port 3100 and MinIO on 9190, both on 127.0.0.1 only. Postgres, Redis, ClickHouse and the worker are not published. It pre-creates an org, a project ("AI search tests") with fixed API keys, and a fixed login, and lets webhooks reach `harness-serve`.

Because it is local only, it uses the upstream file's built-in secrets and fixed credentials. Don't expose it beyond this machine like this: a shared instance needs real secrets.

## Running it

Everything runs from the project root, where `docker-compose.yaml` includes this folder:

```bash
docker compose up -d                                  # start (Langfuse and the harness webhook)
docker compose logs -f langfuse-web langfuse-worker   # follow logs; wait for "Ready"
docker compose down                                   # stop; data is kept in docker volumes
docker compose down -v                                # stop and DELETE all data
```

The UI is at http://localhost:3100. The login is `admin@example.com` / `ai-search-tests`. To use other ports, set `LANGFUSE_PORT` and `MINIO_PORT` in your shell before `docker compose up -d`, and update `langfuse.publicUrl` in `config.json` to match.

After `down -v`, the next `up` re-creates the org, project, keys and login, so the harness keeps working. Run `./search-test sync-dataset` again to restore the questions. Old runs are gone.

## Where things are in the UI

- **Evaluation → Experiments**: every run, with its settings and run scores. Open a run for per-question scores and traces. Select several runs to compare them question by question.
- **Datasets → search-eval**: the questions with their expected codes. **Start Experiment → Custom Experiment** starts a run from here (see `harness/README.md`).

Langfuse v4 stores new data only in its new events tables. The **Tracing** list and a dataset's **Runs** tab still read the old tables, so they stay empty. Use Experiments.
