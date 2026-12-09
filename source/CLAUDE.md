# Rules for `source/`

BrighterScript modules: shared utilities and the orchestration that doesn't live in components. See [docs/architecture/bootstrap.md](../docs/architecture/bootstrap.md) for the entry point and global setup, and [docs/architecture/api.md](../docs/architecture/api.md) for how the API layer is built.

## File scoping

- **`source/` is BrighterScript only.** No XML files here.
- Files in `source/` share one scope: code in any `source/*.bs` can call any other `source/*.bs` function without `import`.
- To use `source/` code from a component, add `import "pkg:/source/<path>.bs"`. Always root the path at `pkg:/`, never relative.

## Render thread protection

- Anything that does I/O runs on a Task thread: network and large file reads, and any large or repeated registry I/O. A small registry write on a user action (a setting, a recent search) is the exception (decision `search-history-render-thread-write`). Which thread is which (there are three, and the main thread is not the render thread): [threading.md](../docs/architecture/threading.md).
- What a node access costs depends on the calling thread: [roku-runtime.md](../.claude/rules/roku-runtime.md), which loads with this file.
- **Start that Task with `launchTask(node)`** (`source/utils/tasks.bs`); `no-raw-run` fails the build on a raw `control = "RUN"`. A `source/*.bs` file that calls `launchTask` and is also imported by a component must `import "pkg:/source/utils/tasks.bs"` itself, or that component's scope won't resolve it.
- **Never launch one Task per item** (`no-task-fanout`). Serve every item from one orchestrator Task over [`apiPipeline`](api/apiPipeline.bs) instead.
- **A run that can restart while the previous one is in flight needs a new Task node:** `replaceTask()` and `isCurrentTaskEvent()` from `source/utils/tasks.bs`, held by `no-same-node-relaunch`. The full rule is in [`components/CLAUDE.md`](../components/CLAUDE.md).
- HTTP: build the request with `GetApi().Build*Request()` and send it through one of [api.md's five call patterns](../docs/architecture/api.md#the-five-call-patterns): `fetchRes` or `fetchJson` from a Task, `fetchAsync` from a component, `SubmitSideEffect` for a write nobody reads, a dedicated Task, or `apiPipeline`.
- Four `ApiClient` methods still call synchronously: `AuthenticateByName`, `GetUser`, `GetPublicUsers` and `GetDisplayPreferences`, all on the sign-in path. They run on the main thread, where a promise's observer never fires ([api.md](../docs/architecture/api.md#the-synchronous-methods-left)). **Don't add new synchronous API calls.**

## Logging

- In a component or class, create the logger in init: `m.log = new log.Logger("Name")`. A free function in `source/*.bs` can't count on an `m.log`, so `print` is allowed there, and the `print-locations` plugin skips it.
- See [docs/architecture/logging.md](../docs/architecture/logging.md) for the levels and [build-and-tooling.md](../docs/architecture/build-and-tooling.md) for plugin opt-outs.
- **Never concatenate values into a log or print message; use the multi-argument form.** In BrightScript, `+` does not turn a boolean (and several other types) into a string, so `"" + someBool` raises `ERR_TM` at runtime. Lint doesn't catch it; only running it on a device does.
  - `print`: separate the label and values with `;` (or `,`): `print "channels="; channelCount; " codec="; codec`
  - `m.log.*`: pass label and value pairs as separate arguments: `m.log.debug("channels", channelCount, "codec", codec)`
- **Log IDs, never titles, names or secrets, and give an `m.log.*` call at most eight values after its message.** `log-personal-text`, `log-secret-value` and `log-too-many-values` fail the build, and each says what to do instead.

## What lives where

| Path | Purpose |
|---|---|
| `source/api/` | The API client, the Task pool and per-domain helpers. Has its own `CLAUDE.md`. |
| `source/utils/` | Cross-cutting utilities (translation, config, registry, languages and more). Has its own `CLAUDE.md`. |
| `source/data/` | The data transformers: `JellyfinDataTransformer` for items, `SessionDataTransformer` for the user's Configuration and Policy. |
| `source/GridView/` | Grid presenters per library type, and the grid's paging and query helpers. |
| `source/home/` | Home's row loading and failure handling. |
| `source/extras/` | The details screen's extras rows. |
| `source/logging/` | The logger (`log.Logger`, `log.initializeLogManager`), adopted from roku-log and owned here; its README lists every change from upstream. The manager node is in `components/logging/`. |
| `source/remotecontrol/` | Remote-control commands and their dispatch. |
| `source/syncplay/` | The pure SyncPlay layer: no node, no HTTP. Has its own `CLAUDE.md`. |
| `source/enums/` | Enum constants. |
| `source/constants/` | Shared constants (timeouts, sizes, layouts). |
| `source/roku_modules/` | Libraries vendored by ropm. Git ignores them and they are regenerated on install, so never edit them. |
| `source/main.bs` | The entry point, global setup and the main event loop. See [docs/architecture/bootstrap.md](../docs/architecture/bootstrap.md). |
| `source/loginRouter.bs`, `source/replayRoute.bs` | Main-thread sign-in and deep-link routing. See [bootstrap.md](../docs/architecture/bootstrap.md). |
| `source/deepLink.bs` | Deep-link predicates with no dependencies, safe from both the main thread and a component. |
| `source/libraryViewFactory.bs` | Maps a library item to the presenter `BaseGridView` uses. |
| `source/migrations.bs` | Registry-schema migrations. See [docs/architecture/migrations.md](../docs/architecture/migrations.md). |
| `source/showScenes.bs` | One router-agnostic helper, the performance beacon. |
