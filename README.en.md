# ZoMi Desktop Coding Agent

[English](README.en.md) · [简体中文](README.zh-CN.md) · [Back to overview](README.md)

[![CI](https://github.com/Leovrgod/ZoMi/actions/workflows/verify.yml/badge.svg?branch=main)](https://github.com/Leovrgod/ZoMi/actions/workflows/verify.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

ZoMi is a local-first Electron desktop coding agent for macOS and Windows. It
combines a conversation-first workspace with the controls that matter when an
agent can inspect and change a real project.

![ZoMi workspace](docs/ui-audit-02-thread.png)

## What ZoMi provides

- Local Projects and persistent Threads backed by SQLite metadata and Pi
  session storage.
- A public-SDK Pi adapter for provider/model selection, streaming responses,
  tool calls, compaction, Skills, and `AGENTS.md` context.
- Read Only, Agent, and Full Access permission profiles with explicit approval
  scopes for dangerous or mutating actions.
- Workspace-bounded Files, Git/Diff, Terminal, Goal Ledger, MCP, Web Search,
  and isolated Browser Preview panels.
- Local credential handling: provider credentials and app metadata stay on the
  user's machine; no ZoMi-operated backend, account service, proxy, telemetry
  service, or cloud conversation store is required.

## Project status

ZoMi is an active work in progress. The core source paths, Electron boundary,
Pi integration, persistence, permissions, and local-first workflows are
implemented and covered by source tests and Electron checks. Target-native
Windows runtime/installer evidence and live credentialed provider checks remain
environment-dependent; see the [implementation status](docs/IMPLEMENTATION_STATUS.md)
before treating this as a finished release.

## Development setup

Requirements:

- Node.js 22.19 or newer
- npm 10 or newer
- macOS or Windows for native dependency rebuilds and runtime verification

Install the dependencies and start the development app:

```sh
npm ci
npm run rebuild:native
npm run dev
```

The app starts with an empty local workspace. Open a folder, create a Thread,
select a Pi model, and configure a provider API key or supported OAuth flow in
Settings. Keep credentials in the app's local secure storage or Pi's supported
runtime; do not put them in shell history, source files, issues, or fixtures.

## Verification and packaging

The main local verification commands are:

```sh
npm run typecheck
npm run lint
npm test
npm run smoke
npm run e2e
npm run build
```

Packaging is target-specific because `better-sqlite3` and `node-pty` contain
native code:

```sh
CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:dir
npm run smoke:packaged
npm run e2e:packaged
```

The repository workflow in `.github/workflows/verify.yml` runs the source and
packaged checks on macOS and Windows. Signing and notarization are intentionally
environment-specific release steps.

## Local-first and security boundaries

ZoMi is designed so that the normal request path is:

```text
ZoMi Desktop → local application services → Pi public SDK → user-selected provider
```

The renderer uses context isolation, a sandboxed preload, a minimal typed IPC
bridge, and runtime validation. Filesystem, process, Git, MCP, Preview, secure
storage, and Pi operations stay behind main-process services. Workspace paths
are canonicalized and checked, inherited environments are filtered, and
credential values are redacted from renderer state, metadata, and logs.

Pi is an external agent engine. ZoMi integrates the installed public
`@earendil-works/pi-coding-agent` package through `packages/pi-adapter`; it does
not fork Pi, edit `node_modules`, or parse CLI terminal output as its primary
API.

## Repository map

| Path | Purpose |
| --- | --- |
| `src/main/` | Electron main process and privileged application services |
| `src/preload/` | Sandboxed, typed renderer bridge |
| `src/renderer/` | React desktop UI |
| `src/shared/` | Domain contracts and runtime-facing shared types |
| `packages/pi-adapter/` | Boundary around the public Pi SDK |
| `tests/` | Unit, integration, and Electron-facing verification |
| `docs/` | Architecture, decisions, status, and UI evidence |
| `.github/` | CI, issue forms, PR template, and dependency update policy |

## Contributing

Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.
Do not commit `node_modules/`, `out/`, `dist/`, local SQLite files, `.env`
files, private keys, provider credentials, or machine-specific logs. Security
reports should follow [SECURITY.md](SECURITY.md), not a public issue.

## License

ZoMi is MIT licensed. See [LICENSE](LICENSE). Dependencies and the Pi package
are separate works with their own license terms.
