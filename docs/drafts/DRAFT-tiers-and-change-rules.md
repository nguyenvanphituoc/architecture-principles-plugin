_Updated: 2026-11-22_

# DRAFT — rule tiers (A) and change rules `CHG` (B)

Status: **draft for review**. Nothing here is merged into `PRINCIPLES.md`. If accepted, A replaces the "MUST / SHOULD" reading in the preamble and adds a tier column; B becomes a new section 14 "Changing an existing codebase (CHG)".
Basis: the Karpathy guidelines, rules "Simplicity First" (A) and "Surgical Changes" + "Goal-Driven Execution" (B).
Items marked **[TBC]** are my proposal and need your decision.

---

## A. Rule tiers

### A1. Problem
Every rule is MUST or SHOULD regardless of codebase size. A two-screen app pays for ports, three models and container tests. The root file says "start simple" (`IOC-06`, `STK-03`) but gives no way to apply fewer rules.

### A2. Three tiers
- **Core** — always on, every codebase, every stack. Each rule is checked by a command. Small enough to fit in an agent's head.
- **Standard** — on once a module holds real business logic (see A4). MUST rules here are enforced from that moment.
- **Extended** — on only when the project needs it (A4). Until then the rule is "not applicable", not "violated".

Reading rule: a rule's `MUST` / `SHOULD` strength is unchanged. The tier says **whether the rule applies yet**. A rule outside the active tier is skipped without a waiver. A rule inside the active tier can only be skipped through a waiver (A5).

### A3. Proposed assignment

Core (about 35 rules):
- Dependency and structure: `DEP-01` `DEP-02` `DEP-03` `DEP-04` `DEP-05`, `STR-01` `STR-02`, `COM-02`, `COM-05` (frontend and mobile)
- Wiring and domain: `IOC-03` `IOC-04` `IOC-07`, `DOM-01` `DOM-02` `DOM-05` `DOM-06`
- Contract (backend): `API-01` `API-02`
- Quality gate: `STK-01`, `LNT-01` `LNT-02` `LNT-03` `LNT-04` `LNT-05`, `TST-01` `TST-02`
- Environment: `ENV-01` `ENV-02` `ENV-03` `ENV-04` `ENV-05`
- Evidence: `VER-01` `VER-02` `VER-05` `VER-08` `VER-09` `VER-10` `VER-11`, `OBS-05`

Standard:
- `DEP-06`, `STR-03` `STR-04`, `COM-01` `COM-03` `COM-04`
- `IOC-01` `IOC-02` `IOC-05` `IOC-06` `IOC-08` `IOC-09`
- `DOM-03` `DOM-04` `DOM-08` `DOM-09`
- `API-03` `API-04` `API-05`, `UI-01` to `UI-08`
- `STK-02` `STK-03` `STK-04`, `LNT-06`, `TST-04`, `ENV-06`, `ENV-09`
- `VER-03` `VER-04` `VER-06` `VER-07`, `OBS-01` to `OBS-04` `OBS-06`
- `VER-BE-01` to `VER-BE-04`, `VER-WEB-01` to `VER-WEB-05`, `VER-MOB-01` to `VER-MOB-04` `VER-MOB-06`

Extended:
- `DOM-07` (three separate models), `TST-03` (container integration tests)
- `ENV-07` `ENV-08` (Docker per environment, image promotion)
- `VER-12` (separate author and acceptor run), `VER-BE-05` (mid-way failure rollback)
- `VER-UI-01` to `VER-UI-12`, `VER-MOB-05` (OS version matrix), `VER-MOB-07`

Notes on the choices:
- `VER-03` (three channels) is Standard, not Core, because for a read-only screen there is no state to cross-check. `VER-01`, `VER-02`, `VER-08`, `VER-09` stay Core because they are what stops an agent from claiming "done" without proof.
- `UI-05` (design tokens) could be Core for any UI project because hard-coded values are hard to fix later. **[TBC]**
- `DOM-07` moves to Extended because for a CRUD-shaped module the three models are identical copies. Promote it the first time the persistence shape and the API shape diverge.

### A4. Promotion triggers (when a tier switches on)
Declared per module, recorded in the stack profile. Proposal **[TBC — thresholds are guesses]**:
- Core → Standard for a module when **any** is true: it has an invariant that is not a type check; a use case has two or more steps; another module calls it; it writes data.
- Standard → Extended for the codebase when **any** is true: a second platform or release channel is supported; a design source exists; more than one person or agent session edits the module; the app is released to real users.
- Demotion is not automatic. Moving down needs a reviewer.

A `notes` module that only lists and creates notes is Standard (it writes data). Extended stays off until the design source and Android exist, which matches what `SETUP-REPORT` already lists as missing.

### A5. Waiver (skipping a rule that is in the active tier)
One table in the stack profile, section "Exceptions to this file":

| Rule | Module | Reason | Revisit when |
|---|---|---|---|
| `IOC-09` | `notes` | one adapter, fake not yet needed | second adapter or first use-case test |

Rules for waivers:
- A Core rule cannot be waived. If it does not fit, raise it with the user (the root file stays fixed, as `SKILL.md` says).
- Every waiver has a "revisit when" condition, not a date.
- The agent may propose a waiver but only the user approves it (consistent with "stop and ask", AGT).

### A6. Edits this needs in the repository
- `PRINCIPLES.md`: preamble paragraph on tiers; a `Tier` column or `[C]` `[S]` `[E]` tag on each rule; the AGT section builds Core first, then adds Standard and Extended steps only when triggered.
- Section 13 (profile skeleton): add "Active tier per module" and the waiver table.
- Each `stacks/*.md`: the mapping table gets the same tier tag, so a profile can be read top-down for just the active tier.
- `SKILL.md`: one line saying review answers cite tier and name only rules in the active tier.
- `SETUP-REPORT` template: each step lists its tier.

---

## B. Change rules `CHG`

### B1. Problem
The principles cover building a new codebase (AGT) and checking acceptance (VER). They are silent on a small change to existing code: what an agent may touch, what it must say first, and how the diff is judged.

### B2. New section 14 — Changing an existing codebase (CHG)

Each rule says how it is checked. Rules marked *review* cannot be fully automated; they are checked by the acceptor run (`VER-12`) reading the diff, and I mark that honestly.

- **CHG-01 (MUST)** Every change starts from one or more acceptance criteria with `AC-xx` codes (`VER-02`). No criterion, no change.
  Checked by: the change record (CHG-09) names at least one `AC-xx` that exists in the criteria file.
- **CHG-02 (MUST)** Before writing code the agent states, in the change record: its assumptions, the interpretations it considered if the request is ambiguous, and anything it will not do. If an assumption cannot be settled from the repo or the criteria, the agent stops and asks.
  Checked by: the change record has a non-empty "Assumptions" section before the first code commit. *review* for quality.
- **CHG-03 (MUST)** Stop and ask before: adding a dependency, changing the OpenAPI contract, changing runtime or package-manager versions, changing the machine (global installs), choosing a minimum OS version, or resolving a conflict between two rules.
  Checked by: `package.json`, lockfile, `contracts/openapi.yaml`, `.nvmrc` and `app.config.ts` diffs fail the change check unless the record has an approval line.
- **CHG-04 (MUST)** Touch only what the criteria need. No refactor, rename, reformat or comment edit in code the criteria do not require.
  Checked by: formatter and lint run on changed files only; a pure-whitespace or pure-rename hunk in an unrelated file is reported. *review* for the rest.
- **CHG-05 (MUST)** Match the existing style of the file, even when another style is preferred. Style changes are a separate change with their own criteria.
  Checked by: formatter (`LNT-01`) catches layout; naming and structure are *review*.
- **CHG-06 (MUST)** Clean up only what this change made unused: imports, variables, functions, files. Pre-existing dead code is listed in the record under "Noticed, not touched" and left in place.
  Checked by: unused-code check (`LNT-06`) compared with the baseline before the change; new unused items fail.
- **CHG-07 (MUST)** Every behavior change has a check that is seen to fail first and then pass (`VER-09`). A bug fix starts with a check that reproduces the bug. A refactor requires the same checks to pass before and after, unchanged (`VER-08`).
  Checked by: the change record has the failing run id and the passing run id from `artifacts/acceptance/<run-id>/`.
- **CHG-08 (SHOULD)** Do not add an abstraction (port, interface, base class, config option) that has a single caller in this change, unless the active tier requires it (A3). A new layer needs a reason in the record.
  Checked by: *review*; a size report (CHG-10) flags large diffs for this look.
- **CHG-09 (MUST)** Each change leaves a short record, `artifacts/changes/<change-id>.md`, with: criteria (`AC-xx`), assumptions, plan as `step → check`, the failing and passing run ids, "Noticed, not touched", and approvals from CHG-03.
  Checked by: a script reads the file and fails when a section is missing.
- **CHG-10 (SHOULD)** Report the diff size and map every changed file to an `AC-xx` or to the test for one. Files that map to nothing are listed for the reviewer.
  Checked by: script over `git diff --stat` and the record. It reports, it does not block, until the thresholds are agreed **[TBC]**.

### B3. Change record (template for CHG-09)

```
# <change-id> — <one line>
Criteria: AC-xx, AC-yy
Assumptions: ...
Not doing: ...
Plan:
  1. <step> -> verify: <command or check>
  2. <step> -> verify: <command or check>
Evidence: failing run <run-id>, passing run <run-id>
Noticed, not touched: ...
Approvals (CHG-03): <what, by whom, when> or "none needed"
```

### B4. Fit with existing rules
- `VER-08` already forbids weakening a check; CHG-07 applies it to changes.
- `LNT-05` (warnings as errors) must not make an agent edit unrelated files to clear old warnings. CHG-04 and CHG-06 say: warnings that exist before the change are the baseline.
- AGT is unchanged and stays the path for a new codebase. CHG is the path once the sample slice exists.

### B5. Edits this needs in the repository
- `PRINCIPLES.md`: new section 14; the scope table at the top gets a row "CHG: backend, web, mobile".
- `SKILL.md`: add `CHG` to the list of rule groups it can look up.
- New small script in each stack: `change:check` (CHG-01, CHG-03, CHG-06, CHG-09). The Expo profile gets it first, because `notes-mobile` is the worked example.
- Optional new skill `architecture-change`: given a request, it writes the change record, asks the CHG-03 questions, runs the loop, and fills in the evidence.

---

## Open decisions for you
1. Is the Core list in A3 the right size, and should `UI-05` be in it?
2. Are the promotion triggers in A4 acceptable, or do you prefer the tier to be chosen by hand per codebase?
3. Should CHG-10 stay report-only, and who sets the diff-size threshold?
4. Do you want the `change:check` script and the `architecture-change` skill drafted next, starting with Expo?
