# Cross-process archive checks — 2026-12-16

Base commit: `6f4f289`. The existing package checker now automates the
[independent SQLite restart scenario](./sqlite-independent-recheck-2026-12-16.md).
The public store implementation, API, types, manifests and commands are unchanged.

## Automated coverage

The checker packs the checkout and installs the archive in a clean npm consumer,
with ordinary published caminte and explicitly installed SQLite/middleware.
It copies the repository-only scripts/package-sessions.cjs into that consumer.
For each of Express 4 and Express 5 it runs separate, sequential processes:

1. Write: the first request immediately after listen creates views=1, a read
   verifies 1, an update stores 2 and the cookie is saved for the next process.
2. Restart: first read with the same cookie/database returns 2, then stores 3.
3. Logout: another restart reads 3, destroys the session, verifies the old cookie
   reads 0 and a new session starts at 1.
4. Immediate shutdown: a separate new file/store is shut down after construction,
   without an HTTP request or schema-readiness wait.

Each worker awaits public concurrent shutdown/close/shutdown and repeated close,
asserts four successful callbacks and no store error events, and renames/restores
its database file. HTTP workers close their server before store shutdown.
The parent waits for each worker to terminate before starting the next one and
rejects timeouts, nonzero status, termination signals or any child stderr.
No private schema/client access, polling, stubs or forced worker exits are used.

The existing memory/Express and installed TypeScript checks remain. Test helpers
stay out of the npm archive. CI lint includes the new helper and the existing
package job runs these checks without a new public command. Temporary-directory
cleanup uses bounded native retries for Windows file locks, with the original
resolved-parent/name guards retained.

## Verification

| Platform/runtime | Archive consumer |
|------------------|------------------|
| Windows x64, Node 20.19.4 | Passed |
| Windows x64, Node 24.21.0 | Passed |
| Linux x64, Node 20.20.2, Debian trixie/glibc 2.41 | Passed |
| Linux x64, Node 24.24.0, Debian trixie/glibc 2.41 | Passed |

Every archive consumer installed published caminte 1.0.1. All 32 SQLite workers
across the matrix exited naturally with empty stderr, including all 128 public
shutdown/close callbacks. Memory and consumer types passed on all four runs.
Existing Windows feature/security/Express tests passed (90 tests), as did the
source type check. Lint had zero errors and five existing warnings. The local
source tests used the pre-existing sibling core link; archive checks used normal
npm installations. Redis/MongoDB suites were not rerun for these tooling changes.

Linux ran in owned Docker containers with source mounts read-only; npm consumers
and native dependencies were installed inside the containers. All containers
exited zero and were removed. Node 22 and remote GitHub Actions were not run in
this stage. This matrix does not cover other distributions, adapters or crash
recovery. npm deprecation/install-scripts warnings remain in the installation
logs, separately from the required empty application stderr.

Logs and container/image provenance are retained outside this repository under
`reports/2026-12-16-archive-process-checks/` in the enclosing workspace. The same
stage records the generator's HTTP CRUD/shutdown checks there. No releases,
commits or publishing were performed during validation.
