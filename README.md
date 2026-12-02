_Updated: 2026-11-22_

# architecture-principles (plugin, v0.1.0)

One plugin, two skills and one command.

| Part | What it is |
|---|---|
| `skills/architecture-principles` | rule lookup and review: `PRINCIPLES.md`, stack profiles (Node.js backend, Next.js, Expo, iOS SwiftUI) |
| `skills/architecture-change` | workflow for changing existing code: assumptions first, check fails first, change record, checker |
| `commands/change-check.md` | `/change-check <id>` runs the checker and explains failures |
| `scripts/change-check.mjs` | stack-independent checker (CHG-01/02/03/06/07/09/10) |

## Requirements
Node (any current version) and git on the machine of the person using the plugin. Without Node the `architecture-principles` lookup still works; `architecture-change` and `/change-check` do not.

## Try it locally
```bash
claude --plugin-dir .
```
Then ask Claude to change something in a project, or run `/change-check <id>`.

## Per-project setup
The plugin ships no stack settings. Each project puts `change-check.config.json` at its repo root (example: `scripts/change-check.config.example.json`): `protectedPaths`, `criteriaGlobs`, `acceptanceDir`, optional `unusedCheck`.

## Tests
```bash
node --test tests/change-check.test.mjs
```

## Known gaps (v0.1.0)
- `skills/architecture-principles` is a copy of the master in `.claude/skills/`. Edit one place only, or add a copy step before release, or they drift.
- `PRINCIPLES.md` does not yet contain the tiers or the `CHG` section; they live in `skills/architecture-change/references/chg-rules-DRAFT.md` until reviewed.
- No hook yet. A Stop hook that runs the checker was left out on purpose: a failing check the agent cannot fix would loop it.
- No `author`, `license` or `repository` in `plugin.json`: not decided. (`notes-mobile/LICENSE` is the Expo template's, not this project's.)
- Published through the marketplace: `/plugin marketplace add nguyenvanphituoc/nvptuoc-marketplace`, then `/plugin install architecture-principles@nvptuoc-marketplace`.
