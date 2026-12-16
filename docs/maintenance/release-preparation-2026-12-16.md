# Release preparation — 2026-12-16

Candidate: **connect-caminte 1.0.1**, prepared from base commit `9fcf796`.
Not published or tagged by this stage.

Registry latest was 1.0.0; its gitHead and local/remote v1.0.0 match commit
`423f708`. Version 1.0.1 and tag v1.0.1 were free at checking. package.json and
both lockfile version entries now say 1.0.1. Dependency resolutions, core range
^1.0.0, public options/types, runtime code, engines and commands are unchanged.

The changelog assigns SQLite readiness/single-close fixes, corrected migration
guidance, bundled consumer documentation and cross-process archive checks to
1.0.1. The publishing workflow now lints package-sessions.cjs just like CI. CI's
explicit local-core compatibility mode remains, without obsolete comments about
the published core being the 2018 release.

An independent staging clone installed its normal lockfile core 1.0.0 rather
than inheriting the original checkout's link. Windows Node 24.21.0 passed lint,
38 feature tests, 40 security tests, 12 Express/lifecycle tests and types.
Archive checks passed on Windows and Linux Node 24.24.0 (Debian trixie/glibc
2.41), with normal published core 1.0.1. They include memory/Express, TypeScript,
separate SQLite write/restart/logout processes for Express 4/5, and immediate /
concurrent/repeated public shutdown with empty worker stderr.

A separate clean cohort installed all four prepared archives, including core
1.0.2 and store 1.0.1. All eight cross-process SQLite workers passed there too.
The standard archive path and explicit candidate-core path are recorded
separately; no unpublished registry version was assumed available.

Exact archives, hashes, registry/tag records and output are retained at
`reports/2026-12-16-release-preparation/` in the enclosing workspace. final-archives
contains the final working-tree artifacts, retested on Windows/Linux and together
as a candidate cohort. Clone archive differences were verified as CRLF/LF only;
their separate hashes remain recorded.
Publish core
before consumers. Remote CI, Node 20/22 and Redis/MongoDB suites were not rerun
in this stage. No commits, tags, push or publication were performed.
