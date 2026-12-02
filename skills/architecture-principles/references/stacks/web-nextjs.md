# Stack profile — Web: Next.js

Maps the rules in [PRINCIPLES.md](../PRINCIPLES.md) to concrete tools for a web codebase.
When this file conflicts with PRINCIPLES.md, PRINCIPLES.md wins — except for the items listed in "Exceptions".

## 1. Role and scope

- Role: web application, a standalone codebase. The server side of Next.js acts as the intermediary layer between the browser and the backend
  (backend-for-frontend): **the browser does not call the backend directly**.
- Layers present: `domain`, `application`, `infrastructure`, `presentation`, `main`.
- The only thing received from the backend: the `contracts/openapi.yaml` file (`API-02`).
- Rule groups that apply: DEP, STR, COM, IOC, DOM, UI, STK, LNT, TST, ENV, OBS, VER (general), VER-UI, VER-WEB, AGT.

## 2. Version policy

This file **does not specify any version**. Rules for the agent:

- When building the codebase, use the latest stable version of Next.js (initialize with `create-next-app`) and of each library.
- The chosen versions are **pinned in the codebase itself** (`ENV-01`, `STK-04`), not written back into this file:
  - Node runtime: the `.nvmrc` file
  - package manager: the `packageManager` field in `package.json`
  - libraries: `package-lock.json` is committed
  - Playwright browsers: follow the `@playwright/test` version in the lockfile
- Next.js conventions change between major versions (the name of the request-intercepting file, caching defaults, how lint is run).
  The agent reads the documentation of the **exact installed version** before creating those files; this file only states the role, not a fixed file name.
- The syntax of external tools (`playwright`, `prism`, `docker`) is checked with `--help` before first use.

## 3. Chosen tools

| Task | Tool | Notes |
|---|---|---|
| Language | TypeScript, `strict` mode | add `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` (`DOM-05`) |
| Framework | Next.js, App Router | the route directory is a thin glue part (`STK-02`) |
| Package manager | npm | CI uses `npm ci` |
| Schema + parser | Zod | types inferred from the schema (`DOM-03`) |
| Dependency injection | hand-written factory | see section 5 |
| API client | `openapi-typescript` (generates types) + `openapi-fetch` | runs on the server side only |
| Reading data | Server Component calling a use case | default |
| Writing data | Server Action calling a use case | |
| Browser-side state | local React state; TanStack Query only when browser-side loading more / refreshing is needed | `UI-06` |
| Login session | `httpOnly` cookie held by the Next.js server | the backend token never reaches the browser |
| Style | CSS Modules + CSS variables as design tokens | `UI-05` |
| Formatter | Prettier | |
| Linter | ESLint (`eslint-config-next`) + `eslint-plugin-boundaries`; Stylelint + `stylelint-declaration-strict-value` | `DEP-04`, `UI-05` |
| Git hook | Husky + lint-staged + commitlint (`@commitlint/config-conventional`) | `LNT-03` |
| Unit / component test | Vitest + React Testing Library | |
| Flow and UI acceptance | Playwright Test (command line, headless) + `@axe-core/playwright` | `VER-WEB-01` |
| Log | Pino, JSON to stdout | `OBS-01` |
| Mock server | Prism (`@stoplight/prism-cli`) built from the OpenAPI file | `ENV-06`, `VER-06` |

Reason for the choice (`STK-03`): Next.js lets the token and backend calls stay on the server side, has hot reload, has built-in TypeScript support, and builds into
a single self-contained image. CSS Modules + CSS variables were chosen because "tokens only" can be checked by Stylelint without depending on the version of a styling library;
if the team uses Tailwind, record it in the Exceptions section together with how tokens are enforced.

## 4. Directory structure (`STR-01`)

```
src/
  app/                        # App Router — ONLY thin presentation: a route file imports a module's page and exports it
    api/health/               # readiness check endpoint (OBS-04)
    dev/gallery/              # page to view atoms / molecules, returns 404 in production (UI-08)
  modules/
    <module>/
      domain/                 # entity, value object, domain error — pure TypeScript
      application/            # use case, port, DTO — pure TypeScript, no import of react or next
      infrastructure/         # adapter: API client, cookie, cache — runs on the server side only
      presentation/
        pages/                # "pages" level: Server Component fetches data via use case, picks the template
        actions/              # Server Action: parse input → call one use case → translate errors
        components/           # the module's own organisms
      index.ts                # the module's public API
  shared/
    kernel/                   # Result, base error, shared ports: Clock, IdGenerator, Logger
    ui/
      tokens/                 # tokens.css (CSS variables) + tokens.ts (same values, used for tests)
      atoms/  molecules/  organisms/  templates/
  main/
    config.ts                 # parse environment variables with Zod, once
    container.server.ts       # factory: build adapter → use case for each module, per request
  <request-intercepting file> # attaches requestId; file name depends on the installed Next.js version
contracts/
  openapi.yaml                # copy of the spec published by the backend
  generated/                  # generated types — do not edit by hand, do not lint
design/
  screens.json                # screen + state → design image, URL to reach that state
  reference/                  # images exported from the design
accept/
  specs/                      # AC-xx-<name>.spec.ts — flow scenarios
  ui/                         # scenarios that capture and check the UI
  baselines/                  # baseline images, committed
artifacts/acceptance/         # evidence per run — not committed
```

## 5. Rule → implementation mapping

### Server / browser boundary

Next.js has two places where code runs. Conventions to keep the dependency rule:

- `domain/`, `application/`: can run in both places, import nothing platform-specific.
- `infrastructure/`, `main/`, `presentation/pages/`, `presentation/actions/`: **server side only**; entry files import the `server-only` package.
- Client Components (`'use client'`) may live only in `shared/ui/` and `presentation/components/`; they receive data via props and
  call Server Actions passed in via props. They do not import `infrastructure/`, `main/`, or `contracts/generated`.

### Dependencies and boundaries (DEP, COM)

- `DEP-01`, `DEP-02`, `DEP-06`, `COM-02` → `eslint-plugin-boundaries` with the element types:
  `domain`, `application`, `infrastructure`, `presentation`, `main`, `shared-kernel`, `shared-ui`, `route` (`src/app`).
  Allowed rules:
  - `domain` → `domain`, `shared-kernel`
  - `application` → `domain`, `application`, `shared-kernel`
  - `infrastructure` → `application`, `domain`, `shared-kernel`, `contracts/generated`
  - `presentation` → `application`, types of `domain`, `shared-ui`, `shared-kernel`
  - `route` → `presentation` (through the module's `index.ts`), `shared-ui`, `main`
  - `main` → all
  - this module → other module: only through `index.ts`
- `DEP-03`, `UI-07` → `no-restricted-imports` in `domain/` and `application/`: ban `react`, `next`, `next/*`, `server-only`, `@tanstack/*`, `pino`.
- `IOC-07` → in `domain/` and `application/`: ban `Date.now`, `new Date()` with no arguments, `Math.random`, `console`, `fetch`, `process.env`.
- `UI-04` → ban `fetch` and imports of `contracts/generated` everywhere except `infrastructure/`.
- `DEP-04` → the rules above run in `npm run lint`, in the pre-commit hook, and in CI.

### Interface, IoC, DI (IOC)

- `IOC-01`, `IOC-02` → a port is a TypeScript `interface` in `application/ports/`, named by behavior (`OrderApi`, `SessionStore`) — not `FetchClient`, `CookieService`.
- `IOC-03`, `IOC-05` → a use case receives dependencies through parameters. `main/container.server.ts` has one `create<Module>Module(deps)` function for each module
  and one `getContainer()` function that builds the container **once per request** (memoized with React's `cache`).
- `IOC-04` → `main/` is the only composition root. `pages/` and `actions/` obtain use cases through `getContainer()`; no other place may call this function.
- `IOC-08` → per-process singletons: logger, configuration. Per request: container, `requestId`, login session read from the cookie.
- `IOC-09` → each port has an in-memory fake in `infrastructure/fakes/`.
- `OBS-02` → the request-intercepting file reads the `x-request-id` header (or generates a new one), attaches it to the request and returns it in the response header.
  The API client adapter forwards that same value to the backend and writes it to the log.

### Domain (DOM)

- `DOM-02` → parse with Zod at: route `params` and `searchParams` (in `pages/`), Server Action `FormData` / parameters,
  backend responses (in the adapter), cookies (in the adapter), environment variables (`main/config.ts`).
- `DOM-04` → Zod branded types for identifiers and business values.
- `DOM-06` → a use case returns `Result<T, DomainError>`. A Server Action returns a simple error object to the browser (`code`, `fields`);
  the displayed message is looked up from a single table. Unexpected errors go to the route's `error` file.
- `DOM-07` → mapper in `infrastructure/`: types generated from OpenAPI ↔ domain entity. `pages/` converts entities to simple props before
  passing them to Client Components (do not pass classes or functions across the server / browser boundary).

### UI (UI)

- `UI-01` → `shared/ui/{atoms,molecules,organisms,templates}` + `modules/*/presentation/{components,pages}`. A lower level does not import a higher level.
- `UI-02` → atoms / molecules do not import use cases, the container, Server Actions, or TanStack Query.
- `UI-03` → only `pages/` fetches data; organisms receive props.
- `UI-05` → every color, font size, spacing, border radius, and shadow value in a `.module.css` file must be `var(--…)`;
  `stylelint-declaration-strict-value` blocks hard-coded values. Inline `style` attributes are banned (ESLint), unless assigning a CSS variable.
- `UI-08` → `/dev/gallery` displays each atom / molecule with every variant and state.
- `OBS-05` → scenarios select elements by role + accessible name (`getByRole`, `getByLabel`); use `data-testid` only when the element has no suitable role.
- Every route has the files for the states: loading, error, not found; the empty state is handled by the template (`VER-WEB-04`).
- Caching: every backend call declares its caching policy explicitly in the adapter. Per-user data must not be cached in a shared cache.

### In-code testing (TST)

- `TST-01` → Vitest, `*.test.ts` files next to the `domain/` code; no mocks.
- `TST-02` → Vitest, use cases run with the fakes in `infrastructure/fakes/`.
- `TST-03` → API adapter tests with Prism running. The real and fake implementations go through the same contract test suite.
- `TST-04` → React Testing Library for atoms / molecules / organisms. Async Server Components and Server Actions are not tested at this level;
  they are checked in Playwright acceptance.

### Commands (ENV-05, LNT)

| Command | What it does |
|---|---|
| `npm run dev` | runs Prism + `next dev` (hot reload) |
| `npm run lint` | ESLint + Stylelint, warnings count as errors |
| `npm run format` | Prettier |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run test` | Vitest |
| `npm run build` | `next build` |
| `npm run contracts:generate` | generates `contracts/generated` from `contracts/openapi.yaml` |
| `npm run contracts:check` | regenerates then fails if there is an uncommitted difference |
| `npm run doctor` | checks the installed tools (section 8) |
| `npm run accept:reset` / `accept:run` / `accept:report` | acceptance (section 8) |
| `npm run accept:approve-baseline` | copies new images to become baseline images — run by the approver only |

- `LNT-03` → Husky: `pre-commit` runs lint-staged (Prettier + ESLint + Stylelint on staged files); `commit-msg` runs commitlint, the scope is the module name.
- `LNT-04` → CI runs: `npm ci`, `contracts:check`, `lint`, `typecheck`, `test`, `build`, then acceptance.

## 6. Environment and configuration (ENV)

- `ENV-03` → `main/config.ts` reads `process.env`, parses it with Zod, and stops immediately at startup if invalid. No other file reads `process.env`.
- Minimum variables (server side only): `APP_ENV` (`local` | `acceptance` | `staging` | `production`), `API_BASE_URL`, `SESSION_SECRET`, `LOG_LEVEL`.
- **Do not use `NEXT_PUBLIC_*` for values that differ between environments**: they are embedded at build time and break `ENV-08`.
  If the browser needs configuration, `pages/` passes it down via props.
- `ENV-04` → `.env.example` is committed; `.env*.local` is in `.gitignore`.
- `ENV-06` → `npm run dev` sets `API_BASE_URL` to point at Prism.
- `ENV-07` →
  - `compose.local.yaml`: mounts the source directory into the container, `node_modules` and `.next` live in a separate volume, runs `next dev` + Prism.
    If hot reload does not pick up changes through the mounted directory, enable polling-based file watching.
  - Multi-stage `Dockerfile`: install dependencies → build with `standalone` output → the runtime image contains only that output, non-root user,
    with a health check command calling `/api/health`.
- `ENV-08` → one image for all environments; only the runtime environment variables differ.
- `OBS-06` → shortcuts are enabled only when `APP_ENV` is not `production`: `/dev/gallery`, login with a test account, and the `accept-scenario` cookie
  which the API adapter converts into a `Prefer` header sent to Prism to select the returned example (empty, error, very long).

## 7. Designing for acceptance (OBS)

- `OBS-01` → `Logger` port, Pino adapter writes JSON to stdout: `ts`, `level`, `event`, `module`, `requestId`.
- `OBS-03` → each use case logs `<usecase>.started`, `<usecase>.succeeded`, `<usecase>.failed` (with the domain error code).
  The API adapter logs `api.request` / `api.response` (method, path, status code, duration) — not the body, token, or cookie.
- `OBS-04` → `GET /api/health` returns 200 once the server has finished parsing the configuration.
- Uncaught errors on the server side → log an `app.unhandled_error` event at `error` level.
- Browser-side errors → no need to send them back to the server; Playwright collects `console` and `pageerror` directly.

## 8. Acceptance (VER, VER-WEB, VER-UI)

### Tool check — `npm run doctor`

Runs and reports an error if any of these is missing: `node --version`, `docker --version`, `npx playwright --version`, Playwright browsers installed
(`npx playwright install --with-deps` if not), `npx prism --version`. If missing, **stop and report**.

### Acceptance artifact (`VER-06`)

The production image built from the `Dockerfile`, run with `compose.accept.yaml` together with Prism, with `APP_ENV=acceptance` and `API_BASE_URL` pointing at Prism.
Do not run acceptance on `next dev`.

### Acceptance tooling

- The acceptance gate is **Playwright Test run from the command line**: `npx playwright test --reporter=junit,html`, headless, trace enabled for every scenario.
- Interactive browser-control tools for agents (Playwright CLI / MCP) are used only for **exploring and debugging**;
  acceptance evidence comes only from the `playwright test` run.
- Wait using Playwright's built-in conditions (`expect(...).toBeVisible()`, waiting for a response); `waitForTimeout` is banned (`VER-10`) — blocked by ESLint in `accept/`.

### Three cross-check channels for a flow (`VER-03`)

- **Result** channel: assertions on the page + screenshots at key steps + trace.
- **State** channel (`VER-WEB-03`): the requests the Next.js server sends to the backend, taken from the Prism log. Prism checks each request against the spec;
  a request that violates the spec makes the criterion fail. Cross-check method, path, number of calls, and `x-request-id`.
- **Log** channel: the web container's stdout written to a file; filter by the `requestId` taken from the response header that Playwright received.
  Check that all expected events are present, in the right order, with no `error` level and no `app.unhandled_error`.
- `VER-04` / `VER-WEB-02` → a shared fixture makes the scenario fail when there is: `console.error`, `pageerror`, a failed browser request,
  or a 5xx response outside the scenario's allowed list.

The `requestId` chain: browser → Next.js response header → Next.js log → request header to Prism. All three places must match the same value.

### UI acceptance (`VER-UI-*`, `VER-WEB-05`)

- `VER-UI-01` → `design/screens.json` is the single list of screens that must be checked. A route in `src/app/` that is missing from this file makes `accept:run` report an error.
- `VER-UI-02` → each entry has a URL + `accept-scenario` cookie value to reach the right state. Capture the full page with `expect(page).toHaveScreenshot()`.
- `VER-UI-03` → Playwright configuration: disable motion animations, hide the text caret, fix the timezone and locale, fix browser-side time with `page.clock`;
  fix server-side time via the `Clock` port when `APP_ENV=acceptance`; fonts bundled in the app, wait for `document.fonts.ready` before capturing.
  Acceptance runs in Playwright's official Docker image so fonts and rendering are identical between local machines and CI.
- `VER-UI-04` →
  - Against the design: the agent opens each pair (screenshot, image in `design/reference/`) and records the result against a fixed list —
    layout, spacing, typography, color, icons, text content — in `ui/review.json`.
  - Against the baseline image: `toHaveScreenshot` with `maxDiffPixelRatio` defaulting to 0.001; the diff image generated by Playwright is the evidence.
- `VER-UI-05` → baseline images live in `accept/baselines/<browser>/<size>/`. `accept:run` runs in a mode that does not update baselines;
  only `accept:approve-baseline` (run by the approver) may call `--update-snapshots`. A screen without a baseline image is recorded as "awaiting baseline approval".
- `VER-UI-06` → checked by in-page code: the document's scroll width is not larger than the viewport width; the `boundingBox()` of every
  interactive element lies within the page and they do not overlap; an element containing text does not have `scrollWidth > clientWidth` unless it is marked as allowed to clip.
- `VER-UI-07` → each screen that has a list or dynamic text gets additional "very long" and "empty" states in `screens.json`.
- `VER-UI-08` → for each screen, read `getComputedStyle` of every visible element: `color`, `background-color`, `font-size`, `border-radius`,
  `gap`, `padding`, `margin`; any value not in `shared/ui/tokens/tokens.ts` fails.
- `VER-UI-09` → `@axe-core/playwright` on every screen × state, WCAG level A and AA rule sets; no violations allowed.
  Add a Tab-key navigation scenario for each main flow to check focus order and a visible focus outline.
- `VER-UI-10` → additionally capture in dark mode (`colorScheme: 'dark'`) if the product supports it, and at the base font size scaled to 200 % (no content loss, no horizontal scrolling).
- `VER-UI-11` → `/dev/gallery` has its own entry in `screens.json`; each atom / molecule is captured per element (`locator.toHaveScreenshot()`),
  including the hover, focus, and disabled states.

### Matrix to check (`VER-WEB-04`)

Declared as `project`s in the Playwright configuration, without writing version numbers:

- Browsers: Chromium, Firefox, WebKit.
- Sizes: phone (narrowest supported), tablet, desktop — specific values taken from the breakpoints in the design tokens.
- Flows (`accept/specs`) run on all three browsers at desktop size and on Chromium at phone size.
- UI (`accept/ui`) runs on all three browsers × all three sizes.

### Three acceptance commands

- `accept:reset` — rebuilds `compose.accept.yaml` from scratch (web + Prism), waits for `/api/health` to return 200.
- `accept:run` — `accept:reset` → `playwright test` → collects trace, screenshots, JUnit, web stdout, and Prism log into `artifacts/acceptance/<run-id>/`.
  Exit code is non-zero if any criterion fails.
- `accept:report` — reads JUnit + logs + `ui/review.json`, generates `artifacts/acceptance/<run-id>/report.md` following the table in `VER-11`.
  A criterion with no corresponding scenario is recorded as "not yet accepted".

## 9. Exceptions to PRINCIPLES.md

- **`IOC-03` (service locator banned)** — Server Components and Server Actions have no constructor, so `presentation/pages/` and `presentation/actions/`
  obtain use cases through `getContainer()`. Limit: only those two directories may call it; `domain`, `application`, `infrastructure` still receive dependencies through parameters.
- **`UI-03` / `UI-04`** — data is fetched on the server side in `pages/`; the browser does not call the backend. If a screen needs to call from the browser
  (load more, periodic refresh), it calls a Server Action or a route handler of the application itself, not the backend directly.
- **`STR-01`** — adds the `src/app/` directory required by the App Router; it is treated as `presentation` and contains no logic (`STK-02`).
- **`TST-04`** — async Server Components have no component-level tests; that part is shifted to Playwright acceptance.
- **`ENV-09` (database migration)** — not applicable: the web codebase has no database of its own.
- **`VER-07` (database reset)** — the web's "seed state" is: a fresh container + a fresh Prism + a browser with no cookies.
- **`VER-BE-*`, `API-*`** — not part of this stack. Internal route handlers (`/api/health`) do not need OpenAPI.
