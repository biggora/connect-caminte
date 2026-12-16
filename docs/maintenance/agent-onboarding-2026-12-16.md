# Agent onboarding evaluation — 2026-12-16

Evaluated commit: `70ebd1a37e04013249ebcbba62d1b65a6c033684`.
Result: **memory onboarding passes; public SQLite lifecycle fails**.
Persistence was demonstrated only after source-assisted consumer workarounds.

A fresh-context agent used an independent local clone, documented npm ci,
an actual checkout archive, and a separate ordinary npm consumer. It initially
read AGENTS.md, README, CONTRIBUTING, migration/security and Express guides.
No sibling core override, package checker or dependency patch was used.

## Successful documented path

Express 4.22.3 and Express 5.3.0 memory sessions passed real HTTP assertions:
the same cookie increments state from 1 to 2, reads 2, logout destroys the
session, and the old cookie subsequently reads 0. A newly created memory
store does not retain previous state. Servers and documented store shutdown
completed; timer fields were checked in the final harness.

## SQLite blockers

With connect-caminte 1.0.0 from this checkout, published caminte 1.0.1 and
sqlite3 6.0.1 on Windows Node 20.19.4/npm 10.8.2:

1. Constructor + HTTP listen + first request against a fresh owned SQLite
   file failed with SQLITE_ERROR: no such table: session. Construction launches
   autoupdate asynchronously; the optional constructor callback is not a safe
   completion boundary. Documentation gives driver/file settings but no
   readiness protocol.
2. After waiting for initialization, documented shutdown completed its
   callback but emitted SQLITE_MISUSE: Database handle is closed. Source
   inspection shows shutdown calls schema.disconnect and raw client.close;
   the installed SQLite adapter already closes that same client.

The coordinator reproduced both on fresh databases. The initial scenario
exited 1 with missing-table errors. The readiness-only scenario exited 0
while stderr still contained SQLITE_MISUSE: it must not be counted as a
clean shutdown just because the process status was zero.

The final consumer harness waited for schema/index creation, used cleanup
and closed private store._schema.client exactly once with its callback.
It proved cookie persistence across actual server/store recreation on the
same database, logout/destroy, cleared timers, an unusable closed handle,
file rename/release and natural process exit without stderr. The coordinator
reproduced this recovery. Private-client access is not a recommended public
integration contract, so it does not turn the documented SQLite path into
an unconditional pass. Separate OS-process restart was not tested.

## Documentation and follow-up

MIGRATION.md still instructs applications to use the repository core in
its test/migration checklist, while README/CONTRIBUTING distinguish ordinary
published installation from explicit local-core testing. The consumer's
published core archive also lacks the newer docs directory. Both observations
are recorded separately from runtime defects.

Prioritize regression tests and fixes for readiness/first-request behavior
and single, completed SQLite shutdown. Then document the supported lifecycle
and align migration guidance. No such implementation fix was made here.

One initial harness error handler attempted to send after headers; it was
corrected and preserved. A provisional Express 5 version assumption was
corrected from installed metadata to 5.3.0. These evaluator mistakes are not
package defects.

The clone remained clean. Only this dated report was added to the original
repository; API and commands are unchanged. Frozen first attempts, source-read
ledger, logs, package archive and runnable initial/readiness/final consumers
are retained in the enclosing workspace at
`reports/2026-12-16-agent-onboarding/connect-caminte/`. Coordinator reruns and
the aggregate comparison are nearby. Raw artifacts are machine-specific,
outside this repository/npm archive. This is one agent trial, not a general
compatibility or agent-performance measurement.
