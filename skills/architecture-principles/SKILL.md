---
name: architecture-principles
description: Repository of architecture principle rules (clean architecture, dependency rule, DI, parsers, OpenAPI, atomic design, lint, environments, acceptance of agent-generated artifacts) and the existing stack profiles — Node.js backend, Next.js web, Expo mobile, iOS SwiftUI. Read this skill when you need to look up a rule by code (DEP-01, IOC-03, VER-UI-04, …), ask which tool a stack uses to implement a rule, check whether code / a design follows the principles, or need the list of stacks that already have a profile. The stack-research skill (researching a new stack) and the codebase-setup skill (building a codebase from a profile) read from this repository; use this skill directly for lookup and review questions that belong to neither.
---

# Principle rules and stack profile repository

This skill is a **document repository**, with no workflow of its own. It is the only place that holds the master copy of the files below;
`stack-research` and `codebase-setup` read from it and (in stack-research's case) write into it, so no other copy exists to drift out of sync.

## What is in the repository

Paths are relative to this skill's directory.

| File | Use when |
|---|---|
| `references/PRINCIPLES.md` | the root rules, independent of any stack: coded rules, the `VER-*` acceptance items, the `AGT` codebase build sequence, the skeleton of a stack profile |
| `references/RESEARCHING.md` | the process for researching a new stack (inputs, sources and `RES-*` trust levels, the question list, tool selection criteria) |
| `references/stacks/backend-nodejs.md` | Node.js backend: Fastify, Zod, Drizzle, PostgreSQL |
| `references/stacks/web-nextjs.md` | Next.js App Router web, Playwright |
| `references/stacks/mobile-expo.md` | React Native + Expo mobile, Maestro |
| `references/stacks/mobile-ios-swiftui.md` | native iOS SwiftUI, XCUITest |
| `references/stacks/research/<stack>.md` | research notes and verification labels for each profile (absent if the profile was written before the process existed) |

The list of profiles may have changed: list `references/stacks/` instead of trusting the table above.

## How to use it

- **Look up a rule by code**: find the code in `references/PRINCIPLES.md`, then find it in the profile of the stack you are working on to see what implements it.
- **Review code or a design**: read `PRINCIPLES.md` and the stack's profile; name each deviation together with its rule code. A MUST rule is more severe than a SHOULD rule.
- **Need to build a new codebase** → use the `codebase-setup` skill. **Need a profile for a stack that does not exist yet** → use the `stack-research` skill.

## Conventions when editing the repository

- `PRINCIPLES.md` is fixed: a new stack adapts to it, not the other way round. If a change is proposed, raise it with the user; do not edit it yourself.
- Profiles do not record version numbers (unless the user asks); they say in which file versions are pinned.
- Keep the relative links between files working: profiles live in `references/stacks/` and point back to `../PRINCIPLES.md`.
