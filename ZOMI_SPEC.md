# ZoMi Product Specification

Status: authoritative product and MVP acceptance specification.

## 1. Product

ZoMi is a local-first desktop coding agent for macOS and Windows. It provides a
polished developer workspace with Projects, Threads, streaming agent
conversation, tools, approvals, files, Git diff, Terminal, Plan Mode, Goal
Mode, Skills, MCP, Web Search, Browser Preview, provider/model selection, and
settings.

ZoMi has its own brand, components, and implementation. It must not copy
Codex logos, proprietary assets, or brand resources.

The agent engine is the current stable @earendil-works/pi-coding-agent package
from earendil-works/pi. ZoMi must integrate Pi through its public SDK and
extension surfaces. ZoMi is not a Pi fork and must not copy or modify the Pi
kernel.

## 2. Non-negotiable local-first principle

Core functionality must work without any ZoMi-operated backend. ZoMi must not
require an account server, authentication server, model proxy, API gateway,
conversation backend, compaction backend, search backend, session cloud, goal
backend, telemetry backend, or MCP proxy.

The normal request path is:

    ZoMi Desktop -> local ZoMi/Pi adapter -> user-selected provider

Provider credentials, OAuth tokens, sessions, projects, threads, goals,
permissions, settings, and MCP configuration remain local. Telemetry is off by
default and is never a feature dependency. Credentials are never exposed to
the renderer or printed in logs.

## 3. Pi integration rules

Before implementing against Pi, install the current stable
@earendil-works/pi-coding-agent, inspect its installed docs, TypeScript types,
examples, and source, and use the API that is actually present.

ZoMi must have an explicit packages/pi-adapter (or equivalent) boundary. The
intended dependency direction is:

    React renderer
      -> typed preload API
      -> Electron IPC
      -> application services
      -> ZoMi Pi adapter
      -> Pi Coding Agent SDK
      -> providers, agent, tools, sessions

The renderer must not know Pi event shapes or SDK details. If a Pi capability
is missing, use an application adapter, Pi extension/custom tool/hook,
compatibility layer, or upstream-compatible integration before considering a
blocker. Do not wrap the Pi CLI in a pseudo-terminal and parse terminal text as
the primary API.

## 4. Desktop stack

The target is a mutually compatible stable Electron, TypeScript, React, Vite,
Tailwind CSS, shadcn/ui or equivalent primitives, Zustand or equivalent,
SQLite metadata persistence, Pi session persistence, Vitest, Playwright or
equivalent Electron smoke tests, and electron-builder or electron-forge.

The repository should keep clear boundaries for UI, IPC, shared contracts,
application services, the Pi adapter, and persistence without needless package
fragmentation.

## 5. Electron security

The renderer is an untrusted UI layer:

- contextIsolation: true.
- No unrestricted Node.js access in the renderer.
- Provider secrets and privileged filesystem/process/model operations stay in
  main-process services or controlled workers.
- Preload exposes only a minimal typed API.
- IPC payloads are runtime validated.
- Paths are canonicalized and checked against workspace boundaries.
- External navigation is validated.
- Browser Preview is isolated from the main renderer.
- Secrets use Pi's supported auth storage or Electron/OS secure storage.
- Logs are redacted and never contain credentials.

Electron renderer sandboxing is distinct from a future OS-level agent sandbox.
MVP requires secure Electron boundaries but not full cross-platform OS process
isolation.

## 6. Information model and persistence

The product model is:

    Workspace / Project
    ├── Thread A
    ├── Thread B
    └── Workspace settings

A Project maps to a local directory or repository. A Thread has an id, title,
workspace, Pi session reference, timestamps, selected provider/model,
reasoning level where supported, usage/context state, active Goal, and status.

ZoMi SQLite metadata stores Projects, Thread metadata, Goal records and
checkpoints, app/workspace settings, permission decisions, MCP configuration
without plaintext secrets, and useful panel metadata. Pi session persistence is
the source of truth for conversation/session history. ZoMi must not duplicate
the full Pi conversation in SQLite unless the installed Pi architecture
requires it.

## 7. MVP UI

### Left sidebar

Show ZoMi brand, Projects, each Project's Threads, active/running indicators,
search, and Settings. Each Project row provides the primary action for
creating a Thread in that Project; the sidebar does not add Today/Yesterday
recency headings or duplicate top-level New Thread/New Worktree controls. Users
can add/open/switch local Projects, create, rename, fork, and safely
archive/delete Threads, optionally create a Git worktree Thread, and reopen
persisted Threads. The empty state, keyboard shortcut, and command palette may
still reach Thread creation and the same actions.

### Center conversation

Show user messages, assistant messages, thinking/reasoning summaries when the
API permits, streaming state, structured tool calls and safe argument
summaries, command output, file reads/edits, errors, approvals, compaction,
and Goal progress. Tool calls are readable and collapsible, such as Read
src/main.ts, Edit src/App.tsx, Run pnpm test, Search web for ..., or
MCP · server · tool.

### Composer

Support multiline input, send, stop, model selection, image/file attachment,
@file, slash commands, queued follow-up where appropriate, and drag/drop where
practical. @file must add actual file context to the agent.

### Right contextual panel

Provide a user-controlled, open/close, resizable panel with Preview, Diff /
Review, Files, Terminal, Goal, and MCP views. Settings is a dedicated page,
not a context-rail tab. Agent activity may surface relevant entry points but
must not arbitrarily take control away from the user.

## 8. Browser Preview

MVP Browser Preview opens localhost development servers and validated HTTP(S)
URLs in a right-side panel. It includes URL bar, back, forward, refresh, open
externally, loading/error state, and close. Use the current Electron-recommended
safe embedding API; do not depend on deprecated embedding APIs.

Browser Preview is separate from agent browser automation. Agent automation is
available through connected browser/Playwright MCP tools and is not required
to be a built-in automation engine.

## 9. Pi capabilities

ZoMi must genuinely connect to Pi and expose, through an adapter:

- AgentSession lifecycle.
- Streaming events, prompt, abort, and steer/follow-up when compatible.
- Model switching and thinking level where supported.
- Persisted sessions, resume, and thread lifecycle.
- Manual and automatic compaction with visible lifecycle.
- Pi tools and images when the selected model supports image input.

The final app must not use a mock agent on its main path.

## 10. Providers, models, and authentication

Provider/model/auth capabilities should be dynamically derived from the
installed Pi integration instead of a stale hard-coded provider list. Settings
must allow users to inspect available providers, use supported OAuth/API
credential flows, remove credentials, inspect models, and choose defaults.
Thread-level model switching is required. Plaintext credentials must not be
stored in renderer localStorage.

## 11. Coding tools

At minimum the product must provide or reuse Pi tools for reading files,
searching, listing, writing/editing, shell execution, and workspace-aware
working directories. ZoMi owns permission enforcement, visualization, audit
events, and workspace boundaries.

## 12. Permission and approval system

Permission enforcement happens before the real tool executes. Prompt
instructions alone are not a permission system. Paths, commands, network
access, and MCP tools must be covered by testable policy code.

MVP profiles:

### Read Only

Project reads and search are allowed. Writes and mutating shell commands are
denied by default.

### Agent

Workspace reads are allowed; writes may be allowed or asked according to
policy; outside-workspace writes require ask/deny; safe shell may be allowed;
potentially destructive shell, sensitive files, network, and mutating MCP
operations require ask/configured policy.

### Full Access

Reduces approvals but never authorizes credential leakage or bypasses
workspace/security boundaries.

Approval UI supports Allow once, Allow for this Thread/Workspace where
appropriate, and Deny. The system must distinguish denied, cancelled, and
failed execution.

## 13. Git

Detect Git repositories and show status, changed files, staged/unstaged state,
readable unified or structured diffs, refresh, and an explicit user-confirmed
commit action. No automatic push or complete GitHub integration is required.

## 14. Terminal

The right-side Terminal is a user shell distinct from agent command execution.
It runs with workspace cwd and supports resize, streaming output, clear/restart,
copy, and exit/error status. Agent shell work must remain visibly distinct.

## 15. Files and @file

Provide a lightweight tree and filename search with open/reveal behavior and
syntax-aware preview where appropriate. Composer @filename adds the file to the
actual agent context, not just the UI.

## 16. Markdown and images

Assistant output supports safe Markdown, fenced code, syntax highlighting,
tables, and links. Image attachments are allowed only when the selected
provider/model capability supports image input, with clear capability state.

## 17. AGENTS.md and Skills

Respect the installed Pi context/resource loading behavior. Project AGENTS.md
and Pi-supported skills/resources participate in the Pi session. The ZoMi UI
displays detected project instructions and available Skills. ZoMi must not
create a conflicting parallel skill system.

## 18. Slash commands

Provide an extensible command registry. MVP commands are /plan, /goal,
/compact, /model, /new, /fork, /review, /worktree, and /settings. Adapt Pi
command semantics where available; ZoMi workflow commands are implemented by
the application layer.

## 19. Plan Mode

Plan Mode is an application/policy layer and must not assume Pi has a native
Plan Mode. It allows read, search, safe inspection, and web search, while
blocking writes/edits, destructive shell, and mutating MCP tools. The agent
plan includes understanding, architecture, affected files, implementation
steps, verification strategy, and risks/questions. The user may execute the
plan later or start a Goal.

## 20. Goal Mode

/goal <objective> is a persistent state machine, not an unbounded loop of
prompt("continue"). Its lifecycle is:

    Work -> Verify -> Evaluate -> Continue / Repair / Complete / Block

It continues until criteria are satisfied, the user pauses/stops, a safety or
budget limit is reached, or a genuine blocker requires input. UI states are
Active, Paused, Verifying, Blocked, Completed, and Failed/Stopped. Users can
pause, resume, safely edit, stop, and inspect Goal state.

## 21. Goal Ledger

Long-lived Goal state is durable local data, independent of conversation
history and Pi compaction summaries. The schema may evolve but must preserve
this design:

~~~ts
interface GoalState {
  id: string;
  threadId: string;
  objective: string;
  acceptanceCriteria: GoalCriterion[];
  constraints: string[];
  boundaries: string[];
  status:
    | "planning" | "executing" | "verifying" | "paused"
    | "blocked" | "completed" | "stopped";
  currentPhase?: string;
  completedTasks: GoalTask[];
  pendingTasks: GoalTask[];
  decisions: GoalDecision[];
  blockers: GoalBlocker[];
  filesTouched: string[];
  verification: VerificationResult[];
  checkpointSummary: string;
  nextAction?: string;
  createdAt: string;
  updatedAt: string;
}
~~~

Each meaningful phase or verification creates a checkpoint. On restart/resume,
Goal context is reconstructed from the objective, ledger, project context, Pi
session, and current repository state. An active Goal must resume safely and
must not start unattended execution merely because the app launched.

## 22. Compaction

Use Pi's provider-agnostic session compaction for conversation memory. Expose
/compact, automatic compaction, and visible compaction lifecycle events. Goal
correctness must not depend on an opaque provider compaction state:

- Pi session and compaction retain messages, tool history, recent decisions,
  and recent context.
- The local Goal Ledger retains objective, criteria, status, decisions,
  verification, completed work, blockers, and next action.

This must work across providers, session resume, compaction, and app restart
without modifying the Pi core.

## 23. Goal safety

Prevent infinite spinning with repeated identical failures, no repository
changes, repeated test failures, permission denials, unavailable provider or
credentials, missing dependencies, usage/context limits, user stop, and
non-recoverable build failures. On a real blocker show objective, attempted
paths, evidence, exact blocker, and the smallest unlock action; never claim
completion.

## 24. MCP

ZoMi owns an independent MCP layer using the current maintained Model Context
Protocol TypeScript SDK or compatible public SDK. Settings support add/remove,
enable/disable, status, reconnect, tool discovery, tool inspection, stdio
transport, supported standard HTTP transport, environment configuration, and
local persistence. Secrets are redacted and not renderer visible.

MCP tools enter the agent registry through an adapter and are shown clearly in
the conversation. Permission policy covers every MCP call, especially mutating
tools. MCP servers never receive privileged renderer access.

## 25. Web Search

Implement a WebSearchService adapter without a ZoMi search backend. Sources
are, in order of availability, Pi/provider-native search, a user-enabled
search MCP server, or a user-configured third-party search provider/API key.
Expose a stable web_search capability with title, URL, snippet/content, and
attribution. Network failures are real errors. If no capability is configured,
explain how to enable one rather than silently using an uncontrolled service.

## 26. Settings

Provide General, Appearance, Providers, Models, Permissions, MCP, Web Search,
and Advanced/About settings. Include language, theme, default model/profile,
provider auth, MCP/search configuration, and useful local data/session
locations. Separate settings UI from secrets. The initial language is English
(`en-US`), and Simplified Chinese (`zh-CN`) is selectable and persisted in
local application settings; localized UI text must not move credentials into
renderer storage or require a ZoMi backend.

## 27. UX quality

The product is dense but calm, conversation-first, tool-centric, responsive,
accessible, and branded for ZoMi. Provide dark/light support, consistent
spacing, loading/error/empty states, recovery, keyboard navigation where
practical, visible focus, accessible buttons/tooltips, resizable sidebars and
panels, and restrained animation. Do not ship fake data, giant unrelated
dashboard cards, excessive gradients, or engineering-demo-only UI.

## 28. Layering and events

Conceptual layers are UI (React/views/stores), IPC (typed contracts/preload/
validation), application services (projects, threads, settings, goals,
permissions, Git, Terminal, Preview, MCP, search), agent (Pi adapter/session/
tool/provider integration), and persistence (Pi sessions, SQLite metadata,
secure credentials).

Normalize Pi-specific events into stable ZoMi domain events such as:

- agent.message.delta
- agent.thinking.delta
- agent.tool.started, agent.tool.updated, agent.tool.completed,
  agent.tool.failed
- agent.compaction.started, agent.compaction.completed
- permission.requested
- goal.updated
- terminal.output

Only the adapter should depend on Pi event shapes.

## 29. Reliability

Handle cancellation, timeouts where appropriate, process exit, renderer
reload, application shutdown, session cleanup, and thread-local errors.
Stopping an Agent releases busy state. After restart, Projects, Threads, and
historical sessions remain available. Active Goals become safe resumable state,
not unattended execution.

## 30. Testing

Unit tests cover permission rules, path boundaries, Goal state machine and
resume, slash parsing, event normalization, search adapters, and MCP mapping.
Integration tests cover Pi session adapter, thread create/resume, IPC, local
persistence, MCP lifecycle, and approvals. Smoke/E2E covers launch, workspace
open, thread create, core UI, Settings, and right panels. Tests requiring
provider credentials are opt-in/manual and never store secrets in CI.

## 31. Build and packaging

Dependency installation from a clean checkout, local development start,
typecheck, lint, tests, production build, and packaging configuration must
work. macOS and Windows build architecture must be verified reasonably. This
machine need not create a final artifact for the other OS; CI or documented
cross-platform verification is acceptable. Signing/notarization is post-MVP,
but packaging must leave room for it.

## 32. Out of scope

ZoMi cloud/account/conversation sync, mobile clients, advanced OS-level agent
sandboxing, VM/microVM isolation, unattended automations, background daemon
scheduling, a full native browser automation engine, deep GitHub PR
management, worktree multi-agent orchestration, advanced sub-agent
orchestration, voice, notification automation, and production updater
infrastructure are post-MVP.

## 33. Development method

Organize work through these phases without stopping between them:

0. Research Pi SDK and dependencies.
1. Repository, Electron security, IPC, app shell.
2. Persistence, Projects/Threads, Pi adapter, providers/models/sessions.
3. Conversation, streaming, tool UI, composer, files, images.
4. Coding tools, permissions, Terminal, Git, Diff.
5. Plan, Slash Commands, compaction, Goal Engine/Ledger.
6. MCP, Web Search, Browser Preview, Skills/AGENTS.
7. Settings, polish, recovery.
8. Tests, build, packaging, cross-platform verification, docs.

For each meaningful feature:

    implement -> typecheck -> relevant tests -> smoke/integration
    -> inspect/fix -> update status/decisions -> continue

## 34. Definition of Done

ZoMi MVP is complete only when all of these are evidenced:

1. Clean checkout installs dependencies.
2. Electron development app starts.
3. macOS and Windows architecture/build are reasonably verified.
4. Local Project selection works.
5. Multiple Threads can be created.
6. Threads persist and resume.
7. ZoMi runs a real Agent through the Pi SDK.
8. Agent response streams in the UI.
9. Tool calls have structured UI.
10. Agent can read/search/edit project files.
11. Shell/Terminal works.
12. Permission/Approval blocks dangerous actions without permission.
13. Provider/model/auth come from current Pi integration, not one hard-coded model.
14. Git status/diff works.
15. File tree and @file work.
16. Markdown and syntax rendering work.
17. Image input works when model supports it.
18. /compact works.
19. Automatic Pi compaction is handled and shown.
20. /plan works and limits mutating tools.
21. /goal works.
22. Goal has a real state machine and persistent Goal Ledger.
23. Goal survives compaction/session resume without losing objective/progress.
24. Goal pause/resume/stop works.
25. Goal completion requires verification evidence.
26. MCP servers configure/connect.
27. MCP tools enter the Agent registry.
28. MCP permission policy works.
29. Web Search has a real configurable path without a ZoMi backend.
30. Browser Preview opens localhost/HTTP(S).
31. Preview/Diff/Files/Terminal/Goal/MCP panels are usable.
32. AGENTS.md/Skills cooperate with Pi.
33. Settings works.
34. Secrets are not renderer-visible.
35. Renderer has no unrestricted Node access.
36. Reload/restart restores core metadata/sessions.
37. Unit/integration/smoke coverage is reasonable.
38. TypeScript passes.
39. Lint passes.
40. Automated tests pass.
41. Production build passes.
42. README documents development, build, packaging, providers, permissions,
    MCP, Web Search, Goal Mode, local data, and security limitations.
43. docs/ARCHITECTURE.md matches implementation.
44. docs/IMPLEMENTATION_STATUS.md does not disguise unresolved MVP blockers.
45. Core functionality needs no ZoMi-operated backend.

If an acceptance point is externally blocked, do not silently remove it.
Record attempted approaches, evidence, root blocker, affected scope, and the
smallest required input/action, and mark the Goal BLOCKED.

## 35. Final rule

**ZoMi is the product. Pi is the agent engine.**

ZoMi focuses on desktop UX, orchestration, security, permissions, Projects,
Threads, Goal persistence, MCP, Search, Preview, Diff, Terminal, and product
quality. Pi focuses on providers, agent loop, sessions, core tools,
conversation mechanics, compaction, and resource/extension foundations.
