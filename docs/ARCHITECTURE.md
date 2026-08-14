# ZoMi Architecture

Status: baseline architecture; update this document when implementation
changes a durable boundary.

## Runtime topology

ZoMi is an Electron desktop application with a React renderer and a privileged
main process. The renderer is an untrusted view layer. Main-process services
own filesystem, processes, Git, Pi, provider/auth integration, MCP, search,
and secure local persistence.

    React UI
      -> typed preload bridge
      -> validated IPC handlers
      -> application services
      -> persistence / OS / Pi adapter / MCP / search

The preload surface is the only renderer-to-main boundary. Domain events are
normalized before reaching the renderer.

Authentication prompts are main-process-owned pending requests. Their
requested/resolved lifecycle is emitted as typed domain events so renderer
dialogs close on answer, cancellation, timeout, or application shutdown.
Each renderer-started auth flow carries a non-secret flow ID through the main
process and back on `auth.info` and prompt lifecycle events. The renderer
accepts those events only while the matching provider and flow ID are in
flight; late uncorrelated auth events are ignored so an old OAuth link cannot
reappear in a later Settings flow.

Thread history is loaded asynchronously from Pi. The renderer keeps a
request-generation guard tied to the active Thread and merges any live domain
messages that arrived before persisted history resolved; a late history
response cannot erase a streamed assistant delta or structured tool card.
Agent-running and compaction state is tracked per Thread, so switching away
and back reflects the actual session rather than a stale global busy flag.
The active Thread snapshot also carries a bounded, provider-agnostic usage
projection from Pi's public `AgentSession.getSessionStats()` surface. Pi emits
that projection at the settled boundary and AppRuntime persists it with Thread
metadata; the renderer shows context percentage and token totals without
receiving Pi session paths, session IDs, or raw SDK objects.

The renderer app shell keeps the conversation as the dominant column and
places the Project/Thread sidebar plus the contextual rail in the same full
height CSS grid. Both navigation surfaces expose keyboard-accessible
separators; their widths are view state only and do not affect persisted
workspace or session data.

## Repository layout

    src/
      main/              Electron main process and service composition
      preload/            minimal typed bridge
      renderer/           React application, views, stores
      shared/              IPC/domain contracts and pure logic
    packages/
      pi-adapter/         Pi SDK boundary and event normalization
    tests/
      unit/               pure rules and state machines
      integration/        local services and adapters
      e2e/                Electron smoke checks
    docs/

The final layout may consolidate small packages, but the dependency direction
must remain the same.

## Core services

- ProjectService: local workspace registration, metadata, and a canonical-root
  recheck before every main-process operation that uses a Project cwd. If a
  persisted Project directory disappears or is replaced by a symlink/junction
  to another location, the operation fails closed and asks the user to
  re-select the workspace rather than silently retargeting local services.
- File, Git, MCP, Verification, and User Terminal services accept an optional
  main-process root validator for operations that cross an asynchronous or
  child-process boundary. Callers recheck the Project identity after relevant
  reads/discovery or before terminal input, so a stale renderer request cannot
  continue using a changed Project root.
- ThreadService: thread metadata, Pi session reference, lifecycle/resume.
- AgentService: one thread's Pi session, prompt/abort/steer/model/thinking-level
  control/compaction and usage/context projection.
- PermissionService: profiles and approval decisions before execution.
- FileService: canonicalized workspace reads/search/tree, bounded file-content
  previews with non-secret language hints, attachment context, and a
  main-process-only reveal operation for validated Project-relative paths.
- TerminalService: user PTY/process sessions distinct from agent commands.
- GitService: status/diff/review, explicit user-confirmed commit, and
  main-process Git worktree create/remove for isolated Threads; sensitive-file
  diff sections are removed before renderer delivery. A Worktree Thread uses
  a ZoMi-managed checkout under user data as its workspace for Pi, Files, Git,
  and Terminal.
- GoalService/GoalLedger: durable goal state machine and checkpoints.
- VerificationService: permission-gated Goal verification commands with
  bounded process lifecycle and redacted evidence.
- ProviderApiKeyService: OS-encrypted local API-key references for Pi
  providers without a public API-key login method.
- McpService: local MCP server lifecycle, tool discovery and invocation.
- WebSearchService: native/provider/MCP/user-key search adapter.
- PreviewService: validated BrowserWindow/WebContentsView preview lifecycle.
- SettingsService: non-secret settings plus secure credential references.

Each service must be cancellable where long-running, failure-isolated, and
testable without the renderer.

## Pi boundary

packages/pi-adapter depends on the installed
@earendil-works/pi-coding-agent API. It is the only code that imports
Pi-specific session/event types. It exposes ZoMi concepts:

- session create/resume/close
- prompt/abort/steer
- provider/model/auth discovery
- model-supported thinking-level control
- compaction
- built-in and dynamically registered custom-tool activation plus permission
  callbacks
- persisted Pi message history normalized into ZoMi AgentMessage/tool-card
  contracts with recursive redaction
- blocked-tool permission outcomes normalized into structured live events and
  persisted Pi `toolResult` metadata through Pi's public `message_end` hook;
  the adapter-owned metadata is removed before renderer delivery
- normalized domain events

If installed Pi APIs differ from a design assumption, update the adapter and
this document from observed types rather than adding a fork or fake API.

For session resume, the adapter distinguishes a new/empty Pi session from a
persisted conversation. A new session may receive the Thread/default model as
an explicit initial selection. A persisted conversation with the same model
selection does not receive an explicit `model` override; Pi's public session
restoration path remains the authority for saved-model authentication, catalog
drift, and fallback warning. If the durable Thread has already reconciled to a
different authenticated model, that concrete selection is explicitly restored
instead. This prevents a still-catalogued but unauthenticated saved model from
bypassing Pi's auth-aware recovery logic without undoing a previous, explicit
ZoMi fallback reconciliation.

`AppRuntime` serializes Pi session lifecycle operations per Thread: concurrent
open/resume calls, MCP/Web Search rebuilds, archive, delete, and shutdown cannot
create, replace, or close the same session concurrently. Agent operations first
join that lifecycle boundary to obtain the current public Pi `sessionId`, then
carry it into the adapter call. The adapter checks the expected owner
synchronously before invoking Pi and rejects a stale operation if the session
was replaced. The lifecycle queue intentionally does not hold a streaming
`prompt`, `steer`, or follow-up for its full duration; Pi's public streaming
queue semantics therefore remain available while session ownership stays
fail-closed.

The Pi adapter also asks the main-process Project service to revalidate the
owning canonical root immediately before each built-in or custom tool call.
An already-open session therefore cannot continue using a stale `cwd` after
the registered directory is replaced by a symlink/junction; the tool call is
blocked and the Project must be re-selected.

## Domain events

Renderer-facing events are stable ZoMi events:

    agent.message.delta
    agent.thinking.delta
    agent.thinking.level
    agent.tool.started
    agent.tool.updated
    agent.tool.completed
    agent.usage.updated
    agent.compaction.started
    agent.compaction.completed
    permission.requested
    permission.resolved
    auth.prompt.requested
    auth.prompt.resolved
    auth.info
    goal.updated
    terminal.output
    terminal.exit
    preview.state

IPC messages are runtime-validated and scoped to a Project/Thread. User
Terminal session IDs are additionally owned by the Project that created them;
write, resize, and stop calls must present that same Project identity, and
terminal output/exit events carry the Project identity before reaching the
renderer. Errors are structured and redacted.

## Persistence

SQLite stores app metadata: Projects, Threads, Goals, Goal checkpoints,
settings, permission decisions, and MCP/search configuration without plaintext
secrets. The installed Pi session persistence remains the source of truth for
conversation history. Credentials use Pi's supported storage or
Electron/OS secure storage; provider keys for Pi providers without a public
login method are encrypted with `safeStorage` and restored through Pi's public
runtime API-key overlay at runtime creation.

Thread usage/context state is a small SQLite `usage_json` snapshot, not a
second conversation store. The adapter normalizes Pi's public session totals
and context estimate into bounded counters, token totals, cost, and optional
context-window usage; malformed, negative, non-finite, or oversized values are
clamped or omitted. The snapshot is refreshed when a session opens and after
Pi reports `agent_settled`, survives SQLite reopen, and remains separate from
Pi's persisted message history and compaction summaries.

Before a persisted Thread session is handed back to Pi, the adapter checks
that its lexical and canonical path stays inside Pi's local sessions directory.
Existing targets must be regular files and cannot escape through symlinks or
junctions. A missing directory-local filename is allowed only for Pi's normal
pre-first-message allocation path, after its nearest existing parent passes
the same canonical check; missing, broken, or outside references otherwise
fail closed.

Thread archive is metadata-only: the active sidebar filters `archived` rows,
the per-Project Archived section restores them through the main process, and
restoration returns the Thread to `idle` without changing its persisted Pi
session reference. Thread deletion is a separate explicit, confirmed action
owned by the main process: ZoMi stops an in-flight Pi pass, closes the session,
and verifies that its
persisted session file is inside Pi's local sessions directory and is not
referenced by another Thread, moves the file to the operating system Trash,
and only then cascades the Thread's ZoMi metadata (including its Goal Ledger).
If any validation or Trash operation fails, metadata is retained. A Thread
without a persisted Pi session file still removes only its local metadata.
The deletion boundary also resolves the session directory, target, and other
Thread references through real paths, so a symlinked child cannot redirect
Trash into unrelated user data.

Settings receives local data locations through a read-only main-process
operation: the ZoMi user-data/database paths and the Pi agent/default sessions
directories. The renderer receives path strings only; it has no general
filesystem or directory-opening capability through this operation, and no
credential contents are read.

Application lifecycle is fail-safe for Goals: closing the macOS window pauses
executing Goals and Dock activation recreates a dormant window, while
Electron `before-quit` first scans every durable Thread and pauses every
executing Goal—including Goals whose Pi session is not currently open—before
disposing Pi sessions and closing SQLite. Cmd+Q and OS shutdown therefore
cannot leave a durable Goal claiming unattended execution.

Pi credential mutations are also main-process lifecycle work. OAuth login,
API-key login, and logout share a single-flight boundary so independent
Settings and auth requests cannot interleave Pi credential state. Shutdown
marks the runtime closed, resolves pending auth prompts as cancelled, waits for
the active credential mutation to settle, and only then disposes Pi.

The same macOS window-close boundary disposes all User Terminal PTYs while the
main process remains alive. A later Dock activation creates a fresh terminal
session only when the user explicitly starts one; a renderer request that was
still awaiting a start response is stopped if it arrives after the panel has
closed or its Project lifecycle has changed. `TerminalService` also enforces
one PTY per Project: a second start retires the prior session, and exit cleanup
removes ownership only when the exiting session is still the current one, so a
late exit callback cannot delete a newer PTY record. Renderer start/stop calls
carry a lifecycle revision and dispose stale responses. The main renderer's
`did-start-loading` and `render-process-gone` boundaries also dispose User
Terminal PTYs, because a renderer reload can otherwise leave the long-lived
AppRuntime holding a shell whose UI session handle was destroyed.

The Goal Ledger is deliberately independent of Pi conversation. It stores
objective, acceptance criteria, constraints, boundaries, state, task progress,
decisions, blockers, touched files, verification evidence, checkpoint summary,
next action, and a monotonic verified-progress revision with its current
execution-pass baseline and no-progress failure count. On resume, application
code reconstructs a safe context from
ledger + Pi session + current workspace state. The Pi adapter injects a
redacted, bounded structured projection of the current ledger—including
constraints, boundaries, recent verification evidence, and a bounded list of
verified touched files—into each turn through Pi's public
`before_agent_start` extension hook. Each section has an explicit size/count
limit and the complete context is capped at 48,000 characters; the durable
cross-compaction instruction is retained when truncation is required. Pi
compaction therefore cannot erase the durable objective/progress context, and
unbounded or credential-shaped ledger text cannot consume the whole prompt.
Successful normalized Pi `write`/`edit` completions
are correlated with their sanitized start arguments and recorded by the main
process as bounded workspace-relative `filesTouched` progress checkpoints;
failed, sensitive, or outside-workspace paths are excluded. The same shared
canonical boundary follows symlinks/junctions before a touched path is written
to the Goal Ledger, so durable progress cannot describe a file outside the
Project even if an event is malformed or arrives from a linked path.
Every accepted Goal mutation then passes through one main-process sync boundary
that refreshes the adapter's current public extension context immediately.
This includes user actions, Pi error/idle transitions, lifecycle pauses,
verification recording/evaluation, and file progress, so an in-session retry or
compaction does not wait for a later user turn to see the latest checkpoint.
All `AppRuntime` Goal reads use the same boundary because restoring a legacy
record can itself normalize criteria or repair an ambiguous binding; an open
Pi session therefore cannot retain a pre-migration projection after a read.
Both automatic transition checkpoints and explicit checkpoint actions are
written to `goal_checkpoints`; the service rejects checkpoints belonging to
another Goal before mutating state.

The Goal Ledger also exposes a constrained note action for recording durable
decisions, constraints, and workspace boundaries from the Goal panel. The
main-process GoalService redacts and bounds note text before applying it,
persists an audit checkpoint, and keeps the Goal status, verification results,
and completion rules unchanged. Notes therefore add context for future Pi
turns without becoming a renderer-controlled path to fabricate progress or
completion.

The Goal panel also exposes a safe edit action for planning, paused, and
blocked Goals. The main-process state machine rejects edits while executing,
verifying, or in a terminal state. Objective, criteria, and task text is
redacted and bounded before persistence; edited criteria/tasks return to
pending with empty evidence, unchanged entries retain their durable evidence,
and satisfied criteria or completed tasks cannot be removed or renamed. This
keeps user-directed plan changes separate from verification and completion
evidence.

Goal verification is evaluated in the main process after the real,
permission-gated command exits. A passing result completes the Goal only when
every required acceptance criterion is satisfied; a failed result transitions
to a bounded application-managed repair pass, and a permission-skipped result
creates an inspectable blocker. Repeated failures remain subject to the
durable no-progress guard. Verification runs are serialized per Thread, and
the renderer IPC contract does not expose a `complete` action, so completion
evidence cannot be fabricated from UI state or a model-authored claim.
For Goals with multiple acceptance criteria, the typed verification request
must include explicit existing criterion IDs; the main process rejects missing,
unknown, duplicate, or empty bindings before it evaluates permission or starts
the command. A single objective criterion retains the compatibility default.

Pi 0.84.1 keeps automatic compaction enabled by default through its public
`AgentSession`/`SettingsManager` APIs. The adapter maps the public lifecycle
events (`manual`, `threshold`, and `overflow`) to domain events, while the
thread context exposes the active auto-compaction state in Settings. The Goal
Ledger is not replicated into Pi's compaction summary and remains the durable
source for long-lived objective/progress state.

The same adapter path handles manual `/compact`: it delegates to Pi's public
`AgentSession.compact()` and preserves Pi's success, provider failure, and
cancellation semantics in normalized domain events. ZoMi does not generate a
parallel summary or turn a short-session `Nothing to compact` error into a
success state; the renderer can distinguish a completed summary from a kept
context after failure/cancellation.

Persisted Pi model selection is also a recovery boundary. The adapter surfaces
Pi's public `modelFallbackMessage` in the typed Thread context and reports the
concrete active model only when Pi exposes a real provider/model pair; Pi's
`unknown` no-model sentinel is never persisted as a Thread selection. When a
saved catalog entry has expired and Pi selects an authenticated fallback,
`AppRuntime` makes the warning visible and reconciles the local Thread model to
that concrete fallback. If no authenticated model exists, the warning remains
retryable and the invalid selection is not replaced by guessed data. This
keeps the durable Thread metadata, the live Pi session, and the next restart
aligned without reaching into Pi internals or silently changing provider
behavior.

After an explicit model replacement, the adapter clears the one-shot fallback
warning. The renderer also refreshes the typed app snapshot after Thread open,
under its active Thread/request-generation guard, so the Composer and sidebar
observe the same reconciliation that SQLite and Pi already accepted.

MCP and Web Search configuration changes can require rebuilding the custom-tool
registry for open sessions. The main process refuses those refresh operations
while any open Pi session is streaming, because Pi session disposal aborts the
active agent/bash/compaction work. Users can stop the pass and retry; idle
sessions are refreshed and reopened from their persisted Pi session files. The
refresh also owns a short main-process rebuild window: already accepted session
lifecycle work settles before the refresh begins, new Thread Agent/session
requests fail closed until the rebuild completes, and each refresh-owned close
and reopen runs through the same per-Thread lifecycle queue. This keeps a late
open or model/prompt request from attaching to a session while its custom-tool
registry is being replaced.

## Security boundaries

- BrowserWindow uses context isolation and no Node integration. IPC handlers
  accept calls only from the current main renderer webContents and its
  top-level `senderFrame`; child-frame calls fail closed.
- Preload exposes allowlisted, typed operations only.
- The renderer is wrapped in a recovery error boundary. Unexpected render
  failures show a generic reload action without rendering raw exception text;
  local SQLite/Pi data remains the recovery source of truth.
- Main process validates paths, commands, URLs, IPC payloads, and server
  configuration. Main-window navigation accepts only the app renderer entry
  document or the exact development-server origin; arbitrary `file://` paths
  and external same-window navigations are blocked.
- Workspace paths are canonicalized before access. Windows drive-letter and UNC
  forms, Pi @-prefixed absolute forms, and remote file URLs are treated as
  absolute inputs even when the host running the policy is POSIX.
- Native file attachments are selected by the main process and read through
  FileService's canonical workspace boundary. Sensitive files, directories,
  symlink escapes, and files above the bounded 2 MB read limit are rejected
  before content is returned to the renderer; accepted content is appended
  only to the current Pi prompt and is not written to ZoMi SQLite. `@file`
  expansion fails closed when any mention cannot be read, so a missing or
  denied context is never replaced with fabricated placeholder content.
- Files-panel Reveal also resolves only Project-relative paths through that
  same boundary before calling Electron's `shell.showItemInFolder`; the
  renderer cannot provide an arbitrary absolute path or reveal a sensitive
  file outside the Project.
- The preload bridge normalizes rejected IPC calls into bounded user-facing
  errors before they reach React, removing Electron's internal channel prefix
  without hiding the actual local failure.
- Thread deletion is main-process-only and recoverable: an in-flight Pi pass is
  stopped, the session is closed, the session file is real-path checked inside
  Pi's sessions directory and against other Thread references, then moved to
  OS Trash before SQLite metadata is cascaded.
- Stdio MCP processes require an active Project context even when their
  persisted configuration contains a `cwd`; that `cwd` is canonicalized and
  must remain inside the owning Project. HTTP MCP has no local process cwd.
- Pi structured tool paths are checked again at the adapter's public
  `tool_call` boundary after following symlinks, including missing write
  targets through their nearest existing parent. Shell commands that resolve
  path-like arguments through an external symlink enter the same explicit
  outside-workspace approval path; unresolved POSIX/PowerShell variables,
  Windows `%VAR%` expansion, command substitutions, and backticks are treated
  as uncertain and enter that approval path too.
Goal Verification calls the same shared canonical shell policy before its
  process service runs, so a verification command cannot bypass the Pi tool
  boundary. While Plan Mode is active, verification permits inspection-only
  shell commands and rejects mutation, sensitive, or outside-workspace
  commands without an approval escape hatch. Uncertainty fails closed until
  explicitly approved outside Plan Mode.
- Permission policy executes before filesystem/process/network/MCP mutation;
  approval persistence is scoped to one call, Thread, or workspace and stores
  only the tool decision. Persisted keys include tool risk and context, so an
  ordinary bash approval cannot authorize a later dangerous or outside-
  workspace command.
- Renderer-facing Goal dispatch is limited to execution controls, safe plan
  edits, notes, and requests to begin verification. Verification results,
  completion transitions, safety blockers, and durable checkpoints are created
  only by main-process evaluators or lifecycle boundaries; typed IPC rejects
  renderer attempts to forge those ledger records.
- Pending approval UI is Thread-scoped. A permission event for a non-active
  Thread is cancelled immediately, and navigating away from a Thread cancels
  its unresolved request instead of carrying an approval dialog into a new
  workspace context. The main process emits `permission.resolved` with an
  explicit `approved`, `denied`, or `cancelled` outcome: an explicit Deny is
  distinct from UI/navigation, timeout, or shutdown cancellation, while a
  later real tool failure remains an `agent.tool.completed` error. The Pi
  adapter keeps the public `{ block, reason }` contract unchanged and uses
  Pi's public `message_end` replacement hook to persist a private outcome field
  on blocked `toolResult` messages; history normalization removes that field
  while preserving the structured Denied/Cancelled state for restored cards.
- Bash commands are inspected for conventional sensitive paths as well as
  structured tool paths, so `cat .env` and equivalent safe-classified commands
  cannot bypass the approval boundary; Plan Mode blocks them outright.
  Script-interpreter evaluation modes (`node -e`, `python -c`, and equivalent
  runtimes), nested shell execution, `xargs`, and mutating `find` actions are
  conservatively dangerous and require approval; explicit version/help
  queries remain safe inspection commands.
- Image attachments are capability-checked again in the main Pi adapter
  against the active session model; renderer gating is only a user experience
  affordance, never the enforcement boundary.
- Plan Mode is session-scoped runtime state. The renderer clears it in the
  main process whenever the active Thread changes, a Project changes, or the
  active Thread is archived, so the composer label and Pi permission gate
  cannot silently refer to different Threads.
- Project/Thread selection is reconciled as a state invariant: snapshot
  refreshes only refresh persisted data, while initial selection and explicit
  navigation own selection changes. If an active Thread is not owned by the
  active Project, the renderer clears the stale view and selects a valid local
  Thread before exposing the new workspace context.
- Plaintext secrets are never serialized into renderer storage, ZoMi metadata,
  or logs. OS-encrypted ciphertext may be stored by the main process as a local
  credential reference.
- MCP stdio children receive an allowlisted runtime environment plus explicitly
  configured encrypted values, not the full Electron parent environment.
  Ordinary configured values such as PATH and user-owned credentials remain
  supported; interpreter, dynamic-loader, and shell-startup controls are
  rejected at save time and filtered again before spawn.
- User Terminal, Pi's built-in bash, Goal Verification, and Git use a filtered
  inherited environment so conventional API keys, tokens, passwords, cookies,
  auth sockets, session secrets, interpreter/module controls, dynamic-loader
  variables, shell-startup hooks, and Git workspace/config/transport/askpass/
  external-command controls do not become child-process output, redirect the
  workspace, or change child startup before the requested operation. Ordinary
  Git author/committer metadata remains available for explicit commits;
  explicitly configured MCP values remain scoped to their MCP child and use
  the same process-control denylist.
- Enabled stdio MCP connections are keyed by `(serverId, canonical Project
  cwd)`, so opening or switching Projects creates/reuses that Project's own
  child instead of rebinding another open session. HTTP connections remain
  independent of Project cwd. Pi custom-tool closures and renderer inspection
  queries carry the owning Project cwd through the main-process boundary.
- HTTP MCP URLs reject userinfo, credential query parameters, and
  credential-shaped values before persistence or connection.
- Browser Preview is isolated and navigation is allowlisted to HTTP(S) URLs
  without embedded userinfo, credential-named query parameters, or
  credential-shaped values. Successful Agent bash output can surface a
  user-confirmed localhost/loopback Preview action; no URL is opened
  automatically, and rejected credential-bearing URLs never enter Preview
  state or renderer navigation. Preview `loadURL` requests are serialized per
  WebContentsView and carry a monotonically increasing request revision; a
  newer URL supersedes stale loading/error/navigation callbacks, while close
  invalidates both the view and queued requests before teardown.
- Git Diff redacts credential-shaped strings across ordinary file diffs in
  addition to suppressing complete diffs for conventional sensitive paths.
- Pi compaction completion events preserve success, provider failure, and
  cancellation semantics in the renderer; cancellation never appears as a
  successful compaction.

MVP does not claim OS-level sandboxing. This is an explicit post-MVP boundary.

## Goal state machine

Goal transitions are explicit and persisted:

    planning -> executing -> verifying
    executing -> paused | blocked | stopped
    verifying -> executing | completed | blocked
    paused -> executing | stopped
    blocked -> executing | paused | stopped

The main-process Goal service records a checkpoint for every meaningful
transition, moves an executing Goal to Verify after the Pi pass settles, and
blocks after three consecutive non-passing verification records, or after
three failed/skipped attempts without verified workspace progress, or a
redacted Pi execution error. A passed verification breaks the failed/skipped
run and resets the no-progress counter; a successful workspace-bounded file
progress event also resets that counter and advances the durable revision.
Application startup can restore the ledger but never
automatically resumes execution without a user action; an executing Goal is
paused before its Pi session is reopened after a runtime restart.
On macOS, closing the main window also pauses executing Goals and aborts an
in-flight pass where possible; Dock activation only recreates the window and
does not resume the Goal automatically.

Each new `/goal` receives one required objective criterion in the local Ledger.
The real main-process verification path binds a passed result to that default
criterion when no explicit criterion IDs were supplied; Goals with multiple
criteria must supply the mapping explicitly. Completion therefore requires
both a real verification record and satisfied required criteria.
When an older non-terminal local Goal has an empty criteria array, the Goal
service performs a one-time local migration that derives the same objective
criterion and records a migration checkpoint; terminal historical Goals are
left unchanged.

When a Goal is verifying, `VerificationService` runs an explicit command in the
active Project directory only after the main-process permission policy allows
it. Its permission decision includes lexical checks, the shared canonical
symlink/junction check, and fail-closed handling for unresolved shell
expansions. It validates the Project root before launch and again after the
child exits; if the directory was removed or replaced during the check, the
result is recorded with the structured `workspace-changed` failure reason,
the Goal is blocked instead of starting a repair prompt against the stale
session, and the result can never be passing evidence. It bounds captured
stdout/stderr, applies the shared sensitive-text redaction, terminates the
process tree on timeout or shutdown, and records the exit result as durable
Goal verification evidence. Generic Goal-action IPC cannot submit a
fabricated verification result.

Sensitive conventional credential paths (`.env`, private-key/certificate
extensions, SSH/cloud credential directories, and credential/token files) are
denied in Read Only and approval-gated in Agent/Full Access. The file tree,
search, preview, and `@file` context service omits those paths from renderer
facing results, while an approved Pi tool call still remains subject to the
main-process policy. Three consecutive verification attempts with no pass,
including permission-skipped attempts, create a durable Goal blocker.

## MCP and Web Search

MCP is a separate integration layer, not renderer access and not assumed Pi
functionality. Stdio and Streamable HTTP transports run in controlled
main-process services. Discovered tools and their server-provided JSON Schemas
are adapted into the ZoMi/Pi registry
with permission metadata. During Plan Mode, the adapter resolves application-
owned MCP names against the discovered tool metadata: only tools with an
explicit `readOnlyHint: true` and no destructive hint are allowed for
inspection, mutating or incompletely annotated tools are denied, and unknown
custom names fall back to the adapter's deny policy. Renderer-facing MCP inspection receives a sanitized
copy of each schema: structural keys remain available for inspection, while
default/example/constant values are redacted before crossing the main-process
boundary. Stdio children receive only the allowlisted runtime environment and
  explicitly configured encrypted values. Ordinary MCP values such as PATH
  remain available, while interpreter, dynamic-loader, and shell-startup
  controls cannot change child startup semantics; configured stdio cwd
  is canonicalized and must remain inside the active workspace. Each stdio
  connection is isolated per canonical Project cwd, and the Pi tool closure is
  bound to that same cwd. MCP server status and discovered-tool inspection in
  the renderer are also scoped to the active Project, while the settings
  service can still expose aggregate status for diagnostics. MCP connection
  replacement is transactional: a reconnect must complete transport handshake
  and tool discovery before the previous connection is closed. If a replacement
  fails, the error is surfaced for retry while the previous connection and its
  already-open Pi tool closures remain usable. The Pi-facing registry keeps
  readable `mcp__server__tool` names when the complete identifier is
  valid; otherwise the adapter emits a deterministic bounded provider-facing
  identifier while retaining the raw remote name only inside the main-process
invocation closure. Tool labels, descriptions, and prompt snippets are also
normalized, redacted, and bounded before entering the Pi registry. Returned MCP
content is treated as untrusted output too: content items and text are bounded
before entering the Pi transcript, and structured details have a separate
serialized size cap with recursive depth/item limits. The
Browser Preview uses an isolated WebContentsView, rejects non-HTTP(S) or
  userinfo-bearing URLs, serializes same-view navigation with latest-request
  ownership, and can be opened from a user-confirmed localhost URL detected in
  Agent output.

Web Search is a direct main-process adapter for user-configured Brave or
Tavily credentials; users can also connect a search MCP server independently.
The renderer receives configuration metadata only: it has no direct search
request IPC that could bypass tool permissions. Search execution occurs through
the main-process `web_search` Pi custom tool (or an MCP tool) and therefore
passes the same permission gate as other network tools. The adapter validates
returned source URLs as HTTP(S), rejects URL credentials and sensitive query
parameters, redacts result text at the application boundary, attaches a stable
provider attribution to each result, and exposes a stable `web_search` Pi
custom tool. Settings can disable Web Search and remove its encrypted local
credential; the main process deletes the setting and refreshes open Pi
sessions so the custom tool disappears immediately. Provider
OAuth/device-code links use the same credential-free HTTP(S) validator before
being offered to the system browser.
There is no ZoMi search proxy.

## Packaging

The package scripts use Electron + Vite for development/build and an
electron-builder-compatible configuration for macOS and Windows. Native
`better-sqlite3` and `node-pty` dependencies are rebuilt for the target
Electron/OS. Packaged app files exclude generated host `build` directories
for these native modules, leaving their declared platform prebuilds and
Windows ConPTY payloads to prevent a cross-target package from carrying a
host-architecture fallback ahead of the target binary. Signing and
notarization are environment-specific steps, not runtime dependencies.
`.github/workflows/verify.yml` runs the same native
rebuild, build, Electron smoke/E2E, target directory packaging, and packaged
smoke on macOS and Windows runners; the macOS leg includes the close/activate
lifecycle check. The Windows leg also builds the NSIS/zip release targets,
installs the NSIS package, runs the packaged Preview/Terminal E2E against the
installed executable, and uninstalls it in bounded steps.

## Verification expectations

Every boundary has unit/integration coverage where possible. The MCP
integration suite exercises both a real stdio fixture and a local SDK-backed
Streamable HTTP server through connect, discovery, invocation, and disconnect.
The Electron E2E
test validates launch, the secure bridge, workspace/thread persistence, Pi
AGENTS.md/Skills context visibility, Goal restart safety, and a real Pi session
resume; the optional credentialed `e2e:provider` harness validates the same
composer/UI/provider path with isolated temporary credentials when explicitly
invoked; the Goal verification integration/E2E paths validate a real
main-process command, permission boundary, timeout, exit status, and redacted
evidence; the smoke test validates packaged-process startup. User-facing Pi
messages and tool values pass through the shared redaction layer before being
emitted to the renderer. Live Pi text/thinking deltas use a bounded streaming
redactor that holds a trailing window and any sensitive span crossing the flush
boundary, so credential-shaped values split across provider chunks are not
released as raw partial text.
Real-provider tests are opt-in and require user credentials outside CI.

Pi lifecycle note: the public 0.84.1 `AgentSession` emits `agent_end` for the
current agent loop before it finishes queued follow-ups and post-run
compaction/retry handling. ZoMi therefore keeps a Thread running through
`agent_end` and emits the normalized idle boundary only on
`agent_settled`. Goal verification is triggered from that settled boundary,
so a Goal cannot enter Verify while Pi still owns queued Agent work.
Provider/runtime failures are also encoded by Pi as a final assistant message
with `stopReason: "error"`. The adapter holds that candidate through the
settled boundary and emits a redacted normalized `agent.status: error` only
when Pi did not schedule a retry. The main process then durably blocks an
executing Goal with redacted attempted-path/evidence details; user aborts and
retry-recovered turns do not enter that failure path. The `prompt()` and
`steer()` boundaries also catch failures from session ensure/open or adapter
startup that occur before Pi can emit any error event, and persist the same
redacted blocker. This keeps an executing Goal from being stranded after a
provider/authentication/session initialization rejection.
