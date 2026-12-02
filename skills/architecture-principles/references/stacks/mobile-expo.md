# Stack profile — Mobile: React Native + Expo

Maps the rules in [PRINCIPLES.md](../PRINCIPLES.md) to concrete tools for a mobile codebase.
When this file conflicts with PRINCIPLES.md, PRINCIPLES.md wins — except for the items listed in "Exceptions".

## 1. Role and scope

- Role: mobile application (Android + iOS), a single standalone codebase.
- Layers present: `domain`, `application`, `infrastructure`, `presentation`, `main`.
- The only thing received from the backend: the `contracts/openapi.yaml` file (`API-02`).
- Rule groups that apply: DEP, STR, COM, IOC, DOM, UI, STK, LNT, TST, ENV, OBS, VER (general), VER-UI, VER-MOB, AGT.

## 2. Version policy

This file **does not specify any version**. Rules for the agent:

- When setting up the codebase, use the latest stable Expo SDK; install every library in the Expo / React Native ecosystem with
  `npx expo install <name>` so that Expo picks the version compatible with the SDK. Do not type version numbers by hand for these packages.
- The chosen versions are **pinned in the codebase itself** (`ENV-01`, `STK-04`), not written back into this file:
  - Node runtime: the `.nvmrc` file
  - package manager: the `packageManager` field in `package.json`
  - libraries: a committed `package-lock.json`
  - minimum operating system version: `app.config.ts`
- `npx expo-doctor` must be clean after every library addition / upgrade.
- The command syntax of external tools (`adb`, `xcrun simctl`, `xcrun devicectl`, `maestro`) changes between releases:
  before first use, the agent runs `<command> --help` and uses the exact syntax of the version installed on the machine. The commands in section 8 are reference forms.

## 3. Chosen tools

| Task | Tool | Notes |
|---|---|---|
| Language | TypeScript, `strict` mode | add `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` (`DOM-05`) |
| Framework | Expo (React Native), using a **development build** | does not depend on Expo Go, because a production-like build is needed for acceptance |
| Navigation | Expo Router | the route directory is a thin glue layer (`STK-02`) |
| Package manager | npm | ships with Node, no extra install; CI uses `npm ci` |
| Schema + parser | Zod | types inferred from the schema (`DOM-03`) |
| Dependency injection | hand-written factory + React Context | see section 5 |
| API client | `openapi-typescript` (type generation) + `openapi-fetch` | generated from `contracts/openapi.yaml` |
| Server state | TanStack Query | `UI-06` |
| Session state | Zustand, minimal | do not copy server state into it |
| On-device storage | `expo-secure-store` (secrets), AsyncStorage (non-sensitive) | always behind a port |
| Style | `StyleSheet` + design token file | `UI-05` |
| Formatter | Prettier | |
| Linter | ESLint with `eslint-config-expo` + `eslint-plugin-boundaries` | `DEP-04` |
| Git hook | Husky + lint-staged + commitlint (`@commitlint/config-conventional`) | `LNT-03` |
| Unit / component test | Jest with the `jest-expo` preset + React Native Testing Library | |
| UI scripts | Maestro | `VER-MOB-06` |
| Mock server | Prism (`@stoplight/prism-cli`) built from the OpenAPI file | `ENV-06`, `VER-06` |

Reason for the choice (`STK-03`): Expo provides one unified toolchain from build to running on both platforms, has built-in TypeScript
support, has hot reload (Fast Refresh), and `expo prebuild` generates the native project so it can be built from the command line without needing an external service account.

## 4. Directory structure (`STR-01`)

```
src/
  app/                        # Expo Router — ONLY thin presentation: each route file imports a screen and re-exports it
  modules/
    <module>/
      domain/                 # entity, value object, domain error — pure TypeScript
      application/            # use case, port, DTO — pure TypeScript, no react import
      infrastructure/         # adapter: API client, storage, device API
      presentation/
        screens/              # the "pages" level of atomic design; connects hooks to templates
        hooks/                # hooks wrapping use cases with TanStack Query
        components/           # module-specific organisms
      index.ts                # the module's public API
  shared/
    kernel/                   # Result, base error, shared ports: Clock, IdGenerator, Logger
    ui/
      tokens/                 # colors, spacing, font sizes, corner radii
      atoms/  molecules/  organisms/  templates/
  main/
    config.ts                 # parse environment variables with Zod, once
    container.ts              # factories: build adapters → use cases for each module
    AppProviders.tsx          # puts the container into React Context, QueryClient, theme
contracts/
  openapi.yaml                # copy of the spec published by the backend
  generated/                  # generated types — do not edit by hand, not linted
.maestro/                     # acceptance scripts
scripts/accept/               # commands to reset, run, collect evidence, build the report
artifacts/acceptance/         # evidence per run — not committed
```

## 5. Rule → implementation mapping

### Dependencies and boundaries (DEP, COM)

- `DEP-01`, `DEP-02`, `DEP-06`, `COM-02` → `eslint-plugin-boundaries` with these element types:
  `domain`, `application`, `infrastructure`, `presentation`, `main`, `shared-kernel`, `shared-ui`, `route` (`src/app`).
  Allowed rules:
  - `domain` → `domain`, `shared-kernel`
  - `application` → `domain`, `application`, `shared-kernel`
  - `infrastructure` → `application`, `domain`, `shared-kernel`, `contracts/generated`
  - `presentation` → `application`, `domain` types, `shared-ui`, `shared-kernel`
  - `route` → `presentation` (via the module's `index.ts`), `shared-ui`
  - `main` → all
  - one module → another module: only via `index.ts`
- `DEP-03`, `UI-07` → `no-restricted-imports` in `domain/` and `application/`: forbid `react`, `react-native`, `expo-*`, `@tanstack/*`, `zustand`.
- `IOC-07` → `no-restricted-globals` / `no-restricted-properties` in `domain/` and `application/`: forbid `Date.now`, `new Date()` without arguments, `Math.random`, `console`, `fetch`.
- `UI-04` → forbid `fetch` and imports of `contracts/generated` everywhere except `infrastructure/`.
- `DEP-04` → the rules above run in `npm run lint`, in the pre-commit hook and in CI.

### Interfaces, IoC, DI (IOC)

- `IOC-01`, `IOC-02` → a port is a TypeScript `interface` in `application/ports/`, named by behavior
  (`SessionStore`, `OrderApi`, `PushRegistrar`) — not `SecureStoreService`, `AxiosClient`.
- `IOC-03`, `IOC-05` → a use case is a class or function that receives dependencies via parameters. `main/container.ts` has one
  `create<Module>Module(deps)` function per module and one `createContainer(config)` function that calls them all.
- `IOC-04` → `main/` is the single composition root. `AppProviders.tsx` puts the container into React Context.
- `IOC-08` → singletons: API client, QueryClient, logger. Per login session: anything that holds a token.
- `IOC-09` → each port has an in-memory fake in `infrastructure/fakes/`, used for tests and for the no-network run mode.
- `OBS-02` → the API client adapter attaches an `X-Request-Id` header (generated from the `IdGenerator` port) to every request and writes it to the log.

### Domain (DOM)

- `DOM-02` → parse with Zod at: API responses (in the adapter), route / deep link parameters (in the screen, before calling the hook),
  data read from storage (in the adapter), environment variables (`main/config.ts`), push notification payloads.
- `DOM-04` → Zod branded types (`.brand<'UserId'>()`) for identifiers and business values.
- `DOM-06` → a use case returns `Result<T, DomainError>`; a screen converts `DomainError.code` into a display message through a single lookup table.
- `DOM-07` → mappers in `infrastructure/`: OpenAPI-generated types ↔ domain entities. Components do not use the generated types directly.

### UI (UI)

- `UI-01` → `shared/ui/{atoms,molecules,organisms,templates}` + `modules/*/presentation/{components,screens}`.
  `eslint-plugin-boundaries` forbids lower levels from importing higher levels.
- `UI-02` → atoms / molecules do not import module hooks, TanStack Query, Zustand or the container.
- `UI-03` → only `screens/` call hooks in `presentation/hooks/`; hooks obtain use cases from Context.
- `UI-05` → `eslint-plugin-react-native`: enable `no-color-literals`, `no-inline-styles`; measurements come from `shared/ui/tokens`.
- `UI-08` → a route that exists only in non-production builds (`/dev/gallery`) displays every atom / molecule in all its states.
- `OBS-05` → every interactive element has a `testID` of the form `<screen>.<element>` and an `accessibilityLabel`. Maestro scripts select only by `id`.

### In-code testing (TST)

- `TST-01` → Jest, `*.test.ts` files next to the `domain/` code; no mocks.
- `TST-02` → Jest, use cases run against the fakes in `infrastructure/fakes/`.
- `TST-03` → API adapters are tested against a running Prism; storage adapters are tested with the library's official mock. The real and fake implementations pass the same contract test suite.
- `TST-04` → React Native Testing Library for molecules / organisms / screens, querying by role and `testID`.

### Commands (ENV-05, LNT)

| Command | What it does |
|---|---|
| `npm run dev` | runs Prism + `expo start --dev-client` (Fast Refresh) |
| `npm run lint` | ESLint, warnings count as errors |
| `npm run format` | Prettier |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run test` | Jest |
| `npm run contracts:generate` | generates `contracts/generated` from `contracts/openapi.yaml` |
| `npm run contracts:check` | regenerates and then fails if there is an uncommitted difference |
| `npm run build:android` / `build:ios` | build the acceptance artifact (section 8) |
| `npm run doctor` | checks that tools are installed (section 8) |
| `npm run accept:reset` / `accept:run` / `accept:report` | acceptance (section 8) |

- `LNT-03` → Husky: `pre-commit` runs lint-staged (Prettier + ESLint on staged files); `commit-msg` runs commitlint, with the scope being the module name.
- `LNT-04` → CI runs: `npm ci`, `contracts:check`, `lint`, `typecheck`, `test`, `npx expo-doctor`, then build + acceptance.

## 6. Environment and configuration (ENV)

- `ENV-03` → `main/config.ts` reads `process.env.EXPO_PUBLIC_*`, parses with Zod, and throws immediately at startup if invalid.
  No other file reads `process.env`.
- `ENV-04` → `.env.example` is committed; `.env*.local` is in `.gitignore`.
- Minimum variables: `EXPO_PUBLIC_APP_ENV` (`local` | `acceptance` | `staging` | `production`), `EXPO_PUBLIC_API_BASE_URL`.
- **No secrets in the application**: every `EXPO_PUBLIC_*` variable is embedded in the install package and anyone can read it.
  Third-party service secret keys must live on the backend.
- `ENV-06` → `npm run dev` points `EXPO_PUBLIC_API_BASE_URL` at Prism. The Android emulator reaches the server on the computer via
  `adb reverse tcp:<port> tcp:<port>`; the iOS simulator uses `localhost` directly.
- `OBS-06` → shortcuts (deep links to deep screens, the `/dev/gallery` route, test accounts) are enabled only when `EXPO_PUBLIC_APP_ENV` is not `production`.
- The `android/` and `ios/` directories are generated by `expo prebuild`, **not committed, not edited by hand**. Native configuration goes through `app.config.ts` and config plugins.

## 7. Designing for acceptance (OBS)

- `OBS-01` → the `Logger` port; the adapter writes each event as one JSON line via `console`, with a fixed prefix `APPLOG ` for filtering:
  `APPLOG {"ts":…,"level":…,"event":…,"module":…,"requestId":…}`. On Android this line goes to logcat (tag `ReactNativeJS`),
  on iOS it goes to the application process log.
- `OBS-03` → each use case logs `<usecase>.started`, `<usecase>.succeeded`, `<usecase>.failed` (with the domain error code). Do not log tokens, passwords, or personal data.
- `OBS-04` (replaces the liveness-check endpoint) → the application logs an `app.ready` event when the first screen has finished displaying, and the root element has `testID="app.ready"`.
- Uncaught JavaScript errors → a global error handler logs an `app.unhandled_error` event at `error` level (used for `VER-MOB-03`).

## 8. Acceptance (VER, VER-MOB)

### Tool check — `npm run doctor`

Runs and reports an error if any is missing: `node --version`, `npx expo-doctor`, `adb version`, `xcodebuild -version`,
`xcrun simctl help`, `xcrun devicectl --version`, `maestro --version`. If a tool is missing, **stop and report**; do not skip that platform.

### Acceptance artifact (`VER-06`)

Build in release configuration with `EXPO_PUBLIC_APP_ENV=acceptance` and `EXPO_PUBLIC_API_BASE_URL` pointing at Prism.

- Android:
  - `npx expo prebuild --platform android --clean`
  - `./gradlew assembleRelease` in `android/` → an `.apk` file in `android/app/build/outputs/apk/release/`
- iOS simulator:
  - `npx expo prebuild --platform ios --clean`
  - `xcodebuild -workspace ios/<Name>.xcworkspace -scheme <Name> -configuration Release -sdk iphonesimulator -derivedDataPath build/ios build`
    → an `.app` directory in `build/ios/Build/Products/Release-iphonesimulator/`
- iOS real device (only when `accept/devices.json` has a real device): build with `-sdk iphoneos` and a signature pre-configured by the user. The agent does not create or modify certificates.

### The four required operations (`VER-MOB-02`)

| Operation | Android (`adb`) | iOS simulator (`xcrun simctl`) | iOS real device (`xcrun devicectl`) |
|---|---|---|---|
| Install | `adb install -r <apk>` | `simctl install booted <.app>` | `devicectl device install app --device <id> <.app>` |
| Open | `adb shell monkey -p <package> -c android.intent.category.LAUNCHER 1` | `simctl launch booted <bundleId>` | `devicectl device process launch --device <id> --terminate-existing <bundleId>` |
| Open via deep link | `adb shell am start -W -a android.intent.action.VIEW -d "<scheme>://…" <package>` | `simctl openurl booted "<scheme>://…"` | `devicectl device process openURL --device <id> …` |
| Screenshot | `adb exec-out screencap -p > <file>.png` | `simctl io booted screenshot <file>.png` | `devicectl device capture screenshot --device <id> --destination <file>.png` |
| Element tree | `adb shell uiautomator dump` then `adb pull` | `maestro hierarchy` | `maestro hierarchy` if supported; otherwise use screenshots only |
| Collect logs | `adb logcat -c` before the run; `adb logcat -d` after, filtering `APPLOG` | `simctl spawn booted log stream --predicate 'process == "<Name>"'` written to a file | `devicectl device process launch --console …` written to a file |
| Reset data | `adb shell pm clear <package>` | `simctl uninstall booted <bundleId>` then reinstall | `devicectl device uninstall app --device <id> <bundleId>` then reinstall |

With `devicectl`, always add `--json-output <file>` and read the result from that JSON file; on-screen output is not stable between releases.

### Scripts and the three cross-check channels (`VER-03`)

- Scripts: each criterion `AC-xx` has one `.maestro/AC-xx-<name>.yaml` file. Run with
  `maestro test .maestro --format junit --output artifacts/acceptance/<run-id>/<platform>/junit.xml`.
  Scripts wait only on conditions (`assertVisible`, `extendedWaitUntil`), never time-based wait commands (`VER-10`).
- The **result** channel: assertions in the Maestro script + screenshots at the key steps.
- The **state** channel (`VER-MOB-04`):
  - Outgoing requests: taken from the Prism log. Prism checks each request against the spec; a request that violates the spec makes the criterion fail.
    Cross-check method, path, call count and `X-Request-Id` against the criterion.
  - Data on the device: a release build does not allow reading the application's storage area directly, so check through behavior —
    fully close the application, reopen it, and assert that the expected state persists (or is gone, for example after logout).
- The **log** channel: filter the `APPLOG` lines, parse the JSON, and check by `requestId`: all expected events present, in the correct order,
  no `error`-level events, no `app.unhandled_error`, no process crash traces (`VER-MOB-03`, `VER-04`).

### UI acceptance (`VER-UI-*`, `VER-MOB-07`)

File locations:

```
design/
  screens.json                # screen + state → design image, deep link to reach that state
  reference/                  # images exported from the design
accept/
  baselines/<platform>/<device>/<screen>--<state>--<mode>.png    # baseline images, committed
artifacts/acceptance/<run-id>/<platform>/ui/     # screenshots, diff images, element trees — not committed
```

- `VER-UI-01` → `design/screens.json` is the single list of screens that must be checked. A screen that exists in `src/app/` but is missing from this file makes `accept:run` fail.
- `VER-UI-02` → each entry in `screens.json` has a deep link (`OBS-06`) that goes straight to the screen in exactly that state; data states
  (empty, error, very long) are determined by the examples in the OpenAPI file, selected via Prism's `Prefer` header. Capture with Maestro's `takeScreenshot` command.
- `VER-UI-03` → stabilize before capturing:

  | Task | Android | iOS simulator |
  |---|---|---|
  | Disable animations | `adb shell settings put global animator_duration_scale 0` (and `window_animation_scale`, `transition_animation_scale`) | the application disables animations itself when `EXPO_PUBLIC_APP_ENV=acceptance` |
  | Fix the status bar | System UI demo mode (`adb shell am broadcast -a com.android.systemui.demo …`) | `simctl status_bar booted override …` |
  | In-app time | the `Clock` port returns a fixed time when `EXPO_PUBLIC_APP_ENV=acceptance` | same as Android |
  | Fonts | fonts bundled in the application, wait until loaded before `app.ready` | same as Android |

  `accept:run` captures each screen twice; if the two images differ, it reports "unstable screenshot" and stops, without comparing further.
- `VER-UI-04` →
  - Versus design: the agent opens each pair (screenshot, image in `design/reference/`) and records the result against a fixed list —
    layout, spacing, typography, color, icons, text content — in `ui/review.json` (each item: pass / deviation + description).
  - Versus baseline: pixel comparison with `pixelmatch` (or `odiff`), masking the status bar area; default threshold 0.1% of pixels differing.
    Exceeding the threshold → save the diff image, the criterion fails.
- `VER-UI-05` → `accept:run` never writes to `accept/baselines/`. A separate `accept:approve-baseline` command copies new images there and is run only by the approver.
  A screen without a baseline is recorded as "awaiting baseline approval", and does not count as passing.
- `VER-UI-06` → get the element tree + coordinates (`uiautomator dump` on Android, `maestro hierarchy` on iOS) and check with a script:
  every element with a `testID` lies entirely within the screen; no two interactive elements overlap; no element lies in an unsafe area.
- `VER-UI-07` → each screen with a list has an additional "very long" state in `screens.json`; each screen with dynamic text has an additional "longest text" state.
- `VER-UI-08` → two layers: lint (`no-color-literals`, `no-inline-styles`) blocks hard-coded values in code; at the image review step, the agent samples the background color and main text color
  from the screenshot and checks them against `shared/ui/tokens`.
- `VER-UI-09` → a script reads the element tree: every interactive element has an accessible label and a touch target no smaller than the platform minimum
  (recorded in `accept/ui-rules.json`). Contrast is computed from the token color pair each component uses, checked in `shared/ui` tests.
- `VER-UI-10` → the modes that must be captured, switched with commands:

  | Mode | Android | iOS simulator |
  |---|---|---|
  | Dark / light | `adb shell cmd uimode night yes` / `no` | `simctl ui booted appearance dark` / `light` |
  | Large text | `adb shell settings put system font_scale <factor>` | `simctl ui booted content_size <size>` |

  Landscape: not supported by default (locked to portrait in `app.config.ts`); if the product needs it, add it to `screens.json`.
- `VER-UI-11` → the `/dev/gallery` route displays each atom / molecule with every variant; it has its own entry in `screens.json` and is captured and baseline-compared like a screen.
- `VER-MOB-07` → add two scripts for each screen that has an input field: tap the last field, assert that the field and the submit button remain visible while the keyboard is open.
  The device matrix must include at least one device with a notch / dynamic island and one device with a gesture navigation bar.

### The three acceptance commands

- `accept:reset` — restarts Prism, clears application data, clears device logs, opens the application and waits for `app.ready`.
- `accept:run` — for each device in `accept/devices.json`: `accept:reset` → run the scripts → collect screenshots, device logs, Prism logs into
  `artifacts/acceptance/<run-id>/<platform>/`. Exit code is non-zero if any criterion fails.
- `accept:report` — reads the JUnit + logs, generates `artifacts/acceptance/<run-id>/report.md` following the table in `VER-11`.
  A criterion with no corresponding script is recorded as "not yet accepted".

### Matrix to check (`VER-MOB-05`)

Declared in `accept/devices.json`, with no version numbers written in this file:

- Android: one emulator at the lowest OS version that `app.config.ts` allows, one at the latest version.
- iOS: one simulator at the lowest version that `app.config.ts` allows, one at the latest version.
- Each platform: one small screen and one large screen.

Mobile-specific cases, at least one script for each:

| Case | Android | iOS simulator |
|---|---|---|
| Network loss | `adb shell svc wifi disable` and `adb shell svc data disable` | stop Prism (the simulator uses the computer's network) |
| Go to background and reopen | `adb shell input keyevent KEYCODE_HOME`, then reopen | Maestro's `pressKey: Home` command, then `simctl launch` |
| Deny permission | `adb shell pm revoke <package> <permission>` | `simctl privacy booted revoke <service> <bundleId>` |
| Killed by the system and reopened | `adb shell am force-stop <package>`, then open | `simctl terminate booted <bundleId>`, then open |

## 9. Exceptions to PRINCIPLES.md

- **`ENV-07` (Docker per environment)** — does not apply to the mobile application itself: the application is built with native tools on the machine
  and does not run in a container. Docker is only optional for running Prism.
- **`ENV-08` (one artifact passes through every environment)** — cannot be kept: `EXPO_PUBLIC_*` variables are embedded at build time, so each environment is a separate build.
  Compensation: every build originates from the **same commit**, differing only in the environment variable file.
- **`ENV-09` (database migration)** — applies only if the application has an on-device database; in that case the migration must run at startup and have an upgrade-from-old-version test.
- **`OBS-04` (liveness-check endpoint)** — replaced by the `app.ready` signal (section 7).
- **`IOC-03` (service locator forbidden)** — React has no constructors for components, so the `presentation` layer obtains use cases through React Context.
  Limit: only hooks in `presentation/hooks/` may read that Context; `domain`, `application`, `infrastructure` still receive dependencies via parameters.
- **`STR-01`** — adds the `src/app/` directory required by Expo Router; it is treated as `presentation` and contains no logic (`STK-02`).
- **`VER-MOB-01` on a real device** — optional; emulators and simulators are mandatory. Signing and provisioning profiles for real devices are supplied by the user.
- **`VER-BE-*`, `API-*`** — not part of this stack.
