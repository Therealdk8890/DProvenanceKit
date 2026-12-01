# Python regression gate in 60 seconds

This example shows the core DProvenanceKit idea on any OS, with Python and no
model or API key: record a known-good agent run, then fail when a later run
skips a step you marked CRITICAL, even though the final answer is unchanged.

```bash
python -m pip install dprovenancekit
sh run_demo.sh
```

What happens:

1. `python agent.py` records a run to `.dprovenance/traces.sqlite`.
2. `dpk record` pins it as the baseline (`.dprovenance/baseline.sqlite`).
3. The same agent runs again and `dpk gate` prints `Regression gate: PASS`.
4. With `DPK_SIMULATE_REGRESSION=1` the agent skips `verify_account_status`,
   still answers `approved`, and `dpk gate` prints
   `REGRESSION / CRITICAL step removed` and exits 1.

The script runs in a temporary directory and exits non-zero if the gate does not
pass the good run or does not block the regressed one.

## Try it with LangChain

From the repository root, use Python 3.11 and an activated virtual environment.
The example uses a real LangChain runnable pipeline with a synthetic active account.
It runs locally without a model or an API key.

```bash
cd Examples/PythonRegressionGate
python -m pip install -r requirements-langchain.txt
sh run_demo.sh --langchain
```

The baseline checks the account status before deciding. The regressed pipeline
assumes the account is active. Both print `Decision: approved`.

| Candidate | Gate output | Gate exit |
|---|---|---|
| Same pipeline as the baseline | `Regression gate: PASS` | 0 |
| Required check bypassed | `REGRESSION / CRITICAL step removed: verify_account_status.start, verify_account_status.end` | 1 |

The shell script succeeds when it observes the expected failure. To see the
raw exit code yourself, or to try it in PowerShell, run the following after
installing the requirements. Use a fresh checkout for this trial because
`dpk record` replaces the baseline in the current directory.

```bash
python langchain_agent.py
dpk record
python langchain_agent.py
dpk gate
python langchain_agent.py --skip-check
dpk gate
```

For a pull request, commit the accepted `.dprovenance/baseline.sqlite` once.
In the [example workflow](github-workflow.example.yml), install
`requirements-langchain.txt` and run `python langchain_agent.py` from the
repository root, with the baseline at `.dprovenance/baseline.sqlite`. Leave
`dpk gate` as the final step so its exit code reaches CI. To try a failing
PR, add `--skip-check` to the agent invocation on a branch.

The check is marked `CRITICAL` in [agent.py](agent.py). Its decorators omit
arguments and results. To see the limit, temporarily change
`decide_account_action` to always return `"manual_review"`, then run the
unmodified pipeline command and gate again. The decision is now wrong for
this input, but the recorded steps still match. An output assertion catches
that error.

## Replay a published tool sequence

In the AssetOpsBench KDD tutorial, Stirrup run `kdd-stirrup-wo-20260810T150503Z`
called `wo__get_workorder`, then `finish`, and answered “Minor in-service problems.”
The saved output in cell `wo-stirrup-print-trajectory` contains the tool names,
arguments, and results. [Source notebook at the pinned revision](https://github.com/ShuxinLin/assetopsbench-kdd-tutorial-2026/blob/6e5206a6a7d9519595e987dfbd598603f0667361/notebook/kdd_tutorial/07_end_to_end_stirrup_workorder_final.ipynb)

[good.json](otlp/good.json) represents those two recorded calls as OpenTelemetry
GenAI spans. We assigned example IDs and times and kept only the tool names
and operation type. In [candidate.json](otlp/candidate.json) we deliberately
removed the lookup and kept the finish call. Copy the files to an empty
directory and run the [four import and gate commands](../../README.md#start-from-existing-traces).

Python 0.10.0 reports `removed: tool_call.start, tool_call.end` and exits 1.
It reports severity `none` because the imported spans have structural priority.
The default gate still fails on removed steps. These fixtures omit arguments,
so looking up a different work order with the same tool would pass this comparison.

## Use it on your own agent

- Decorate your agent's steps with `@traced`, and mark the ones that must never
  silently disappear with `priority=TracePriority.CRITICAL`.
- Wrap one agent invocation in `traced_run(context_id=...)`.
- Run once, `dpk record`, commit `.dprovenance/baseline.sqlite`.
- Add [github-workflow.example.yml](github-workflow.example.yml) to
  `.github/workflows/` so every pull request runs `dpk gate`.

For a sticky pull-request comment with the verdict, see the
[DProvenanceKit regression gate action](https://github.com/marketplace/actions/dprovenancekit-regression-gate).
Framework adapters (LangChain/LangGraph, OpenAI Agents, LlamaIndex, CrewAI) and
OpenTelemetry trace ingestion are documented in the
[Python SDK](https://github.com/Therealdk8890/DProvenanceKitPython).

## Scope

The gate compares the steps your code instruments. A passing gate does not prove
the agent's answer is correct, and a missing event means it was not recorded,
not that it never happened.
