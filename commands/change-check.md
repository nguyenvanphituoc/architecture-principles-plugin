---
description: Run the CHG change checker on a change record and explain each failure
argument-hint: <change-id or path to record> [--base <git-ref>]
---
Run the change checker for $ARGUMENTS.

1. If the argument is a bare id, the record is `artifacts/changes/<id>.md`. If it is missing, say so and offer to start one with the `architecture-change` skill; do not create it silently.
2. Run: `node "${CLAUDE_PLUGIN_ROOT}/scripts/change-check.mjs" <record> [--base <ref>]`
3. Show the output as a short list. For each `FAIL`, say which rule it is and the one edit that fixes it. Do not edit criteria, tests or baselines to make it pass.
4. `SKIP` and `INFO` lines are not failures; say what each means (for example `CHG-06` is skipped until the stack configures `unusedCheck`).
