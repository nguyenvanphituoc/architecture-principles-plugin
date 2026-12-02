---
name: architecture-change
description: Use when the user asks to add, change, fix or refactor something in an EXISTING codebase that follows the architecture principles, or asks to check a change record. Makes the change small and provable - states assumptions first, asks before risky edits, writes a change record, sees a check fail before code exists, then runs the change-check script until it passes. Not for building a new codebase (use codebase-setup) or looking up a rule (use architecture-principles).
---

# Architecture change (CHG)

Rules: [references/chg-rules-DRAFT.md](references/chg-rules-DRAFT.md), section B (`CHG-01` to `CHG-10`). The root rules and stack profiles are in the `architecture-principles` skill. This workflow is a DRAFT: if a CHG rule seems wrong for the task, say so and ask; do not skip it silently.

## 0. Preconditions (check, do not assume)
- Run `node --version`. If Node is missing, stop and tell the user; the checker needs it.
- The project must be a git repository.
- Look for `change-check.config.json` at the repo root. If absent, copy `${CLAUDE_PLUGIN_ROOT}/scripts/change-check.config.example.json` there, then **ask the user** to confirm `protectedPaths` (lockfile, contract, version files for this stack) and `criteriaGlobs`. Do not invent them.
- Find the acceptance criteria file (`AC-xx` codes). If none exists for this change, write the criteria first and show them to the user (`VER-02`).

## 1. Think before coding (`CHG-02`, `CHG-03`)
- Copy `${CLAUDE_PLUGIN_ROOT}/skills/architecture-change/templates/change-record.md` to `artifacts/changes/<change-id>.md`.
- Fill `Criteria`, `Assumptions`, `Not doing` and `Plan` (each step ends with `-> verify: <check>`) **before** editing code.
- If the request has more than one reasonable reading, or an assumption cannot be settled from the repo, list the readings and ask. Stop until answered.
- Stop and ask before: adding a dependency, changing the OpenAPI contract, changing runtime or package-manager versions, changing the machine (global installs), choosing a minimum OS version. Put the answer in `Approvals (CHG-03)`.

## 2. Check first (`CHG-07`)
- Write the check for each criterion and run it. It must fail. Save the run under the acceptance folder and note its run id as `failing run <id>`.
- Bug fix: the check reproduces the bug. Refactor: run the existing checks and note `before run <id>`.

## 3. Smallest change (`CHG-04` to `CHG-06`, `CHG-08`)
- Touch only what the criteria need. No refactor, rename, reformat or comment edit elsewhere. Match the file's existing style.
- Remove only what this change made unused. List pre-existing problems you saw under `Noticed, not touched`; leave them.
- No new port, interface or option with one caller unless the stack profile's active tier requires it.
- List the folders you changed under `Touches`.

## 4. Prove it
- Run the checks again; they must pass. Note `passing run <id>` (or `after run <id>`).
- Run the checker and fix every FAIL until exit code 0:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/change-check.mjs" artifacts/changes/<change-id>.md
```

- Use `--base <git-ref>` when the change spans commits (default compares with `HEAD`).

## 5. Report
Tell the user: the criteria met, the checker output, `INFO CHG-10` files not under `Touches`, and what only a reviewer can judge (`CHG-04` scope, `CHG-05` style, `CHG-08` abstraction). Never claim "done" without the passing run id (`VER-01`). Never edit a criterion, test or baseline to make a check pass (`VER-08`).
