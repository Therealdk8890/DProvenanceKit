"""Run the account decision as a LangChain pipeline on one synthetic account."""
import argparse

from dprovenancekit import traced_run
from langchain_core.runnables import RunnableLambda

from agent import decide_account_action, retrieve_account_context, verify_account_status


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--skip-check", action="store_true", help="assume the account is active")
    args = parser.parse_args()

    check = RunnableLambda(verify_account_status)
    if args.skip_check:
        check = RunnableLambda(lambda account: True)

    workflow = check | RunnableLambda(decide_account_action)
    with traced_run(context_id="langchain-account-check"):
        decision = workflow.invoke(retrieve_account_context())

    print(f"Decision: {decision}")


if __name__ == "__main__":
    main()
