# Security Policy

ZoMi is a local-first desktop application. Security reports are welcome,
especially reports involving renderer isolation, IPC validation, workspace
boundary escapes, credential handling, permission enforcement, process
execution, or packaged-app behavior.

## Reporting a vulnerability

Please do not open a public issue for a suspected vulnerability. Use GitHub's
private vulnerability reporting or Security Advisory flow for this repository.
If that flow is unavailable, contact the repository maintainers privately
through GitHub and include the repository name and a safe way to continue the
conversation.

When possible, include:

- affected commit, version, or platform;
- a concise impact statement;
- reproducible steps or a minimal proof of concept;
- any required permissions, provider setup, or local configuration; and
- suggested mitigation, if known.

Please redact API keys, OAuth tokens, cookies, private keys, personal data, and
unnecessary local paths from the report. Do not include live credentials in
issues, pull requests, logs, screenshots, or test fixtures.

## Scope notes

ZoMi does not claim to provide an OS-level sandbox for arbitrary agent work.
The application relies on its Electron security boundary, permission profiles,
approval flow, workspace checks, and filtered process environments. Reports
should distinguish a product limitation from a bypass of an implemented
boundary.
