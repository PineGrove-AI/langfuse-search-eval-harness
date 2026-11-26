# Agent guide

You run tests against the AI search service with `./search-test`, and report the results. See `harness/README.md` for all flags.

## Rules

- Only use `./search-test`. Don't start, stop or reset Langfuse, and never run `docker compose down`. If Langfuse isn't reachable, tell the person and stop.
- Don't edit `.env` or `config.json`. Pass settings as flags instead.
- Only edit `harness/datasets/search-eval.csv` when asked, then run `./search-test sync-dataset`.

## Run tests

```bash
./search-test run --questions 10 --sample   # quick check
./search-test run                            # all questions
```

Always use `--sample` with `--questions`. Include the run name and Langfuse link when you report results.

## Read results

- `absent`: the expected table wasn't among the tables the service returned (up to 10).
- Present but ranked low: a ranking problem.
- A poor `intent_query` points at the intent agent's prompt. A good one with a poor rank points at the search settings or the catalogue.

## Compare fairly

The intent agent varies by about 10 points between identical runs. Treat smaller differences as noise unless several runs agree. The report header and each run's metadata show the service's version and prompt hash, so you can tell when the service itself changed.
