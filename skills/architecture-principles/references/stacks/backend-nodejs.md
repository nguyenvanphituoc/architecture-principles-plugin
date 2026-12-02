# Stack profile — Backend: Node.js

Maps the rules in [PRINCIPLES.md](../PRINCIPLES.md) to concrete tools for a backend codebase.
When this file conflicts with PRINCIPLES.md, PRINCIPLES.md wins — except for the items listed under "Exceptions".

## 1. Role and scope

- Role: HTTP API service, a standalone codebase that owns its database.
- Layers present: `domain`, `application`, `infrastructure`, `presentation`, `main`.
- The only thing published to other stacks: the `contracts/openapi.yaml` file (`API-02`).
- Rule groups that apply: DEP, STR, COM, IOC, DOM, API, STK, LNT, TST, ENV, OBS, VER (common), VER-BE, AGT.

## 2. Version policy

This file **does not specify any version**. Rules for the agent:

- When setting up the codebase, use the latest long-term support release of Node.js and the latest stable release of each library.
- The chosen versions are **pinned in the codebase itself** (`ENV-01`, `STK-04`), not written back into this file:
  - Node runtime: the `.nvmrc` file and the base image in the `Dockerfile` (the two must match)
  - package manager: the `packageManager` field in `package.json`
  - libraries: a committed `package-lock.json`
  - database and backing services: specific image tags in the compose files (no `latest`)
- Check the syntax of external tools (`docker`, `drizzle-kit`, `prism`, `oasdiff`) with `--help` before first use.

## 3. Chosen tools

| Task | Tool | Notes |
|---|---|---|
| Language | TypeScript, `strict` mode, ESM | add `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` (`DOM-05`) |
| HTTP framework | Fastify | the route schema is the source from which OpenAPI is generated |
| Package manager | npm | CI uses `npm ci` |
| Schema + parser | Zod, connected to Fastify via `fastify-type-provider-zod` | types inferred from the schema (`DOM-03`) |
| OpenAPI | `@fastify/swagger` generates the spec **from the route schemas** | one direction: code → spec (`API-01`) |
| Dependency injection | hand-written factories | no container (`IOC-06`) |
| Database | PostgreSQL | |
| Data access + migration | Drizzle ORM + `drizzle-kit` (migrations are SQL files) | always behind a repository port |
| Log | Pino (built into Fastify), JSON to stdout | `OBS-01` |
| Dev run | `tsx watch` | hot reload (`ENV-06`) |
| Build | `tsc` to `dist/` | |
| Formatter | Prettier | |
| Linter | ESLint (`typescript-eslint`, strict type-checked rule set) + `eslint-plugin-boundaries`; Spectral for the OpenAPI file | `DEP-04`, `LNT-06` |
| Git hook | Husky + lint-staged + commitlint (`@commitlint/config-conventional`) | `LNT-03` |
| Test | Vitest; Testcontainers for a real PostgreSQL | `TST-*` |
| Breaking-change detection | `oasdiff` compares the new spec with the released spec | `API-02` |
| Fake of a third-party service | Prism if the service has an OpenAPI; otherwise WireMock | run as a container, with request recording |

Rationale for the choice (`STK-03`): Fastify is schema-centric, so a single set of Zod schemas parses input, provides static types, and generates OpenAPI;
it does not impose a DI container, which suits hand-written factories. Drizzle keeps migrations as readable SQL and types inferred from the table declarations.
If the team uses NestJS then `IOC-06` is reversed (use the framework's container) and this must be recorded in the Exceptions section.

## 4. Directory structure (`STR-01`)

```
src/
  modules/
    <module>/
      domain/                 # entity, value object, domain service, domain event, domain error — plain TypeScript
      application/
        ports/                # interfaces: repository, outbound ports to external services
        use-cases/            # one file per use case
      infrastructure/
        persistence/          # the module's Drizzle table declarations, repository, entity ↔ data row mapper
        gateways/             # adapters that call external services
        fakes/                # in-memory fake of each port
      presentation/
        http/                 # Zod schemas for request / response, routes, DTO mapper, error → status code table
      index.ts                # the module's public API: route registration function + use cases for other modules to call
  shared/
    kernel/                   # Result, base error, common ports: Clock, IdGenerator, Logger, UnitOfWork, EventBus
  platform/                   # shared infrastructure, treated as infrastructure:
                              #   database connection, UnitOfWork, logger, request context, outbound HTTP client, clock, ID generation
  main/
    config.ts                 # parse environment variables with Zod, once
    container.ts              # factories: build platform → adapters → use cases for each module
    app.ts                    # build Fastify, attach plugins, register the modules' routes
    server.ts                 # entry point: listen on the port, shut down gracefully on a stop signal
    cli/                      # migrate, seed, export OpenAPI
migrations/                   # numbered SQL files, generated by drizzle-kit, committed
seeds/                        # scenario-based sample data (local, accept) — separate from migrations
contracts/
  openapi.yaml                # published spec — generated, committed
accept/
  specs/                      # AC-xx-<name>.spec.ts
  support/                    # HTTP client, database snapshot and diff, log reader, response-vs-spec check
artifacts/acceptance/         # per-run evidence — not committed
```

## 5. Rule → implementation mapping

### Dependencies and boundaries (DEP, COM)

- `DEP-01`, `DEP-02`, `DEP-06`, `COM-02` → `eslint-plugin-boundaries` with element types:
  `domain`, `application`, `infrastructure`, `presentation`, `platform`, `main`, `shared-kernel`.
  Allowed rules:
  - `domain` → `domain`, `shared-kernel`
  - `application` → `domain`, `application`, `shared-kernel`
  - `infrastructure` → `application`, `domain`, `shared-kernel`, `platform`
  - `presentation` → `application`, `domain` types, `shared-kernel`
  - `platform` → `shared-kernel`
  - `main` → all
  - this module → another module: only via `index.ts`, and only from `application` or `main`
- `DEP-03` → `no-restricted-imports` in `domain/` and `application/`: ban `fastify`, `drizzle-orm`, `pg`, `pino`, `zod` in `domain/`
  (Zod is allowed in `application/` for DTOs and in `presentation/`).
- `IOC-07` → in `domain/` and `application/`: ban `Date.now`, `new Date()` with no arguments, `Math.random`, `crypto.randomUUID`, `console`, `fetch`, `process.env`.
- `DEP-05` → `presentation/` does not import `fastify` other than route types; use cases do not receive `request` / `reply`.
- `COM-01` → table declarations live in the owning module's `infrastructure/persistence/`; the boundaries rules block cross imports.
  Table names are prefixed with the module name. No foreign keys across modules; cross references use identifiers only.
- `COM-03` → `EventBus` is a port; the in-process implementation publishes events **after the transaction has committed**. When an event must not be lost, switch to an outbox table.
- `COM-04` → port `UnitOfWork.run(fn)`; a use case opens a transaction through it, and repositories inside receive that transaction's connection. `presentation` and `domain` know nothing about transactions.
- `DEP-04` → the rules above run in `npm run lint`, in the pre-commit hook, and in CI.

### Interfaces, IoC, DI (IOC)

- `IOC-01`, `IOC-02` → a port is an `interface` in `application/ports/`, named by behavior (`OrderRepository`, `PaymentGateway`, `Mailer`) —
  not `DrizzleOrderRepo`, `StripeClient`. Signatures do not expose Drizzle or SDK types.
- `IOC-03`, `IOC-05` → each module has `create<Module>Module(deps)` returning `{ useCases, registerRoutes }`.
  `main/container.ts` builds `platform` and then calls those functions in turn; `main/app.ts` calls `registerRoutes(app, useCases)`.
- `IOC-04` → `main/` is the only composition root.
- `IOC-08` → singletons: database connection pool, logger, outbound HTTP client, use cases (stateless). Per request: request context, transaction.
- `IOC-09` → each port has a fake in `infrastructure/fakes/`; `createContainer(config, overrides)` accepts replacements so tests can build the application with fakes.
- `OBS-02` → Fastify takes `x-request-id` from the header or generates one, and returns it in the response header. A hook in `presentation` puts
  `{ requestId, actorId }` into the request context (`AsyncLocalStorage`, implemented in `platform/`); the logger adapter and the outbound HTTP client read it
  so that every log line and every outbound call carries `requestId`.

### Domain (DOM)

- `DOM-02` → parse with Zod at: request body / query / params / header (route schema), environment variables (`main/config.ts`),
  responses from external services (in the gateway), messages from queues. Rows read from the database go through a mapper that rebuilds the entity using the domain constructor.
- `DOM-04` → identifiers and business values are value objects or branded types; money is an integer in the smallest unit + a currency code (`DOM-09`).
- `DOM-06` → use cases return `Result<T, DomainError>`. Each module has **one table** `DomainError.code → HTTP status code` in `presentation/http/`.
- `DOM-07` → three separate types: entity (`domain/`), Drizzle data row (`infrastructure/persistence/`), Zod DTO (`presentation/http/`); two mappers at the two boundaries.
- `DOM-09` → time columns are timezone-aware, stored in UTC; the API returns ISO 8601 UTC strings.

### API (contract-first)

- `API-01` → `npm run contracts:generate` builds the application (without listening on a port), gets the spec from `@fastify/swagger`, and writes `contracts/openapi.yaml`.
  `npm run contracts:check` regenerates and reports an error if it differs from the committed file. A route without a complete schema (request, every response, error codes) makes this step fail.
- `API-02` → the spec's `info.version` is bumped by semantic versioning. CI runs `oasdiff` against the main branch's spec: a breaking change without a major version bump is blocked.
  Spectral checks naming conventions, descriptions, examples. Each response has at least one example (web / mobile use it to build mock servers).
- `API-03` → each route handler: take the parsed data → call one use case → turn the `Result` into a DTO or an error. No business `if` in the handler.
- `API-04` → every error returns `application/problem+json` (RFC 9457) with `type`, `title`, `status`, `detail`, `code` (a stable code), `requestId`,
  and `errors[]` for input errors. A single error handler in `main/app.ts` produces this format, including for Zod parse errors and unexpected errors (500, without exposing details).
- `API-05` → plugins in `main/app.ts`: security headers, CORS, rate limiting, body size limit, authentication. Business authorization lives in the use case.

### Tests in code (TST)

- `TST-01` → Vitest, `*.test.ts` files next to the `domain/` code; no mocks.
- `TST-02` → Vitest, use cases run with the fakes in `infrastructure/fakes/`.
- `TST-03` → repository tests against a real PostgreSQL started by Testcontainers, with migrations already run. The real repository and the fake pass **the same contract test suite**.
  Gateways are tested with Prism / WireMock.
- `TST-04` → route tests with `app.inject()` using a container with fakes: check parsing, status codes, error format.

### Commands (ENV-05, LNT)

| Command | What it does |
|---|---|
| `npm run dev` | `compose.local.yaml`: PostgreSQL + API running `tsx watch` (hot reload) |
| `npm run lint` | ESLint + Spectral, warnings count as errors |
| `npm run format` | Prettier |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run test` | Vitest (unit + integration) |
| `npm run build` | `tsc` to `dist/` |
| `npm run db:generate` | generate a migration file from table declaration changes |
| `npm run db:migrate` | run migrations |
| `npm run db:seed -- --scenario=<name>` | load scenario-based sample data |
| `npm run contracts:generate` / `contracts:check` | export OpenAPI / check for drift |
| `npm run doctor` | check that tools are installed (section 8) |
| `npm run accept:reset` / `accept:run` / `accept:report` | acceptance (section 8) |

- `LNT-03` → Husky: `pre-commit` runs lint-staged (Prettier + ESLint on staged files); `commit-msg` runs commitlint, with the scope being the module name.
- `LNT-04` → CI runs: `npm ci`, `lint`, `typecheck`, `test`, `build`, `contracts:check`, `oasdiff`, then acceptance.
- `LNT-06` → additionally: find unused dependencies and exports (`knip`), scan for committed secrets (`gitleaks`), `npm audit` at high severity and above.

## 6. Environment and configuration (ENV)

- `ENV-03` → `main/config.ts` reads `process.env`, parses with Zod, and on failure prints the list of invalid variables and exits with a non-zero code. No other file reads `process.env`.
- Minimum variables: `APP_ENV` (`local` | `acceptance` | `staging` | `production`), `PORT`, `DATABASE_URL`, `LOG_LEVEL`,
  and for each external service: base address + key.
- `ENV-04` → `.env.example` is committed; `.env*.local` is in `.gitignore`.
- `ENV-07` →
  - `compose.local.yaml`: PostgreSQL + fakes of external services + API; the source directory is mounted into the container, `node_modules` lives in a separate volume, and the run command is `tsx watch`.
  - Multi-stage `Dockerfile`: install dependencies → build → a run image containing only `dist/`, production dependencies, and `migrations/`; a non-root user;
    with a health check command that calls `/health/ready`.
- `ENV-08` → one image for every environment. **No code branch diverges on `APP_ENV` to change business behavior**; fakes of external services are selected
  by changing the base address in environment variables, not by a flag in the code.
- `ENV-09` → migrations run via a separate command (`node dist/main/cli/migrate.js`) **before** the application starts, not implicitly when the application starts.
  Migrations are forward-only; a released file must not be edited. Seeding is separate and refuses to run when `APP_ENV=production`.
- Graceful shutdown: on a stop signal, stop accepting new requests, wait for in-flight requests, close the connection pool, then exit.

## 7. Designing for acceptance (OBS)

- `OBS-01` → each log line is a JSON object: `ts`, `level`, `event`, `module`, `requestId`, plus the event's data.
- `OBS-03` → required events:
  - `http.request`, `http.response` (method, path pattern, status code, duration)
  - `<usecase>.started`, `<usecase>.succeeded`, `<usecase>.failed` (with the domain error code)
  - `outbound.request`, `outbound.response` for each call to an external service (service name, status code, duration)
  - `event.published` for each domain event
  - `app.unhandled_error` at `error` level for unexpected errors
  - Mask sensitive fields via Pino's `redact` configuration: passwords, tokens, the `authorization` header, cookies, personal data.
- `OBS-04` → `GET /health/live` (the process is still running) and `GET /health/ready` (connected to the database and migrations are at the latest version).
- `OBS-06` → a scenario's initial state is built by seeding by scenario name, not by a dedicated test endpoint. No test-only endpoints exist in the image.

## 8. Acceptance (VER, VER-BE)

### Tool check — `npm run doctor`

Runs and reports an error if any are missing: `node --version`, `docker --version`, `docker compose version`, `npx prism --version`, `oasdiff --version`. If any is missing, **stop and report**.

### Acceptance artifact (`VER-06`)

The production image built from the `Dockerfile`, run with `compose.accept.yaml` consisting of: the API, PostgreSQL (same image tag as production), and a fake of each external service.
`APP_ENV=acceptance` is used only to select the set of environment variables, not to change behavior. Do not run acceptance on `tsx watch`, and do not use `app.inject()`.

### Scenarios

- Written in Vitest in `accept/specs/`, run **outside** the container, making real HTTP calls to the API. Command: `vitest run --config accept/vitest.config.ts --reporter=junit --reporter=default`.
- Each file corresponds to one `AC-xx` criterion; each test follows exactly this sequence:
  reset the database to the scenario's seed → snapshot the database → send a request with an `x-request-id` generated by the test → check the response → snapshot the database and diff → check the log → check outbound calls.
- Tests in `accept/` import nothing from `src/` (enforced by the boundaries rules): the acceptance side knows only the contract, the database, and the logs.

### Channel 1 — returned result (`VER-BE-01`)

- Call with a typed client generated from `contracts/openapi.yaml` (`openapi-fetch`).
- Each response goes through `expectMatchesSpec()`: the status code must be declared for that endpoint, and the body and headers must match the schema in the spec (checked with Ajv).
  A response that is valid from a business standpoint but absent from the spec **fails**.
- An error response must be `application/problem+json` with the `code` exactly as in the criterion and a `requestId` equal to the value sent.

### Channel 2 — database changes (`VER-BE-02`)

- `snapshotDb()` connects directly to PostgreSQL using a read-only account, reads **every table** of the application schema (except the migration tracking table), ordered by primary key.
- `diffDb(before, after)` returns, per table: added rows, modified rows (which column, from which value to which value), deleted rows.
- The test declares **all** expected changes; `expectDbDiff()` fails when an expected change is missing **or** an undeclared change exists, even in another table (`VER-04`).
- Unpredictable columns are checked by constraint instead of by value: an identifier in the right format; a timestamp between the time the request was sent and the time the response was received, and in UTC.
- The before / after snapshots and the diff are written as JSON into the evidence directory.

### Channel 3 — log (`VER-BE-03`)

- The API container's stdout is continuously written to a file in the evidence directory.
- `logsFor(requestId)` waits until it sees the `http.response` for that `requestId` (`VER-10`), then returns every line of the request, in order.
- The test declares the expected event sequence; `expectLogEvents()` checks: all events present, in the right order, the status code in `http.response` matches the response received,
  no `error`-level line (for the happy flow), and no sensitive field leaked into the log (scanned against a list of patterns).
- After the whole run: the entire log file must contain no `app.unhandled_error` except in scenarios that deliberately cause errors.

### Outbound calls to external services

- The fake records every request it receives (WireMock's request journal, or Prism's log). The test filters by `x-request-id` and checks:
  the right service, the right number of times, the right method / path / body.
- A failing flow must not call out (for example, with invalid input no email is sent and the payment gateway is not called).

### Required cases for each endpoint that writes data (`VER-BE-04`, `VER-BE-05`)

| Case | Result | Database | Log |
|---|---|---|---|
| Happy flow | 2xx per spec | exactly the declared changes | `…succeeded`, no `error` level |
| Invalid input | 400 / 422 with `errors[]` | **unchanged** | no `<usecase>.started` |
| Not logged in / not authorized | 401 / 403 | unchanged | a denial event is present, no sensitive reason exposed |
| Business rule violation | 409 / 422 with the domain `code` | unchanged | `…failed` with the error code |
| Same request repeated | per the criterion (same result, or 409) | no duplicate rows | |
| External service fails midway | 502 / 503 per spec | **unchanged** — transaction rolled back | `outbound.response` error, `…failed` |
| Two concurrent requests on the same record | one succeeds, one is rejected (or per the criterion) | consistent final state | |

The "external service fails" case is produced by configuring the fake to return an error, not by a flag in the application code.

### Migration

- `accept:reset` always runs migrations from an empty database — this is the check that the migration chain can build itself.
- When a change adds a migration: load the structure + data snapshot of the previous release, run the new migration, then rerun all scenarios.

### The three acceptance commands

- `accept:reset` — rebuild `compose.accept.yaml` from scratch (delete volumes), run migrations, wait for `/health/ready` to return 200.
- `accept:run` — `accept:reset` → run the scenarios → collect JUnit, database snapshots and diffs, log files, and the fakes' request journals into `artifacts/acceptance/<run-id>/`.
  Exit code is non-zero if any criterion fails.
- `accept:report` — generate `artifacts/acceptance/<run-id>/report.md` following the table in `VER-11`, with each criterion carrying paths to the three kinds of evidence.
  A criterion with no corresponding scenario, and an endpoint in the spec that no scenario calls, are recorded as "not accepted".

## 9. Exceptions to PRINCIPLES.md

- **`STR-01`** — add the `src/platform/` directory for shared infrastructure (database connection, logger, request context). It is treated as `infrastructure`,
  only `infrastructure` and `main` may import it, and it contains nothing business-related (`STR-03`).
- **`IOC-03`** — `requestId` and the actor pass through `AsyncLocalStorage` instead of through parameters. Limit: only `presentation` writes to it,
  only adapters in `platform/` read from it; a use case that needs to know the actor receives it via an input parameter like any other data.
- **`API-01`** — the chosen direction is code → spec. The `contracts/openapi.yaml` file is a generated product but is **committed**, so that contract changes show up in the diff during review.
- **`VER-09` (the check must fail first)** — for acceptance scenarios, "fail first" is demonstrated by running them on the image of the commit before the change.
- **`UI-*`, `VER-UI-*`, `VER-WEB-*`, `VER-MOB-*`** — do not belong to this stack.
