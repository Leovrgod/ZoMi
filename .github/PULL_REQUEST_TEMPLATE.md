## What changed

<!-- Describe the user-visible behavior and the files or boundaries involved. -->

## Why

<!-- Explain the problem, requirement, or decision this addresses. -->

## Validation

- [ ] `npm run typecheck`
- [ ] `npm run lint`
- [ ] `npm test`
- [ ] Relevant smoke/E2E/package checks

If a check was not run, explain why and include the evidence that is available.

## Safety checklist

- [ ] No credentials, private keys, local database files, or machine-specific data are included.
- [ ] No generated `out/`, `dist/`, or dependency files are included.
- [ ] Privileged operations remain behind the main process and typed preload bridge.
- [ ] IPC payloads and workspace paths are validated at runtime.
- [ ] Permission checks are enforced before tool execution.
- [ ] Relevant documentation/status/decision records are updated.
