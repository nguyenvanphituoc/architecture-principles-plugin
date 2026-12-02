# Principle Rules — by technical stack

The root document describes **how the parts of an application communicate with each other**.
It is independent of any language or framework. Each stack (Node.js, Next.js, Expo, ...) has its own
file (stack profile) that maps the rules here to concrete tools.

Scope of this phase:

- Each stack is **an independent codebase**, installable, runnable, and acceptance-testable on its own.
- Combining multiple stacks into one project (monolith, monorepo, coordinated runs) is **out of scope**.
- Stacks know each other only through a **contract** (an OpenAPI file), not through shared source code.

Which rules apply to which stack:

| Rule group | Backend | Web | Mobile |
|---|---|---|---|
| DEP, STR, COM, IOC, DOM, STK, LNT, TST, ENV, OBS, VER (general), AGT | yes | yes | yes |
| API, VER-BE | yes | — | — |
| UI | — | yes | yes |
| VER-UI | — | yes | yes |
| VER-WEB | — | yes | — |
| VER-MOB | — | — | yes |

How to read:

- **MUST** — mandatory, and must be checked automatically (lint, type check, test, CI).
- **SHOULD** — the default; doing otherwise requires recording the reason in the stack profile.
- Each rule has a code (for example `DEP-01`) so that stack profiles and code review can cite it.
- When a stack profile conflicts with this file, **this file wins**.

---

## 0. Overall model

```
                 ┌──────────────────────────────────────────────┐
                 │  main / composition root (factory, DI)       │  knows everything, nobody knows it
                 └──────────────────────────────────────────────┘
   ┌──────────────────┐                              ┌──────────────────────┐
   │  presentation    │                              │  infrastructure      │
   │  (inbound)       │                              │  (outbound)          │
   │  HTTP, UI, CLI,  │                              │  DB, cache, queue,   │
   │  job consumer    │                              │  3rd-party SDK, file │
   └────────┬─────────┘                              └──────────┬───────────┘
            │ calls use case                implements port     │
            ▼                                                   ▼
        ┌───────────────────────────────────────────────────────────┐
        │  application — use case + port (interface)                │
        └─────────────────────────────┬─────────────────────────────┘
                                      ▼
        ┌───────────────────────────────────────────────────────────┐
        │  domain — entity, value object, domain service, error     │
        └───────────────────────────────────────────────────────────┘
```

| Layer | Contains | May import | Must not know about |
|---|---|---|---|
| `domain` | entity, value object, domain service, domain event, domain error | only itself and the language's standard library | framework, DB, HTTP, env, system time |
| `application` | use case, port (interface), input/output DTOs of the use case | `domain` | how a port is implemented, the transport protocol |
| `infrastructure` | adapters implementing ports: repository, API client, mailer, queue | `application`, `domain` | `presentation` |
| `presentation` | controller, route, resolver, UI component, view model | `application` (and `domain` types if read-only) | `infrastructure` |
| `main` | initialization, wiring, reading config, startup | everything | — |

---

## 1. Dependency rule (DEP)

- **DEP-01 (MUST)** Source code dependencies point inward only:
  `presentation → application → domain` and `infrastructure → application → domain`.
  There is no reverse direction and there are no cycles.
- **DEP-02 (MUST)** `presentation` and `infrastructure` do not import each other. They only meet at `main`.
- **DEP-03 (MUST)** `domain` does not import any third-party package that does I/O or is tied to a framework.
  Pure computation libraries (for example decimal number handling) are allowed if recorded in the stack profile.
- **DEP-04 (MUST)** The dependency rule is enforced by tooling, not just by convention:
  an import-boundary lint (boundaries / dependency graph check) runs in pre-commit and CI.
  A rule without a checking tool is considered nonexistent.
- **DEP-05 (MUST)** Data crossing a layer boundary is a plain structure (DTO / value). Do not pass
  ORM entities, framework request objects, or SDK responses into `application` or `domain`.
- **DEP-06 (SHOULD)** Each layer / module is exposed to the outside through a single public entry point (`index`, barrel, `__init__`).
  Deep imports into another module's internal files are blocked by lint.

## 2. Directory structure (STR)

- **STR-01 (MUST)** Within a codebase, split by **business module first, layer second**:

  ```
  src/
    modules/
      <module>/
        domain/
        application/
        infrastructure/
        presentation/
        index             # public API of the module
    shared/               # shared kernel: Result, base error, common ports (Clock, Logger)
    main/                 # composition root, config, bootstrap
  contracts/              # backend: the published OpenAPI file; web / mobile: a copy of the spec + the generated client
  ```

- **STR-02 (MUST)** Layer directory names are identical across every module and every stack, so that agents and lint use the same set of rules.
- **STR-03 (MUST)** `shared/` contains only what genuinely belongs to no business module. Do not turn `shared/` into a place for shared business logic; such logic belongs to one module and is called through that module's public API.
- **STR-04 (SHOULD)** Tests live next to the code they check; end-to-end tests live in a separate directory of the app.

## 3. Communication between parts (COM)

| From → To | Communication | Contract |
|---|---|---|
| presentation → application | call a use case function | the use case's input/output DTOs |
| application → domain | direct call to entity / domain service | domain types |
| application → infrastructure | through a port, with the implementation injected | interface owned by `application` |
| module A → module B (same process) | B's public API, or a domain event | types exported from B's `index` |
| web / mobile → backend | HTTP per OpenAPI | client generated from the OpenAPI file published by the backend |
| backend → third-party service | adapter behind a port | port named after behavior |

- **COM-01 (MUST)** A module does not read / write another module's data tables. If it needs data, it calls that module's public API.
- **COM-02 (MUST)** There are no circular dependencies between modules. If A and B need each other: extract the shared part, or use a domain event (A emits, B listens).
- **COM-03 (SHOULD)** Call synchronously when the caller needs the result immediately; use an event when only a notification that "something happened" is needed. Name events in the past tense (`OrderPlaced`).
- **COM-04 (MUST)** The transaction boundary is decided by `application` (the unit of work is a port). `domain` and `presentation` do not open transactions.
- **COM-05 (MUST)** Frontend and mobile do not hand-write request / response types. Types and the client are generated from the contract (see `API-02`).

## 4. Interface, Inversion of Control, Dependency Injection (IOC)

- **IOC-01 (MUST)** A port is defined by **the consumer** (placed in `application`), not by the implementer.
- **IOC-02 (MUST)** A port describes **business behavior**, not technology:
  `PaymentGateway.charge()`, `FileStorage.put()` — not `StripeClient`, `S3Service`.
  A port's signature contains no SDK, ORM, or framework types.
- **IOC-03 (MUST)** Dependencies are passed in through the constructor (or function parameters). Forbidden: `new`-ing an adapter
  inside a use case, global singletons, service locator (`container.get()` outside `main`).
- **IOC-04 (MUST)** There is only **one composition root** (`main/`) per codebase. It is the only place that knows which concrete class implements which port.
- **IOC-05 (MUST)** When an object needs many dependencies or needs construction rules (selection by environment, lifecycle,
  ordering), use a **factory** placed in `main/`. Each module has one factory that builds all of the module's use cases from external dependencies.
- **IOC-06 (SHOULD)** Start with a hand-written factory (pure DI). Use a DI container only when the amount of wiring makes the factory hard to read;
  if one is used, the container's decorators / tokens must not appear in `domain`.
- **IOC-07 (MUST)** Non-deterministic things are also ports: time (`Clock`), ID generation (`IdGenerator`), random numbers, logger.
  `domain` and `application` do not directly call `Date.now()`, `uuid()`, `console`.
- **IOC-08 (SHOULD)** Lifecycles are declared explicitly in the factory: singleton (connection pool, client), per-request (unit of work, user context), transient.
- **IOC-09 (SHOULD)** Each port has an in-memory fake used for tests and for running locally without external services.

## 5. Domain and business layer (DOM)

- **DOM-01 (MUST)** All business rules live in `domain` (invariants of one entity) or `application` (orchestration of multiple steps).
  Controllers, UI components, and repositories contain no business rules.
- **DOM-02 (MUST)** **Parse, don't validate**: data from outside (HTTP body, query, env, DB row, third-party response, message)
  has type `unknown` until it passes through a parser at the boundary. After the parser, internal code trusts the type and does not re-check.
- **DOM-03 (MUST)** The schema is the single source of types at the boundary: static types are inferred from the schema, not declared in parallel.
- **DOM-04 (MUST)** Business concepts have their own types (value object / branded type): `Email`, `Money`, `UserId` — do not use bare `string`, `number`.
  Invalid states must be unrepresentable (use discriminated unions instead of multiple boolean flags).
- **DOM-05 (MUST)** Enable the strictest type-checking mode of the language. Escape-hatch types (`any`, unchecked casts) are forbidden outside adapters, and at an adapter a parser must follow immediately.
- **DOM-06 (MUST)** Business errors are typed values (`Result` or a domain error class with a code). `domain` does not know HTTP codes.
  Converting a domain error into a status code / displayed message happens in `presentation`.
- **DOM-07 (MUST)** Three separate models, with mappers at the boundary: **domain entity** ≠ **persistence model** ≠ **API DTO**.
- **DOM-08 (SHOULD)** One use case = one user intent = one file, one public function (`execute`). A use case does not call another use case; shared parts are pushed down into a domain service.
- **DOM-09 (SHOULD)** Money, time, units of measure: do not use floating-point numbers for money; store time in UTC and convert time zones only in `presentation`.

## 6. Presentation layer by stack strength (API, UI)

### Backend — contract-first

- **API-01 (MUST)** Every endpoint is in the OpenAPI spec. The spec and the code must not drift apart: either the spec is generated from the route schemas, or the code is generated from the spec — pick one direction and CI checks for drift.
- **API-02 (MUST)** The backend publishes the spec as a versioned file (`contracts/openapi.yaml`). This is the only thing other stacks receive from the backend.
  Web / mobile keep a copy of that file and generate the client + types from it; after the spec is updated, a breaking change must make the build fail.
- **API-03 (MUST)** A controller does only four things: parse input → call one use case → convert the result to a DTO → convert errors to status codes.
- **API-04 (MUST)** One uniform error format across the entire API (RFC 9457 Problem Details recommended) with stable error codes that clients can branch on.
- **API-05 (SHOULD)** Authentication, coarse-grained authorization, rate limiting, and request logging are middleware in `presentation`; business-level authorization rules live in the use case.

### Frontend / mobile — atomic design

- **UI-01 (MUST)** Components are tiered: `atoms → molecules → organisms → templates → pages`. A lower tier does not import a higher tier.
- **UI-02 (MUST)** `atoms` and `molecules` are purely presentational: they receive props and emit events; they do not call APIs, do not read global stores, and contain no business rules.
- **UI-03 (MUST)** Fetching data and connecting to use cases happens only in `pages` / containers (or hooks belonging to `application`). `organisms` receive data through props or through hooks passed in.
- **UI-04 (MUST)** Frontend also follows the dependency rule in section 1: API calls live in `infrastructure` (using the client generated from the contract), behind a port; components do not call `fetch` directly.
- **UI-05 (MUST)** Design values (color, spacing, font size) come from design tokens; no hard-coded values in components.
- **UI-06 (SHOULD)** Distinguish three kinds of state: server state (query cache), UI state (local), and session state (global, minimal). Do not copy server state into a global store.
- **UI-07 (SHOULD)** The `domain` and `application` of web / mobile do not call platform-specific display APIs (DOM, device APIs); those sit behind ports, implemented in `infrastructure`.
- **UI-08 (SHOULD)** Each atom / molecule has a story or a standalone example so it can be viewed without running the whole application.

## 7. Choosing framework and stack (STK)

- **STK-01 (MUST)** Each stack has a stack profile recording: language + version, framework, package manager, test tools, lint tools, and a table mapping each rule in this file to concrete tools / directories.
- **STK-02 (MUST)** The framework is a detail of `presentation` / `infrastructure` / `main`. If the framework forces a directory structure (for example file-based routing), that directory is treated as `presentation` and contains only thin glue that calls into modules.
- **STK-03 (SHOULD)** Selection criteria: strong static typing support, an ecosystem that generates / reads OpenAPI, hot reload, an active community, and existing team experience. Record the reason for the choice in a short paragraph in the stack profile.
- **STK-04 (SHOULD)** Framework and major library versions are pinned; a major version upgrade is a separate change, not bundled with a feature.

## 8. Automated code quality (LNT)

- **LNT-01 (MUST)** Separate three concerns: **formatter** (presentation style, no debate), **linter** (logic errors + architecture boundaries), **type check**. The formatter and linter do not overlap in rules.
- **LNT-02 (MUST)** Configuration for the formatter, linter, type check, and commitlint is placed at the codebase root, one file per tool; no configuration scattered in subdirectories.
- **LNT-03 (MUST)** Git hooks: `pre-commit` runs format + lint on staged files; `commit-msg` runs commitlint per Conventional Commits (`type(scope): subject`, scope is the module name).
- **LNT-04 (MUST)** CI runs exactly the commands the local machine runs (`lint`, `typecheck`, `test`, `build`) and is the merge-blocking gate. Local hooks are only for fast feedback, not the sole barrier.
- **LNT-05 (MUST)** There is an `.editorconfig` at the repo root. Lint warnings are treated as errors in CI.
- **LNT-06 (SHOULD)** Add checks: unused dependencies / import cycles, scanning for committed secrets, OpenAPI spec validation.

## 9. Testing by layer (TST)

- **TST-01 (MUST)** `domain`: pure unit tests, no mocks, no I/O.
- **TST-02 (MUST)** `application`: test use cases with the in-memory fakes of ports (`IOC-09`).
- **TST-03 (MUST)** `infrastructure`: integration tests with real services running in containers (DB, cache). Each adapter must pass the same contract test suite as its fake.
- **TST-04 (SHOULD)** `presentation`: API tests per the spec; component tests at molecule / organism level; a small number of end-to-end tests for the main flows.

## 10. Environment and configuration (ENV)

- **ENV-01 (MUST)** The runtime and package manager versions are pinned in the repo (a version file for the version manager + a field declaring the package manager + a committed lockfile).
  No globally installed tools; every command runs through the project's scripts.
- **ENV-02 (MUST)** Dependencies are installed locally per project (`node_modules`, virtualenv, bundle path inside the project directory). CI installs in strict lockfile-enforcing mode.
- **ENV-03 (MUST)** Configuration comes from environment variables, parsed with a schema **once at startup** in `main/`; if missing or invalid, stop immediately with a clear message.
  Only `main/` reads env; other layers receive typed config via injection.
- **ENV-04 (MUST)** There is a `.env.example` listing all variables with dummy values. Secrets are never committed.
- **ENV-05 (MUST)** One command to run the entire local environment, and one command per task: `dev`, `lint`, `typecheck`, `test`, `build`. Command names are identical across every stack.
- **ENV-06 (MUST)** Each stack's `dev` command has hot reload: editing source code makes the change appear without a manual restart.
  Stacks that depend on the backend (web, mobile) can run `dev` without the backend source code: pointing to a backend address via an environment variable,
  or to a mock server built from the OpenAPI file.
- **ENV-07 (MUST)** Docker is separated by environment:
  - `local`: bind mount the source into the container for hot reload; the dependency directory sits in its own volume so it is not hidden by the source; background services (DB, cache, queue) run via compose.
  - `staging` / `production`: multi-stage image, no source mounted, no dev tools included, runs as a non-root user.
- **ENV-08 (MUST)** The same image is promoted through the environments; differences between environments live only in environment variables. Background service versions locally match production.
- **ENV-09 (SHOULD)** Database migrations are versioned, live in the repo, and run with one command; sample data (seed) for local is separate from migrations.

## 11. Acceptance of agent-generated artifacts (VER)

Section 9 (TST) is about tests that live in the code. This section is about **acceptance**: proving that the built artifact
(a running server, a web page, a mobile installer) does what is required, using evidence observable from the outside.

### General principles

- **VER-01 (MUST)** No evidence, not done. An agent may report "complete" for a criterion only when it has evidence
  collected from the running artifact. A criterion that cannot be checked must be explicitly marked "not accepted" with the reason.
- **VER-02 (MUST)** Acceptance criteria are written **before generating code**, in Given / When / Then form, each criterion with a code and
  mapped to at least one check that can be run by command.
- **VER-03 (MUST)** Cross-check three observation channels for every behavior that writes data:
  **returned result** (response / screen) + **state** (database, storage, queue) + **log**.
  One channel being correct while the other two have not been examined is not a pass.
- **VER-04 (MUST)** Also check what **must not happen**: no unexpected error-level logs, no data changes outside
  the tables / records the criterion names, no unexpected failed requests or console errors.
- **VER-05 (MUST)** Every check runs from the command line, needs no GUI, needs no human operator; returns exit code
  0 / non-0 and outputs machine-readable results (JSON or JUnit XML).
- **VER-06 (MUST)** Acceptance runs on the **built artifact** in the way closest to production achievable locally
  (production image, web build, `.apk` / `.app` file), not on a dev server. Only things outside the stack being accepted (the backend for web / mobile, third-party services)
  may be replaced by fakes, and the fakes must be built from the contract.
- **VER-07 (MUST)** The acceptance environment is isolated and resettable: one command returns the database to a known seed state.
  Each run starts from that state; checks do not depend on execution order.
- **VER-08 (MUST)** An agent must not weaken a check to make it pass: no editing criteria, no deleting / skipping tests, no loosening
  assertions, no adding retries to mask flakiness. If a criterion needs to change, stop and ask.
- **VER-09 (MUST)** A new check must be seen to **fail first** before the implementation code exists (or fail when the behavior is deliberately
  broken), to prove that it genuinely checks what it needs to check.
- **VER-10 (MUST)** Wait on conditions (element appears, request completes, log line appears), not on fixed time.
- **VER-11 (MUST)** Evidence is stored in `artifacts/acceptance/<run-id>/` (not committed) and summarized in a report:

  | Criterion | Check (command) | Result | Evidence |
  |---|---|---|---|
  | `AC-03` | `…` | pass / fail / not accepted | file path |

- **VER-12 (SHOULD)** The code author and the acceptor are two separate runs (a different agent or a different session);
  the acceptor receives only the criteria and the artifact, not the code author's explanation.

### Designing for acceptability (OBS)

These rules apply to application code, because without them cross-checking is impossible.

- **OBS-01 (MUST)** Structured logs (JSON, one event per line) with stable fields: time, level, event name,
  module, `requestId`. The logger is a port (`IOC-07`).
- **OBS-02 (MUST)** Each request carries a `requestId` (received from a header or generated), returned in the response and present
  in every log line and every outbound call of that request. Web / mobile send the `requestId` with each API call.
- **OBS-03 (MUST)** Each use case writes a log event at start, on success, and on failure (with the domain error code).
  Logs contain no secrets or personal data.
- **OBS-04 (MUST)** There is a liveness / readiness check endpoint, so the acceptance command knows when the artifact has finished starting (`VER-10`).
- **OBS-05 (MUST)** Interactive UI elements have stable identifiers for testing (role + accessible name, or `testID`);
  do not select elements by CSS class or position.
- **OBS-06 (SHOULD)** There are shortcuts to bring the application to a state that needs checking without operating through many screens:
  scenario-based seed commands, logging in with a test account, deep links on mobile. These shortcuts are disabled in production.

### Backend

- **VER-BE-01 (MUST)** Check the API over real HTTP against the running server; cross-check status codes, body, and headers against the OpenAPI spec (`API-01`).
- **VER-BE-02 (MUST)** Check database changes with direct queries (not through the application's own API): snapshot the state of the
  relevant tables before and after, compare with the expected change — which records were added / modified / deleted, each column's value, and
  **other tables unchanged** (`VER-04`).
- **VER-BE-03 (MUST)** Cross-check logs by the `requestId` of the request just sent: all expected events present in the correct order,
  no error-level events, calls out to external services (via a recording fake) the right number of times with the right content.
- **VER-BE-04 (MUST)** Each endpoint that writes data is checked for at least: the happy path, invalid input (rejected by the parser, database
  unchanged), no permission, and repeated calls (no duplicate record if the requirement is idempotent).
- **VER-BE-05 (SHOULD)** A mid-way failure leaves no half-finished data: make a port fail, then check that the transaction was rolled back (`COM-04`).

### UI — web and mobile (VER-UI)

Flow acceptance only proves the application **does the right thing**; this group proves it **looks right**.

- **VER-UI-01 (MUST)** Each screen has a designated **design source** (a design frame exported as an image, or an approved layout description when
  there is no design), declared in a mapping file `screen + state → design source`. With no source, record "UI not accepted"; never assume a pass.
- **VER-UI-02 (MUST)** Capture screenshots from the built artifact for **each screen × each state** (loading, empty, with data, error, and
  specific states such as disabled, pressed, typing, input validation error) **× each screen size** in the stack profile.
- **VER-UI-03 (MUST)** Screenshots must be repeatable: fixed data from the seed / mock server, motion effects disabled, time and status bar fixed,
  fonts fixed, blinking cursor hidden. Two consecutive captures with unchanged code must produce identical images.
- **VER-UI-04 (MUST)** Two comparisons, both mandatory:
  - **Against the design**: the agent opens the screenshot and the design image and compares them against a fixed checklist — layout and element order, spacing,
    typography, color, icons, text content — and records each deviation in the report.
  - **Against the baseline** (the image approved in a previous run): automatic pixel comparison with a threshold recorded in the stack profile; exceeding the threshold is a failure
    and the diff image must be saved as evidence.
- **VER-UI-05 (MUST)** Baseline images are committed and **only a reviewer may update them**. An agent does not overwrite baselines to pass (`VER-08`);
  when a UI change is intentional, the agent submits the new image + diff image and waits for approval.
- **VER-UI-06 (MUST)** Check layout with structured data (element tree + coordinates), not just by eye: no element overflows the screen
  or is clipped, no interactive elements overlap, no unintended horizontal scroll, text is not truncated in a way that loses meaning.
- **VER-UI-07 (MUST)** Check with extreme content: very long text, very short text, empty lists and very long lists, large numbers,
  images that fail to load, and the longest language the product supports.
- **VER-UI-08 (MUST)** Displayed values match the design tokens (`UI-05`): color, font size, and spacing measured on the artifact are within the token set.
  Values outside the token set are a failure.
- **VER-UI-09 (MUST)** Accessibility is part of UI acceptance: text / background contrast meets WCAG AA, every interactive
  element has an accessible name, touch targets are large enough per platform guidelines, focus order is sensible.
- **VER-UI-10 (MUST)** Check the display modes the product supports: light / dark, enlarged system font size, landscape orientation (if allowed).
  Unsupported modes must be stated explicitly in the stack profile.
- **VER-UI-11 (MUST)** Shared components (atoms, molecules) are captured and compared to baselines individually, with all their variants and states (`UI-08`),
  so that rendering defects are caught at the component level before they reach the screen.
- **VER-UI-12 (SHOULD)** The party viewing the images for acceptance is a run separate from the code author (`VER-12`), receiving only the screenshots, the design images, and the comparison checklist.

### Web

- **VER-WEB-01 (MUST)** Check user flows with a real browser driven from the command line in headless mode
  (for example Playwright CLI), on the production build of the web app, connected to a mock server built from the OpenAPI file (or the real backend if the stack profile specifies).
- **VER-WEB-02 (MUST)** Evidence for each flow: screenshots at key steps, trace recording, console log, list of network requests.
  Unexpected console errors and failed requests make the check fail.
- **VER-WEB-03 (MUST)** For actions that write data, the web "state" channel is the **outgoing requests**: cross-check the method, path,
  body, and `requestId` of each recorded request against the OpenAPI file and the criterion; correct count, no duplicate sends.
  Checking the backend's database and logs belongs to the backend stack's acceptance.
- **VER-WEB-04 (MUST)** Check all screen states: loading, empty, with data, error; and the screen sizes
  listed in the stack profile.
- **VER-WEB-05 (MUST)** Accept the UI per `VER-UI-*` using that same automated browser: capture screenshots and compare to baselines, read computed
  style and element coordinates for `VER-UI-06` / `VER-UI-08`, run the automated accessibility checks for `VER-UI-09`,
  on every browser the stack profile lists.

### Mobile

- **VER-MOB-01 (MUST)** Check on the built installer, installed into an emulator / simulator (or a real device) from the command line:
  Android via `adb`; iOS via `xcrun simctl` for simulators and `xcrun devicectl` for real devices.
- **VER-MOB-02 (MUST)** Each platform has four command-line operations, recorded in the stack profile: install and launch the app (including launching
  via deep link), get the UI element tree or a screenshot, collect the app's logs, clear app data to reset.
- **VER-MOB-03 (MUST)** Evidence for each flow: screenshots at key steps, device log filtered by the app, and no
  crashes / uncaught JavaScript errors in the log.
- **VER-MOB-04 (MUST)** Requests the app sends are recorded and cross-checked as in `VER-WEB-03`; data stored on the device (local storage, secure store) is also checked before and after.
- **VER-MOB-05 (MUST)** Check on both Android and iOS, with the lowest supported OS version and the latest version,
  plus mobile-specific cases: network loss, sending the app to the background and reopening it, permission denial.
- **VER-MOB-07 (MUST)** Accept the UI per `VER-UI-*` on both platforms, plus mobile-specific parts: content is not covered by the notch,
  rounded corners, or system navigation bars (safe area); the keyboard opening does not cover the field being typed in or the submit button.
- **VER-MOB-06 (SHOULD)** Use a UI scripting tool (for example Maestro) layered on the commands in `VER-MOB-02` so that scripts
  are written once and run on both platforms.

## 12. Agent workflow when building a codebase (AGT)

Order of execution — a step starts only when the previous step passes its check:

1. Read this file and the stack profile of the stack being built.
2. Pin the runtime + package manager versions, create the directory structure (`ENV-01`, `STR-01`).
3. Install the formatter, linter, type check, git hooks, commitlint (`LNT-*`), **together with the import-boundary rule** (`DEP-04`).
4. Create the layer skeleton for a sample module + `shared/` + `main/` with factories (`IOC-*`).
5. Create the config parser and `.env.example` (`ENV-03`, `ENV-04`).
6. Create a runnable sample vertical slice: entry point (endpoint or screen) → use case → port → adapter + fake, with tests at each layer (`TST-*`).
7. Contract — backend: publish the OpenAPI file and check for drift against the code (`API-*`). Web / mobile: receive the OpenAPI file, generate the client, build the mock server from it (`COM-05`, `ENV-06`).
8. Web / mobile only: build the atomic design skeleton and a sample screen that calls the API through the generated client (`UI-*`).
9. Create Docker for local and production, with the `dev` command running with hot reload (`ENV-05` through `ENV-08`).
10. Create CI that runs `lint`, `typecheck`, `test`, `build`.
11. Create the acceptance command set (`accept:reset`, `accept:run`, `accept:report`) and run it on the sample slice,
    with all three cross-check channels for that stack (`VER-*`, `OBS-*`).

For each feature generated later: write the criteria (`VER-02`) → write the check and see it fail (`VER-09`) → generate code →
build the artifact → run acceptance → submit the report (`VER-11`).

Completion conditions:

- A fresh clone + one install command + one `dev` command is enough to run.
- `lint`, `typecheck`, `test`, `build` are all green.
- Deliberately importing `infrastructure` from `domain` makes lint report an error (proving `DEP-04` works).
- Backend: changing a route without updating the spec makes CI report drift. Web / mobile: changing a field in the OpenAPI file and regenerating the client makes the build report an error (proving `API-01`, `API-02` work).
- Editing a source file makes the change appear without a restart.
- The acceptance command runs from a clean state and produces a report with evidence for the sample slice; deliberately breaking the behavior makes the report turn to fail.

When the stack profile lacks information, the agent **stops and asks**, and does not choose tools on its own.

## 13. Skeleton of a stack profile

Each file `stacks/<stack>.md` (for example `stacks/backend-nodejs.md`, `stacks/web-nextjs.md`, `stacks/mobile-expo.md`) must contain:

If a stack has no profile yet, research it per [RESEARCHING.md](RESEARCHING.md) before writing.

- The stack's role (backend / web / mobile) and which layers it has.
- Language, runtime, framework, package manager — with pinned versions.
- Mapping table: rule code → concrete tool / directory / command.
- Libraries for: schema + parser, DI (or "hand-written factory"), ORM, test, OpenAPI, state management.
- Acceptance section, mandatory:
  - The command that builds the artifact used for acceptance and the command that starts it.
  - The command that resets the environment to the seed state.
  - Concrete tools and commands for each observation channel: returned result, state, log.
  - The log format and how to filter by `requestId`.
  - For web / mobile: where the design-source mapping file lives, where the baseline images live, the image-comparison tool and threshold, how to stabilize screenshots,
    how to obtain the element tree + coordinates, and the supported display modes (`VER-UI-*`).
  - The list of devices / browsers / screen sizes / OS versions that must be checked.
  - The minimum versions of the acceptance tools (automated browser, `adb`, Xcode) and the commands to verify they are installed.
- Exceptions to this file and the reasons.

---

## Source principles

- Clean Architecture (Robert C. Martin) — the dependency rule, separating use cases from details.
- Hexagonal / Ports and Adapters (Alistair Cockburn) — ports owned by the inside.
- Domain-Driven Design (Eric Evans) — entity, value object, bounded context, domain event.
- Dependency Injection Principles, Practices, and Patterns (Seemann, van Deursen) — composition root, pure DI.
- "Parse, don't validate" (Alexis King) — strong types at the boundary.
- Atomic Design (Brad Frost) — component hierarchy.
- The Twelve-Factor App — config, dev/prod parity, explicitly declared dependencies.
- Conventional Commits, OpenAPI Specification, RFC 9457.
