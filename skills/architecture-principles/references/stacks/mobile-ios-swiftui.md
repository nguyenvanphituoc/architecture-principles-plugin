# Stack profile — Mobile: native iOS with SwiftUI

Maps the rules in [PRINCIPLES.md](../PRINCIPLES.md) to concrete tooling for a native iOS codebase.
When this file conflicts with PRINCIPLES.md, PRINCIPLES.md wins — except for the items listed under "Exceptions".

## 1. Role and scope

- Role: a native iOS application, a standalone codebase. It can only be built on macOS with Xcode.
- Layers present: `domain`, `application`, `infrastructure`, `presentation`, `main`.
- The only thing received from the backend: the `openapi.yaml` file (`API-02`).
- Rule groups that apply: DEP, STR, COM, IOC, DOM, UI, STK, LNT, TST, ENV, OBS, VER (general), VER-UI, VER-MOB (iOS part), AGT.

## 2. Version policy

This file **does not specify any version**. Rules for the agent:

- When setting up the codebase, use the latest stable Xcode installed on the machine, the latest Swift language mode that Xcode supports, and the latest stable version of each library.
- The chosen versions are **pinned in the codebase itself** (`ENV-01`, `STK-04`), not written back into this file:
  - Xcode: the `.xcode-version` file
  - Swift language mode and minimum iOS version: `Package.swift` and `project.yml`
  - libraries: a committed `Package.resolved`
  - command-line tools not bundled with Xcode: the `.mise.toml` file
- The syntax of `xcodebuild`, `xcrun simctl`, `xcrun devicectl`, `xcrun xcresulttool` changes between Xcode versions: before the first use,
  the agent runs `<command> --help` (or `help`) and uses the exact syntax the machine has. The commands in section 8 are reference forms.

## 3. Chosen tools

| Task | Tool | Notes |
|---|---|---|
| Language | Swift, strict concurrency checking, warnings treated as errors | `DOM-05` |
| UI | SwiftUI | UIKit only behind a wrapper in `DesignSystem` when SwiftUI cannot do it |
| Module split | Local Swift Packages, **each layer is a target** | the compiler enforces the dependency rule (`DEP-04`) |
| Project file generation | XcodeGen (`project.yml`) | the `.xcodeproj` directory is not committed and not edited by hand |
| Library management | Swift Package Manager | no CocoaPods / Carthage |
| Command-line tools | mise (`.mise.toml`) | XcodeGen, lefthook, cocogitto — installed locally per project |
| Parser | `Codable` for DTOs + validated initializers of value objects | `DOM-02` |
| Dependency injection | hand-written factories | see section 5 |
| API client | `swift-openapi-generator` (build plugin) + `swift-openapi-urlsession` | generated at build time from `openapi.yaml` |
| State | `@Observable` view models running on `@MainActor`, holding a single state `enum` | no global store |
| Navigation | `NavigationStack` with a typed route `enum` | deep links are parsed into routes |
| On-device storage | Keychain (secrets), `UserDefaults` / SwiftData (non-sensitive) | always behind a port |
| Formatter | `swift format` (bundled with Xcode) | |
| Linter | SwiftLint (Swift Package plugin) with custom rules | `IOC-07`, `UI-05` |
| Git hooks | lefthook + cocogitto (`cog verify`) | `LNT-03`, no Node needed |
| Unit tests | Swift Testing | `domain`, `application` run with `swift test` on macOS, no simulator needed |
| Component image comparison | `swift-snapshot-testing` | `VER-UI-11` |
| Flow and UI acceptance | XCUITest run with `xcodebuild`, results read with `xcresulttool` | `VER-MOB-01` |
| Logging | `os.Logger`, the content is a single JSON line | `OBS-01` |
| Mock server | Prism run with Docker, built from the OpenAPI file | `ENV-06`, `VER-06` |

Reason for the choice (`STK-03`): splitting layers into Swift Package targets means a wrong-direction `import` **does not compile**, which is stronger than lint.
XCUITest is the platform's own tool: it can read element coordinates, has a built-in accessibility audit, and runs entirely from the command line,
so no external scripting tool needs to be added.

## 4. Directory structure (`STR-01`)

```
App/                              # application target — this is `main`
  <Name>App.swift                 # @main
  CompositionRoot.swift           # factories: build adapter → use case → view model for each module
  AppConfig.swift                 # parse configuration once
  Config/                         # Local.xcconfig, Acceptance.xcconfig, Staging.xcconfig, Production.xcconfig
  Resources/                      # Assets, String Catalog, fonts
Packages/Modules/
  Package.swift                   # declares targets and the dependencies between them — source of truth for the dependency rule
  Sources/
    SharedKernel/                 # base error, shared ports: AppClock, IdGenerator, AppLogger
    DesignTokens/                 # colors, spacing, typography, corner radii
    DesignSystem/
      Atoms/  Molecules/  Organisms/  Templates/
    APIClient/                    # openapi.yaml + generator config; code generated at build time
    Platform/                     # shared adapters: logger, clock, ID generation, Keychain, HTTP session
    <Module>Domain/               # entities, value objects, domain errors — pure Swift
    <Module>Application/          # use cases, ports (protocols), DTOs
    <Module>Infrastructure/       # adapters: API calls, storage; Fakes/ directory
    <Module>Presentation/         # Screens/ ("pages" level), ViewModels/, Components/ (module-specific organisms), Routes
  Tests/                          # one test target for each source target
AcceptanceTests/                  # XCUITest target
  Specs/                          # AC-xx-<name>.swift — flow scenarios
  UI/                             # scenarios that capture and check the UI
  Support/                        # launch the app, wait until ready, capture screenshots, check layout
Tools/                            # Swift Package that runs on the machine: image comparison, log reading, report generation
design/
  screens.json                    # screens + states → design images, deep link to reach that state
  reference/
accept/
  devices.json                    # matrix of simulators that must be checked
  baselines/<device>/             # baseline images, committed
artifacts/acceptance/             # evidence per run — not committed
project.yml  Makefile  .mise.toml  .swiftlint.yml  .swift-format  lefthook.yml  .xcode-version
```

## 5. Rule → implementation mapping

### Dependencies and boundaries (DEP, COM)

- `DEP-01`, `DEP-02` → dependencies between targets are declared in `Package.swift`, following this table:

  | Target | May depend on |
  |---|---|
  | `<Module>Domain` | `SharedKernel` |
  | `<Module>Application` | `<Module>Domain`, `SharedKernel`, and `<OtherModule>Application` when it needs to call another module |
  | `<Module>Infrastructure` | `<Module>Application`, `<Module>Domain`, `SharedKernel`, `Platform`, `APIClient` |
  | `<Module>Presentation` | `<Module>Application`, `<Module>Domain`, `DesignSystem`, `SharedKernel` |
  | `DesignSystem` | `DesignTokens` |
  | `Platform` | `SharedKernel` |
  | `App` | all |

- `DEP-04` → three layers of checks:
  - Compiler: `import`ing an undeclared target is a build error (enable explicit module builds in `project.yml`).
  - A test in `Tools/` reads `Package.swift` (via `swift package dump-package`) and compares the dependency graph against the table above; a mismatch is a failure.
  - SwiftLint for what the compiler cannot block (system frameworks), see the items below.
- `DEP-03`, `UI-07` → path-based SwiftLint rules: in `*Domain/` and `*Application/`, `import SwiftUI`, `UIKit`, `SwiftData`, `OSLog`, `Combine` are forbidden;
  only `Foundation` is allowed. These two kinds of targets declare no platform of their own so that tests can run on macOS.
- `IOC-07` → SwiftLint rule in `*Domain/` and `*Application/`: forbid `Date()`, `Date.now`, `UUID()`, `print(`, `URLSession`, `UserDefaults`, `.random(`.
- `UI-04` → only `*Infrastructure` depends on `APIClient`; views and view models never see `URLSession` or OpenAPI-generated types.
- `DEP-06` → Swift's access levels are the module's public API: only use case protocols, DTOs and the necessary domain types are `public`; everything else stays `internal`.
  Other modules may depend only on the `<Module>Application` target.
- `COM-02` → Swift Package rejects circular dependencies between targets.
- `COM-05` → client code is generated at build time from `Sources/APIClient/openapi.yaml`; no generated code is committed, so it cannot drift from the spec.

### Interfaces, IoC, DI (IOC)

- `IOC-01`, `IOC-02` → a port is a `protocol` (with `Sendable`) in `<Module>Application/Ports/`, named by behavior
  (`OrderGateway`, `SessionStore`) — not `URLSessionOrderClient`, `KeychainService`. Signatures do not expose framework types.
- `IOC-03`, `IOC-05` → a use case is a `struct` that receives ports through its initializer. `CompositionRoot` has one `make<Module>Module(deps)` function per module,
  returning functions that build view models.
- `IOC-04` → the `App` target is the only composition root; only it knows the concrete types of adapters.
- A view receives the view model (or a function that builds the view model) **through its initializer**. `@Environment` is used only for purely visual values (color palette, font size),
  not for obtaining use cases or adapters — to avoid turning it into a service locator.
- `IOC-08` → app-lifetime: HTTP session, logger, login session store. Screen-lifetime: view models.
- `IOC-09` → each port has a fake in `<Module>Infrastructure/Fakes/`, used for tests and for SwiftUI Previews.
- `OBS-02` → the API adapter attaches an `X-Request-Id` header (generated from the `IdGenerator` port) to every request, via a client middleware, and writes it to the log.

### Domain (DOM)

- `DOM-02` → external data is parsed at: API responses (generated types → mapper in `Infrastructure` → entity), deep links and route parameters
  (parser in `Presentation/Routes`), data read from storage (inside the adapter), configuration (`AppConfig`), push notification payloads.
- `DOM-04` → each business concept is a `struct` with a failable initializer (`init(_:) throws`); bare `String` / `Int` are not passed across use case boundaries.
  State is an `enum` with associated values, not multiple `Bool` flags.
- `DOM-05` → `!` (force unwrap), `try!`, `as!`, `fatalError` are forbidden outside `App/` — blocked by SwiftLint.
- `DOM-06` → use cases throw typed errors (`throws(<Module>Error)`) or return `Result`. View models convert error codes to String Catalog string keys through a single lookup table.
- `DOM-07` → three separate types: OpenAPI-generated types (`APIClient`), entities (`Domain`), display state (`Presentation`); mappers at the two boundaries.
- `DOM-09` → money uses `Decimal` or integers in the smallest unit; time is kept in UTC and only formatted by time zone in the view.

### UI (UI)

- `UI-01` → `DesignSystem/{Atoms,Molecules,Organisms,Templates}` + `<Module>Presentation/{Components,Screens}`.
  The level ordering inside `DesignSystem` is checked by a test in `Tools/` that reads the types used in each directory.
- `UI-02` → `DesignSystem` depends on no business target, so atoms / molecules cannot reach use cases or view models.
- `UI-03` → only `Screens/` holds view models. Organisms and templates receive values and closures.
- Each view model holds exactly one screen state `enum`: loading, empty, has data, error — the screen is drawn with a `switch`, so no state is missing (`VER-UI-02`).
- `UI-05` → colors come from the Asset Catalog via `DesignTokens`; SwiftLint rules outside `DesignTokens/` forbid: `Color(red:`, `Color(hex`, `Color(#colorLiteral`,
  `.font(.system(size:`, and `.padding(` / `.frame(` / `.cornerRadius(` with hard-coded numbers.
- `UI-08` → each atom / molecule has a `#Preview` for every variant; a `Gallery` screen (present only in non-production configurations) lists them all.
- `OBS-05` → every interactive element has an `accessibilityIdentifier` of the form `<screen>.<element>` and an accessibility label. Scenarios select only by identifier.
- Displayed text comes from the String Catalog; there are no hard-coded strings in views.

### In-code testing (TST)

- `TST-01`, `TST-02` → Swift Testing, run with `swift test` in `Packages/Modules` (on macOS, fast, no simulator needed). Use cases run with fakes.
- `TST-03` → API adapters are tested against a running Prism; storage adapters are tested on a simulator. The real and fake implementations go through the same contract test suite.
- `TST-04` → view models are tested with Swift Testing using fake use cases; UI components are tested with `swift-snapshot-testing` (run on a simulator via `xcodebuild test`).

### Commands (ENV-05, LNT)

Commands are wrapped in a `Makefile` (names use hyphens because `make` does not accept colons):

| Command | What it does |
|---|---|
| `make bootstrap` | `mise install`, install git hooks, `xcodegen generate`, fetch libraries |
| `make dev` | run Prism, build the Local configuration, install and launch on the simulator |
| `make lint` | `swift format lint --strict` + SwiftLint `--strict` |
| `make format` | `swift format` overwrites files |
| `make typecheck` | build all targets with warnings treated as errors |
| `make test` | `swift test` for pure targets + `xcodebuild test` for targets that need a simulator |
| `make build` | build the Production configuration (unsigned when running in the CI check) |
| `make doctor` | check that tools are installed (section 8) |
| `make accept-reset` / `accept-run` / `accept-report` | acceptance (section 8) |
| `make accept-approve-baseline` | copy new images over the baseline images — run only by the approver |

- `LNT-03` → lefthook: `pre-commit` runs `swift format lint` + SwiftLint on staged files; `commit-msg` runs `cog verify`, with the module name as the scope.
- `LNT-04` → CI (macOS machine) runs: `make bootstrap`, `lint`, `typecheck`, `test`, `build`, then acceptance.

## 6. Environment and configuration (ENV)

- `ENV-01`, `ENV-02` → no global tool installs: everything other than Xcode goes through `.mise.toml` or Swift Packages. The `.xcodeproj` directory and `DerivedData` are not committed.
- `ENV-03` → each build configuration has an `.xcconfig` file; values go into `Info.plist`, and `AppConfig` parses them **once at startup**,
  stopping with a clear message if wrong. Nowhere else reads `Bundle.main.infoDictionary` or `ProcessInfo`.
- Four build configurations: `Local`, `Acceptance`, `Staging`, `Production`. `Acceptance` uses the same optimization level as `Production`.
- Minimum values: `APP_ENV`, `API_BASE_URL`, bundle identifier (different per environment so they can be installed side by side).
- `ENV-04` → `Config/Example.xcconfig` is committed; files containing machine-specific values are in `.gitignore`.
- **No secrets in the app**: every value in the installation bundle is readable. Third-party service secret keys live in the backend.
- `ENV-06` → Prism runs on the machine; the simulator uses `localhost` directly. The exception allowing HTTP to the local network is declared only in the `Local` and `Acceptance` configurations.
- `OBS-06` → shortcuts exist only when `APP_ENV` is not `production`: deep links into deep screens, the `Gallery` screen, and launch arguments
  (`-accept-scenario <name>`, `-accept-fixed-clock <instant>`, `-accept-disable-animations`) that `AppConfig` reads only in the `Acceptance` configuration.

## 7. Designing for acceptance (OBS)

- `OBS-01` → the `AppLogger` port; the adapter writes through `os.Logger` with `subsystem` set to the bundle identifier, `category` set to the module name, and the content a single JSON line:
  `{"ts":…,"level":…,"event":…,"module":…,"requestId":…}`. Fields put into the log must be explicitly marked public; the default is private.
- `OBS-03` → each use case writes `<usecase>.started`, `<usecase>.succeeded`, `<usecase>.failed` (with the domain error code). No tokens, passwords, or personal data are logged.
- `OBS-04` (replaces the liveness-check endpoint) → the app writes an `app.ready` event when the first screen has finished displaying, and the root view has the identifier `app.ready`.
- Uncaught errors → write an `app.unhandled_error` event at `error` level (used for `VER-MOB-03`).

## 8. Acceptance (VER, VER-MOB, VER-UI)

### Tool check — `make doctor`

Runs and reports an error if any are missing: `xcodebuild -version` (matches `.xcode-version`), `xcrun simctl help`, `xcrun xcresulttool --help`, `xcrun devicectl --version`,
`mise --version`, `docker --version`, and every simulator in `accept/devices.json` already exists (create it with `simctl create` if missing). If a tool is missing, **stop and report**.

### Acceptance artifacts (`VER-06`)

- Build once, run many times:
  `xcodebuild build-for-testing -project <Name>.xcodeproj -scheme <Name> -configuration Acceptance -destination 'generic/platform=iOS Simulator' -derivedDataPath build/`
  → produces the `.app` directory and the `.xctestrun` file.
- Run on each simulator:
  `xcodebuild test-without-building -xctestrun <file>.xctestrun -destination 'platform=iOS Simulator,id=<udid>' -resultBundlePath artifacts/acceptance/<run-id>/<device>/result.xcresult`
- Do not run acceptance on the `Local` configuration, and do not run acceptance with SwiftUI Preview.
- Real device (only when `accept/devices.json` has one): build with signing preconfigured by the user. The agent does not create or modify certificates or provisioning profiles.

### The four mandatory operations (`VER-MOB-02`)

| Operation | Simulator (`xcrun simctl`) | Real device (`xcrun devicectl`) |
|---|---|---|
| Install | `simctl install <udid> <.app>` | `devicectl device install app --device <id> <.app>` |
| Launch | `simctl launch <udid> <bundleId> [arguments]` | `devicectl device process launch --device <id> --terminate-existing <bundleId>` |
| Open via deep link | `simctl openurl <udid> "<scheme>://…"` | `devicectl device process openURL --device <id> …` |
| Screenshot | `simctl io <udid> screenshot <file>.png` | `devicectl device capture screenshot --device <id> --destination <file>.png` |
| Element tree + coordinates | from XCUITest (`debugDescription`, `frame`) | from XCUITest |
| Collect logs | `simctl spawn <udid> log stream --style ndjson --predicate 'subsystem == "<bundleId>"'` written to a file | `devicectl device process launch --console …` written to a file |
| Read app data | `simctl get_app_container <udid> <bundleId> data` | `devicectl device copy from …` |
| Reset data | `simctl uninstall <udid> <bundleId>` then reinstall; for a fully clean state use `simctl erase <udid>` | `devicectl device uninstall app …` then reinstall |

With `devicectl`, always add `--json-output <file>` and read the result from that JSON file; on-screen output is not stable between releases.

### Scenarios

- Each `AC-xx` criterion is a test class in `AcceptanceTests/Specs/`. The scenario launches the app with the scenario's launch arguments and waits for the `app.ready` identifier.
- Wait on conditions (`waitForExistence`, conditional expectations); `sleep` is forbidden — blocked by SwiftLint in `AcceptanceTests/` (`VER-10`).
- `AcceptanceTests` depends on no target of the application: it knows only identifiers, criteria and contracts.
- Machine-readable results (`VER-05`): `xcrun xcresulttool get test-results summary --path <result.xcresult>` and `… get test-results tests …` return JSON;
  images and attachments are obtained with `xcrun xcresulttool export attachments`.

### Three cross-check channels (`VER-03`)

- The **result** channel: XCUITest assertions + screenshots attached at key steps.
- The **state** channel (`VER-MOB-04`):
  - Outgoing requests: taken from Prism's log. Prism checks each request against the spec; a request that violates the spec fails the criterion.
    Compare method, path, call count and `X-Request-Id` against the criterion.
  - Data on the device: on the simulator, read the app's data directory directly before and after (configuration files, local database) and compare.
    The Keychain cannot be read directly, so check by behavior: fully terminate the app, reopen it, and assert the session is still there (or gone after logout).
- The **log** channel: read the ndjson file, take the content field, parse the JSON, check by `requestId`: all expected events are present, in the right order,
  no `error` level, no `app.unhandled_error`, and no new crash report for the app during the run (`VER-MOB-03`, `VER-04`).

### UI acceptance (`VER-UI-*`, `VER-MOB-07`)

- `VER-UI-01` → `design/screens.json` is the single list of screens that must be checked. A test in `Tools/` fails when the route `enum` has a case that this file lacks.
- `VER-UI-02` → each entry has a deep link + an `-accept-scenario` parameter to reach the exact state; the data for the state is determined by the examples in the OpenAPI file.
  Scenarios in `AcceptanceTests/UI/` capture with `XCUIScreen.main.screenshot()` and attach it with the name `<screen>--<state>--<mode>`.
- `VER-UI-03` → fix things before capturing: `simctl status_bar <udid> override …` (time, battery, signal); the `-accept-disable-animations` and `-accept-fixed-clock` parameters;
  language and region set via launch arguments; fonts bundled in the app. Each screen is captured twice; if the two images differ, report "unstable image" and stop.
- `VER-UI-04` →
  - Against the design: the agent opens each pair (screenshot, image in `design/reference/`) and records the result against a fixed list —
    layout, spacing, typography, color, icons, text content — in `ui/review.json`.
  - Against the baseline image: images exported from `.xcresult` are compared pixel by pixel with `accept/baselines/` using a tool in `Tools/`, masking the status bar region;
    the default threshold is 0.1 % of pixels differing. Exceeding the threshold → save the diff image, the criterion fails.
- `VER-UI-05` → `accept-run` never writes to `accept/baselines/`, and runs `swift-snapshot-testing` in a mode that does not record new images.
  Only `accept-approve-baseline` (run by the approver) updates baseline images. A screen without a baseline image is recorded as "awaiting baseline approval".
- `VER-UI-06` → in XCUITest, for every element with an identifier: its `frame` lies entirely within the window frame and within the safe area; no two interactive elements
  intersect; interactive elements must be `isHittable`.
- `VER-UI-07` → "very long" and "empty" states for every screen that has a list or dynamic text; add one more capture pass with the argument `-NSDoubleLocalizedStrings YES`
  (the system doubles the length of every localized string) to catch truncated text.
- `VER-UI-08` → two layers: the SwiftLint rules in section 5 block hard-coded values in code; at the image review step, the agent samples the background color and main text color on the screenshot and compares them with `DesignTokens`.
- `VER-UI-09` → every screen × state calls XCUITest's `performAccessibilityAudit()` (contrast, hit areas, labels, truncated text, Dynamic Type); there must be no issues.
- `VER-UI-10` → modes that must be captured: light / dark (`simctl ui <udid> appearance dark|light`), enlarged text (`simctl ui <udid> content_size <size>`,
  including the largest accessibility size). Landscape and iPad: not supported by default; if the product needs them, add them to `screens.json` and `devices.json`.
- `VER-UI-11` → each atom / molecule has a `swift-snapshot-testing` test for every variant × light / dark × two text sizes; the `Gallery` screen has its own entry in `screens.json`.
- `VER-MOB-07` → for each screen with input fields: tap the last field, assert that the field and the submit button are still `isHittable` when the keyboard is open.
  The device matrix has at least one device with a Dynamic Island and one with the smallest supported screen.

### Matrix to check (`VER-MOB-05`)

Declared in `accept/devices.json`, with no version numbers written in this file:

- One simulator at the lowest iOS version that `project.yml` allows, and one at the latest.
- One device with the smallest supported screen and one with the largest.

Mobile-specific cases, at least one scenario each:

| Case | How to create it on the simulator |
|---|---|
| Network loss | stop Prism (the simulator uses the computer's network) |
| Go to background then reopen | `XCUIDevice.shared.press(.home)`, then `app.activate()` |
| Killed by the system then reopened | `simctl terminate <udid> <bundleId>`, then launch |
| Deny / grant / reset permission | `simctl privacy <udid> revoke|grant|reset <service> <bundleId>` |
| Receive a push notification | `simctl push <udid> <bundleId> <payload>.apns` |
| Open from a deep link when the app is closed and when it is running | `simctl openurl <udid> "<scheme>://…"` |

### The three acceptance commands

- `accept-reset` — restart Prism; for each simulator: uninstall the app, reinstall, clear old status bar overrides, start logging.
- `accept-run` — build once → for each device in `accept/devices.json`: `accept-reset` → `test-without-building` → export images and attachments,
  device logs, and Prism logs into `artifacts/acceptance/<run-id>/<device>/`. Exit code non-zero if any criterion fails.
- `accept-report` — read the `xcresulttool` JSON + logs + `ui/review.json`, generate `artifacts/acceptance/<run-id>/report.md` following the table in `VER-11`.
  A criterion with no corresponding scenario is recorded as "not yet accepted".

## 9. Exceptions to PRINCIPLES.md

- **`STR-01`** — layers are **Swift Package targets** instead of subdirectories within one module: `<Module>Domain`, `<Module>Application`, …
  Reason: so the compiler enforces the dependency rule. The `contracts/` directory is replaced by the `APIClient` target because the code-generation plugin requires the spec file to live inside the target.
- **`ENV-06` (hot reload)** — native iOS has no hot reload for a running app. Replaced by: SwiftUI Preview for each component and screen
  (using the fakes from `IOC-09`), and `make dev` to rebuild, install and launch on the simulator with one command.
- **`ENV-07` (Docker per environment)** — does not apply to the app itself; Docker is used only to run Prism.
- **`ENV-08` (one artifact passes through every environment)** — cannot be kept: configuration is embedded at build time. Compensation: all builds originate from the **same commit**,
  differing only in the `.xcconfig` file, and `Acceptance` uses the same optimization settings as `Production`.
- **`ENV-09` (database migration)** — applies only if the app has an on-device database; in that case there must be an upgrade test from the previous release's data store.
- **`OBS-04` (liveness-check endpoint)** — replaced by the `app.ready` marker (section 7).
- **`OBS-06` / launch arguments** — the `Acceptance` configuration accepts arguments that fix the clock and disable animations. This is acceptance-only code;
  it must be excluded from the `Production` configuration with a compile-time condition, and a test checks that the `Production` build ignores those arguments.
- **`VER-MOB-01` on real devices** — optional; the simulator is mandatory. Signing for real devices is supplied by the user.
- **`VER-MOB-05` (both Android and iOS)** — this stack is iOS only.
- **`VER-MOB-06` (Maestro)** — not used; XCUITest takes the scenario-running role.
- **`LNT-03`** — uses lefthook + cocogitto instead of Husky + commitlint so the codebase does not depend on Node.
- **`VER-BE-*`, `API-*`, `VER-WEB-*`** — not part of this stack.
