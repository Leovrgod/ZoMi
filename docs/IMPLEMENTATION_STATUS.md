# ZoMi Implementation Status

Last updated: 2026-08-14

This is the durable, evidence-based checkpoint. A feature is not marked
complete because a screen exists; the status below distinguishes implemented
runtime paths from environment-dependent validation.

## Latest Project-first navigation and language checkpoint — 2026-08-14

The sidebar is now Project-first: Today/Yesterday/This week/Earlier date
headings and the redundant top-level New Thread/New Worktree controls are
removed. Each Project row keeps its own `+` action, so a new Thread is created
in the Project the user clicked. The command palette, keyboard shortcut, and
empty Project state remain available as alternate creation paths.

Application settings now persist a `language` value (`en-US` or `zh-CN`) with
legacy databases normalized to English when the field is absent or invalid.
Settings includes an Appearance language selector, and the shell, Project /
Thread navigation, Settings, Composer, conversation messages, command palette,
and context rail use the local renderer translation dictionary. No server,
account, or translation dependency was added.

Evidence after this checkpoint: `npm run typecheck` passed; `npm run lint`
passed with no warnings; `npm run build` passed typecheck, lint, 9 Vitest files
and 197 tests, plus the Electron bundle; `npm run e2e` passed the secure bridge,
Project-specific Thread, removed top-level controls, Chinese language toggle,
model picker, API-key clipboard, Pi context, and Goal/session checks; and
`npm run smoke` passed with the production Electron process alive for five
seconds. Packaging is not rerun for this renderer/settings-only milestone. The
MVP Goal remains active and is not marked `COMPLETED`.

## Latest Project–Thread and Settings usability checkpoint — 2026-08-14

The Project list now exposes a dedicated per-Project `+` action for creating a
Thread, while the global New Thread action remains scoped to the active
Project. The renderer passes the chosen Project identity through the existing
main-process Project/Thread service, switches to the new Thread, and the
Electron E2E test verifies that the persisted Thread belongs to the clicked
Project.

Settings now has a bounded full-page layout: its navigation stays fixed while
the content body scrolls inside the settings surface. The large native model
`select` popup is replaced by a searchable, capped custom picker with a hidden
native fallback for keyboard/accessibility compatibility. Native controls are
also given an explicit theme color scheme, and opening Settings first
unmounts the native Electron Preview view so it cannot cover the renderer.

Provider and Web Search key fields support normal keyboard paste and an
explicit clipboard button, plus temporary reveal. The key remains in the
uncontrolled input only until the main-process save call and is cleared after
handoff; an already configured key is never read back or displayed for
copying.

Evidence: `npm run typecheck`, `npm run lint`, and the production `npm run
build` passed with 9 Vitest files / 197 tests and the Electron bundle. The
updated `npm run e2e` passed the Project-specific Thread, model-picker search,
API-key clipboard/reveal, secure bridge, Pi context, and Goal restart-safety
checks. `npm run smoke` also passed with the production Electron process alive
for five seconds. Packaging was not rerun because this checkpoint changes
renderer interaction surfaces only.

This does not mark the MVP Goal `COMPLETED`.

## Latest desktop interaction alignment checkpoint — 2026-08-13

Settings is a full-page overlay with searchable sections. The Composer has a
searchable model picker, `@` file mention results, an inline permission card,
Enter-to-send, and a context ring. Tool cards use human labels and a Review
entry appears after mutating tools. Diff is a per-file Review surface that can
send a line back to the Composer. The sidebar searches Threads, groups them by
recency, shows running/relative time, and reveals actions on hover. ⌘K/Ctrl+K
opens a command palette. Threads can be forked or reverted to a message;
Worktree Threads get an isolated Git checkout under the local user-data
directory and become that Thread's workspace for Pi, Files, Git, and Terminal.

Evidence: `npx tsc --noEmit` and ESLint passed. Vitest reports 196 passing
tests plus the new workspace/UI and Git worktree cases. One pre-existing Pi
adapter integration assertion (`read, grep, and edit tools through Pi's real
loop`) still fails on current HEAD without these changes and is not treated as
a regression. `npm run e2e` passed on this source: renderer loaded, the
secure bridge is present, Project/Thread and Pi context persisted, and Goal
restart safety plus session resume passed. Production packaging was not
re-run in this checkpoint.

This does not mark the MVP Goal `COMPLETED`.

## Latest public repository hygiene checkpoint — 2026-08-13

The project is prepared for a public source repository with bilingual entry
points (`README.en.md` and `README.zh-CN.md`), an MIT license, contribution and
security guidance, issue/PR templates, Dependabot configuration, and a
repository-level `.gitattributes` file. The ignore rules exclude dependencies,
generated Electron output, local SQLite/WAL data, credentials, private keys,
logs, and machine-specific metadata. This milestone changes repository
publication hygiene only; it does not change the product runtime or the MVP
completion status. After the documentation and repository metadata changes,
`npm run build` passed with the Electron preflight, typecheck, lint, all 8
Vitest files / 189 tests, and the production Electron bundle.

## Latest dependency and clean-install checkpoint — 2026-08-13 22:42 Asia/Shanghai

The public npm registry still reports `@earendil-works/pi-coding-agent` stable
at `0.84.1`, matching `package.json`, `package-lock.json`, and the installed
adapter surface. `npm ci --dry-run` completed successfully, `npm ls
--depth=0` reported a clean dependency tree, and
`npm audit --omit=dev --audit-level=high` found zero production vulnerabilities.
The current 189-test source gate, macOS lifecycle E2E, and the current-source
Windows static package checkpoint remain the latest runtime/build evidence.

This closes no target-native Windows execution or installer evidence and does
not change the user's explicit deferral of live image-provider inference. The
MVP Goal remains active and is not marked `COMPLETED`.

## Implemented

- Authoritative product, engineering, and architecture documents exist:
  `ZOMI_SPEC.md`, `AGENTS.md`, and `docs/ARCHITECTURE.md`.
- Electron 43 + electron-vite + React 19 + TypeScript foundation is runnable.
  The renderer uses a sandboxed `.cjs` preload, context isolation, no Node
  integration, typed IPC, CSP, runtime zod validation, and a generic
  render-error recovery boundary that never displays raw exception details.
- SQLite persistence stores Projects, Threads, settings, Goal state and
  checkpoints, permission metadata, and MCP configuration. Pi remains the
  conversation/session source of truth.
- Local Project selection/addition, multiple Threads, rename/archive/restore,
  confirmed safe delete, durable Pi session references, and session resume are
  implemented. Archived Threads remain visible in an explicit Archived
  section and can be restored without changing their Pi session reference.
  Delete stops an in-flight Pi pass, closes the session, moves an owned session
  file to OS Trash, then cascades local Thread/Goal metadata; validation or
  Trash failures retain metadata. A restored executing Goal is paused before its
  Pi session is reopened so restart cannot trigger unattended work.
- Project/Thread navigation is race-safe: snapshot refreshes no longer use
  stale selection closures, an active Thread is always reconciled to the
  active Project, and switching/reloading clears stale conversation, Goal, and
  ResourceLoader context before the new Pi session is opened.
- Context panels are Project-scoped: switching Projects cancels stale Files
  tree loads and clears the previous file preview, while an active User
  Terminal is stopped before the new Project can receive input. Electron E2E
  covers both transitions so an old workspace process or file cannot remain
  attached to the visible Project.
- Files supports both syntax-aware preview and a main-process “Reveal” action:
  the selected path is canonicalized and checked against the active Project
  before Electron reveals it in Finder/file manager. The same boundary rejects
  sensitive files and symlink escapes; renderer IPC never accepts an arbitrary
  absolute path.
- Composer file attachments are real local context: the native file chooser
  runs in the main process, `FileService.readAbsolute` canonicalizes the
  selection and rejects sensitive files, directories, and symlink escapes,
  and accepted bounded content is appended to the current Pi prompt. The
  attachment chip is ephemeral renderer state and the content is not stored
  in ZoMi SQLite; unit/integration coverage exercises prompt formatting and
  the workspace boundary.
- `packages/pi-adapter` uses the installed public Pi 0.84.1 SDK only:
  `ModelRuntime`, `SessionManager`, `createAgentSession`,
  `DefaultResourceLoader`, built-in tools, custom tools, extension hooks,
  streaming events, auth, skills/AGENTS context, and compaction.
  Persisted Pi `user`/`assistant`/`toolResult` history is normalized at this
  boundary into renderer-safe ZoMi messages, so resumed Threads retain
  structured tool cards and never expose Pi-specific message roles or raw
  credentials to the renderer.
- Provider/model catalog, Pi API-key auth, Pi OAuth interaction prompts, local
  auth status, model selection, and auth removal are wired through the main
  process. Pi-supported login credentials stay in Pi's local auth flow; API
  keys for providers without a Pi login method are encrypted with Electron
  `safeStorage` in the main-process local store and restored through Pi's
  documented runtime overlay. Plaintext secrets are not serialized into ZoMi
  state or event logs.
- Pi-supported thinking/reasoning levels are exposed through the typed bridge,
  selected per Thread, persisted in SQLite, restored when the Pi session
  resumes, and clamped by Pi to the active model's available levels.
- Streaming assistant/thinking deltas, completed messages, structured tool
  cards, compaction lifecycle, errors, Markdown/GFM, and syntax highlighting
  render in the conversation UI.
- Pi tools for read/search/edit/write/bash/find/grep/ls run in the selected
  workspace. `@file` adds actual validated file content. Image attachments
  pass through Pi `PromptOptions.images` only for image-capable models, with a
  second main-process adapter check that rejects bypassed renderer requests.
  The Composer's Attach file action opens a main-process native chooser and
  returns only validated workspace content; image drag/drop remains separately
  capability-gated. Provider-auth refresh immediately updates the catalog's
  `ready` versus `auth needed` capability state.
- Read Only, Agent, and Full Access policy decisions run before Pi tool
  execution. Dangerous/network shell, outside-workspace paths, mutating tools,
  network search, MCP calls, and conventional sensitive-file paths are denied
  or approval-gated. Approvals support
  Allow once, Allow for this Thread, and Allow for this Workspace; only the
  scoped tool decision is persisted, never command arguments.
- Canonical workspace enforcement is shared by Pi's public `tool_call`
  extension, Goal Verification, and durable Goal progress bookkeeping.
  Structured paths and shell path-like arguments follow symlinks/junctions;
  missing write targets walk to their nearest existing parent, unresolved
  shell expansion is fail-closed into explicit approval, and external paths
  cannot be recorded as verified Goal files. Project-owned main-process
  operations also recheck the persisted canonical root before use, rejecting a
  missing root or a directory replaced by an external symlink/junction.
- User Terminal uses node-pty with macOS/Linux shell selection and Windows
  `ComSpec` selection. Git status/diff and explicit user-confirmed commits are
  implemented in the main process; sensitive-file diff sections are omitted
  before diff content reaches the renderer. Each Terminal PTY is owned by the
  Project that created it; typed write/resize/stop calls and output/exit events
  carry that Project identity, and mismatched ownership fails closed.
- `/plan`, `/goal`, `/compact`, `/model`, `/new`, and `/settings` work through
  the typed bridge. Plan Mode blocks mutations. Goal Mode persists objective,
  criteria, tasks, decisions, blockers, verification, checkpoints, and next
  action; the current ledger is injected into Pi's public
  `before_agent_start` extension hook on every turn, execution settles into
  Verify, supports repair/pause/resume/stop, requires passing evidence for
  completion, and blocks either three consecutive non-passing verification
  attempts or three failed/skipped attempts with no verified workspace progress
  to prevent unattended spinning.
  The Ledger persists a progress revision and execution baseline so this guard
  survives compaction, session resume, and application restart. Plan Mode is cleared in the main
  process when the active Thread/Project changes or the active Thread is
  archived, keeping the visible composer mode aligned with the Pi permission
  gate.
- Goal acceptance semantics — every new `/goal` writes one required
  objective criterion into the local Ledger. The main-process verification
  service binds a real verification result to that criterion when it is the
  single default criterion; multiple criteria remain explicit, and completion
  still requires a passed verification plus satisfied required criteria.
- Goal verification is a real main-process path: `VerificationService` runs
  the user-selected command in the active Project, after the same permission
  policy boundary used for shell execution, with a bounded timeout, capped and
  redacted stdout/stderr evidence, process-tree cleanup, and a durable
  `VerificationResult`. The renderer cannot inject a fabricated verification
  result through the generic Goal action IPC.
- Goal safe editing is a main-process state-machine action. The Goal panel can
  edit objective, acceptance criteria, and tasks only while planning, paused,
  or blocked; executing, verifying, and terminal Goals reject the action.
  Renderer-controlled status/evidence is never trusted: changed criteria/tasks
  are reset to pending with empty evidence, unchanged entries retain evidence,
  and satisfied criteria/completed tasks cannot be deleted or renamed.
  Unit/integration/Electron E2E coverage verifies the edit path and restart-safe
  persistence.
- Explicit Goal checkpoint actions are written to the durable
  `goal_checkpoints` table as well as updating the current ledger summary;
  checkpoint ownership is validated at the main-process service boundary.
- Observable Goal progress — successful Pi `write`/`edit` completions now feed
  a main-process GoalService progress checkpoint with bounded, redacted
  workspace-relative `filesTouched`. Failed tools, sensitive paths, and paths
  outside the active Project are excluded. Integration coverage verifies the
  event boundary and SQLite reopen persistence.
- Goal context continuity — the ledger injected through Pi's public
  `before_agent_start` hook includes constraints, boundaries, and a bounded
  verified `filesTouched` list, not only status and verification summaries.
  The active Pi session also reports its public automatic-compaction setting in
  Settings; lifecycle events remain visible in the conversation.
- MCP supports stdio and Streamable HTTP transports, encrypted environment
  values, workspace-bounded stdio cwd, connect/disconnect, discovery, Pi
  registry adaptation with discovered JSON Schemas preserved for model tool
  arguments, per-Project stdio connection isolation, credential-bearing HTTP
  URL rejection, policy metadata, and a renderer-safe schema inspection view
  that redacts default/example/constant values without removing structural
  fields.
  Web Search supports direct
  user-owned Brave/Tavily requests and a Pi custom tool without a ZoMi proxy;
  response mapping validates HTTP(S) source URLs, rejects credential-bearing
  URL forms, redacts sensitive text, activates the custom tool in Pi sessions,
  and exposes a Settings action that deletes the encrypted local credential and
  refreshes open Pi sessions.
- Browser Preview is implemented with isolated main-process WebContentsView,
  HTTP(S) validation, bounds synchronization, navigation, reload, and open
  external actions. Successful Agent bash output also surfaces a user-clicked
  localhost/loopback Preview action; malformed and userinfo-bearing Preview
  URLs are rejected before navigation.
- Settings, responsive graphite UI with dark/light/system themes, contextual
  Preview/Diff/Files/Terminal/Goal/MCP panels, dynamic/default Pi model
  selection, project/thread switching, resizable context panels, filename
  filtering, terminal resize/lifecycle/clear/copy/exit controls, distinct Pi
  Steer and follow-up Queue affordances, practical image drag/drop, isolated
  Preview navigation, local data/security descriptions, and recovery/error
  states are implemented.
- Desktop interaction alignment: Settings is a searchable full-page overlay;
  Composer has a searchable model picker, `@` file mentions, an inline
  permission card, and a context ring; tool cards are human-readable; Diff is
  a per-file Review panel; the sidebar searches Threads beneath their
  Projects without date-group headings; ⌘K opens a command palette; Threads
  can be forked, reverted to a message, or started on a ZoMi-managed Git
  worktree.
  macOS packages now include a ZoMi-owned `build/icon.icns` instead of
  electron-builder's fallback Electron icon.
- Both primary navigation surfaces are resizable: the Project/Thread sidebar
  and contextual panel expose bounded pointer and keyboard separators. Widths
  are ephemeral renderer view state, so resizing cannot mutate workspace
  metadata, Pi session files, or the Goal Ledger.
- Provider/auth controls keep the full installed Pi catalog available while
  prioritizing the configured default provider, then an already authenticated
  provider, and finally an alphabetical provider order. This keeps first-run
  setup usable with large catalogs without hiding provider capability.
- The Settings context section displays Pi ResourceLoader's detected AGENTS.md
  paths and Skills, and the composer exposes the extensible slash-command
  registry as an interactive picker instead of requiring users to memorize it.
- Local Electron screenshot QA covered the normal macOS light and dark themes,
  Settings context panel, and the composer footer: the visible capability
  state is now a short status, the complete explanation remains in its
  tooltip, and the local-agent safety note no longer crowds the composer at
  the normal window width. This is a local screenshot inspection, not a claim
  that the blocked In-app Browser visual-audit path passed.
- Codex-language interaction audit — the current macOS screenshots confirm the
  graphite workspace, left Project/Thread navigation, bottom composer, and
  contextual right rail form one coherent conversation-first surface. The
  first-run sidebar now disables `New Thread` until a Project exists, with a
  tooltip explaining the prerequisite; the keyboard shortcut remains a safe
  no-op in the same state. Source E2E asserts both disabled first-run and
  enabled selected-Project states. Screenshots are saved under
  `dist/ui-audit-2026-08-12/`; the app-internal browser cannot inspect the
  local `file://` renderer, so this is an Electron screenshot audit rather than
  a claim of full accessibility or browser-based visual QA.
- Current Electron screenshot evidence — a fresh macOS arm64 capture on
  2026-08-12 covers the first-run welcome state, light Thread workspace, dark
  Thread workspace, and dark Goal Ledger panel in
  `docs/ui-audit-01-welcome.png`, `docs/ui-audit-02-thread.png`,
  `docs/ui-audit-03-dark-thread.png`, and `docs/ui-audit-04-dark-goal.png`.
  The captures confirm the same sidebar/conversation/composer/context-rail
  grammar across themes and the Goal panel's durable-state hierarchy. The
  in-app Browser still rejects this local `file://` URL before DOM or screenshot
  inspection, so browser-based visual/accessibility audit remains explicitly
  unclaimed.
- Platform-stable shell icon pass — navigation, contextual rail, Preview,
  Composer, tool cards, MCP, and Terminal actions now use pinned
  `lucide-react@1.31.0` SVG icons instead of platform-dependent Unicode
  glyphs. The ZoMi-owned Z mark remains unchanged, accessible names are
  semantic, and shortcut labels show `⌘` on Apple platforms or `Ctrl` on
  others. A real Electron screenshot inspection confirmed the light and dark
  shell layouts remain aligned.
- Accessibility and interaction pass — icon-only Composer/Preview/rail
  actions, Files tree nodes, Terminal output/input, MCP form fields, and Git
  diff/commit controls now expose semantic names or state. Thread rename is a
  keyboard-reachable action instead of a double-click-only affordance;
  approval/Auth/confirm dialogs expose dialog semantics and Escape handling;
  Plan Mode and contextual rail state expose pressed state. Tool cards now
  treat an empty `{}` result as completed rather than still running. Electron
  E2E covers the new labels, directory `aria-expanded`, keyboard rename, and
  the existing lifecycle path.
- Permission UI E2E — the real Electron renderer now drives a dangerous Goal
  Verification command through the main-process approval event, verifies the
  `Allow bash?` dialog and approval/confirmation copy, denies it, observes a
  `skipped` verification result, and then completes a safe verification path.
- Provider failures produce redacted diagnostics and block an executing Goal
  with attempted path, evidence, and an explicit unlock action; child panel
  operations expose real errors instead of silently falling back.
- Goal execution controls are connected to the Pi session lifecycle: pausing
  or stopping an executing Goal aborts the current Pi pass before persisting
  the requested Ledger state, intentional aborts do not auto-transition into
  Verify, and Resume/Repair from the Goal panel submits a fresh Goal pass.
- macOS window lifecycle is safe for active Goals: closing the main window
  pauses executing Goals (and aborts an in-flight Pi pass where possible),
  while Dock activation recreates the window without automatically resuming
  work. Integration coverage and the macOS lifecycle E2E verify the durable
  paused state after close/reopen.
- Provider and Web Search secret inputs are uncontrolled password fields rather
  than React state, are never persisted by the renderer, and are cleared after
  the main-process handoff. Pi auth status and search configuration return only
  non-secret metadata to the renderer.
- Persisted Pi session messages are recursively redacted at the adapter
  boundary before they cross into the renderer, matching the redaction applied
  to live events. Authentication links are limited to HTTP(S), and E2E fixture
  userData is removed on both success and launch failure.
- Main-window navigation is restricted to the renderer entry document or the
  exact development-server origin, and every typed IPC handler rejects calls
  from any WebContents other than the current main renderer. A pure navigation
  policy test covers local-file traversal and dev-origin spoofing.
- File tree, file search, file preview, and `@file` context all apply the same
  sensitive-path policy; conventional credential files are omitted rather than
  merely failing after they have crossed into renderer-facing metadata.
- Files search only tolerates an explicit scan race when a file disappears
  (`ENOENT`/`ENOTDIR`); permission and other read failures surface as a redacted
  user-facing error instead of being silently treated as empty content.
- Shell commands are also checked for conventional sensitive paths before Pi
  execution, covering redirection and scripting-style access such as `cat
  .env`; Read Only denies, Agent/Full Access asks, and Plan Mode blocks.
- Workspace boundary canonicalization — Pi's public `tool_call` extension gate
  now follows structured tool paths through symlinks before execution, blocks
  `read/write/edit/grep/find/ls` paths that resolve outside the canonical
  Project, and approval-gates bash path-like arguments that reach outside via
  a workspace symlink. Missing write targets, `~`, `@`, and `file://` forms are
  normalized at the policy boundary; unresolved shell expansions are treated
  as outside-workspace uncertainty and enter the same approval gate, including
  Windows `%VAR%` expansion. Adapter integration tests cover both POSIX
  symlinks and Windows junction mode when run on the target platform.
- Shared canonical verification boundary — Goal Verification uses the same
  symlink/junction-aware shell path policy as Pi, treats unresolved expansion
  as explicit outside-workspace approval, and records no linked external file
  as durable Goal progress. Permission requests are registered before their
  event is emitted, so immediate approval responses are race-safe. Plan Mode
  applies the same read-only/mutation refusal to verification commands.
- The dangerous-shell classifier now treats common file mutations (`rm`, `mv`,
  `cp`, and related commands) plus broader Git history/worktree mutations as
  approval-gated, including package bootstrap and permission changes, while
  leaving `npm test`, `git status`, `git log`, and `git diff` inspection
  commands safe; unit coverage exercises both sides.
- Shell interpreter hardening — `node/python/ruby/perl/php/deno/bun` execution
  modes, nested shells, PowerShell command modes, `xargs`, and mutating
  `find` actions are classified as dangerous before execution. `--version` and
  `--help` remain safe inspection commands, and the real Electron Goal
  Verification E2E now uses a non-interpreter `printf/echo` success check. A
  direct Pi adapter regression also proves interpreter approval happens before
  the tool can execute.
- User Terminal, Pi's built-in bash, Goal Verification, Git, and MCP stdio
  children filter inherited environment variables before child-process
  execution. Conventional API-key, token, password, auth-socket, cookie, and
  session-secret names are omitted; explicitly configured MCP values remain
  scoped to that server.
- User Terminal Project ownership checkpoint — a Terminal session UUID is no
  longer sufficient to authorize PTY access. The main-process service records
  the owner Project ID, IPC validates the presented Project before write,
  resize, or stop, and renderer events include/filter the same identity. The
  renderer stops a previous session with its recorded owner during Project
  switching. A real node-pty integration regression rejects cross-Project
  access while preserving output, cleanup, and credential filtering.
- `.github/workflows/verify.yml` provides a target-native `macos-14` and
  `windows-2022` matrix for native rebuild, full build, Electron smoke/E2E,
  directory packaging, packaged smoke, and Windows NSIS/zip artifact build;
  its Windows leg also installs, launches, and uninstalls the NSIS package in
  a bounded smoke step.

## Verification evidence

Executed successfully through 2026-08-13 in this workspace; historical
checkpoints remain below:

- Latest macOS arm64 shared-boundary release gate on 2026-08-12 — the
  symlink-aware Pi `tool_call` boundary, Goal Verification approval denial,
  durable progress exclusion, missing-write-target regression, and unresolved
  shell-expansion approval regression and explicit file-search error handling
  plus Plan Mode verification refusal and interpreter-shell hardening passed
  `npm run build` (8 files, 74 tests), `npm run e2e`, `npm run smoke`,
  and `npm run e2e:lifecycle`. `CSC_IDENTITY_AUTO_DISCOVERY=false npm run
  dist:mac` regenerated the unsigned arm64 DMG/ZIP. `unzip -tq`, `hdiutil
  verify`, app/native Mach-O arm64 checks, executable `spawn-helper`, app.asar
  and icon presence, and absence of packaged native build directories passed.
  `npm run smoke:packaged` and `npm run e2e:packaged` passed against the
  artifact, including a real HTTP Preview and Terminal output. The only
  packaged smoke diagnostics were the known bounded Electron GPU/network
  service restart warnings; the post-gate process check found no ZoMi/Electron
  test processes.
- Preview credential boundary checkpoint on 2026-08-12 — the shared HTTP(S)
  URL validator now rejects userinfo, credential-named query parameters, and
  credential-shaped values before untrusted Agent output can surface a local
  Preview suggestion or renderer `preview.state` URL. Unit coverage covers
  `api_key`, `access_token`, and `token` cases. After the change, sequential
  source `npm run e2e`, `npm run smoke`, and `npm run e2e:lifecycle` passed;
  the regenerated unsigned arm64 DMG/ZIP passed ZIP/DMG/native checks,
  packaged smoke, and packaged Preview/Terminal E2E. Windows runtime and live
  image provider evidence remain explicitly deferred.
- Git Diff credential boundary checkpoint on 2026-08-12 — the Diff service now
  applies the shared credential redactor after sensitive-path suppression, so
  API-key and bearer-shaped values in ordinary files do not reach the renderer.
  Integration coverage covers both `.env` and a normal `notes.txt` diff; the
  post-change full build (8 files, 74 tests), source E2E/smoke/lifecycle, and
  regenerated unsigned arm64 package static checks, packaged smoke, and
  packaged Preview/Terminal E2E all passed.
- Compaction cancellation UI checkpoint on 2026-08-12 — the renderer now
  distinguishes successful Pi compaction, provider/error failure, and an
  aborted compaction; a cancelled compaction explicitly says the existing
  context was kept instead of claiming success. Shared unit coverage covers
  all three states. After this change, `npm run build` passed with 75 tests;
  source E2E, smoke, macOS lifecycle E2E, unsigned arm64 ZIP/DMG/native
  checks, packaged smoke, and packaged Preview/Terminal E2E all passed.
- Credentialed compaction harness checkpoint on 2026-08-12 — the isolated
  `npm run e2e:provider` harness now accepts `ZOMI_E2E_COMPACT=success|failure`,
  invokes the typed `/compact` bridge after the real provider stream, and
  asserts the corresponding success or explicit Pi failure message in the
  Electron UI. Success remains opt-in because Pi correctly rejects a fresh,
  short session as `session too small`; no credential is logged or retained.
  After this harness change, typecheck, lint, all 75 tests, source E2E/smoke/
  lifecycle, unsigned arm64 DMG/ZIP/native checks, packaged smoke, and
  packaged Preview/Terminal E2E passed.
- Current Windows static-package checkpoint on 2026-08-12 — the source build
  was assembled with `npx electron-builder --win --x64 --dir
  --config.npmRebuild=false` into `dist/win-check-current`. The PE32+ x64
  `ZoMi.exe`, `better-sqlite3` and `node-pty` Win32 x64 payloads, `app.asar`
  entry points, and absence of packaged native `build` directories all passed
  static inspection. This refreshes artifact evidence only; Windows runtime,
  PTY behavior, NSIS installation, and uninstall remain target-native checks.
- Windows packaging fail-closed checkpoint on 2026-08-12 — `afterPack` now
  verifies the target architecture's `better-sqlite3`, `pty.node`,
  `winpty-agent.exe`, and ConPTY `OpenConsole.exe` before a Windows package is
  accepted. The macOS path keeps its executable `spawn-helper` check; the new
  Windows guard prevents a target-native CI package from silently omitting a
  required PTY runtime file.
- Cross-platform MCP argument checkpoint on 2026-08-12 — the MCP form now
  parses quoted arguments and escaped separators while preserving ordinary
  Windows backslashes, so paths such as `C:\\Program Files\\ZoMi` reach the
  stdio transport intact. Unterminated quotes surface as a real form error;
  unit coverage covers Windows paths, quoted values, escaped spaces, and the
  failure case.
- Post-change verification checkpoint on 2026-08-12 — after the MCP parser
  change, typecheck, lint, 77 tests, production build, source E2E/smoke/
  lifecycle, current unsigned arm64 package static checks, packaged smoke, and
  packaged Preview/Terminal E2E all passed. `npm audit --omit=dev` reported
  zero vulnerabilities; the refreshed x64 Windows directory package also
  passed target-native payload inspection.
- MCP stdio workspace-binding hardening checkpoint on 2026-08-12 — the main
  service now rejects a stdio connection without an active Project even when
  persisted configuration supplies a `cwd`; when a Project is present, the
  configured cwd remains canonicalized and bounded inside that Project. The
  integration suite covers both the unscoped-cwd rejection and the existing
  outside-workspace rejection.
- Git status UI checkpoint on 2026-08-12 — the Diff panel now renders every
  changed path with staged/unstaged status labels from the real Git status
  contract, while retaining the redacted unified diff and explicit commit
  action. Electron E2E now creates a temporary Git repository, makes a real
  unstaged edit, and asserts both the status row and diff content.
- Post-Git-status release gate on 2026-08-12 — typecheck, lint, 78 tests,
  source E2E/smoke/lifecycle, refreshed unsigned arm64 DMG/ZIP integrity and
  native-payload checks, packaged smoke, and packaged Preview/Terminal E2E all
  passed. The packaged smoke emitted only the known bounded Electron
  GPU/network-service restart warnings.
- Current Windows static artifact refresh on 2026-08-12 — the x64 directory
  package was regenerated from the Git-status UI revision with
  `electron-builder --win --x64 --dir --config.npmRebuild=false`; PE32+ app,
  better-sqlite3, node-pty, `app.asar` entry points, and native build-directory
  hygiene passed inspection. Target-native Windows runtime, installer, and PTY
  behavior remain unclaimed.
- Latest source-aligned package gate on 2026-08-12 — after the untracked-file
  status-label refinement, `dist:mac` again passed the 78-test build and
  regenerated the arm64 DMG/ZIP; ZIP/DMG integrity, arm64 native payloads,
  packaged smoke, packaged Preview/Terminal E2E, and the refreshed Windows x64
  static payload inspection all passed.
- Git commit intent checkpoint on 2026-08-12 — the Diff panel now requires a
  visible `Review commit` step followed by `Confirm commit`; the confirmation
  states that only already-staged changes are included. Electron E2E stages a
  real fixture, verifies Cancel leaves the temporary repository at `E2E
  baseline`, then verifies Confirm creates the local `E2E explicit commit`.
  The main-process GitService remains the only commit executor and continues
  to redact output. After this change, typecheck, lint, all 106 tests,
  production build, source E2E, macOS lifecycle E2E, source smoke, unsigned
  arm64 DMG/ZIP packaging, packaged smoke, and packaged Preview/Terminal E2E
  passed. ZIP/DMG integrity, `better-sqlite3` and `node-pty` darwin-arm64
  payload inspection, executable packaged spawn-helper, absence of generated
  native build directories, both npm audit modes, workspace secret scan, and
  no-residual-ZoMi-process checks also passed. Windows target-native runtime,
  installer, and PTY evidence plus the user-deferred live image-provider run
  remain explicitly open.
- Electron MCP lifecycle checkpoint on 2026-08-12 — source E2E now uses the
  repository's real stdio MCP fixture through the visible panel: it saves a
  server, connects it in the active Project, waits for the discovered `echo`
  tool and verifies the typed bridge returns its Project-scoped metadata, then
  disables and removes the server. This complements the existing service-level
  stdio/Streamable HTTP invocation and permission tests. The follow-up source
  and packaged gates passed: 106 tests, typecheck, lint, production build,
  source/lifecycle E2E, source smoke, packaged smoke, and packaged
  Preview/Terminal E2E. Windows target-native runtime/installer/PTY and live
  image-provider validation stay open.
- Settings/Search evidence checkpoint on 2026-08-12 — Electron E2E now selects
  a real model from the installed Pi catalog, verifies `defaultProvider` and
  `defaultModel` through the typed local snapshot, reloads the app, and asserts
  the composer restores the same model. Web Search integration now also invokes
  the registered `web_search` Pi custom tool against a dependency-injected
  user-owned adapter and verifies the returned source content, complementing
  the existing provider mapping/error and tool-registration tests. The source
  and packaged gates for this checkpoint passed: 106 tests, typecheck, lint,
  production build, source/lifecycle E2E, smoke, unsigned arm64 DMG/ZIP,
  packaged smoke, packaged Preview/Terminal E2E, integrity/native payload
  checks, audits, secret scan, and process cleanup. Windows target-native and
  live image-provider validation remain open.
- Latest integrated macOS checkpoint on 2026-08-12 — the current source and
  unsigned arm64 DMG/ZIP include the Git review/confirm boundary, real
  Project-scoped MCP UI lifecycle, installed-Pi default model persistence, and
  executable Web Search custom-tool coverage. The final gate passed all 106
  tests, typecheck, lint, production build, source Electron E2E, macOS
  lifecycle E2E, source smoke, packaged smoke, and packaged Preview/Terminal
  E2E. ZIP/DMG integrity, Electron/better-sqlite3/node-pty arm64 payloads,
  executable spawn-helper, native build-directory hygiene, both npm audit
  modes, workspace secret scan, and no-residual-ZoMi-process checks passed.
  The only disclosed MVP evidence gaps remain Windows target-native
  runtime/installer/PTY validation and the user-deferred live image-provider
  run; neither is represented by a mock or a ZoMi backend.
- Pi follow-up contract checkpoint on 2026-08-12 — a real Pi session setup
  regression now locks the public `AgentSession.prompt` boundary: a streaming
  request is sent with `{ streamingBehavior: "followUp" }`, while an idle
  request remains a normal prompt. This protects the composer Queue path from
  silently becoming a concurrent prompt after a Pi SDK upgrade. The test spy is
  applied only after the real session/resource-loader setup and is not used by
  production code; no fake agent is shipped. The source gate is rerun after
  this checkpoint, while Windows target-native and live image-provider
  validation remain open.
- Pi steer vertical slice on 2026-08-12 — the typed adapter boundary now also
  exposes Pi's public `AgentSession.steer()` method. The busy Composer shows a
  distinct Steer action beside Queue and Stop: Steer interrupts the current
  turn, Queue waits as a Pi follow-up, and neither path exposes Pi objects to
  the renderer. Main-process session checks reject Steer while idle, and the
  adapter keeps the same image-capability and redacted-error guards as prompt.
  Integration coverage now locks both public call shapes; full source and
  packaged gates are rerun after this change. Windows target-native and live
  image-provider validation remain open.
- Post-hardening release gate on 2026-08-12 — the full build passed with 78
  tests; source E2E, smoke, macOS lifecycle E2E, refreshed unsigned arm64
  DMG/ZIP integrity and native-payload checks, packaged smoke, and packaged
  Preview/Terminal E2E all passed. The refreshed x64 Windows directory package
  still passed PE32+ native-payload inspection. Packaged smoke emitted only the
  known bounded Electron GPU/network-service restart warnings.
- Latest macOS arm64 accessibility release gate on 2026-08-12 — after the
  semantic control/dialog and keyboard-rename pass, `npm run e2e` passed with
  real nested Files fixtures and updated accessible names; `npm run build`
  passed typecheck, lint, 70 tests, and the production bundle; source smoke,
  macOS lifecycle E2E, unsigned arm64 DMG/ZIP integrity/native checks,
  packaged smoke, packaged Preview/Terminal E2E, and the no-leftover-process
  check all passed. Packaged smoke emitted only the known bounded Electron
  GPU/network-service restart warnings.

- `npm ci` — dependency tree installed from `package-lock.json`. The first
  attempt encountered a stale generated `.DS_Store` residue inside
  `node_modules/typebox`; that exact residue was moved outside the dependency
  tree and a clean lockfile install then passed.
- `npm ls --depth=0` — final dependency tree is clean, including Pi 0.84.1,
  Electron 43.3.0, MCP SDK 1.30.0, and the rebuilt native modules.
- `npm view @earendil-works/pi-coding-agent version` — the current npm
  registry stable is 0.84.1, matching `package.json` and
  `package-lock.json`; the adapter remains on the public SDK surface.
- `npm run rebuild:native` — rebuilt `better-sqlite3` and `node-pty` for
  Electron 43.3.0 arm64.
- `npm run dev` — Electron development process stayed alive for seven seconds.
- `npm run typecheck` — passed.
- `npm run lint` — passed.
- `@file` context contract hardening — the renderer now delegates mention
  expansion to a shared helper whose only filesystem dependency is the typed,
  main-process-backed reader. Unit coverage verifies actual returned content,
  readable failure markers, and the five-mention bound; this keeps the
  composer path testable without inventing an agent or bypassing workspace
  validation.
- Generic file-attachment checkpoint — the main-process native chooser now
  returns only `FileService.readAbsolute` content after canonical workspace,
  sensitive-file, directory, and symlink checks. A temporary Composer chip
  appends accepted content to the actual Pi prompt without storing it in ZoMi
  SQLite; the 80-test suite covers prompt formatting/escaping and the
  workspace boundary.
- `npm test` after service coverage — 8 test files, 39 tests passed, including
  SQLite restart/Goal Ledger persistence, repeated-failure blocking, a real
  stdio MCP server discovery/invocation, Pi session creation with AGENTS.md /
  Skills, PTY Terminal output, Git status/diff/commit, and scoped approval
  persistence plus safe pausing of an executing Goal during runtime restore,
  nested message/tool-value redaction, explicit Goal checkpoint persistence,
  MCP stdio cwd boundary enforcement, encrypted provider API-key storage with
  Pi runtime restoration after adapter restart, and real Goal verification
  command execution including non-zero exit, timeout, and redacted output,
  sensitive-file approval policy across tree/search/preview context,
  repeated skipped-verification blocking, Thread thinking-level persistence,
  risk/context-isolated persisted approval keys,
  user-owned Brave/Tavily response mapping plus HTTP failure handling through
  the Web Search adapter seam, and a real SDK Streamable HTTP MCP server
  connect/discover/call/disconnect lifecycle plus stdio cwd rebinding across
  active Projects.
- `npm run build` — typecheck, lint, tests, and production Electron build
  passed.
- `npm run smoke` — current Electron process stayed alive for five seconds;
  the bounded harness terminated the whole process group and left no smoke
  processes behind.
- `npm run e2e` — renderer loaded, secure bridge exposed no `require`, Settings
  theme persistence and the MCP entry point worked, a local Project/Thread
  persisted, the right context panel aligned to the full-height grid and
  resized by keyboard, filename search filtered the Files tree, Terminal
  start/output/clear/copy/stop controls worked, a Thread archived through the
  UI, Pi ResourceLoader context showed project AGENTS.md and Skills, a locally
  saved provider API-key status survived app restart, Pi resumed the same
  session after app restart, an executing Goal restored as paused with its
  checkpoint intact, the Pi-supported thinking level round-tripped through the
  typed bridge, a real Goal verification command passed through the typed
  main-process bridge, and Preview loaded a local HTTP fixture while rejecting
  `file://`.
- Test-state isolation — regular Electron E2E and the opt-in credentialed
  provider harness now set Pi's public `PI_CODING_AGENT_DIR` to a temporary
  directory, so session/auth/configuration test state cannot touch the user's
  global Pi agent directory. The app itself continues to use Pi's normal local
  agent directory in daily operation.
- E2E restart-isolation regression fix — the second Electron launch now carries
  the same temporary public Pi agent directory as the first launch, so local
  provider auth and the persisted Pi session are tested against one isolated
  runtime across restart. Two consecutive `npm run e2e` runs passed, while the
  global `/Users/leo/.pi/agent/sessions` file count remained unchanged at 2.
- Current Pi/package checkpoint — npm reports `@earendil-works/pi-coding-agent`
  `0.84.1` as the current `latest`, matching the installed lockfile version.
  After the isolation fix, packaged Electron smoke, ZIP integrity, DMG
  `hdiutil verify`, the supplied-key workspace scan, and the no-leftover-process
  check all passed.
- Credential-boundary audit checkpoint — Pi auth prompt messages, placeholders,
  and option descriptions are now redacted before renderer events, matching the
  existing redaction of auth notifications, tool data, messages, and errors.
  After this change `npm run build` (51/51), E2E, Electron smoke, unsigned arm64
  macOS packaging, packaged smoke, ZIP integrity, and DMG verification passed.
- Streaming provider-output boundary checkpoint — text and thinking
  `message_update` deltas now pass through a bounded `StreamingTextRedactor`
  in the Pi adapter, so credential-shaped values split across provider chunks
  cannot cross into renderer events before the complete span is known. The
  remaining buffer is redacted at message/agent settlement, and normalized
  final messages remain independently redacted. The split-chunk unit regression
  and the full macOS gate passed: `npm run build` (52/52), E2E, Electron smoke,
  unsigned arm64 packaging, packaged smoke, ZIP integrity, DMG verification,
  workspace secret-pattern scan, and no-leftover-process check.
- Image capability UX checkpoint — Composer and Settings model options now
  label `text` versus `image`, the composer visibly reports the active
  capability, and image attachment remains disabled with an explicit
  explanation until an image-capable model is selected. Renderer E2E verifies
  the disabled state without credentials, while the Pi adapter integration
  test verifies that a bypassed image request is rejected for a text-only
  session. The opt-in credentialed harness now exercises the actual Attach
  image button/file-chooser path when `ZOMI_E2E_IMAGE` is supplied. Selecting
  a catalog image model without its provider credential remains a real Pi auth
  error, not a test shortcut; the live image criterion is still open. The
  post-fix macOS gate passed typecheck, lint, `npm test` (52/52), production
  build, E2E, regular Electron smoke, unsigned arm64 DMG/ZIP packaging,
  packaged smoke, ZIP integrity, and DMG verification. The only observed
  packaged-smoke GPU/network messages are bounded Electron harness warnings;
  the app stayed alive and terminated cleanly.
- `npm run e2e:provider` — the opt-in credentialed Electron UI stream harness
  passed with the user-supplied temporary DeepSeek credential and
  `deepseek-v4-flash`. It configured auth through the typed bridge, selected the
  current Pi model catalog entry, sent through the real composer, observed the
  assistant response in the Electron UI, removed auth, and deleted its
  isolated temporary userData and Pi agent directory. No credential or raw
  provider response was logged. An
  optional `ZOMI_E2E_IMAGE` requires an image-capable selected model and
  exercises the real image attachment path; that branch still needs an
  image-capable provider credential.
- `CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:dir` — current post-redesign
  macOS arm64 directory packaging passed after native rebuild;
  `dist/mac-arm64/ZoMi.app/Contents/MacOS/ZoMi` launched and the dedicated
  `npm run smoke:packaged` stayed alive for five seconds. A preceding default
  signing attempt was stopped after evidence of `codesign` stalling while
  signing Electron locale resources; signing is not an MVP runtime dependency.
  Notarization was not configured in this environment.
- `npm run smoke:packaged` — the current unsigned macOS packaged binary stayed
  alive for five seconds and was terminated by the bounded smoke harness.
- Post-navigation-guard, Streamable HTTP MCP, MCP-schema, image-capability, and
  renderer-boundary hardening rerun — `npm run build` (39 tests), `npm run smoke`, `npm run e2e`, macOS directory packaging,
  packaged smoke, Windows x64 zip assembly, PE/native artifact inspection,
  workflow YAML parsing, and the repository credential-pattern scan all
  passed; no ZoMi test process remained after the checks settled.
- Plan Mode navigation-state hardening rerun — `npm run typecheck`,
  `npm run lint`, `npm test` (39/39), production `npm run build`, Electron
  smoke, full E2E, macOS packaged smoke, and current Windows x64 zip assembly
  all passed. Thread/Project navigation now clears session-scoped Plan Mode
  through the typed main-process bridge and reports IPC failures.
- Project/Thread snapshot-race hardening rerun — `npm run typecheck`,
  `npm run lint`, and `npm run e2e` passed. The E2E now exercises two Projects,
  repeated cross-Project switching, explicit selection after reload/restart,
  and verifies the original Thread remains the target for Pi session, auth,
  Goal, and Preview checks.
- macOS-first release checkpoint rerun — `npm run build` (39/39), `npm run
  e2e`, `npm run smoke`, `CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:dir`,
  packaged smoke, and `CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:mac`
  all passed. The current unsigned arm64 app stayed alive after packaging;
  the generated ZIP passed `unzip -t` and the DMG passed `hdiutil verify`.
- macOS window lifecycle hardening — Preview service recreation is wired to
  the macOS Dock `activate` path after a window is closed. The latest
  `npm run build`, E2E, smoke, unsigned macOS packaging, ZIP/DMG integrity
  checks, and packaged smoke all passed after this change.
- macOS lifecycle E2E — the new macOS-only `npm run e2e:lifecycle` closes the
  only Electron BrowserWindow, verifies the window is gone, emits the real
  Electron `activate` event, and waits for a newly loaded renderer window.
  The run passed with exactly one restored window and cleaned its temporary
  userData/Pi directory.
- Composer copy/layout polish checkpoint — after the screenshot-guided footer
  adjustment, `npm run build`, `npm run e2e`, and `npm run e2e:lifecycle` all
  passed with 52/52 tests; the updated light-theme Electron screenshot shows
  the capability status without the previous long-text truncation.
- Provider selection recovery checkpoint — after a local encrypted provider
  key is saved, the real Electron restart E2E now opens Settings and verifies
  that the configured provider is selected ahead of the alphabetically first
  catalog entry. `npm run typecheck`, `npm run lint`, `npm test` (52/52),
  `npm run build`, `npm run e2e`, `npm run e2e:lifecycle`, `npm run smoke`,
  and the workspace process scan passed.
- Goal no-progress safety checkpoint — the persistent Goal Ledger now records
  a monotonic verified-progress revision, the execution-pass baseline, and a
  consecutive no-progress verification-failure count. Three failed/skipped
  attempts without verified workspace progress create a durable blocker, while
  a successful file progress event resets the counter. `npm run typecheck`,
  `npm run lint`, `npm test` (53/53), `npm run build`, `npm run e2e`,
  `npm run e2e:lifecycle`, and `npm run smoke` passed with integration
  coverage for persistence, blocking, and reset behavior.
- Pi boundary audit checkpoint — MCP and Web Search now consume the
  adapter-owned `PiCustomTool` contract instead of importing Pi SDK types from
  application services. A repository import audit shows the installed Pi SDK
  is imported only by `packages/pi-adapter`; typecheck, lint, and the 53-test
  suite passed after the boundary correction.
- macOS close/reopen Goal-safety checkpoint — the lifecycle harness now opens a
  real local Pi session, starts a Goal, closes the only BrowserWindow, emits
  the real macOS `activate` event, and verifies the restored Goal is paused
  with an explicit window-close resume action. Typecheck, lint, 54 tests,
  production renderer build, ordinary Electron E2E, and the lifecycle E2E
  passed.
- Native package payload hygiene checkpoint — electron-builder now excludes
  generated `node-pty/build` and `better-sqlite3/build` directories from the
  packaged app, so cross-target packaging cannot ship the host architecture's
  fallback binary ahead of the declared platform prebuild. The latest Windows
  x64 ZIP contains only PE32+ x64 `ZoMi.exe`, `better-sqlite3`, and `node-pty`
  runtime candidates at the target paths; the latest macOS arm64 package
  contains the arm64 `node-pty` prebuild and spawn-helper with no unpacked
  `node-pty/build` directory.
- Current native-payload/macOS package gate — `npm run build` passed with
  54/54 tests; the cleaned Windows x64 ZIP passed `unzip -tq` and PE/native
  inspection; `CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:mac` passed the
  full rebuild/build/package loop, packaged smoke, ZIP integrity, DMG
  `hdiutil verify`, macOS icon assertion, and the no-leftover-process check.
- Packaged Terminal regression checkpoint — the first clean native payload
  package exposed `posix_spawnp failed` because npm's macOS prebuilt
  `node-pty` spawn-helper was not executable after unpacking. The checked-in
  electron-builder `afterPack` hook now sets only the target macOS helper to
  `0755`; the latest packaged Terminal E2E starts a real packaged PTY and
  receives command output. The hook fails the package if that target helper is
  missing instead of silently shipping a non-working Terminal.
- Final macOS UI package gate — `CSC_IDENTITY_AUTO_DISCOVERY=false npm run
  dist:mac` passed the 52-test production build and embedded the ZoMi icon.
  The first immediate `hdiutil verify` raced electron-builder's still-writing
  DMG blockmap and returned a transient resource/unrecognized-image error;
  `hdiutil imageinfo` recognized the UDZO image, a quiescent retry passed with
  a valid checksum, packaged smoke passed, ZIP integrity passed, and the
  workspace process scan was clean. The transient failure is retained here
  rather than being presented as a clean first-pass gate.
- Current macOS package gate after provider-selection UX polish —
  `CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:mac` passed the 52-test
  production build; the packaged app embedded `Resources/icon.icns`, packaged
  smoke stayed alive for five seconds, `unzip -tq` passed for the arm64 ZIP,
  `hdiutil verify` passed for the arm64 DMG after block-map writes settled,
  and the workspace process scan was clean.
- Current macOS package gate after Goal no-progress safety —
  `CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:mac` passed the 53-test
  production build and embedded `Resources/icon.icns`; packaged smoke stayed
  alive for five seconds, the arm64 ZIP passed `unzip -tq`, the arm64 DMG
  passed `hdiutil verify`, and the workspace process scan was clean.
- Current macOS package gate after Pi boundary audit —
  `CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:mac` passed the 53-test
  production build; packaged smoke stayed alive for five seconds, the arm64
  ZIP passed `unzip -tq`, the arm64 DMG checksum was valid, the ZoMi icon was
  embedded, and the workspace process scan was clean.
- Current macOS package gate after safe window-close Goal lifecycle —
  `CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:mac` passed the 54-test
  production build; packaged smoke stayed alive for five seconds, the arm64
  ZIP passed `unzip -tq`, the arm64 DMG checksum was valid, `Resources/icon.icns`
  was embedded, and the workspace process scan was clean.
- Settings local-data locations — the typed main-process bridge now reports
  the ZoMi user-data/database paths plus Pi's public agent and default sessions
  directories. Settings renders those paths without exposing credential
  contents; the integration test and Electron E2E assert the bridge and UI.
- Codex-like interaction polish — the composer keeps the Meta/Ctrl+Enter send
  path, global Meta/Ctrl+N and Meta/Ctrl+, shortcuts now perform New Thread and
  Settings actions, and Plan Mode prompts require a structured plan covering
  understanding, approach, affected files, steps, verification, and risks.
- Latest macOS-first checkpoint after the Settings and Goal-controls
  milestones — `npm run build` passed with 39/39 tests, `npm run e2e`,
  `npm run smoke`, unsigned arm64
  directory packaging, packaged smoke, unsigned DMG/ZIP packaging, `unzip -t`,
  and `hdiutil verify` all passed against the current source tree.
- Goal lifecycle hardening — the local-services integration test exercises an
  opened Pi session plus Pause/Stop controls; typecheck, lint, and the full
  test suite pass with the abort/ledger coordination in place.
- Pi compaction lifecycle hardening — a real local Pi session now emits stable
  ZoMi start/end events for `/compact`, including the failed/no-provider path;
  the adapter propagates the redacted failure instead of swallowing it, while
  Goal Ledger state remains independent. The integration test passes in the
  45-test suite, and the subsequent production build and macOS package checks
  passed.
- Child-process credential boundary hardening — the shared environment policy
  test and real PTY integration test passed with `npm test` at 43/43; the
  public Pi `createBashToolDefinition` spawn hook, user Terminal, and MCP
  stdio environment paths now omit conventional credential variables while
  retaining normal developer settings. Goal Verification and Git subprocesses
  use the same filter, with a real verification subprocess assertion. The
  final typecheck, lint, production build, Electron smoke, and E2E passed.
- `.github/workflows/verify.yml` — target-native macOS/Windows verification
  matrix was parsed locally as valid YAML; execution remains dependent on a
  configured CI runner/repository trigger.
- `npx electron-builder --win --x64 --config.npmRebuild=false
  --config.win.target=zip --config.directories.output=dist/win-verification-current`
  — current Windows x64 directory package assembly passed; `ZoMi.exe`, the
  Windows `better-sqlite3` prebuild, and the Windows `node-pty` prebuild are
  present. `file` identified all three as PE32+ x86-64 Windows binaries/DLLs.
- `unzip -t dist/win-verification-current/ZoMi-0.1.0-win.zip` — current
  Windows zip archive passed with no compressed-data errors. A full NSIS attempt in
  `dist/win-installer-final-auth` reached
  its packaging stage but failed on this Apple Silicon host because the
  downloaded x86_64 `makensis` could not start (`spawn Unknown system error
  -86`; Rosetta is unavailable). The Windows host/installer runtime remains
  environment-dependent; this failure is not hidden as a passing installer
  check.
- `npx electron-builder --win --x64 --config.npmRebuild=false
  --config.win.target=zip --config.directories.output=dist/win-verification-clean`
  — after native-payload hygiene, the Windows ZIP passed `unzip -tq`; its
  `ZoMi.exe`, `better-sqlite3/prebuilds/win32-x64.node`, and
  `node-pty/prebuilds/win32-x64/{pty,conpty}.node` are PE32+ x86-64, and no
  packaged `node-pty/build/Release` or `build/Debug` binary remains. This is
  static artifact evidence only, not Windows runtime evidence.
- `npm run e2e:packaged` — the latest unsigned macOS arm64 packaged binary
  created a temporary Project through the typed bridge, started the packaged
  Terminal, executed a platform-safe command, observed its output, and
  stopped the PTY. This is the native-payload runtime evidence for macOS;
  the same CI step remains available for a target-native Windows runner.
- Final-source Windows x64 artifact rerun — after the packaged E2E and
  electron-builder hook changes, `dist/win-verification-final` again passed
  `unzip -tq`; `ZoMi.exe`, `better-sqlite3`, and both x64 `node-pty` runtime
  candidates are PE32+ x86-64, with no generated native `build` directory.
  This remains static artifact evidence only; Windows launch, PTY behavior,
  and installer install/uninstall still require the target-native runner.
- `CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:mac` — current unsigned
  macOS arm64 ZIP and DMG targets were generated after native rebuild and the
  full build/test loop. `unzip -t dist/ZoMi-0.1.0-arm64-mac.zip` and
  `hdiutil verify dist/ZoMi-0.1.0-arm64.dmg` both passed.
- macOS brand-asset checkpoint — the new package embeds the ZoMi-owned
  `build/icon.icns` at `ZoMi.app/Contents/Resources/icon.icns`; electron-builder
  no longer reports its Electron fallback icon. The 52-test build, regular
  Electron E2E, packaged smoke, ZIP integrity, and DMG verification all passed
  after the asset change.
- Final macOS-first packaged checkpoint after the child-process boundary and
  expanded shell-mutation policy hardening —
  `CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:mac` rebuilt native
  dependencies and passed the 47-test production build; packaged smoke stayed
  alive for five seconds, the final `npm run smoke` stayed alive for five
  seconds, the arm64 ZIP passed `unzip -tq`, and the DMG passed `hdiutil
  verify`. The expected bounded-harness GPU/network warnings did not prevent
  clean process termination.
- Latest macOS-first checkpoint after durable Goal progress instrumentation —
  `npm run build`, `npm run e2e`, `npm run smoke`, and
  `CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:mac` all passed with 47/47
  tests; the rebuilt arm64 package passed packaged smoke, ZIP integrity, and
  DMG verification. Goal file-progress event correlation is now included in
  the production artifact.
- Browser Preview workflow hardening — the current 47-test build detects
  localhost/loopback URLs in sanitized Agent bash output and exposes a
  user-confirmed Preview action; the main-process validator rejects malformed
  and userinfo-bearing URLs. Production build, Electron E2E, smoke, packaged
  smoke, ZIP integrity, and DMG verification all passed after this change.
- Browser Preview UI click-through checkpoint — the regular Electron E2E now
  opens the actual right-rail Preview panel, enters a real local HTTP fixture,
  clicks `Load Preview`, and waits for the main-process isolated
  `WebContentsView` loading lifecycle to surface as the renderer `loaded`
  state. The same run rejects `file://` through the typed bridge. This exposed
  and fixed a real first-load interaction bug caused by the Preview underlay's
  negative stacking level; `npm run e2e` passes after the CSS correction.
- Durable Goal context and Pi auto-compaction observability — the adapter
  integration test verifies the installed Pi session has automatic compaction
  enabled by default, and the Goal serialization unit test verifies constraints,
  boundaries, and verified file progress survive into the next Pi turn. The
  updated implementation remains covered by the production quality gates
  below.
- Latest macOS-first checkpoint after Goal context continuity and compaction
  observability — `npm run build` passed with 50/50 tests, Electron E2E now
  asserts the active Settings panel shows `Automatic compaction` as enabled by
  Pi, successful file progress refreshes the active adapter context immediately
  for in-session compaction/retry, `npm run smoke` and packaged smoke passed,
  and the rebuilt unsigned arm64 DMG/ZIP remained valid (`hdiutil verify` and
  `unzip -tq`).
- Goal criterion evidence hardening — integration coverage creates a Goal
  through `AppRuntime`, runs a real workspace verification command, checks the
  criterion is satisfied from the recorded result, and completes only with
  that evidence. The full macOS quality gates below were rerun afterward,
  including the final 49-test production package and packaged smoke.
- Goal Ledger compatibility — pre-criterion non-terminal local Goals receive
  a one-time objective-criterion migration and durable migration checkpoint on
  restore; completed/stopped historical records remain unchanged.
- Transient credentialed Pi validation — the user-provided DeepSeek credential
  was supplied only through an interactive stdin handoff to a short-lived
  process. Pi `deepseek-v4-flash` returned a non-empty streamed response with
  a clean exit (`streamed: true`, `ended: true`); the same path through
  `packages/pi-adapter` created a session, emitted one text delta, completed,
  and settled. That validation intentionally used Pi's transient
  `setRuntimeApiKey` overlay and did not save the supplied credential anywhere;
  it was unset when each process exited. The current Settings “Save key
  locally” path uses the encrypted main-process provider store described below.

- Latest macOS arm64 release gate after Preview, `@file`, and archived Thread
  recovery hardening — `npm run build` passed typecheck, lint, 58/58 tests,
  and the production Electron build; `npm run e2e` passed the real Preview
  panel/HTTP fixture load, right-rail Diff/Goal panel rendering, and
  archive/restore flow; `npm run e2e:lifecycle` passed macOS window recreation,
  and `npm run smoke` passed. `CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:mac` then produced
  the unsigned arm64 ZIP/DMG; packaged smoke and `npm run e2e:packaged` passed,
  including a real HTTP Preview load and real Terminal command output. The ZIP
  passed `unzip -tq`, the DMG passed `hdiutil verify`, and the packaged macOS
  native payloads were verified as arm64 with an executable
  `node-pty` spawn-helper and no generated `node-pty/build` directory.
- Final-source Windows x64 static package rerun after the `@file` context and
  archived Thread recovery changes —
  `dist/win-verification-latest/ZoMi-0.1.0-win.zip` passed `unzip -tq`; the
  packaged Electron executable, `better-sqlite3`, `node-pty` PTY/ConPTY
  binaries, and ConPTY `OpenConsole.exe` are all PE32+ x86-64, with no
  generated native `build` directories. This remains artifact inspection only;
  Windows launch, PTY behavior, and NSIS install/uninstall still require a
  target-native Windows runner.
- Development-start checkpoint — `npm run dev` built the Electron main,
  preload, and renderer dev targets, served the renderer at localhost, and
  kept the Electron process alive for the bounded local smoke interval before
  the harness interrupted it.
- Archived Thread recovery checkpoint — the SQLite integration test verifies
  archive/restore preserves the persisted Pi session reference, and the
  Electron E2E verifies the visible Archived section, Restore action, and
  reopening the restored Thread before continuing Goal/session checks. The
  current build/test gate is 58/58 tests.
- Resizable navigation checkpoint — the Electron E2E now exercises the real
  sidebar separator with ArrowRight and retains the contextual-panel keyboard
  resize assertion. After the change, `npm run build` passed typecheck, lint,
  58/58 tests, and the production renderer build; `npm run e2e`,
  `npm run e2e:lifecycle`, `npm run smoke`, `CSC_IDENTITY_AUTO_DISCOVERY=false
  npm run dist:dir`, `npm run smoke:packaged`, and `npm run e2e:packaged` all
  passed. The packaged macOS arm64 app loaded a real HTTP Preview and started
  a real Terminal with command output.
- Preview navigation-boundary checkpoint — every WebContentsView initial load,
  window-open action, same-window navigation, redirect, and in-page URL update
  now reuses the shared HTTP(S)/no-userinfo validator. Safe navigations update
  the renderer URL bar, while failed-load text and URLs are redacted or
  withheld. Unit coverage exercises web, credential-bearing, and non-web
  cases; the full 58-test build, regular Preview E2E, unsigned arm64 package,
  packaged smoke, and packaged Preview/Terminal E2E passed.
- Current macOS arm64 release gate after sidebar and Preview hardening —
  `CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:mac` passed the 58-test
  production build and generated the unsigned DMG/ZIP. `unzip -tq` passed for
  the ZIP; `hdiutil verify` reported a valid DMG checksum; the packaged app,
  `better-sqlite3`, and `node-pty` payloads are Mach-O arm64, the target
  `spawn-helper` is executable, generated native `build` directories are
  absent, and `Resources/icon.icns` is present. Packaged smoke and packaged
  Preview/Terminal E2E passed afterward.
- Markdown link usability checkpoint — assistant Markdown now renders
  validated HTTP(S) links as external-safe targets, and Electron's main
  `setWindowOpenHandler` applies the same no-userinfo validator before opening
  them in the system browser. Unsafe schemes remain non-actionable text. The
  58-test build, regular E2E, current packaged smoke, and packaged
  Preview/Terminal E2E passed after this change.
- Final macOS arm64 DMG/ZIP refresh after Markdown link hardening —
  `CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:mac` passed the full 58-test
  production build. The resulting ZIP passed `unzip -tq`, the DMG passed
  `hdiutil verify`, native payload and executable `spawn-helper` checks passed,
  `Resources/icon.icns` was present, and packaged smoke plus packaged
  Preview/Terminal E2E passed against that final artifact.

- Installed-package verification checkpoint — the packaged smoke and E2E
  harnesses now accept an explicit test-only binary path. Windows CI uses the
  installed NSIS `ZoMi.exe` for the real Preview + node-pty Terminal E2E before
  uninstalling it, while local macOS checks continue to resolve the target
  directory package by default. The macOS lifecycle E2E is also part of the
  target-native workflow; Windows execution remains pending on a Windows
  runner.
- Installed-binary harness regression check — after the override was added,
  `npm run typecheck`, `npm run lint`, `npm test` (58/58), `npm run build`,
  `npm run e2e`, `npm run e2e:lifecycle`, and macOS packaged smoke/E2E with
  `ZOMI_PACKAGED_BINARY` all passed. The override was exercised against the
  existing unsigned arm64 app; this is harness evidence, not Windows runtime
  evidence.
- Authentication URL boundary checkpoint — Pi OAuth/device-code links now
  reuse the shared HTTP(S)/no-userinfo validator before reaching the renderer
  or system browser. Unit coverage rejects unsafe and credential-bearing URLs
  while retaining valid HTTPS links; the existing redacted provider message
  remains visible when a link is omitted.
- Latest macOS arm64 security-boundary release gate — after the auth-link
  hardening, `npm run typecheck`, `npm run lint`, `npm test` (59/59),
  `npm run build`, `npm run e2e`, and `npm run e2e:lifecycle` passed.
  `CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:mac` produced the unsigned
  arm64 DMG/ZIP; ZIP integrity, DMG `hdiutil verify`, arm64 app/better-sqlite3/
  node-pty payload checks, executable `spawn-helper`, icon presence, packaged
  smoke, and packaged Preview/Terminal E2E all passed. The packaged smoke
  emitted only the known bounded GPU/network-service warnings and exited cleanly.
- Goal progress honesty checkpoint — the Goal panel progress bar now derives
  its percentage only from completed tasks and satisfied acceptance criteria;
  lifecycle status no longer fabricates a numeric progress value. Unit
  coverage verifies zero measured progress before evidence, real completion
  units, and the completed state. Electron E2E also asserts a newly executing
  Goal renders 0% until evidence exists.
- Latest macOS arm64 release gate after Goal progress UI hardening —
  `npm run typecheck`, `npm run lint`, `npm test` (60/60), `npm run build`,
  `npm run e2e`, and `npm run e2e:lifecycle` passed. The refreshed unsigned
  arm64 DMG/ZIP passed ZIP integrity and `hdiutil verify`; app, better-sqlite3,
  and node-pty payloads were Mach-O arm64, `spawn-helper` was executable,
  generated native build directories were absent, and `Resources/icon.icns`
  was present. Packaged smoke and packaged Preview/Terminal E2E passed against
  that final artifact.
- Goal Ledger note-path checkpoint — the main-process GoalService now accepts a
  bounded, redacted `note` action for durable decisions, constraints, and
  workspace boundaries. The Goal panel exposes the three note kinds without
  granting any path to fabricate verification, progress, or completion; each
  accepted note appends a local `goal_checkpoints` record and survives SQLite
  reopen. The subsequent renderer/IPC release gate passed; the later
  app-native form and archive-confirmation refinements are recorded below.
- Electron form-boundary checkpoint — the first Goal note E2E reproduced
  Electron's concrete `prompt() is not supported` renderer behavior. Goal
  verification commands, completion evidence, Ledger notes, Thread rename, and
  archive confirmation now use app-native controlled forms, with no renderer
  `window.prompt()` or `window.confirm()` path remaining. The regular E2E
  records a real Decision note through the Goal panel, renames and archives/
  restores a Thread through app-native dialogs, and the lifecycle E2E still
  passes.
- Latest macOS arm64 release gate after Goal Ledger notes, native forms, and
  app-native archive confirmation —
  `npm run typecheck`, `npm run lint`, `npm test` (62/62), `npm run build`,
  `npm run e2e`, `npm run e2e:lifecycle`, and `npm run smoke` passed. The refreshed unsigned
  arm64 DMG/ZIP passed `unzip -tq` and `hdiutil verify`; the app executable is
  Mach-O arm64, the native payload checks and executable node-pty
  `spawn-helper` check passed, generated native build directories were absent,
  and `Resources/icon.icns` was present. Packaged smoke and packaged
  Preview/Terminal E2E passed against the refreshed artifact; only the known
  bounded Electron GPU/network-service warnings appeared during smoke.
- Rename dialog regression and source-aligned package checkpoint — ordinary
  Electron E2E now opens the app-native Thread rename dialog, saves the new
  title, archives/restores that renamed Thread, and still verifies Goal note
  persistence. After the dialog accessibility update, the macOS arm64
  packaged smoke/Preview/Terminal E2E and the refreshed Windows x64 static ZIP
  integrity, PE32+ native payload, and native-build-directory hygiene checks
  all passed. Windows runtime and installer execution remain target-native
  evidence items.

## Environment-dependent validation

- A real DeepSeek text stream is now validated through Pi, the ZoMi adapter,
  and the Electron composer UI. The installed DeepSeek catalog advertises
  text-only models. The current offline Pi catalog contains 775 image-input
  models across 35 providers, but none has configured auth in this environment,
  so the image-capable provider/model acceptance criterion still needs a
  user-owned image-capable provider credential and a live attachment run. The
  user explicitly deferred image-model work for the current macOS milestone;
  the implementation remains real and this criterion stays open rather than
  being represented by a mock. Other provider-specific OAuth flows still need
  their respective user accounts.
  Pi-supported credentials use Pi's local auth path; provider keys for
  providers without a Pi login method are stored only as Electron
  `safeStorage` ciphertext in local metadata and are never exposed to
  renderer localStorage, event logs, or MCP inherited env.
- Windows runtime execution, native PTY behavior, code signing, and installer
  install/uninstall still require a Windows host. A normal cross rebuild from
  this macOS host was attempted and failed with the concrete root error:
  `node-gyp does not support cross-compiling native modules from source`.
  Directory assembly with the bundled Windows prebuilds succeeded, but is not
  represented as Windows runtime execution evidence. The target-native CI
  workflow is committed but has not run in this workspace because no Windows
  runner is available here.
- Target-runtime availability probe — the current host is Darwin arm64 and
  has no Wine, QEMU x86_64, PowerShell Core, Docker, or local `.git`/remote
  checkout path available for an alternate Windows execution route. This
  confirms the target-native workflow is the next valid Windows evidence path;
  no emulator result is being substituted for a Windows runner.
- Latest source-aligned Windows x64 static package — the refreshed
  `dist/win-verification-latest/ZoMi-0.1.0-win.zip` passed `unzip -tq`; the
  packaged `ZoMi.exe`, better-sqlite3 x64 prebuild, node-pty x64 prebuild, and
  ConPTY payload are PE32+ x86-64, and generated native build directories are
  absent. This remains static artifact evidence only; target-native runtime,
  PTY, and NSIS install/uninstall evidence still require Windows.
- Windows installer verification hardening — the target-native PowerShell
  smoke now uses failure-safe cleanup: it terminates the exact launched
  process tree, requires the generated uninstaller after a successful install,
  runs uninstall from the `finally` path even after launch/E2E failure, and
  keeps non-zero uninstall or leftover-directory results as hard failures.
  The workflow YAML parses locally and the post-change `npm run build` passed
  with 62 tests; this cleanup path still requires a Windows runner for
  execution evidence.
- Windows source-compatibility audit — Terminal selects `ComSpec`, Goal
  Verification uses `taskkill /t /f`, packaged smoke uses Windows-safe process
  cleanup, and native packaging retains the Windows `better-sqlite3`, node-pty,
  and ConPTY payload branches. No additional POSIX-only path was found in the
  reviewed process, filesystem, MCP, Git, or packaging boundaries; this is
  static review evidence only and does not replace target-native execution.
- DoD re-audit checkpoint — all 45 criteria in `ZOMI_SPEC.md` were re-read
  against the current IPC/preload, Pi adapter, permission, persistence, MCP,
  Preview, provider, renderer, test, and packaging paths. No additional
  required-path mock, unrestricted renderer Node access, credential-pattern
  match, or native prompt/confirm path was found. The only open criteria remain
  criterion 3's Windows runtime/installer evidence and criterion 17's live
  image-capable provider run, both explicitly disclosed below.
- Pi stable-version recheck — `npm view @earendil-works/pi-coding-agent
  version` still resolves to `0.84.1`, matching the installed package,
  `package.json`, and lockfile. The public export/types boundary remains the
  one used by `packages/pi-adapter`; the 62-test suite passed after the
  recheck, so no speculative SDK upgrade was introduced.
- Web Search permission-boundary hardening — the unused direct renderer
  `webSearch.search()` preload/IPC route was removed. Settings still exposes
  only non-secret configuration metadata; actual provider search now remains
  behind the main-process Pi custom-tool/MCP permission boundary. Source
  search found no remaining renderer caller or handler, and the post-change
  typecheck, lint, 62 tests, production build, Electron E2E, and smoke passed.
- Web Search contract checkpoint — direct Brave/Tavily results now carry an
  explicit provider attribution alongside their validated URL and redacted
  snippet, matching the stable `web_search` result contract in the product
  specification. Integration coverage continues to reject unsafe URLs and
  real upstream HTTP failures; no ZoMi search service was introduced.
- Web Search credential-removal checkpoint — Settings now provides a typed
  main-process “Disable & Remove key” action. It deletes the `web_search`
  setting from local SQLite, returns only disabled/non-secret metadata, and
  closes/reopens open Pi sessions so the configured custom tool is removed
  immediately. Integration coverage verifies the encrypted setting is gone;
  the suite contained 63 passing tests at this checkpoint.
- Latest Web Search attribution release gate — after the shared result
  contract change, `npm run typecheck`, `npm run lint`, `npm test` (62/62),
  `npm run build`, regular Electron E2E, source Electron smoke, macOS
  lifecycle E2E, unsigned macOS arm64 DMG/ZIP packaging, ZIP/DMG integrity,
  macOS packaged smoke, packaged Preview/Terminal E2E, and refreshed Windows
  x64 static ZIP/PE/native hygiene checks all passed. The first lifecycle
  launch under a busy host timed out at its 10-second window wait; an
  immediate diagnostic rerun and a clean rerun both passed, with no leftover
  ZoMi/Electron process or application error reproduced.
- Latest Web Search removal release gate — after the credential deletion and
  open-session refresh, the checkpoint `npm run build` passed typecheck, lint,
  63 tests, and
  the production bundle; regular Electron E2E, macOS lifecycle E2E, source
  smoke, unsigned macOS arm64 DMG/ZIP packaging, ZIP/DMG integrity, packaged
  smoke, and packaged Preview/Terminal E2E all passed. The refreshed
  `dist/win-verification-websearch-remove/ZoMi-0.1.0-win.zip` also passed
  `unzip -tq`; its `ZoMi.exe`, better-sqlite3 x64 prebuild, node-pty x64
  prebuild, and ConPTY payload are PE32+ x86-64, with no generated native
  build directories. Windows runtime and installer execution remain
  target-native evidence items.
- Windows artifact freshness note — the Windows x64 static ZIP checkpoints in
  `dist/win-verification-latest` and
  `dist/win-verification-websearch-remove` were produced before the current
  Pi custom-tool activation and MCP removal changes. Because Windows
  verification is explicitly deferred, they are retained as historical
  packaging evidence only and are not presented as packages for this latest
  source revision; the next Windows-native run must rebuild them first.
- Web Search removal Electron regression — the regular Electron E2E now saves
  a test-only local key through the Settings form, confirms the non-secret
  configured metadata, clicks “Disable & Remove key”, and verifies through
  the typed bridge that the provider is disabled, unconfigured, and has no
  provider value. The follow-up `npm run build` passed typecheck, lint, all
  63 tests, and the production bundle; no network request is made by this
  regression path.
- README alignment checkpoint — the public development/product documentation
  now describes Web Search credential removal alongside its encrypted local
  storage and direct provider path; README, architecture, status, and ADR-065
  agree on the behavior.
- Pi custom-tool activation correction — Pi 0.84.1's explicit `tools` option
  is a complete allowlist, so the adapter now adds every registered MCP/Web
  Search custom-tool name to that list while retaining the built-in coding
  tools and permission hook. The real stdio MCP runtime test now sees its
  `mcp__…` tool active in an open Pi session, and the Web Search integration
  test sees `web_search` active; the targeted suites and the full 65-test
  build passed.
- MCP removal lifecycle hardening — the renderer IPC Remove action now routes
  through `AppRuntime.removeMcp`, disconnects/deletes the server, and refreshes
  open Pi sessions so stale MCP tools disappear from the Agent registry. The
  real runtime test verifies active-before, absent-after, and deleted metadata.
- MCP Project isolation hardening — stdio connections are now keyed by
  `(serverId, canonical Project cwd)` instead of one mutable server-wide
  transport. Two open Projects retain separate real MCP children; Pi custom
  tool closures, direct calls, and renderer tool inspection select the owning
  Project. The MCP and local-runtime integration suites verify distinct cwd
  results and active custom tools in both real Pi sessions.
- MCP panel status consistency — the active Project ID now flows through the
  typed `mcp:list` bridge as well as tool inspection. The Settings/MCP panel no
  longer reports another Project's stdio connection as connected; HTTP MCP
  remains Project-independent. Per-Project redacted connection errors remain
  visible after reload rather than being downgraded to disconnected.
  Integration coverage asserts disconnected, connected, and error status for
  each Project across the lifecycle.
- MCP permission evidence hardening — the Pi adapter integration suite now
  invokes the real adapter `tool_call` permission extension wiring with a
  custom MCP-shaped tool call, verifies denial before execution, and verifies
  the same gate can allow the call after approval. The full build now passes
  67 tests; no provider credential or fake MCP transport is involved.
- Integration refresh safety — MCP and Web Search configuration changes now
  reject while an open Pi session is streaming instead of disposing the
  session and implicitly aborting Agent/bash/compaction work. Idle sessions
  retain the existing refresh/reopen behavior; the AppRuntime integration test
  confirms a rejected Web Search save leaves no credential persisted.
- Latest macOS arm64 release gate after integration refresh safety —
  `npm run build` passed typecheck, lint, 68 tests, and the production bundle;
  regular Electron E2E, source smoke, macOS lifecycle E2E, unsigned arm64
  DMG/ZIP packaging, ZIP/DMG integrity, Mach-O/native payload hygiene,
  packaged smoke, and packaged Preview/Terminal E2E all passed. Packaged smoke
  emitted only the bounded Electron GPU/network-service warnings already
  recorded for this host.
- Latest macOS arm64 release gate after Project-scoped MCP error retention —
  the current source revision passed `npm run build` with 68 tests, regular
  Electron E2E, source smoke, macOS lifecycle E2E, unsigned arm64 DMG/ZIP
  packaging, ZIP/DMG integrity, Mach-O/native payload hygiene, packaged smoke,
  and packaged Preview/Terminal E2E. A failed Project-bounded stdio connect is
  now retained as a redacted error in the active Project's panel status after
  reload; the corresponding integration assertion passed. Packaged smoke
  emitted only the bounded Electron GPU/network-service warnings already
  recorded for this host.
- Latest macOS arm64 release gate after the platform-stable icon pass —
  `npm run build` passed typecheck, lint, 68 tests, and the production bundle;
  regular Electron E2E, source smoke, macOS lifecycle E2E, unsigned arm64
  DMG/ZIP packaging, ZIP/DMG integrity, Mach-O/native payload hygiene,
  packaged smoke, and packaged Preview/Terminal E2E all passed. The one
  packaged-test selector regression caused by removing the old Unicode
  Terminal glyph was corrected to use the stable semantic `Terminal` name and
  the packaged E2E was rerun successfully. Packaged smoke emitted only the
  bounded Electron GPU/network-service warnings already recorded for this
  host.
- Latest macOS arm64 release gate after Project-scoped panel cleanup and late-start guard —
  `npm run build` passed typecheck, lint, and 68 tests; regular Electron E2E
  passed the real cross-Project Files-preview and live-PTY cleanup checks,
  source smoke, and macOS lifecycle E2E passed, and
  `CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:mac` regenerated the current
  arm64 DMG/ZIP. ZIP integrity, `hdiutil verify`, arm64 Mach-O/native payload
  hygiene, packaged smoke, and packaged Preview/Terminal E2E all passed. The
  packaged smoke emitted only the bounded Electron GPU/network-service
  warnings already recorded for this host, and the process cleanup check left
  no ZoMi/Electron test processes behind.
- Canonical tool-boundary release gate — after the symlink-aware Pi adapter
  policy, typecheck, lint, the targeted adapter/policy suite, the full 70-test
  build, source Electron E2E/smoke/lifecycle checks, and the current unsigned
  macOS arm64 DMG/ZIP package gates all passed. The package gate also verified
  ZIP/DMG integrity, arm64 app and native payloads, native payload hygiene,
  packaged smoke, and packaged Preview/Terminal E2E.
- File-tree icon consistency follow-up — directory disclosure and file entries
  now use Lucide SVG icons instead of font-dependent Unicode glyphs, completing
  the same platform-stable icon treatment in the Files panel. The change keeps
  semantic labels and workspace path handling unchanged; it is a renderer-only
  visual refinement, and regular Electron E2E now asserts that the SVG affordance
  is present while the filename-search behavior remains exercised.
- Source-aligned macOS arm64 release gate after the file-tree icon follow-up —
  `CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:mac` passed the full
  typecheck/lint/68-test production build and regenerated the current DMG/ZIP.
  `unzip -tq`, `hdiutil verify`, arm64 Mach-O checks for the app,
  `better-sqlite3`, `node-pty`, and `spawn-helper`, packaged-native build
  directory hygiene, packaged smoke, and packaged Preview/Terminal E2E all
  passed. Packaged smoke emitted only the bounded Electron GPU/network-service
  warnings already recorded for this host.
- Syntax-aware Files preview — the main-process file contract now returns an
  extension hint after the same canonical/sensitive-path checks, and the
  renderer uses the existing highlight.js dependency for recognized languages
  while escaping plain-text content. Integration coverage verifies the `ts`
  hint and canonical workspace-relative paths for tree/read/search results,
  and Electron E2E opens the real file-preview code surface; no file contents
  are persisted in SQLite or exposed outside the typed bridge.
- Project-scoped panel lifecycle regression — the Files and Terminal panels
  now reset and cancel old Project resources on selection changes, including
  rejecting a late async Terminal start from the previous Project. The regular
  Electron E2E switches Projects with a real file preview and a live node-pty
  session, verifies the new tree has no stale preview, and verifies the old
  terminal is stopped before input is exposed again.
- Source-aligned macOS arm64 release gate after syntax preview and canonical
  path hardening — `CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:mac` passed
  the full typecheck/lint/68-test production build and regenerated the current
  DMG/ZIP. Regular Electron E2E, source smoke, macOS lifecycle E2E, ZIP/DMG
  integrity, arm64 Mach-O/native payload checks, packaged smoke, and packaged
  Preview/Terminal E2E all passed. Packaged smoke emitted only the bounded
  Electron GPU/network-service warnings already recorded for this host.
- Clean-install release checkpoint after the icon dependency — `npm ci`
  initially hit `ENOTEMPTY` only because macOS `.DS_Store` residues were
  present inside package directories; the explicitly identified residues were
  moved outside `node_modules` and clean installation then completed with 789
  packages. The first post-install Electron binary also had a stale
  `path.txt`/app executable mismatch; reinstalling only the pinned Electron
  package and running its public installer restored `v43.3.0`. After
  `rebuild:native`, the full 68-test build, regular E2E, source smoke, macOS
  lifecycle E2E, arm64 DMG/ZIP integrity/native checks, packaged smoke, and
  packaged Preview/Terminal E2E all passed. `npm audit --omit=dev` reports no
  moderate-or-higher production vulnerability. A separate empty temporary
  directory containing only `package.json` and `package-lock.json` also
  completed a fresh `npm ci` with 789 packages, confirming the install path
  itself works without relying on this workspace's existing dependency tree.
- Latest macOS arm64 release gate after MCP Project isolation and panel status —
  `npm run build` passed typecheck, lint, 66 tests, and the production bundle;
  regular Electron E2E, source smoke, macOS lifecycle E2E, unsigned arm64
  DMG/ZIP packaging, ZIP/DMG integrity, Mach-O/native payload hygiene,
  packaged smoke, and packaged Preview/Terminal E2E all passed. Packaged smoke
  emitted only bounded Electron GPU/network-service warnings.
- Latest macOS arm64 release gate after Pi custom-tool activation —
  `npm run typecheck`, `npm run lint`, `npm test` (65/65), production build,
  Electron E2E, source smoke, macOS lifecycle E2E, unsigned arm64 DMG/ZIP,
  ZIP/DMG integrity, Mach-O/native payload hygiene, packaged smoke, and
  packaged Preview/Terminal E2E all passed. Only bounded Electron GPU/network
  service warnings appeared during packaged smoke.

- UNC workspace-boundary checkpoint on 2026-08-12 — Windows UNC paths are now
  classified as absolute at both structured-tool and shell policy boundaries;
  a path such as \\server\\share\\secret.txt cannot be treated as a local
  relative path on the POSIX host or on Windows. Unit coverage now exercises
  both shell and structured UNC rejection. Pi @-prefixed UNC paths and
  remote file URLs are covered by the same fail-closed path normalization,
  including the main-process file-service path.
- Latest macOS arm64 release gate after UNC boundary hardening — typecheck,
  lint, 78 tests, production build, regular Electron E2E, source smoke,
  macOS lifecycle E2E, unsigned arm64 DMG/ZIP packaging, ZIP/DMG integrity,
  arm64 Mach-O/native payload checks, Windows x64 static PE/native payload
  checks, packaged smoke, and packaged Preview/Terminal E2E all passed.
  npm audit --omit=dev reported zero vulnerabilities; the packaged smoke
  emitted only the bounded Electron GPU/network-service warnings already
  recorded for this host. Windows target-native runtime/installer/PTY and
  image-provider live attachment evidence remain explicitly open.
- Workspace-boundary alias hardening — the shared path policy now handles
  Pi @-prefixed UNC inputs and remote file URLs as absolute rather than
  host-relative values. The main-process file normalization path fails closed
  for file://server/share-style inputs, and unit coverage exercises shell,
  structured, and file-service paths against a POSIX fixture root.
- Latest macOS arm64 release gate after workspace-boundary alias hardening —
  typecheck, lint, 78 tests, production build, regular Electron E2E, source
  smoke, macOS lifecycle E2E, unsigned arm64 DMG/ZIP packaging, ZIP/DMG
  integrity, Mach-O/native payload checks, Windows x64 static PE/native
  payload checks, packaged smoke, and packaged Preview/Terminal E2E all
  passed. npm audit --omit=dev reported zero vulnerabilities; no provider-key
  pattern was found outside ignored dependency/artifact directories.

## Current risks / follow-up

- Image-capable live input and provider-specific OAuth UI still need
  credentialed manual runs; image-model work is explicitly deferred by the
  user for the current milestone, and no mock provider is used to hide this
  dependency.
- The credential handoff UI is intentionally ephemeral: submitted provider and
  search keys are cleared from uncontrolled password inputs in `finally`, and
  only non-secret auth/configuration metadata is rendered afterward. Provider
  keys may be persisted only as OS-encrypted ciphertext by the main process;
  no plaintext credential is written to renderer storage, ZoMi SQLite, event
  logs, or inherited MCP environment.
- Windows native/runtime and installer verification need a Windows machine or
  CI runner. This is an external environment limitation, not a ZoMi backend
  dependency.
- A screenshot-based visual audit was attempted in the current Product Design
  audit run, but the In-app Browser rejected the local `file://` renderer URL
  under its security policy. No old screenshot, alternate browser, or policy
  workaround was substituted; the Codex-like UI claim remains implementation
  evidence plus real Electron E2E, not a screenshot-audit pass. Accessibility
  evidence remains code review plus E2E rather than an unverified screenshot
  claim.
- Visual-audit reattempt — the current Codex In-app Browser again rejected the
  open `file:///Volumes/torser/ZoMi/src/renderer/index.html` tab before a DOM
  snapshot or screenshot could be captured. The Product Design audit was
  stopped at that boundary; no alternate browser or standalone Playwright
  workaround was used, so the visual-audit limitation remains explicit.
- Code signing/notarization identities are intentionally not committed.

## Latest macOS-first checkpoint — generic file attachment

The Composer now supports a main-process native Attach file action. The
selected file is canonicalized against the active Project, sensitive files,
directories, and symlink escapes are rejected, and bounded content reaches the
actual Pi prompt without entering ZoMi SQLite. After this change, `npm run
build` passed with 80/80 tests; source E2E, lifecycle E2E, and Electron smoke
passed; unsigned macOS arm64 DMG/ZIP packaging passed; ZIP/DMG integrity and
arm64 native payload checks passed; packaged smoke and packaged Preview/Terminal
E2E passed. The parallel source smoke attempt was rerun serially after an
electron-vite temporary-config race, and the serial run passed.
The chooser also records its Project/Thread context and discards a late result
after navigation, preventing an old workspace selection from entering a new
Composer.

## Latest security checkpoint — stale approval fail-closed navigation

Permission dialogs are now Thread-scoped: renderer events for a non-active
Thread are cancelled immediately, and navigation away from a pending approval
cancels the unresolved main-process request. Typecheck, lint, 80 tests,
production build, source E2E/lifecycle/smoke, unsigned arm64 package checks,
packaged smoke, and packaged Preview/Terminal E2E all passed afterward. The
only packaged-smoke output was the known bounded Electron GPU/network-service
restart warning; the process stayed alive and exited cleanly.
The Electron E2E also drives the existing Project navigation handler while an
approval backdrop is present and verifies the old request is closed as
cancelled.

## Latest security checkpoint — explicit permission outcomes

The main-process permission boundary now emits a redacted `permission.resolved`
event for every interactive approval request. Explicit Deny resolves as
`denied`; Allow once/Thread/Workspace resolves as `approved`; Escape, Cancel,
Thread/Project navigation, archive/delete, shutdown, and timeout resolve as
`cancelled`. The Pi public `tool_call` extension still receives only the
boolean allow/block decision, while the renderer displays the precise outcome
as a system status and keeps later execution errors separate.

The focused permission/local-services and core suite passed 75 tests with
typecheck and lint. Full source, Electron, and packaged evidence for this
checkpoint is recorded below after the final verification run. The overall
MVP remains open for Windows target-native runtime/install evidence and the
user-deferred live image-provider run.

The final source gate for this checkpoint passed 103 tests, typecheck, lint,
production build, source E2E, lifecycle E2E, and Electron smoke. The current
unsigned arm64 macOS DMG/ZIP then passed native rebuild, packaged smoke, real
packaged Preview/Terminal E2E, ZIP/DMG integrity, arm64 native payload checks,
both npm audit modes with zero vulnerabilities, and a no-residual-ZoMi-process
check. Windows target-native runtime/installer/PTY evidence and live image
provider validation remain intentionally open per the user's scope.

## Latest security checkpoint — persisted permission outcomes at the Pi boundary

Permission outcomes now remain distinguishable after the active event stream is
gone. The Pi adapter keeps the public `tool_call` contract unchanged: it still
returns Pi's supported `{ block, reason }` result with the original user-facing
reason. For a blocked call, the adapter records the outcome by Pi `toolCallId`
and adds a private metadata field through Pi 0.84.1's public `message_end`
extension hook. Pi invokes that hook before persisting the finalized
`toolResult`; ZoMi strips the metadata when normalizing history for the
renderer, while retaining `Denied`/`Cancelled` as structured `AgentMessage`
state. Live `agent.tool.completed` events use the same structured outcome, so a
permission result is not misreported as a generic execution failure.

Regression coverage verifies exact public block reasons, live denied tool
completion state, restored cancelled history, metadata removal, rejection of
ordinary output that merely resembles an internal marker, and secret
redaction. The source gate passed 105 tests, typecheck, lint, and production
build. The rebuilt unsigned arm64 macOS DMG/ZIP passed native rebuild,
packaged smoke, packaged Preview/Terminal E2E, ZIP/DMG integrity, DMG
verification, arm64 Electron/better-sqlite3/node-pty payload inspection, both
npm audit modes with zero vulnerabilities, and no build directory in packaged
resources. Windows target-native runtime/installer/PTY evidence and the live
image-provider run remain explicitly open because the user deferred them.

## Latest product checkpoint — safe Thread deletion

The Thread lifecycle now includes a confirmed Delete action for active and
archived Threads. The main process stops an in-flight Pi pass, closes the
session, and rejects session paths outside Pi's local sessions directory or
still referenced by another
Thread, moves a valid session file to the operating system Trash through
Electron's platform API, and then deletes the Thread metadata with SQLite
cascade cleanup for its Goal Ledger. Failed validation or Trash operations
retain the ZoMi metadata. The service is dependency-injected for deterministic
tests, with coverage for metadata/Goal cascade, in-boundary Trash, outside
path rejection, and shared-session rejection. Source E2E covers the visible
confirmation and removal flow. The service also rejects a session file whose
parent symlink resolves outside the canonical Pi sessions directory. The
AppRuntime integration test verifies that a simulated OS Trash failure leaves
the Thread, Goal, and session file intact. The
post-change gate passed: typecheck, lint,
83 tests, production build, source E2E, macOS lifecycle E2E, source smoke,
unsigned macOS arm64 DMG/ZIP packaging, ZIP/DMG integrity, packaged smoke,
and packaged Preview/Terminal E2E. `npm audit --omit=dev` reported zero
vulnerabilities, and the source/artifact secret scan found no provider-key
pattern outside ignored dependency/artifact directories.

## Latest reliability checkpoint — renderer recovery boundary

The React renderer is wrapped in a generic recovery boundary. An unexpected
render failure now presents a branded reload action without exposing raw
exception text or component details that could contain provider/tool content;
SQLite metadata and Pi session files remain the durable recovery source. After
this change, typecheck, lint, 83 tests, production build, source E2E, macOS
lifecycle E2E, source smoke, unsigned macOS arm64 DMG/ZIP packaging, ZIP/DMG
integrity, packaged smoke, and packaged Preview/Terminal E2E all passed. The
latest renderer bundle contains the recovery copy.

## Latest persistence checkpoint — resumed Pi tool history

Pi 0.84.1 stores tool results as `toolResult` messages and tool calls as
assistant content blocks. The adapter now joins those public Pi message shapes
into ZoMi's renderer-facing tool cards, preserves text/thinking/images, and
recursively redacts arguments and results before the typed IPC response. A
regression test covers the joined call/result and a credential-shaped token.
After this change, the full build passed 84 tests, source Electron
E2E/lifecycle/smoke passed, and the current unsigned macOS arm64 package plus
packaged smoke and Preview/Terminal E2E passed.

## Latest Windows packaging checkpoint — current source static payload

The current source bundle was assembled into
`dist/win-thread-delete-current/win-unpacked` with electron-builder's Windows
x64 directory target. `ZoMi.exe`, `better-sqlite3`, `node-pty`, `winpty-agent`,
and the ConPTY `OpenConsole.exe` payloads were identified as PE32+ x86-64;
the packaged app also contains `app.asar` and excludes generated native
`build` directories. This refreshes static package evidence after the resumed-
history adapter change. It does not claim Windows process launch,
native PTY behavior, or NSIS install/uninstall, which still require the
target-native workflow in `.github/workflows/verify.yml`.

## Latest interaction checkpoint — first-run affordance and Codex-language audit

The current Electron screenshot audit covers first-run, an active workspace,
the Goal panel, and Settings in `dist/ui-audit-2026-08-12/`. It confirms the
intended quiet graphite hierarchy: Project/Thread navigation on the left, one
dominant conversation/composer surface, and contextual tools on the right.
The audit found one actionable interaction mismatch: the first-run `New
Thread` control looked enabled even though no Project existed. The control now
disables itself, exposes a prerequisite tooltip, and keeps its keyboard
shortcut fail-safe; it is asserted disabled before Project selection and
enabled after selection in source Electron E2E. The local app-internal browser
still cannot inspect the `file://` renderer, so this is screenshot-backed
Electron QA and not a full browser or WCAG claim.

After this change, typecheck, lint, 84 tests, production build, source E2E,
macOS lifecycle E2E, source smoke, unsigned arm64 DMG/ZIP packaging, packaged
smoke, packaged Preview/Terminal E2E, ZIP/DMG integrity, `npm audit --omit=dev`
(0 vulnerabilities), and the source secret scan passed. The current Windows
static directory was refreshed at
`dist/win-ui-audit-current/win-unpacked`; its PE/native payload inspection
passed, but Windows runtime, PTY behavior, and installer execution remain
deferred.

## Latest dependency checkpoint — development tool audit

`npm audit` initially found one low-severity advisory only in the development
tool chain: `tsx@4.21.0` brought `esbuild@0.27.7`, which is affected by the
Windows development-server file-read advisory. The production dependency audit
was already clean. The current npm stable `tsx@4.23.12` was installed and
pinned; it brings `esbuild~0.28.0`. A fresh `npm audit` now reports 0
vulnerabilities. This changes no runtime product path, but keeps the local
development and target-native verification toolchain current.

Clean-install evidence: after removing Finder-generated `.DS_Store` files from
the generated dependency directory, `npm ci` installed 787 packages
successfully, followed by `npm run rebuild:native` for Electron 43 arm64. The
full build then passed 84 tests; source and packaged Electron gates passed on
the rebuilt dependency tree. A bare `npm ci` without the documented native
rebuild is intentionally not treated as a runnable Electron environment.

## Latest reliability checkpoint — late Thread history and live Agent events

The renderer now guards asynchronous Pi history loads with the active
Thread/request generation and merges live messages that arrived while history
was loading. Resuming or switching Threads can therefore not erase a streamed
assistant delta or structured tool card with a late persisted snapshot. Agent
running/compaction state is tracked per Thread and only the actual session
status controls the busy affordance; an assistant message completing before a
following tool call no longer makes the composer falsely appear idle. Added
unit coverage for history reconciliation. The full macOS gate then passed
typecheck, lint, 86 tests, production build, source E2E, macOS lifecycle E2E,
source smoke, unsigned arm64 DMG/ZIP packaging, packaged smoke, packaged
Preview/Terminal E2E, ZIP/DMG integrity, native payload checks, and
`npm audit --omit=dev` with zero vulnerabilities.

## Latest CI checkpoint — target-native workflow audit

The committed `.github/workflows/verify.yml` was parsed successfully as YAML
with its `macos-14` and `windows-2022` matrix. Its Windows leg performs a
target-native native rebuild, builds the NSIS and ZIP artifacts, installs the
NSIS package, launches the installed binary, runs the packaged HTTP Preview
and real Terminal E2E against that installed binary, terminates the exact
process tree, and requires a successful uninstall with no leftover install
directory. The macOS leg retains the local lifecycle and packaged gates. This
is prepared workflow evidence only; no Windows runner is available in this
workspace, so Windows execution remains explicitly unclaimed.

## Latest Goal safety checkpoint — verification failure reset

The durable Goal Ledger now treats a passed verification as a break in the
consecutive failed/skipped verification run. A later failed verification can
therefore start a fresh no-progress count instead of inheriting stale failures
from before the successful check. The existing three-record non-passing guard
and the three-attempt no-progress guard remain fail-closed, while real verified
workspace progress still resets the same counter and advances the durable
revision.

The regression is covered by the local Goal integration suite: two failed
checks, one passed check, then a later failure leave the Goal in `verifying`
with a counter of one rather than creating a false blocker. After this change,
the latest macOS gate passed typecheck, lint, 87 tests, production build,
source E2E, macOS lifecycle E2E, source smoke, unsigned arm64 DMG/ZIP
packaging, packaged smoke, packaged Preview/Terminal E2E, ZIP/DMG integrity,
native payload checks, and `npm audit --omit=dev` with zero vulnerabilities.
The full MVP Goal remains open because Windows target-native runtime/install
evidence and the user-deferred live image-provider run are not claimed.

## Latest Pi lifecycle checkpoint — settled Agent boundary

The Pi 0.84.1 public types and implementation distinguish `agent_end` from
`agent_settled`: `agent_end` closes the current loop, while queued follow-ups,
automatic compaction, and retry handling may still run before
`agent_settled`. The adapter now keeps the normalized Thread status `running`
through `agent_end` and emits `idle` only at `agent_settled`. This prevents the
main-process Goal service from moving an executing Goal to Verify before the
full Pi Agent pass has actually settled.

Added a lifecycle regression using the installed public event contract. The
latest macOS source gate passed typecheck, lint, 88 tests, production build,
source E2E, lifecycle E2E, and source smoke. A freshly rebuilt unsigned arm64
DMG/ZIP then passed packaged smoke, real packaged Preview/Terminal E2E, ZIP
integrity, DMG verification, and native payload checks. Windows runtime and
the user-deferred live image-provider run remain explicit open DoD items.

## Latest Pi failure checkpoint — settled provider error to Goal blocker

Pi provider/runtime failures are represented in the public session event as a
final assistant message with `stopReason: "error"`; they do not necessarily
reject `AgentSession.prompt()`. The adapter now holds this error until
`agent_settled`, suppresses it when Pi schedules a retry, redacts its evidence,
and emits normalized `agent.status: error` only for a final settled failure.
The main-process AppRuntime consumes that event and durably moves an
executing Goal to `blocked` with the attempted Pi path, redacted evidence, and
an explicit unlock action. A main-process integration regression verifies the
full failure path and confirms the credential-shaped fixture never persists.

The final macOS gate after this change passed typecheck, lint, 90 tests,
production build, source E2E, lifecycle E2E, source smoke, unsigned arm64
DMG/ZIP packaging, packaged smoke, real packaged Preview/Terminal E2E, ZIP
integrity, DMG verification, native payload checks, and zero npm audit
vulnerabilities. Windows target-native runtime/install and live image-provider
validation remain the only disclosed external DoD gaps.

## Latest Goal safety checkpoint — shutdown, archive, and Ledger persistence

Electron `before-quit` now pauses executing Goals before disposing Pi sessions.
The shutdown path scans durable SQLite Thread metadata rather than only open Pi
sessions, so both an actively opened session and a Goal whose session is not
open are persisted as `paused` with an explicit shutdown resume action. This
closes the Cmd+Q/system-shutdown variant of the restart-safety requirement;
window-close/Dock lifecycle safety remains covered separately. Thread archive
now stops and closes the Pi session, pauses an executing Goal, removes runtime
Plan/permission state, and preserves the Pi session file reference for later
restore. During the archive window, late `agent.*` events are ignored so an
archived Thread cannot be revived. Goal Ledger writes now redact and bound
renderer-controlled objective, criteria, notes, verification, checkpoints,
blockers, completion evidence, and legacy records restored from older SQLite
state. The focused local-services regression passed 35/35 tests, and the full
source gate passed 95 tests, typecheck, lint, production build, source E2E,
macOS lifecycle E2E, and source smoke. A freshly rebuilt unsigned arm64
DMG/ZIP passed packaged smoke, real packaged Preview/Terminal E2E, ZIP/DMG
integrity, arm64 native payload checks, and both npm audit modes with zero
vulnerabilities.

The full MVP Goal remains open: the user deferred live image-provider
validation, and Windows target-native runtime/installer/PTY validation still
requires a Windows host or CI runner. No ZoMi-operated backend is required by
the implemented macOS text-agent path.

## Latest Goal safe-edit checkpoint — main-process plan mutation boundary

The Goal Mode “safely edit” requirement is now implemented as a real vertical
slice. The renderer provides an Edit goal form for objective, one-criterion-
per-line acceptance criteria, and one-task-per-line tasks. The typed IPC action
is validated and the main-process GoalService redacts/bounds all fields before
the state machine applies them. Safe edits are limited to planning, paused,
and blocked states; execution, verification, and terminal states remain
immutable. Existing evidence is retained only for unchanged IDs and text;
changed entries are reset, while satisfied criteria and completed tasks cannot
be removed or renamed. The action writes a normal local Goal checkpoint and
survives SQLite reopen.

The focused Goal/local-services regression passed 73 tests, and the source
gate passed 101 tests with typecheck, lint, and production build. Electron E2E
also exercised the planning edit UI before starting the restart-safe Goal.
The freshly rebuilt unsigned arm64 macOS DMG/ZIP also passed packaged smoke,
real packaged Preview/Terminal E2E, ZIP integrity, DMG verification, arm64
native payload inspection, both npm audit modes with zero vulnerabilities, and
the no-residual-ZoMi-process check. Windows target-native and live
image-provider evidence remain intentionally open.

## Latest Goal execution checkpoint — main-owned verification evaluation

Goal verification now has an application-owned outcome path. After the real
permission-gated verification command exits, AppRuntime evaluates the redacted
result: a pass completes the Goal only when all required acceptance criteria
are satisfied; a failure moves the Goal into a bounded application-managed
repair pass and sends the current Ledger plus failure evidence back through the real
Pi session; a permission-skipped verification becomes a durable blocker. A
per-Thread verification lock prevents duplicate long-running checks from
competing to mutate the Ledger. The renderer IPC schema no longer accepts a
`complete` action, so terminal completion evidence cannot be fabricated by UI
state or a model message.

The focused evaluator, lock, and completion-boundary regressions pass, and the
final source gate passed 99 tests, typecheck, lint, and production build. Source
Electron E2E, macOS lifecycle E2E, and source smoke passed. A freshly rebuilt
unsigned arm64 DMG/ZIP passed packaged smoke, real packaged Preview/Terminal
E2E, ZIP integrity, DMG verification, arm64 native payload checks, both npm
audit modes with zero vulnerabilities, and a precise no-residual-process
check. The full MVP Goal remains open for the already disclosed Windows
target-native runtime/installer/PTY evidence and the user-deferred live
image-provider run.

## Latest Pi interaction checkpoint — public Steer versus queued follow-up

The busy Composer now exposes separate `Steer`, `Queue`, and `Stop` actions.
`Queue` keeps the current agent turn intact and reaches Pi through the public
`AgentSession.prompt(text, { streamingBehavior: "followUp" })` contract;
`Steer` sends an urgent in-flight instruction through the public
`AgentSession.steer()` contract and is rejected when the session is idle. Both
paths remain behind the typed preload/main-process boundary and retain the
same attachment capability check and redacted error handling. No Pi source,
CLI output, or `node_modules` code is copied or modified.

The adapter regression creates the installed Pi session setup and verifies the
public prompt/steer call shapes. The post-change macOS source gate passed 107
tests, typecheck, lint, production build, source Electron E2E, lifecycle E2E,
and source smoke. The rebuilt unsigned arm64 DMG/ZIP passed packaged smoke,
real packaged Preview/Terminal E2E, ZIP integrity, DMG verification, arm64
Electron/better-sqlite3/node-pty payload checks, native build-directory
hygiene, both npm audit modes with zero vulnerabilities, the workspace secret
scan, and the no-residual-ZoMi-process check. Packaged smoke emitted only the
known bounded Electron GPU/network-service warnings on this host.

The full MVP Goal remains open: Windows target-native runtime/installer/PTY
evidence and the user-deferred live image-provider run are not claimed.

## Latest security checkpoint — Project-owned User Terminal PTYs

User Terminal session IDs are now scoped to the Project that created the PTY.
The main-process `TerminalService` stores the owner identity; typed preload and
IPC write/resize/stop calls present the Project ID and fail closed on a
mismatch. Terminal output and exit events carry the Project ID as well, and
the renderer stops a previous session with its recorded owner during Project
switching. This closes a cross-Project PTY reuse path without exposing any
additional Node capability to the renderer.

The regression uses real node-pty sessions to verify command output and
credential-filtered environments, rejects cross-Project write/resize/stop, and
allows cleanup through the recorded owner. The post-change source gate passed
108 tests, typecheck, lint, production build, source Electron E2E, macOS
lifecycle E2E, and source smoke. The rebuilt unsigned arm64 DMG/ZIP passed
packaged smoke, real packaged Preview/Terminal E2E, ZIP/DMG integrity, arm64
Electron/better-sqlite3/node-pty payload checks, native layout hygiene, both
npm audit modes with zero vulnerabilities, secret scanning, and the
no-residual-process check. The current Windows x64 directory package also
passed PE32+ app/native payload and layout inspection; Windows runtime,
installer/uninstall, and target-native PTY behavior remain unclaimed.

## Latest packaged interaction checkpoint — Preview navigation and IPC ownership

The source and packaged Electron E2E suites now exercise the complete user
interaction boundary for these two privileged panels. The source suite starts
a real Project-owned PTY through the renderer bridge, proves that a different
Project is rejected for write/resize/stop, then cleans it up through the
recorded owner. Both source and packaged suites load two real HTTP Preview
pages, navigate Back and Forward through the isolated WebContentsView, and
verify Refresh by observing a new fixture request. The existing file:// Preview
rejection remains covered as well.

After this change, `npm run e2e`, `npm run build`, `npm run e2e:lifecycle`,
`npm run smoke`, and `npm run e2e:packaged` all passed; the latest source gate
remains at 108 tests. The macOS package/native, audit, secret-scan, and
no-residual-process evidence from the preceding checkpoint remains valid.
Windows target-native runtime/installer/PTY execution and the user-deferred
live image-provider run remain explicitly open.

## Latest UX reliability checkpoint — preserve failed composer work and surface local state errors

The renderer no longer clears the Composer before slash-command validation,
@file expansion, or the real Pi request has been accepted. Failed normal
prompts, failed model switches, unsupported attachment commands, and failed
file-context reads restore the previous draft/attachments without overwriting
new input typed while the asynchronous request was in flight. `/new` clears
only after Thread creation succeeds; `/goal` clears after the durable Goal is
created so a retry cannot silently create a duplicate Goal.

Startup and Settings refresh failures for Web Search configuration and local
data locations, plus active-Thread Goal Ledger reads, now surface through the
existing error banner instead of being converted into an empty state. This
keeps a persistence/configuration failure distinguishable from “not
configured”.

Evidence: `scripts/e2e.ts` now submits `/model definitely-not-installed`,
asserts the real error banner, and verifies the failed command remains in the
Composer. The post-change source gate passed 108 tests, typecheck, lint,
production build, source Electron E2E, macOS lifecycle E2E, and source smoke.
The freshly rebuilt unsigned arm64 DMG/ZIP passed packaged smoke, packaged
Preview/Terminal E2E, ZIP integrity, DMG CRC verification, arm64 native
payload/layout checks, both npm audit modes with zero vulnerabilities, the
workspace runtime secret scan, and the no-residual-ZoMi-process check.

The full MVP Goal remains open: Windows target-native runtime/installer/PTY
execution and the user-deferred live image-provider run are not claimed.

## Latest auth reliability checkpoint — do not hide Pi logout failures

The Pi adapter now treats logout as part of the authenticated-state mutation
instead of swallowing its failure. It first asks the installed Pi
`ModelRuntime` to remove Pi-managed credentials and synchronize its model
snapshot; only after that succeeds does it remove ZoMi's runtime API-key
overlay and OS-encrypted local copy. If Pi logout fails, the error is redacted
and returned through the typed IPC path, while the local credential remains
available for recovery rather than being reported as successfully signed out.

Evidence: the installed Pi 0.84.1 runtime source/types were inspected, the
adapter integration regression now asserts that `listAuth()` is empty after a
successful removal, and the post-change source gate passed 108 tests,
typecheck, lint, production build, source Electron E2E, macOS lifecycle E2E,
and source smoke. The rebuilt unsigned arm64 DMG/ZIP also passed packaged
smoke, packaged Preview/Terminal E2E, ZIP/DMG integrity, dependency audit,
native payload/layout, secret scan, and no-residual-process checks. Windows
target-native and live image-provider validation remain open.

## Latest attachment isolation checkpoint — reject stale async image reads

Composer images and workspace files are now both cleared when the active
Project or Thread changes. Image attachment reads also capture the creating
Project/Thread and discard a late `FileReader` result if the user has switched
context before it completes. This closes a real renderer race in which an
image selected in one workspace could reappear in another after asynchronous
decoding finished.

Evidence: source Electron E2E selects a real PNG fixture through the renderer,
using only a local temporary placeholder credential to satisfy Pi's model
selection check (no provider request is submitted), then switches Project and
Thread and asserts that the `.composer-image` is gone;
the initial version of this test reproduced the stale-read leak, and the
context guard then made it pass. The final source gate passed 108 tests,
typecheck, lint, production build, source E2E, macOS lifecycle E2E, and source
smoke. The freshly rebuilt unsigned arm64 DMG/ZIP passed packaged smoke,
packaged Preview/Terminal E2E, ZIP/DMG integrity, dependency audit, native
payload/layout, secret scan, and no-residual-process checks. This validates
attachment state isolation, not live image-model inference; that provider run
remains explicitly deferred. The same source also produced a fresh Windows
x64 `--dir` package whose app, better-sqlite3, node-pty, winpty-agent, and
ConPTY payloads passed PE32+ and layout inspection; Windows runtime,
installer/uninstall, and native PTY execution remain unclaimed.

## Latest release-gate checkpoint — current macOS artifact and image-capability regression

The source Electron regression now uses a temporary local placeholder
credential only to satisfy Pi's real `setModel` auth check for an
image-capable catalog entry. It waits for the selected Project Thread's
persistent provider/model state before attaching a real 1x1 PNG, and never
submits an Agent or image-generation request. The same E2E then verifies that
the attachment is removed on Project/Thread changes and that the original
model can be restored before reload persistence is asserted.

Current evidence: `npm run build` passed typecheck, lint, 108 tests, and the
production bundle; source E2E, macOS lifecycle E2E, and smoke passed. A fresh
unsigned arm64 DMG/ZIP was rebuilt after that gate; packaged smoke and
packaged real-HTTP Preview/Terminal E2E passed, ZIP/DMG integrity passed, both
dependency audits reported zero vulnerabilities, and the arm64 app/native
payload checks passed. The Windows x64 static package still has PE32+ app and
native payload evidence only. Windows target-native runtime/installer/PTY and
the user-deferred live image-provider request remain open.

## Latest MCP reliability checkpoint — preserve sessions on failed connections

MCP connection failures now return the status for the requested Project
immediately, including its redacted error, instead of falling back to the
global server summary. A failed reconnect also removes a stale active
connection key. `AppRuntime` refreshes already-open Pi sessions only after a
connection actually reaches `connected`; a failed local process therefore
cannot close and recreate an otherwise usable Agent session.

Evidence: the real stdio/HTTP MCP integration suite and local runtime suite
passed, including a regression that opens a real Pi session, attempts a
missing MCP process, asserts the Project-scoped error, and observes zero Pi
session closes. The subsequent source gate passed 110 tests, typecheck, lint,
production bundle, source Electron E2E, macOS lifecycle E2E, and smoke. A
fresh unsigned arm64 DMG/ZIP passed packaged Preview/Terminal E2E, packaged
smoke, ZIP/DMG integrity, dependency audits with zero vulnerabilities, native
payload/layout, secret scan, and no-residual-ZoMi-process checks. A refreshed
Windows x64 `--dir` package passed PE32+ app/native payload and layout checks;
Windows runtime, installer/uninstall, and native PTY execution remain open.

## Latest Web Search reliability checkpoint — normalize provider timeouts

The Web Search adapter now recognizes `AbortError` by its standard error name
across browser `DOMException`, Node/undici, and provider adapter error objects.
Timeouts therefore surface the stable local message “Web Search request timed
out after 20 seconds” rather than leaking runtime-specific abort text.

Evidence: the Web Search integration suite includes a Node-style `Error` with
`name: "AbortError"` and passes the normalized timeout assertion. The same
110-test source gate, production build, source/lifecycle/smoke checks, fresh
unsigned macOS package, packaged E2E/smoke, ZIP/DMG integrity, zero-vulnerability
audits, native layout, secret scan, and process cleanup checks passed. This is
local direct provider plumbing; no ZoMi search backend was introduced. The
user-deferred live image-provider request and Windows target-native execution
remain explicitly unclaimed.

## Latest authentication transaction checkpoint — recover Pi and ZoMi credentials

Provider API-key mutations now remain recoverable across the public Pi runtime
and ZoMi's encrypted local credential store. For providers with Pi's public
API-key login surface, ZoMi lets Pi persist the replacement first, removes the
legacy local overlay only after success, and replays the previous credential
through Pi when a later synchronization or cleanup step fails. For providers
without that login surface, the runtime overlay and local store are updated as
one adapter operation and the previous value is restored on a partial failure.
Credential failures continue to be redacted at the adapter boundary; no Pi
source or node_modules code was modified.

Evidence: the Pi integration suite now covers a failed login before
persistence, a login that persists before reporting a synchronization failure,
and a cleanup failure after a successful Pi login; all 19 Pi adapter tests pass.
The final source gate passed 116 tests, typecheck, lint, and the production
Electron bundle. Source Electron E2E, macOS lifecycle E2E, source smoke,
packaged Preview/Terminal E2E, packaged smoke, ZIP/DMG integrity, both npm
audits with zero vulnerabilities, macOS arm64 native payload/layout, secret
scan, and no-residual-process checks also passed. A fresh Windows x64 static
package passed PE32+ app/native payload and layout inspection only. Windows
target-native runtime/installer/PTY and the user-deferred live image-provider
request remain explicitly open.

## Latest Goal context checkpoint — bound the durable ledger projection

The context injected before each Pi turn now uses a redacted structured
projection of the local Goal Ledger rather than an unbounded serialization.
Objective, criteria, tasks, decisions, blockers, touched files, verification,
checkpoint, and next-action sections have explicit count and text bounds;
verification retains recent evidence, and the complete injected context is
capped at 48,000 characters. When truncation is necessary, ZoMi preserves an
explicit marker and the instruction that the ledger remains durable across Pi
compaction/session resume and that completion requires passing evidence. This
keeps long-lived Goal state available without allowing a large or
credential-shaped ledger value to consume the entire Pi prompt.

Evidence: the unit suite creates oversized and secret-shaped ledger values and
verifies the redacted, bounded context, retained verification section, and
durable instruction. The final source gate passed 116 tests, typecheck, lint,
and the production Electron bundle. Source Electron E2E, macOS lifecycle E2E,
source smoke, packaged Preview/Terminal E2E, packaged smoke, ZIP/DMG
integrity, both npm audits with zero vulnerabilities, macOS arm64 native
payload/layout, secret scan, and no-residual-process checks passed. A fresh
Windows x64 static package at
`dist/win-reveal-current/win-unpacked` passed PE32+ app/native payload
and layout inspection. Windows target-native runtime/installer/PTY and the
user-deferred live image-provider request remain explicitly open.

## Latest Files interaction checkpoint — validated Reveal behavior

The Files panel now supports the full local open/reveal flow in addition to
preview and filename filtering. After a file is selected, Reveal invokes a
typed main-process operation; the selected Project-relative path is resolved
through FileService's canonical workspace boundary before Electron reveals it
in Finder/file manager. Sensitive files, directories, symlink escapes, and
outside-Project IPC paths remain rejected, and failures stay visible in the
Files panel.

Evidence: FileService integration coverage verifies canonical resolution plus
sensitive-file and symlink rejection. The source Electron E2E clicks the real
Reveal button and asserts an outside-Project reveal request is rejected. The
final source gate passed 116 tests, typecheck, lint, and the production
Electron bundle; source lifecycle/smoke, packaged Preview/Terminal E2E,
packaged smoke, ZIP/DMG integrity, both npm audits with zero vulnerabilities,
macOS native/layout/secret/process checks, and a fresh Windows x64 static
PE32+ native-layout check at `dist/win-reveal-current/win-unpacked` passed.
Windows target-native runtime/installer/PTY and the user-deferred live
image-provider request remain explicitly open.

## Latest @file reliability checkpoint — fail closed on context read errors

`@file` expansion no longer inserts a placeholder when a mentioned file is
missing, sensitive, outside the Project, or otherwise unreadable. The shared
prompt helper raises a bounded path-specific error; the main FileService
normalizes ordinary missing/read failures; the renderer restores the failed
Composer submission and displays the error instead of sending a prompt with
misleading context. The preload bridge also strips Electron's internal IPC
channel prefix from rejected calls, while preserving the actual user-facing
failure.

Evidence: the unit suite covers fail-closed expansion, the local-service suite
covers the canonical file boundary and missing-workspace normalization, and
source Electron E2E submits a missing `@file`, asserts the stable error and
preserved Composer draft, and verifies that no internal `remote method` text
reaches the renderer. The final source gate passed 117 tests, typecheck, lint,
and the production bundle. The rebuilt
unsigned macOS arm64 package passed packaged Preview/Terminal E2E, packaged
smoke, ZIP/DMG integrity, both npm audits with zero vulnerabilities, macOS
native/layout/secret/process checks, and no-residual-process checks. Windows
target-native runtime/installer/PTY and the user-deferred live image-provider
request remain explicitly open.

## Latest MCP registry checkpoint — stabilize untrusted tool names

MCP tools discovered from a server now pass through a deterministic Pi-facing
name adapter. Ordinary names preserve the readable `mcp__server__tool` form
used by existing sessions; names containing ambiguous separators, unsafe
characters, or exceeding the bounded identifier length receive a stable
sanitized name with a short hash. The original server-provided name remains
only in the main-process invocation closure, so name normalization cannot
change which remote tool is called or expose an untrusted registry key to the
renderer.

Evidence: the MCP integration suite covers ordinary, separator-collision,
unsafe-character, and overlong names, plus real stdio and Streamable HTTP
discovery/invocation. The stdio regression also registers the discovered
definition in a real Pi session and executes its public `ToolDefinition`
contract before asserting the MCP response; the unsafe-name fixture also
verifies bounded/redacted Pi-facing metadata. The final source gate passed 119
tests, typecheck, lint,
and the production bundle; source Electron E2E, macOS lifecycle E2E, and
source smoke passed. The rebuilt unsigned macOS arm64 package passed real
packaged Preview/Terminal E2E, packaged smoke, ZIP/DMG integrity, both npm
audits with zero vulnerabilities, arm64 native payload/layout, secret scan,
and no-residual-process checks. Windows target-native runtime/installer/PTY
and the user-deferred live image-provider request remain explicitly open.

## Latest documentation and dependency audit checkpoint — public MCP names and Pi stability

The public README now matches the implementation's MCP registry contract: safe
bounded names retain the readable `mcp__server__tool` form, while untrusted,
ambiguous, or overlong server names receive deterministic bounded names with a
collision-resistant hash. The same README documents the local-first provider,
permission, Goal, search, Preview, Terminal, packaging, and security paths
covered by the current source and package gates.

The npm `latest` dist-tag for `@earendil-works/pi-coding-agent` was rechecked on
2026-08-12 and remains `0.84.1`, matching the pinned dependency and lockfile;
no unnecessary Pi upgrade was introduced. After the documentation correction,
the source gate passed typecheck, lint, 119 tests, and the production bundle;
source Electron E2E, macOS lifecycle E2E, and source smoke also passed. This is
a documentation/dependency-consistency checkpoint, not a claim that the
Windows target-native or user-deferred live image-provider evidence is closed.

## Latest Pi Web Search surface audit — public SDK boundary

The installed `@earendil-works/pi-coding-agent@0.84.1` public SDK exposes the
custom-tool, resource-loader, extension, and skills surfaces used by ZoMi. Its
documented SDK/types do not expose a first-class provider-native `web_search`
tool that ZoMi can register or invoke through Pi. Web-search types found inside
nested provider SDKs are not the Pi integration surface and are not treated as
available capability.

ZoMi therefore keeps Web Search real and local-first through the main-process
`WebSearchService` with user-owned Brave/Tavily credentials, or through a
user-configured Search MCP server. There is no fake provider path and no
ZoMi-operated search backend. Source and packaged gates passed after a clean
lockfile install; credentialed live search remains a user-credential test path,
not a hidden dependency or an MVP completion claim.

## Latest workspace-boundary hardening checkpoint — host-independent Windows paths

The shared permission boundary now normalizes Windows drive-letter and UNC
workspace roots lexically before containment checks. Relative paths, `@`-
prefixed Pi paths, slash variants, `..` segments, and Windows file URLs are
compared case-insensitively without delegating a Windows root to the host
platform's POSIX `path.resolve`/`relative` implementation. POSIX workspace roots
continue to reject Windows absolute and remote paths before filesystem access.

The regression suite covers drive and UNC roots, case and separator variants,
relative paths, traversal, sibling-prefix collisions, and remote-file hosts.
The targeted suite passed 35 tests; the full source gate passed typecheck,
lint, 120 tests, and the production bundle, followed by source Electron E2E,
macOS lifecycle E2E, and smoke. The corresponding unsigned macOS arm64 DMG/ZIP
was refreshed and passed packaged Preview/Terminal E2E, packaged smoke, ZIP/DMG
integrity, high-severity dependency audits, native payload/layout, secret scan,
and process-cleanup checks. This hardening improves the deferred Windows path
policy but is not Windows target-native runtime evidence.

The final post-package source rerun also passed the full Electron E2E, macOS
close/activate lifecycle E2E, and source smoke. The dependency audit was
repeated after one npm registry quick-audit 400 response; both the lockfile-only
and complete audits then returned zero vulnerabilities, and `npm ls` reported a
healthy dependency tree.

## Definition of Done audit

Audited against `ZOMI_SPEC.md` section 34 on 2026-08-13:

- Local evidence is present for criteria 1–2, 4–8, 9–16, 18–36, and 37–45. This
  includes current Pi catalog/auth integration, durable SQLite Goals and
  checkpoints, real stdio MCP integration, terminal/Git/filesystem tests,
  secure renderer boundaries, E2E restart safety, production build, macOS
  packaging, Windows x64 PE/native artifact inspection, and documentation
  consistency.
- Criterion 3 has macOS runtime/package evidence plus Windows x64 build
  artifact evidence, but its cross-platform runtime portion remains the
  Windows-host gap described below.
- Criterion 8 is implemented and a real DeepSeek stream plus a completed
  structured `read` tool card were observed through Pi,
  `packages/pi-adapter`, and the isolated credentialed Electron harness; the
  regular E2E still intentionally avoids storing a real provider credential.
- Criterion 17 has image-capable model/catalog and attachment plumbing plus a
  visible text/image capability state and adapter boundary rejection, but a
  live attachment run needs a user-owned image-capable provider credential;
  `npm run e2e:provider` now provides the exact verification path, while the
  supplied DeepSeek catalog is text-only. The user deferred this criterion for
  the current milestone; it remains an explicit open DoD item.
- Criterion 15's generic file-attachment path is implemented and covered:
  native chooser selections are bounded and validated in the main process,
  then included in the actual Pi prompt. This does not close criterion 17's
  separately deferred live image-provider run.
- Criterion 25 has a real verification command path and passing evidence in
  the Goal Ledger: commands run in the active Project through the main process,
  are permission-checked, and record exit status plus redacted output. The
  renderer no longer accepts a hand-authored “passed” result.
- Windows directory/zip artifacts are assembled and inspected, but Windows
  runtime/native PTY behavior and NSIS install/uninstall cannot be exercised
  on this Apple Silicon host. The smallest unblocker is a Windows host or CI
  runner; `.github/workflows/verify.yml` is the prepared target-native path.
  The NSIS root error is x86_64 `makensis` failing with error `-86` because
  Rosetta is unavailable.

These are disclosed validation gaps, not mocks, swallowed errors, or a
ZoMi-operated backend. The MVP Goal remains open and is not marked
`COMPLETED` until the external evidence above is supplied.

## Next best action

The macOS-first text-agent, recovery, window-lifecycle, packaged Terminal, and
unsigned release gates are complete for this host. Keep the full MVP Goal open:
image-model live validation is explicitly deferred by the user, while Windows
installer/runtime and native PTY verification remain deferred to a target-native
host or CI runner. Do not mark the full Definition of Done complete without
the remaining external evidence.

## Latest Goal verification criterion-binding checkpoint — explicit multi-criteria evidence

Goal verification now carries an optional `criterionIds` list through the typed
renderer bridge and validates it again in the main process. A single-criterion
Goal keeps its backwards-compatible default binding; a Goal with multiple
criteria must explicitly select at least one existing criterion before the real
verification command can execute. Unknown, duplicate, or empty selections are
rejected before permission evaluation and process launch. The Goal panel lists
all pending criteria with required/optional labels and defaults them selected,
so a real command's passing or failing evidence is durably attributed to the
criteria it actually covers.

The regression added a real two-criterion Goal path, including missing-selection
and unknown-ID rejection, successful command execution, satisfied criteria, and
main-process completion. The targeted local-service suite passed 45 tests; the
full source gate passed typecheck, lint, 121 tests, and the production bundle;
source Electron E2E then passed renderer/bridge security, Project/Thread and Pi
context persistence, Goal restart safety, and session resume. The macOS package
was then refreshed from this source revision. Packaged Electron E2E passed with
real HTTP Preview and Terminal output, packaged smoke kept the app alive for
five seconds, ZIP integrity passed, DMG checksum verification was VALID, both
high-severity npm audits returned zero vulnerabilities, and arm64 SQLite/PTY
native payloads were inspected successfully. Windows target-native
runtime/installer/PTY and the user-deferred live image-provider validation
remain explicit open DoD evidence items.

## Latest Goal input-boundary checkpoint — reject invalid criteria before execution

The main-process Goal action boundary now rejects an explicitly empty `start`
criteria list and duplicate criterion IDs before the Goal state machine can
replace its required objective criterion. The IPC schema mirrors the same
non-empty bound, while safe Goal edits retain their existing duplicate-ID and
satisfied-criterion protections. This closes a renderer-bypass path that could
otherwise create a Goal with no verifiable acceptance evidence.

The local-service regression covers empty and duplicate `start` criteria in
addition to the multi-criteria verification path. The Electron E2E now creates
a real multi-criteria Goal, reloads it through the restart safety boundary,
explicitly resumes it, opens the Goal panel, confirms both pending criteria are
visible and selected, runs a real verification command, and asserts that both
criteria and the Goal completion state persist. This is still a macOS/source
evidence checkpoint. The final serial source gate passed typecheck, lint, 121
tests, production bundle, Electron E2E, macOS lifecycle E2E, and source smoke;
the refreshed unsigned macOS arm64 package passed packaged Preview/Terminal
E2E, packaged smoke, ZIP/DMG verification, zero-vulnerability audits, native
payload/layout inspection, secret scan, and process cleanup. One parallel
source-build invocation briefly hit an electron-vite config-read race while
other builds were writing `out`; the required serial reruns passed and no
source/config defect was found. Windows target-native runtime/installer/PTY
and the user-deferred live image-provider validation remain open.

## Latest Goal Ledger recovery checkpoint — repair ambiguous legacy criterion bindings

Goal restore now treats duplicate acceptance-criterion IDs in an older local
SQLite record as untrusted state. The first occurrence keeps its historical
ID; later occurrences receive deterministic recovery IDs. Every criterion that
shared the ambiguous ID is reset to `pending` with empty evidence, and legacy
verification records lose only the ambiguous `criterionIds` binding while
retaining their redacted historical run metadata. If the corrupt record had
claimed `completed`, restore reopens it to `verifying` so completion cannot
survive without fresh, explicit evidence. A single redacted migration
checkpoint is persisted, and subsequent restores are idempotent.

The new reopen regression covers duplicate IDs, completed-state recovery,
evidence clearing, verification-binding removal, sensitive-text redaction, and
the one-time checkpoint invariant. The targeted local-service suite passed 46
tests; the full source gate passed typecheck, lint, 122 tests, production
bundle, Electron E2E, macOS lifecycle E2E, and source smoke. The refreshed
unsigned macOS arm64 package then passed packaged Preview/Terminal E2E,
packaged smoke, ZIP integrity, DMG checksum verification, native arm64
payload/layout inspection, zero-vulnerability audits, secret scan, and process
cleanup. Windows target-native runtime/installer/PTY and the user-deferred live
image-provider validation remain open DoD evidence items.

## Latest Pi Goal context checkpoint — synchronize every durable mutation

The main-process `AppRuntime` now has one `syncPiGoalContext` boundary for the
live Pi extension projection. Goal creation, user actions, Pi error/idle
transitions, restart/window/shutdown pauses, workspace-bounded file progress,
verification recording, and verification evaluation all refresh the active
session with the latest bounded and redacted Goal Ledger context. Pi remains
the owner of compaction; the local SQLite Ledger remains authoritative, and a
session opened after restart still receives the Ledger projection from the
durable record.

The local-service regressions replace the Pi method with a boundary probe and
prove that creation, execution, a durable decision, and a real workspace
file-progress event produce successive context updates containing the current
status, decision, file, and progress revision. A second regression covers a
legacy Goal read that performs a criterion migration and verifies that the
repaired criterion is immediately projected to Pi. The targeted local-service
and Pi adapter suites passed 68 tests; the full source gate passed typecheck,
lint, 125 tests, and the production Electron bundle. A Pi adapter regression
also selects the installed DeepSeek OpenAI-compatible model, supplies only a
random test credential, intercepts the provider fetch in memory, and proves
that the mutable Goal projection reaches the actual provider request through
Pi's public `before_agent_start` hook. No external provider request is made.
Source Electron E2E, macOS close/activate lifecycle E2E, and five-second source
smoke all passed.

The final read boundary is also fail-safe: every `AppRuntime` Goal read goes
through the same helper, because `GoalService.get()` can normalize or repair a
legacy local record during restore. Reusing a live session therefore cannot
retain a pre-migration Goal projection. After this tightening and the
provider-request hook regression, the same 125-test source gate, Electron E2E,
macOS lifecycle E2E, and source smoke passed. The unsigned macOS artifact was
then refreshed from this exact source revision and passed the packaged gates
recorded below.

That refresh is now complete from the exact source revision described above:
`CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:mac` rebuilt native
dependencies, reran the 125-test source gate, and produced the unsigned macOS
arm64 DMG and ZIP. `npm run e2e:packaged` exercised a real packaged HTTP
Preview and real packaged Terminal output; `npm run smoke:packaged` kept the
packaged app alive for five seconds. ZIP integrity, DMG checksum verification,
both high-severity dependency audits, `npm ls`, secret scan, native arm64
Mach-O checks for better-sqlite3/node-pty, and the no-build-cache layout check
all passed. Current artifacts are
`dist/ZoMi-0.1.0-arm64.dmg` and `dist/ZoMi-0.1.0-arm64-mac.zip`.

The macOS-first text-agent remains the active milestone. Windows native
runtime/installer/PTY evidence and the user-deferred live image-provider run
remain open Definition of Done items; the MVP Goal is not marked
`COMPLETED`.

## Latest Project cleanup checkpoint — release PTYs after workspace deletion

User Terminal stop is now explicitly a cleanup operation. The main-process IPC
stop path still validates the Project ID and Terminal ownership, but it no
longer requires the persisted workspace directory to exist. This lets ZoMi
release a real PTY after a user deletes or replaces the workspace; start,
write, and resize retain their canonical-root validation and cannot use the
cleanup exception to authorize execution.

The Terminal integration suite starts a real PTY, removes its workspace, and
verifies that the owning Project can still stop the session. The MCP suite also
now verifies that an already-connected Streamable HTTP session cannot bypass
Project validation through `connectEnabled` reuse. The complete source gate
passed typecheck, lint, 158 tests, and the production Electron bundle. Source
smoke, source Electron E2E, and macOS close/activate lifecycle E2E passed. The
exact revision was rebuilt as an unsigned macOS arm64 DMG/ZIP; packaged
Preview/Terminal E2E, packaged smoke, ZIP integrity, DMG checksum verification,
arm64 app/better-sqlite3/node-pty payload inspection, and
`npm audit --omit=dev --audit-level=high` (0 vulnerabilities) passed. Windows
target-native runtime/installer/PTY and the user-deferred live image-provider
validation remain open Definition of Done items. The MVP Goal is not marked
`COMPLETED`.

## Latest MCP Project-boundary checkpoint — validate HTTP sessions as well as stdio

Project-scoped MCP identity validation now covers both supported transports.
Streamable HTTP does not have a process cwd, but its session establishment and
tool request still run asynchronously after the renderer IPC boundary. The
MCP service therefore invokes the owning Project validator before HTTP
connection setup, after tool discovery, and before and after each real tool
request, matching the existing stdio root/cwd checks. A changed or unavailable
Project fails closed; no MCP result is fabricated and no ZoMi proxy is added.

The real Streamable HTTP fixture regression verifies validator calls around
connection/discovery and around a real HTTP MCP tool request. The complete
source gate passed typecheck, lint, 157 tests, and the production Electron
bundle. Source smoke, source Electron E2E, and macOS close/activate lifecycle
E2E passed. The exact revision was rebuilt as an unsigned macOS arm64 DMG/ZIP;
packaged Preview/Terminal E2E, packaged smoke, ZIP integrity, DMG checksum
verification, arm64 app/better-sqlite3/node-pty payload inspection, and
`npm audit --omit=dev --audit-level=high` (0 vulnerabilities) passed. Windows
target-native runtime/installer/PTY and the user-deferred live image-provider
validation remain open Definition of Done items. The MVP Goal is not marked
`COMPLETED`.

## Latest active-session boundary checkpoint — reject stale Pi cwd

The main-process canonical Project-root check now reaches the Pi adapter's
public `tool_call` boundary. Before every built-in or custom tool execution,
the adapter asks AppRuntime to revalidate the owning Project root and compares
it with the session's original cwd. If the Project directory disappears or is
replaced by an external symlink/junction, the call is blocked with a
re-selection error; an already-open stale session cannot silently retarget
Pi, MCP, shell, or file tools.

The Pi adapter integration suite replaces an already-open session's Project
directory and verifies the tool call is blocked; the local-services suite
repeats the scenario through the real AppRuntime callback. Targeted suites
passed 23 Pi-adapter tests and 62 local-services tests. The complete source
gate then passed typecheck, lint, 151 tests, production bundle, source smoke,
source Electron E2E, and macOS lifecycle E2E. The exact revision was rebuilt
as an unsigned macOS arm64 DMG/ZIP; packaged Preview/Terminal E2E, packaged
smoke, ZIP integrity, DMG checksum verification, arm64 native
app/better-sqlite3/node-pty inspection, and `npm audit --omit=dev
--audit-level=high` (0 vulnerabilities) passed.
Windows target-native runtime/installer/PTY and the user-deferred live
image-provider validation remain open Definition of Done items. The MVP Goal
is not marked `COMPLETED`.

## Latest asynchronous service-boundary checkpoint — carry Project identity

Main-process Project identity now remains checked across service work that can
outlive the initial IPC lookup. File tree/read/search and native attachments
recheck the canonical root around asynchronous filesystem work; Git checks
before/after commands; MCP checks before/after connection and tool discovery;
Goal verification checks immediately before process creation; and User
Terminal checks before PTY creation and later input/resize. The native file
chooser also revalidates after the dialog closes, so a stale dialog result
cannot be read through a replaced Project root.

Targeted File/Git/Verification/Terminal/MCP/local-runtime coverage passed 88
tests, with typecheck and lint passing. The complete source gate then passed
typecheck, lint, 156 tests, production bundle, source smoke, source Electron
E2E, and macOS lifecycle E2E. The exact revision was rebuilt as an unsigned
macOS arm64 DMG/ZIP; packaged Preview/Terminal E2E, packaged smoke, ZIP
integrity, DMG checksum verification, arm64 native app/better-sqlite3/
node-pty inspection, and `npm audit --omit=dev --audit-level=high` (0
vulnerabilities) passed. Windows target-native
runtime/installer/PTY and the user-deferred live image-provider validation
remain open Definition of Done items. The MVP Goal is not marked
`COMPLETED`.

## Latest Pi OAuth display checkpoint — retain authorization info through prompts

Pi may emit an OAuth URL or device-code notification before requesting the
manual code or provider choice needed to continue. The renderer now clears old
auth info when a new sign-in starts, but keeps current-flow `auth.info` visible
when the next prompt arrives; it clears the info only when that prompt resolves
or the login fails. This preserves the real authorization link without mixing
different login attempts.

The change uses only the existing typed Pi auth event flow and does not move
credentials into the renderer. The full source and macOS arm64 package gates
passed after the change: 160 tests, production bundle, source smoke/E2E/
lifecycle, native rebuild, packaged Preview/Terminal E2E, packaged smoke,
ZIP/DMG integrity, native arm64 payload inspection, and high-severity
dependency audit with 0 vulnerabilities. Windows target-native
runtime/installer/PTY and the user-deferred live image-provider validation
remain open Definition of Done items. The MVP Goal is not marked
`COMPLETED`.

## Latest Project-root boundary checkpoint — reject root replacement

Project registration already stores a canonical directory, but every later
main-process operation now rechecks that the persisted root still resolves to
the same canonical directory and remains a directory. Pi session startup,
MCP cwd/listing, Files, Git, User Terminal, permission scope, Goal progress,
and Goal verification route through this boundary; a missing root or a root
replaced by an external symlink/junction fails closed with a re-selection
error instead of silently retargeting another workspace.

The local-services suite replaces a registered Project root with a real
external symlink and verifies both the public Project path and Project-scoped
MCP listing reject it. The complete source gate passed typecheck, lint, 149
tests, production bundle, source smoke, source Electron E2E, and macOS
lifecycle E2E. The exact revision was rebuilt as an unsigned macOS arm64
DMG/ZIP; packaged Preview/Terminal E2E, packaged smoke, ZIP integrity, DMG
checksum verification, arm64 native app/better-sqlite3/node-pty inspection,
and `npm audit --omit=dev --audit-level=high` (0 vulnerabilities) passed.
Windows target-native runtime/installer/PTY and the user-deferred live
image-provider validation remain open Definition of Done items. The MVP Goal
is not marked `COMPLETED`.

## Latest composer isolation checkpoint — keep unsent drafts with their Thread

Unsent composer text is now held in an in-memory map keyed by the active Thread
ID. Switching Projects or Threads immediately shows an empty draft for the new
workspace, while returning to the original Thread restores its unfinished
text. The map is renderer-only and is intentionally not persisted to SQLite,
Pi sessions, localStorage, or logs; credentials and private scratch text do
not become durable metadata accidentally. Existing attachment isolation and
async submission revision guards remain in place.

The source Electron E2E fills different real drafts in two Projects, verifies
that neither draft crosses the Project boundary, switches back to prove each
Thread restores its own text, and then continues the existing Pi/UI workflow.
Typecheck, lint, 130 tests, production build, source E2E, macOS lifecycle E2E,
and source smoke passed. The exact source revision was rebuilt as an unsigned
macOS arm64 DMG/ZIP; packaged Preview/Terminal E2E, packaged smoke, ZIP
integrity, DMG checksum verification, native arm64 payload inspection,
no-build-cache inspection, and the high-severity dependency audit passed.
Windows target-native runtime/installer/PTY and the user-deferred live
image-provider validation remain open Definition of Done items. The MVP Goal
is not marked `COMPLETED`.

## Latest Web Search shape checkpoint — ignore malformed provider records safely

Brave and Tavily response mapping now validates the response container and
each result item before reading fields. `null`, primitive, and malformed
records are ignored while valid HTTP(S) results continue through the existing
URL validation, redaction, attribution, and size bounds. Real HTTP/network
failures remain visible as errors; no uncontrolled fallback or fake result is
used.

The Web Search integration suite supplies malformed records beside valid
results for both providers and verifies that the valid result survives without
an uncaught parser exception. The targeted Web Search suite passed 8 tests. The
complete source gate passed typecheck, lint, 148 tests, production bundle,
source Electron smoke, source E2E, and macOS lifecycle E2E. A fresh unsigned
macOS arm64 DMG/ZIP was rebuilt after this change; packaged Preview/Terminal
E2E, packaged smoke, ZIP/DMG integrity, and native arm64 payload inspection
passed. Windows target-native runtime/installer/PTY and the user-deferred live
image-provider validation remain open Definition of Done items. The MVP Goal
is not marked `COMPLETED`.

## Latest Goal fail-closed checkpoint — pre-event Pi startup rejection

The main-process Agent boundary now catches failures from session ensure/open
and adapter `prompt()`/`steer()` that happen before Pi can emit a normalized
error event. When the affected Thread has a persisted executing Goal, ZoMi
records a durable, redacted blocker with the attempted Pi path, bounded error
evidence, and an explicit provider/authentication recovery action. The
checkpoint is idempotent with the existing `agent.status:error` path, keeps the
original operation error visible to the renderer, and leaves ordinary Threads
unchanged.

The local-services integration regression injects a pre-event Pi session
startup rejection containing a credential-shaped value and verifies the Goal
becomes `blocked`, the evidence is redacted, and the secret is absent from the
persisted record. Typecheck, lint, 142 tests, production bundle, source
Electron smoke, source E2E, and macOS lifecycle E2E passed on 2026-08-13.
The new unsigned macOS arm64 DMG/ZIP completed through
`CSC_IDENTITY_AUTO_DISCOVERY=false`; packaged Preview/Terminal E2E, packaged
smoke, ZIP integrity, DMG checksum verification, and arm64 native payload
inspection passed at 04:34. The earlier signed packaging attempt was stopped
after a prolonged per-locale Electron resource signing phase; this is a local
signing-chain timing issue, not a source build or runtime failure.
Windows target-native runtime/installer/PTY and the user-deferred live
image-provider validation remain open Definition of Done items. The MVP Goal
is not marked `COMPLETED`.

## Latest final macOS/text-agent rerun — current source and package gates

The current source revision was rechecked after the Pi lifecycle ownership
changes. `npm run build` passed TypeScript, ESLint, all 141 Vitest tests, and the
Electron production bundle. `npm run smoke`, `npm run e2e`, and
`npm run e2e:lifecycle` passed against the real Electron app; the latter
recreated the main window after macOS close/activate. The existing unsigned
macOS arm64 package produced at 2026-08-13 03:52:02 was rechecked with
`npm run e2e:packaged` and `npm run smoke:packaged`: the packaged renderer
loaded a real HTTP Preview, navigation/refresh behavior remained covered, and
a real packaged User Terminal produced command output. Packaged smoke kept the
binary alive for five seconds and exited successfully; Electron emitted only
non-fatal GPU/network restart diagnostics under the intentional `--disable-gpu`
smoke configuration.

The current macOS/text-provider path remains runnable without a ZoMi-operated
backend. No provider credential was read or added during this rerun. Windows
target-native runtime/installer/PTY evidence and the user-deferred live
image-provider inference remain open Definition of Done items, so the overall
MVP Goal remains intentionally open and is not marked `COMPLETED`.

## Latest macOS MVP acceptance audit — final runnable local-first package evidence

The current source revision has a runnable macOS arm64 release candidate. The
full gate passed `npm run build` (typecheck, lint, 141 tests, and production
Electron bundle), source Electron smoke, macOS window close/Dock-activate
lifecycle E2E, and the complete renderer E2E. `CSC_IDENTITY_AUTO_DISCOVERY=false
npm run dist:mac` rebuilt native dependencies and produced the unsigned
arm64 artifacts at 2026-08-13 03:52:02:

- `dist/ZoMi-0.1.0-arm64.dmg`
- `dist/ZoMi-0.1.0-arm64-mac.zip`

The packaged Electron E2E loaded a real HTTP Preview and produced real User
Terminal PTY output; packaged smoke kept the packaged app alive for five
seconds. `unzip -tq` passed, `hdiutil verify` reported a valid DMG checksum,
the packaged `better-sqlite3` and `node-pty` payloads include Darwin arm64
Mach-O binaries, and packaged native build/cache directories counted 0.
`npm audit --omit=dev --audit-level=high` reported 0 vulnerabilities.
The dependency tree is complete, the production source scan found no
permanent mock/stub/TODO Agent path, and the repository secret-pattern scan
found no credential-shaped value. The in-app Browser still cannot inspect the
local `file://` renderer URL, so browser-based visual audit remains explicitly
unclaimed; local Electron screenshot QA is recorded above.

The macOS/text-provider milestone is usable without a ZoMi-operated backend:
Pi, provider requests, credentials, SQLite/Goal Ledger, MCP, Web Search, and
Preview remain local/main-process or direct user-provider paths. The overall
MVP Goal is intentionally not marked `COMPLETED`: Windows target-native
runtime/installer/PTY evidence is unavailable on this macOS host and remains
deferred per the user's scope, while live image-provider inference remains
deferred as requested. Those two Definition of Done items are the disclosed
remaining acceptance gaps, not replaced by mocks.

## Latest Pi session ownership checkpoint — serialize lifecycle without blocking follow-up

Concurrent Thread startup and close/rebuild operations now share a per-Thread
main-process lifecycle queue. This prevents two real Pi sessions from being
created for one Thread, prevents archive/delete/refresh from racing a queued
open, and makes shutdown wait for already-started session lifecycle work. Agent
operations obtain the current Pi `sessionId`; the adapter rejects a stale owner
if a session was replaced before the operation reached Pi. MCP/Web Search
refreshes also wait for an already-accepted lifecycle operation, then expose a
short rebuild window in which new Thread actions fail closed until every idle
open session has been rebuilt.

The queue deliberately covers only session creation, replacement, and closing.
`prompt`, streaming follow-up, `steer`, compaction, and model/thinking changes
are not held behind a complete Agent pass, preserving Pi 0.84.1's public
streaming interaction semantics. Integration coverage exercises concurrent real
Thread opens, open/archive ordering, stale session-owner rejection, and a
  follow-up request that completes while the first Agent operation is pending,
  and a refresh boundary that rejects new Thread work while session rebuild is
  owned by MCP/Web Search. Typecheck, lint, 141 tests, production bundle, source Electron E2E, macOS
lifecycle E2E, and source smoke passed. The macOS package verification is
recorded in the final macOS acceptance checkpoint. Windows target-native runtime,
installer, and PTY validation plus the user-deferred live image-provider
validation remain open Definition of Done items. The MVP Goal is not marked
`COMPLETED`.

## Latest Pi automatic-compaction checkpoint — verify the threshold path

The Pi adapter integration suite now exercises automatic threshold compaction
through a real `AgentSession`, rather than only checking the enabled setting or
manual failure reporting. The test registers a temporary small-context model
through Pi's public `ModelRuntime.registerProvider` API, selects it with the
public `AgentSession.setModel` API, configures compaction through
`SettingsManager.applyOverrides`, and intercepts the OpenAI-compatible provider
SSE in memory. The first real Agent turn exceeds the configured threshold; the
second request is Pi's real summarization request. The adapter emits
`threshold` compaction started/completed events with `aborted: false`.

This test-only transport has no production mock branch, does not use a user
credential, and cannot reach the network. The targeted local-service and Pi
adapter suites now pass 69 tests. The serial source gate passed typecheck,
lint, 126 tests, and the production Electron bundle; source Electron
E2E/lifecycle/smoke also passed. `CSC_IDENTITY_AUTO_DISCOVERY=false npm run
dist:mac` refreshed the unsigned macOS arm64 DMG and ZIP from this source
revision. Packaged Preview/Terminal E2E, packaged smoke, ZIP integrity, DMG
checksum verification, native arm64 payload inspection, no-build-cache
inspection, dependency audits, dependency-tree validation, and secret scan
all passed. Windows native runtime/installer/PTY evidence and the
user-deferred live image-provider run remain open Definition of Done items;
the MVP Goal is not marked `COMPLETED`.

## Latest Pi compaction/Goal continuity checkpoint — re-inject current Ledger context

The threshold regression now verifies the complete boundary needed for durable
Goals: a real Pi `AgentSession` receives a live Goal projection, crosses the
automatic compaction threshold, completes Pi's real summarization request, and
then receives a follow-up prompt with the newest Goal Ledger projection. The
captured post-compaction provider request contains the updated objective and
does not contain either the pre-compaction live value or the initial session
value. This keeps Pi as the conversation-compaction owner while the local
Ledger remains the source of durable Goal truth.

The targeted local-service and Pi adapter suites remain green at 69 tests. The
serial source gate passed typecheck, lint, 126 tests, and the production
Electron bundle; source Electron E2E/lifecycle/smoke passed again. The exact
source revision was packaged with `CSC_IDENTITY_AUTO_DISCOVERY=false npm run
dist:mac`; packaged Preview/Terminal E2E, packaged smoke, ZIP integrity, DMG
checksum verification, arm64 native payload inspection, no-build-cache
inspection, dependency audits, dependency-tree validation, and secret scan
all passed. Windows native runtime/installer/PTY evidence and the
user-deferred live image-provider run remain open Definition of Done items.
The MVP Goal is not marked `COMPLETED`.

## Latest Electron IPC frame-boundary checkpoint — authorize only the main renderer

The main-process IPC wrapper now requires both the current BrowserWindow's
`webContents` and its top-level `mainFrame`. A matching WebContents by itself
is no longer sufficient; calls originating from a child frame fail closed. The
preload bridge remains the only allowlisted renderer surface, and this does not
change normal top-level UI calls.

The pure policy regression covers the authorized main frame, a foreign sender,
a foreign frame, and a null frame. Targeted unit tests pass 36 tests; the full
source gate passed typecheck, lint, 127 tests, and the production Electron
bundle. Source Electron E2E/lifecycle/smoke passed, and the exact revision was
packaged as an unsigned macOS arm64 DMG/ZIP. Packaged Preview/Terminal E2E,
packaged smoke, ZIP integrity, DMG checksum verification, native arm64
payload inspection, no-build-cache inspection, dependency audits,
dependency-tree validation, and secret scan all passed. Windows native
runtime/installer/PTY evidence and the user-deferred live image-provider run
remain open Definition of Done items. The MVP Goal is not marked
`COMPLETED`.

## Latest MCP stdio environment checkpoint — preserve user configuration, block process-control injection

The MCP stdio environment path now has two explicit layers. Inherited Electron
process variables remain allowlisted and conventional credentials remain
filtered. User-configured ordinary values, including a custom PATH and
user-owned encrypted credentials, remain available to the configured MCP
server. Interpreter/module controls, dynamic-loader variables, and
shell-startup hooks are rejected at the save boundary and filtered again before
spawn, so a stale or edited encrypted record cannot bypass the boundary.

Evidence includes the shared environment unit regression and a real stdio MCP
fixture that reports its child environment: configured PATH and credential are
present; persisted `NODE_OPTIONS`, `LD_PRELOAD`, `DYLD_INSERT_LIBRARIES`, and
`BASH_ENV` are absent. The source gate passed typecheck, lint, and 130 tests,
followed by the production Electron bundle. Electron source E2E, macOS
lifecycle E2E, and source smoke passed from this exact change. The refreshed
unsigned macOS arm64 DMG/ZIP passed packaged Preview/Terminal E2E, packaged
smoke, ZIP integrity, DMG checksum verification, native arm64 payload
inspection, no-build-cache inspection, dependency audit, dependency-tree
validation, and secret scan. Windows target-native runtime/installer/PTY and
the user-deferred live image-provider validation remain open Definition of Done
items. The MVP Goal is not marked `COMPLETED`.

## Latest Pi auth prompt ordering checkpoint — register before broadcast

The main-process Pi auth bridge now registers a pending auth prompt before it
broadcasts `auth.prompt.requested` to renderer listeners. This removes a real
event-loop race in which a synchronous listener or very fast local response
could receive a valid request ID before the pending map contained it and be
rejected as expired. Pending prompt expiry, cancellation, redaction, and Pi's
public login ownership are otherwise unchanged.

An integration regression responds immediately from a real AppRuntime event
listener and proves the prompt resolves with the supplied answer. Typecheck,
lint, 132 tests, production build, and source Electron E2E passed. Windows
target-native runtime/installer/PTY and the user-deferred live image-provider
validation remain open Definition of Done items. The MVP Goal is not marked
`COMPLETED`.

## Latest agent event boundary checkpoint — drop late events for closed Threads

The main-process event boundary now drops all `agent.*` events when the
referenced Thread no longer exists, is archived, or is in the archive/close
transition. This prevents late Pi status, streaming, tool, and compaction
events from changing renderer-visible state after a session has been closed.
The renderer also removes per-Thread busy state when a Thread leaves the active
snapshot and refuses to update archived Thread status from an event.

The local integration regression injects late `agent.status` and
`agent.message.delta` events after a real archive and proves neither is
broadcast or persisted. Typecheck, lint, 132 tests, production build, and
source Electron E2E passed. Windows target-native runtime/installer/PTY and
the user-deferred live image-provider validation remain open Definition of Done
items. The MVP Goal is not marked `COMPLETED`.

The same close boundary now covers deletion before the session file is moved
to the system Trash. A regression injects late status/delta events from the
real session-trash callback and proves they are dropped; the full source gate
now passes 133 tests.

## Latest Preview lifecycle checkpoint — invalidate stale WebContentsView work

Browser Preview now treats its current `WebContentsView` as a lifecycle-owned
resource. Close/dispose invalidates the view before removing/closing it; late
load/error/navigation callbacks and a rejected `loadURL` no longer emit state
or errors after the view or BrowserWindow has been destroyed. Bounds,
navigation, reload, and external-open operations also fail closed when the
view is no longer current. This keeps the isolated preview from continuing to
affect a new window after panel close or macOS Dock recreation.

The existing source and packaged Electron E2E load a real HTTP Preview, perform
navigation/back/forward/refresh, and then complete the packaged Terminal path.
Typecheck, lint, 133 tests, production build, source E2E, macOS lifecycle E2E,
packaged Preview/Terminal E2E, packaged smoke, ZIP/DMG integrity, arm64 native
payload inspection, no-build-cache inspection, and high-severity dependency
audit passed. Windows target-native runtime/installer/PTY and the user-deferred
live image-provider validation remain open Definition of Done items. The MVP
Goal is not marked `COMPLETED`.

## Latest Preview concurrency checkpoint — latest URL owns the embedded view

Preview `loadURL` requests are now serialized per isolated WebContentsView and
carry a monotonically increasing request revision. A newer URL supersedes
queued or stale loading/error/navigation callbacks; closing the panel
invalidates both the view and pending requests before teardown. This prevents
a slow localhost page from overwriting a later user-selected URL or surfacing
an obsolete `loadURL` failure.

The source and packaged Electron E2E now serve a real delayed HTTP page,
start loading it, issue a second Preview open, and assert that the second URL
is the final loaded state. The source gate passed typecheck, lint, 136 tests,
production bundle, source E2E, macOS lifecycle E2E, and smoke. The exact source
revision was rebuilt as an unsigned macOS arm64 DMG/ZIP; packaged delayed
Preview/Terminal E2E, packaged smoke, ZIP/DMG integrity, arm64 native payload
inspection, no-build-cache inspection, and `npm audit --omit=dev
--audit-level=high` (0 vulnerabilities) passed. Windows target-native
runtime/installer/PTY and the user-deferred live image-provider validation
remain open Definition of Done items. The MVP Goal is not marked
`COMPLETED`.

## Latest approval/auth recovery checkpoint — keep failed responses retryable without retaining secrets

Permission and Pi-auth modal actions now close only after the main-process IPC
response succeeds. An expired or rejected response keeps the active request
visible, leaves safe text/select answers available for retry, and surfaces the
redacted failure through the existing error banner. Secret and manual-code auth
inputs are cleared before dispatch and are never retained after a failed
response. Switching away from a Thread still cancels its pending permission
request only after main-process cancellation succeeds.

The source Electron E2E continues to exercise a real permission request,
Thread-switch cancellation, and the existing approval policy. Typecheck, lint,
131 tests, production build, and source E2E passed. This renderer recovery
boundary is implemented without changing the main-process permission
enforcement or Pi auth ownership. Windows target-native runtime/installer/PTY
and the user-deferred live image-provider validation remain open Definition of
Done items. The MVP Goal is not marked `COMPLETED`.

## Latest macOS lifecycle checkpoint — stop invisible User Terminal PTYs on window close

The main process now disposes all User Terminal PTYs when the macOS window
closes, even though the app remains resident for Dock activation. Renderer
TerminalPanel start requests carry a lifecycle revision and stop a session that
arrives after the panel closes or Project changes, preventing an asynchronous
start from creating an invisible orphan shell. Terminal and Preview/runtime
events also check that the target BrowserWindow and webContents are not
destroyed before sending IPC events.

The integration suite proves a real PTY cannot be written after the window-close
boundary. The macOS lifecycle E2E creates a real Project/Thread, starts a real
Terminal session, closes the window, verifies the Goal is paused, recreates the
window through Dock activation, and verifies the old Terminal session rejects
writes. Typecheck, lint, 131 tests, production build, source E2E/lifecycle/
smoke, refreshed unsigned macOS arm64 packaging, packaged Preview/Terminal E2E,
packaged smoke, ZIP/DMG integrity, native payload inspection, no-build-cache
inspection, dependency audit, and secret-scan checks passed. Windows
target-native runtime/installer/PTY and the user-deferred live image-provider
validation remain open Definition of Done items. The MVP Goal is not marked
`COMPLETED`.

## Latest cross-entry panel focus checkpoint — preserve the original opener

Contextual panels now capture the real focused element when an otherwise closed
panel opens, not only when a rail button is used. Closing a panel restores that
opener when it is still connected; if it was removed, the implementation falls
back to the corresponding contextual-rail button. Switching Settings to MCP
does not replace the original Settings opener, so closing the resulting panel
returns to the top-level Settings control. This covers top-bar Settings,
sidebar Settings, welcome/agent Preview entry points, and rail navigation with
one shared lifecycle boundary.

The source Electron E2E verifies Settings close focus, Settings-to-MCP close
focus, and the existing Diff close focus after a real local commit. Typecheck,
lint, 130 tests, production build, source E2E/lifecycle/smoke, refreshed
unsigned macOS arm64 packaging, packaged Preview/Terminal E2E, packaged smoke,
ZIP/DMG integrity, native payload inspection, no-build-cache inspection,
dependency audit, and secret-scan checks passed. Windows target-native
runtime/installer/PTY and the user-deferred live image-provider validation
remain open Definition of Done items. The MVP Goal is not marked `COMPLETED`.

## Latest UI polish checkpoint — preserve product terminology in contextual panels

The contextual panel header now uses an explicit product-title map instead of
capitalizing an identifier. This keeps the visible MCP label as `MCP` (rather
than `Mcp`) and leaves the other panel titles stable. The renderer also clears
stale Pi auth information whenever a new auth prompt arrives, so an OAuth/API
flow cannot display explanatory text from a previous prompt.

The regular Electron E2E exercises the MCP Settings flow and asserts the real
`MCP` header. Source build passed typecheck, lint, 130 tests, and the
production bundle; source Electron E2E, macOS lifecycle E2E, and smoke passed.
The refreshed unsigned macOS arm64 DMG/ZIP passed packaged Preview/Terminal
E2E, packaged smoke, ZIP integrity, DMG checksum verification, arm64 native
payload and no-build-cache checks. Windows target-native runtime/installer/PTY
and the user-deferred live image-provider validation remain open Definition of
Done items. The MVP Goal is not marked `COMPLETED`.

## Latest modal accessibility checkpoint — trap privileged dialogs and restore focus

The four app-native modal surfaces used for permission approval, Pi auth, text
entry, and confirmation now share a real focus-management boundary. On open,
focus moves to the first available control; `Tab` and `Shift+Tab` wrap within
the dialog; focus attempts from the background return to the dialog; and
closing the modal restores focus to the element that opened it. The dialogs
remain `aria-modal` and keyboard `Escape` behavior is unchanged.

The source Electron E2E opens the real Git commit confirmation, proves that
two successive `Tab` presses stay inside `.confirm-dialog`, verifies that
cancel restores focus to `Review commit`, and then confirms a real local Git
commit. The source gate passed typecheck, lint, 130 tests, and the production
Electron bundle; macOS lifecycle E2E and source smoke passed. The exact source
revision was rebuilt as the unsigned macOS arm64 DMG/ZIP; packaged
Preview/Terminal E2E, packaged smoke, ZIP integrity, DMG checksum
verification, native arm64 payload inspection, no-build-cache inspection,
dependency audit, dependency-tree validation, and secret scan passed. Windows
target-native runtime/installer/PTY and the user-deferred live image-provider
validation remain open Definition of Done items. The MVP Goal is not marked
`COMPLETED`.

## Latest contextual rail focus checkpoint — restore focus after closing a panel

Closing a right-side contextual panel now returns keyboard focus to the rail
button that opened that panel. The `RightRail` keeps ephemeral DOM references for
the panel buttons and only restores focus on a real panel-to-closed transition;
switching directly between panels does not produce an unexpected focus jump.
This keeps Files, Diff, Terminal, Preview, Goal, and MCP navigation usable from
the keyboard after an inner panel action such as Git commit review.

The source Electron E2E performs a real local Git commit, closes the Diff panel,
asserts that the active element is the Diff rail button, and then continues into
the Files panel and keyboard-resize workflow. Typecheck, lint, 130 tests,
production build, source E2E/lifecycle/smoke, refreshed unsigned macOS arm64
packaging, packaged Preview/Terminal E2E, packaged smoke, ZIP/DMG integrity,
native payload inspection, no-build-cache inspection, dependency audit, and
secret-scan checks passed. Windows target-native runtime/installer/PTY and the
user-deferred live image-provider validation remain open Definition of Done
items. The MVP Goal is not marked `COMPLETED`.

## Latest deletion privacy checkpoint — release unsent drafts with deleted Threads

Successful Thread deletion now removes that Thread's renderer-only composer
draft slot after the main-process delete succeeds. Deleting the active Thread
also advances the composer revision, so an in-flight failure cannot restore
text into a Thread that no longer exists. Archive/unarchive intentionally
preserves the slot because archive is a reversible operation; drafts remain
ephemeral and are never written to SQLite or sent through IPC.

The source Electron E2E fills a real draft, confirms the real Delete Thread
dialog, waits for the Thread to disappear, and asserts that the deleted text is
not still present in the active composer. Typecheck, lint, 131 tests,
production build, source E2E, and macOS lifecycle E2E passed. The exact source
revision was rebuilt as an unsigned macOS arm64 DMG/ZIP; packaged Preview/
Terminal E2E, packaged smoke, ZIP/DMG integrity, and arm64 native payload
checks passed. Windows target-native runtime/installer/PTY and the
user-deferred live image-provider validation remain open Definition of Done
items. The MVP Goal is not marked `COMPLETED`.

## Latest MCP/Web Search refresh checkpoint — clear failed Pi session ownership

MCP and Web Search configuration changes rebuild each idle open Pi session so
the active tool registry matches the local configuration. The refresh path now
removes a Thread from `openThreads` immediately after its Pi session is closed,
before attempting to construct the replacement. If a later `ensureSession`
fails, the runtime no longer advertises a session that does not exist; the
Thread remains reopenable and a later explicit open retries the real Pi
session. Existing active-pass protection still rejects configuration changes
before any credential or session mutation.

The local-services integration suite now opens two real Pi sessions, injects a
failure during the second replacement, verifies the first session remains
usable and the failed Thread is absent from session ownership, then reopens
that Thread successfully after restoring the real adapter method. The source
gate passed typecheck, lint, 134 tests, production bundle, source Electron
E2E, macOS lifecycle E2E, and smoke. The exact source revision was rebuilt as
an unsigned macOS arm64 DMG/ZIP; packaged Preview/Terminal E2E, packaged
smoke, ZIP/DMG integrity, arm64 native payload inspection, no-build-cache
inspection, and `npm audit --omit=dev --audit-level=high` (0 vulnerabilities)
passed. Windows target-native runtime/installer/PTY and the user-deferred live
image-provider validation remain open Definition of Done items. The MVP Goal
is not marked `COMPLETED`.

## Latest integration refresh lifecycle checkpoint — serialize settings and shutdown

MCP and Web Search configuration actions now share a main-process promise queue.
Independent renderer clicks cannot close and reopen the same Pi session at the
same time, while a rejected operation does not poison the next retry. Runtime
shutdown marks the AppRuntime closed, waits for any already-running refresh to
settle, and prevents a late `ensureSession` from reopening Pi after shutdown
has begun. Pending refresh work therefore cannot race MCP/Pi disposal or leave
an invisible session alive.

The local-services integration suite covers two concurrent real MCP refreshes
and a real in-flight refresh followed by `dispose()`, with 54 tests passing in
that targeted suite. The source gate passed typecheck, lint, 136 tests,
production bundle, source Electron E2E, macOS lifecycle E2E, and smoke. The
exact source revision was rebuilt as an unsigned macOS arm64 DMG/ZIP; packaged
Preview/Terminal E2E, packaged smoke, ZIP/DMG integrity, arm64 native payload
inspection, no-build-cache inspection, and `npm audit --omit=dev
--audit-level=high` (0 vulnerabilities) passed. Windows target-native
runtime/installer/PTY and the user-deferred live image-provider validation
remain open Definition of Done items. The MVP Goal is not marked
`COMPLETED`.

## Latest Terminal concurrency checkpoint — keep one live PTY per Project

User Terminal startup now has an explicit ownership boundary at both ends of
the app. The renderer coalesces repeated Start clicks while one start request
is in flight, and lifecycle/start revisions invalidate stale responses during
Stop, Project switches, and panel teardown. The main-process TerminalService
also enforces one PTY per Project, retires the previous session before creating
the replacement, and only lets the current session's exit callback release
Project ownership. Renderer output/exit handling checks both the subscribed
session and the current session ref, so a retired PTY cannot clear a newer
session's UI.

The terminal-service suite now covers real PTY output, credential-variable
redaction, cross-Project ownership rejection, and a second Start arriving
before the first is settled. Source Electron E2E dispatches two immediate
Start events in the renderer, verifies that the UI exposes one surviving
session, then exercises the explicit Restart state before sending a real
command and verifying Project isolation. Typecheck, lint, 137 tests,
production bundle, source E2E, and the targeted terminal-service tests passed.
Windows
target-native runtime/installer/PTY and the user-deferred live image-provider
validation remain open Definition of Done items. The MVP Goal is not marked
`COMPLETED`.

## Latest renderer lifecycle checkpoint — release User Terminal PTYs on reload

The main process now treats a main-renderer reload or renderer-process loss as
a terminal boundary for User Terminal sessions. `AppRuntime` releases all
Project-owned PTYs when the renderer starts loading or is gone, so a reload
cannot leave an invisible shell alive after the renderer has lost its session
handle. The existing renderer lifecycle revisions still dispose a Start result
that arrives after panel teardown or Project switching.

The source Electron E2E starts a real PTY, reloads the renderer, and verifies
that writing through the old session ID fails before continuing through the
normal Thread/archive/restart coverage. Typecheck, lint, 137 tests, production
bundle, source E2E, macOS lifecycle E2E, and source smoke passed. The exact
source revision was rebuilt as unsigned macOS arm64 DMG/ZIP; packaged E2E,
packaged smoke, ZIP integrity, DMG checksum verification, native arm64
payload inspection, no-build-cache inspection, and
`npm audit --omit=dev --audit-level=high` (0 vulnerabilities) also passed.
Windows target-native runtime/installer/PTY and the user-deferred live
image-provider validation remain open Definition of Done items. The MVP Goal
is not marked `COMPLETED`.

## Latest Goal Ledger boundary checkpoint — keep evidence main-process-owned

The renderer-facing Goal dispatch contract now contains only start/edit/note,
verification-control, pause/resume/continue, and stop actions. Renderer IPC no
longer accepts `verify`, `complete`, `block`, or `checkpoint` payloads. The
main process retains those internal actions for real verification results,
completion evaluation, lifecycle safety blockers, and durable checkpoints, and
also rejects stale direct callers attempting to submit the restricted actions.

The local-services integration test submits forged checkpoint and blocker
actions, verifies both are rejected, and verifies the Goal remains in planning
with no blocker. The complete source gate passed typecheck, lint, 145 tests,
production bundle, source Electron smoke, source E2E, and macOS lifecycle E2E.
A fresh unsigned macOS arm64 DMG/ZIP was rebuilt after this change and the
packaged Preview/Terminal E2E, packaged smoke, ZIP/DMG integrity, and native
arm64 payload inspection passed. Windows target-native runtime/installer/PTY
and the user-deferred live image-provider validation remain open Definition of
Done items. The MVP Goal is not marked `COMPLETED`.

## Latest Plan Mode checkpoint — require explicit MCP read-only metadata

Plan Mode now resolves application-owned MCP tool names in the main-process
MCP service before the Pi adapter invokes a custom tool. A discovered MCP tool
is allowed for read-only inspection only when it explicitly declares
`readOnlyHint: true` and does not declare `destructiveHint: true`. Destructive,
unannotated, contradictory, and unknown custom names are denied by the
fail-closed policy. The renderer cannot provide or weaken this decision, and
the MCP invocation closure is not called for denied requests. The MCP panel
also distinguishes explicit read-only, mutating, and unavailable safety
metadata.

The MCP integration suite uses a real stdio server from the public MCP SDK and
verifies discovery, explicit read-only allowance, destructive denial,
unannotated-tool denial, unknown-tool denial, and absence of an approval prompt
for the allowed call. The complete source gate passed typecheck, lint, 144
tests, and the production Electron bundle. Source smoke, source Electron E2E,
and macOS lifecycle E2E passed. A fresh unsigned macOS arm64 DMG/ZIP then
passed packaged Preview/Terminal E2E, packaged smoke, ZIP integrity, DMG
checksum verification, and arm64 native payload inspection for the app,
better-sqlite3, and node-pty. Windows target-native runtime/installer/PTY and
the user-deferred live image-provider validation remain open Definition of Done
items. The MVP Goal is not marked `COMPLETED`.

## Latest Web Search boundary checkpoint — validate input and bound provider output

The main-process Web Search service now trims and validates every query before
calling the configured local provider: empty queries and queries over 1,000
characters are rejected with an actionable error. Provider result arrays are
bounded to eight entries, while untrusted titles and snippets/content are
bounded before they enter the Agent event stream and renderer state. The
provider path remains local-first and configurable; no ZoMi-operated search
backend is introduced.

The Web Search integration suite rejects invalid queries and uses a provider
fixture with 20 oversized records to verify the eight-result, 500-character
title, and 4,000-character snippet limits. The complete source gate passed
typecheck, lint, 146 tests, production bundle, source Electron smoke, source
E2E, and macOS lifecycle E2E. A fresh unsigned macOS arm64 DMG/ZIP was rebuilt
after this change; packaged Preview/Terminal E2E, packaged smoke, ZIP/DMG
integrity, and native arm64 payload inspection passed. Windows target-native
runtime/installer/PTY and the user-deferred live image-provider validation
remain open Definition of Done items. The MVP Goal is not marked
`COMPLETED`.

## Latest MCP output boundary checkpoint — bound untrusted tool results

MCP tool results are now bounded at the main-process adapter boundary before
they enter Pi's custom-tool result and transcript path. Normalized content is
limited to 32 items and 256,000 characters, each text item is limited to
32,000 characters, and structured details have a separate 64,000-character
serialized cap with recursive depth/item limits. Credential-shaped text is
redacted while the bounded result is constructed. The MCP call itself remains
real and failures are not replaced with fabricated content.

The real stdio MCP SDK fixture returns 80 oversized text items plus oversized
metadata. The integration test verifies the content/details bounds and that a
credential-shaped fixture value is absent from the Pi-facing result. The
targeted MCP suite passed 12 tests. The complete source gate passed typecheck,
lint, 147 tests, production bundle, source Electron smoke, source E2E, and
macOS lifecycle E2E. A fresh unsigned macOS arm64 DMG/ZIP was rebuilt after
this change; packaged Preview/Terminal E2E, packaged smoke, ZIP/DMG integrity,
and native arm64 payload inspection passed. Windows target-native
runtime/installer/PTY and the user-deferred live image-provider validation
remain open Definition of Done items. The MVP Goal is not marked
`COMPLETED`.

## Latest Pi auth lifecycle checkpoint — close stale authentication dialogs

Pi OAuth/device-code and other interactive auth prompts now have a typed
main-process lifecycle: `auth.prompt.requested` is paired with
`auth.prompt.resolved` for answer, cancellation, expiry, and application
shutdown. The renderer closes only the matching prompt and surfaces an
actionable retry message after expiry; secret/manual-code values remain cleared
before response handling. This keeps the UI recoverable when Pi or the app ends
an auth request without a second user click.

The local-services integration suite covers prompt registration-before-event,
answer, timeout, explicit cancellation, and shutdown resolution. Targeted
typecheck, lint, and the unit/local-services suites passed with 102 tests. The
full source gate passed typecheck, lint, 160 tests, production Electron bundle,
source smoke, source Electron E2E, and macOS lifecycle E2E. Native arm64
rebuild passed; a fresh unsigned macOS arm64 DMG/ZIP passed packaged
Preview/Terminal E2E, packaged smoke, ZIP/DMG integrity, app/better-sqlite3/
node-pty arm64 payload inspection, and `npm audit --omit=dev
--audit-level=high` (0 vulnerabilities). Windows target-native
runtime/installer/PTY and the user-deferred live image-provider validation
remain open Definition of Done items. The MVP Goal is not marked
`COMPLETED`.

## Latest Pi auth single-flight checkpoint — prevent duplicate login interactions

Pi authentication login attempts are now serialized at both UI and main-process
boundaries. The renderer disables duplicate sign-in clicks while a request is
active, and AppRuntime rejects a concurrent `auth:login` request before it can
enter Pi. The main-process guard is authoritative and is released in `finally`,
so a rejected duplicate cannot poison a later sign-in attempt. Existing prompt
answer, cancellation, expiry, shutdown, and OAuth authorization-info behavior
remain intact.

The local-services integration suite uses a real AppRuntime and a barrier around
the installed public Pi adapter to verify that a concurrent second login is
rejected while the first is active and that a later login succeeds. The latest
source gate passed typecheck, lint, 161 tests, production Electron build,
source smoke, source Electron E2E, and macOS lifecycle E2E. A fresh unsigned
macOS arm64 package then passed native rebuild, packaged Preview/Terminal E2E,
packaged smoke, ZIP integrity, DMG checksum verification, arm64 app/
better-sqlite3/node-pty payload inspection, and
`npm audit --omit=dev --audit-level=high` with 0 vulnerabilities. Windows
target-native runtime/installer/PTY and the user-deferred live image-provider
validation remain open Definition of Done items. The MVP Goal is not marked
`COMPLETED`.

## Latest renderer auth boundary checkpoint — ignore stale provider notifications

The renderer now tracks the provider for the user-started OAuth flow and only
accepts matching `auth.info` and `auth.prompt.requested` events while that flow
is in flight. This closes the late-notification UI race where an authorization
link or prompt from a settled Pi login could reappear in a later Settings
state. Main-process prompt ownership, redaction, credential single-flight, and
shutdown cancellation remain authoritative.

The change is covered by the existing source Electron Settings/auth path and
main-process auth lifecycle tests; typecheck and lint are rerun for this
checkpoint. Windows target-native runtime/installer/PTY and the user-deferred
live image-provider validation remain open Definition of Done items. The MVP
Goal is not marked `COMPLETED`.

## Latest Windows static artifact checkpoint — refresh current-source x64 package

The current source revision (including the Pi credential mutation and shutdown
race fixes) was assembled as a Windows x64 directory package and ZIP on the
macOS host with bundled Windows native prebuilds:
`npx electron-builder --win --x64 --dir --config.npmRebuild=false
--config.directories.output=dist/win-current-source`, followed by the matching
ZIP build. `afterPack` passed its Windows native payload guard. The resulting
`dist/win-current-source/win-unpacked/ZoMi.exe` is PE32+ x86-64, the ZIP passed
`unzip -tq`, and the archive contains the current app plus
`better-sqlite3/prebuilds/win32-x64.node`, `node-pty/prebuilds/win32-x64/pty.node`,
`winpty-agent.exe`, and ConPTY `OpenConsole.exe`.

The same macOS host cannot produce the NSIS installer: electron-builder's
bundled x86 `makensis` fails to spawn on macOS arm64 with `Unknown system error
-86`. This is a packaging-host limitation, not a silent fallback; the
target-native Windows workflow remains responsible for NSIS install,
launch/smoke, packaged Preview/Terminal E2E, and PTY runtime evidence. Windows
target-native runtime/installer/PTY and the user-deferred live image-provider
validation therefore remain open Definition of Done items. The MVP Goal is not
marked `COMPLETED`.

## Latest Pi credential mutation checkpoint — serialize Settings auth and shutdown

AppRuntime now serializes OAuth login, API-key save, and logout through one
main-process Pi credential mutation boundary. This prevents independent
renderer Settings/auth requests from interleaving provider state. Shutdown
marks the runtime closed, resolves pending auth prompts as cancelled before
waiting for the active credential operation, rejects prompts created after
shutdown begins, and disposes Pi only after that operation settles.

The local-services integration suite verifies concurrent OAuth/API-key/logout
rejection followed by successful later mutations, plus a real AppRuntime auth
prompt that is cancelled by disposal and does not leave Pi in flight. It also
verifies that a mutation queued after shutdown starts never enters Pi. The full
source gate passed typecheck, lint, 164 tests, production Electron build,
source smoke, source Electron E2E, and macOS lifecycle E2E. A fresh unsigned
macOS arm64 package passed native rebuild, packaged Preview/Terminal E2E,
packaged smoke, ZIP integrity, DMG checksum verification, arm64 app/
better-sqlite3/node-pty payload inspection, and
`npm audit --omit=dev --audit-level=high` with 0 vulnerabilities. Windows
target-native runtime/installer/PTY and the user-deferred live image-provider
validation remain open Definition of Done items. The MVP Goal is not marked
`COMPLETED`.

## Latest current-source release checkpoint — correlate auth flows and refresh artifacts

The renderer now correlates Pi OAuth/device-code notifications with a
non-secret flow ID generated for the exact login attempt, in addition to the
provider ID. `auth.info`, `auth.prompt.requested`, and `auth.prompt.resolved`
events from an old or settled flow cannot repopulate a later Settings dialog;
the main process remains authoritative for prompt ownership, redaction,
credential mutation serialization, and Pi execution. The source Electron E2E
dispatches an immediate duplicate `Start` event to cover renderer coalescing,
then covers the real `Start` → `Restart` state transition instead of waiting
for a second button that no longer exists.

The auth regression verifies two consecutive flows for the same provider keep
distinct IDs across info and prompt lifecycle events. The final source gates
passed typecheck, lint, 165 tests, production build, source Electron E2E,
macOS lifecycle E2E, and source smoke. A fresh unsigned macOS arm64 package
from this source passed native rebuild, packaged Preview/Terminal E2E,
packaged smoke, ZIP/DMG integrity, arm64 app/better-sqlite3/node-pty payload
inspection, and `npm audit --omit=dev --audit-level=high` with 0
vulnerabilities.

The same source also produced a Windows x64 directory package and ZIP. The
`afterPack` guard, PE32+ app/native payload checks, ZIP integrity, and required
archive-member checks passed. This is static delivery evidence only: Windows
target-native launch/install, Preview/Terminal E2E, and PTY behavior remain
open until the Windows runner path executes. Live image-provider validation is
also still open because it was explicitly deferred; no mock or fabricated
provider result replaces it. The MVP Goal is not marked `COMPLETED`.

## Latest clean-install verification checkpoint — preflight Electron before parallel gates

The standard verification path now runs a single-process `verify:electron`
preflight before Vitest or native rebuild work. This closes a real clean-install
race in which parallel test workers could all trigger Electron's first-time
binary extraction and fail while creating the same macOS app bundle directory.
The preflight loads the installed Electron package, verifies the executable
exists, and runs `--version`; it does not alter the application runtime.

The race was reproduced immediately after `npm ci` and then eliminated by the
new `test`/`rebuild:native` gate. On the cleaned dependency tree,
`npm test` passed all 165 tests and `npm run rebuild:native` completed for
Electron 43 arm64. The previous source and packaged Electron gates remain
valid; Windows target-native runtime/install/PTY and live image-provider
validation remain the disclosed open DoD items. The MVP Goal is not marked
`COMPLETED`.

## Latest clean-install and current-source packaging checkpoint — native runtime preflight

Clean installation now has two explicit, serial setup gates. `verify:electron`
loads the installed Electron package and runs its binary with `--version` before
parallel Vitest workers can trigger a first-time download/extraction race.
`prepare:native` restores and verifies executable permissions for the actual
macOS/Linux `node-pty` `spawn-helper`; this closes the real `posix_spawnp failed`
path observed after `electron-builder install-app-deps` reset the prebuild mode
to `0644`. Windows exits the helper preparation cleanly because it uses the
native ConPTY/WinPTY payload instead.

The failure was reproduced after `npm ci`, then the fixed clean path passed
`npm ci`, `npm run verify:electron`, `npm run rebuild:native`, and
`npm run build`: typecheck, lint, 165 tests, and the production Electron bundle
all passed. Source Electron E2E, macOS lifecycle E2E, source smoke, packaged
Preview/Terminal E2E, and packaged smoke also passed. The current unsigned
macOS arm64 DMG/ZIP passed ZIP/DMG integrity, arm64 app/better-sqlite3/node-pty
payload inspection, and `npm audit --omit=dev --audit-level=high` with 0
vulnerabilities.

The same source revision produced a refreshed Windows x64 directory package and
ZIP; the `afterPack` guard, PE32+ app/better-sqlite3/node-pty/winpty/ConPTY
checks, ZIP integrity, and required archive-member checks passed. The packaged
E2E scripts now also locate the documented `dist/win-current-source` and
`dist/win-release-ci` candidates. Windows target-native launch/install,
Preview/Terminal E2E, and PTY behavior remain unverified on this macOS host;
live image-provider inference remains explicitly deferred by the user. The MVP
Goal is not marked `COMPLETED`.

## Latest `/model` command checkpoint — synchronize model selection and Composer state

The application-layer `/model` command now resolves the installed Pi catalog
using `provider/model-id` first, then unique bare ids or unique model names;
ambiguous bare ids fail closed. After Pi accepts the change, ZoMi refreshes the
Thread snapshot and clears the Composer state belonging to the submitting
Thread, so asynchronous React refreshes cannot leave a stale `/model` command
visible while the persisted Thread and active Pi session use the new model.

The shared resolver unit test covers qualified, unique, and ambiguous
references. The source Electron E2E performs the real local model-selection
path with the installed Pi catalog and a temporary test credential solely to
pass Pi's local selection check; it sends no provider inference request. It
verifies the durable Thread provider/model pair, cleared Composer, and the
text-only image capability label. The current source passed typecheck, lint,
166 tests, production build, source Electron E2E, macOS lifecycle E2E, and
smoke. The macOS package and current-source Windows static artifacts are being
refreshed from this revision before release evidence is recorded. Windows
target-native runtime/installer/PTY and user-deferred live image-provider
validation remain open DoD items. The MVP Goal is not marked `COMPLETED`.

## Latest MCP configuration checkpoint — reject malformed environment names at save time

MCP stdio configuration now rejects empty, whitespace-containing,
separator-containing, control-character, and non-identifier environment names
before encrypting or persisting them. Explicit names must match the portable
`[A-Za-z_][A-Za-z0-9_]*` form for macOS and Windows; the child environment
builder applies the same filter again before the existing process-control
denylist. A real empty-key regression exposed and fixed a truthiness bug in the
first implementation, and the final validation uses an explicit
`undefined` check.

The shared environment tests and MCP integration tests passed (54 tests in the
affected unit/integration slice), including real stdio and Streamable HTTP
coverage. This is an input-boundary hardening change, not a mock or silent
fallback. Full source and same-source package gates are rerun after this
checkpoint. Windows target-native runtime/installer/PTY and user-deferred live
image-provider validation remain open DoD items. The MVP Goal is not marked
`COMPLETED`.

## Latest Composer recovery checkpoint — preserve failed `/compact` and `/plan` commands

Slash-command dispatch now clears the Composer only after the privileged
operation succeeds. A rejected Pi compaction (for example, the real
`session too small` result from a fresh short session) or a failed Plan Mode
IPC call therefore leaves the original command available for correction and
retry, matching the existing failed `/model` and `@file` behavior. Successful
operations still clear the command and update the visible state.

The source Electron E2E now exercises the real short-session `/compact`
failure path and asserts that the Composer retains `/compact`. The focused
typecheck, lint, 39 core tests, source Electron E2E, full 168-test source
build gate, refreshed unsigned macOS arm64 DMG/ZIP build, packaged Preview/
Terminal E2E, and packaged smoke all passed. The current macOS package's
Mach-O/native payload, ZIP/DMG integrity, and high-severity dependency audit
also passed. Windows target-native runtime/installer/PTY evidence and the
user-deferred live image-provider run remain open DoD items; no mock replaces
either gap, and the MVP Goal is not marked `COMPLETED`.

The same source also produced
`dist/win-current-source-20260813/ZoMi-0.1.0-win.zip`; its PE32+ x64
executable, better-sqlite3/node-pty/WinPTY/ConPTY payload, `app.asar`,
native-build-directory guard, and ZIP integrity check passed. The output uses
a timestamped directory because the existing generated output was left intact
rather than destructively removed. This remains static Windows evidence only:
target-native launch/install, Preview/Terminal E2E, and PTY behavior still
require a Windows runner.

## Latest MCP form checkpoint — preserve values and reject invalid lines before IPC

The MCP form now uses a shared environment parser instead of silently dropping
malformed lines. It preserves additional `=` characters in values, ignores
blank lines, reports the offending line for malformed `KEY=VALUE` input, and
rejects non-portable or process-control names before sending the configuration
to the main process. Failed saves retain the user's environment text so it can
be corrected; successful saves clear it. The parser reuses the same portable
name and process-control predicates enforced again by the main-process child
environment boundary.

Evidence: typecheck, lint, 170 unit/integration tests, production Electron
build, source Electron E2E, refreshed macOS arm64 DMG/ZIP packaging, packaged
Preview/Terminal E2E, and packaged five-second smoke all passed. The current
macOS package remains local-first and unsigned; Windows target-native
launch/install/PTY and live image-provider validation remain open by scope and
are not represented by mocks or this static package evidence. The MVP Goal is
not marked `COMPLETED`. Source Electron E2E also exercises the malformed-line
error and verifies that the environment input remains available for correction
before a valid value containing an additional `=` is saved.

## Latest inherited credential boundary checkpoint — cover provider `*_KEY` aliases

The shared inherited-environment filter now rejects standalone `KEY` tokens in
addition to `API_KEY`, `TOKEN`, `SECRET`, and the existing credential patterns.
This closes the common `OPENAI_KEY`/`DEEPSEEK_KEY` alias path for both Pi bash
and User Terminal child processes while preserving ordinary runtime variables
and the explicit, separately scoped MCP environment path. Regression coverage
asserts both aliases never cross the child-process boundary.

Evidence: typecheck, lint, 170 unit/integration tests, production Electron
build, source Electron E2E, lifecycle E2E, refreshed macOS arm64 DMG/ZIP
packaging, packaged Preview/Terminal E2E, packaged five-second smoke,
macOS native payload checks, ZIP/DMG integrity checks, and `npm audit
--omit=dev --audit-level=high` all passed after this change. The refreshed
current-source Windows x64 static ZIP at
`dist/win-credential-boundary-20260813/ZoMi-0.1.0-win.zip` also passed static
PE/native payload, archive, and no-build-artifact checks; Windows target-native
runtime/installer/PTY and the user-deferred live image-provider validation
remain open and are not replaced by this static security evidence. No
credential is printed or stored in test fixtures. The MVP Goal is not marked
`COMPLETED`.

## Latest Codex-language UI checkpoint — current-source macOS surface review

The current source renderer was captured at a stable 1440×900 macOS Electron
viewport across first-run, an active Project/Thread, Settings, and the empty
Goal panel. The accepted captures are in
`dist/ui-audit-current-20260813/01-first-run.png` through
`04-goal-empty.png`. They confirm the intended conversation-first hierarchy:
compact Project/Thread navigation, a dominant central conversation/Composer,
and a contextual right rail for Preview, Diff, Files, Terminal, Goal, MCP, and
Settings. No new visual defect requiring a code change was found in this pass;
the screenshots are evidence for layout language only, not a claim of full
accessibility compliance or the blocked in-app-browser `file://` audit path.

The source Electron E2E and macOS lifecycle E2E were rerun after the source
build and both passed. Windows native visual/runtime validation and the
user-deferred live image-provider validation remain open; the MVP Goal is not
marked `COMPLETED`.

## Latest child-process boundary checkpoint — block inherited startup injection

The shared inherited-environment policy now removes interpreter/module,
dynamic-loader, and shell-startup controls in addition to credential-shaped
variables. The same boundary covers User Terminal, Pi's public bash tool,
Goal Verification, and Git child processes; MCP retains explicit configured
credentials and ordinary runtime values but applies the shared process-control
denylist to both inherited and configured names. This prevents environment
values such as `NODE_OPTIONS`, `PYTHONPATH`, `LD_PRELOAD`,
`DYLD_INSERT_LIBRARIES`, and `BASH_ENV` from changing child startup before the
requested local operation.

Evidence: focused environment, Terminal PTY, and MCP integration coverage
passed (62 tests in the affected slice); the full source gate passed
typecheck, lint, 170 tests, production Electron build, source Electron E2E,
and macOS lifecycle E2E. A fresh unsigned macOS arm64 package then passed
native rebuild, packaged Preview/Terminal E2E, packaged five-second smoke,
ZIP/DMG integrity, arm64 native payload inspection, and
`npm audit --omit=dev --audit-level=high` with 0 vulnerabilities. Source
smoke also stayed alive for five seconds. A current-source Windows x64 static
ZIP was also assembled at `dist/win-process-boundary-20260813/ZoMi-0.1.0-win.zip`
and passed PE/native payload, archive, and no-build-artifact checks; Windows
target-native launch, installer, Preview/Terminal E2E, and PTY behavior remain
unverified. The user-deferred live image-provider validation remains open, and
the MVP Goal is not marked `COMPLETED`.

## Latest Pi SDK stability checkpoint — stay on the current public release

The Pi dependency was rechecked against the npm registry and the installed
package on 2026-08-13. `npm view @earendil-works/pi-coding-agent version
dist-tags --json` reports `latest: 0.84.1`; `npm ls --depth=0`, `package.json`,
and `package-lock.json` all resolve to the same `0.84.1` release. The local
package's SDK documentation, declarations, and source were inspected for the
surfaces used by `packages/pi-adapter`: `createAgentSession`,
`SessionManager`, `SettingsManager`, `DefaultResourceLoader`,
`createBashToolDefinition`, `defineTool`, `ExtensionAPI`,
`AgentSession.subscribe`, `agent_settled`, `compact`, `steer`, and streaming
prompt options. The adapter remains on those public exports and does not fork,
copy, patch, or parse Pi's CLI output.

This is a dependency/API consistency checkpoint, so no speculative upgrade was
introduced. The source and packaged gates already passed on this same
dependency revision: typecheck, lint, 170 tests, production Electron build,
source and packaged Electron E2E, macOS lifecycle/smoke, arm64 package
integrity/native checks, and high-severity dependency audit. Windows
target-native runtime/installer/PTY and the user-deferred live image-provider
validation remain open DoD evidence items; the MVP Goal is not marked
`COMPLETED`.

## Latest credentialed text-provider checkpoint — real DeepSeek stream

The isolated credentialed provider harness was run against the actual local
Electron app with the user-owned DeepSeek credential supplied through hidden
stdin. Pi selected `deepseek-v4-flash`, the Composer submitted a real text
prompt, and the renderer received a completed assistant stream. This confirms
the local-first provider path beyond catalog/model-selection checks: the
request reached DeepSeek directly through Pi, with no ZoMi-operated model
proxy or conversation backend.

The harness used temporary Electron user data, a temporary Pi agent directory,
and a temporary Project; it removed the provider auth in its `finally` cleanup,
closed Electron, and left no ZoMi provider-E2E process or temporary directory.
The credential and provider response were not printed, persisted in fixtures,
or added to the repository. This run intentionally did not attach an image;
live image-provider validation remains deferred by the user. Windows
target-native runtime/installer/PTY evidence also remains open, so the MVP
Goal is not marked `COMPLETED`.

The same isolated harness was then run with an explicit `read` request and its
optional structured-tool assertion enabled. The live provider request produced
and completed a real `read` tool card in the renderer before the assistant
stream completed. This closes the live text-provider evidence for a structured
read-only Pi tool without claiming image support or mutating the fixture.

The current source was then packaged again with
`CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:mac`. Native rebuild, typecheck,
lint, 170 tests, production bundle, packaged Preview/Terminal E2E, packaged
five-second smoke, ZIP integrity, DMG checksum verification, arm64 Mach-O
payload inspection, no native build/cache directories, and
`npm audit --omit=dev --audit-level=high` (0 vulnerabilities) all passed after
the harness change. The packaged app remains unsigned and macOS-only evidence;
Windows target-native runtime/installer/PTY and the user-deferred live
image-provider validation remain open DoD items.

## Latest cross-platform delivery checkpoint — target-native CI path audited

The prepared `.github/workflows/verify.yml` was re-audited against the current
scripts and packaging hooks. Its macOS/Windows matrix installs from the
lockfile, rebuilds native dependencies on the target runner, runs the shared
source gates, builds a target-native directory, and on Windows additionally
builds the NSIS/ZIP release, installs the NSIS app into a temporary directory,
runs packaged Preview/Terminal E2E against the installed executable, verifies
the uninstaller, and cleans up the user data. The `afterPack` Windows native
payload guard and the packaged binary override used by the installed-app E2E
were also checked against their current paths.

This confirms the repository has a concrete target-native verification path;
it is not evidence that Windows execution occurred on this macOS host. Windows
runtime/installer/PTY evidence and the user-deferred live image-provider run
remain open DoD items. No backend, fake provider, or permanent mock is used to
cover either gap.

The audit also fixed two workflow lifecycle hazards: the installed-app smoke
process is now terminated before Playwright launches the same Electron binary,
avoiding a single-instance collision, and `ZOMI_PACKAGED_BINARY` is removed
after the installed-app E2E/uninstall block so the later artifact smoke cannot
point at a deleted install directory.

## Latest child-process boundary checkpoint — block Git redirection hooks

The shared inherited-environment policy now also removes Git workspace,
configuration, index, transport, askpass, pager/editor, and external-command
controls. This prevents `GIT_DIR`, `GIT_WORK_TREE`, `GIT_CONFIG_*`,
`GIT_SSH_COMMAND`, `GIT_ASKPASS`, `SSH_ASKPASS`, and related `GIT_*` controls
from redirecting Git service operations or invoking a user-controlled helper
inside Pi bash, Goal Verification, User Terminal, or Git itself. Ordinary
`GIT_AUTHOR_*` and `GIT_COMMITTER_*` name/email/date metadata remains available
for an explicit local commit.

Evidence: the focused environment/MCP/Git/Verification/Terminal slice passed
71 tests; the full source suite passed 172 tests, typecheck, lint, production
bundle, source Electron E2E, macOS lifecycle E2E, and source smoke. The exact
revision was then packaged for macOS at `dist/ZoMi-0.1.0-arm64.dmg` and
`dist/ZoMi-0.1.0-arm64-mac.zip`; packaged Preview/Terminal E2E, packaged smoke,
ZIP/DMG integrity, arm64 native payload inspection, no-build-artifact checks,
and the high-severity production dependency audit (0 vulnerabilities) passed.
The current-source Windows static ZIP at
`dist/win-git-env-20260813/ZoMi-0.1.0-win.zip` also passed archive, PE/native
payload, and no-build-artifact checks. Windows target-native
runtime/installer/PTY and the user-deferred live image-provider validation
remain open DoD items; the MVP Goal is not marked `COMPLETED`.

## Latest authentication recovery checkpoint — clear secret inputs on every outcome

The Settings provider and Web Search secret fields intentionally clear their
native password inputs after both successful and failed save attempts. A
failed mutation keeps the existing stored credential unchanged through Pi
adapter rollback (or encrypted local-store rollback), emits a redacted error,
and leaves the controls available for a fresh retry; it never leaves the
submitted secret in the renderer DOM. This is intentionally stricter than
ordinary Composer text, whose failed submission is restored for user editing.

Evidence: the Pi adapter regressions cover failed API-key login, post-persist
failure, Pi-owned credential replacement, and local overlay cleanup rollback;
the AppRuntime regressions cover auth single-flight recovery and later retry.
The real DeepSeek provider harness also completed text inference and a
structured `read` tool card through the local Electron app without recording
the credential. No source behavior change was needed for this checkpoint;
the existing UI and service boundaries match the security decision recorded in
`docs/DECISIONS.md`. Windows target-native runtime/installer/PTY and the
user-deferred live image-provider validation remain open DoD items.

## Latest development-start checkpoint — Electron dev loop starts cleanly

The current source was started with `npm run dev`. Electron Vite built the
main process and preload, started the renderer development server at the local
Vite endpoint, and launched the Electron app successfully. The process was
then stopped intentionally after the startup evidence was collected; the
existing source E2E, lifecycle E2E, and smoke checks remain the runtime
regression evidence. This closes the direct development-start check without
claiming Windows execution or live image-provider support.

## Latest source acceptance checkpoint — current macOS gates remain green

After the development-start checkpoint, the current source passed `npm test`
(8 files, 172 tests), `npm run typecheck`, `npm run lint`, `npm run e2e`,
`npm run e2e:lifecycle`, `npm run smoke`, and the complete `npm run build`.
The Electron E2E again covered the secure bridge, Project/Thread and Pi
context persistence, Goal restart safety, and session resume; the lifecycle
check covered macOS close/activate; smoke kept the Electron process alive for
five seconds. The production bundle was regenerated successfully.

The acceptance review still keeps two items explicitly open rather than
overstating them: target-native Windows runtime/installer/PTY execution, and
live image-provider validation, both deferred or unavailable in this macOS
workspace. Live third-party Web Search provider execution likewise remains an
opt-in credentialed check; the production path is implemented and covered by
provider mapping/error tests plus real Pi custom-tool registration/execution
through the user-owned adapter seam. No ZoMi backend, permanent mock, or
silent fallback covers any of these open evidence items, so the MVP Goal is
not marked `COMPLETED`.

Final artifact/security recheck for this checkpoint also passed: the current
macOS arm64 DMG/ZIP and current-source Windows static ZIP are present and
archive-valid, `npm audit --omit=dev --audit-level=high` reports zero
vulnerabilities, and the repository scan found no committed `sk-...` secret
pattern outside generated dependency/artifact directories. These checks are
packaging and source evidence only; they do not upgrade the Windows static
package into target-native runtime evidence.

The current macOS arm64 packaged app was then exercised again with
`npm run e2e:packaged` and `npm run smoke:packaged`. Packaged E2E loaded a real
HTTP Preview and started a real Project-owned Terminal with command output;
packaged smoke kept `dist/mac-arm64/ZoMi.app/Contents/MacOS/ZoMi` alive for
five seconds. Electron emitted only the known bounded GPU/network-service
restart diagnostics before the smoke process completed successfully.

## Latest MCP recovery checkpoint — failed replacement preserves live tools

MCP reconnects now build and validate a replacement transport, complete the
MCP handshake, and discover tools before closing the previous connection. A
bad command, expired encrypted value, malformed URL, or transport failure
therefore reports a redacted retryable error without taking already-open Pi
sessions' working MCP tools offline. The failed attempt's status remains
visible in the active Project's Settings view. Cleanup also preserves the
original pre-Client failure instead of replacing a secure-storage/configuration
error with a secondary cleanup `TypeError`.

Evidence: the focused MCP integration suite passed 17 tests, including secure
storage failure before Client creation and a real stdio echo server whose
replacement fails while the original connection continues to execute a tool.
The refreshed full source suite passed 8 files / 174 tests, typecheck, lint,
production build, source Electron E2E, macOS lifecycle E2E, and source smoke.
The same source was packaged into `dist/ZoMi-0.1.0-arm64.dmg` and
`dist/ZoMi-0.1.0-arm64-mac.zip`; packaged Preview/Terminal E2E, packaged
five-second smoke, and ZIP integrity passed. Windows target-native
runtime/installer/PTY execution and the user-deferred live image-provider
validation remain open DoD evidence items; the MVP Goal is not marked
`COMPLETED`.

## Latest Pi model recovery checkpoint — persisted selection follows a concrete fallback

The Pi adapter now carries Pi 0.84.1's public `modelFallbackMessage` into the
typed Thread context. Settings exposes the warning and the concrete active
provider/model when one exists. `AppRuntime` reconciles a Thread's persisted
model only when Pi reports a real fallback, so a saved catalog entry that
expired after a Pi/catalog change cannot leave Thread metadata pointing at a
different live model. Pi's `unknown/unknown` no-model sentinel is filtered and
is never written as a usable model; when no authenticated fallback exists, the
warning remains visible and the user can repair provider/auth configuration.

The regression fixture uses Pi's public `ModelRuntime.registerProvider()` and
`setRuntimeApiKey()` APIs. It verifies: an expired saved selection produces a
warning, a real authenticated fallback is persisted, a closed/reopened session
restores that fallback without repeating the warning, and a no-model session
does not fabricate an active model.

Evidence from this milestone:

- focused Pi adapter + local-runtime recovery slice: 95 tests passed;
- full source suite: 8 files / 176 tests passed;
- `npm run typecheck`, `npm run lint`, `npm run build` passed;
- source Electron E2E, macOS lifecycle E2E, and source five-second smoke passed;
- rebuilt `dist/ZoMi-0.1.0-arm64.dmg` and
  `dist/ZoMi-0.1.0-arm64-mac.zip` passed packaged Preview/Terminal E2E,
  packaged smoke, and ZIP integrity (`unzip -tq`).

The acceptance review remains honest: target-native Windows runtime,
installer, and PTY evidence is not claimed on this macOS host, and the live
image-provider run remains deferred by the user. Live third-party Web Search
execution is still an opt-in credentialed check. No ZoMi backend, permanent
mock, guessed model, or swallowed Pi warning covers these open items; the MVP
Goal is not marked `COMPLETED`.

## Latest manual compaction checkpoint — prove the success path through Pi

The Pi adapter now has a deterministic integration regression for successful
manual compaction in addition to the existing real threshold auto-compaction
and short-session failure checks. The test registers a temporary
OpenAI-compatible model through Pi's public `ModelRuntime`, selects it through
the public `AgentSession` API, sends a real prompt through Pi, then invokes
the adapter's real `compact()` method. A test-only in-memory SSE fetch seam
supplies the provider responses; production behavior and the Pi ownership
boundary are unchanged.

The regression asserts the actual normalized lifecycle:

- `agent.compaction.started` with `reason: "manual"`;
- `agent.compaction.completed` with `reason: "manual"`, `aborted: false`, and
  no error message;
- one prompt request plus one provider summarization request;
- cleanup restores the fetch seam and disposes the Pi session.

Evidence from this milestone:

- focused Pi adapter suite: 25 tests passed;
- full source suite: 8 files / 177 tests passed;
- typecheck, lint, `npm run build`, source Electron E2E, macOS lifecycle E2E,
  and source five-second smoke passed;
- current macOS arm64 package passed packaged Preview/Terminal E2E and
  packaged five-second smoke; ZIP integrity passed;
- production dependency audit remains at 0 high-severity vulnerabilities.

This closes the local evidence gap for the manual compaction success path,
but does not alter the disclosed acceptance review: Windows target-native
runtime/installer/PTY execution is not claimed from this macOS host, and live
image-provider inference remains deferred by the user. Live third-party Web
Search remains an opt-in credentialed check. The MVP Goal is not marked
`COMPLETED`.

## Latest Thread recovery consistency checkpoint — explicit model recovery clears stale UI state

After a saved Pi model falls out of the current catalog, the main process now
keeps four recovery surfaces aligned: Pi's live session model, the SQLite
Thread selection, the Composer selector, and the Settings fallback warning.
`PiAdapter.setModel()` clears the one-shot warning only after Pi accepts an
explicit replacement. Renderer `/model` and selector changes update the same
context immediately. Opening a Thread fetches a fresh typed app snapshot after
the Pi context response, guarded by the active Thread and history request
generation, so the Composer cannot keep displaying the stale pre-fallback
selection after the main process reconciles it.

The regression coverage includes a real Pi SDK model fallback, persistence to a
concrete authenticated fallback, session close/reopen, no-model sentinel
filtering, and explicit replacement clearing the warning/active model state.

Evidence from this milestone:

- focused Pi adapter + local runtime recovery slice: 97 tests passed;
- full source suite: 8 files / 178 tests passed;
- typecheck, lint, production build, source Electron E2E, macOS lifecycle
  E2E, and source five-second smoke passed;
- rebuilt macOS arm64 DMG/ZIP passed packaged Preview/Terminal E2E, packaged
  smoke, and ZIP integrity;
- no new credentials, backend, mock agent, or private Pi API was introduced.

Open DoD items remain explicitly disclosed: Windows target-native
runtime/installer/PTY evidence is not claimed from this macOS host, live
image-provider inference is deferred by the user, and live third-party Web
Search execution remains opt-in with a user-owned key. The MVP Goal is not
marked `COMPLETED`.

## Latest Pi session-resume checkpoint — auth loss follows Pi's public fallback path

The adapter no longer passes a persisted Thread model as an explicit
`createAgentSession({ model })` override when it matches the model recorded in
the Pi conversation. That distinction matters: Pi 0.84.1 treats the parameter
as an explicit selection, while its public session restoration path checks
saved-model authentication and returns a fallback warning. New/empty sessions
still receive the Thread/default model as their explicit initial selection.
When ZoMi has already reconciled a Thread to a different authenticated
fallback, that concrete selection is explicitly restored so the reconciliation
survives another restart.

The regression creates two real public Pi custom providers with no embedded
credential, enables both through Pi's runtime API, persists a session using
the first model, removes only that provider's runtime key, and reopens the
same session. It verifies Pi chooses the still-authenticated second model,
returns the saved provider/model warning, and makes one real provider request
only in the initial prompt. This proves conversation continuity and
auth-aware fallback without a live external credential or a ZoMi-side model
resolver.

Evidence from this milestone:

- focused Pi adapter suite: 27 tests passed;
- full source suite: 8 files / 179 tests passed;
- typecheck, lint, `npm run build`, source Electron E2E, macOS lifecycle E2E,
  and source five-second smoke passed;
- rebuilt `dist/ZoMi-0.1.0-arm64.dmg` and
  `dist/ZoMi-0.1.0-arm64-mac.zip` passed packaged Preview/Terminal E2E,
  packaged smoke, and ZIP integrity;
- no private Pi API, backend, mock agent, or credential was added.

Windows target-native runtime/installer/PTY evidence remains unavailable on
this macOS host and image-provider inference remains explicitly deferred by
the user. Live third-party Web Search remains an opt-in credentialed check.
The MVP Goal is not marked `COMPLETED`.

## Latest Pi resource integration checkpoint — AGENTS and Skills reach provider requests

The Pi resource integration now has request-level evidence in addition to
resource discovery and Settings display. The regression creates a project
`AGENTS.md` and a project `.pi/skills/demo/SKILL.md`, opens a real Pi session
through the installed public SDK, and sends one prompt through an in-memory
OpenAI-compatible SSE provider. The provider request contains the project
`AGENTS.md` instruction in the system/developer message. It also contains the
full Skill body after the public `/skill:demo` expansion path, including the
Skill's sentinel instruction in the user content. This matches Pi 0.84.1's
progressive-disclosure contract: Skill metadata is available in the system
prompt, while the full file is loaded on demand.

Evidence from this milestone:

- focused Pi adapter suite: 28 tests passed;
- full source suite: 8 files / 180 tests passed;
- `npm run typecheck`, `npm run lint`, `npm run build`, source Electron E2E,
  macOS lifecycle E2E, and source five-second smoke passed;
- the current macOS arm64 packaged app passed real HTTP Preview + Terminal
  E2E and five-second packaged smoke; ZIP integrity passed;
- `npm audit --omit=dev --audit-level=high` reported 0 vulnerabilities,
  `npm ci --dry-run` passed, and the repository secret-pattern scan found no
  credential-shaped `sk-...` value outside generated dependency/artifact
  directories.

The added regression is test-only, so the packaged production bundle remains
the same source-verified macOS arm64 build dated 2026-08-13 12:37; packaged
gates were rerun against that unchanged production payload. No ZoMi backend,
mock agent, private Pi API, or credential was introduced. Windows
target-native runtime/installer/PTY evidence and the user-deferred live
image-provider validation remain open Definition of Done items. Live
third-party Web Search remains an opt-in credentialed check. The MVP Goal is
not marked `COMPLETED`.

## Latest real Pi tool and Goal loop checkpoint — provider-driven workspace change reaches completion

The local integration evidence now covers the full provider-driven coding
path, not only tool registration or permission probes. A test-only
OpenAI-compatible SSE provider first requests Pi's built-in `write` tool. The
installed Pi session routes that call through ZoMi's public `tool_call`
permission boundary and writes a real file in a temporary Project. The next
provider request contains the actual Pi tool result. A second regression runs
the same public loop through `read`, `grep`, and `edit`, proving that search
and precise mutation also happen in the workspace rather than in a fake
renderer card.

The AppRuntime regression then drives a durable Goal through the same real Pi
session: Goal state enters execution, the provider-requested `write`
completion records a bounded workspace-relative `filesTouched` checkpoint
and progress revision, Pi settle moves the Goal into `verifying`, and a real
main-process verification command satisfies the required criterion and
completes the Goal. No Goal status, tool result, or completion evidence is
forged by the test.

Evidence from this milestone:

- focused Pi adapter suite: 30 tests passed, including provider-driven
  `write` and `read`/`grep`/`edit` loops;
- focused local-services Goal regression passed;
- full source suite: 8 files / 182 tests passed;
- `npm run typecheck`, `npm run lint`, and `npm test` passed;
- all provider responses used an in-memory test transport with temporary
  workspaces; no external credential, backend, permanent mock agent, or
  private Pi API was introduced.

The source Electron and packaged gates are being rerun from this checkpoint.
Windows target-native runtime/installer/PTY evidence and the user-deferred
live image-provider validation remain open Definition of Done items. Live
third-party Web Search remains an opt-in credentialed check. The MVP Goal is
not marked `COMPLETED`.

## Latest macOS source and packaging gate — 2026-08-13 18:49 Asia/Shanghai

The current source tree passed `npm run build` with Electron 43.3.0 runtime
preflight, native preparation, typecheck, lint, all 8 Vitest files / 187
tests, and the production Electron bundle. The generated bundle sizes were
216.86 kB for main, 5.94 kB for preload, and 2,627.41 kB for the renderer.

The real macOS runtime gates then passed sequentially through the user-facing
wrappers `npm run e2e`, `npm run e2e:lifecycle`, and `npm run smoke` (each now
invokes the same `node --import tsx` entry point). The source E2E covered the secure bridge,
invalid-payload rejection/non-mutation, Project/Thread and Pi context
persistence, Goal restart safety, and session resume; lifecycle covered
close/activate window recreation; source smoke kept Electron alive for five
seconds.

`CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:dir` rebuilt the unsigned
macOS arm64 directory package from the current source after native rebuild and
the same 187-test production build. The current
`dist/mac-arm64/ZoMi.app` contains an arm64 Mach-O executable and no packaged
native build directories. Packaged E2E loaded a real HTTP Preview and started
a real Project-owned node-pty Terminal with command output; packaged smoke
kept the rebuilt app alive for five seconds. Only the known bounded Electron
GPU/network-service restart diagnostics appeared during headless smoke.

This checkpoint improves macOS evidence but does not close the two explicitly
deferred DoD items: target-native Windows runtime/installer/PTY execution and
live image-provider validation. The production Web Search path remains
optional and user-credentialed. No ZoMi backend, mock agent, private Pi API,
CLI-output parser, permanent stub, or swallowed core error was introduced;
the MVP Goal remains not marked `COMPLETED`.

## Latest Goal Verification workspace-boundary checkpoint — 2026-08-13 21:01 Asia/Shanghai

`VerificationService` now validates the active Project root both before
spawning a permission-approved verification command and after the child exits.
If the root disappears or is replaced by a symlink/junction while the command
runs, the service records a stable failed result and never treats the child
exit code as passing Goal evidence. Ordinary files created by a test/build do
not trigger this guard; only the canonical Project root identity is checked.

Evidence: the focused VerificationService integration suite passed 6/6,
including a forced post-process validator failure. The current full source
gate passed 8 Vitest files / 188 tests, typecheck, lint, Electron 43.3.0
preflight, native preparation, and the production bundle (`out/main/index.js`
218.50 kB). User-facing `npm run e2e` and `npm run smoke` passed against the
updated source. `CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:dir` rebuilt
the current unsigned macOS arm64 app; packaged Preview/Terminal E2E and the
direct packaged five-second smoke passed, with only the known bounded
Electron GPU/network-service restart diagnostics during headless smoke.

The two external DoD gaps remain explicit: Windows target-native runtime,
NSIS install/uninstall, and PTY evidence still require a Windows runner; live
image-provider inference remains deferred by the user. A fresh Windows x64
directory rebuild was attempted through both the local `npx` and installed
electron-builder entry points but produced no output or artifact before the
host command was terminated; existing Windows static artifacts are therefore
not relabeled as current-source evidence. The target-native CI workflow remains
the valid Windows path. The MVP Goal remains not marked `COMPLETED`.

## Latest macOS distribution checkpoint — 2026-08-13 21:29 Asia/Shanghai

The current source was packaged through `CSC_IDENTITY_AUTO_DISCOVERY=false
npm run dist:mac` as unsigned macOS arm64 DMG and ZIP artifacts. The packaging
preflight again passed typecheck, lint, Electron/native preparation, all 188
tests, and the production bundle (`out/main/index.js` 218.50 kB).
`unzip -tq dist/ZoMi-0.1.0-arm64-mac.zip` reported no errors. Packaged E2E
and `npm run smoke:packaged` were rerun against the freshly produced app
directory; real HTTP Preview, real PTY Terminal output, and five-second app
survival all passed. Headless smoke emitted only the known bounded Electron
GPU/network-service restart diagnostics.

This strengthens the macOS release evidence but does not close the two open
DoD boundaries recorded above: target-native Windows runtime/installer/PTY
execution and user-deferred live image-provider inference. The MVP Goal
remains not marked `COMPLETED`.

## Latest Goal workspace-boundary application checkpoint — 2026-08-13 21:40 Asia/Shanghai

The workspace-change defense now has an application-layer integration
regression in addition to the service-level validator test. The test feeds a
structured `failureReason: workspace-changed` result through `AppRuntime` and
asserts that the durable Goal Ledger enters `blocked`, records the active
Project identity evidence, and requires re-selecting the Project before an
explicit resume. This prevents a stale Pi session from receiving an automatic
repair prompt after verification loses workspace identity.

Evidence: the focused VerificationService/AppRuntime slice passed 80/80; the
full source gate passed 8 Vitest files / 189 tests, typecheck, lint,
Electron/native preflight, and the production bundle (`out/main/index.js`
218.50 kB). This change adds test coverage only on top of the already packaged
runtime path, so the 21:29 macOS DMG/ZIP, packaged Preview/Terminal E2E, and
packaged smoke evidence remains applicable. The Windows target-native and
user-deferred live image-provider DoD boundaries remain open; the MVP Goal is
not marked `COMPLETED`.

## Latest Windows current-source packaging checkpoint — 2026-08-13 21:56 Asia/Shanghai

The current `out` bundle was assembled into
`dist/win-current-source-continued` with the cached Electron 43.3.0 Windows
x64 runtime. The `afterPack` guard passed, and static inspection found a
PE32+ x64 `ZoMi.exe`, the Windows x64 `better-sqlite3` prebuild, node-pty
`pty.node`, `winpty-agent.exe`, and ConPTY `OpenConsole.exe`; no packaged host
native `build`/Debug/Release directory was present. The generated
`dist/win-current-source-continued/ZoMi-0.1.0-win.zip` passed `unzip -tq`.

This is current-source Windows artifact evidence only. The same packaging
attempt could not create the NSIS installer on this Apple Silicon host:
electron-builder's cached x86_64 macOS `makensis` returned `spawn Unknown
system error -86`. No Rosetta/Wine/emulation workaround was introduced, and
the Windows executable was not launched or treated as runtime evidence. The
affected DoD scope is criterion 3's Windows target-native runtime/installer/
PTY verification; the prepared Windows CI workflow remains the smallest
valid unblocker. The user-deferred live image-provider criterion also remains
open, and the MVP Goal is not marked `COMPLETED`.

## Latest current-bundle lifecycle checkpoint — 2026-08-13 21:58 Asia/Shanghai

After the current-source Windows artifact assembly, `npm run e2e:lifecycle`
rebuilt the current Electron bundle and passed the macOS close/activate
scenario: an executing Goal is paused safely and the main window is recreated
on activation without unattended resume. This complements the already green
189-test build, source E2E/smoke, and packaged macOS evidence. No Windows
runtime or image-provider inference is inferred from this macOS lifecycle
result; both remain explicitly open DoD evidence items.

## Latest macOS Codex-language visual audit — 2026-08-13

The current macOS screenshots under `dist/ui-audit-current-20260813/` were
inspected after the usage/context and Settings updates. The conversation
remains the dominant surface, with a graphite/light hierarchy, left
Project/Thread navigation, bottom Composer, and a narrow right Context Rail
for Preview, Diff, Files, Terminal, Goal, and MCP. Settings remains a real
scrollable panel with the persisted local-first configuration sections; the
Composer exposes the actual text/image capability state rather than implying
that an unavailable image model is ready.

This is visual QA evidence for the macOS surface, not Windows runtime or live
image-provider evidence. No UI mock, fake agent state, or backend dependency
was added.

The current runtime gates were revalidated after this audit: the full
`npm run build` passed with 8 Vitest files / 187 tests, typecheck, lint,
Electron/native preparation, and the production bundle (`out/main/index.js`
216.86 kB). The source Electron E2E, macOS lifecycle E2E, and source smoke
passed when launched with the host macOS runtime; the packaged Preview/Terminal
E2E and packaged five-second smoke passed against the current arm64 app. The
default managed shell separately rejected `tsx`'s temporary IPC pipe and the
Electron GUI preflight with `EPERM`/`SIGABRT`; those were environment failures,
not accepted as product evidence, and the same gates were rerun successfully
with host process/IPC access. The one-shot npm scripts now use Node's
`--import tsx` hook, so they no longer create that unnecessary temporary IPC
server; the final host build after this tooling change passed all 187 tests and
the production bundle again. Electron preflight diagnostics now preserve a
child termination signal as well as its exit status; the restricted shell
reports `code null; signal SIGABRT`, while the host build's unchanged success
path remains `Electron runtime ready: v43.3.0`.

## Current source/docs audit checkpoint — 2026-08-13

The Settings surface was rechecked against the product specification. It now
has explicit Appearance, Permissions, Providers & Auth, Pi Models, Pi Context,
Project Context, MCP, Web Search, General/Local Data, Advanced/About, and
Security sections. The README now documents the persisted bounded Thread
usage/context projection alongside the other local-first product surfaces.
The usage/context implementation and its evidence remain the latest verified
runtime checkpoint in this document; older numbered checkpoints are historical
and are intentionally not rewritten.

The MVP Goal remains active: Windows target-native runtime/installer/PTY
evidence and the user-deferred live image-provider validation are still open
Definition of Done items, and live third-party Web Search remains an opt-in
credentialed check. No new backend, mock agent, private Pi API, or permanent
stub was introduced by this audit.

## Latest Thread usage/context checkpoint — 2026-08-13 14:34 Asia/Shanghai

Thread usage/context state is now a real local product path. The installed
Pi 0.84.1 adapter normalizes the public `AgentSession.getSessionStats()` result
into a bounded ZoMi `PiSessionUsage` projection, emits `agent.usage.updated` at
Pi's settled boundary, returns the snapshot from `agent.open`, persists it in
SQLite `threads.usage_json`, and renders a compact context-percentage/token
status pill in the active conversation header. Raw Pi session paths, IDs, and
SDK objects do not cross the adapter boundary.

Evidence from this milestone:

- Pi provider-driven write-loop integration asserted the real settled usage
  event and normalized token/message/tool totals;
- unit coverage asserted negative, non-finite, malformed, and zero-window
  values are clamped or omitted;
- local Runtime integration persisted a usage/context snapshot, reopened the
  SQLite database, restored it with the Thread, and resumed the same Pi session;
- full source gate passed 8 Vitest files / 187 tests, typecheck, lint,
  Electron/native preflight, and the production Electron bundle (`out/main/index.js`
  216.86 kB);
- `npm run e2e`, `npm run e2e:lifecycle`, and `npm run smoke` passed; a fresh
  unsigned macOS arm64 package passed ZIP integrity, packaged Preview/Terminal
  E2E, and packaged five-second smoke.

This is not an MVP completion claim. Windows target-native runtime/installer/
PTY evidence and the user-deferred live image-provider validation remain open
Definition of Done items; live third-party Web Search remains opt-in and
credentialed. No ZoMi backend, mock agent, private Pi API, or permanent stub
was introduced.

## Current verification checkpoint — 2026-08-13 14:10 Asia/Shanghai

The current source tree was revalidated after the persisted Pi session-path
boundary fix and the real Web Search provider-loop regression. `npm run build`
passed the Electron runtime check, native preparation, typecheck, lint, all 8
Vitest files / 185 tests, and the
production Electron bundle (`out/main/index.js` 213.57 kB). The current
source-level runtime gates also passed: `npm run e2e` covered the secure
renderer bridge, invalid IPC payload rejection/non-mutation, Project/Thread
and Pi context persistence, Goal restart safety, and session resume;
`npm run e2e:lifecycle` confirmed macOS window recreation after close; and
`npm run smoke` kept the Electron process alive for five seconds.

The latest macOS arm64 package is the fresh payload rebuilt from this
verification tree at 14:10 on 2026-08-13. Its ZIP integrity, packaged
Preview/Terminal E2E, and packaged five-second smoke passed; the current
source build produces the same 213.57 kB main bundle. No required
production path was replaced with a mock, private Pi API, CLI-output parser,
ZoMi-operated backend, or swallowed error. Windows target-native
runtime/installer/PTY evidence and the user-deferred live image-provider
validation remain open DoD items; live third-party Web Search remains an
opt-in credentialed check. The MVP Goal is not marked `COMPLETED`.

The 14:10 arm64 package artifacts are `dist/ZoMi-0.1.0-arm64.dmg` and
`dist/ZoMi-0.1.0-arm64-mac.zip`; `unzip -tq` reported no errors. The packaged
E2E used the unpacked app to load a real HTTP Preview and start a real User
Terminal with command output. Packaged smoke kept the app process alive for
five seconds; Electron emitted only its known GPU/network-service restart
stderr under the headless smoke flags.

The added Web Search regression uses Pi's public `ModelRuntime` provider
registration, `AgentSession`, custom-tool activation, and `tool_call` policy
surface. A provider-requested `web_search` call reached the local
WebSearchService, performed a direct user-owned-provider request through the
test seam, and returned the bounded attributed result to the next provider
request. The focused Web Search suite passed 9 tests; no external credential,
ZoMi backend, private Pi API, or live network result was introduced into CI.

## Latest persisted Pi session boundary checkpoint

DoD session resume now revalidates the durable `Thread.piSessionFile` before
calling Pi's public `SessionManager.open()`. The adapter rejects lexical paths
outside Pi's local sessions directory, canonical symlink/junction escapes,
non-regular existing targets, and broken links. It still allows Pi's normal
directory-local allocation of a session filename that has not received its
first persisted message yet; this preserves legitimate close/reopen and
integration-refresh lifecycle behavior.

Evidence from this milestone:

- focused Pi adapter + local-services slice: 103 tests passed, including the
  outside-session reference rejection and legitimate refresh/reopen paths;
- full source suite: 8 files / 184 tests passed;
- typecheck, lint, production build, source Electron E2E, macOS lifecycle E2E,
  and source smoke passed; the production main bundle is 213.57 kB;
- fresh macOS arm64 `dist/ZoMi-0.1.0-arm64.dmg`, ZIP, and unpacked app were
  rebuilt from this security fix at 13:46 on 2026-08-13; ZIP integrity passed;
- packaged Preview/Terminal E2E and packaged five-second smoke passed against
  that fresh app. The smoke process stayed alive for five seconds; only the
  known Electron GPU/network-service restart stderr was emitted.
- `npm run dev` started the Vite renderer and Electron main process, and was
  stopped cleanly after the startup smoke.

Windows target-native runtime/installer/PTY evidence and the user-deferred
live image-provider validation remain open Definition of Done items. Live
third-party Web Search remains an opt-in credentialed check. The MVP Goal is
not marked `COMPLETED`.

## Latest IPC boundary regression and local-first security audit checkpoint

The Electron source E2E now sends an intentionally invalid Settings object
through the public renderer bridge before any Project is selected. The real
main-process handler rejects it through its runtime schema and a follow-up
snapshot confirms that the persisted Settings row remains unchanged. This
regression exercises the actual Electron IPC boundary rather than only the
TypeScript bridge types.

The accompanying audit rechecked every privileged IPC registration for
runtime validation, the current-window/top-level-frame sender policy,
renderer navigation restrictions, isolated Preview WebContentsView, canonical
workspace checks, Pi `tool_call` permission enforcement, MCP/Web Search
credential and output boundaries, and filtered child-process environments. No
unvalidated required-path payload, renderer Node escape, ZoMi backend, private
Pi API, permanent mock, or swallowed core error was found in this pass.

Evidence from this milestone:

- source Electron E2E passed, including invalid-payload rejection and
  persistence non-mutation;
- full source suite: 8 files / 183 tests passed;
- `npm run typecheck` and `npm run lint` passed;
- `npm run build` passed, including the same 183-test source gate and the
  production Electron bundle;
- fresh macOS arm64 `dist/ZoMi-0.1.0-arm64.dmg`, ZIP, and unpacked app were
  produced after the regression; ZIP integrity passed;
- fresh packaged Preview/Terminal E2E and packaged five-second smoke passed;
  the smoke process stayed alive for five seconds, with only the known
  Electron GPU/network-service restart stderr;
- `npm audit --omit=dev --audit-level=high` reported 0 vulnerabilities,
  `npm ci --dry-run` passed, `npm ls --omit=dev --depth=0` passed, and the
  repository credential-pattern scan found no `sk-...` value outside ignored
  dependency/artifact directories.

Windows target-native runtime/installer/PTY evidence and the user-deferred
live image-provider validation remain open Definition of Done items. Live
third-party Web Search remains an opt-in credentialed check. The MVP Goal is
not marked `COMPLETED`.
