# Independent SQLite consumer recheck — 2026-12-16

Tested commit: `c201e36783a91bacdff358a366ee16e3e4be600b`.
Result: **first request, persistence across OS-process restarts, and public
shutdown pass without consumer workarounds** on the tested Windows matrix.

This follows the [original onboarding failures](./agent-onboarding-2026-12-16.md)
and the [implementation validation](./sqlite-lifecycle-2026-12-16.md).
Unlike the implementation check, this run starts separate application processes
to verify persistence. The earlier reports remain historical records.

## Isolation and installed packages

An independent local Git clone was created with `--no-hardlinks`, without its
node_modules. The unchanged clone was packed with npm; the archive was installed
into a separate new npm project with ordinary registry dependencies. No sibling
core override or npm link was used. Source and installed SHA-256 hashes match
for the store implementation, session model, entry point, declarations and
package.json. Both the store and core are real installed directories, as are
the explicitly installed drivers and middleware.

The tested store is the **checkout archive** of connect-caminte 1.0.0 at the
commit above; this does not assert that the fix has been published to npm.
The core dependency was the published caminte 1.0.1. Other resolved packages:
sqlite3 6.0.1, express-session 1.19.0, Express 4.22.3 and Express 5.3.0 via its
npm alias. Packaging/installation used Node 20.19.4 and npm 10.8.2.

The separate consumer harness imports only the installed public store factory
and express-session. It creates a SQLite store and mounts middleware immediately.
It does not access Session, private schema/client/timers, call autoupdate or
cleanup, patch methods, poll readiness, or delay requests for database startup.
It waits only for the HTTP listening callback before making the first request.
Its HTTP/process timeouts detect failures; they do not postpone requests.

## Scenarios

Each Express/runtime combination repeats the following chain three times on
a new SQLite file. The cookie is carried between processes in a harness file:

1. Process A starts an app. Its first request creates a session with views=1;
   another request reads 1, and an update saves 2. The HTTP server closes, then
   the store shuts down and the process exits naturally.
2. Process B starts with the same database and cookie. Its first request reads
   2 and a subsequent update saves 3. It shuts down and exits naturally.
3. Process C restarts again. Its first request reads 3; logout destroys the
   session, the old cookie reads 0, and a new session starts at 1.

PID assertions and the parent waiting for each child's exit distinguish these
restarts from merely recreating a store/server in the same process.

Every process stops its HTTP server before invoking concurrent public
shutdown/close/shutdown calls, followed by another close. All four callbacks
must succeed. After completion the SQLite file must be nonempty and renamable
and must be restored to its original name for the next process.

An additional process per Express/runtime configuration shuts down immediately
after construction, without any HTTP request or readiness wait. It exercises
the same concurrent/repeated public closure sequence and file checks.

All children must exit naturally with status 0, no termination signal and
empty stderr. Store error events must remain empty. There is no force-exit in
the worker; the parent timeout would fail the run rather than count it as a pass.

## Results

| Runtime, Windows x64 | Express 4 | Express 5 | Total child processes |
|----------------------|-----------|-----------|-----------------------|
| Node 20.19.4 | 3 restart chains + immediate shutdown passed | Same | 20 passed |
| Node 22.23.1 | 3 restart chains + immediate shutdown passed | Same | 20 passed |
| Node 24.21.0 | 3 restart chains + immediate shutdown passed | Same | 20 passed |

All 60 children passed with empty stderr, including first requests and all 240
shutdown/close callbacks. Each rename check passed. The former missing-table
and already-closed-handle errors did not recur. Installation emitted only the
pre-existing prebuild-install deprecation warning; application children emitted
no stderr.

The cloned repository remained clean. In the original repository, this report
and its AGENTS.md link are the only changes for this stage. Runtime code, public
API, manifests, lockfile and commands are unchanged. No services were started.

## Evidence and limits

The enclosing workspace retains a reproducible snapshot at
`reports/2026-12-16-sqlite-recheck/`: the exact npm archive, its SHA-256 and source
provenance, consumer package.json and lockfile, external worker/controller,
per-runtime summaries and per-process stdout/stderr/status, and test databases
and cookies. These cookies contain only synthetic test data. That directory
also records the retained independent clone/consumer location.

Archive SHA-256:
`BF6A08B9861D78D9D874CD49C0D8EB19960D40F333717D74284239720CFD4284`.

The observable shutdown contract is verified through public callbacks, errors,
file rename and natural process exit. This consumer check does not instrument
or count native close calls or inspect internal timer fields. The implementation
regressions cover native close count separately. Linux, other database drivers,
abrupt termination/crash recovery and shutdown during active requests were not
tested here. The runtime matrix uses one clean npm installation of the same
archive/dependency set. Independence here means an isolated clone and consumer;
this is not a new blinded agent trial or a general agent-performance measurement.
