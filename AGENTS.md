# AGENTS.md

These rules apply to every coding agent working in ZoMi.

## Source of truth

Read ZOMI_SPEC.md, docs/ARCHITECTURE.md, and
docs/IMPLEMENTATION_STATUS.md before changing product behavior. Read
docs/DECISIONS.md before making a decision that affects architecture,
security, persistence, dependencies, or the public Pi integration. Update the
status after every meaningful milestone and record durable decisions there.

## Product boundaries

- ZoMi is a local-first desktop application. Core workflows must not require
  a ZoMi-operated backend, proxy, account service, cloud persistence, search
  service, or telemetry service.
- Pi is an external agent engine. Integrate the installed public SDK or
  extension surface through the ZoMi adapter. Never fork Pi, copy its source
  tree, edit node_modules, or parse CLI terminal output as the primary API.
- Do not ship permanent mock agents, fake data, swallowed errors, or TODOs on a
  required MVP path.
- Preserve cross-platform behavior for macOS and Windows.

## Security

- Keep contextIsolation: true; do not expose unrestricted Node APIs to the
  renderer.
- Put filesystem, process, provider, credential, Git, MCP, and Pi operations
  behind main-process services and a minimal typed preload bridge.
- Validate IPC payloads at runtime and canonicalize/check all paths against
  workspace boundaries.
- Never put credentials in renderer storage or logs. Redact errors and
  diagnostics.
- Enforce permissions before tool execution. Prompt text is not enforcement.
- Treat external URLs, shell commands, network access, and MCP tools as
  untrusted input.

## Engineering loop

For each feature: inspect current code and installed API; implement the
smallest real vertical slice; run typecheck, lint, relevant tests, and a
smoke/build check; investigate failures and fix their causes; update
docs/IMPLEMENTATION_STATUS.md; then continue to the next milestone.

Use current installed package types/docs and official documentation rather than
guessing APIs. Prefer simple, maintainable code. Keep domain event contracts
independent of Pi event shapes.

## Editing and review

Preserve unrelated user work. Do not run destructive repository commands
without explicit authorization. Keep secrets out of commits and test fixtures.
If a requirement cannot be completed, document evidence and the smallest
blocker instead of weakening the requirement.

## Required final evidence

Do not claim MVP completion without passing tests, typecheck, lint, production
build, packaging validation, and an acceptance-criteria review. A successful UI
render alone is not evidence that Agent, permissions, persistence, or the
local-first path works.
