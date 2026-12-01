# Start here

**Catch a required agent check disappearing before it ships.** Run the [LangChain trial](Examples/PythonRegressionGate/#try-it-with-langchain) to see the same account get approved twice. The gate passes the checked run and exits 1 for the run that bypasses verification.

For a public CI example, the [standalone gate demo](https://github.com/Therealdk8890/dpk-gate-demo) asserts both the passing and deliberately failing paths. [GitHub Actions run](https://github.com/Therealdk8890/dpk-gate-demo/actions/runs/35685130719)

For Swift, reproduce a modeled fallback from AI drafting to template prose and see which changes the structural diff misses. [CaseClarity fixture and reproduction command](docs/PROOF_OF_WORK.md#reproduce)
