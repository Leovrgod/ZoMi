# Contributing to ZoMi

Thanks for helping improve ZoMi. The project is a local-first desktop
application, so changes should preserve the local runtime path and the
main-process security boundaries.

## Before you start

1. Read `ZOMI_SPEC.md`, `docs/ARCHITECTURE.md`,
   `docs/IMPLEMENTATION_STATUS.md`, and `docs/DECISIONS.md` for the current
   product and evidence boundary.
2. For Pi-related work, inspect the installed public SDK types and keep
   Pi-specific contracts inside `packages/pi-adapter`.
3. For security, persistence, dependency, or public Pi integration decisions,
   record the durable rationale in `docs/DECISIONS.md`.

## Local setup

```sh
npm ci
npm run rebuild:native
npm run dev
```

Native dependencies must be rebuilt for the Electron version and target host.
For Windows runtime work, use a Windows host or the Windows CI workflow.

## Checks before a pull request

Run the smallest relevant checks while iterating, then run the full source gate
before requesting review:

```sh
npm run typecheck
npm run lint
npm test
npm run build
npm run smoke
npm run e2e
```

If you change packaging, Preview, Terminal, or lifecycle behavior, also run
the relevant packaged or lifecycle checks. Describe any environment-dependent
check that could not be run.

## Change and review guidelines

- Keep renderer code behind the minimal typed preload bridge. Privileged
  filesystem, process, credential, Git, MCP, and Pi operations belong in the
  main process.
- Validate IPC payloads at runtime and canonicalize paths against the active
  workspace before using them.
- Preserve explicit permission checks; prompt copy is not an enforcement
  boundary.
- Do not add a ZoMi-operated backend, telemetry dependency, permanent mock, or
  CLI-output parser for the Pi integration.
- Keep errors visible and redacted. Never log or commit credentials.
- Update `docs/IMPLEMENTATION_STATUS.md` after a meaningful milestone and add a
  decision record when an architectural or security choice is durable.

## What not to commit

The repository intentionally excludes `node_modules/`, `out/`, `dist/`, local
SQLite/WAL files, `.env` files, private keys, credentials, logs, and
machine-specific editor state. The `.gitignore` is a guardrail, not a reason
to skip reviewing `git status` before staging.

## Pull requests

Use a focused branch and explain the user-visible impact, security/persistence
implications, and validation evidence. Keep generated artifacts out of source
pull requests unless a release task explicitly calls for them.
