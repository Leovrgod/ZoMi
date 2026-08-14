# ZoMi Architecture Decision Log

Decisions here are durable checkpoints. New entries should include date,
context, decision, alternatives, and evidence.

## ADR-001 — Local-first is a runtime invariant

Date: 2026-08-11

Context: The product must work without any ZoMi-operated backend.

Decision: Provider requests, auth, Pi sessions, Projects, Threads, settings,
MCP configuration, and Goals remain local. No server/proxy/cloud persistence is
allowed on the core path. Telemetry is disabled by default.

Alternatives rejected: adding a ZoMi API gateway or conversation server for
convenience would violate the product boundary and make offline/local use
impossible.

## ADR-002 — Pi is integrated behind a dedicated adapter

Date: 2026-08-11

Context: ZoMi needs Pi's agent loop, providers, tools, sessions, and compaction
without becoming a fork.

Decision: Only packages/pi-adapter imports Pi SDK-specific contracts. The
renderer receives normalized ZoMi domain events. The implementation must be
based on the installed stable package's observed types, docs, and examples.

Alternatives rejected: copying Pi source, editing node_modules, or parsing the
Pi CLI through a PTY.

## ADR-003 — Electron main process owns privileged work

Date: 2026-08-11

Context: Renderer code is untrusted and must not see provider credentials or
unbounded filesystem/process access.

Decision: Use context isolation, no renderer Node integration, a minimal typed
preload bridge, runtime-validated IPC, canonicalized workspace paths, and
main-process services for filesystem, processes, Git, Pi, MCP, and secure
storage.

## ADR-004 — Conversation persistence and Goal Ledger are separate

Date: 2026-08-11

Context: Pi compaction summarizes conversation but cannot be the only durable
memory for a long-running Goal.

Decision: Pi sessions own conversation history; SQLite metadata owns a durable
Goal Ledger with objective, criteria, progress, decisions, verification,
blockers, and next action. Resume reconstructs context from both plus the
current workspace.

## ADR-005 — Validate the actual Pi API before locking adapter code

Date: 2026-08-11

Context: Pi is actively versioned and API details must not be guessed.

Decision: Install npm latest @earendil-works/pi-coding-agent 0.84.1 as the
initial stable baseline, inspect its installed declarations/source/examples,
and record any compatibility choices after evidence. Package version remains
an explicit dependency rather than an implicit global install.

Evidence: npm latest resolved to 0.84.1. Its public entry exports
createAgentSession, AgentSession, SessionManager, ModelRuntime,
DefaultResourceLoader, SettingsManager, built-in tool constructors, extension
types, and compaction/session APIs. The SDK examples demonstrate persistent
SessionManager.create/open/continueRecent, event subscription, skills/context
loading, tools allowlists, and inline extension factories. Pi 0.84.1 exposes a
pre-execution tool_call extension hook that can return block/reason, so ZoMi's
approval layer can enforce policy without changing Pi.

Compatibility note: current Vite 8 and @vitejs/plugin-react 6 were not
mutually compatible with electron-vite 5.0.0. The resolved baseline uses the
latest Vite 7 line (7.3.6) and plugin-react 5.2.0, both within electron-vite's
peer range. TypeScript is pinned to 5.9.3 because the current
typescript-eslint 8 line does not yet accept TypeScript 7.

## ADR-006 — Keep MCP and Web Search as application adapters

Date: 2026-08-11

Context: Pi capability coverage may vary and ZoMi must provide MCP/search
without a ZoMi proxy.

Decision: MCP and Web Search are controlled main-process application services.
Their tools/capabilities are adapted into the agent registry and subjected to
the same permission policy. Search uses provider-native, user-configured MCP,
or user-configured third-party capabilities.

## ADR-007 — Use a CommonJS sandbox preload and main-process Goal checkpoints

Date: 2026-08-11

Context: Electron's sandboxed preload rejected the initial electron-vite ESM
`.mjs` output before the bridge could be exposed, and a renderer-only Goal
transition would not be durable if the UI were unavailable during an agent
settle event.

Decision: Build the preload as `out/preload/index.cjs` and keep the BrowserWindow
sandbox/context isolation enabled. The main process owns Goal transition
checkpoints, moves an executing Goal to Verify when Pi settles, and records a
bounded repeated-failure blocker. The current ledger is supplied on every Pi
turn through the public `before_agent_start` extension hook. The renderer only
presents and dispatches user actions.

Evidence: The first Playwright E2E run captured `Cannot use import statement
outside a module` and `window.zomi` was undefined. After the `.cjs` change,
`npm run e2e` verified the bridge, Project/Thread persistence, and a real Pi
session resume.

## ADR-008 — Target-native packaging for native modules

Date: 2026-08-11

Context: `better-sqlite3` and `node-pty` contain native code. A macOS host
cannot reliably rebuild them for Windows with node-gyp.

Decision: Packaging scripts rebuild native dependencies for the current target
host and unpack native modules from asar. Windows release packaging is
expected on Windows/CI; macOS may assemble a Windows directory package from
bundled Windows prebuilds for inspection, but it is not treated as Windows
runtime evidence.

Evidence: macOS arm64 `CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:dir` and
packaged smoke passed. A normal
Windows cross rebuild failed with `node-gyp does not support cross-compiling
native modules from source`; a `npmRebuild=false` Windows x64 directory
assembly succeeded using the packaged prebuilds.

The current macOS host also assembled the Windows zip artifact, while the NSIS
target failed to launch its downloaded x86_64 `makensis` with `spawn Unknown
system error -86` because Rosetta is unavailable. The zip/directory artifacts
are packaging evidence only; Windows runtime and NSIS install/uninstall still
require a Windows host or CI runner.

Packaging note: the host has an Apple Development identity, but the default
Electron-builder signing pass stalled while iterating Electron locale assets.
The evidence-bearing directory build uses explicit
`CSC_IDENTITY_AUTO_DISCOVERY=false`; code signing/notarization remains an
environment-specific release step.

The repository also contains `.github/workflows/verify.yml`, a target-native
macOS/Windows matrix that rebuilds native modules, runs the full build and
Electron checks, creates a directory package, runs packaged smoke, and builds
the Windows NSIS/zip release targets. The workflow is the prescribed external
verification path; this workspace cannot execute a Windows runner.

## ADR-009 — Scope approvals and constrain inherited MCP environment

Date: 2026-08-11

Context: A one-time approval is too repetitive for a trusted Thread, while
passing the complete ZoMi process environment to an MCP child could expose
provider variables unrelated to that server.

Decision: Permission requests can be allowed once, for the current Thread, or
for the current workspace. SQLite persists only the scope key, tool name, and
allow/deny decision; tool inputs and command arguments are not persisted. MCP
stdio processes receive a small cross-platform runtime environment allowlist
plus explicitly configured, OS-encrypted variables, never the full parent
environment. Preview navigation is limited to HTTP(S), and terminal sessions
are resized and stopped with the panel lifecycle.

Evidence: the approval persistence integration test passes; final typecheck,
lint, 30 tests, build, Electron smoke, E2E, macOS packaging, and Windows x64
directory assembly all pass after this decision was implemented.

## ADR-010 — Use a Codex-like workspace grammar while preserving ZoMi identity

Date: 2026-08-11

Context: The product needs the calm, conversation-first density users expect
from a modern desktop coding agent, while the specification requires ZoMi to
have its own brand and not copy Codex logos, proprietary assets, or brand
resources.

Decision: ZoMi uses a compact project/thread sidebar, a single dominant
conversation composer, quiet graphite surfaces, restrained borders, focused
keyboard affordances, and a contextual tool rail. The Z mark, ZoMi naming,
copy, colors, and Goal/MCP/Preview surfaces remain ZoMi-owned. The theme
system supports dark, light, and OS-derived palettes through the same token
layer.

Alternatives rejected: copying Codex artwork, logos, or proprietary visual
assets would violate the product boundary; a separate dashboard-style visual
language would weaken the conversation-first coding workflow.

Evidence: the real Electron renderer was captured in both dark and light
themes after the redesign; `npm run build:app`, Electron smoke, and the
Playwright E2E flow all passed with the new CSS bundle.

## ADR-011 — Keep context panels in one resizable grid item and keep secret entry ephemeral

Date: 2026-08-11

Context: The MVP requires a user-controlled, full-height, resizable right
context panel, while provider and Web Search credentials must not persist in
renderer state or plaintext ZoMi metadata.

Decision: The rail and its open panel are rendered inside one `.right-context`
grid item, with an accessible keyboard/pointer splitter bounded to 280–640 px.
Files exposes filename filtering; Terminal exposes clear/copy/start-restart/
stop and process-exit state; active Threads have a safe archive action; busy
composer submissions use Pi's native `streamingBehavior: "followUp"` path.
Password credentials use uncontrolled DOM inputs only for the duration of user
entry and are cleared in `finally` after the typed main-process handoff. Pi
supported login flows persist through Pi; for providers without a public Pi
API-key login method, the main process persists only `safeStorage` ciphertext
and restores Pi's documented runtime overlay. The renderer receives status
metadata, never stored credential values.

Alternatives rejected: keeping the context section as a second implicit CSS
grid child caused it to wrap below the rail; React state would unnecessarily
retain plaintext keys across renders; storing plaintext keys in SQLite or
renderer storage would violate local credential boundaries.

Evidence: `npm run e2e` verifies Settings/theme persistence, the MCP settings
entry point, full-height panel alignment, keyboard resize, filename filtering,
Terminal lifecycle controls, and UI Thread archive. The typecheck, lint,
24-test suite, and production build pass after the change.

## ADR-012 — Restore Goal execution as a safe blocked/paused state on failure or restart

Date: 2026-08-11

Context: A provider error or application restart must not leave an active Goal
looking executable while silently losing its checkpoint or starting unattended
work on the next launch.

Decision: When a new runtime opens a Thread whose local Goal is `executing`, the
main process records a durable `paused` checkpoint before reopening Pi. When
Pi reports an execution error, an executing Goal transitions to `blocked` with
redacted error evidence, the attempted Pi prompt path, and a concrete unlock
action. Pi error diagnostics are redacted before renderer events are emitted.

Alternatives rejected: leaving the Goal in `executing` would make restart
semantics ambiguous; automatically retrying provider errors would create an
unbounded loop and could repeat mutations.

Evidence: the runtime-restore integration test asserts the paused state and
resume action; the redaction unit test covers bearer/API-key-shaped diagnostics;
typecheck, lint, 30 tests, and Electron E2E pass.

## ADR-013 — Redact normalized Pi content and persist explicit Goal checkpoints

Date: 2026-08-11

Context: Pi tool results and assistant messages can contain arbitrary provider
or command text, so redacting only object keys is insufficient for a renderer
event boundary. The Goal API also exposes explicit checkpoints in its public
action contract; silently keeping those only in the current JSON state would
lose the durable history required by the ledger design.

Decision: `safeValue` redacts credential-shaped strings recursively, and
normalized Pi messages use the same redaction function before domain events are
emitted. `GoalService.dispatch` validates explicit checkpoint ownership and
writes each accepted checkpoint to `goal_checkpoints` in addition to updating
the current Goal state. The renderer exposes Pi's detected AGENTS/Skills
context and the registered slash commands through UI affordances.

Evidence: 26 unit/integration tests pass; the Playwright E2E flow verifies
AGENTS.md/Skills context visibility, encrypted provider API-key metadata
surviving app restart, the production build passes, and the cross-platform
packaged smoke resolver checks architecture-specific output locations rather
than assuming arm64.

## ADR-014 — Persist non-login provider keys with OS encryption and restore Pi's runtime overlay

Date: 2026-08-11

Context: Pi 0.84.1 exposes `setRuntimeApiKey` as a non-persistent overlay, and
providers such as DeepSeek expose an API-key name without a public API-key
login method. A Settings action labelled “Save key locally” must therefore
survive ZoMi restart without placing plaintext credentials in the renderer or
application metadata.

Decision: ZoMi's main process uses Electron `safeStorage` to persist only
ciphertext for API-key providers that do not expose Pi's login method. The
Pi adapter restores those values with the public `ModelRuntime` runtime
overlay when it creates a runtime, and removes both the overlay and local
ciphertext on auth removal. Pi-supported OAuth/API-key login flows remain
owned by Pi's public credential path. No ZoMi backend or proxy is introduced.

Alternatives rejected: treating `setRuntimeApiKey` alone as “local save” would
silently lose credentials on restart; storing plaintext in SQLite, renderer
storage, or logs would violate the credential boundary; importing Pi's private
auth-storage module would couple ZoMi to an internal implementation.

Evidence: an integration test saves a DeepSeek-shaped provider key, creates a
second adapter, restores the key through Pi's runtime overlay, and removes it;
the local-service test verifies only encrypted codec output is persisted. The
public Pi 0.84.1 declarations/source were inspected before implementation.

## ADR-015 — Keep credentialed provider E2E opt-in and self-cleaning

Date: 2026-08-11

Context: A real Electron UI stream and image input require user-owned provider
credentials, but regular CI/E2E must not contain or persist secrets. A manual
credentialed run should exercise the same composer, IPC, Pi runtime, and UI
event path as daily use rather than a separate mock agent.

Decision: `npm run e2e:provider` is an explicit opt-in harness. It reads
`ZOMI_E2E_PROVIDER` and `ZOMI_E2E_API_KEY` only from the invoking process,
creates an isolated temporary Electron userData/project and
`PI_CODING_AGENT_DIR`, saves auth through the real bridge (the key is removed
from the child Electron environment), selects the current Pi catalog model,
sends through the real composer, and removes auth plus the temporary
directories in cleanup. An
optional `ZOMI_E2E_IMAGE` is accepted only when the selected model advertises
image input. The harness never prints the key, prompt, provider response, or
raw error text.

Alternatives rejected: putting a real key in fixtures or default CI would
violate local credential boundaries; using a permanent mock provider would not
prove the Pi/provider/UI path; relying only on adapter-level streaming would
leave criterion 8 weaker than the UI requirement.

Evidence: the harness is typechecked/linted/buildable with the regular suite
and passed a live DeepSeek text run through the Electron composer using a
user-supplied temporary credential. Cleanup removed the auth entry, isolated
Electron userData, and isolated Pi agent directory; the image branch remains
environment-dependent because the available DeepSeek catalog is text-only.

## ADR-016 — Sanitize persisted Pi history at the adapter boundary

Date: 2026-08-11

Context: Live Pi events already pass through ZoMi's redaction layer, but a
Thread resume also returns Pi's persisted message array. Returning that array
raw would allow a user-pasted API key or bearer token in historical content to
reach the renderer.

Decision: `PiAdapter.getMessages` applies the shared recursive `safeMessages`
redaction before returning history to `AppRuntime` and the preload bridge.
Authentication URLs exposed to the renderer are additionally limited to
HTTP(S). E2E temporary userData is cleaned on both normal completion and
Electron launch failure.

Alternatives rejected: redacting only live events leaves the restart path
unsafe; renderer-only filtering is too late for a privileged boundary; storing
or logging the raw history is incompatible with the credential boundary.

Evidence: the unit suite now has 26 passing tests, including persisted-history
redaction; typecheck, lint, production build, and the existing Electron E2E
remain passing.

## ADR-017 — Run Goal verification commands through a real main-process service

Date: 2026-08-11

Context: Goal completion requires verification evidence, but a renderer-only
“mark passed” action would allow fabricated evidence and would not prove the
active workspace was checked. Verification commands are shell execution and
must therefore use the same permission boundary as other privileged commands.

Decision: `VerificationService` is a main-process service. The renderer submits
only a bounded command while the Goal is in `verifying`; `AppRuntime` checks
the active Project, evaluates the shell/outside-workspace policy, requests an
approval when required, and then runs the command with a bounded timeout in the
Project directory. The service captures bounded stdout/stderr, redacts
sensitive text, terminates the process tree on timeout/shutdown, and records
the exit result through the durable Goal Ledger. The generic Goal action IPC
does not accept renderer-supplied verification results, and the public
`GoalDispatchAction` type excludes the internal `verify` action as well.

Alternatives rejected: a prompt-generated `passed` result is not evidence;
running in the renderer would violate the privileged-process boundary; silently
accepting a failed or timed-out command would weaken Goal safety.

Evidence: `verification-service.test.ts` covers pass, non-zero exit, timeout,
and output redaction; Electron E2E runs `node -e "process.exit(0)"` through the
typed bridge and observes a passed Goal verification record. Typecheck, lint,
30 tests, production build, and the latest app E2E pass.

## ADR-018 — Protect sensitive file context and denied Goal verification loops

Date: 2026-08-11

Context: A workspace can contain provider credentials or private keys even
when the user has not deliberately attached them. Treating every readable path
as an ordinary file would let `@file`, the Files panel, or a read/search tool
expose secrets. Separately, repeatedly skipping verification because of a
permission denial must not leave a Goal indefinitely ready to retry.

Decision: ZoMi identifies conventional sensitive paths (`.env` except
`.env.example`, SSH/cloud credential directories, private-key/certificate
extensions, and credential/secret/token files). Read Only denies them;
Agent/Full Access requires an explicit approval before Pi tools; the
main-process file-context service omits them from tree, search, preview, and
`@file` results returned to the renderer. Goal
verification records `skipped` outcomes durably and blocks after three
consecutive non-passing attempts, whether failed or skipped. Pi compaction
error text is redacted at the adapter boundary before renderer emission.

Alternatives rejected: hiding only filenames is insufficient because a typed
`@file` path can bypass the tree; treating a denied verification as success
would fabricate evidence; allowing repeated skips would create a retry loop.

Evidence: policy and file-context tests cover sensitive paths across read,
tree, search, and Git diff, 30 tests pass, and the adapter now redacts compaction error
diagnostics before emitting the normalized domain event.

## ADR-019 — Keep Web Search provider execution local and response-shaped

Date: 2026-08-11

Context: Web Search is an MVP capability but must not become a ZoMi-operated
search backend. Provider response formats also contain untrusted URLs and
arbitrary text that can cross into the renderer or agent transcript.

Decision: `WebSearchService` sends requests directly from the main process to
the user-selected Brave or Tavily endpoint using an OS-encrypted local key. It
maps each provider response to `{ title, url, snippet }`, keeps only HTTP(S)
source URLs without URL credentials or sensitive query parameters, redacts
credential-shaped result text, and exposes the same adapter through the Pi
`web_search` custom tool. Its fetch/codec dependencies are injectable only for
integration tests; production defaults remain the direct native
implementations.

Alternatives rejected: a ZoMi proxy would violate local-first; passing raw
provider JSON would make the renderer contract unstable and allow unsafe URLs;
hard-coding a search result would be a permanent mock.

Evidence: the Web Search integration tests cover encrypted local persistence,
Brave response mapping/URL filtering/redaction including credential-bearing
URLs, and a real provider HTTP error;
the 30-test suite, typecheck, lint, and production build pass.

## ADR-021 — Redact sensitive files from renderer-facing Git diffs

Date: 2026-08-11

Context: File tree, search, preview, and `@file` context already enforce the
sensitive-path policy, but Git Diff is another renderer-facing content path.
An explicitly staged `.env` or private key could otherwise reveal its contents
in the Diff panel even though ordinary file preview denied it.

Decision: `GitService` parses unified diff sections and replaces any section
whose `a/` or `b/` path matches the shared sensitive-path policy with a safe
redaction marker. Git status still exposes non-content path metadata, and
explicit commit remains available; Git errors and commit output pass through
the shared text redaction layer.

Alternatives rejected: filtering only the Files panel leaves a direct diff
leak; redacting individual lines can leave secrets in headers or binary/text
metadata; disabling all Git Diff would remove a required daily workflow.

Evidence: the Git integration test stages a credential-shaped `.env` and
asserts the diff marker is present while the secret is absent; the 30-test
suite, typecheck, lint, and production build pass.

## ADR-022 — Preserve MCP tool input schemas at the Pi boundary

Date: 2026-08-11

Context: MCP discovery returns a JSON Schema for every tool. Registering every
tool as an unconstrained `Record<string, unknown>` lets the model discover a
name but removes the argument contract, making real MCP servers unreliable in
daily use.

Decision: `McpService` passes the discovered JSON Schema through TypeBox's
public `Type.Unsafe` boundary into the Pi custom-tool registry. The server
remains untrusted and execution still goes through the main-process MCP
connection and permission policy; the schema is metadata for argument
generation/validation, not renderer privilege.

Alternatives rejected: a generic Record loses required/typed arguments; a
second hand-maintained schema duplicates the MCP server contract and drifts;
letting the renderer register tools would violate the process boundary.

Evidence: the real stdio MCP integration test asserts the discovered `message`
property survives into the Pi tool definition; the 30-test suite, typecheck,
lint, and production build pass.

## ADR-020 — Expose Pi thinking levels through the Thread boundary

Date: 2026-08-11

Context: The MVP specification requires thinking/reasoning level control where
the active Pi model supports it. The installed Pi SDK owns the capability
calculation and clamps levels per model; duplicating a static provider/model
matrix in ZoMi would drift from Pi and could expose invalid controls.

Decision: `PiAdapter` reads `AgentSession.getAvailableThinkingLevels()` and
returns the current/available state through the typed main-process bridge. The
renderer renders only that state, while the selected current level is stored in
the local Thread metadata and passed back into Pi when the session resumes.
Pi remains authoritative for clamping and session persistence; ZoMi only
persists the user-facing Thread selection and normalizes the public contract.

Alternatives rejected: a hard-coded level list would claim unsupported
capabilities; storing the setting only in React state would lose it on restart;
calling Pi directly from the renderer would violate the security boundary.

Evidence: the Pi integration test exercises the public session level API,
runtime Thread restoration persists the effective level, and typecheck plus the
30-test suite pass.

## ADR-023 — Restrict renderer navigation and IPC senders

Date: 2026-08-11

Context: Electron's renderer is an untrusted UI boundary. Allowing arbitrary
`file://` navigation from the main window could display local files if
untrusted Markdown or a compromised renderer requested such a URL. IPC
validation also needs an explicit sender check so another WebContents cannot
invoke privileged handlers.

Decision: The main window accepts only the packaged renderer entry document or
the exact development-server origin. Every typed IPC handler is wrapped by a
main-renderer sender guard and rejects calls from other WebContents. The
isolated Browser Preview remains a separate HTTP(S)-only surface.

Alternatives rejected: allowing all `file://` URLs makes local-file exposure a
navigation decision; checking only payload types does not authenticate the
caller; putting the check in React would be too late for a privileged IPC
boundary.

Evidence: the navigation policy unit test covers the packaged entry document,
local credential-file rejection, exact dev-origin acceptance, and origin
spoofing rejection; typecheck, lint, 31 tests, and the production build pass.

## ADR-024 — Verify both maintained MCP transports with local SDK fixtures

Date: 2026-08-11

Context: MCP is a required daily-use integration and the implementation
supports stdio plus Streamable HTTP. A discovery-only or manually shaped HTTP
test would not prove the maintained protocol transport works end to end.

Decision: Keep a real stdio fixture and add a local server built with the
installed Model Context Protocol SDK's `McpServer` and
`StreamableHTTPServerTransport`. The integration test exercises HTTP session
initialization, tool discovery, invocation, and disconnect without any remote
service or product mock.

Alternatives rejected: testing only the in-process mapper leaves the transport
unverified; using a hand-written fake JSON-RPC server would drift from the
maintained protocol SDK; using a remote server would make tests network- and
credential-dependent.

Evidence: the MCP integration file now has three passing tests; the full suite
has 32 tests, and typecheck, lint, and production build remain required before
the next packaging checkpoint.

## ADR-025 — Apply sensitive-file policy to shell command text

Date: 2026-08-11

Context: Structured Pi tools expose a `path` field, but the bash tool accepts a
free-form command. Without command inspection, an Agent-profile prompt could
use an otherwise safe command such as `cat .env` to bypass the sensitive-file
approval policy.

Decision: The shared permission policy conservatively detects conventional
credential paths in bash command text, including shell redirection and common
scripting forms. Read Only denies them, Agent and Full Access require the same
explicit approval gate, and Plan Mode blocks them. User Terminal remains a
separate user-controlled shell surface.

Alternatives rejected: checking only structured tool arguments leaves a direct
shell bypass; blocking all bash would remove required daily coding workflows;
trying to parse arbitrary shell syntax as a full security sandbox is outside
the MVP boundary and would create false assurance.

Evidence: unit coverage verifies `.env`, private-key paths, `.env.example`
allowlisting, and profile decisions; typecheck, lint, and the 33-test suite
pass.

## ADR-026 — Rebind enabled stdio MCP processes to the active Project

Date: 2026-08-11

Context: A stdio MCP process may use its working directory for relative file
operations. Reusing a connection created for Project A after switching to
Project B would silently preserve the old workspace context.

Decision: `McpService` records the canonical cwd of every stdio connection and
reconnects enabled servers when `connectEnabled` receives a different active
Project root. Streamable HTTP connections are cwd-independent and may be
reused. The configured stdio cwd remains canonicalized and bounded inside the
active Project.

Status: superseded by ADR-068. The original implementation used one mutable
server-wide connection and therefore rebound Project A when Project B opened;
the current implementation retains independent Project-scoped connections
instead of applying this single-active-Project behavior.

Alternatives rejected: one global stdio process can cross workspace boundaries;
reconnecting every HTTP server is unnecessary and can interrupt independent
remote sessions; trusting a lexical path would weaken symlink boundary checks.

Evidence: an integration fixture reports its real process cwd, and the test
observes the process move from one temporary Project to another; the MCP suite
now covers stdio and Streamable HTTP lifecycle behavior.

## ADR-027 — Never persist credential-bearing HTTP MCP URLs

Date: 2026-08-11

Context: Streamable HTTP MCP configuration is stored in local SQLite. URL
userinfo and query parameters can contain API keys or passwords, and storing
them as ordinary configuration would violate the local secret boundary.

Decision: HTTP MCP URLs are validated before save and again before connect.
Userinfo, credential-named query parameters, and credential-shaped values are
rejected. HTTP MCP authentication must use a future explicit secure-header
surface rather than embedding secrets in the endpoint URL.

Alternatives rejected: redacting only the renderer summary still leaves the
secret in SQLite; accepting arbitrary URLs makes accidental credential storage
easy; sending secrets through the renderer would create a larger exposure.

Evidence: the MCP integration test proves both userinfo and query-token URLs
are rejected without creating a database row; the real HTTP lifecycle test
continues to pass.

## ADR-028 — Scope persisted approvals by risk and execution context

Date: 2026-08-11

Context: Persisting only a tool name made a workspace/thread approval for
ordinary `bash` indistinguishable from approval for dangerous shell, sensitive
file, network, MCP, or outside-workspace work.

Decision: Approval persistence keys include the concrete tool name, classified
risk, sensitive-path marker, and outside-workspace context. Existing stored
tool-only decisions are intentionally not treated as broad grants; each risk
class must be approved explicitly. One-time approvals remain in memory only.

Alternatives rejected: reusing a tool-only grant weakens the permission
boundary; persisting command arguments would leak sensitive input and create
unbounded policy state; disabling scoped approvals would make normal daily
coding unnecessarily repetitive.

Evidence: unit coverage proves ordinary, dangerous, sensitive, and
outside-workspace bash commands receive distinct keys; typecheck, lint, and the
36-test suite pass.

## ADR-029 — Enforce image capability at the Pi session boundary

Date: 2026-08-11

Context: The renderer disables image controls for text-only models, but the
renderer is not a security boundary and can be bypassed by direct IPC calls.
Pi's active session model already exposes its supported input modalities.

Decision: `PiAdapter.prompt` rejects non-empty image attachments unless the
active `AgentSession.model.input` advertises `image`, then forwards accepted
attachments through Pi's public `PromptOptions.images` API. The renderer gate
remains for clear UX and capability state, while the adapter is authoritative.

Alternatives rejected: trusting only React state is bypassable; sending images
to every model causes provider errors and unclear user feedback; maintaining a
separate static capability matrix would drift from Pi.

Evidence: the adapter integration test opens a real installed Pi session and
proves an image request is rejected when no image-capable active model exists;
the live image branch remains available for a user-owned image-capable model.

## ADR-030 — Clear session-scoped Plan Mode across navigation

Date: 2026-08-11

Context: Plan Mode is intentionally an in-memory per-Thread permission state,
not a durable Project setting. The renderer can switch Projects, Threads, or
archive the active Thread while the previous Pi session remains alive. Leaving
the old flag set would allow the visible composer mode and the Pi permission
gate to describe different execution contexts.

Decision: The renderer asks the main process to clear Plan Mode for the previous
active Thread before navigation and for the newly active Thread after
navigation. The active-Thread recovery effect repeats the clear operation for
automatic selection after restart or archive. IPC rejection is surfaced as a
normal renderer error instead of becoming an unhandled promise.

Alternatives rejected: making Plan Mode a global flag would couple unrelated
Threads; persisting it in SQLite would turn a temporary safety affordance into
surprising restart behavior; updating only React state would not clear the Pi
adapter permission gate.

Evidence: `npm run typecheck`, `npm run lint`, and the 37-test suite pass after
the navigation-state hardening; the typed `agent:set-plan-mode` bridge remains
the only state mutation path.

## ADR-031 — Treat common shell mutations as approval-gated risks

Date: 2026-08-11

Context: Pi's `bash` tool is intentionally powerful, but classifying every
command that is not obviously destructive as shell-safe would let common
mutations such as redirection, `git restore`, `rm --recursive --force`, or
PowerShell `Set-Content` bypass the approval policy.

Decision: The shared shell classifier recognizes common file mutations
(`rm`, `mv`, `cp`, and related commands), repository/history mutations,
package installation (`npm ci` included), permission changes, network
transfer, file-creation commands, in-place editing, PowerShell content
mutation, and shell output redirection as dangerous. Agent and Full Access
still require the existing explicit approval path for these commands; ordinary
inspection commands such as `npm test`, `git status`, `git log`, and `git diff`
remain shell-safe.

Alternatives rejected: allowing all bash and relying on prompt instructions is
not enforcement; treating every shell command as dangerous would make routine
development unnecessarily unusable; a full shell parser/sandbox is outside
the MVP boundary and would provide false confidence for arbitrary scripts.

Evidence: unit coverage exercises ordinary and long-form file mutation,
repository mutation, redirection, Git restore, and safe inspection commands;
typecheck, lint, and the full suite are rerun after the change.

## ADR-032 — Make target-native Windows installer verification executable

Date: 2026-08-11

Context: A Windows x64 archive and PE inspection prove packaging assembly but
not that NSIS installation, launch, uninstallation, or native runtime startup
works on Windows.

Decision: The target-native verification workflow now runs a bounded PowerShell
installer smoke after building the NSIS/zip targets. It silently installs to a
temporary directory, launches `ZoMi.exe` with isolated user data, requires the
process to remain alive, then silently runs the generated uninstaller and
requires the install directory to be removed. Goal verification process-tree
termination also invokes Windows `taskkill /T /F` so timeout cleanup covers
descendants on the target OS.

Alternatives rejected: treating a macOS-assembled Windows archive as runtime
evidence is invalid; running an unbounded installer in CI can leak processes
or state; killing only the parent Windows process can leave shell descendants.

Evidence: the workflow YAML parses locally and contains the target-native
install/launch/uninstall path; execution still requires a Windows runner.

## ADR-033 — Keep renderer MCP inspection structural but non-secret

Date: 2026-08-11

Context: MCP tool schemas are useful in the Settings/MCP panel for debugging
and daily setup, but server-provided defaults and examples can contain API
keys, tokens, or other values that should not cross into the renderer merely
because a tool was discovered.

Decision: `McpService.rendererTools` returns a renderer-specific sanitized copy
of discovered tool metadata. It preserves names, descriptions, types,
properties, required fields, and other structural schema information while
redacting values under `default`, `example`, `examples`, and `const`. The raw
schema remains available only to the main-process Pi tool registry, and every
MCP invocation still passes through the existing permission policy.

Alternatives rejected: exposing raw schemas would create an avoidable secret
leak; removing schemas entirely would make real MCP setup unnecessarily opaque;
letting the renderer sanitize raw data would cross the privilege boundary
before the protection was applied.

Evidence: the MCP integration fixture includes a secret-shaped schema default;
the renderer-facing assertion confirms the secret is absent while structural
`properties` remain. The MCP panel exposes an expandable Schema inspection
view, and the macOS Electron E2E reaches the MCP panel through the real bridge.

## ADR-034 — Make Project navigation deterministic under asynchronous refresh

Date: 2026-08-11

Context: The renderer needs to refresh local SQLite metadata after mutations,
but using a refresh callback that also selected a Project/Thread captured stale
React state. A late snapshot could replace an explicit user navigation and
show a Thread belonging to another Project.

Decision: Snapshot refresh is now a pure persisted-data refresh. Initial
selection is performed once from the loaded snapshot; explicit Project/Thread
navigation owns subsequent selection, and a state-invariant effect repairs an
invalid Project/Thread pair. Switching clears stale messages, Goal, and
ResourceLoader context before opening the selected Pi session.

Alternatives rejected: keeping selection logic inside every refresh callback
causes stale-closure races; persisting a UI selection would not remove the
need for ownership validation; hiding the mismatch in the UI would risk
cross-Project context leakage.

Evidence: the macOS Playwright Electron E2E now creates two Projects, switches
back and forth repeatedly, reloads and explicitly reselects a Project, then
restarts the app and verifies Pi session/auth/Goal recovery. Typecheck, lint,
production build, and the E2E pass.

## ADR-035 — Recreate Preview with macOS window activation

Date: 2026-08-11

Context: macOS keeps the Electron process alive when the last window closes.
The Dock `activate` path can therefore create a fresh BrowserWindow without
running the original `whenReady` setup sequence. A Preview service left bound
to the closed window would make the Preview panel fail after a normal close /
reopen cycle.

Decision: Preview creation is a small idempotent main-process helper invoked
after the initial window and after every macOS activation that creates a new
window. Closing a window disposes the previous `WebContentsView`; the helper
attaches a new isolated Preview service to the current window.

Alternatives rejected: leaving the original service reference would point at a
destroyed WebContentsView; moving Preview to the renderer would weaken its
isolation and navigation boundary; quitting on every macOS window close would
break the platform's normal app lifecycle.

Evidence: the final macOS build, 37-test suite, Electron E2E, smoke, unsigned
arm64 ZIP/DMG packaging, archive integrity checks, and packaged smoke pass
after the lifecycle change.

## ADR-036 — Show local data locations through a read-only bridge

Date: 2026-08-11

Context: Settings must help users locate local metadata and Pi sessions without
making filesystem access available to the renderer.

Decision: The main process reports the ZoMi user-data/database paths and the Pi
public SDK's agent/default sessions directories through a typed, read-only IPC
method. The UI renders paths only; credential files and contents are never
read or serialized for this feature.

Alternatives rejected: exposing a general filesystem API would violate the
renderer boundary; showing only a generic description would not satisfy the
local-data usability requirement; duplicating Pi's path logic would risk
drifting from the installed public SDK.

Evidence: the local-services integration test and macOS Electron E2E assert the
locations bridge and Settings rendering; no secret content is returned.

## ADR-037 — Coordinate Goal controls with Pi abort and resume

Date: 2026-08-11

Context: A Goal Pause or Stop must control the active Pi execution pass, not
only change the durable ledger. Conversely, an intentional user abort must not
be interpreted as a completed execution pass and automatically enter Verify.

Decision: AppRuntime marks intentional aborts while awaiting Pi's public
`AgentSession.abort()`. The idle event is still emitted to the renderer, but
the Goal auto-Verify transition is suppressed for that abort; an executing
Goal is then durably paused before an explicit Stop action is applied. The
Goal panel submits a new objective pass after Resume or Repair/Continue.

Alternatives rejected: changing only React state would leave Pi running;
letting every idle event enter Verify would turn a user stop into a false
verification checkpoint; silently restarting after a pause would violate safe
resume after user control.

Evidence: `tests/integration/local-services.test.ts` opens a real Pi session
through the adapter, exercises Pause and Stop, and observes durable paused and
stopped states; the existing E2E and build loop remain green.

## ADR-038 — Make Plan Mode and core navigation keyboard-first

Date: 2026-08-11

Context: The conversation-first desktop UI displays New Thread, Settings, and
send shortcuts, but those affordances must be executable for daily keyboard
use. Plan Mode also needs to produce a useful planning artifact rather than
only toggling a mutation gate.

Decision: The renderer handles Meta/Ctrl+N for New Thread, Meta/Ctrl+, for
Settings, and Meta/Ctrl+Enter for send. A Plan Mode request explicitly asks Pi
for understanding, approach, affected files, implementation steps,
verification, and risks/open questions while the main-process policy remains
the enforcement boundary.

Alternatives rejected: relying on visible `<kbd>` labels without handlers is
misleading; putting Plan Mode enforcement only in prompt text is unsafe; a
separate plan service would duplicate Pi conversation state and is outside
the MVP boundary.

Evidence: the typed Electron E2E continues to exercise Settings and composer
loading after the change; typecheck, lint, tests, and production build pass.

## ADR-039 — Filter inherited environments before user and agent shells

Date: 2026-08-11

Context: Electron's main process can inherit credentials from the user's
launching shell. Passing the full `process.env` to a PTY or Pi's built-in bash
would allow commands such as `env` to surface those values in the renderer,
even though ZoMi's provider credentials are stored in OS secure storage.

Decision: A shared environment filter removes conventional API-key, access-key,
secret, token, password, credential, private-key, auth, cookie, and session
variable names before creating the user Terminal, Pi bash tool, Goal
Verification, or Git child process. Normal developer variables and Pi's
non-secret session metadata are retained. MCP server-specific encrypted values
are still merged only into that server's stdio child.

Alternatives rejected: passing the full parent environment violates the
renderer credential boundary; clearing the entire environment breaks ordinary
developer workflows; changing Pi internals would violate the public-SDK
integration boundary.

Evidence: the shared policy test plus real PTY and verification subprocess tests
confirm secret-like variables are removed and normal developer variables remain;
Pi uses the public `createBashToolDefinition` spawn hook, Terminal/Verification/
Git use the same filter, and MCP retains its narrower allowlist.

## ADR-040 — Preserve Pi compaction lifecycle at the ZoMi event boundary

Date: 2026-08-11

Context: `/compact` must remain Pi's provider-agnostic session operation while
the renderer needs visible lifecycle state and useful failure diagnostics. A
wrapper that only awaits Pi would make a failed or cancelled compaction appear
silent.

Decision: `PiAdapter` maps Pi's public `compaction_start` and `compaction_end`
events to stable ZoMi events, redacts error text, and lets the real error
propagate through the typed main-process bridge. The durable Goal Ledger remains
independent of the compaction summary.

Alternatives rejected: implementing a ZoMi summary service would violate the
local-first/Pi boundary; swallowing failures would make recovery impossible;
duplicating Pi compaction state in SQLite would make the Goal Ledger dependent
on conversation memory.

Evidence: the Pi adapter integration test opens a real local Pi session,
invokes compaction without a provider credential, and observes both lifecycle
events plus the propagated failure. Provider-backed successful compaction
remains covered by the opt-in credentialed path.

## ADR-041 — Sequence the remaining acceptance work macOS-first

Date: 2026-08-11

Context: The primary development host is Apple Silicon macOS, while the MVP
still needs target-native Windows runtime, native PTY, and installer evidence.
The user explicitly wants the macOS application usable first and is comfortable
deferring Windows validation.

Decision: Continue implementing and validating local macOS workflows and
release artifacts now. Keep the Windows runtime/installer gap explicit in the
implementation status and preserve the target-native GitHub Actions workflow
as the smallest follow-up path. This sequencing changes work order only; it
does not redefine the Definition of Done or allow a full MVP completion claim
without the missing Windows evidence.

Alternatives rejected: blocking all macOS iteration on unavailable Windows
hardware would delay usable local progress; marking Windows artifact assembly
as runtime proof would overstate acceptance coverage.

Evidence: macOS arm64 production packaging, packaged smoke, ZIP integrity, and
DMG verification pass locally; Windows x64 directory/zip assembly and PE
inspection pass, while target-native execution remains documented as external.

## ADR-042 — Record observable Agent progress in the durable Goal Ledger

Date: 2026-08-11

Context: A Goal Ledger that stores only the current status and manually
submitted verification can still lose useful progress when Pi compacts or a
Thread is resumed. Pi's normalized tool-completion events provide reliable
application-level evidence for successful file mutations without requiring
the model to rewrite the entire ledger.

Decision: After a successful Pi `write` or `edit` completion, AppRuntime
extracts the tool path, validates it against the active Project boundary, omits
sensitive paths, and asks GoalService to persist a bounded redacted progress
checkpoint and deduplicated `filesTouched` entry. Failed operations and
outside-workspace paths are not recorded as completed progress. The design
does not infer task completion or parse Pi internals.

Alternatives rejected: trusting the assistant's prose would make progress
model-authored and non-verifiable; recording every tool start would mark failed
or denied mutations as completed; storing raw tool arguments would risk secrets
and violate the Goal Ledger boundary.

Evidence: GoalService integration coverage verifies checkpoint and SQLite
reopen persistence; AppRuntime integration coverage verifies successful,
failed, outside-workspace, and active-workspace paths; PiAdapter correlates the
public start/end events so completion carries the original sanitized input.

## ADR-043 — Surface local Preview suggestions without automatic navigation

Date: 2026-08-11

Context: The MVP Preview panel is useful during development-server work, but
Agent bash output is untrusted and must not be allowed to navigate the
application or silently open an external page.

Decision: The renderer extracts only valid HTTP(S) URLs on `localhost`,
`127.0.0.1`, or `::1` from sanitized bash results and renders an explicit
“Open local Preview” action on the completed tool card. The click still goes
through the main-process Preview service, which rejects non-HTTP(S) and
userinfo-bearing URLs. No URL is opened merely because it appeared in output.

Alternatives rejected: automatically opening any detected URL would let
untrusted command output take over the user's UI; opening arbitrary external
URLs would violate the focused local Preview workflow; requiring users to copy
the URL manually loses a key daily-drive affordance.

Evidence: pure detection/validation tests cover localhost, loopback, external,
and credential-bearing URLs; the production renderer uses the typed Preview
bridge and the main-process URL validator remains the final enforcement point.

## ADR-044 — Inject the complete bounded Goal checkpoint into Pi turns

Date: 2026-08-11

Context: The Goal Ledger already persisted objective, constraints, boundaries,
and verified file progress, but the serialized context supplied to a resumed
Pi turn omitted some of those durable fields. Compaction could therefore leave
the next model turn without the full local progress checkpoint even though the
database remained correct.

Decision: The main process serializes constraints, boundaries, and a bounded
recent list of verified `filesTouched` together with the existing Goal state
through Pi's public `before_agent_start` hook. The list is bounded at the
adapter-input boundary so a long-lived Goal cannot inflate every prompt without
limit. Successful file-tool progress also refreshes the current adapter context
immediately, covering an in-session retry or compaction before the next user
turn. Pi's own public automatic-compaction state is surfaced as session
context metadata in Settings, while compaction summaries remain Pi-owned.

Alternatives rejected: relying on the model to restate files in prose would
make progress non-durable; copying the full database into every prompt would
create unbounded context growth; implementing a ZoMi compaction service would
violate the local-first/Pi boundary.

Evidence: the Pi adapter integration test observes `autoCompactionEnabled` on a
real installed session; the Goal serialization unit test checks constraints,
boundaries, and verified file progress; typecheck, lint, tests, build, Electron
E2E, smoke, and macOS packaging are rerun after the change.

## ADR-045 — Give each new Goal an explicit objective criterion

Date: 2026-08-11

Context: The `/goal` UI accepted only an objective, while the Ledger's
`acceptanceCriteria` could remain empty. In that state, a passed verification
record was real but did not express which objective it proved.

Decision: `GoalService.create` adds one required, redacted objective criterion
to every new Goal. `AppRuntime.verifyGoal` attaches the real main-process
verification result to that criterion only when it is the sole criterion and
the caller did not provide IDs. Goals with multiple criteria keep explicit
mapping semantics. Completion continues to require a passed verification and
all required criteria satisfied. On access, non-terminal legacy Goals with no
criteria are upgraded locally with the same objective criterion and one
migration checkpoint; terminal historical records are not rewritten.

Alternatives rejected: allowing any passed command to complete an empty Goal
weakens the acceptance contract; asking the model to self-report criteria would
make completion model-authored; automatically marking multiple criteria from
one command would hide incomplete evidence.

Evidence: the local-services integration test runs `printf verified` through
the real `VerificationService`, asserts the criterion evidence, and completes
the Goal only after the recorded pass. A second integration case restores a
legacy empty-criteria record and checks the one-time migration checkpoint; the
regular quality gates and macOS packaged smoke pass after the change.

## ADR-046 — Redact Pi authentication prompt metadata at the renderer boundary

Date: 2026-08-11

Context: Pi authentication is user-driven, so ZoMi must surface provider
prompts through the UI, but provider-supplied prompt messages, placeholders,
and option descriptions are untrusted text and may accidentally contain
credential-shaped values.

Decision: AppRuntime applies the shared sensitive-text redactor to all
renderer-facing authentication prompt text before emitting `auth.prompt`
events. Select option IDs remain intact because they are the values returned to
Pi; labels and descriptions are display-only and are redacted. Auth secrets
entered by the user remain transient in the existing password controls.

Alternatives rejected: forwarding raw provider prompt metadata could leak a
credential into the renderer event stream; removing prompts would break Pi's
public OAuth/API-key interaction; storing prompt text would create an
unnecessary persistence surface.

Evidence: the credential-boundary audit added the redaction at the main-process
event boundary; `npm run build` (51 tests), Electron E2E, smoke, unsigned arm64
macOS packaging, packaged smoke, ZIP integrity, and DMG verification all pass.

## ADR-047 — Hold and redact split Pi streaming deltas before renderer delivery

Date: 2026-08-11

Context: Complete Pi messages, tool values, and errors already passed through
the shared sensitive-text redactor, but a provider can split a credential-shaped
value across multiple `message_update` deltas. Redacting each delta separately
would allow a partial token to cross the renderer boundary before the complete
value was known.

Decision: The Pi adapter keeps a bounded `StreamingTextRedactor` per active
message/thinking stream. It delays a trailing window and extends the delay for
any complete or potentially incomplete sensitive span crossing the flush
boundary, redacts stable output before emitting it, and fully redacts the
remaining buffer at message/agent settlement. The final normalized Pi message
continues to be redacted independently.

Alternatives rejected: emitting raw deltas would violate the credential
boundary; redacting each delta independently is insufficient for split tokens;
waiting for the entire response would remove the required streaming UX and
increase memory pressure without improving the final message path.

Evidence: unit coverage splits an API-key-shaped value across chunks and
asserts only the redacted result is observable; the adapter uses the helper for
both text and thinking deltas. The full typecheck, lint, test, build, Electron
E2E, smoke, and macOS packaging gates are rerun after implementation.

## ADR-048 — Ship a ZoMi-owned macOS application icon

Date: 2026-08-11

Context: The first macOS packages used Electron's fallback icon, which made a
working local build look unfinished in the Dock and Finder. The product
specification requires ZoMi's own identity while allowing a Codex-like
conversation-first interaction grammar.

Decision: Add a small ZoMi-owned Z mark as the macOS `build/icon.icns` asset,
generated from a checked-in SVG source. The icon uses ZoMi's graphite surface
and mint accent; it does not reuse Codex artwork or proprietary brand assets.
The Windows icon remains a separate target-native packaging follow-up.

Alternatives rejected: continuing with Electron's fallback weakens daily-use
polish; copying another product's logo would violate the product boundary; a
remote icon or asset service would add an unnecessary runtime dependency.

Evidence: the unsigned arm64 macOS packaging run resolves the checked-in
`build/icon.icns` instead of the Electron fallback, and packaged smoke,
ZIP integrity, and DMG verification remain required after the asset change.

## ADR-049 — Prefer usable providers in large Pi catalogs

Date: 2026-08-11

Context: The installed Pi catalog currently exposes more than one thousand
models across many providers. A provider selector that simply uses catalog
order can open on an unrelated provider such as `amazon-bedrock`, even when a
user has a configured provider or a saved default. That adds avoidable setup
friction without improving access to Pi's catalog.

Decision: Keep every provider from the installed Pi catalog available, but
order the Settings authentication selector by saved default first, configured
providers next, and alphabetical order last. The selection is re-evaluated
when persisted auth/default metadata is restored, while an explicit user
selection remains stable as long as that provider is still available.

Alternatives rejected: hard-coding DeepSeek or another provider would violate
the current Pi catalog boundary; truncating the catalog would hide valid user
models; adding a ZoMi model registry would add a non-local dependency and
duplicate Pi's responsibility.

Evidence: the isolated Electron E2E saves a local provider key, restarts the
app, opens Settings, and asserts the configured provider is selected. The
full typecheck, lint, 52-test suite, production build, and E2E pass after the
change.

## ADR-050 — Persist Goal no-progress safety state

Date: 2026-08-11

Context: Goal Safety requires protection against repeated failed or skipped
verification passes that make no workspace progress. Counting only recent
verification results does not preserve whether the current execution passes
actually produced verified file progress, and an in-memory counter would be
lost on compaction, session resume, or application restart.

Decision: The local Goal Ledger stores a monotonic `progressRevision`, the
revision captured at the start of the current execution pass, and
`consecutiveNoProgress`. Successful, workspace-bounded Pi `write`/`edit`
completion increments the revision and resets the counter. A failed or
skipped verification with no revision change increments the counter; three
such attempts create a durable blocker and require explicit user review.
Legacy Goal JSON is normalized on restore without changing terminal history.

Alternatives rejected: relying on conversation prose would make safety
model-authored; an in-memory counter would disappear on restart; blocking a
single no-change pass would reject legitimate inspection-only or already-fixed
Goals; removing the existing repeated-failure guard would weaken a separate
failure signal.

Evidence: integration coverage verifies the three-attempt blocker, persistence
of `progressRevision`, and reset after verified workspace progress. The
typecheck, lint, and 53-test suite pass after the change.

## ADR-051 — Keep Pi SDK contracts inside the adapter boundary

Date: 2026-08-11

Context: MCP and Web Search create Pi custom tools, but importing Pi's
`ToolDefinition` type directly in those application services would make the
renderer-facing orchestration layer depend on a versioned Pi contract. The
repository rule is that only `packages/pi-adapter` imports Pi SDK-specific
contracts.

Decision: Export the adapter-owned `PiCustomTool` type from
`packages/pi-adapter`. MCP and Web Search return that contract while keeping
their transport, persistence, network, and policy logic independent of Pi
types. The adapter remains the only module importing
`@earendil-works/pi-coding-agent`.

Alternatives rejected: allowing direct type imports would spread Pi version
coupling across services; defining a duplicate structural copy in each
service would drift from the public SDK; moving MCP/Search execution into Pi
would violate their independent service boundaries.

Evidence: the source import audit finds the Pi package only in
`packages/pi-adapter`; typecheck, lint, and the 53-test suite pass after the
change.

## ADR-052 — Pause active Goals when the macOS window closes

Date: 2026-08-11

Context: macOS keeps the Electron application alive after the last window is
closed. Without an explicit lifecycle rule, an executing Goal could continue
through Pi while the user had closed the only visible workspace, creating an
unattended execution path.

Decision: When the main macOS BrowserWindow closes during normal app lifetime,
AppRuntime aborts an in-flight Pi pass where possible and persists every
executing Goal as paused with an explicit window-close resume action. The
Dock `activate` handler only creates a new window; it never resumes the Goal.
The quit path sets the shutdown guard first so normal application disposal is
not converted into a second pause transition.

Alternatives rejected: allowing Pi to continue would violate the visible
user-control expectation; quitting the whole app on every macOS window close
would break standard macOS behavior; auto-resuming at Dock activation would
make a hidden execution path indistinguishable from user intent.

Evidence: local service coverage verifies the durable pause, and the macOS
lifecycle E2E opens a real Pi session, starts a Goal, closes the only window,
activates the app, and verifies the restored Goal remains paused. Typecheck,
lint, and the 54-test suite pass.

## ADR-053 — Exclude host native build outputs from packaged apps

Date: 2026-08-11

Context: A cross-target Windows x64 package assembled on this macOS arm64
machine contained both the correct Win32 x64 `node-pty` prebuild and the
macOS arm64 `node-pty/build/Release/pty.node`. The public node-pty loader
checks generated `build` paths before platform prebuilds, so carrying a host
fallback into a target package is unnecessary and can make the artifact
architecture-ambiguous even though the loader eventually catches the failed
load. After excluding that generated directory, the first packaged macOS
Terminal E2E also exposed that npm's macOS prebuilt `spawn-helper` had mode
`0644`, producing a real `posix_spawnp failed` when the packaged Terminal
started.

Decision: electron-builder's app file rules exclude generated `build`
directories for `node-pty` and `better-sqlite3`. Runtime packaging retains the
declared platform prebuilds, node-pty's platform spawn-helper, and Windows
ConPTY payloads. A checked-in `afterPack` hook sets the target macOS
prebuilt `spawn-helper` to executable mode and fails packaging if it is
missing. Native dependencies are still rebuilt by the target-native packaging
command; these rules only prevent generated host artifacts from being copied
into the application and ensure the retained helper is runnable.

Alternatives rejected: modifying `node_modules` would be non-reproducible;
removing all prebuilds would break target-native packaging; relying on the
loader's catch-and-fallback behavior would leave a misleading and fragile
artifact.

Evidence: the cleaned Windows x64 ZIP passed compression validation and its
main executable plus the target `better-sqlite3` and `node-pty` binaries are
PE32+ x86-64, with no packaged `node-pty/build` directory. The subsequent
macOS arm64 rebuild/package passed 54 tests, packaged smoke, packaged Terminal
E2E, ZIP/DMG integrity, and included an executable arm64 prebuild and
spawn-helper without the generated build directory.

## ADR-054 — Keep archived Threads recoverable in the local workspace

Date: 2026-08-11

Context: Archiving a Thread hides it from the active conversation list, but
the persisted Pi session remains intentionally recoverable. Without a visible
Archived section and restore action, users could not reopen that local session
through the normal UI, which made archive behave like an irreversible delete.

Decision: Store archive state as the existing local `archived` Thread status,
show archived Threads in an explicit per-Project Archived section, and expose a
typed main-process `unarchiveThread` operation that returns the Thread to the
idle state without changing its Pi session reference. At this checkpoint,
ZoMi had not yet added a delete action; the later Thread deletion boundary is
specified by ADR-093 and does not change archive's recoverable semantics.

Alternatives rejected: hiding archived rows permanently would make persisted
sessions practically inaccessible; deleting the Pi session during archive
would destroy recoverable history and create an unsafe destructive default;
renderer-only restoration would bypass the SQLite/thread lifecycle boundary.

Evidence: the ProjectService integration test verifies archive/restore and
session-reference preservation, and the Electron E2E verifies the Archived
section, Restore action, and reopening the restored Thread. Typecheck, lint,
58 tests, production build, and macOS packaged checks pass after the change.

## ADR-055 — Keep both workspace sidebars user-resizable

Date: 2026-08-11

Context: The graphite conversation layout uses a persistent Project/Thread
sidebar and a contextual rail. The right panel already had a resize control,
but a fixed left sidebar made long Project or Thread names unnecessarily
constrained and did not satisfy the UX requirement for resizable sidebars.

Decision: The renderer keeps the left sidebar width as ephemeral view state,
clamped to 208–360 px, and exposes a keyboard-accessible/pointer-resizable
separator. The existing contextual panel keeps its independent 280–640 px
separator. Neither width is persisted as product data, so workspace metadata,
Pi sessions, and the local Goal Ledger remain unaffected.

Alternatives rejected: a fixed sidebar weakens daily navigation; persisting
layout in the workspace model would add unrelated metadata churn; a renderer
only drag affordance without keyboard support would fail the accessible
interaction requirement.

Evidence: Electron E2E now exercises the real sidebar separator with ArrowRight
and verifies its ARIA width increases, alongside the existing contextual-panel
keyboard resize assertion. The next build gate covers typecheck, lint, tests,
Electron E2E, and macOS packaging.

## ADR-056 — Reuse the Preview URL validator for every navigation path

Date: 2026-08-11

Context: Browser Preview initially validated the URL supplied by the user, but
its embedded WebContentsView navigation hooks only checked the `http:`/`https:`
scheme. A page link or HTTP redirect could therefore attempt a URL containing
userinfo, and the renderer URL bar did not follow safe link/back/forward
navigation.

Decision: The Preview service reuses the shared `validatePreviewUrl` contract
for initial loads, window-open handling, same-window navigation, redirects,
and URL-bar synchronization. The service never forwards an unvalidated current
URL to the renderer or external shell, and Preview load errors pass through the
shared redaction layer. Hash/in-page navigation updates the safe URL when the
browser reports it.

Alternatives rejected: checking only the initial URL leaves an embedded
browser security gap; a second ad-hoc URL regex would drift from the IPC
validator; exposing raw failed-load URLs would weaken the credential boundary.

Evidence: unit coverage now asserts HTTP(S), credential-bearing, and non-web
URL cases through `isAllowedPreviewUrl`. The full 58-test build, regular
Preview E2E, unsigned macOS arm64 directory package, packaged smoke, and
packaged Preview/Terminal E2E passed after the change.

## ADR-057 — Open rendered Markdown links through the external-safe path

Date: 2026-08-11

Context: The renderer intentionally blocks same-window navigation away from
the app. ReactMarkdown's default anchors therefore rendered correctly but did
not provide a usable external link action, while an unrestricted link target
would be an unsafe navigation boundary.

Decision: ZoMi renders only validated HTTP(S) Markdown links as
`target="_blank"` links. Electron's main-window `setWindowOpenHandler` uses
the shared HTTP(S)/no-userinfo validator before handing the URL to the user's
external browser; other schemes are rendered as non-actionable text. Auth
links use the same main-process path.

Alternatives rejected: allowing same-window navigation would break the
renderer navigation boundary; opening arbitrary schemes would allow unsafe
handlers; an unvalidated renderer-side `window.open` would bypass the main
process policy.

Evidence: typecheck, lint, 58 tests, production build, regular Electron E2E,
unsigned macOS arm64 packaging, packaged smoke, and packaged Preview/Terminal
E2E passed after the change.

## ADR-058 — Verify the installed Windows executable, not only its directory package

Date: 2026-08-11

Context: Target-native CI already installed and launched the NSIS package, but
the functional packaged E2E selected the separately built `win-unpacked`
directory. That left a gap between installer smoke and the Preview/Terminal
workflow users actually run after installation.

Decision: The packaged smoke and E2E harnesses accept the test-only
`ZOMI_PACKAGED_BINARY` override. Windows CI sets it to the installed
`ZoMi.exe`, runs the real packaged Preview and node-pty Terminal flow, and only
then stops and uninstalls the app. The default local path remains the target
directory package.

Alternatives rejected: treating the directory package as installer evidence
does not exercise NSIS file layout or the installed native payload; duplicating
the harness would create two drifting E2E implementations.

Evidence: the harnesses typecheck with the existing source, the CI YAML keeps
the override scoped to the Windows installer step, and the target-native
Windows runner remains the required environment for executing this branch.

## ADR-059 — Route provider authentication links through the shared URL boundary

Date: 2026-08-11

Context: Pi authentication notifications can contain browser URLs supplied by
the provider. The previous adapter accepted any `http:` or `https:` URL for
the renderer's external-link action, while Preview and Markdown already
rejected URLs containing userinfo.

Decision: OAuth and device-code links reuse `isAllowedPreviewUrl`, so only
credential-free HTTP(S) URLs cross the auth event boundary. Invalid or
userinfo-bearing links are omitted; the provider's redacted textual message
remains available to the user.

Alternatives rejected: a second protocol-only check would preserve a
credential-bearing URL leak and could drift from Preview/Markdown policy;
opening provider URLs directly from the renderer would bypass the main-process
external-navigation boundary.

Evidence: unit coverage rejects `javascript:` and userinfo-bearing auth links
and accepts a normal HTTPS device URL; the 59-test typecheck/lint/build,
regular Electron E2E, macOS lifecycle E2E, unsigned arm64 DMG/ZIP packaging,
ZIP/DMG integrity checks, packaged smoke, and packaged Preview/Terminal E2E
all passed after the change.

## ADR-060 — Expose durable Goal Ledger notes through a constrained action

Date: 2026-08-11

Context: The local Goal Ledger already persisted `decisions`, `constraints`,
and `boundaries` and injected them into later Pi turns, but the product had no
real mutation path for those fields. Leaving them write-only meant important
execution context could only be inferred from conversation history, which is
the state the Ledger is designed to outlive.

Decision: Add one typed Goal `note` action with an explicit kind of `decision`,
`constraint`, or `boundary`. The Goal panel exposes the action through a small
Update ledger control. GoalService redacts and bounds the text in the main
process, rejects empty notes and terminal Goals, deduplicates constraints and
boundaries, appends a rationale-bearing decision record, and writes a durable
checkpoint. The action cannot change Goal status, verification evidence,
acceptance criteria, or completion state.

Alternatives rejected: asking the model to reconstruct these fields from
conversation would fail across compaction and restart; allowing arbitrary
renderer patches would weaken the state-machine and credential boundary; using
notes to mark verification or completion would make evidence unauditable.

Evidence: the shared transition unit test covers all three note kinds and
state preservation, the SQLite integration test reopens the database and
checks the records plus checkpoints, and the IPC schema accepts only the
bounded discriminated action. Full typecheck, lint, test, E2E, and packaging
evidence is recorded in the implementation checkpoint after the release gate.

## ADR-061 — Use app-native forms instead of renderer prompt dialogs

Date: 2026-08-11

Context: Electron's renderer does not support `window.prompt()` reliably. The
first Goal note E2E surfaced the concrete runtime error `prompt() is not
supported`, which would also have affected Goal verification/completion and
Thread rename controls. A native `window.confirm()` archive dialog would also
make an otherwise consistent workspace action depend on platform dialog
behavior.

Decision: Goal verification commands, completion evidence, and Ledger notes
use controlled inline forms in the Goal panel. Thread rename and archive
confirmation use typed, focusable app-native dialogs rendered inside the
permission-modal visual boundary. The inputs remain renderer state only until
submitted through the existing typed main-process bridge; no native prompt or
confirm fallback is used.

Alternatives rejected: relying on Chromium prompt behavior would leave a
platform-specific broken path; relying on native confirm would make the UX
platform-dependent; moving these values into URL/query state would leak
user-entered commands or evidence; adding a second untyped IPC route would
weaken the existing validation boundary.

Evidence: the first E2E failure reproduced Electron's unsupported prompt
behavior; after the change the regular Electron E2E records a real Decision
note through the form, renames a Thread, and confirms archive through the
app-native dialog; the full 62-test, typecheck, lint, production build, macOS
arm64 DMG/ZIP, ZIP/DMG integrity, packaged smoke, and packaged
Preview/Terminal E2E gates passed.

## ADR-062 — Preserve provider attribution in Web Search results

Date: 2026-08-12

Context: The Web Search service already returned validated source URLs and
redacted snippets, but its shared result contract did not preserve which
user-configured provider supplied each result. The product specification
requires stable title, URL, snippet/content, and attribution fields.

Decision: `WebSearchResult` now requires an `attribution` string. Direct Brave
results are labeled `Brave Search` and Tavily results `Tavily`; the field is
returned through the existing main-process service and Pi custom tool payload.
URL validation, redaction, encrypted local credentials, and the no-ZoMi-proxy
boundary remain unchanged.

Alternatives rejected: dropping attribution would leave the stable tool
contract incomplete; deriving attribution in the renderer would make direct
provider provenance unreliable; adding a ZoMi aggregation service would
violate local-first boundaries.

Evidence: Web Search integration coverage asserts the Brave attribution and
continues to reject unsafe URLs and upstream HTTP failures; typecheck, lint,
62 tests, production build, regular Electron E2E, and refreshed macOS and
Windows-static packaging gates passed.

## ADR-063 — Make target-native Windows installer cleanup failure-safe

Date: 2026-08-12

Context: The Windows CI installer smoke is the required evidence path for
NSIS install, launch, packaged Preview/Terminal E2E, and uninstall. A failure
before the old cleanup statements could leave the installed ZoMi process or
temporary install directory alive and contaminate later runner steps.

Decision: Wrap the Windows installer smoke in PowerShell `try/finally`, kill
the exact launched process tree with `taskkill /T /F`, require an uninstaller
after a successful install, run it even when the launch/E2E path fails, and
preserve non-zero install/uninstall or leftover-directory results as hard
failures. Temporary user data is removed after the cleanup attempt.

Alternatives rejected: cleanup only on the success path would make failures
environment-dependent; force-removing the install directory without running
the generated uninstaller would not prove NSIS uninstall behavior; broad
process killing could terminate unrelated runner work.

Evidence: the workflow YAML parses locally and the target-specific cleanup
path is statically reviewed; target-native execution still requires the
Windows runner described in ADR-032.

## ADR-064 — Keep Web Search execution behind the agent permission boundary

Date: 2026-08-12

Context: Web Search is a network-capable tool and must be permission-gated.
The renderer had an unused direct `webSearch.search()` preload method and IPC
handler that could execute a configured provider request without the Pi custom
tool permission path.

Decision: Remove the unused renderer search method and IPC handler. Renderer
Settings receives only non-secret configuration metadata; actual Web Search
execution is performed by the main-process Pi custom tool (or a configured
MCP tool), where the existing network permission policy applies. The service
and stable result contract remain unchanged.

Alternatives rejected: keeping the unused bridge would leave a privileged
network capability outside the approval boundary; adding a second renderer
approval protocol would duplicate policy and increase attack surface; moving
search to a ZoMi backend would violate local-first requirements.

Evidence: source search confirms no renderer caller or `web-search:search`
handler remains; typecheck, lint, 62 tests, production build, Electron E2E,
and Electron smoke all passed after the change.

## ADR-065 — Allow Web Search credential removal from Settings

Date: 2026-08-12

Context: Web Search credentials are optional local secrets. Saving a key was
implemented through the main process and OS secure storage, but Settings did
not yet provide a way to disable the integration and delete the encrypted
local record. Leaving that record behind would make the user-visible
configuration and the actual local secret state diverge.

Decision: Add a typed `web-search:remove` main-process operation. It deletes
the `web_search` SQLite setting, returns only disabled/non-secret summary
metadata, and closes/reopens open Pi sessions so the configured `web_search`
custom tool is removed from active sessions immediately. Settings exposes the
operation as “Disable & Remove key”; the renderer never receives or stores the
secret.

Alternatives rejected: merely setting `enabled: false` would retain an
unneeded encrypted credential; deleting the record from the renderer would
break the main-process persistence boundary; waiting for the next session
open would leave the current Pi session with a stale network capability.

Evidence: the integration test verifies the encrypted setting is deleted and
the summary is disabled; the 63-test build, regular Electron E2E, macOS
lifecycle E2E, source/package smoke, macOS arm64 package, and refreshed
Windows x64 static package gates passed.

## ADR-066 — Activate Pi custom tools through the explicit allowlist

Date: 2026-08-12

Context: Pi 0.84.1 documents `createAgentSession({ tools })` as a complete
active-tool allowlist. ZoMi was registering MCP and Web Search definitions via
`customTools`, but the adapter's explicit list contained only the built-in
coding tools. The definitions therefore existed in the registry while never
becoming callable by the active Agent session.

Decision: Build the custom-tool list once in `packages/pi-adapter`, append every
registered custom tool name to the built-in allowlist, and pass both the
allowlist and definitions to Pi's public `createAgentSession` API. The adapter
does not modify Pi or widen renderer access; the existing main-process
permission hook remains the execution gate.

Alternatives rejected: removing the explicit built-in allowlist would make
tool exposure depend on Pi defaults; invoking `setActiveToolsByName` after
session creation would add a second lifecycle phase and could briefly expose
an incomplete registry; changing Pi internals or copying its source would
violate the integration boundary.

Evidence: the real stdio MCP runtime test now observes its `mcp__…` tool in an
open Pi session, the MCP removal path observes it disappear after session
refresh, and the Web Search integration test observes `web_search` active in a
real Pi session. The targeted suites passed after the correction.

## ADR-067 — Route MCP removal through AppRuntime session refresh

Date: 2026-08-12

Context: The renderer's MCP Remove action previously called `McpService`
directly. Disconnecting the server removed the transport but left already-open
Pi sessions with stale MCP tool definitions whose execution would fail against
the closed connection.

Decision: Add `AppRuntime.removeMcp`, make the IPC handler use it, delete the
configuration through `McpService`, and refresh every open Pi session through
the same lifecycle path used by MCP connect/disconnect and Web Search changes.
The renderer remains limited to the typed operation and never receives MCP
credentials or a Pi session object.

Alternatives rejected: leaving stale tools until the next Thread open would
make the visible registry disagree with active Agent capabilities; exposing a
renderer-side refresh would bypass the main-process session boundary; deleting
the SQLite row without disconnecting the transport would leak the child/server
resource.

Evidence: the real stdio MCP integration test confirms the tool is active
before removal, absent after removal, and the server metadata is gone; the
targeted integration suites passed.

## ADR-068 — Isolate MCP stdio connections by Project cwd

Date: 2026-08-12

Context: MCP stdio processes use their working directory for relative
workspace operations. The original connection map was keyed only by server ID,
so opening Project B closed or replaced Project A's process while already-open
Pi sessions still held a custom-tool closure identified only by that server ID.
That could execute a Project A tool call inside Project B.

Decision: Key each MCP connection by `(serverId, canonical Project cwd)` for
stdio transports. `connectEnabled` now retains independent children for every
open Project, `callTool` and `piTools` accept an owning Project cwd, and the
Pi custom-tool closure captures that cwd. Streamable HTTP remains one
Project-independent connection. The renderer's structural tool inspection
also passes the active Project ID through typed IPC so it cannot display a
different Project's stdio tool set accidentally.

Alternatives rejected: rebinding one global stdio process is a workspace
boundary violation; relying on the active server alone leaves existing Pi
sessions unsafe; duplicating MCP clients in the renderer would expose process,
network, and credential boundaries outside the main process.

Evidence: the real stdio integration test keeps two Project processes alive,
invokes both direct service calls and both Project-bound Pi tool closures, and
asserts the two cwd results remain distinct. The AppRuntime integration test
opens two real Pi sessions, confirms the MCP custom tool is active in both, and
asserts each invocation remains in its own workspace.

## ADR-069 — Scope MCP panel status to the active Project

Date: 2026-08-12

Context: After MCP stdio connections became Project-isolated, renderer tool
inspection was Project-scoped but the server summary still reported the most
recent global connection. A Project with no local stdio child could therefore
appear connected while its tool list was empty.

Decision: Pass the active Project ID through the typed `mcp:list` bridge and
return a Project-scoped server summary for the panel. A stdio server is shown
as connected only when that Project has its own canonical connection; HTTP
servers remain reusable across Projects. Per-Project connecting/error states
are retained with redacted messages so a failed child is not downgraded to a
misleading disconnected state. The no-Project service listing stays available
for aggregate diagnostics, and credentials never cross the bridge.

Alternatives rejected: leaving the global summary would mislead users about
which workspace can execute a tool; returning every Project's connection to
the renderer would expose unrelated workspace topology and duplicate rows;
making the renderer infer status from tool names would duplicate main-process
lifecycle state.

Evidence: the real MCP integration test asserts the first Project is connected
and the second is disconnected before the second child is opened, then asserts
both are connected after `connectEnabled` creates the second isolated child.
The same suite also asserts that an invalid Project-bounded stdio cwd remains a
redacted Project-scoped error after the panel-style `list(projectCwd)` reload.

## ADR-070 — Refuse integration refresh during an active Pi pass

Date: 2026-08-12

Context: MCP and Web Search settings changes rebuild custom tools by closing
and reopening open Pi sessions. Pi 0.84.1's public `AgentSession.dispose()`
aborts the active agent, bash, retry, and compaction work. Allowing a settings
action during streaming could therefore interrupt user work without an explicit
Stop action or a reliable UI-level explanation.

Decision: `AppRuntime` checks all open sessions before MCP connect/disconnect/
remove and Web Search save/remove operations, and rejects the configuration
change with a clear Stop-and-retry error while any pass is streaming. Idle
sessions continue through the existing refresh path and recover from their
persisted Pi session files. The same guard remains inside the refresh method as
a defense against future callers.

Alternatives rejected: disposing the session silently loses an active pass;
mutating the registry without refresh leaves stale custom tools; automatically
aborting would turn a settings action into an implicit Agent control action.

Evidence: the local AppRuntime integration test opens a real Pi session,
exercises the refresh guard while the session reports an active pass, verifies
the Web Search credential is not persisted, and restores/disposes the runtime
cleanly.

## ADR-071 — Use a platform-stable icon system for the ZoMi shell

Date: 2026-08-12

Context: The conversation shell and contextual rail used Unicode glyphs for
navigation and actions. Those glyphs vary across macOS and Windows fonts,
shift alignment at small sizes, and make accessible names depend on visible
decorative text. The product also needs a calm, dense coding-workspace
language without copying Codex brand assets.

Decision: Add the pinned `lucide-react@1.31.0` dependency and use its real SVG
icons for shell navigation, panel actions, Preview controls, Composer actions,
the Files tree, tool cards, MCP, and Terminal affordances. Keep the ZoMi-owned
Z mark and product copy unchanged. Renderer-only shortcut labels derive the
modifier from the platform, showing `⌘` on Apple platforms and `Ctrl` elsewhere.

Alternatives rejected: continuing with Unicode would preserve platform-specific
visual drift; handcrafted CSS/ASCII icons would be less consistent and harder
to audit; copying Codex icons or proprietary assets would violate the product
boundary.

Evidence: the real Electron screenshot after the change shows aligned light
and dark shell states; the file-tree follow-up removes the remaining
font-dependent disclosure/file glyphs. Typecheck, lint, 68 tests, regular
Electron E2E, source smoke, macOS lifecycle E2E, source-aligned unsigned arm64
DMG/ZIP packaging, package integrity/native payload checks, packaged smoke, and
packaged Preview/Terminal E2E pass.

## ADR-072 — Keep file preview language hints and paths inside the typed boundary

Date: 2026-08-12

Context: The Files panel could read a validated workspace file, but returned
only raw text and calculated display paths against the caller's lexical root.
On macOS, `/var` can resolve to `/private/var`, which made a valid workspace
file appear as a path containing `../../private/var`. The renderer also had no
contract-level language hint for a syntax-aware preview.

Decision: After the existing canonical and sensitive-path checks, FileService
returns a small `FileContent` value containing the workspace-relative path,
content, and a non-secret extension hint. Tree, read, and search results all
derive display paths from the canonical workspace root. The renderer uses the
existing highlight.js dependency for recognized languages and escapes plain
text before inserting highlighted markup; file content is not persisted or
made available through any broader filesystem API.

Alternatives rejected: deriving paths from the renderer's lexical Project path
would preserve the symlink leak in user-visible context; highlighting in the
main process would add unnecessary HTML generation to a privileged boundary;
storing previews in SQLite would duplicate workspace data and violate the
metadata/session separation.

Evidence: integration coverage verifies `src/app.ts` returns `language: "ts"`
and canonical `src/app.ts` paths for tree, read, and search, the Electron E2E
opens `.file-preview-code`, and the source-aligned arm64 package plus packaged
smoke/Preview/Terminal E2E pass.

## ADR-073 — Scope stateful context panels to the active Project

Date: 2026-08-12

Context: Files and the user Terminal are rendered in a persistent right rail
while the active Project can change without unmounting the rail. Retaining a
previous file preview or PTY session after that change would make the visible
workspace misleading; a terminal could also continue accepting input in the
old Project.

Decision: Files clears its selected content and cancels stale tree loads when
the Project changes. Terminal stops the old PTY, clears its output/input
state, rejects a late asynchronous start from the old Project before exposing
it, and accepts output only while the session is associated with the current
Project. The panel remains open so the user can intentionally inspect or start
the new Project's context.

Alternatives rejected: leaving the panel state intact risks cross-Project
actions; forcing the whole rail to unmount makes panel navigation jumpy and
does not itself guarantee process cleanup; persisting panel state would make
ephemeral workspace resources look durable.

Evidence: the regular Electron E2E switches Projects with a real selected
file and a live node-pty session, verifies the preview is cleared and the new
tree is loaded, then verifies the terminal returns to Start with no input
field until a new session is explicitly started. Typecheck, lint, 68 tests,
source Electron E2E/smoke/lifecycle, and the refreshed arm64 package gates
pass.

## ADR-074 — Canonicalize Pi tool paths at the adapter execution boundary

Date: 2026-08-12

Context: Pi's public coding tools accept relative or absolute structured paths,
and bash accepts arbitrary shell text. A lexical `workspace/linked/file` check
does not prove that `linked` is inside the Project when it is a symlink to an
external directory. Missing write targets and Pi-compatible `~`, `@`, and
`file://` forms also need the same normalization before policy evaluation;
shell variables and command substitutions cannot be safely canonicalized
without executing untrusted shell text.

Decision: Keep Pi unmodified and use its public `tool_call` extension as a
second execution gate. Structured `path` inputs are resolved using ZoMi's
normalized workspace path rules, then checked through canonical `realpath`
resolution; missing targets walk to the nearest existing parent and broken
symlinks are followed explicitly. Structured tools that resolve outside are
blocked regardless of the permission profile. Bash path-like arguments that
resolve outside use the existing explicit outside-workspace approval flow;
unresolved shell expansions enter that same flow, and Plan Mode still blocks
both cases. Resolution failures fail closed.

Alternatives rejected: lexical-only checks are bypassable through symlinks;
editing Pi's built-in tools or importing Pi private utility modules would
violate the integration boundary; an OS-level sandbox is outside MVP scope and
cannot replace the application-level policy evidence.

Evidence: the installed Pi 0.84.1 tool declarations confirm the six
structured `path` contracts. Adapter integration tests use a real Pi session,
POSIX symlink (or Windows junction mode) and an external file to verify all
six structured tools, including a missing write target, are blocked, while a
bash traversal and unresolved shell expansion are approval-gated. Unit
coverage verifies `~` and `file://` normalization; the 8-file, 72-test build,
source Electron E2E/smoke/lifecycle,
unsigned arm64 DMG/ZIP integrity/native checks, packaged smoke, and packaged
Preview/Terminal E2E all pass.

## ADR-075 — Make desktop controls keyboard-reachable and state-semantic

Date: 2026-08-12

Context: The shell already used stable SVG icons, but several small controls
still relied on visible glyphs or placeholder text for their accessible name.
Thread rename was only available through a double-click, dialog wrappers did
not consistently expose `dialog` semantics or Escape cancellation, and an
empty structured tool result could be mistaken for an in-flight call.

Decision: Keep the compact Codex-like visual language while adding explicit
accessible names, pressed/expanded state, dialog labels, Escape handling, and
keyboard-reachable Thread rename. Files, Terminal, Preview, MCP, Composer,
and Git controls use semantic labels without exposing secrets. Tool-card state
uses result presence rather than truthiness, so `{}` is a completed result.
Use native HTML semantics and the existing Lucide icons; do not add an
accessibility framework for these bounded interactions.

Alternatives rejected: relying on placeholders or tooltips alone fails for
keyboard and assistive-technology users; retaining double-click-only rename
leaves a required metadata action undiscoverable; truthiness-based tool state
misrepresents valid empty results.

Evidence: Electron E2E verifies the Message composer/send name, nested Files
directory `aria-expanded`, semantic file names, Terminal command label,
keyboard-reachable rename, and existing Project/Goal/Preview lifecycle. The
post-change 70-test build, source smoke/lifecycle, unsigned arm64 package
integrity/native checks, packaged smoke, and packaged Preview/Terminal E2E all
pass.

## ADR-076 — Share the canonical workspace boundary with Goal Verification

Date: 2026-08-12

Context: The Pi adapter already guarded structured tools and shell path-like
arguments after following symlinks, junctions, and nearest existing parents.
Goal Verification used only lexical command inspection, and synchronous Goal
progress bookkeeping could describe a linked external file even though the Pi
execution gate had rejected it. That split made the durable ledger and
verification evidence weaker than the actual tool boundary.

Decision: Keep the path policy in a Pi-independent shared module. Pi's public
`tool_call` gate and `AppRuntime.verifyGoal()` both use its canonical structured
and shell checks; unresolved POSIX/PowerShell variables, Windows `%VAR%`
expansion, command substitutions, and backticks enter the explicit
outside-workspace approval path. The synchronous
Goal progress callback uses the equivalent sync canonical check before
persisting `filesTouched`. Permission requests are registered before their
event is emitted so a synchronous consumer cannot race the pending map.

Alternatives rejected: duplicating the parser in AppRuntime would allow future
policy drift; trusting the Pi completion event would make the local ledger
depend on event provenance instead of enforcing its own invariant; executing a
shell command to resolve expansion would itself violate the untrusted-command
boundary.

Evidence: 72 tests pass, including Goal Verification approval denial through a
workspace symlink and exclusion of linked external files from Goal progress;
Pi adapter symlink, missing-target, and unresolved-expansion tests remain
passing. The full build, Electron E2E/smoke/lifecycle, unsigned arm64
DMG/ZIP integrity and native checks, packaged smoke, and packaged
Preview/Terminal E2E all pass.

## ADR-077 — Surface Files search read failures while tolerating only scan races

Date: 2026-08-12

Context: Files search previously converted every `readFile` failure into an
empty string. That made a permission error, an unexpected filesystem problem,
or a file disappearing during the scan indistinguishable from a successful
non-match, which is not acceptable on a required workspace path.

Decision: Files search skips only `ENOENT` and `ENOTDIR`, the two errors that
represent a file being removed or replaced during an active directory walk.
All other read failures propagate as a bounded generic error that does not
expose the file path or content. Sensitive files remain filtered before the
read attempt.

Alternatives rejected: treating every failure as an empty file hides actionable
workspace problems; failing the scan for a normal delete race makes the panel
fragile during active editing; exposing raw filesystem errors could disclose
more local path detail than the renderer needs.

Evidence: the integration suite verifies an unreadable POSIX file returns an
`EACCES` search error. The full 72-test build, source Electron E2E/smoke/
lifecycle, unsigned arm64 DMG/ZIP integrity/native checks, packaged smoke, and
packaged Preview/Terminal E2E all pass after this change.

## ADR-078 — Keep Goal Verification read-only in Plan Mode

Date: 2026-08-12

Context: Pi's public `tool_call` policy correctly blocks mutation, sensitive,
and outside-workspace operations while Plan Mode is active. Goal Verification
is also a shell execution path, but it previously evaluated only the selected
permission profile, so Full Access could turn a dangerous verification command
into an approval request during Plan Mode.

Decision: AppRuntime uses a Plan Mode-specific verification decision: shell-safe
inspection commands may run inside the workspace; dangerous/mutating and
sensitive commands are denied; outside-workspace and unresolved commands are
denied without an approval escape hatch. Normal Agent/Full Access verification
continues to use explicit approval for high-impact or uncertain commands.

Alternatives rejected: treating the verification panel as outside Plan Mode
would make the visible mode misleading; asking for approval would let a
mutation bypass the mode's core guarantee; reusing Pi's private helper would
violate the public SDK integration boundary.

Evidence: the integration suite proves `rm -f protected.txt` is skipped with
no permission request and the file remains present. The full 73-test build,
source Electron E2E/smoke/lifecycle, unsigned arm64 DMG/ZIP integrity/native
checks, packaged smoke, and packaged Preview/Terminal E2E all pass.

## ADR-079 — Exercise the approval dialog through a real renderer event chain

Date: 2026-08-12

Context: Unit and integration tests already proved that Pi and Goal
Verification request permission before high-impact execution. The regular
Electron E2E did not previously prove that a renderer-originated dangerous
verification command reached the visible approval dialog, that its accessible
copy was present, or that denial returned a durable skipped result without
breaking the subsequent safe verification flow.

Decision: Keep the normal E2E fixture provider-free and invoke Goal Verification
through the typed preload bridge. Start a dangerous command, assert the real
`Allow bash?` dialog and approval/confirmation reason, click Deny, assert
`skipped`, then continue the Goal and run the safe verification command. This
exercises the production event path without inventing an agent or storing a
provider secret.

Alternatives rejected: a renderer-only component test would not cover main
process permission ownership; approving the command would weaken the evidence
that denial prevents execution; adding a fake Agent would violate the Pi
integration boundary.

Evidence: `npm run e2e` passes with the real Electron permission dialog path;
the existing 73-test build, macOS smoke/lifecycle, and packaged release gates
remain the release evidence for the shipped application.

## ADR-080 — Classify script interpreters and nested shells as dangerous

Date: 2026-08-12

Context: The shell policy covered common direct mutations, package commands,
redirection, network tools, and sensitive paths, but a safe-classified command
such as `node -e` or `python -c` can perform arbitrary filesystem/process work
without containing a recognizable mutation verb. Nested shells and `xargs` /
`find -exec` provide similar ways to hide the eventual operation.

Decision: Treat interpreter execution modes, nested shell command modes,
PowerShell command modes, `xargs`, and mutating `find` actions as
`shell-dangerous`, so Agent requests approval and Read Only/Plan Mode refuse as
appropriate. Version/help queries remain safe for routine inspection. The
policy stays conservative and static; it never executes a command to infer its
risk.

Alternatives rejected: allowing arbitrary scripts because the visible command
does not contain `rm` would make prompt text an accidental permission bypass;
trying to parse every language would create false confidence; executing a
probe command would cross the untrusted shell boundary.

Evidence: unit coverage and a direct Pi adapter gate exercise interpreter,
nested-shell, version/help, and policy decisions; the real Electron permission
E2E remains passing after the safe verification command was changed to
`printf`/`echo`. The full 74-test
build, source smoke/lifecycle, unsigned arm64 DMG/ZIP integrity/native checks,
packaged smoke, and packaged Preview/Terminal E2E all pass.

## ADR-081 — Treat Windows environment expansion as unresolved shell input

Date: 2026-08-12

Context: Static shell path inspection already failed closed for POSIX variables,
PowerShell variables, command substitutions, and backticks. Windows `cmd.exe`
also expands `%VAR%` before the command runs; without recognizing that form,
`type "%OUTSIDE%\\secret.txt"` could look like a non-path token to the
workspace parser.

Decision: `%NAME%` references enter the same unresolved-expansion outside-
workspace approval path as other shell expansions. The policy does not attempt
to read the environment or expand the variable, because doing so would make
the result dependent on untrusted child-process state.

Alternatives rejected: expanding `%VAR%` in the main process could disagree
with the target shell and expose environment values; ignoring it would weaken
the Windows boundary; allowing only known variable names would be brittle and
could still miss user-defined escape paths.

Evidence: unit coverage and the real Pi adapter symlink/expansion integration
test cover `$VAR`, command substitution, and `%VAR%`; the full 74-test build
and macOS release gates pass. Windows target-native runtime evidence remains
explicitly deferred.

## ADR-082 — Reject credential-bearing URLs at the shared Preview boundary

Date: 2026-08-12

Context: Agent tool output can contain a localhost development URL, and the
renderer offers a one-click Preview action for that URL. HTTP(S) validation
already rejected userinfo, but a URL such as `http://localhost:3000/?token=…`
could still enter Preview state and become visible in the renderer.

Decision: The shared Preview URL validator rejects credential-named query
parameters and credential-shaped values in addition to URL userinfo. This
policy applies to Preview navigation, Markdown links, external-link handling,
OAuth links, and the local URL suggestion path. It fails closed without
attempting to redact a URL after navigation has already occurred.

Alternatives rejected: allowing arbitrary query parameters would make an
untrusted tool-output URL a credential transport into renderer state; stripping
only the query would silently change a user's development URL; validating only
the initial URL would leave redirects and in-page navigation inconsistent.

Evidence: unit coverage rejects `api_key`, `access_token`, and `token` URLs
while preserving ordinary HTTP(S) URLs. After the change, `npm run build`
(8 files, 74 tests), sequential `npm run e2e`, `npm run smoke`, and
`npm run e2e:lifecycle` passed; the regenerated unsigned arm64 DMG/ZIP passed
ZIP/DMG/native checks, packaged smoke, and packaged Preview/Terminal E2E.

## ADR-083 — Redact credential-shaped values in all Git Diff content

Date: 2026-08-12

Context: Git Diff already replaced complete diffs for conventional sensitive
paths such as `.env`, but a normal source or notes file can still contain an
API key or bearer token. The Diff panel is renderer-facing and does not pass
through the Pi tool event redaction path.

Decision: Apply the shared sensitive-text redactor to the complete sanitized
Git Diff output after sensitive-path sections are removed. This preserves
normal diff inspection while preventing common credential-shaped values from
being copied into renderer state.

Alternatives rejected: redacting only file names misses secrets committed in
ordinary files; hiding every diff would make the Git panel unusable; relying on
the provider or user prompt would violate the local renderer boundary.

Evidence: Git integration coverage now checks both a `.env` diff and
credential-shaped values in `notes.txt`; the full build and macOS Electron and
packaging gates passed after this change: 74 tests, source E2E/smoke/lifecycle,
unsigned arm64 ZIP/DMG/native checks, packaged smoke, and packaged
Preview/Terminal E2E.

## ADR-084 — Keep Pi compaction cancellation distinct from success

Date: 2026-08-12

Context: Pi's public `compaction_end` event exposes both `aborted` and an
optional error message. A cancelled compaction can have no error text, so a
renderer branch based only on `errorMessage` would falsely announce success.

Decision: Map compaction completion to a shared display state with three
outcomes: success, provider/error failure, and cancellation. Cancellation is
shown as an error-state system message that explains the existing context was
kept; it does not claim that a summary was written.

Alternatives rejected: treating every no-error event as success misleads users
after an explicit abort; treating cancellation as a generic provider failure
loses the actionable distinction; duplicating this branch in the renderer
would make later event consumers drift.

Evidence: unit coverage asserts all three display states, and the existing
Pi adapter event contract preserves `aborted` through the typed domain event.
After this change, `npm run build` passed with 75 tests; source E2E, smoke,
macOS lifecycle E2E, unsigned arm64 ZIP/DMG/native checks, packaged smoke, and
packaged Preview/Terminal E2E all passed.

## ADR-085 — Make live compaction verification opt-in and outcome-aware

Date: 2026-08-12

Context: The regular Electron E2E suite must not require a provider credential,
while a real compaction success needs enough provider-backed session history.
Pi also intentionally rejects a fresh short session rather than fabricating a
summary.

Decision: Extend the existing isolated credentialed provider harness with
`ZOMI_E2E_COMPACT=success|failure`. It invokes the typed `/compact` bridge and
asserts the corresponding renderer state; success is only expected when the
session has sufficient history, while failure explicitly checks the real Pi
short-session/provider error path. The normal no-credential E2E remains
deterministic and local.

Alternatives rejected: making every E2E run call a provider would violate the
local test boundary and spend user credentials; treating a short-session error
as success would conceal Pi's actual compaction semantics; adding a permanent
fake provider would not prove the production Pi path.

Evidence: the harness uses the public typed bridge and only logs the outcome
category. After adding it, typecheck, lint, all 75 tests, source
E2E/smoke/lifecycle, unsigned arm64 DMG/ZIP/native checks, packaged smoke, and
packaged Preview/Terminal E2E passed. Any live success result must still be
run explicitly with a user-owned provider credential.

## ADR-086 — Fail Windows packaging when the target-native PTY payload is incomplete

Date: 2026-08-12

Context: `node-pty` and `better-sqlite3` ship platform/architecture-specific
native files. Electron-builder can assemble a Windows directory package on a
non-Windows host from bundled prebuilds, but a missing PTY companion executable
would only be discovered at runtime.

Decision: Extend the existing public electron-builder `afterPack` hook with a
Windows target check for the selected `better-sqlite3` binary, `pty.node`,
`winpty-agent.exe`, and ConPTY `OpenConsole.exe`. The macOS spawn-helper check
remains unchanged. The check is packaging validation only; target-native
Windows runtime, installer, and uninstall tests remain in the Windows CI job.

Alternatives rejected: relying on the first terminal launch to reveal a
missing file makes release artifacts unsafe; checking only `ZoMi.exe` proves
the Electron shell but not native dependencies; copying a host build into the
package would violate target-native ABI requirements.

Evidence: the current x64 Windows directory package contains all four target
payload classes and the current macOS full release gates remain the required
runtime evidence for this host.

## ADR-087 — Parse MCP form arguments without corrupting Windows paths

Date: 2026-08-12

Context: The MCP form accepts a compact argument string. A plain whitespace
split corrupts quoted values and turns common Windows paths with spaces into
multiple arguments; treating every backslash as an escape also corrupts paths
such as `C:\\Program Files\\ZoMi`.

Decision: Keep the compact form but parse quotes and only interpret a
backslash as an escape when it precedes whitespace, quotes, or another
backslash. Ordinary Windows path separators remain literal, and malformed
quotes fail before the configuration reaches the main-process bridge.

Alternatives rejected: requiring JSON is too heavy for a small settings form;
blind whitespace splitting is not cross-platform; shell parsing would make the
UI depend on a platform shell grammar and could imply execution semantics.

Evidence: unit coverage exercises Windows paths, quoted values, escaped spaces,
and unterminated quotes; the existing main-process runtime validation remains
the final MCP configuration boundary. After the change, 77 tests, typecheck,
lint, production build, source E2E/smoke/lifecycle, packaged smoke, packaged
Preview/Terminal E2E, and refreshed macOS arm64 plus Windows x64 static package
checks passed; `npm audit --omit=dev` reported zero vulnerabilities.

## ADR-088 — Require Project scope for every stdio MCP process

Date: 2026-08-12

Context: A persisted MCP configuration may contain a stdio `cwd`. Allowing a
connection call without an active Project would make that string the only
scope for a new local process, even though the renderer-to-main call was not
bound to a workspace.

Decision: Reject every stdio connection that lacks an active Project. When a
Project is supplied, resolve the configured cwd and require its canonical path
to remain inside that Project. HTTP MCP remains cwd-independent because it
does not launch a local process.

Alternatives rejected: trusting the renderer to always pass a Project is not
an enforcement boundary; allowing an unscoped absolute cwd would violate the
workspace-first process policy; silently replacing an invalid cwd with the
Project root would hide a configuration error.

Evidence: the MCP integration suite now covers both unscoped stdio cwd
rejection and configured outside-workspace rejection; the architecture and
implementation status checkpoints describe the same main-process rule. The
full build passed with 78 tests, source Electron E2E/smoke/lifecycle checks,
refreshed unsigned macOS arm64 package integrity/native checks, packaged
smoke, and packaged Preview/Terminal E2E.

## ADR-089 — Render Git file states from the structured status contract

Date: 2026-08-12

Context: The Git service already returned per-file index and worktree state,
but the Diff panel only displayed an aggregate changed-file count and the
unified diff. That hid whether a change was staged, unstaged, untracked, or
otherwise modified during normal use.

Decision: Keep Git status structured in the main-process contract and render a
bounded per-file list in the Diff panel with human-readable staged/unstaged
labels. The existing unified diff remains separately redacted and the commit
button remains an explicit user action.

Alternatives rejected: parsing the diff text in the renderer would lose Git's
index/worktree distinction; showing only a count does not satisfy the product
status surface; automatically staging files would expand the commit boundary.

Evidence: the Electron E2E creates a real temporary repository, commits a
baseline, makes an unstaged edit, and verifies both the structured status row
and the changed diff text. After the change, typecheck, lint, 78 tests, source
E2E/smoke/lifecycle, refreshed unsigned macOS arm64 package integrity/native
checks, packaged smoke, and packaged Preview/Terminal E2E passed.

## ADR-090 — Treat Windows UNC paths as absolute workspace-boundary inputs

Date: 2026-08-12

Context: Windows supports UNC paths such as \\server\\share\\file.txt. The
existing cross-platform policy recognized drive-letter, POSIX, home, and
relative paths, but a UNC path could be missed by shell candidate extraction
and could be resolved as an ordinary relative string on a POSIX test host.

Decision: Recognize both \\server\\share and //server/share forms as Windows
absolute paths in the shared path policy. The same rule applies to Pi
@-prefixed absolute forms and remote file URLs such as file://server/share.
Structured tool inputs, file-service normalization, and shell path candidates
therefore fail the same workspace containment check; they cannot inherit the
active Project root as a relative prefix.

Alternatives rejected: relying only on path.resolve is host-dependent and does
not make the policy intent testable on macOS; treating UNC as a special
allowed root would violate Project scoping; silently normalizing it to a local
relative name risks an outside-workspace access.

Evidence: unit coverage rejects plain and @-prefixed UNC shell commands,
structured UNC paths, remote file URLs, and file-service normalization against
a POSIX fixture root; the same shared code runs under Windows CI.

## ADR-091 — Keep generic file attachments main-process validated and ephemeral

Date: 2026-08-12

Context: The Composer specification requires both image and file attachment.
Image input already has a Pi model capability gate, but generic file selection
also needs to avoid giving the renderer arbitrary filesystem access or allowing
a native dialog selection outside the active Project to become prompt context.

Decision: Add a typed `files.choose(projectId)` bridge. The main process opens a
single-file native chooser rooted at the active Project, then reads the selected
path only through `FileService.readAbsolute`. That method resolves symlinks,
requires canonical containment inside the Project, rejects sensitive paths and
directories, and keeps the existing 2 MB bound. The renderer stores only the
temporary `FileContent` chip until send; the shared prompt helper appends the
content to the actual Pi request, while ZoMi SQLite receives no attachment
contents. The renderer records the Project/Thread context before opening the
chooser and discards a result if navigation changed while the dialog was open.
Slash commands reject pending attachments so command semantics cannot silently
consume file data.

Alternatives rejected: reading the chooser result in the renderer would widen
the renderer's filesystem authority; passing an unchecked absolute path to Pi
would bypass workspace and sensitive-file policy; persisting attachment content
in ZoMi metadata would duplicate session data and violate the ephemeral Composer
boundary.

Evidence: unit tests cover prompt formatting and attribute escaping;
integration tests cover an in-workspace absolute selection, sensitive-file
rejection, and symlink escape rejection. After the change, 80 tests, typecheck,
lint, production build, source Electron E2E, and Electron smoke passed.

## ADR-092 — Cancel stale approval requests across Thread navigation

Date: 2026-08-12

Context: Tool approval is a main-process decision, but its visible dialog lives
in the renderer. A pending request can outlive a user switching Threads or
Projects; leaving that dialog visible could make an approval intended for the
old workspace look like an action for the new one.

Decision: The renderer accepts `permission.requested` only when its
`threadId` is the active Thread. Events for another Thread are immediately
cancelled, and an already-visible request is cancelled when navigation changes
its active Thread. The main permission promise therefore fails closed without
persisting an allow decision. This is distinct from an explicit user Deny.

Alternatives rejected: keeping the dialog visible relies on the user noticing
the old context; silently hiding it would leave the Pi tool waiting until a
timeout; reusing the request in the new Thread would cross the approval scope.

Evidence: the event handling and navigation effect are covered by typecheck,
lint, the full 80-test suite, source Electron E2E, and macOS packaged gates.

## ADR-109 — Make approval outcomes explicit at the ZoMi boundary

Date: 2026-08-12

Context: The product specification requires the approval system to distinguish
an explicit denial, a cancellation, and a later failed execution. A boolean
allow/block result is sufficient for Pi's public `tool_call` extension but is
not sufficient for the renderer's audit and recovery state.

Decision: Keep Pi's public callback boolean and add a main-owned
`permission.resolved` domain event with `approved`, `denied`, or `cancelled`.
Explicit Deny produces `denied`; user Cancel, Escape, stale Thread/Project
navigation, timeout, archive/delete, and shutdown produce `cancelled`. The
event contains only the Thread/request/tool identity and bounded tool name;
request arguments and reasons are not repeated. A real Pi tool error remains
represented by the existing tool completion error event.

Alternatives rejected: inferring denial from every failed tool card loses the
difference between permission and execution failure; making Pi own the
outcome would couple ZoMi's UI contract to Pi internals; storing raw request
inputs would expand the sensitive-data surface.

Evidence: focused integration coverage observes separate `approved`, `denied`,
and `cancelled` outcomes, typecheck and lint pass, and the full
source/Electron/packaged gate is recorded in `docs/IMPLEMENTATION_STATUS.md`.

## ADR-110 — Persist permission outcomes through Pi's public message hook

Date: 2026-08-12

Context: `permission.resolved` is a live domain event, but a resumed Thread
reconstructs tool cards from Pi's persisted `toolResult` messages. If a blocked
result has only `isError: true`, restored history cannot distinguish Denied or
Cancelled from a real tool failure. Changing Pi's public `tool_call` reason to
carry an application marker would break the public contract and leak an
implementation detail to the model and users.

Decision: Keep the original Pi `{ block, reason }` result unchanged. The
adapter records a bounded outcome by the Pi `toolCallId`, and its extension
registered with Pi's public `message_end` hook adds a private metadata field to
the finalized `toolResult` before Pi persists it. History normalization reads
that field, maps it to ZoMi's structured `permissionOutcome`, and removes the
private field before renderer display. Live tool completion events use the
same in-memory map. The marker is adapter-owned, bounded to the active session,
and never placed in renderer storage or logs.

Alternatives rejected: encoding the outcome in `reason` changes a documented
Pi surface and makes provider-visible error text unstable; relying only on a
live `permission.resolved` event loses the state on restart; modifying Pi
internals or parsing CLI output violates the integration boundary.

Evidence: Pi 0.84.1 installed types expose `message_end` replacement and its
session implementation applies the replacement before `SessionManager`
persists the message. Tests cover public reason compatibility, live denied
completion, restored cancelled history, metadata stripping, rejection of
ordinary output that resembles a marker, and redaction. The source gate passed
105 tests, typecheck, lint, production build, source
Electron E2E, lifecycle E2E, and smoke; the unsigned arm64 package passed
packaged smoke, Preview/Terminal E2E, integrity, native payload, and audit
checks. Windows runtime and live image-provider evidence remain open.

## ADR-093 — Delete Threads through a recoverable Pi-session boundary

Date: 2026-08-12

Context: The product specification requires both safe archive and delete for
Threads. Pi's public `SessionManager` surface provides open/resume/close but
does not expose a public delete operation. The interactive Pi implementation
has an internal file-deletion helper, but importing or copying that internal
behavior would violate the public SDK integration boundary and make deletion
dependent on Pi internals.

Decision: ZoMi exposes a confirmed main-process `deleteThread` operation. It
stops an in-flight Agent pass when necessary, closes the target session,
collects persisted session references from the other local Threads, and passes
the target path to a `SessionFileService`.
That service resolves the path, requires a regular file inside Pi's default
local sessions directory, rejects a path still referenced by another Thread,
and calls an injected platform Trash operation. Electron production wiring
uses `shell.trashItem`, so deletion is recoverable through the user's system
Trash rather than permanent unlink. Only after the Trash operation succeeds
does SQLite delete the Thread; foreign-key cascades remove its Goal and
checkpoint metadata. A Thread with no session file deletes only its local
metadata. Any failure leaves metadata available for retry.

Alternatives rejected: permanently unlinking the JSONL file would make an
ordinary UI action destructive; deleting only SQLite metadata would orphan
conversation history; relying on Pi's private helper would violate the public
SDK boundary; deleting a shared or outside path could affect another Thread or
user data.

Evidence: the SessionFileService integration tests cover in-boundary Trash,
outside-path rejection, shared-reference rejection, and a symlinked parent
that resolves outside the canonical sessions directory; AppRuntime coverage
verifies Thread/Goal cascade and metadata retention when the platform Trash
fails; Electron E2E covers the visible confirmation and removal flow. The
final post-change gate passed typecheck, lint, 83 tests,
source E2E, macOS lifecycle E2E, source smoke, unsigned arm64 DMG/ZIP
packaging, packaged smoke, and packaged Preview/Terminal E2E.

## ADR-094 — Recover renderer failures without exposing raw error details

Date: 2026-08-12

Context: The renderer contains many user-facing views and renders untrusted
provider/tool-derived data. A rare component render exception should not leave
the entire application as an unrecoverable blank window, but raw exception
details can contain prompt, tool, or provider content and must not be shown or
logged as a diagnostic shortcut.

Decision: Wrap the React application in a class error boundary. On an
unexpected render failure it shows a branded, generic recovery page with an
explicit reload action. The boundary does not render the exception or
component stack and does not write it to the console; the main-process SQLite
metadata and Pi session files remain the recovery source of truth after reload.

Alternatives rejected: allowing a blank renderer would make local recovery
depend on manually restarting the whole app; rendering raw error text could
leak provider/tool content; rebuilding application state in the renderer would
duplicate the durable persistence boundary.

Evidence: the boundary is included in the production renderer bundle; the
post-change typecheck, lint, 83-test build, source Electron E2E, lifecycle E2E,
source smoke, unsigned arm64 DMG/ZIP packaging, ZIP/DMG integrity, packaged
smoke, and packaged Preview/Terminal E2E all passed.

## ADR-095 — Normalize persisted Pi history at the adapter boundary

Date: 2026-08-12

Context: Pi 0.84.1's public session messages represent tool calls as
`toolCall` content blocks inside an assistant message and tool results with
the `toolResult` role. ZoMi's live domain events already render these as one
structured tool card, but the previous resume path returned redacted raw
messages to the renderer, which only understood ZoMi's generic `tool` role.
That meant a resumed Thread could lose historical tool cards even though Pi
still had the complete session.

Decision: Normalize persisted Pi messages inside `packages/pi-adapter` before
they cross the application boundary. User, assistant text/thinking/image
content, assistant tool calls, and matching `toolResult` messages become
ZoMi `AgentMessage` values; call/result pairs are joined by `toolCallId`.
The adapter applies the existing recursive redaction to the whole persisted
message and to tool arguments/results. The typed IPC contract therefore
returns `AgentMessage[]`, and the renderer has no Pi-specific role or content
shape knowledge.

Alternatives rejected: returning `unknown[]` and teaching React every Pi
message shape would violate the adapter boundary and duplicate provider-engine
logic; storing a second conversation copy in SQLite would conflict with Pi's
session source of truth; dropping tool results would make restart/resume
visibly incomplete.

Evidence: the integration regression covers a public Pi-shaped assistant
toolCall plus `toolResult`, verifies the joined tool card and recursively
redacted arguments/results, and asserts the original credential-shaped token
does not cross the adapter. The post-change gate passed typecheck, lint, 84
tests, production build, source Electron E2E/lifecycle/smoke, unsigned arm64
DMG/ZIP packaging, packaged smoke, and packaged Preview/Terminal E2E.

## ADR-096 — Keep first-run Thread creation fail-safe and discoverable

Date: 2026-08-12

Context: The Codex-like first-run workspace showed the global `New Thread`
action before a Project had been selected. The handler already returned
without mutating state in that situation, but the visually enabled button
suggested that the action was available and gave no explanation when clicked.

Decision: Disable the sidebar `New Thread` button until an active Project is
selected, provide a short prerequisite tooltip, and keep the existing
keyboard shortcut handler as a no-op until the same precondition is met. Once
a Project is active, the control returns to its normal enabled state. This
keeps the first-run hierarchy focused on `Open Project` without changing the
multi-Thread workflow.

Alternatives rejected: leaving the button enabled would expose a dead-end
interaction; removing the action entirely would make the selected-Project
workflow less discoverable; showing an error after click would add noise for a
state that can be represented directly by the control.

Evidence: the current Electron screenshot audit captures first-run and active
workspace states, and `scripts/e2e.ts` asserts the button is disabled before a
Project exists and enabled after selection. The follow-up typecheck, lint,
84-test build, source E2E, lifecycle/smoke, unsigned arm64 package,
packaged smoke, packaged Preview/Terminal E2E, ZIP/DMG integrity, and current
Windows static payload inspection all passed. Windows runtime/installer and
live image-provider validation remain explicitly outside this checkpoint.

## ADR-097 — Upgrade the development runner to remove its esbuild advisory

Date: 2026-08-12

Context: A clean dependency audit found one low-severity advisory in the
development-only dependency tree. `tsx@4.21.0` resolved `esbuild@0.27.7`, whose
known issue concerns arbitrary file reads by the Windows development server.
Production dependencies had no vulnerabilities, but the repository also uses
the runner for target-native Electron E2E and smoke verification.

Decision: Pin the current npm stable `tsx@4.23.12`. Its declared dependency
uses `esbuild~0.28.0`, and the lockfile now resolves the patched esbuild line.
No runtime agent or renderer dependency was changed.

Alternatives rejected: ignoring the low advisory would leave a known issue in
the verification toolchain; adding a broad npm audit override would hide the
affected package without updating it; upgrading the whole Vite/Electron stack
would create unnecessary compatibility risk for an unrelated development
runner.

Evidence: `npm install --save-dev --save-exact tsx@4.23.12` completed, `npm
audit` and `npm audit --omit=dev` report zero vulnerabilities, and the full
typecheck/lint/test/build and Electron gates are rerun after this dependency
change.

## ADR-098 — Treat Electron native rebuild as part of clean-install verification

Date: 2026-08-12

Context: A clean `npm ci` installs JavaScript dependencies successfully, but
Electron native modules must be rebuilt for the active Electron ABI and target
architecture. Running the Electron checks before that rebuild produced an
incomplete Electron install and a `node-pty` `posix_spawnp` failure. The
failure is an environment/setup issue, not a reason to weaken the terminal
integration tests.

Decision: The documented local verification sequence is `npm ci`, then
`npm run rebuild:native`, with the explicit target architecture when packaging.
Development, tests, smoke checks, and packaging use that rebuilt dependency
tree.

Alternatives rejected: skipping PTY checks would hide a required MVP path;
running rebuild concurrently with tests is nondeterministic; adding a hidden
postinstall rebuild to every npm operation would make installs slower and less
predictable.

Evidence: serial clean install followed by `npm run rebuild:native` completed for
Electron 43 arm64. The rebuilt tree passed the 84-test build, source E2E,
lifecycle/smoke, unsigned macOS package, packaged smoke, packaged
Preview/Terminal E2E, and ZIP/DMG integrity checks.

## ADR-176 — Preflight Electron after clean install before parallel tests

Date: 2026-08-13

Context: after a clean `npm ci`, Electron's package install script can still be
finishing its platform binary extraction when Vitest starts multiple workers.
Those workers can concurrently invoke Electron's installer and race while
creating the same macOS app bundle directory, producing a false test failure
(`Contents` already exists) even though the binary eventually becomes valid.

Decision: add the single-process `verify:electron` preflight to the standard
`test` and `rebuild:native` commands. It loads Electron through its public npm
entry point and runs the binary's `--version` before any parallel test worker
or native rebuild starts. The check is a setup gate, not a product mock or a
runtime bypass.

Evidence: the original clean-install race was reproduced immediately after
`npm ci`; after the preflight was added, `npm test` passed all 165 tests and
`npm run rebuild:native` completed for Electron 43 arm64. The documented clean
install path now exposes the setup requirement explicitly.

## ADR-099 — Reconcile asynchronous Thread history with live events

Date: 2026-08-12

Context: Pi session history is persisted in the main process, while streaming
domain events can reach the renderer before the asynchronous `agent:open`
response returns. Replacing the renderer message list with a late history
snapshot could remove a live assistant delta or tool card. Pi may also settle
an assistant message before a subsequent tool execution, so message completion
is not equivalent to the end of an Agent pass.

Decision: The renderer associates history responses with the active Thread and
a request generation, ignores stale responses, and merges live messages by
message ID into the persisted snapshot. Agent running and compaction flags are
stored per Thread and are changed by normalized session status/compaction
events; message completion does not clear the busy state.

Alternatives rejected: replacing all live state with history is visibly lossy;
keeping one global busy flag makes switching Threads report the wrong session;
deriving pass completion from assistant message order depends on Pi internals
and breaks when tools or follow-ups run after that message.

Evidence: unit coverage verifies late-history preservation and tool-card
upsert behavior. The resulting source gate passed 86 tests, typecheck, lint,
Electron E2E, macOS lifecycle/smoke, unsigned arm64 packaging, packaged
Preview/Terminal E2E, ZIP/DMG integrity, and native payload checks.

## ADR-100 — Reset the Goal no-progress guard after a passed verification

Date: 2026-08-12

Context: The Goal Ledger tracked consecutive failed or skipped verification
attempts so a stalled execution could become durably blocked. Before this
checkpoint, a passed verification did not clear that counter. A Goal could
therefore accumulate failures, pass a later verification, and still become a
false blocker after one subsequent failure.

Decision: A passed verification clears `consecutiveNoProgress`. A failed or
skipped verification increments the counter only when the execution has not
made verified workspace progress; three consecutive non-passing records or
three no-progress attempts still create the durable blocker. The ledger keeps
the full verification history and audit checkpoints, so resetting the guard
does not erase evidence.

Alternatives rejected: leaving the counter untouched makes recovery from a
real successful check unreliable; resetting on every verification would hide
stagnation; deleting old verification records would weaken Goal auditability.

Evidence: the integration regression covers failure, failure, pass, and later
failure sequencing. The latest macOS gate passed typecheck, lint, 87 tests,
production build, source and packaged Electron E2E, lifecycle/smoke checks,
unsigned arm64 DMG/ZIP packaging, ZIP/DMG integrity, native payload checks,
and `npm audit --omit=dev` with zero vulnerabilities.

## ADR-101 — Treat Pi `agent_settled` as the only idle boundary

Date: 2026-08-12

Context: Pi 0.84.1 emits `agent_end` when the current agent loop finishes, but
the public `AgentSession` can still drain queued follow-ups and perform
automatic compaction or retry work. ZoMi previously mapped both `agent_end`
and `agent_settled` to `idle`, which could move an executing Goal into Verify
while Pi still had work in flight.

Decision: The Pi adapter ignores `agent_end` for normalized idle state and
emits `agent.status: idle` only after the public `agent_settled` event. The
Thread remains running across the whole AgentSession pass, while the existing
tool and compaction events continue to stream independently.

Alternatives rejected: using `agent_end` would make Goal verification race
queued work; inferring idleness from assistant message completion would depend
on Pi internals and fails around tools; adding a ZoMi timer would be
nondeterministic and could hide active work.

Evidence: the installed Pi 0.84.1 declaration and implementation document the
two lifecycle boundaries, and a regression test exercises `agent_start`,
`agent_end`, and `agent_settled` in sequence. The resulting source gate passed
88 tests, typecheck, lint, production build, source Electron E2E, lifecycle and
smoke checks, then a freshly rebuilt unsigned arm64 package passed packaged
smoke, real Preview/Terminal E2E, ZIP/DMG integrity, and native payload checks.

## ADR-102 — Preserve final Pi provider errors through the settled boundary

Date: 2026-08-12

Context: Pi's public agent core encodes provider/runtime failures as an
assistant message with `stopReason: "error"`. `AgentSession.prompt()` may still
perform retry or compaction work, so treating the first error-shaped message
as a settled failure would block Goals that are about to recover. Conversely,
waiting for `agent_settled` without retaining the error would incorrectly move
the Goal to Verify.

Decision: The adapter clears a pending error at each `agent_start`, records an
error-shaped final assistant message only when the corresponding `agent_end`
has `willRetry: false`, and converts it to a redacted normalized error status
at `agent_settled`. AppRuntime's existing error handler then persists a Goal
blocker only when the Goal is still executing. User aborts remain explicit
pause/stop flows and retry-recovered turns settle as idle.

Alternatives rejected: relying on `prompt()` rejection misses Pi-encoded
provider failures; blocking at `agent_end` races Pi retries and compaction;
turning every settled pass into Verify hides provider failure and misleads the
user about acceptance evidence.

Evidence: adapter tests cover the `agent_start` → `agent_end` with
`willRetry: false` → `agent_settled` sequence and redaction. The AppRuntime
integration test verifies a durable redacted Goal blocker. The final macOS
gate passed 90 tests, typecheck, lint, production build, source and packaged
Electron E2E, lifecycle/smoke checks, unsigned arm64 packaging, ZIP/DMG
integrity, native payload checks, and npm audits with zero vulnerabilities.

## ADR-103 — Pause durable Goals before application shutdown

Date: 2026-08-12

Context: Window close already paused executing Goals, but Electron's
`before-quit` path previously disposed the runtime directly. Cmd+Q or OS
shutdown could therefore leave a durable Goal in `executing`, especially when
its Pi session was not open in the current runtime. That state could be
mistaken for active unattended work after the next launch.

Decision: `before-quit` first calls a dedicated AppRuntime shutdown pause path,
then disposes Pi sessions and SQLite. The path scans all durable Threads and
pauses every executing Goal, aborting an in-flight Pi pass when one is open;
Goals without an open session are still paused. The pause reason is persisted
in `nextAction`, and normal startup recovery remains explicit rather than
auto-resuming work.

Alternatives rejected: relying on `BrowserWindow`'s `closed` event misses
application quit; scanning only `openThreads` misses dormant durable Goals;
disposing Pi first can lose the opportunity to distinguish a safe user stop
from an interrupted Goal pass.

Evidence: the local-services regression covers both an opened and an unopened
executing Goal and verifies both are durably paused before runtime disposal;
the focused local-services suite now covers shutdown, archive race safety,
and Ledger redaction in 35 tests. The final source/package gate passed 94
tests, typecheck, lint, production build, source and lifecycle E2E, source and
packaged smoke, real packaged Preview/Terminal E2E, ZIP/DMG integrity, arm64
native payload checks, and both npm audit modes with zero vulnerabilities.

## ADR-104 — Make Thread archive a terminal runtime operation

Date: 2026-08-12

Context: Archiving a Thread by changing only its SQLite status left an open Pi
session and could allow a late `agent.*` event to write `running` back into the
Thread. An executing Goal could also remain active after the user had hidden
the Thread.

Decision: AppRuntime archive first denies pending approvals, stops an active Pi
pass, pauses an executing Goal, closes the session, clears Plan Mode and
runtime tracking, and only then persists `archived`. An `archivingThreads`
guard ignores Agent lifecycle events during that operation, and archived
Threads cannot open a Pi session until explicitly restored. The persisted Pi
session reference is retained so restore remains possible.

Alternatives rejected: a database-only archive would leave work running;
deleting the Pi session reference would make restore destructive; relying only
on final event ordering would leave a race at the archive boundary.

Evidence: integration tests cover active archive cleanup and a late running
event; the focused local-services suite passed 35 tests and the final macOS
package gate passed as recorded in `docs/IMPLEMENTATION_STATUS.md`.

## ADR-105 — Sanitize the durable Goal Ledger at every persistence boundary

Date: 2026-08-12

Context: Goal objective and action payloads can originate in renderer IPC, while
verification and provider diagnostics can include untrusted output. Redacting
only streamed Agent events would leave long-lived SQLite Goal state and future
Pi context as a credential leak path.

Decision: GoalService normalizes, redacts, and bounds all renderer-controlled
Goal text before state transitions and checkpoint inserts. It also sanitizes
legacy records when they are read and migrates the cleaned state back to
SQLite. Verification output and blocker evidence remain bounded, and empty
post-redaction text is rejected where the field is required.

Alternatives rejected: renderer-only validation does not protect direct main
process callers or legacy data; relying on Pi event redaction does not cover
Goal actions and checkpoints; storing unlimited evidence would make local
context and database growth unbounded.

Evidence: integration tests cover new and legacy Ledger records, including
objective, criteria, verification, checkpoint, blocker, and completion paths;
the focused suite passed 35 tests and the full source/package gate passed 95
tests with typecheck, lint, E2E, packaging, integrity, native payload, and
audit evidence.

## ADR-106 — Evaluate Goal verification and completion in the main process

Date: 2026-08-12

Context: A Goal verification command is a real process with a permission
decision and exit result. Letting the renderer or an Agent message submit a
terminal `complete` action would make the acceptance boundary depend on UI
state or model claims rather than evidence.

Decision: AppRuntime serializes verification runs per Thread and evaluates the
redacted result after the verification service exits. A passing result completes
only when every required criterion is satisfied; a failed result transitions to
a bounded application-managed repair pass; a permission-skipped result creates
a durable blocker. The renderer-facing Goal dispatch schema excludes both
verification and completion actions; only the main-process evaluator can
persist completion evidence. Existing repeated-failure/no-progress guards
remain authoritative.

Alternatives rejected: renderer-owned completion is forgeable; automatically
looping verification would create unattended execution and hide permission
decisions; treating every pass as completion ignores explicit acceptance
criteria.

Evidence: integration coverage verifies automatic completion, skipped-command
blocking, bounded repair prompting, concurrent verification rejection, and
renderer completion rejection. The final source gate passed 99 tests,
typecheck, lint, and production build; source/lifecycle Electron E2E and
source smoke passed; and a freshly rebuilt unsigned arm64 DMG/ZIP passed
packaged smoke, real packaged Preview/Terminal E2E, ZIP/DMG integrity, native
payload checks, both npm audit modes with zero vulnerabilities, and a precise
no-residual-process check. Windows and live image-provider evidence remain
intentionally open.

## ADR-107 — Keep the Codex-like interaction grammar within ZoMi's identity boundary

Date: 2026-08-12

Context: The user wants the desktop surface to feel as familiar as Codex, while
`ZOMI_SPEC.md` requires ZoMi to retain its own brand and not copy Codex logos,
proprietary assets, or brand resources.

Decision: Preserve the conversation-first grammar that is useful for coding
work: compact Project/Thread navigation, a quiet graphite token layer, one
dominant composer, restrained borders, keyboard-visible controls, and a
full-height contextual tool rail. Keep the Z mark, ZoMi copy, local-first
messaging, Goal/MCP/Preview surfaces, and capability labels product-owned.
Validate the result with real Electron captures in light and dark themes;
the app-internal Browser's `file://` policy limitation is recorded separately
and is not replaced by an unverified accessibility claim.

Alternatives rejected: copying Codex artwork or proprietary resources would
violate the product specification; using a dashboard-style redesign would
weaken the conversation-first coding workflow; treating a browser-policy
failure as visual evidence would be misleading.

Evidence: fresh macOS captures cover welcome, light Thread, dark Thread, and
dark Goal states in `docs/ui-audit-01-welcome.png` through
`docs/ui-audit-04-dark-goal.png`. The source and packaged Electron gates remain
green at 99 tests, with Windows and live image-provider validation explicitly
open.

## ADR-108 — Keep Goal plan edits safe and evidence-independent

Date: 2026-08-12

Context: `ZOMI_SPEC.md` requires users to safely edit a Goal, but accepting a
renderer-provided replacement GoalState would let stale or fabricated
criterion/task evidence survive a plan change, or let an edit mutate a live
execution pass.

Decision: Add a typed `edit` Goal action owned by the main-process state
machine. It is accepted only in planning, paused, or blocked states. Objective,
criteria, and tasks are redacted and bounded at the GoalService boundary;
unchanged entries retain their evidence, changed entries reset to pending with
empty evidence, and satisfied criteria/completed tasks cannot be removed or
renamed. The renderer exposes a compact line-oriented form and cannot submit
verification or completion actions.

Alternatives rejected: renderer-side state replacement is forgeable; allowing
live execution edits could invalidate the current verification pass; clearing
all evidence would make harmless objective edits unnecessarily destructive.

Evidence: unit and integration tests cover state restrictions, evidence reset,
redaction, persistence, and protected completed work; Electron E2E exercises
the planning edit form before Goal start. The source gate passed 101 tests,
typecheck, lint, and production build. The rebuilt unsigned arm64 DMG/ZIP
passed packaged smoke, real packaged Preview/Terminal E2E, ZIP/DMG integrity,
arm64 native payload inspection, both npm audit modes with zero vulnerabilities,
and the no-residual-process check. Windows and live image-provider validation
remain explicitly open.

## ADR-111 — Require a visible confirmation step before Git commit

Date: 2026-08-12

Context: Git commit is a local, state-changing operation. The Diff panel already
called the action explicit, but its single click immediately invoked the main
process and did not give the user a separate review point or make the staged-only
scope visible.

Decision: The Diff panel now requires the user to enter a message, choose
`Review commit`, and then choose `Confirm commit` in a modal that states that
only already-staged changes will be included. Cancelling the modal never calls
the Git IPC method. The existing main-process GitService remains responsible for
the actual bounded `git commit` invocation, output redaction, and error handling;
this UI step is an additional user-intent boundary rather than a replacement for
service validation.

Alternatives rejected: one-click commit makes accidental local history changes
too easy; silently staging all changes would change repository state beyond the
user's explicit selection; moving confirmation into renderer text without a
separate action would not provide useful evidence of intent.

Evidence: the real Electron E2E stages a temporary fixture and verifies that
Cancel leaves the repository's `HEAD` at `E2E baseline`, while Confirm creates
the local `E2E explicit commit`. The post-change source gate passed typecheck,
lint, all 107 tests, production build, source E2E, macOS lifecycle E2E, and
source smoke. The rebuilt unsigned arm64 DMG/ZIP passed packaged smoke, real
packaged Preview/Terminal E2E, ZIP/DMG integrity, darwin-arm64 native payload
and executable spawn-helper checks, native build-directory hygiene, both npm
audit modes, secret scanning, and the no-residual-process check. Windows
target-native runtime/installer/PTY evidence and live image-provider
validation remain explicitly open.

## ADR-112 — Use real local SDK fixtures for offline integration evidence

Date: 2026-08-12

Context: Electron E2E must prove daily-use boundaries without depending on a
ZoMi-operated service or an external account. A permanently mocked MCP server,
provider result, or Git repository would not prove the production integration
path and would violate the repository's no-fake-core-path rule.

Decision: Offline E2E uses temporary local resources whose protocol boundary is
real: the MCP fixture is an actual `@modelcontextprotocol/sdk` stdio server,
Git checks run against a temporary repository, and Preview/Terminal use real
loopback HTTP and node-pty processes. Web Search's focused execution test uses
the production adapter with dependency-injected transport only at the network
edge, while preserving the real tool contract, redaction, and result mapping.
The installed Pi catalog is used for the default-model persistence assertion;
no model list is hard-coded into the test.

Alternatives rejected: a renderer-only assertion would miss main-process
connection and persistence behavior; a fake MCP transport would not exercise
discovery/schema mapping; credentialed search in the regular suite would leak
secrets and make local verification nondeterministic; a permanent mock agent
would hide Pi integration failures.

Evidence: the current Electron E2E saves, connects, discovers, disables, and
removes the real stdio MCP fixture in the active Project; the same run verifies
Git Cancel/Confirm history and default Pi model reload persistence. The focused
Web Search suite executes the registered `web_search` tool and receives a mapped
source result. The final source gate passed 107 tests, typecheck, lint,
production build, source/lifecycle E2E, and smoke; the rebuilt unsigned arm64
package passed packaged smoke, Preview/Terminal E2E, integrity, native payload,
audit, secret-scan, and no-residual-process checks. Windows target-native and
live image-provider evidence remain open.

## ADR-113 — Lock Pi queued follow-up behavior at the adapter boundary

Date: 2026-08-12

Context: The composer exposes Queue while Pi is streaming. Pi 0.84.1's public
`AgentSession.prompt` API requires a streaming behavior for an in-flight
request; omitting it would either reject the call or change the user's queued
follow-up into an unsafe concurrent prompt. The adapter must own this Pi detail.

Decision: `PiAdapter.prompt` sends streaming requests with the public
`{ streamingBehavior: "followUp" }` option and sends idle requests through the
normal prompt path. The renderer remains Pi-agnostic and only exposes the Queue
affordance. No CLI parsing or Pi source modification is introduced.

Alternatives rejected: calling `prompt` without the option is rejected by the
installed SDK while streaming; using the steer mode would interrupt the active
agent rather than queue a follow-up; exposing Pi's session object to the
renderer would violate the process boundary.

Evidence: the adapter integration test creates the installed Pi session setup
and verifies both public prompt call shapes at the test seam. The post-change
source gate passed 107 tests, typecheck, lint, production build, source
Electron E2E, lifecycle E2E, and smoke; the rebuilt unsigned arm64 package
passed packaged smoke, Preview/Terminal E2E, ZIP/DMG integrity, native payload
and layout checks, both npm audit modes, secret scanning, and the
no-residual-process check. Windows target-native and live image-provider
evidence remain open.

## ADR-114 — Expose Pi steer separately from queued follow-up

Date: 2026-08-12

Context: The installed Pi SDK exposes two distinct in-flight message modes:
`steer` interrupts before the next LLM call, while `followUp` waits until the
current turn finishes. A single Queue control cannot express both user intents,
and silently treating an interrupt as a follow-up makes the agent feel
unresponsive during corrective coding work.

Decision: Add a typed main-process `agent:steer` path backed by the public
`AgentSession.steer()` API. The busy Composer exposes `Steer`, `Queue`, and
`Stop` separately. Steer is rejected when the session is idle; Queue continues
to use `prompt(..., { streamingBehavior: "followUp" })`. Both paths retain the
same attachment capability check and redacted error handling.

Alternatives rejected: mapping Steer to abort would lose the user's correction;
mapping it to Queue would delay urgent instructions; adding a renderer-side
Pi session reference would violate context isolation and the adapter boundary.

Evidence: the adapter integration regression creates the installed Pi session
setup and verifies the public follow-up and steer call shapes. The post-change
source gate passed 107 tests, typecheck, lint, production build, source
Electron E2E, lifecycle E2E, and smoke; the rebuilt unsigned arm64 DMG/ZIP
passed packaged smoke, real packaged Preview/Terminal E2E, ZIP/DMG integrity,
arm64 native payload and layout checks, both npm audit modes with zero
vulnerabilities, secret scanning, and the no-residual-process check. Windows
target-native and live image-provider evidence remain open.

## ADR-115 — Bind User Terminal sessions to their owning Project

Date: 2026-08-12

Context: User Terminal is a privileged main-process PTY. A session UUID alone
is not a sufficient renderer authorization boundary: a compromised or stale
renderer could otherwise reuse a valid UUID while presenting another Project's
context. Project switching also needs to stop the old PTY without confusing it
with a newly created session.

Decision: `TerminalService` stores the creating Project ID beside every PTY.
The typed preload and IPC calls for write, resize, and stop carry the Project
ID, and the main process resolves that Project before the service validates
ownership. Terminal output/exit events include the Project ID as well, so the
renderer filters both identity dimensions. A mismatched owner fails closed;
an already exited session remains idempotently stoppable.

Alternatives rejected: trusting a renderer-held UUID permits cross-Project
reuse; deriving ownership from the PTY cwd after creation is weaker than the
main-process identity recorded at the authorization boundary; one global PTY
would leak workspace context and violate Project isolation.

Evidence: the Terminal integration suite exercises real node-pty output and
credential-filtered environments, and rejects a different Project owner for
write, resize, and stop while allowing the recorded owner to stop the session.
The post-change source gate passed 108 tests, typecheck, lint, production
build, source Electron E2E, macOS lifecycle E2E, and source smoke. The rebuilt
unsigned arm64 DMG/ZIP passed packaged smoke, real packaged Preview/Terminal
E2E, ZIP/DMG integrity, arm64 native payload/layout checks, both npm audit
modes, secret scanning, and no-residual-process checks. The current Windows
x64 directory package passed PE32+ app/native payload and layout inspection;
Windows runtime/installer/PTY execution and live image-provider validation
remain explicitly open.

## ADR-116 — Verify privileged panel behavior through the packaged renderer boundary

Date: 2026-08-12

Context: Service-level tests proved Terminal owner checks, and the existing
packaged smoke proved the app could launch. The higher-value regression is the
actual renderer-to-preload-to-main path used during daily work, including
Preview history controls and a cross-Project PTY attempt.

Decision: Keep these checks in the Electron source and packaged E2E harnesses.
The fixtures use a real local HTTP server and real node-pty sessions; Preview
navigation is asserted from the renderer's URL state and Refresh is asserted
from a new server request. Cross-Project write/resize/stop calls are made
through `window.zomi`, with cleanup performed by the creating Project.

Alternatives rejected: testing only React button presence would not prove the
WebContentsView history or request path; testing only TerminalService would
not prove IPC schemas, sender validation, or the typed preload contract.

Evidence: source Electron E2E passed after the regression and the packaged
macOS E2E also passed against the unsigned artifact. The full source gate
passed 108 tests, typecheck, lint, production build, lifecycle E2E, and smoke.
Windows target-native execution and live image-provider validation remain open
and are not implied by this decision.

## ADR-117 — Preserve composer state until dispatch is accepted

Date: 2026-08-12

Context: The Composer owns unsent user work, including a draft and ephemeral
file/image attachments. Clearing it before validating slash commands, reading
@file context, or entering the Pi adapter made ordinary local errors lose the
user's request and forced re-entry. Async requests also need to avoid restoring
old content over new text typed while the request is in flight.

Decision: Capture the submission snapshot, validate and prepare the request
first, and clear the Composer only when the action is accepted. A monotonic
composer revision increments for every user draft/attachment edit; on failure,
restore the submission only if that revision is unchanged. This preserves even
an intentional clear or replacement made while the request was in flight.
Durable Goal creation is the boundary for `/goal`; successful Thread creation
is the boundary for `/new`. Errors from local Goal, Web Search, and location
reads are surfaced through the existing renderer error banner rather than
treated as empty data.

Alternatives rejected: clearing at the start loses recoverable user work;
always restoring after a Goal error can cause a retry to create a duplicate
durable Goal; silently falling back to an empty configuration hides local
persistence or secure-storage failures.

Evidence: the source Electron E2E submits an invalid `/model` command and
asserts both the visible error and preserved Composer text. The post-change
source gate passed 108 tests, typecheck, lint, production build, source E2E,
lifecycle E2E, and smoke; the rebuilt unsigned arm64 package passed packaged
smoke, packaged Preview/Terminal E2E, integrity, native payload/layout,
dependency audit, secret scan, and no-residual-process checks. Windows
target-native and live image-provider evidence remain open.

## ADR-118 — Treat Pi logout failure as an authentication mutation failure

Date: 2026-08-12

Context: The installed Pi 0.84.1 `ModelRuntime.logout` deletes Pi's
credential-store entry and synchronizes provider availability. ZoMi's adapter
previously removed its runtime overlay and encrypted local copy, then ignored
any Pi logout rejection. That could make the Settings UI report a successful
sign-out while Pi could still restore an OAuth/API credential on the next
runtime start.

Decision: Call the public Pi `ModelRuntime.logout` first and propagate a
redacted error if it fails. Only after success remove ZoMi's runtime API-key
overlay and encrypted local copy. This preserves recoverability and makes the
authentication state honest at the UI boundary.

Alternatives rejected: swallowing the error hides a security-relevant state
transition; deleting ZoMi's copy first can leave Pi's credential active while
making local recovery harder; modifying Pi internals or maintaining a second
credential implementation would violate the public SDK integration boundary.

Evidence: the installed Pi runtime implementation/types were inspected, the
adapter integration test verifies local save/restart/remove and an empty
`listAuth()` result after success, and the post-change source gate passed 108
tests, typecheck, lint, production build, source E2E, lifecycle E2E, and
smoke. Windows target-native and live image-provider validation remain open.

## ADR-119 — Bind asynchronous Composer attachments to their origin context

Date: 2026-08-12

Context: Composer attachments are local ephemeral state. Image decoding uses
an asynchronous `FileReader`; a Project/Thread switch can complete before the
read callback, and without an origin check the callback can append the old
image into the new context. Files already had this guard, but images did not.

Decision: Increment the Composer revision and clear both image/file lists on
Project or Thread changes. Capture the origin Project and Thread before image
decoding and discard the result unless both still match when decoding
finishes. Keep this check in the renderer because it protects the transient
Composer state before any IPC or provider call.

Alternatives rejected: clearing only the current arrays does not stop a stale
async callback; binding only to a global revision would not explain the
workspace ownership boundary; sending stale images to main and filtering
later would unnecessarily cross the process boundary with the wrong context.

Evidence: the first source E2E implementation reproduced the stale image leak
after a real PNG selection and Project switch; after the context guard it
passed along with the full 108-test/typecheck/lint/build/source E2E/lifecycle/
smoke gate. The image-capable model selection uses only a local temporary
placeholder credential to satisfy Pi's auth check; no image-provider request
is submitted. The rebuilt unsigned arm64 package passed packaged smoke,
Preview/Terminal E2E, integrity, native layout, dependency audit, secret scan,
and no-residual-process checks. Live image-provider inference and Windows
target-native execution remain open.

## ADR-120 — Do not refresh Pi sessions after a failed MCP connection

Date: 2026-08-12

Context: `McpService.connect` deliberately retains a redacted error status so
the Settings panel can explain a failed local or HTTP server. Its return value
previously used the global summary even for a Project-scoped stdio attempt,
and `AppRuntime.connectMcp` refreshed every open Pi session regardless of
whether the connection succeeded. That could close a healthy session after a
recoverable configuration typo or missing executable.

Decision: Return the summary for the requested Project on every connection
path, remove a failed target from the active-connection map, and refresh open
Pi sessions only when the returned status is `connected`. Failed MCP
connections remain visible and retryable without disturbing other Agent work.

Alternatives rejected: throwing away the retained status would hide actionable
local errors; refreshing on every attempt increases session churn and can
discard valid context; using the global status would make one Project report
another Project's stdio result.

Evidence: the real MCP integration suite passed for stdio, Streamable HTTP,
workspace boundary, and multi-Project isolation. The local runtime regression
keeps an open real Pi session intact after a missing MCP executable, with zero
session closes and a Project-scoped error. The post-change source gate passed
110 tests, typecheck, lint, production build, Electron E2E, lifecycle E2E, and
smoke; the refreshed unsigned macOS package and Windows static payload passed
their documented checks. Windows runtime/installer/PTY and live image-provider
validation remain open.

## ADR-121 — Normalize Web Search abort errors at the local adapter boundary

Date: 2026-08-12

Context: Web Search requests are made directly from the local main process
with an `AbortController` timeout. Browser fetch commonly reports cancellation
as a `DOMException`, while Node/undici and provider wrappers may expose a
regular `Error` whose `name` is `AbortError`. Matching only the DOMException
class made timeout UX depend on the active runtime.

Decision: Treat any object with the standard `AbortError` name as a timeout and
return one stable, redacted-free local error message. Other provider failures
continue through the existing real-error path and are not swallowed.

Alternatives rejected: matching only `DOMException` is runtime-fragile;
mapping every fetch error to timeout would mislabel real provider failures;
adding a ZoMi-operated proxy would violate the local-first boundary.

Evidence: the Web Search integration suite now covers a Node-style abort error
and the normalized 20-second timeout message. The full source gate passed 110
tests, typecheck, lint, production build, source/lifecycle/smoke checks, and
the fresh packaged macOS gate. No ZoMi backend or persistent mock was added.

## ADR-122 — Make provider credential mutations recoverable across Pi and ZoMi storage

Date: 2026-08-12

Context: Pi 0.84.1's public `ModelRuntime.login` persists an API-key
credential before its later credential-state synchronization completes. A
failure after persistence could therefore leave Pi holding the replacement
while ZoMi still held an older encrypted local overlay, or could make a
cleanup failure look like a successful Settings mutation. Non-login providers
have the inverse boundary: ZoMi owns the runtime overlay and its encrypted
local copy.

Decision: Keep all credential mutation logic in the ZoMi adapter and use only
Pi's public `login`, `logout`, `setRuntimeApiKey`, and `removeRuntimeApiKey`
surface. For Pi-login-capable providers, login the replacement first, then
remove legacy ZoMi state; if login, cleanup, or synchronization fails, replay
the previous credential through Pi and restore the runtime overlay/local copy.
For overlay-only providers, persist the runtime change and local copy with an
explicit rollback path. Redact the final error and never log the credential.

Alternatives rejected: removing the old overlay before login loses a usable
credential on cancellation; trusting Pi login without rollback permits a
cross-store split-brain state; editing Pi internals or maintaining a fork
would violate the public SDK integration boundary; swallowing secure-storage
errors would falsely report success.

Evidence: installed Pi runtime source/types were inspected, and the adapter
suite covers pre-persistence login failure, post-persistence login failure,
and post-login cleanup failure. The final source gate passed 113 tests,
typecheck, lint, production build, source/lifecycle/smoke E2E, and a fresh
packaged macOS gate. Windows target-native and live image-provider validation
remain open by explicit scope/environment limitation.

## ADR-123 — Preserve Pi-owned credentials across replacement failures

Date: 2026-08-12

Context: Pi's public `listCredentials` API intentionally exposes only
credential metadata, while `getAuth` exposes the active API key only inside
the main-process runtime boundary. A provider API-key replacement can persist
inside Pi before a later synchronization or ZoMi overlay cleanup reports a
failure. Replacing a Pi-owned OAuth credential is additionally not safely
rollbackable because its secret is not available through the public API.

Decision: For login-capable providers, retain the previous ownership and
credential state before attempting replacement. If the previous state is a
Pi-owned API key, read that secret only through Pi's public main-process
`getAuth` surface and replay it through public `login` on any failure after
persistence, restoring no ZoMi overlay when Pi owned the credential. If the
previous state is a ZoMi overlay, restore both Pi and the encrypted local
overlay. If no recoverable prior API key exists, fail closed by removing the
replacement. Refuse replacement over a Pi-owned OAuth credential until the
user removes it through Pi's auth flow. All errors remain redacted and no
credential crosses the renderer boundary.

Alternatives rejected: deleting the old overlay before login loses a usable
credential on cancellation; treating Pi's login return as the whole
transaction permits split-brain state after post-persistence failures;
guessing or copying Pi's credential store would violate the public SDK
boundary; silently replacing OAuth would make recovery impossible.

Evidence: the installed Pi 0.84.1 runtime/types were inspected, and the Pi
adapter integration suite now covers a Pi-owned API-key replacement that
persists before reporting failure, including restoration of the old credential
and ownership, plus refusal to replace a Pi-owned OAuth credential. The source
gate passed 116 tests, typecheck, lint, production
build, source/lifecycle/smoke E2E, and the packaged macOS gate. Windows
target-native and live image-provider validation remain open.

## ADR-124 — Bound and redact Goal Ledger context before Pi turns

Date: 2026-08-12

Context: The Goal Ledger is durable local state and must survive Pi
compaction, session resume, and application restart, but injecting an
unbounded JSON serialization would make prompt size depend on historical
growth and could carry credential-shaped text into Pi. Truncating the final
string without preserving the durable instruction could also make the agent
forget that the ledger is authoritative.

Decision: Inject a redacted structured projection through Pi's public
`before_agent_start` hook. Bound each section and list, retain recent
verification evidence, cap the complete context at 48,000 characters, and
append a bounded marker plus the durable cross-compaction/completion-evidence
instruction whenever truncation is needed. The Goal Ledger remains the local
source of truth; this injected context is only a safe Pi-turn projection and
does not move long-lived state into Pi's compaction summary.

Alternatives rejected: unlimited serialization makes prompt use and secret
exposure grow with history; dropping old state without section limits can
remove the next action or safety instruction; relying on Pi compaction alone
violates the independent Goal Ledger requirement; moving the ledger to a
ZoMi-operated service violates local-first architecture.

Evidence: the unit suite verifies total length, secret redaction, retained
verification content, and durable-instruction preservation with oversized
ledger input. The final source gate passed 116 tests, typecheck, lint, and the
production Electron bundle; packaged macOS and Windows static artifact checks
also passed. Windows target-native execution and the user-deferred live image
provider run remain open.

## ADR-125 — Keep Files reveal behind the canonical main-process boundary

Date: 2026-08-12

Context: The Files panel already previewed validated workspace files, but the
MVP Files requirement also calls for open/reveal behavior. Electron's shell
must not receive an arbitrary renderer-supplied absolute path, and revealing a
sensitive file would bypass the existing file-context privacy boundary.

Decision: Add a minimal typed `files.reveal(projectId, relativePath)` bridge.
The main process resolves the path through the same canonical workspace,
sensitive-file, and symlink checks used for reads, then calls Electron's
`shell.showItemInFolder` on the validated real path. No renderer filesystem or
shell API is exposed, and reveal failures remain visible to the Files panel.

Alternatives rejected: passing an absolute path from React would weaken the
workspace boundary; using a renderer `file://` link would bypass Electron's
navigation policy; reusing arbitrary `shell.openPath` would lose the explicit
Finder/file-manager reveal semantics.

Evidence: FileService integration coverage verifies canonical resolution,
sensitive-file rejection, and symlink escape rejection; Electron E2E invokes
the real Reveal button and verifies an outside-Project IPC path is rejected.
The source gate passed 116 tests, typecheck, lint, production bundle, and
source Electron E2E. Windows target-native and the user-deferred live
image-provider validation remain open.

## ADR-126 — Fail closed when @file context cannot be read

Date: 2026-08-12

Context: `@file` expansion runs before the real Pi request and uses the typed
main-process FileService. Replacing a missing, sensitive, outside-workspace,
or otherwise unreadable file with a generic placeholder would let the Agent
receive a prompt that looks complete while silently omitting user-requested
context. Electron also wraps rejected IPC calls with an internal channel
prefix that is not useful to the user and should not cross the preload
boundary.

Decision: Treat every failed `@file` read as a failed submission. The shared
helper raises a bounded path-specific error; FileService maps normal missing
and read failures to stable local messages; the renderer keeps the draft and
attachments for retry through its existing submission-revision logic. The
preload bridge strips only Electron's internal rejection prefix and bounds the
remaining error before exposing it to React. No placeholder context is sent to
Pi, and sensitive/permission failures remain rejected by the main process.

Alternatives rejected: inserting a fake marker hides a real failure and can
mislead the Agent; clearing the Composer loses recoverable user work; exposing
raw IPC errors leaks implementation details; moving file reads to the
renderer would violate the privileged filesystem boundary.

Evidence: unit and local-service regression tests pass; source Electron E2E
proves a missing `@file` preserves the Composer and surfaces the stable error
without an internal IPC prefix. The final source gate passed 117 tests,
typecheck, lint, and production build; packaged macOS Preview/Terminal E2E,
packaged smoke, ZIP/DMG integrity, dependency audits, native/layout, secret,
and process-cleanup checks also passed. Windows target-native and the
user-deferred live image-provider validation remain open.

## ADR-127 — Bound and stabilize external MCP tool names before Pi registration

Date: 2026-08-12

Context: MCP tool names are server-provided input. ZoMi adapts discovered tools
through Pi's public custom-tool surface, where the name becomes a registry key
and is later surfaced in model-facing tool metadata. A name containing an
ambiguous `__` separator, unsafe characters, or excessive length should not be
passed through as an unchecked Pi-facing identifier, while existing readable
names should remain compatible with persisted sessions and diagnostics.

Decision: Preserve the legacy `mcp__server__tool` name when the complete name
is bounded and its server/tool components do not contain the registry
separator. Otherwise emit a deterministic bounded identifier made from
sanitized fragments plus a SHA-256 prefix of the full server/tool pair. Keep
the original remote name only in the main-process execution closure, which
continues to invoke `callTool` with the exact server-provided name. This is a
name-boundary hardening measure; it does not alter the MCP server protocol or
move execution into the renderer.

Alternatives rejected: passing every remote name through unchanged would let
untrusted server metadata shape the Pi registry; replacing all names would
unnecessarily break readable existing identifiers; using only a sanitized
prefix would permit collisions between different remote tools.

Evidence: MCP integration tests cover ordinary names, separator collisions,
unsafe characters, deterministic output, and overlong names, alongside real
stdio and Streamable HTTP discovery/invocation. The stdio regression also
registers the discovered definition in a real Pi session and executes its
public `ToolDefinition` contract before asserting the MCP response; the
unsafe-name fixture verifies bounded/redacted Pi-facing metadata. The final
source gate passed 119 tests, typecheck, lint, production bundle, source Electron E2E, lifecycle
E2E, and smoke. The rebuilt unsigned macOS arm64 package passed packaged
Preview/Terminal E2E, packaged smoke, ZIP/DMG integrity, both npm audits with
zero vulnerabilities, native payload/layout, secret scan, and process cleanup.
Windows target-native runtime/installer/PTY and the user-deferred live image
provider validation remain open.

## ADR-128 — Keep public MCP documentation aligned with the bounded registry adapter

Date: 2026-08-12

Context: ZoMi's MCP adapter preserves readable `mcp__server__tool` names only
when the complete identifier is safe and bounded. External server metadata can
otherwise contain separator collisions, unsafe characters, or excessive
length. The README previously described every discovered tool as if it always
used the legacy form, which was less precise than the implementation and could
mislead users inspecting a tool in Pi or the conversation UI.

Decision: Document both registry forms explicitly. The readable legacy form is
the compatibility path for safe names; the deterministic sanitized/hash form
is the expected path for untrusted or overlong names. Keep the public Pi
version statement tied to the installed npm `latest` check: `0.84.1` remains
current as of 2026-08-12, so no dependency upgrade is made solely to chase a
non-existent newer stable release.

Alternatives rejected: leaving the README's simplified statement would make
the public usage contract stale; upgrading without a newer `latest` release
would add risk without changing the supported Pi surface.

Evidence: npm `latest` reports `@earendil-works/pi-coding-agent@0.84.1`; the
source gate after the documentation correction passed typecheck, lint, 119
tests, and production build, followed by source Electron E2E, macOS lifecycle
E2E, and smoke. Windows target-native runtime/installer/PTY and the
user-deferred live image-provider validation remain open.

## ADR-129 — Keep Web Search on real local provider/MCP paths

Date: 2026-08-12

Context: The MVP requires Web Search without a ZoMi-operated search service.
The installed `@earendil-works/pi-coding-agent@0.84.1` public SDK exposes
custom tools, resources, extensions, and skills, but its public SDK/types do not
expose a first-class provider-native `web_search` tool that ZoMi can invoke.
Some nested provider SDK types mention web-search features, but those types are
not part of Pi's supported integration surface.

Decision: Keep ZoMi's Web Search implementation on the existing main-process
`WebSearchService`, using encrypted user-owned Brave/Tavily credentials, and
support user-configured Search MCP servers through the MCP adapter. Do not
invent a provider-specific Pi integration or add a ZoMi proxy/backend. Treat a
user's live search credential as optional verification input rather than a
runtime requirement for the local-first product.

Alternatives rejected: reaching into nested provider SDK internals would couple
ZoMi to an unsupported surface; claiming Pi has a native search tool would be
misleading; adding a hosted search proxy would violate the product boundary.

Evidence: the installed Pi 0.84.1 SDK/types and extension documentation were
audited on 2026-08-12; source integration tests cover WebSearchService mapping,
URL validation, failure/timeout behavior, and real Pi custom-tool registry and
execution. Clean-install source and packaged macOS gates passed, including 119
tests, typecheck, lint, production build, Electron E2E, packaged Preview/
Terminal E2E, packaging integrity, audits, and process cleanup. Credentialed
live search and the user-deferred live image-provider run remain open evidence
items; Windows target-native runtime/installer/PTY evidence also remains open.

## ADR-130 — Normalize Windows workspace roots independently of the host path module

Date: 2026-08-12

Context: The shared workspace policy already identified Windows drive-letter,
UNC, Pi `@`-prefixed, and remote file URL inputs as absolute. However, when a
Windows drive or UNC path was supplied as the workspace root while the policy
ran on a POSIX host, the final containment comparison delegated that root to
POSIX `path.resolve` and `path.relative`. That could misclassify a Windows
workspace's relative, traversing, or sibling-prefix path before a target-native
Windows run was available.

Decision: Normalize Windows absolute roots and candidates with a small,
host-independent lexical comparator at the shared permission boundary. Drive
letters and UNC server/share names are case-insensitive; separators are
normalized; `.` and `..` segments are resolved without escaping the root; and
containment uses a separator-aware prefix check. POSIX roots retain the native
filesystem path implementation and reject Windows/remote absolute candidates.
The helper is policy-only: actual filesystem access still occurs through the
main-process services and target-native path APIs.

Alternatives rejected: relying on the host path module leaves cross-host policy
tests unable to prove Windows-root behavior; treating all backslash inputs as
relative would weaken the security boundary; and converting Windows roots into
POSIX-looking strings would make the result ambiguous and unsafe.

Evidence: the new core regression covers drive and UNC roots, case/separator
variants, relative paths, `..` traversal, sibling-prefix collisions, and remote
file hosts. The targeted suite passed 35 tests, and source Electron E2E,
macOS lifecycle E2E, and smoke passed after the change. Windows target-native
runtime, installer, and PTY evidence remains open as separately documented.

The final implementation keeps the lexical Windows-root branch limited to
non-Windows hosts; a real Windows process uses Node's native Windows path
semantics for returned filesystem paths while retaining the same absolute-path
classification. The refreshed unsigned macOS arm64 package passed packaged
Preview/Terminal E2E, packaged smoke, ZIP/DMG verification, native payload and
layout inspection, secret scan, and dependency audits with zero vulnerabilities.

## ADR-131 — Bind multi-criteria Goal verification explicitly at the application boundary

Date: 2026-08-12

Context: Goal Ledgers can contain multiple acceptance criteria, but the previous
verification request only carried a command. The main process could therefore
record a real passing result without attributing it to any criterion, leaving a
multi-criteria Goal unable to complete even when the command covered all of its
requirements. Relying on renderer-only selection would also allow an invalid
criterion ID to cross the persistence boundary.

Decision: Add an optional `criterionIds` list to the public ZoMi IPC contract,
preload bridge, and `AppRuntime.verifyGoal`. The main process validates unique,
non-empty IDs against the current durable Goal before permission evaluation and
command execution. Preserve the single-criterion default for compatibility;
require explicit selection for multi-criteria Goals. The Goal panel exposes
pending criteria as checkboxes and submits the selected IDs with the command.
The existing Goal state machine remains authoritative for evidence, required
criteria, and completion.

Alternatives rejected: defaulting every multi-criteria verification to every
criterion would make a command's coverage ambiguous; trusting renderer IDs
would weaken the persistence boundary; and changing Goal completion to ignore
unsatisfied criteria would violate the Definition of Done.

Evidence: the real local-service regression covers omitted selection, unknown
IDs, successful two-criterion command execution, durable criterion evidence,
and main-process completion. The targeted suite passed 45 tests, the full
source gate passed 121 tests plus typecheck/lint/production bundle, and source
Electron E2E passed after the change. The refreshed unsigned macOS arm64
package passed packaged Preview/Terminal E2E, packaged smoke, ZIP/DMG
verification, native payload inspection, and both high-severity dependency
audits with zero vulnerabilities. Windows target-native runtime/installer/PTY
and the user-deferred live image-provider validation remain open.

## ADR-132 — Reject empty and duplicate Goal criteria at the main-process input boundary

Date: 2026-08-12

Context: Goal `start` actions are renderer-controlled and may replace the
default objective criterion. The previous IPC schema accepted an empty list,
and the service normalized criteria without rejecting duplicate IDs. A direct
renderer call could therefore create a Goal whose verification evidence had no
valid criterion owner or whose update set was ambiguous.

Decision: Require a non-empty criteria array in the `start` and `edit` IPC
schemas, and validate `start` IDs for uniqueness after redaction/bounding in the
main-process GoalService. Keep `edit`'s existing merge validation as the
authoritative safe-edit rule. These checks run before Goal transition or any
verification command, while the default one-criterion `/goal` path remains
unchanged.

Alternatives rejected: trusting the renderer's normal UI to prevent an empty
list would leave IPC callers able to bypass it; silently deduplicating would
hide user intent and could attribute evidence to the wrong criterion; and
creating a replacement criterion after the fact would make the persisted
checkpoint history misleading.

Evidence: local-service tests cover empty and duplicate `start` criteria plus
the real multi-criteria verification path. Electron E2E creates and resumes a
multi-criteria Goal through the UI, verifies both selected criteria with a real
command, and asserts durable completion. The final serial source gate passed
typecheck, lint, 121 tests, production bundle, Electron E2E, macOS lifecycle
E2E, and source smoke; the refreshed unsigned macOS arm64 package passed
packaged Preview/Terminal E2E, packaged smoke, ZIP/DMG verification, native
payload inspection, and both high-severity dependency audits with zero
vulnerabilities. Windows target-native runtime/installer/PTY and the
user-deferred live image-provider validation remain open.

## ADR-133 — Fail safe when restoring duplicate legacy Goal criterion IDs

Date: 2026-08-12

Context: Goal criteria are the ownership boundary for verification evidence.
Normal new and edited Goals reject duplicate IDs, but an older or externally
modified local SQLite record could still contain duplicate criterion IDs. On
restore, preserving both bindings would make a historical verification result
ambiguous and could leave a completed Goal claiming evidence that cannot be
assigned to one criterion.

Decision: During Goal Ledger restore, normalize and detect duplicate criterion
IDs. Keep the first ID, assign deterministic recovery IDs to later duplicates,
reset every affected criterion to `pending` with empty evidence, and remove
ambiguous `criterionIds` from historical verification records. Preserve the
redacted run metadata for auditability. If the restored Goal was completed,
reopen it to `verifying` with an explicit next action requiring fresh evidence.
Persist one fixed, redacted migration checkpoint and make the repair
idempotent after the repaired state is written.

Alternatives rejected: silently keeping duplicate IDs would preserve an
ambiguous completion claim; deleting the entire verification history would lose
useful audit context; and assigning fresh evidence automatically would invent
verification that never ran. This repair is local-only and does not involve Pi,
a provider, or any ZoMi-operated service.

Evidence: the SQLite reopen regression covers duplicate IDs, completed-state
recovery, cleared evidence, removed ambiguous bindings, secret redaction, and
one-time checkpoint persistence. The targeted suite passed 46 tests; the full
source gate passed typecheck, lint, 122 tests, production bundle, Electron E2E,
macOS lifecycle E2E, and source smoke. The refreshed unsigned macOS arm64
package passed packaged Preview/Terminal E2E, packaged smoke, ZIP integrity,
DMG checksum verification, native arm64 payload/layout inspection, zero-
vulnerability audits, secret scan, and process cleanup. Windows target-native
runtime/installer/PTY and the user-deferred live image-provider validation
remain open.

## ADR-134 — Synchronize every Goal Ledger mutation into the live Pi session

Date: 2026-08-12

Context: The Pi adapter injects a bounded Goal Ledger projection through its
public `before_agent_start` extension hook and keeps that projection mutable
for an open session. Previously, workspace file progress refreshed the live
projection, and opening/resuming a Thread loaded the current Ledger, but other
main-process mutations could leave an already-open Pi session with stale
objective, status, decision, blocker, verification, or checkpoint context
until a later session operation. That could make a compaction or follow-up
turn observe history rather than the latest durable local state.

Decision: Keep Goal persistence and state transitions in the main process, and
route every successful Goal mutation through one `AppRuntime` helper that
serializes the resulting durable state with `formatGoalLedger` and calls the
Pi adapter's public `setGoalContext` method. This covers explicit actions,
Pi error/idle transitions, restart/window/shutdown pauses, bounded file
progress, verification recording, and verification evaluation. The adapter
remains a thin mutable context holder; Pi still owns compaction and ZoMi does
not add a parallel compaction or conversation service.

All `AppRuntime` Goal reads use the same sync boundary as well. This is
intentional because reading an older local record can itself perform a safe
criterion migration or ambiguity repair in `GoalService.get()`; the resulting
projection must be refreshed even when the caller requested a read-only UI
snapshot.

Alternatives rejected: refreshing only when the renderer opens the Goal panel
would leave in-session compaction stale; refreshing only on file writes would
miss decisions, blockers, verification, and lifecycle transitions; and
reconstructing Goal state from Pi messages would violate the local Goal Ledger
authority boundary. A no-op adapter update when no session is open is safe
because `ensureSession` always serializes the current durable Goal before
creating or reusing the session.

Evidence: the local-service regressions probe the main-process adapter boundary
and verify successive planning/executing/decision/file-progress context
updates, including `progressRevision`, plus the context refresh caused by a
legacy Goal restore repair. A Pi adapter regression selects the installed
DeepSeek OpenAI-compatible model, supplies only a random test credential,
intercepts fetch in memory, and verifies that the updated projection reaches
the actual provider request through Pi's public `before_agent_start` hook. The
targeted local-service and Pi adapter suites passed 68 tests; the full source
gate passed typecheck, lint, 125 tests, and production bundle. Source Electron
E2E, macOS lifecycle E2E, and source smoke passed. Windows target-native
runtime/installer/PTY and the user-deferred live image-provider validation
remain open Definition of Done evidence items.

## ADR-135 — Prove mutable Goal context at the Pi provider-request boundary

Date: 2026-08-12

Context: ADR-134 proves that AppRuntime sends every durable Goal mutation to an
open Pi session, but a boundary probe alone cannot show that a follow-up turn
actually receives the newest value after Pi's public extension hook runs. The
MVP needs evidence for the path from the mutable adapter context through
`before_agent_start` into the provider request without making tests depend on
a network service or a user credential.

Decision: Add a test-only Pi adapter regression that selects the installed
catalog's real `deepseek` provider and `deepseek-v4-flash` model, supplies only
a random test API-key value to satisfy Pi's auth preflight, and intercepts
`globalThis.fetch` in memory with a minimal local OpenAI-compatible SSE
response. The test opens a real Pi session, updates its live Goal context via
the adapter's public method, prompts through `AgentSession`, and asserts on the
captured provider request: the updated Goal text is present and the replaced
text is absent. The fetch override is restored and the session is disposed in
`finally`; production code has no mock provider, network bypass, or test-only
runtime branch.

Alternatives rejected: using the previously supplied user credential would
make a regression depend on an exposed secret and external service; registering
a fake provider would bypass the installed provider request conversion; and
asserting only on `setGoalContext` would not prove that Pi's public
`before_agent_start` hook applies the mutable value to the next request.

Evidence: the targeted local-service and Pi adapter suites passed 68 tests,
including this request-boundary test; the full source gate passed typecheck,
lint, 125 tests, and production bundle. Source Electron E2E, macOS lifecycle
E2E, source smoke, packaged Preview/Terminal E2E, packaged smoke, ZIP/DMG
verification, native arm64 inspection, dependency audits, and secret scan
passed. Windows target-native runtime/installer/PTY and the user-deferred live
image-provider validation remain open Definition of Done evidence items.

## ADR-136 — Prove Pi threshold auto-compaction through the public session API

Date: 2026-08-12

Context: The MVP requires Pi compaction to remain the session-compression
owner, while the local Goal Ledger remains the durable source of objective,
criteria, decisions, progress, verification, blockers, and next action. The
existing regressions proved that automatic compaction is enabled and that
manual compaction failures are visible, but did not prove that a real Pi turn
crossing the threshold invokes summarization and surfaces the completed
lifecycle to ZoMi.

Decision: Keep the production adapter on Pi's public `AgentSession` and
extension surface, and add a test-only regression that registers a temporary
small-context OpenAI-compatible model with Pi's public `ModelRuntime` API. The
test selects that model through `AgentSession.setModel`, configures a small
compaction budget through the public `SettingsManager`, intercepts all provider
SSE requests in memory, and then prompts the real AgentSession. The first
request supplies high usage metadata so Pi's threshold check runs; the second
request is consumed as Pi's actual compaction summary. The assertion is on
ZoMi's adapter events: `threshold` started, then `threshold` completed with
`aborted: false`.

Alternatives rejected: checking only the setting would not prove compaction;
calling the adapter's manual `compact()` method would not prove threshold
dispatch; running against the supplied user credential would leak a secret and
make the regression depend on an external service; and implementing a ZoMi
summary path would violate the Pi ownership boundary. The provider registration
and fetch interception are test-only; production contains no fake agent,
network bypass, or permanent mock.

Evidence: the targeted local-service and Pi adapter suites pass 69 tests,
including the real AgentSession threshold path. The serial source gate passed
typecheck, lint, 126 tests, and the production Electron bundle; source
Electron E2E/lifecycle/smoke, refreshed unsigned macOS arm64 DMG/ZIP,
packaged Preview/Terminal E2E, packaged smoke, ZIP/DMG integrity, native
arm64 inspection, dependency audits, dependency-tree validation, and secret
scan also passed. Windows target-native runtime/installer/PTY and the
user-deferred live image-provider validation remain open Definition of Done
evidence items.

## ADR-138 — Require the top-level renderer frame for privileged IPC

Date: 2026-08-12

Context: The Electron main process already rejected IPC from a different
WebContents, and the preload bridge exposed only typed allowlisted operations.
Electron's global `ipcMain.handle` surface can nevertheless receive messages
from child frames when frame-capable settings change, so WebContents identity
alone is not the complete renderer authorization boundary.

Decision: Keep the global handler wrapper, but require both
`event.sender === mainWindow.webContents` and
`event.senderFrame === mainWindow.webContents.mainFrame`. The check is kept in
a small pure helper so the failure-closed rule is directly testable. No child
frame receives privileged access, and the existing sandbox, context isolation,
navigation policy, runtime payload validation, and workspace checks remain in
force.

Alternatives rejected: checking only WebContents leaves the frame identity
implicit; trusting the renderer to call only from its top-level document is not
an authorization boundary; and registering every handler separately on a frame
would duplicate the bridge policy and make maintenance less reliable.

Evidence: the policy regression covers the authorized main frame, foreign
sender, foreign frame, and null frame; targeted unit tests pass 36 tests. The
full source gate passed typecheck, lint, 127 tests, and the production Electron
bundle; source Electron E2E/lifecycle/smoke passed. The exact revision was
packaged as an unsigned macOS arm64 DMG/ZIP, and packaged Preview/Terminal
E2E, packaged smoke, ZIP/DMG integrity, native arm64 inspection,
no-build-cache inspection, dependency audits, dependency-tree validation, and
secret scan also passed. Windows target-native runtime/installer/PTY and the
user-deferred live image-provider validation remain open Definition of Done
evidence items.

## ADR-137 — Re-inject the current Goal Ledger after Pi compaction

Date: 2026-08-12

Context: ADR-136 proved that Pi's real threshold compaction runs and completes,
but the MVP's stronger requirement is that a durable Goal remains correct when
the conversation is compacted and the user continues. A live context hook must
not merely work on the first request; it must replace stale context after the
compaction boundary.

Decision: Keep the mutable Goal projection in the ZoMi adapter and let Pi own
the compaction boundary. The regression opens one real Pi `AgentSession` with
an initial Goal context, registers a temporary small-context model through the
public `ModelRuntime` API, triggers threshold compaction using an in-memory
OpenAI-compatible SSE transport, updates the live Goal context, and sends a
follow-up prompt through the same session. It asserts on the actual captured
provider request after compaction: the new Ledger projection is present and the
initial and pre-compaction projections are absent.

Alternatives rejected: relying on the compaction summary to carry durable Goal
state would violate the Ledger authority boundary; opening a fresh session
would not prove continuity across a compaction boundary; and using a provider
network or user credential would make the regression non-local and unsafe.

Evidence: the targeted local-service and Pi adapter suites pass 69 tests,
including real threshold compaction followed by a post-compaction request with
the current Goal context. The test transport is restored in `finally`, uses no
user credential, and cannot reach the network. The serial source gate passed
typecheck, lint, 126 tests, and production bundle; source Electron
E2E/lifecycle/smoke, refreshed unsigned macOS arm64 DMG/ZIP, packaged
Preview/Terminal E2E, packaged smoke, ZIP/DMG integrity, native arm64
inspection, dependency audits, dependency-tree validation, and secret scan
also passed. Windows target-native runtime/installer/PTY and the user-deferred
live image-provider validation remain open Definition of Done evidence items.

## ADR-139 — Keep MCP server configuration explicit without allowing process-control overrides

Date: 2026-08-12

Context: MCP stdio is intentionally configurable: users need to pass a server's
own credentials and ordinary runtime settings such as a custom PATH. The
previous implementation correctly restricted inherited Electron environment
variables, but merged persisted MCP values after that allowlist without a
second distinction. That let a configured or tampered value for `NODE_OPTIONS`,
dynamic-loader variables, or shell startup files change how the child process
starts.

Decision: Preserve explicitly configured ordinary MCP values, including PATH
and user-owned credentials, while rejecting process-control variables at the
MCP save boundary and filtering them again immediately before stdio spawn.
The second filter is required because local encrypted metadata may outlive the
UI validation boundary or be edited by a migration/older version. The blocked
families cover Node interpreter/module controls, Electron run-as-node mode,
dynamic loader injection/search variables, and shell/interpreter startup
hooks. MCP secrets remain OS-encrypted and are still scoped to that one child.

Alternatives rejected: passing all configured variables through would make the
security boundary depend on the form/UI; blocking every configured variable
would break legitimate MCP credentials and server setup; and applying the
filter only to inherited variables would leave persisted configuration as a
startup-control bypass.

Evidence: the shared environment regression proves inherited credential
filtering, ordinary configured PATH/credential retention, and removal of
process-control variables. A real stdio MCP fixture receives the configured
PATH and credential, while persisted `NODE_OPTIONS`, `LD_PRELOAD`,
`DYLD_INSERT_LIBRARIES`, and `BASH_ENV` are absent from the spawned process.
The source gate passed typecheck, lint, 130 tests, and the production Electron
bundle. Electron E2E, lifecycle, and smoke passed from this exact change. The
refreshed unsigned macOS arm64 DMG/ZIP passed packaged Preview/Terminal E2E,
packaged smoke, ZIP/DMG integrity, native arm64 inspection, no-build-cache
inspection, dependency audit, dependency-tree validation, and secret scan.
Windows target-native runtime/installer/PTY and the user-deferred live
image-provider validation remain open Definition of Done items.

## ADR-142 — Scope unsent composer drafts to the active Thread without persistence

Date: 2026-08-13

Context: Attachments were already cleared on Project/Thread changes, but the
single renderer draft string remained visible after switching workspaces. That
could leak unfinished instructions between Threads and force users to either
send or discard a draft before navigating. A draft is user work-in-progress,
not conversation history or durable Goal state.

Decision: Store drafts in a renderer-only map keyed by Thread ID. The active
Thread selects its slot; a new Project/Thread therefore starts with an empty
composer, and returning to a previous Thread restores only that Thread's
unfinished text. The map is deliberately not persisted to SQLite, Pi session
files, localStorage, or logs, so private scratch text and credentials pasted
temporarily into a draft do not become durable metadata. The existing monotonic
submission revision still guards asynchronous error restoration, and draft
updates use the active Thread captured by the current callback.

Alternatives rejected: one global draft leaks text across workspaces; persisting
drafts would enlarge the local secret/sensitive-text surface and require a
retention policy; clearing every draft on navigation loses useful unfinished
work; and copying draft state into Pi history would misrepresent an unsent
message as conversation.

Evidence: the source Electron E2E fills distinct drafts in two real Projects,
proves neither crosses the Project boundary, switches back to verify per-Thread
restoration, and continues the existing Pi/UI workflow. Typecheck, lint, 130
tests, production build, source E2E/lifecycle/smoke, refreshed unsigned macOS
arm64 packaging, packaged Preview/Terminal E2E, packaged smoke, ZIP/DMG
integrity, native payload, no-build-cache, dependency audit, and secret-scan
checks passed. Windows target-native runtime/installer/PTY and the user-
deferred live image-provider validation remain open DoD evidence items.

## ADR-141 — Keep app-native modal focus inside the active approval boundary

Date: 2026-08-12

Context: `aria-modal` communicates the intended accessibility boundary but does
not enforce keyboard focus behavior by itself. Permission approvals, Pi auth
prompts, text-entry dialogs, and local-action confirmations must not let Tab
navigation reach the underlying workspace while an action is waiting for a
decision. Returning focus to the trigger is also necessary for predictable
keyboard workflows after cancel or completion.

Decision: Use one renderer-side `useModalFocusTrap` hook for all four modal
surfaces. It focuses the first visible control on mount, wraps forward and
reverse Tab navigation, redirects focus-in events that leave the dialog, and
restores the previously focused connected element during cleanup. The dialog
container has `tabIndex=-1` as a no-control fallback; existing typed IPC and
main-process permission enforcement remain unchanged.

Alternatives rejected: relying on `aria-modal` alone leaves a real focus leak;
copying one-off handlers into each dialog would make security-sensitive UI
behavior drift; and making the whole renderer inert would interfere with the
existing event-driven overlay lifecycle and would not provide trigger-focus
restoration.

Evidence: the source Electron E2E opens the actual Git commit confirmation,
checks that two Tab transitions remain inside the dialog, verifies focus
restoration to `Review commit` after cancel, and then performs a real commit.
Typecheck, lint, 130 tests, production build, source lifecycle E2E, source
smoke, refreshed unsigned macOS arm64 packaging, packaged Preview/Terminal
E2E, packaged smoke, ZIP/DMG integrity, native payload, dependency audit,
dependency-tree, and secret-scan checks all passed. Windows target-native
runtime/installer/PTY and user-deferred live image-provider validation remain
open DoD evidence items.

## ADR-140 — Keep contextual panel titles explicit and auth prompts isolated

Date: 2026-08-12

Context: The right contextual rail is a user-facing product surface, not a
reflection of internal identifiers. Deriving its header with `panel[0]` plus
`panel.slice(1)` rendered the established acronym `MCP` as `Mcp`. Pi auth info
also arrives as a separate event and could remain visible while a subsequent
prompt was being displayed.

Decision: Keep an explicit map from panel IDs to product titles and clear the
previous auth-info payload as soon as a new auth prompt arrives. This is a
renderer-only presentation/state correction; it does not alter the typed
preload bridge, credential handling, or Pi auth ownership.

Alternatives rejected: generic capitalization is not stable for product
acronyms; retaining auth info until the dialog closes can present the wrong
provider context; and changing the internal panel IDs would create unnecessary
state/IPC churn.

Evidence: the regular Electron E2E opens the MCP panel and asserts the visible
`MCP` title. The source gate passed typecheck, lint, 130 tests, and the
production bundle; source lifecycle E2E and smoke also passed. The refreshed
unsigned macOS arm64 DMG/ZIP passed packaged Preview/Terminal E2E, packaged
smoke, ZIP/DMG integrity, arm64 native payload and no-build-cache checks.
Windows target-native runtime/installer/PTY and the user-deferred live
image-provider validation remain open Definition of Done items.

## ADR-143 — Return focus to the right-rail trigger after contextual-panel close

Date: 2026-08-13

Context: The contextual-panel close button is inside the panel. After closing,
the panel DOM disappears and the browser otherwise leaves focus on the document
body, which makes keyboard users lose their place in the persistent right-side
navigation. The modal focus hook cannot cover this non-modal panel lifecycle.

Decision: Keep ephemeral button refs in `RightRail` and remember the previously
open panel ID. When the panel transitions from an open ID to closed, focus the
corresponding rail button with `preventScroll`; do not move focus when switching
directly from one panel to another. The refs are DOM-only and are not persisted,
sent through IPC, or treated as product state.

Alternatives rejected: leaving focus on `body` breaks keyboard continuation;
always focusing the first rail button changes the user's location; and putting
the behavior in each panel duplicates lifecycle logic and can diverge across
Files, Diff, Terminal, Preview, Goal, and MCP.

Evidence: the source Electron E2E closes a real post-commit Diff panel and
asserts `document.activeElement` is the Diff rail button before opening Files.
Typecheck, lint, 130 tests, production build, source E2E/lifecycle/smoke,
refreshed unsigned macOS arm64 packaging, packaged Preview/Terminal E2E,
packaged smoke, ZIP/DMG integrity, arm64 native payload, no-build-cache,
dependency audit, and secret-scan checks passed. Windows target-native
runtime/installer/PTY and user-deferred live image-provider validation remain
open Definition of Done evidence items.

## ADR-144 — Restore focus to the original opener across all contextual-panel entry points

Date: 2026-08-13

Context: The right rail is only one way to open a panel. Settings can be opened
from the top bar, sidebar, keyboard shortcut, or slash command; Preview can be
opened from a tool card; and Settings can transition into MCP. A rail-only
fallback therefore loses the user's location for non-rail workflows.

Decision: When a closed panel opens, capture the current connected HTMLElement
as the panel trigger. Preserve that reference while switching between panels;
when the last panel closes, focus the connected trigger, otherwise focus the
button for the panel that was open. Clear the reference after restoration. This
is ephemeral DOM focus state only and does not alter panel state, persistence,
IPC, or Pi behavior.

Alternatives rejected: duplicating focus restoration in every opener would miss
future entry points; always focusing a rail button would be wrong for Settings
and tool-card Preview; and restoring to `body` provides no useful keyboard
continuation.

Evidence: the source Electron E2E verifies focus after closing Settings opened
from the top bar, after switching Settings to MCP and closing MCP, and after
closing a real post-commit Diff panel. Typecheck, lint, 130 tests, production
build, source E2E/lifecycle/smoke, and the prior refreshed unsigned macOS
arm64/package integrity checks passed. Windows target-native runtime/installer/
PTY and user-deferred live image-provider validation remain open DoD items.

## ADR-145 — Dispose User Terminal PTYs at the macOS window boundary

Date: 2026-08-13

Context: On macOS, closing a BrowserWindow leaves the Electron process resident
for Dock activation. Renderer cleanup is not sufficient for a User Terminal
PTY: a delayed start response or a renderer crash could otherwise leave an
invisible shell alive while no panel can control it. Late PTY output/exit events
could also race a destroyed webContents.

Decision: `AppRuntime.pauseExecutingGoalsForWindowClose()` disposes all User
Terminal PTYs before pausing Goals. `TerminalPanel` invalidates its lifecycle
revision on unmount/Project change and stops any late session that no longer has
a live panel owner. Main-process event delivery uses a shared guard that checks
both BrowserWindow and webContents destruction state before sending renderer
events. Dock activation starts a new terminal only through an explicit user
action.

Alternatives rejected: relying only on React cleanup leaves a main-process
resource leak; keeping hidden PTYs for fast re-open is surprising and unsafe;
and sending events unconditionally risks IPC calls into destroyed contents.

Evidence: integration and macOS lifecycle E2E tests prove the old PTY rejects a
write after close/activate. Typecheck, lint, 131 tests, production build,
source E2E/lifecycle/smoke, refreshed unsigned macOS arm64 packaging, packaged
Preview/Terminal E2E, packaged smoke, ZIP/DMG integrity, native payload,
no-build-cache, dependency audit, and secret-scan checks passed. Windows
target-native runtime/installer/PTY and user-deferred live image-provider
validation remain open DoD items.

## ADR-146 — Release renderer-only composer drafts with deleted Threads

Date: 2026-08-13

Context: Unsent composer drafts are intentionally kept in renderer memory and
scoped by Thread so switching Projects or Threads does not lose work. A
successful Thread deletion previously removed the durable Thread but left its
draft entry in the in-memory map until the renderer exited. That is not durable
storage, but it can retain user-entered scratch text after an explicit delete.

Decision: After the main-process delete succeeds, remove the deleted Thread's
draft slot. If the deleted Thread was active, increment the composer revision
before refreshing the snapshot so an asynchronous Pi error cannot restore the
old draft into a replacement active Thread. Archive and unarchive do not clear
the slot because they are reversible operations. No draft is persisted or sent
over IPC.

Alternatives rejected: clearing all drafts would destroy unrelated unsent work;
clearing on archive would make the reversible archive action lossy; and
clearing before the main-process delete could lose text when deletion fails.

Evidence: the source Electron E2E fills a real draft, confirms Delete Thread,
waits for the Thread to detach, and asserts the deleted text is absent from the
composer. Typecheck, lint, 131 tests, production build, source E2E, and macOS
lifecycle E2E passed. The exact source revision was rebuilt as an unsigned
macOS arm64 DMG/ZIP; packaged Preview/Terminal E2E, packaged smoke, ZIP/DMG
integrity, and arm64 native payload checks passed.

## ADR-147 — Keep approval/auth failures visible and credential input ephemeral

Date: 2026-08-13

Context: Permission and Pi-auth dialogs previously disappeared immediately
after invoking their typed IPC methods. If the main process rejected an expired
request or another validation failure, the user lost the active approval/auth
context and could not retry. Auth secrets also need a shorter renderer lifetime
than ordinary form values.

Decision: Await permission resolve/cancel and auth response in the renderer;
close the corresponding dialog only after success. On failure, retain the
request and show the bounded bridge error in the existing alert banner. Keep
ordinary text/select auth values for retry, but clear secret and manual-code
input before dispatch so a rejected response never leaves sensitive input in
the renderer. Thread-switch cancellation follows the same success boundary.
Main-process enforcement, pending-request expiry, and Pi credential ownership
remain unchanged.

Alternatives rejected: closing optimistically loses a security decision when
IPC fails; retrying by reopening a new request could duplicate a pending Pi
prompt; and retaining secrets for convenience violates the renderer credential
boundary.

Evidence: typecheck, lint, 131 tests, production build, and source Electron
E2E passed; the real permission request and Thread-switch cancellation remain
covered. No credential is added to logs, renderer persistence, or test
fixtures. The exact source revision was rebuilt as an unsigned macOS arm64
DMG/ZIP; macOS lifecycle E2E, packaged Preview/Terminal E2E, packaged smoke,
ZIP/DMG integrity, arm64 native payload inspection, no-build-cache inspection,
and `npm audit --omit=dev --audit-level=high` (0 vulnerabilities) passed.

## ADR-148 — Register Pi auth prompts before notifying renderer listeners

Date: 2026-08-13

Context: Pi's public login surface invokes ZoMi's prompt callback. The callback
must expose a request ID to the renderer and later accept the response through
IPC. The previous implementation emitted `auth.prompt.requested` before
inserting the pending resolver, so a synchronous subscriber could answer a
valid request during that gap and receive “Authentication prompt has expired”.

Decision: Create the request ID, install its timeout and pending resolver, then
emit the sanitized prompt event. This matches the existing permission request
ordering and keeps the typed event/IPC contract independent of Pi's internal
prompt scheduling. The prompt is still bounded, redacted, local-only, and
owned by the main process.

Alternatives rejected: adding a renderer delay is nondeterministic and makes
the public bridge timing-dependent; broadening the IPC handler to accept
unknown IDs weakens expiry enforcement; and changing Pi internals would violate
the integration boundary.

Evidence: a local-services integration test responds immediately from a real
AppRuntime auth event listener and resolves the prompt. Typecheck, lint, 132
tests, production build, and source Electron E2E passed. The exact source
revision was rebuilt as an unsigned macOS arm64 DMG/ZIP; macOS lifecycle E2E,
packaged Preview/Terminal E2E, packaged smoke, ZIP/DMG integrity, arm64 native
payload inspection, no-build-cache inspection, and
`npm audit --omit=dev --audit-level=high` (0 vulnerabilities) passed.

## ADR-149 — Enforce a closed-Thread boundary for Pi agent events

Date: 2026-08-13

Context: Pi session close and archive/delete operations can race final status,
streaming, tool, or compaction events. Persisted metadata was already guarded
against reviving an archived Thread, but forwarding those late events to the
renderer could still show a closed Thread as busy or append stale conversation
content. The renderer's in-memory per-Thread state could also outlive the
Thread.

Decision: At `AppRuntime.handleEvent`, discard every `agent.*` event whose
Thread is missing, archived, or currently being archived. Keep the main-process
guard as the authoritative boundary; the renderer additionally removes busy
state for Threads absent from the active snapshot and ignores archived status
updates. Normal active Thread events and durable Goal events are unchanged.

Alternatives rejected: relying only on renderer filtering leaves other event
consumers exposed; guarding only `agent.status` still leaks stale deltas/tools;
and allowing late events for display would make session close non-terminal.

Evidence: local integration coverage injects late status and message-delta
events after a real archive and observes no emitted events and no metadata
revival. Deletion coverage injects the same late events from the real
session-trash callback before metadata removal and observes no emission. The
full source gate passed typecheck, lint, 133 tests, production build, and
source Electron E2E.

## ADR-150 — Make Browser Preview view ownership explicit

Date: 2026-08-13

Context: Browser Preview uses Electron's isolated `WebContentsView`, which is
owned by the main-process window rather than the renderer DOM. Panel close,
window close, Dock recreation, and overlapping `loadURL` operations can leave
late navigation/loading callbacks or rejected promises after the view is no
longer visible. Without a current-view check those callbacks could update
renderer Preview state or surface errors from a destroyed window.

Decision: Keep the current view reference as the ownership token. Create the
view through one callback-registration path; every callback and navigation
operation checks that the view is still current and both the view contents and
BrowserWindow are alive. `close()` invalidates the reference before removing
and closing the view; `open()` treats a load rejection from an invalidated view
as expected teardown. Existing HTTP(S) validation and isolated WebContents
preferences remain unchanged.

Alternatives rejected: relying on renderer unmount alone cannot own a main
process WebContentsView; replacing the view on every URL loses history and
creates more resource churn; and forwarding late callbacks would violate the
window lifecycle boundary.

Evidence: source and packaged Electron E2E load a real HTTP Preview and cover
navigation/back/forward/refresh; macOS lifecycle E2E covers window close and
Dock recreation. Typecheck, lint, 133 tests, production build, packaged smoke,
ZIP/DMG integrity, arm64 native payload, no-build-cache, and high-severity
dependency audit all passed.

## ADR-151 — Clear open-session ownership before Pi refresh replacement

Date: 2026-08-13

Context: MCP and Web Search settings changes rebuild idle Pi sessions so their
custom-tool registry reflects the new local configuration. The previous
refresh loop closed a session and only changed `openThreads` after
`ensureSession` succeeded. If replacement failed, the Pi adapter had no
session while AppRuntime still considered the Thread open. A later refresh
could attempt to close a non-existent session, and renderer state could not
rely on the ownership set for recovery.

Decision: Treat the successful Pi `closeSession` call as the ownership
boundary: remove the Thread from `openThreads` immediately, then call
`ensureSession`. A failed replacement therefore leaves the Thread closed and
reopenable, while already-rebuilt earlier Threads remain valid. The persisted
Thread and Pi session file are untouched, so the next explicit open can retry
through the normal local Pi path.

Alternatives rejected: retaining the stale set makes subsequent lifecycle
operations act on a session that is gone; marking the Thread open before
replacement succeeds lies about capability; and silently retrying inside the
refresh call could repeatedly recreate providers/MCP processes without a user
visible recovery boundary.

Evidence: the local-services integration test opens two real Pi sessions,
injects a failure during the second replacement, verifies the failed session
is absent from both the adapter and `openThreads`, then reopens it successfully
after restoring the adapter method. The source gate passed typecheck, lint, 134
tests, production bundle, source Electron E2E, macOS lifecycle E2E, and smoke.
The exact source revision was rebuilt as an unsigned macOS arm64 DMG/ZIP;
packaged Preview/Terminal E2E, packaged smoke, ZIP/DMG integrity, arm64 native
payload inspection, no-build-cache inspection, and high-severity dependency
audit (0 vulnerabilities) passed.

## ADR-152 — Serialize integration refreshes and make shutdown terminal

Date: 2026-08-13

Context: MCP and Web Search actions are initiated independently by renderer
controls. Each action can mutate local integration state and rebuild every
open Pi session. Without a queue, two fast actions could interleave
`closeSession`/`openSession` calls for the same Thread. Shutdown created a
second race: disposing MCP/Pi while a queued refresh was still able to reopen
a session could leave an invisible child session or a stale ownership record.

Decision: Route MCP connect/disconnect/remove and Web Search save/remove
through one AppRuntime promise queue. Mark the runtime disposed before waiting
for the queue, make new integration operations fail closed, and make an
in-flight refresh stop at the next lifecycle boundary rather than reopening a
session after shutdown begins. `dispose()` waits for the queue to settle before
disposing MCP, Pi, and SQLite, and remains idempotent.

Alternatives rejected: renderer-side debouncing cannot protect other IPC
callers; allowing concurrent refreshes makes session ownership nondeterministic;
and disposing immediately leaves a late refresh with access to Pi after the
application has started quitting.

Evidence: local integration coverage runs two concurrent real MCP refreshes and
asserts no concurrent Pi closes; a second test blocks a real refresh, calls
`dispose()`, proves Pi is not disposed early, then releases the refresh and
verifies shutdown completes after the refresh is rejected. The source gate
passed typecheck, lint, 136 tests, production bundle, source Electron E2E,
macOS lifecycle E2E, and smoke. The exact source revision was rebuilt as an
unsigned macOS arm64 DMG/ZIP; packaged Preview/Terminal E2E, packaged smoke,
ZIP/DMG integrity, arm64 native payload inspection, no-build-cache inspection,
and high-severity dependency audit (0 vulnerabilities) passed.

## ADR-153 — Make same-view Preview navigation latest-request owned

Date: 2026-08-13

Context: Browser Preview keeps one isolated WebContentsView to preserve normal
back/forward history. A slow localhost response and a second rapid `open()`
could otherwise interleave navigation events: the older page could update the
visible URL/state after the newer request, or its aborted load could surface as
the current error.

Decision: Serialize `loadURL` calls for the view and assign every request a
monotonic revision. Only the latest request revision may publish navigation,
loading, loaded, or error state; close increments the lifecycle/request
revisions before removing the view, invalidating queued work as well. The
existing URL validator and isolated WebContents preferences remain unchanged.

Alternatives rejected: replacing the view for every URL would lose history and
increase resource churn; renderer-side debouncing cannot control main-process
navigation callbacks; and showing the last callback to arrive misrepresents
the user's latest URL.

Evidence: source and packaged Electron E2E use a real delayed HTTP fixture,
start the slow Preview, issue a second open after the first request begins, and
assert that the second URL is the loaded state. Source typecheck, lint, 136
tests, production bundle, source E2E, macOS lifecycle E2E, and smoke passed.
The exact source revision was rebuilt as an unsigned macOS arm64 DMG/ZIP;
packaged delayed Preview/Terminal E2E, packaged smoke, ZIP/DMG integrity,
arm64 native payload inspection, no-build-cache inspection, and high-severity
dependency audit (0 vulnerabilities) passed.

## ADR-154 — Make User Terminal startup single-owner and stale-event safe

Date: 2026-08-13

Context: A fast double-click on the User Terminal Start action could overlap
two renderer start requests. The second PTY retired the first one, but the
retired session's asynchronous exit event could arrive through the first
renderer subscription after the second session was already installed. Because
the subscription closed over the old session while the component state held
the new one, the old exit could clear the visible terminal and leave the user
with a stopped panel even though a live PTY existed.

Decision: Coalesce renderer Start calls while one start is in flight. Carry
independent lifecycle and start revisions so a response after Stop, Project
switch, or teardown is disposed rather than adopted. In the main service keep
an explicit Project-to-session ownership map; starting a replacement stops the
previous session, and an exit callback clears ownership only when its session
is still current. Renderer terminal output and exit events must match both the
subscription's session ID and the current session ref before mutating UI.

Alternatives rejected: relying only on disabling the button would not protect
other renderer or IPC callers; allowing multiple PTYs per Project makes shell
ownership ambiguous; and filtering only in the renderer leaves the main
service able to retain stale PTYs or emit misleading lifecycle callbacks.

Evidence: the terminal-service suite covers real PTY output, sanitized
environment variables, cross-Project ownership rejection, and a second Start
before the first settles. Source Electron E2E performs two immediate Start
clicks, sends a real command through the surviving PTY, asserts output, and
continues through Project isolation. Typecheck, lint, 137 tests, production
bundle, and source Electron E2E passed.

## ADR-156 — Serialize Pi session lifecycle without blocking public follow-up semantics

Date: 2026-08-13

Context: `PiAdapter.openSession()` replaces the session stored for a Thread.
Independent renderer actions can request open/resume, prompt, model changes, or
integration refreshes at the same time. Without a main-process lifecycle
boundary, two opens can orphan the first real `AgentSession`, and archive/delete
can close a session while a queued open is still installing one. A single queue
around the whole `prompt()` call would avoid that race but would also block Pi's
documented streaming `followUp` and `steer` paths until the current Agent pass
settles.

Decision: `AppRuntime` queues only per-Thread session lifecycle work: ensure,
open/read, integration rebuild, archive, delete, and close-before-shutdown.
Agent operations first obtain the current session owner through that queue and
pass the expected public Pi `sessionId` into `PiAdapter`. The adapter validates
the expected owner synchronously with the session lookup before invoking Pi;
operations from a closed or replaced session fail rather than reaching a new
session. The lifecycle queue is then released before the full Agent operation,
so Pi's streaming prompt/follow-up/steer semantics remain usable. Archive,
delete, and refresh still own the close boundary and use the unlocked abort
path inside their serialized lifecycle transaction. MCP/Web Search rebuilds
add a short global refresh window: accepted lifecycle work settles first, new
Thread Agent/session requests fail closed during the rebuild, and refresh-owned
session operations use the queue explicitly. An active Agent operation makes
the refresh fail before it mutates local integration or session state.

Alternatives rejected: queuing complete Agent passes breaks the required
follow-up/steer interaction; renderer-only debouncing cannot protect other IPC
callers; and checking only `hasSession()` permits an old request to target a
new session after replacement.

Evidence: the local-services suite covers concurrent real opens, open/archive
ordering, a pending first Agent operation whose second follow-up completes
without waiting for the first, and fail-closed new Thread work during a real
MCP session rebuild. The Pi adapter suite covers the public follow-up option
and rejects a stale session owner. Typecheck, lint, 141 tests,
production build, source Electron E2E, macOS lifecycle E2E, and source smoke
passed. macOS packaging evidence is recorded in the implementation status
release checkpoint; Windows target-native and live image-provider validation
remain open and are not replaced by mocks.

## ADR-157 — Keep deferred platform/provider evidence explicit in the MVP checkpoint

Date: 2026-08-13

Context: the macOS arm64 application now has complete local runtime, packaged
smoke, Preview/Terminal, native payload, dependency, and source acceptance
evidence. The Definition of Done still requires target-native Windows
verification and image input when a provider/model supports it. This host has
no Windows runner/emulator available, and the user explicitly deferred Windows
and image-model work for the current milestone.

Decision: keep the macOS/text-provider release candidate runnable and document
Windows target-native runtime/installer/PTY and live image-provider inference as
open acceptance gaps. Retain the real image capability gate and adapter
rejection path; do not add a fake provider, permanent mock, or claim the overall
Goal complete. The documented macOS artifacts and passing gates are evidence
for the implemented scope only.

Evidence: final macOS arm64 DMG/ZIP passed packaged HTTP Preview + PTY E2E,
packaged smoke, ZIP/DMG integrity, arm64 native payload inspection, no-build
cache inspection, and high-severity dependency audit. The status checkpoint
records the remaining DoD items and their smallest external prerequisites:
target-native Windows execution/package verification and a configured
image-capable provider/model credential.

## ADR-155 — Treat renderer reload as a User Terminal lifecycle boundary

Date: 2026-08-13

Context: AppRuntime intentionally outlives a renderer during macOS window
close/reopen, and a normal renderer reload also keeps the main process alive.
If a User Terminal PTY were owned only by renderer state, a reload or renderer
crash could destroy the session handle while leaving the shell process alive
and invisible to the user.

Decision: Dispose all User Terminal PTYs from the main process when the main
renderer emits `did-start-loading` or `render-process-gone`. Keep the existing
window-close, Project-switch, panel-teardown, and stale-start boundaries in
place. The next renderer instance must require an explicit Start action to
create a new PTY.

Alternatives rejected: relying on renderer cleanup cannot cover a crash or a
reload whose component cleanup is interrupted; waiting for the old session to
exit leaks a user-owned process during that interval; and disposing all Pi or
MCP state would unnecessarily destroy durable application/session ownership.

Evidence: source Electron E2E starts a real PTY, reloads the renderer, and
proves the old session ID cannot write afterward. The source gate passed
typecheck, lint, 137 tests, production bundle, source E2E, macOS lifecycle E2E,
and smoke. The exact source revision was rebuilt as unsigned macOS arm64
DMG/ZIP; packaged E2E, packaged smoke, ZIP integrity, DMG checksum
verification, native arm64 payload inspection, no-build-cache inspection, and
high-severity dependency audit (0 vulnerabilities) passed. Windows
target-native and live image-provider validation remain open and are not
replaced by mocks.

## ADR-158 — Fail closed when a Goal Agent pass rejects before a Pi error event

Date: 2026-08-13

Context: a Goal is persisted as `executing` before its Agent pass starts. Pi
normally reports provider/runtime failures through the normalized
`agent.status:error` event, but `ensureSession()`, public session startup, or
the adapter `prompt()`/`steer()` call can reject before Pi emits any event.
Without a main-process catch boundary, the renderer would show an error while
the durable Goal remained executing with no blocker or next action.

Decision: wrap the main-process `prompt()` and `steer()` Agent boundaries. If
an operation rejects while that Thread's persisted Goal is executing, record a
redacted blocker containing the attempted Pi path, bounded evidence, and the
smallest explicit recovery action. Keep the operation's original error for the
renderer and make the checkpoint idempotent so a later Pi error event cannot
duplicate it. Ordinary Threads and user actions without an executing Goal are
unchanged.

Evidence: the local-services integration test replaces the real Pi session
startup with a rejection before any error event, verifies the Goal becomes
`blocked`, checks the redacted evidence, and proves the injected token is not
persisted. Typecheck, lint, 142 tests, production build, source Electron
smoke, source E2E, and macOS lifecycle E2E passed. The unsigned macOS arm64
DMG/ZIP then passed packaged Preview/Terminal E2E, packaged smoke, ZIP/DMG
integrity, and native payload inspection. Windows target-native and live
image-provider validation remain open and are not replaced by mocks.

## ADR-159 — Require explicit MCP read-only metadata for Plan Mode

Date: 2026-08-13

Context: the default Pi adapter policy correctly classifies custom tools as
MCP risk and denies them in Plan Mode. That was too coarse for ZoMi's
application-owned MCP registry: it blocked read-only MCP inspection even when
the server had declared no destructive operation, while the product contract
requires Plan Mode to allow safe inspection and block mutating MCP tools.

Decision: let the main-process MCP service resolve a registered Pi MCP tool
name to its discovered `readOnlyHint` and `destructiveHint` metadata. Plan Mode
allows a known tool only when the server explicitly declares
`readOnlyHint: true` and does not declare a destructive operation; mutating or
incompletely annotated tools are denied, and unknown names return no override
so the adapter's existing fail-closed policy remains authoritative. The
renderer cannot supply or override this decision; the policy is evaluated at
the adapter tool-call boundary before the MCP invocation closure runs.

Evidence: a real stdio MCP fixture using the public MCP SDK exposes explicit
read-only, destructive, and unannotated tools. The integration test discovered
all three, allowed only the explicit read-only call, denied the destructive
and unannotated calls, denied an unknown MCP name, and confirmed no approval
prompt was requested for the allowed call. The targeted MCP/adapter suite
passed 33 tests and typecheck passed. The complete source gate passed 144
tests, lint, production bundle, source smoke, source Electron E2E, and macOS
lifecycle E2E. A fresh unsigned macOS arm64 DMG/ZIP passed packaged
Preview/Terminal E2E, packaged smoke, ZIP/DMG integrity, and native payload
inspection. Windows target-native and live image-provider validation remain
open and are not replaced by mocks.

## ADR-160 — Keep Goal evidence and blockers main-process-owned

Date: 2026-08-13

Context: `GoalService` needs internal transitions for verification results,
completion, safety blockers, and durable checkpoints. Exposing all of those
actions through the renderer-facing dispatch contract would let an untrusted
renderer forge evidence or make an executing Goal appear blocked/completed,
even if the current React UI never issued those actions.

Decision: define `GoalDispatchAction` as the renderer-safe subset: start, edit,
note, begin verification, continue, pause, resume, and stop. Keep verify,
complete, block, and checkpoint actions available only to main-process service
and lifecycle code. The IPC Zod discriminated union accepts only the safe
subset, and `AppRuntime.dispatchGoal` retains a defensive ownership guard for
direct callers compiled against stale contracts.

Evidence: the local-services integration test submits forged checkpoint and
blocker actions, verifies both reject, and verifies the durable Goal remains
planning with no blocker. The complete source gate passed typecheck, lint, 145
tests, production bundle, source smoke, source Electron E2E, and macOS
lifecycle E2E. The fresh unsigned macOS package gate is recorded in the latest
implementation checkpoint. Windows target-native and live image-provider
validation remain open and are not replaced by mocks.

## ADR-167 — Apply Project identity validation to Streamable HTTP MCP sessions

Date: 2026-08-13

Context: stdio MCP processes are naturally tied to a Project cwd, so the
existing asynchronous root validator protected their connection and tool
paths. Streamable HTTP MCP has no local process cwd, but a Project-scoped
connection can still be created and used after the initial renderer IPC call.
Treating HTTP as globally authorized would leave a gap in the same Project
identity boundary and could allow a stale operation to finish after the
Project directory was replaced or removed.

Decision: when AppRuntime connects or invokes MCP on behalf of a Project,
`McpService` carries the Project validator through HTTP session establishment,
post-discovery registration, and each real `callTool` request. The validator
does not authorize a URL or add a backend; it only confirms that the persisted
Project still resolves to the same canonical root. HTTP remains cwd-independent
for transport reuse, while Project-scoped stdio remains keyed by canonical cwd.

Alternatives rejected: checking only stdio would make security depend on the
transport type; treating every HTTP connection as global would weaken the
Project-scoped AppRuntime contract; retrying after a failed validation could
duplicate a request or hide a real workspace change.

Evidence: the MCP integration test uses a real public-SDK Streamable HTTP
fixture and verifies validator calls before/after connection discovery and
before/after a real tool request. The complete source gate passed typecheck,
lint, 157 tests, and the production Electron bundle. Source smoke, source
Electron E2E, macOS lifecycle E2E, the unsigned macOS arm64 package, packaged
Preview/Terminal E2E, packaged smoke, ZIP/DMG integrity, arm64 native payload
inspection, and high-severity dependency audit (0 vulnerabilities) passed.
Windows target-native and live image-provider validation remain open and are
not replaced by mocks.

## ADR-168 — Keep Terminal cleanup independent from workspace availability

Date: 2026-08-13

Context: a User Terminal PTY is created with a Project workspace cwd, but
stopping that PTY only releases an owned child process. Requiring a fresh
Project-root canonicalization before `stop` meant deleting or replacing the
workspace could prevent cleanup and leave a shell alive until a later app
shutdown. The execution operations must remain root-validated; cleanup has a
different safety requirement.

Decision: authorize Terminal stop with the validated Project ID and the
TerminalService's session owner check only. Do not resolve the workspace root
for stop. Keep root validation before PTY creation and before write/resize, so
the exception cannot be used to run commands or resize a stale session after a
workspace change.

Alternatives rejected: retaining the root check risks orphaned PTYs; removing
ownership checks would let one Project stop another Project's shell; using a
new cwd for stop would be an unnecessary privileged filesystem lookup.

Evidence: a real node-pty integration test deletes the workspace before
stopping the owning session and passes; cross-Project stop remains rejected.
The complete source gate passed typecheck, lint, 158 tests, production bundle,
source smoke/E2E/lifecycle, the unsigned macOS arm64 package, packaged
Preview/Terminal E2E, packaged smoke, ZIP/DMG integrity, arm64 native payload
inspection, and high-severity dependency audit (0 vulnerabilities). Windows
target-native and live image-provider validation remain open and are not
replaced by mocks.

## ADR-166 — Carry Project-root identity through asynchronous service calls

Date: 2026-08-13

Context: a synchronous `projectPath()` check before an IPC operation is not
enough when a native file dialog, filesystem traversal, Git command, MCP
connection, verification process, or live Terminal spans additional work.
The Project root can be replaced during that interval.

Decision: privileged services accept a main-process `validateRoot` callback
owned by AppRuntime. File reads/trees/searches recheck around canonical I/O;
Git checks before and after relevant commands; MCP checks before and after
connection/tool discovery; verification checks immediately before process
creation; and Terminal checks before PTY creation and subsequent input/resize.
The callback resolves the persisted canonical Project identity, so service
code never treats an arbitrary renderer-supplied path as authorization.

Evidence: targeted File/Git/Verification/Terminal/MCP/local-runtime tests cover
validator failures across these asynchronous boundaries; 88 tests passed,
along with typecheck and lint. The complete source gate then passed typecheck,
lint, 156 tests, production bundle, source smoke, source Electron E2E, and
macOS lifecycle E2E. The exact revision was rebuilt as an unsigned macOS
arm64 DMG/ZIP; packaged Preview/Terminal E2E, packaged smoke, ZIP integrity,
DMG checksum verification, arm64 native app/better-sqlite3/node-pty
inspection, and `npm audit --omit=dev --audit-level=high` (0 vulnerabilities)
passed. Windows target-native and live image-provider validation remain open
and are not replaced by mocks.

## ADR-165 — Revalidate Project identity before every Pi tool call

Date: 2026-08-13

Context: a Project-root check before `openSession` protects new sessions, but
Pi keeps its workspace `cwd` for the life of an already-open session. If that
directory is later replaced by an external symlink/junction, a stale session
could otherwise execute a built-in or custom tool against the wrong location.

Decision: expose an adapter-owned `workspacePath` callback in the Pi
permission gate. The adapter invokes it immediately before every public Pi
`tool_call`, compares the current canonical Project root with the session's
original cwd, and blocks on lookup failure or mismatch. AppRuntime implements
the callback through `ProjectService.getProjectPath()`, so the same root
identity policy covers built-in Pi tools, MCP tools, and shell commands while
preserving the existing per-path canonical checks.

Evidence: the Pi adapter integration suite replaces an already-open session's
Project directory with an external symlink and verifies the tool call is
blocked. The local-services suite repeats the same scenario through the real
AppRuntime callback. The targeted suites passed 23 Pi-adapter tests and 62
local-services tests. The complete source gate then passed typecheck, lint,
151 tests, production bundle, source smoke, source Electron E2E, and macOS
lifecycle E2E. The exact revision was rebuilt as an unsigned macOS arm64
DMG/ZIP; packaged Preview/Terminal E2E, packaged smoke, ZIP integrity, DMG
checksum verification, arm64 native app/better-sqlite3/node-pty inspection,
and `npm audit --omit=dev --audit-level=high` (0 vulnerabilities) passed.
Windows target-native and live image-provider validation remain open and are
not replaced by mocks.

## ADR-161 — Bound Web Search input and provider payloads at the service boundary

Date: 2026-08-13

Context: Web Search is intentionally a local provider integration, so provider
configuration and returned data are untrusted external input. Passing an
unbounded renderer query or arbitrarily large provider titles/snippets into
the Agent event stream could create denial-of-service conditions, oversized
transcripts, and unstable UI state even when the configured provider itself is
legitimate.

Decision: normalize and validate the user query in the main-process Web Search
service, requiring non-empty trimmed text of at most 1,000 characters. Bound
provider result arrays to eight entries and bound each normalized title to 500
characters and snippet/content to 4,000 characters before results cross into
the Agent/UI event path. Preserve the existing provider-specific configuration
and redaction behavior; do not silently turn malformed input into a fake
result.

Evidence: the Web Search integration suite rejects whitespace and overlong
queries and verifies that a provider fixture returning 20 oversized records is
bounded to eight records with the documented field limits. The complete source
gate passed typecheck, lint, 146 tests, production bundle, source smoke, source
Electron E2E, and macOS lifecycle E2E. The exact source revision was rebuilt
as an unsigned macOS arm64 DMG/ZIP; packaged Preview/Terminal E2E, packaged
smoke, ZIP/DMG integrity, and native arm64 payload inspection passed. Windows
target-native and live image-provider validation remain open and are not
replaced by mocks.

## ADR-162 — Bound untrusted MCP tool output before transcript persistence

Date: 2026-08-13

Context: MCP servers are user-configured local or remote integrations, but
their returned content is still untrusted. A server could return thousands of
items or very large text/metadata values. Passing that response unchanged
through a Pi custom-tool result would inflate the session transcript and
renderer event payload, degrading daily use and making a compromised server a
denial-of-service vector.

Decision: enforce the output budget in `McpService` after the MCP SDK call and
before the result enters the Pi custom-tool contract. Keep at most 32 content
items and 256,000 characters of normalized content, each text item is limited
to 32,000 characters, and structured details have a separate 64,000-character
serialized cap with recursive depth/item limits. Apply recursive depth/item
limits and credential-shaped text redaction while constructing both paths.
Truncation is explicit; no synthetic success result is created and the
underlying MCP call remains a real call.

Evidence: a real stdio MCP SDK fixture returns 80 text items with oversized
text and metadata. The integration test verifies bounded content/details and
that the fixture credential-shaped value does not cross the Pi tool result
boundary. The targeted MCP suite passed 12 tests. The complete source gate
passed typecheck, lint, 147 tests, production bundle, source smoke, source
Electron E2E, and macOS lifecycle E2E. A fresh unsigned macOS arm64 DMG/ZIP
then passed packaged Preview/Terminal E2E, packaged smoke, ZIP/DMG integrity,
and native arm64 payload inspection. Windows target-native and live
image-provider validation remain open and are not replaced by mocks.

## ADR-163 — Fail safely on malformed Web Search provider payloads

Date: 2026-08-13

Context: Web Search providers are external network inputs. Even a successful
HTTP response can contain `null`, primitive, or otherwise malformed entries;
the service must not turn one bad record into an uncaught property-access
error that destabilizes the Agent tool or hides valid neighboring results.

Decision: validate the response container and each result item as a plain
record before reading title, URL, or snippet/content fields. Ignore malformed
records, retain valid bounded HTTP(S) results, and preserve real HTTP/network
failures as errors. No fallback provider or fabricated result is introduced.

Evidence: the Web Search integration suite supplies malformed Brave and Tavily
records alongside a valid result and verifies that only the valid result is
returned without an uncaught exception. The targeted Web Search suite passed
8 tests. The complete source gate passed typecheck, lint, 148 tests, production
bundle, source smoke, source Electron E2E, and macOS lifecycle E2E. A fresh
unsigned macOS arm64 DMG/ZIP then passed packaged Preview/Terminal E2E, packaged
smoke, ZIP/DMG integrity, and native arm64 payload inspection. Windows
target-native and live image-provider validation remain open and are not
replaced by mocks.

## ADR-164 — Recheck persisted Project roots before privileged operations

Date: 2026-08-13

Context: adding a Project canonicalizes its directory, but the directory can
later be deleted and replaced by a symlink or junction. Returning the persisted
path without rechecking would let a later Pi session, MCP cwd, Terminal, Git,
Files, or Goal verification operation silently retarget an external workspace.

Decision: `ProjectService.getProjectPath()` is the main-process Project-root
boundary. It resolves the persisted path with native `realpath`, verifies that
the result is still a directory, and requires it to match the originally
canonicalized path (case-insensitively on Windows). AppRuntime routes all
Project-owned privileged paths through this method; a missing or changed root
fails closed with an actionable re-selection error. This is a root-identity
check in addition to the existing per-file/per-command canonical containment
checks, not a permission to follow a changed root.

Evidence: the local-services integration suite replaces a registered Project
directory with a real external symlink and verifies that both the public path
boundary and Project-scoped MCP listing reject the changed root. Typecheck and
the targeted local-services suite (61 tests) passed. The complete source gate
then passed typecheck, lint, 149 tests, production bundle, source smoke, source
Electron E2E, and macOS lifecycle E2E. The exact revision was rebuilt as an
unsigned macOS arm64 DMG/ZIP; packaged Preview/Terminal E2E, packaged smoke,
ZIP integrity, DMG checksum verification, arm64 native app/better-sqlite3/
node-pty inspection, and `npm audit --omit=dev --audit-level=high` (0
vulnerabilities) passed. Windows target-native and live image-provider
validation remain open and are not replaced by mocks.

## ADR-169 — Make authentication prompt completion observable

Date: 2026-08-13

Context: Pi authentication prompts are asynchronous main-process requests. A
user can answer or cancel them, but a prompt can also expire or be rejected by
runtime shutdown. Without a completion event, the renderer could keep showing
an already-dead dialog and only discover the stale request after another click.

Decision: add a typed `auth.prompt.resolved` domain event with `answered`,
`cancelled`, and `expired` outcomes. AppRuntime emits it after removing the
pending request and before resolving/rejecting Pi's promise; shutdown emits a
cancelled event for every pending request. The renderer closes only the matching
request and surfaces an actionable expiry message. Secret/manual-code input is
still cleared before response handling.

Evidence: the local-services integration suite covers answer ordering, timeout,
explicit cancellation, and shutdown resolution. Typecheck, targeted lint, and
102 tests passed. No credential value crosses the new event.

## ADR-170 — Preserve current-flow Pi auth information across prompts

Date: 2026-08-13

Context: Pi's public OAuth/device-code flow can notify ZoMi with an
authorization URL or device code and then request a manual code or selection.
Clearing `auth.info` whenever a prompt arrives hides the link the user needs;
retaining info from a previous sign-in would be equally confusing.

Decision: clear auth info at the start of a new OAuth login, retain it while
that same flow advances through prompts, and clear it only on prompt resolution
or login failure. The existing main-process redaction and credential-free URL
validation remain unchanged.

Evidence: source inspection of the installed Pi interaction sequence confirms
the notify-then-prompt ordering. The renderer change is covered by the typed
event lifecycle and existing auth prompt integration tests; no secret value is
stored or emitted.

## ADR-171 — Serialize Pi authentication login attempts

Date: 2026-08-13

Context: an OAuth/device-code flow can remain active while the renderer is
showing authorization information or waiting for a prompt. A second click or
another renderer caller must not start a second Pi login flow and interleave
prompt ownership or provider state.

Decision: keep a main-process auth-mutation guard around the public Pi `login`
call and reject concurrent attempts with an actionable error. Mirror the guard
in the renderer for immediate duplicate-click feedback, while retaining the
main-process check as the enforcement boundary. Release the guard in a
`finally` block so cancellation, failure, and success all allow a subsequent
login. ADR-172 extends the same boundary to API-key login and logout.

Evidence: the local-services integration test uses a real AppRuntime and a
barrier around the installed Pi adapter to verify concurrent rejection followed
by a successful later login. Typecheck, lint, 161 tests, production build,
source smoke/E2E/lifecycle, native rebuild, packaged E2E/smoke, package
integrity, arm64 native inspection, and high-severity dependency audit passed.

## ADR-172 — Serialize all Pi credential mutations and make shutdown auth-safe

Date: 2026-08-13

Context: OAuth login was protected from duplicate login calls, but Settings API
key save and logout could still interleave with an active Pi authentication
flow. In addition, application shutdown could dispose Pi while an interactive
prompt was still awaiting a renderer response.

Decision: AppRuntime applies one main-process single-flight boundary to OAuth,
API-key login, and logout. It retains a settled promise for the active
mutation. Shutdown marks the runtime closed, cancels and emits completion for
pending auth prompts before waiting for the active mutation, and rejects any
new prompt request after shutdown begins. Pi is disposed only after that
mutation has settled.

Evidence: local-services integration tests cover concurrent OAuth/API-key/logout
rejection, later mutation recovery, an in-flight prompt cancelled during
runtime disposal, and a mutation queued after shutdown that never enters Pi.
The complete source gate passed typecheck, lint, 164 tests,
production build, source smoke/E2E/lifecycle, and the macOS arm64 package gate
passed native rebuild, packaged E2E/smoke, ZIP/DMG integrity, native payload
inspection, and `npm audit --omit=dev --audit-level=high` with 0
vulnerabilities. Windows target-native runtime/installer/PTY and the
user-deferred live image-provider validation remain open and are not replaced
by mocks.

## ADR-173 — Keep current-source Windows static packaging evidence separate from runtime proof

Date: 2026-08-13

Context: the macOS host can assemble a Windows x64 Electron directory package
and ZIP from the bundled Windows native prebuilds, but it cannot execute the
Windows application, exercise Windows PTY behavior, or reliably run the
electron-builder NSIS toolchain. Older static artifacts also do not prove that
the latest source revision is packaged.

Decision: refresh static Windows artifacts from the current source with
`electron-builder --win --x64 --config.npmRebuild=false`, require the
`afterPack` native payload guard, and inspect PE/native contents plus ZIP
integrity. Record this as artifact evidence only. Target-native Windows
runtime, installer install/uninstall, Preview/Terminal E2E, and PTY behavior
remain CI/Windows-runner acceptance evidence. Do not convert a cross-host
static package into a runtime claim.

Evidence: current-source x64 directory and ZIP were generated on 2026-08-13;
the PE32+ app, better-sqlite3 win32-x64 payload, node-pty pty/winpty/ConPTY
payloads, and ZIP integrity passed. NSIS generation attempted on macOS arm64
and failed only when its bundled x86 `makensis` could not spawn with
`Unknown system error -86`. The target-native Windows workflow remains the
smallest required next evidence path.

## ADR-174 — Ignore auth events outside the active renderer login flow

Date: 2026-08-13

Context: Pi's public `notify` callback carries provider information but no
request ID. A delayed authorization URL or prompt could therefore arrive after
the renderer's login promise had settled and be rendered as if it belonged to
a new flow.

Decision: each renderer-started OAuth flow receives a non-secret flow ID. The
main process carries that ID through Pi's prompt/notify callbacks and emits it
on `auth.info`, `auth.prompt.requested`, and `auth.prompt.resolved`. The
renderer records both provider and flow ID, accepting those events only while
that exact flow is in flight. The main process remains authoritative for prompt
ownership, credential mutation serialization, redaction, and execution. The
renderer clears the flow marker in the login `finally` path.

Evidence: the local-services integration test verifies that two consecutive
flows for the same provider retain distinct IDs on auth info and prompt
requested/resolved events. The renderer guard is paired with typecheck, lint,
source Electron auth/Settings E2E, and the Terminal/lifecycle/smoke gates. No
auth information or credential value is persisted.

## ADR-175 — Keep the current-source package evidence synchronized with auth-flow changes

Date: 2026-08-13

Context: the renderer auth-flow correlation and Terminal E2E race fix changed
the current source after the previous macOS and Windows artifact checkpoints.
Reusing those older artifacts would make the implementation status ambiguous.

Decision: after a source change that affects the packaged app, refresh the
macOS package and the Windows static directory/ZIP from the same source
revision before recording release evidence. Keep target-native Windows
runtime, installer, and PTY evidence separate from cross-host static checks.

Evidence: the current source passed typecheck, lint, 165 tests, production
build, source Electron E2E, macOS lifecycle E2E, source smoke, macOS arm64
native rebuild, packaged E2E, packaged smoke, ZIP/DMG integrity, arm64 native
payload inspection, and `npm audit --omit=dev --audit-level=high` with 0
vulnerabilities. The refreshed Windows x64 directory and ZIP passed the
`afterPack` native guard, PE/native payload inspection, ZIP integrity, and
required archive-member checks. Windows target-native launch/install,
Preview/Terminal E2E, and PTY behavior remain unverified on this macOS host;
the previously observed NSIS `makensis` spawn failure on macOS arm64 remains
a packaging-host limitation rather than a product-runtime result.

## ADR-177 — Make clean-install native preparation and artifact lookup explicit

Date: 2026-08-13

Context: a clean `npm ci` exposed two independent setup races: parallel Vitest
workers could race Electron's first binary extraction, and
`electron-builder install-app-deps` could leave the macOS/Linux node-pty
`spawn-helper` without execute permission. Separately, packaged verification
did not automatically discover the documented current-source Windows output
directories.

Decision: keep Electron installation and native preparation as explicit,
serial, reusable npm gates. `verify:electron` performs a single-process binary
preflight; `prepare:native` restores and verifies the Unix helper mode and is
called by both `test` and `rebuild:native`. Packaged smoke/E2E discover the
standard `dist/win-unpacked`, `dist/win-current-source`, and
`dist/win-release-ci` locations while still allowing an explicit
`ZOMI_PACKAGED_BINARY` override.

Evidence: after reproducing both failures immediately after `npm ci`, the fixed
path passed clean `npm ci`, Electron preflight, native rebuild, typecheck, lint,
165 tests, production build, source and packaged Electron gates, and the
current macOS arm64 package checks. The refreshed Windows x64 directory/ZIP
passed its native payload guard, PE inspection, ZIP integrity, and archive
member checks. This decision changes only setup/verification behavior; it does
not add a mock agent or alter Pi integration.

## ADR-178 — Make successful `/model` changes atomic from the Composer's point of view

Date: 2026-08-13

Context: the application-layer `/model` command successfully changed the Pi
session and persisted the Thread selection, but asynchronous snapshot refresh
could leave the submitted command visible in the Composer. The old resolver
also accepted only a bare model id or name, which made the common
`provider/model-id` form unavailable and made duplicate bare ids ambiguous.

Decision: resolve `/model` against the live Pi catalog with a qualified
`provider/model-id` match first, then accept only a unique bare id or unique
case-insensitive model name. Ambiguous references fail closed. A successful
command captures its submission Thread id, refreshes the persisted snapshot,
and clears that Thread's Composer state directly so a re-render or active
selection change cannot restore stale command text.

Alternatives rejected: matching the first duplicate id would silently select
the wrong provider; clearing only the current React closure would make the
command appear to succeed while leaving user-visible stale input after an
async refresh; sending a prompt to test the command would turn a local model
selection acceptance test into an external provider request.

Evidence: the shared resolver unit coverage verifies qualified, unique bare,
unique name, and ambiguous-id behavior. The source Electron E2E uses the
installed Pi catalog and a temporary local API-key fixture only to exercise
model selection (no provider prompt), then verifies the Thread snapshot,
Composer clearing, and text-only image capability state. The source gate passed
typecheck, lint, 166 tests, production build, source E2E, macOS lifecycle E2E,
and smoke. Windows target-native runtime/installer/PTY and the user-deferred
live image-provider validation remain open and are not replaced by mocks.

## ADR-179 — Validate MCP environment names before encrypted persistence

Date: 2026-08-13

Context: MCP environment values are user-configured secrets and are encrypted
before being stored locally. The previous boundary rejected process-control
keys such as `NODE_OPTIONS`, but accepted empty, separator-containing, or
control-character names until child-process construction. That made a server
appear saved even though the configuration was not portable or safely
representable in a macOS/Windows child environment.

Decision: require every explicitly configured MCP environment name to match the
portable process-variable form `[A-Za-z_][A-Za-z0-9_]*` before encryption or
database persistence. The same filter is applied again while building the
stdio child environment, followed by the existing process-control denylist.
The empty-key case uses an explicit `undefined` check so a found empty string
cannot bypass validation.

Alternatives rejected: relying on Node's permissive in-memory `process.env`
behavior is not cross-platform evidence; allowing malformed names and
silently dropping them at spawn makes saved configuration misleading; storing
first and validating later unnecessarily persists untrusted secret material.

Evidence: unit coverage verifies portable names, malformed names, control
characters, and child-environment filtering. MCP integration coverage verifies
invalid names fail before any server row is persisted, while the existing real
stdio/Streamable HTTP, process-control, Project binding, and Pi registry tests
remain green. The source typecheck, lint, and affected 54-test slice passed.

## ADR-180 — Clear slash-command Composer state only after success

Date: 2026-08-13

Context: Slash commands are local application actions, and their IPC/Pi calls
can fail for ordinary recoverable reasons. `/model` already preserved failed
input, but `/compact` and `/plan` cleared the Composer before awaiting the
operation, so a rejected short-session compaction or Plan Mode boundary error
forced the user to retype the command.

Decision: await `/compact` and `/plan` success before clearing the submitting
Thread's Composer state. On failure the existing send error path restores the
exact command, while successful commands clear it and update the relevant
session/UI state. This keeps retry behavior consistent without swallowing or
fabricating Pi errors.

Alternatives rejected: clearing optimistically loses user work; adding a
special-case synthetic recovery message would still lose the command and could
hide the real IPC/Pi failure; auto-retrying compaction would violate explicit
user control over session operations.

Evidence: the source Electron E2E invokes real `/compact` on a fresh short Pi
session, observes the failure, and verifies `/compact` remains in the Composer.
Typecheck, lint, 39 focused unit tests, full 168-test source build, source
E2E, refreshed unsigned macOS arm64 packaging, packaged Preview/Terminal E2E,
packaged smoke, and current package integrity/native/audit checks passed.
Windows target-native runtime/installer/PTY and the user-deferred live
image-provider validation remain open and are not replaced by mocks.

## ADR-181 — Parse MCP environment input before sending it over IPC

Date: 2026-08-13

Context: the MCP form previously built its environment object by splitting
every line and silently filtering lines without `=`. That made a typo appear to
save successfully, and values containing `=` depended on ad hoc renderer logic.
The main process correctly validated persisted names, but the renderer gave no
line-level feedback and cleared the input even when save failed.

Decision: add a shared `parseMcpEnvironment` boundary that ignores blank lines,
splits on the first `=`, preserves the rest of the value, and rejects malformed,
non-portable, or process-control names with line context. The parser reuses the
shared environment predicates used by the main process. The MCP form clears
environment input only after a successful save; a failed save keeps it for
retry.

Alternatives rejected: silently dropping malformed lines makes local
configuration misleading; trimming or splitting the whole value corrupts
tokens and URLs; relying only on main-process rejection delays feedback and
does not identify the bad line; duplicating regex rules in the renderer would
allow UI and child-process policy to drift.

Evidence: parser unit coverage verifies blank lines, embedded separators,
line-aware malformed input, invalid names, and process-control rejection. The
full source gate passed typecheck, lint, 170 tests, production build, source
Electron E2E (including malformed-input recovery), refreshed macOS arm64
packaging, packaged Preview/Terminal E2E, and packaged smoke. Windows
target-native runtime/installer/PTY and the user-deferred live image-provider
validation remain open and are not replaced by mocks.

## ADR-182 — Filter standalone provider `KEY` environment aliases

Date: 2026-08-13

Context: the inherited environment policy already removed names containing
`API_KEY`, `TOKEN`, `SECRET`, and related credential tokens before launching
Pi bash or the User Terminal. It did not remove common provider aliases such as
`OPENAI_KEY` or `DEEPSEEK_KEY`, so a credential could cross the child-process
boundary without using the more explicit `*_API_KEY` spelling.

Decision: treat a standalone `KEY` token as credential-shaped, with the same
boundary-aware matching used for the existing patterns. This removes
`OPENAI_KEY` and `DEEPSEEK_KEY` while retaining unrelated names such as
`KEYBOARD_LAYOUT`. Explicit MCP values remain supported through the dedicated
MCP configuration path, which applies its own portable-name and process-control
checks.

Alternatives rejected: allowlisting only known provider names would become
stale and miss user-configured providers; filtering every name containing the
letters `key` would break unrelated runtime settings; passing the full parent
environment would violate the local credential boundary.

Evidence: unit coverage now verifies both provider aliases are removed from
ordinary inherited environments while `KEYBOARD_LAYOUT` is retained. After the
change, typecheck, lint, 170 unit/integration tests, production build, source
Electron E2E, lifecycle E2E, refreshed macOS arm64 packaging, packaged
Preview/Terminal E2E, packaged smoke, native payload/integrity checks, and
`npm audit --omit=dev --audit-level=high` passed. The refreshed Windows x64
static ZIP passed static PE/native payload and archive checks; target-native
Windows execution remains unverified. The user-deferred live image-provider
run remains open; this hardening introduces no backend or mock path.

## ADR-183 — Keep the Codex-language shell conversation-first

Date: 2026-08-13

Context: The product request asks for a design language close to Codex while
the MVP still needs ZoMi-specific Projects, Threads, Goals, MCP, Preview, and
local-first controls. A visual change must preserve those surfaces and must be
checked against the real Electron renderer rather than a static mock.

Decision: keep the current graphite/light shell grammar: compact left
Project/Thread navigation, one dominant central conversation and Composer, and
a narrow contextual rail that expands into the active tool or Settings panel.
Use quiet borders, restrained typography, semantic pinned icons, and explicit
status/capability labels; keep Goal, MCP, Preview, and local-first security copy
as ZoMi-owned product surfaces instead of copying Codex-specific branding or
behavior.

Alternatives rejected: adding a separate dashboard or card-heavy home screen
would weaken the coding conversation as the primary task; copying another
product's brand assets or exact implementation would create unnecessary
coupling and would not express ZoMi's local-first boundaries.

Evidence: current-source macOS Electron captures at
`dist/ui-audit-current-20260813/` cover first-run, active Thread, Settings, and
Goal empty states at 1440×900. The source Electron E2E and macOS lifecycle E2E
passed after the review. This is visual-layout evidence only; it does not
claim full accessibility compliance, Windows native runtime evidence, or live
image-provider validation.

## ADR-184 — Apply process-startup controls to every ordinary child boundary

Date: 2026-08-13

Context: ZoMi already filtered inherited credentials before launching Pi bash,
User Terminal, Goal Verification, and Git, and separately rejected startup
controls for MCP configuration. The ordinary child paths could still inherit
`NODE_OPTIONS`, `PYTHONPATH`, dynamic-loader variables, or shell-startup hooks,
allowing the parent environment to alter the requested child before its
command ran.

Decision: use one shared process-control predicate for all inherited child
environments and for explicit MCP values. Reject Node/Electron module controls,
interpreter startup variables, `LD_*`/`DYLD_*` loader controls, and shell
startup hooks before every ordinary child starts. Preserve the existing
allowlist and credential filtering, and continue allowing explicitly
configured MCP credentials and normal settings that are not process controls.

Alternatives rejected: filtering only MCP leaves Pi bash, Terminal, Git, and
verification exposed; filtering only credentials misses code-loading and
loader injection; stripping the complete environment would break normal local
developer workflows and MCP configuration.

Evidence: unit coverage verifies inherited `NODE_OPTIONS`, `PYTHONPATH`, and
`DYLD_INSERT_LIBRARIES` are removed while ordinary settings remain. Real PTY
coverage confirms the controls do not appear in User Terminal output, while
the existing stdio MCP integration confirms configured PATH/credentials remain
available and configured startup controls are removed. Typecheck, lint, 170
tests, production build, source E2E, lifecycle E2E, refreshed macOS packaging,
packaged Preview/Terminal E2E, packaged smoke, native/integrity checks, and
high-severity dependency audit passed. Windows target-native runtime and the
user-deferred live image-provider run remain open; this decision adds no
backend or mock path.

## ADR-185 — Keep the Pi dependency on the current public stable release

Date: 2026-08-13

Context: ZoMi must integrate Pi through its installed public SDK or extension
surface and should track the current stable package without guessing at API
changes. The repository is pinned to `@earendil-works/pi-coding-agent@0.84.1`.

Decision: retain Pi `0.84.1`. The npm `latest` dist-tag, the installed
dependency, `package.json`, and `package-lock.json` all agree. The adapter is
validated against the installed package's public declarations and SDK
documentation, including session creation, resource loading, extension hooks,
custom/built-in tools, streaming events, settled-agent state, steering, and
compaction. No upgrade is warranted until the registry publishes a newer
stable release, and no Pi source is copied, forked, modified, or accessed via
CLI-output parsing.

Alternatives rejected: upgrading to an unverified version would create
avoidable compatibility risk; pinning an older release would ignore the
current stable package; reaching into nested/private Pi internals or forking
the engine would violate the product integration boundary.

Evidence: the npm registry query on 2026-08-13 reports `latest: 0.84.1`;
`npm ls --depth=0` and lockfile resolution match it. Installed Pi SDK/types/
docs were inspected, and the adapter imports only the package's public
exports. The same revision passed typecheck, lint, 170 tests, production
build, source and packaged Electron E2E, macOS lifecycle/smoke, package
integrity/native checks, and high-severity dependency audit. Windows
target-native runtime/installer/PTY and the user-deferred live image-provider
validation remain open evidence items.

## ADR-186 — Validate the direct provider path with an isolated credentialed run

Date: 2026-08-13

Context: local catalog and model-selection tests prove that Pi can expose a
provider, but they do not prove that a real assistant request leaves the local
app through the selected provider. The user supplied a temporary DeepSeek key
for this verification and explicitly deferred image-model validation.

Decision: use the existing isolated `scripts/e2e-provider.ts` harness for a
text-only DeepSeek inference check. Supply the key through hidden stdin rather
than command-line arguments or repository files; run with temporary Electron
user data and a temporary Pi agent directory; remove provider auth and close
the app in `finally`; record only pass/fail metadata. Do not attach an image or
claim criterion 17 from a text-only model.

Evidence: the real macOS Electron harness selected `deepseek-v4-flash`,
submitted a text prompt, and observed a completed assistant stream with a
clean command exit. No ZoMi backend was involved, and post-run inspection
found no ZoMi provider-E2E process or temporary directory. The key and raw
provider response were not printed, stored in fixtures, or documented. A
credentialed live image-provider run remains intentionally deferred.

## ADR-187 — Make live provider tool-card evidence explicit and opt-in

Date: 2026-08-13

Context: a final assistant sentence can prove response completion but cannot
prove that a provider request actually executed a structured Pi tool. The
credentialed provider harness previously asserted only assistant text.

Decision: add an optional `ZOMI_E2E_EXPECT_TOOL` assertion to the existing
isolated harness. When set, it waits for a completed renderer `.tool-card` with
the requested tool name; the default provider E2E remains unchanged. The
README documents the opt-in use with a read-only file prompt. This verifies
live provider integration without adding test-only branches to production
runtime code or inventing a mock tool result.

Evidence: typecheck and lint passed after the harness change. A real DeepSeek
text run with `ZOMI_E2E_EXPECT_TOOL=read` produced a completed `read` tool card
and then a completed assistant stream in the local Electron app. The harness
used hidden stdin, isolated temporary data, and cleanup; no key or raw provider
response was recorded. Image-model validation remains user-deferred. The
current source then passed the refreshed macOS arm64 native rebuild/package,
packaged Preview/Terminal E2E, packaged smoke, ZIP/DMG integrity, arm64
payload, no-build-directory, and high-severity dependency-audit checks.
Windows target-native runtime evidence remains unavailable on this host.

## ADR-188 — Keep Windows acceptance evidence target-native and CI-owned

Date: 2026-08-13

Context: the macOS host can inspect Windows PE/native payloads and assemble a
ZIP, but cannot execute Windows Electron lifecycle, NSIS installation,
uninstallation, or node-pty behavior. The repository already contains a
Windows runner workflow with a target-native install-and-test path.

Decision: treat `.github/workflows/verify.yml` as the authoritative Windows
acceptance route. It rebuilds dependencies on `windows-2022`, runs source
checks, creates the Windows release artifacts, installs the NSIS package,
launches the installed executable, runs packaged Preview/Terminal E2E, checks
the uninstaller, and cleans temporary data. Keep macOS-produced Windows ZIP/PE
inspection as artifact evidence only; never promote it to runtime proof.

Alternatives rejected: claiming cross-host PE inspection proves runtime would
hide native PTY and installer failures; adding a permanent Windows mock would
violate the product boundary; removing Windows criteria would contradict the
specification. The user's temporary deferral changes scheduling, not the
acceptance definition.

Evidence: workflow, `afterPack`, `scripts/packaged-e2e.ts`, and
`scripts/packaged-smoke.ts` were audited together on 2026-08-13. The current
macOS host still has no Windows runtime/installer/PTY execution evidence, so
that acceptance gap remains explicitly open.

## ADR-189 — Release the installed Windows process before artifact E2E

Date: 2026-08-13

Context: the Windows CI job first starts the NSIS-installed app for a direct
smoke check, then uses Playwright to launch the same executable for packaged
Preview/Terminal E2E. Electron's single-instance behavior can route or reject
the second launch if the first process remains alive. The job also temporarily
sets `ZOMI_PACKAGED_BINARY` to the installed path, which becomes invalid after
the NSIS uninstall.

Decision: stop and wait for the installed smoke process before launching the
Playwright E2E, and remove `ZOMI_PACKAGED_BINARY` both after the installed E2E
and in the cleanup path. The later packaged smoke therefore resolves the
current release unpacked artifact, while the installed-app E2E still targets
the exact executable that was installed.

Evidence: the workflow was statically audited and patched on 2026-08-13. This
host cannot execute the Windows job; target-native Windows runtime, installer,
and PTY evidence remains open until the `windows-2022` runner executes it.

## ADR-190 — Block inherited Git redirection and external-command hooks

Date: 2026-08-13

Context: all ordinary ZoMi child boundaries shared the credential and
interpreter-startup filter, but Git-specific environment variables such as
`GIT_DIR`, `GIT_CONFIG_COUNT`, `GIT_SSH_COMMAND`, `GIT_ASKPASS`, and
`GIT_EXTERNAL_DIFF` could still redirect a workspace, inject configuration, or
invoke an external helper. The same inherited environment reaches Git,
Verification, User Terminal, and Pi's public bash tool.

Decision: extend the shared process-control predicate to remove all `GIT_*`
controls except ordinary `GIT_AUTHOR_*`/`GIT_COMMITTER_*` name/email/date
metadata, plus `SSH_ASKPASS`. This keeps explicit local commit metadata usable
while ensuring ZoMi-owned `-C` workspace and `--no-ext-diff` boundaries cannot
be redirected by the parent environment. The denylist is applied to ordinary
children and to explicit MCP values.

Alternatives rejected: filtering only known `GIT_DIR`/SSH variables would miss
new Git config and hook controls; stripping all `GIT_*` would break normal
commit identity metadata; passing the full environment would let Git escape
the selected Project or invoke untrusted helpers.

Evidence: unit coverage verifies the shared predicate and MCP merge; real Git
status coverage remains on the requested repository when inherited `GIT_DIR`
and `GIT_WORK_TREE` point elsewhere; Verification and real PTY coverage confirm
the controls are absent. The focused 71-test slice and full 172-test source
gate passed, along with typecheck, lint, source E2E, lifecycle, and smoke.
macOS packaged and Windows target-native evidence are tracked separately; no
backend or mock path was added.

## ADR-191 — Clear provider/search secret inputs after failed saves

Date: 2026-08-13

Context: ordinary Composer submissions restore failed text so users can edit
and retry, but provider API keys and Web Search credentials are secrets. Keeping
a failed secret submission in a renderer password input would extend its
lifetime in the DOM and make accidental exposure easier. At the same time, a
failed auth mutation must not discard a previously working credential or poison
the next retry.

Decision: clear the Settings provider and Web Search password inputs in a
`finally` path after every save attempt, including failures. Keep the existing
credential only in its main-process/Pi-owned encrypted boundary, surface only a
redacted error, and let the user paste a fresh value for retry. Retain the
existing Pi adapter rollback and AppRuntime single-flight behavior.

Alternatives rejected: restoring the failed secret like Composer text would
leave sensitive material in the renderer DOM; silently treating a failed save
as success would hide auth/configuration errors; removing the previous
credential on failure would break recovery and violate local-first usability.

Evidence: adapter regressions cover failed login and post-persist rollback for
both local-overlay and Pi-owned credentials; AppRuntime coverage verifies auth
mutation serialization and later retry. The source gate passed 172 tests,
typecheck, lint, production build, Electron E2E, lifecycle E2E, and smoke. The
real provider harness completed DeepSeek text inference and a structured
read-only tool card while keeping the credential out of logs and fixtures.

## ADR-192 — Make MCP reconnect replacement transactional

Date: 2026-08-13

Context: reconnecting an MCP server previously closed the active connection
before the replacement had completed secure-value decryption, transport
construction, handshake, and tool discovery. A typo or transient failure
could therefore remove working tools from an open Pi session. The cleanup path
could also mask failures that occurred before the MCP `Client` existed.

Decision: construct, connect, discover, and Project-validate the replacement
first. Only after those steps succeed does `McpService` close the old
connection, install the new one, and publish `connected`. On failure, close
only resources created by the attempted replacement, preserve the existing
active connection/key, and publish the original redacted error as a retryable
Project status. Settings surfaces that failed status while Pi sessions keep
using the old connection until a successful retry.

Alternatives rejected: closing first creates an avoidable outage during every
failed edit; silently retaining a failure would hide configuration problems;
restarting the entire Pi session would lose useful session continuity and is
unnecessary when the existing MCP transport remains healthy.

Evidence: the MCP integration suite passed 17 tests, including a pre-Client
secure-storage failure and a real stdio echo replacement that fails while the
original connection remains callable through `piTools`. The refreshed source
gate passed 174 tests, typecheck, lint, production build, source Electron E2E,
macOS lifecycle E2E, and smoke. The current source also passed macOS arm64
packaged Preview/Terminal E2E, packaged smoke, and ZIP integrity. Windows
target-native execution and the user-deferred live image-provider validation
remain open acceptance evidence items.

## ADR-193 — Reconcile persisted Thread models from Pi's public fallback result

Date: 2026-08-13

Context: Pi 0.84.1 returns a public `modelFallbackMessage` when a persisted
session model no longer exists or is no longer authenticated. ZoMi was
ignoring that warning, so the live session could use a different model while
the Thread metadata continued to advertise the expired selection. Pi's
agent-core also exposes an `unknown` sentinel when no model is selected; that
value is a state marker, not a valid provider/model pair.

Decision: carry Pi's fallback warning and a validated active provider/model
pair through `PiContextInfo`. Render the warning in Settings, reconcile the
Thread's persisted selection only when the warning and a concrete active model
agree, and leave the invalid selection untouched when Pi has no authenticated
fallback. The adapter filters the public `unknown` sentinel and does not infer
a model from catalog order or private Pi state. Tests construct the fallback
through Pi's public `ModelRuntime.registerProvider()` and
`setRuntimeApiKey()` APIs.

Alternatives rejected: silently accepting Pi's fallback creates durable/live
state drift; persisting `unknown/unknown` makes a no-model session look usable;
choosing the first catalog entry without Pi's authenticated selection would
invent provider behavior; reading Pi's private fields or parsing CLI output
would violate the public SDK integration boundary.

Evidence: the focused Pi adapter and local-runtime recovery slice passed 95
tests, the full source suite passed 8 files / 176 tests, typecheck, lint,
production build, source Electron E2E, macOS lifecycle E2E, and source smoke.
The rebuilt macOS arm64 package passed packaged Preview/Terminal E2E, packaged
five-second smoke, and ZIP integrity. Windows target-native runtime/installer/
PTY evidence and the user-deferred live image-provider validation remain open;
the MVP Goal is not marked `COMPLETED`.

## ADR-194 — Prove manual Pi compaction success without making provider tests live dependencies

Date: 2026-08-13

Context: the normal no-credential Electron E2E must stay deterministic, while
the MVP requires `/compact` and automatic Pi compaction to be real and visible.
The existing evidence covered Pi's public threshold path and the genuine
short-session/manual failure path, but a manual success still needed a
provider-backed session with enough history.

Decision: add a test-only real `AgentSession.compact()` regression. It
registers a temporary small OpenAI-compatible model through Pi's public
`ModelRuntime` API, selects it through `AgentSession.setModel`, makes a real
Pi prompt, and provides only in-memory provider SSE responses through the test
fetch seam. The adapter must emit `manual` start/completed events with
`aborted: false` and no error, and the test restores the global fetch and
disposes the session in `finally`. Production remains on the installed Pi SDK
and never contains a fake provider or mock-agent branch.

Alternatives rejected: requiring a real user credential in every CI run would
leak secrets and make acceptance nondeterministic; testing only the Settings
flag would not prove compaction; treating the existing short-session error as
success would hide Pi's contract; adding a ZoMi summary service would violate
Pi's compaction ownership.

Evidence: the focused Pi adapter suite passed 25 tests including manual
success, threshold success, Goal context continuity, and real failure
semantics. The full source suite passed 8 files / 177 tests, typecheck, lint,
production build, source Electron E2E, macOS lifecycle E2E, source smoke,
packaged Preview/Terminal E2E, packaged smoke, and ZIP integrity. Windows
target-native runtime/installer/PTY evidence and the user-deferred live
image-provider validation remain open; the MVP Goal is not marked
`COMPLETED`.

## ADR-195 — Clear fallback recovery state and refresh the renderer's durable Thread snapshot

Date: 2026-08-13

Context: after Pi reported a persisted-model fallback, the main process
correctly reconciled the Thread's selected provider/model. A renderer that
opened the session could still hold the pre-reconciliation snapshot for one
render cycle, and a user who explicitly selected a new model could continue
seeing the old one-shot fallback warning in Settings.

Decision: when `PiAdapter.setModel()` succeeds, clear the adapter-owned
fallback warning and expose the selected model as the active model. When the
renderer opens a Thread, apply the returned Pi context and then fetch a fresh
typed app snapshot under the same Thread/request-generation guard. Slash
`/model` and the selector use the same local context cleanup. This keeps the
Composer, sidebar, Settings warning, durable SQLite Thread, and live Pi
session aligned without moving persistence into renderer state.

Alternatives rejected: leaving the warning until restart misleads users after
successful recovery; updating only React state leaves the next refresh stale;
refreshing without a Thread/request guard allows a late open response to
overwrite a newer Project selection; re-opening Pi for a UI refresh would add
unnecessary session churn.

Evidence: Pi adapter and local-runtime recovery tests passed 97 tests in the
focused slice; the full source suite passed 8 files / 178 tests, typecheck,
lint, production build, source Electron E2E, macOS lifecycle E2E, source
smoke, rebuilt macOS arm64 packaged Preview/Terminal E2E, packaged smoke, and
ZIP integrity. Windows target-native runtime/installer/PTY evidence and the
user-deferred live image-provider validation remain open; the MVP Goal is not
marked `COMPLETED`.

## ADR-196 — Let Pi own auth-aware model restoration for persisted sessions

Date: 2026-08-13

Context: Pi 0.84.1's `createAgentSession({ model })` parameter is an explicit
model selection. It does not mean “restore this saved model and apply Pi's
auth-aware fallback.” ZoMi was passing the Thread's saved model into that
parameter even when a persisted conversation already contained a model
selection. If the model remained in the catalog but its credential had been
removed, this could bypass Pi's normal fallback warning and leave a session
that was not safely recoverable.

Decision: inspect the public `SessionManager.buildSessionContext()` result at
the adapter boundary. Pass the Thread/default model for a new or empty
session. For a persisted conversation whose saved model matches the durable
Thread selection, omit the explicit model and let Pi's public
`createAgentSession` restore the session model, validate auth, choose an
available fallback, and return `modelFallbackMessage`. If ZoMi has already
reconciled the Thread to a different authenticated model, pass that concrete
selection explicitly so the reconciliation survives the next restart. ZoMi
continues to surface and reconcile Pi's public result; it does not inspect
private Pi state or parse CLI output.

Alternatives rejected: always passing the Thread model bypasses Pi's recovery
contract; always omitting the model prevents a user-selected model from being
used for a new Thread; reimplementing auth/fallback in ZoMi would duplicate
provider semantics and drift from Pi; starting a fresh session would lose
conversation continuity.

Evidence: the real Pi adapter regression registers two public custom providers,
persists a model through a real prompt/session file, removes only the saved
provider's runtime credential, and reopens the same session. Pi emits the
saved-provider fallback warning and selects the still-authenticated fallback.
The focused Pi adapter suite passed 27 tests; the full source suite passed
8 files / 179 tests, typecheck, lint, production build, source Electron
E2E/lifecycle/smoke, rebuilt macOS arm64 packaged Preview/Terminal E2E,
packaged smoke, and ZIP integrity. Windows target-native
runtime/installer/PTY evidence and the user-deferred live image-provider
validation remain open; the MVP Goal is not marked `COMPLETED`.

## ADR-197 — Verify AGENTS and Skills at the Pi provider-request boundary

Date: 2026-08-13

Context: the adapter already exposed Pi's discovered `AGENTS.md` and Skill
metadata to ZoMi's typed context and UI, but that alone did not prove the
resources affected the actual model request. Pi 0.84.1 intentionally uses
progressive disclosure for Skills: names, descriptions, and locations are
listed in the system prompt, while the complete `SKILL.md` is loaded when the
public `/skill:name` command is expanded.

Decision: keep Pi's public `DefaultResourceLoader` and `AgentSession` resource
behavior unchanged, and add an integration regression at the provider-request
boundary. The fixture creates a project `AGENTS.md` and `.pi/skills/demo/`,
opens the real adapter session, invokes `/skill:demo` through the adapter, and
captures one test-only in-memory OpenAI-compatible SSE request. Assertions
require the AGENTS instruction in the system/developer message, the Skill
block and full Skill body in the user content, and the adapter's normal
resource discovery result. The test restores `globalThis.fetch` and disposes
the session in `finally`.

Alternatives rejected: asserting only `PiContextInfo` would miss a broken
request assembly; requiring all Skill bodies in the default system prompt
would contradict Pi's documented progressive-disclosure contract; copying or
reimplementing Pi's loader would violate the public SDK integration boundary;
using a live credential in the regression would make the suite secret-bearing
and nondeterministic.

Evidence: the focused Pi adapter suite passed 28 tests and the full source
suite passed 8 files / 180 tests. Typecheck, lint, production build, source
Electron E2E/lifecycle/smoke, packaged Preview/Terminal E2E, packaged smoke,
ZIP integrity, dependency audit, clean-install dry run, and secret scan also
passed. The regression is test-only and introduces no backend, mock agent,
private Pi API, or credential. Windows target-native runtime/installer/PTY and
the user-deferred live image-provider validation remain open Definition of
Done evidence items.

## ADR-198 — Prove the provider-driven Pi tool and Goal completion loop locally

Date: 2026-08-13

Context: the previous evidence proved that Pi tools were registered, that the
permission extension could allow or block a synthetic tool event, and that a
credentialed DeepSeek run could complete a read card. DoD 10 and the Goal
contract also require the real provider-driven loop: model tool call, local
workspace execution, tool result returned to the model, durable progress, and
verification-based completion.

Decision: add deterministic integration regressions using only Pi's public
`ModelRuntime.registerProvider`, `setRuntimeApiKey`, `AgentSession`, and
`tool_call` extension surfaces. An in-memory OpenAI-compatible SSE provider
requests `write` and then observes the returned tool result. A second provider
sequence requests `read`, `grep`, and `edit` in order and asserts the real
workspace content changed. An AppRuntime fixture uses the same provider loop
while a durable Goal is executing, then runs a real verification command after
Pi settles and asserts the main process completes the required criterion.
Permission requests, normalized completion events, request counts, tool
result message IDs, file contents, Goal progress revision, and final Ledger
state are all asserted. Fetch seams, runtime credentials, Pi sessions, and
temporary workspaces are restored or disposed in `finally`.

Alternatives rejected: checking only `getActiveToolNames()` does not prove
execution; calling the adapter's private tool handler directly skips the
provider loop; injecting `agent.tool.completed` or Goal checkpoints would
allow false positives; a live credential in every test would make CI
secret-bearing and nondeterministic; wrapping Pi CLI output would violate the
public SDK boundary.

Evidence: the focused Pi adapter suite passed 30 tests, the focused Goal
regression passed, and the full source suite passed 8 files / 183 tests with
typecheck, lint, and `npm test` green. The source Electron E2E also passed
after the next IPC regression checkpoint. Windows target-native runtime/
installer/PTY and the user-deferred live image-provider validation remain open
DoD evidence items.

## ADR-199 — Exercise the privileged IPC schema at the real Electron boundary

Date: 2026-08-13

Context: the main process already validates the renderer-facing IPC payloads
with Zod, but a typed preload contract alone does not prove that an untrusted
renderer value is rejected before it reaches persistence. The security audit
needed evidence for the real handler path without weakening the local-first
architecture or adding a test-only production branch.

Decision: extend the source Electron E2E to invoke `window.zomi.app.updateSettings`
with an invalid theme value before Project setup, assert that the promise is
rejected, and then read a fresh app snapshot to prove the durable Settings
record was not mutated. Keep the existing current-window/top-level-frame
authorization and per-handler runtime schemas as the enforcement boundary;
the test is only an external regression probe.

Alternatives rejected: checking only the TypeScript interface would not cover
runtime IPC values; calling `AppRuntime.updateSettings()` directly would skip
Electron serialization and handler validation; accepting and normalizing the
invalid value would make malformed renderer input state-changing; adding a
second privileged bridge would expand the attack surface.

Evidence: source Electron E2E passed with the invalid-payload rejection and
non-mutation assertion; the full source suite passed 8 files / 183 tests;
typecheck, lint, and production build passed. Fresh macOS arm64 DMG/ZIP and
unpacked app packaging completed; ZIP integrity, packaged Preview/Terminal
E2E, packaged smoke, dependency audit, clean-install dry run, dependency
inventory, and repository secret-pattern scan also passed. The security audit
found no required-path IPC validation gap, renderer Node escape, ZoMi backend,
private Pi API, or permanent mock. Windows target-native runtime/installer/PTY
and the user-deferred live image-provider validation remain open DoD evidence
items.

## ADR-200 — Revalidate persisted Pi session paths before public session restore

Date: 2026-08-13

Context: a Thread stores the Pi session file reference in local SQLite. The
normal reference is created by Pi under its local sessions directory, but the
database is still mutable local state and a stale or tampered path must not
become implicit permission to make Pi read an arbitrary file. The first
implementation of this check also showed that Pi can allocate a directory-
local session filename before its first message exists, so an existence-only
check would break valid refresh/reopen lifecycle behavior.

Decision: at the ZoMi/Pi adapter boundary, check the persisted reference
lexically against `getAgentDir()/sessions`, canonicalize existing files and
their parent, reject symlink/junction escapes, broken links, and non-regular
targets, and allow only a missing regular filename whose nearest existing
parent remains inside the canonical sessions directory. Pass the validated
path to Pi's public `SessionManager.open()`; do not inspect or copy Pi
internals.

Alternatives rejected: trusting SQLite metadata would allow local state to
redirect session restoration; requiring every reference to exist would reject
Pi's pre-first-message allocation path; resolving only lexically would allow a
symlink escape; replacing the session with a new one would lose durable
conversation history and hide corruption.

Evidence: focused adapter and local-runtime tests passed 103 tests, including
the directory-outside rejection and legitimate session refresh/reopen cases;
the full source suite passed 8 files / 184 tests, with typecheck, lint,
production build, source Electron E2E/lifecycle/smoke green. Fresh macOS
arm64 DMG/ZIP and unpacked app packaging completed at 13:46 on 2026-08-13;
ZIP integrity, packaged Preview/Terminal E2E, and packaged smoke passed. The
packaged smoke process stayed alive for five seconds with only the known
Electron GPU/network-service restart stderr. Windows target-native
runtime/installer/PTY and the user-deferred live image-provider validation
remain open DoD evidence items.

## ADR-201 — Keep the current acceptance checkpoint tied to the latest source gate

Date: 2026-08-13

Context: the source-level security and session-resume changes were followed by
test-only regressions, which changed the test count and made older checkpoint
timestamps easy to misread as the current verification state. The project
needs a durable, exact record of the latest full gate without rewriting
historical decisions or claiming deferred platform/provider evidence.

Decision: append a dated checkpoint after every meaningful verification
milestone. The current checkpoint records the full `npm run build` result,
source Electron E2E, macOS lifecycle E2E, source smoke, current bundle size,
and the latest packaged evidence separately. It explicitly keeps
Windows-native execution, the user-deferred live image-provider run, and
credentialed live Web Search outside the completed evidence set.

Alternatives rejected: rewriting historical entries would erase the evidence
context they captured; reporting only a green renderer render would omit
permissions, persistence, Pi session, and process-boundary verification;
claiming the whole MVP from macOS-only evidence would contradict the
Definition of Done and the user's explicit deferrals.

Evidence: on 2026-08-13 at 14:10 Asia/Shanghai, `npm run build` passed
typecheck, lint, Electron/native gates, 8 test files / 185 tests, and the
production bundle. `npm run e2e`, `npm run e2e:lifecycle`, and `npm run smoke`
passed against the current source. A fresh macOS arm64 package rebuilt at
14:10 passed ZIP integrity, packaged Preview/Terminal E2E, and packaged smoke.
The MVP Goal remains active and is not marked `COMPLETED`.

## ADR-202 — Re-run packaged macOS gates from the current production payload

Date: 2026-08-13

Context: source E2E and production build evidence is useful only if the app a
user launches contains the same current bundle and native preparation. The
session-path boundary fix and later test-only regression therefore require a
fresh macOS package checkpoint rather than relying on an older artifact.

Decision: after the current source gate passes, rebuild the unsigned macOS
arm64 DMG/ZIP with Electron native dependencies prepared for Electron 43,
validate the ZIP archive, and run packaged Preview/Terminal E2E plus packaged
five-second smoke against the unpacked app. Keep Windows target-native and
live image-provider evidence separate because neither is available in this
macOS-only, user-deferred scope.

Alternatives rejected: testing an older app would not prove the current
production payload; checking only archive creation would not exercise the
renderer bridge, Preview, Terminal, or process lifetime; using a mock binary
would violate the packaging acceptance path.

Evidence: `CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:mac` passed its
native rebuild, typecheck, lint, Electron/native gates, 8 test files / 185
tests, and production bundle at 14:02 Asia/Shanghai. The resulting
`dist/ZoMi-0.1.0-arm64.dmg`, ZIP, and unpacked app were timestamped at 14:10;
`unzip -tq` passed. `npm run e2e:packaged` loaded a real HTTP Preview and
started a real Terminal with command output. `npm run smoke:packaged` kept
the packaged process alive for five seconds; only the known headless Electron
GPU/network-service restart stderr appeared. Windows-native runtime,
installer, and PTY execution plus the user-deferred live image-provider run
remain open DoD evidence items.

## ADR-203 — Prove Web Search through the provider-driven Pi loop

Date: 2026-08-13

Context: the Web Search service already had focused mapping, failure, secret
storage, and direct custom-tool tests, but a registered tool test alone does
not prove that a model-requested tool call reaches the service and that the
result is returned to the provider conversation. Pi 0.84.1 exposes no
provider-native Web Search SDK surface in its public docs/types, so the
application adapter remains the supported local path.

Decision: add a deterministic integration regression with Pi's public
`ModelRuntime.registerProvider`, `setRuntimeApiKey`, `AgentSession`, custom
tool, and permission extension surfaces. The in-memory OpenAI-compatible SSE
provider requests `web_search`, observes the actual bounded attributed result
in the follow-up request, and the test asserts the network permission key and
direct provider request. Keep the production source on user-configured
Brave/Tavily direct requests or user MCP; do not add a ZoMi search backend or
uncontrolled fallback.

Alternatives rejected: checking only `getActiveToolNames()` would not prove
execution; invoking `tool.execute` directly would skip Pi's provider loop and
permission boundary; using a live key in CI would make tests secret-bearing
and nondeterministic; claiming an unsupported Pi-native search API would
contradict the installed public surface.

Evidence: focused Web Search integration passed 9 tests. The full source gate
passed 8 files / 185 tests, typecheck, lint, Electron/native preflight, and
production build. Source Electron E2E, macOS lifecycle E2E, and source smoke
passed. A fresh macOS arm64 package rebuilt at 14:10 passed ZIP integrity,
packaged Preview/Terminal E2E, and packaged five-second smoke. Windows
target-native runtime/installer/PTY and the user-deferred live image-provider
validation remain open DoD evidence items; live third-party Web Search remains
an opt-in credentialed check.

## ADR-204 — Persist a bounded Pi usage/context projection per Thread

Date: 2026-08-13

Context: ZOMI_SPEC.md defines Thread usage/context state, and Pi 0.84.1 exposes
the public `AgentSession.getSessionStats()` and `getContextUsage()` surfaces.
The adapter already owned an internal stats method, but the value was not
available through ZoMi's typed IPC or visible in the conversation shell. The
renderer must not import Pi types or receive session paths, session IDs, or raw
SDK objects.

Decision: add a stable `PiSessionUsage` domain projection containing bounded
message/tool counters, token totals, cost, and optional context-window tokens
and percentage. Normalize it at the Pi adapter boundary, emit
`agent.usage.updated` after Pi's public `agent_settled` event, return it from
`agent.open`, persist it as Thread `usage_json`, and show a compact context/token
pill in the active conversation header. Refresh on open and survive SQLite
reopen; do not duplicate Pi conversation history or invent a parallel
compaction summary.

Alternatives rejected: exposing raw Pi `SessionStats` would couple the
renderer/persistence to Pi internals and leak session metadata; computing token
usage in React would be inaccurate across compaction and provider accounting;
persisting every message would violate Pi session ownership; polling without a
settled boundary would report transient/stale totals.

Evidence: the Pi provider-driven write-loop regression asserts the real
settled usage event; the unit projection test covers malformed/negative and
non-finite values; the Runtime integration test persists and restores the
snapshot through SQLite. The full source gate passed 8 files / 187 tests,
typecheck, lint, Electron/native preflight, and production bundle. Source
Electron E2E, macOS lifecycle E2E, source smoke, fresh macOS arm64 packaged
Preview/Terminal E2E, ZIP integrity, and packaged smoke passed. Windows
target-native evidence and the user-deferred live image-provider validation
remain open DoD items.

## ADR-205 — Run one-shot TypeScript verification scripts through Node's import hook

Date: 2026-08-13

Context: the repository's one-shot Electron smoke/E2E/provider scripts were
invoked through the `tsx` CLI. That CLI creates a temporary Unix IPC server;
the managed development environment rejected that extra socket with `EPERM`
before the actual Electron test could start. The project already requires
Node.js 22, whose native `--import` hook can load the installed `tsx` package.

Decision: invoke the one-shot scripts as `node --import tsx scripts/*.ts` in
the npm scripts. This keeps the same TypeScript runtime and test source while
removing an unnecessary CLI IPC service; it does not change the app runtime,
test assertions, or cross-platform Electron code path.

Alternatives rejected: keeping the CLI would make verification depend on a
temporary socket unrelated to ZoMi; adding a permanent mock runner would
weaken evidence; changing the sandbox or swallowing `EPERM` would hide the
environment failure instead of making the script less dependent on it.

Evidence: the user-facing `npm run e2e`, `npm run e2e:lifecycle`, and
`npm run smoke` wrappers, plus the direct lifecycle/source and packaged
Preview/Terminal checks, passed with host macOS process access. The default
managed shell now reaches the actual Electron
launch and reports only its separate macOS 26/Electron 43 GUI preflight
restriction rather than failing in `tsx` IPC setup.

## ADR-206 — Revalidate the Project root after Goal Verification

Date: 2026-08-13

Context: Goal Verification already checked the canonical Project root before
launching a permission-approved child process. A verification command can run
long enough for the Project directory to be removed or replaced by a symlink
or junction, however, so trusting only the child exit code could record
evidence against a different workspace or an unavailable Project.

Decision: `VerificationService` validates the Project root before spawn and
again when the child process ends, including timeout and startup-failure
paths. If the second check fails, the service returns a redacted failed
verification with the structured `workspace-changed` reason; it never
upgrades the original exit code to passing evidence. AppRuntime turns that
reason into a durable Goal blocker instead of starting an automatic repair
prompt against the stale Pi session. The existing permission policy and Pi
tool boundary remain unchanged, and ordinary files created by a check do not
trigger this guard because only the canonical Project root identity is
revalidated.

Alternatives rejected: checking only before spawn leaves a race across the
whole verification process; accepting the exit code and relying on a later Pi
tool failure would already have polluted the Goal Ledger with misleading
evidence; rejecting every workspace file change would make normal test/build
verification unusable.

Evidence: the verification integration suite now forces the validator to fail
on the post-process check and asserts that the result is failed with explicit
workspace-change evidence. The focused service/application slice passed 80/80;
the full source gate passed 8 Vitest files / 189 tests, typecheck, lint,
Electron/native preflight, and the production bundle. Source E2E/smoke, current
macOS arm64 directory packaging, packaged Preview/Terminal E2E, and direct
packaged smoke passed.

## ADR-207 — Keep Windows packaging evidence target-native and fail closed on host-only NSIS

Date: 2026-08-13

Context: the macOS host can assemble a current-source Windows x64 directory
package and ZIP using Electron's cached Windows runtime, but it cannot run the
Windows executable or validate native PTY behavior. The electron-builder NSIS
target also invokes a cached x86_64 macOS `makensis`, which fails on this Apple
Silicon host with system error `-86`.

Decision: retain the current-source PE/native payload and ZIP as static
artifact evidence only. Do not add Wine, Rosetta, QEMU, a fake installer, or a
host-side process shim to turn that artifact into Windows runtime evidence.
The committed `windows-2022` CI workflow remains the authoritative path for
target-native Electron startup, NSIS installation/uninstallation, and PTY/
packaged E2E verification. The Windows package guard continues to fail closed
if better-sqlite3, node-pty, WinPTY, or ConPTY files are missing.

Alternatives rejected: executing a PE binary through emulation would not prove
the supported Windows runtime and could hide native ABI or shell behavior;
skipping NSIS would leave the installer acceptance point unverified; treating
the static ZIP as a runtime pass would contradict ZOMI_SPEC.md criterion 3.

Evidence: `dist/win-current-source-continued` was assembled from the current
bundle and passed the `afterPack` native guard, PE32+ x64 inspection, required
better-sqlite3/node-pty payload inspection, native build-directory hygiene,
and ZIP integrity. The same full Windows packaging command produced the ZIP
but failed only at NSIS `makensis` spawn with `Unknown system error -86`; no
Windows process was launched on the macOS host. The Windows target-native
runtime/installer/PTY acceptance remains open.

## ADR-209 — Desktop interaction follows local command-center grammar

Date: 2026-08-13

Context: Codex Desktop, Waku, and Cindy show that a coding-agent desktop is a
command center: Settings is a page, review is first-class, and parallel work
is isolated. ZoMi already had the capabilities but presented them as a single
right-rail form and a JSON tool dump.

Decision: Keep ZoMi's Project/Thread naming and local-first Pi adapter. Learn
the interaction grammar without copying brands or adding a ZoMi cloud:
Settings is a full-page searchable overlay; Composer owns model search, file
mentions, and approvals; Diff is a Review panel; Threads can fork, revert to a
message, and optionally run in a ZoMi-managed Git worktree under user data.
Worktree paths are created only by the main process and re-checked before use.

Alternatives rejected: putting Settings in the right rail forever; resetting
the main Project checkout on revert; accepting renderer-supplied worktree
paths; copying Cindy's account/IM/plugin surface.

## ADR-210 — Make Project-scoped Thread creation and Settings controls explicit

Date: 2026-08-14

Context: A Project is the workspace boundary, while a Thread is the durable
conversation inside that workspace. The previous sidebar made the global New
Thread action easy to miss and did not make it obvious how to start a Thread
for a particular Project. The Settings page also delegated a 1,220-model
choice to the platform's native select popup, which could render as a large
black region in the light theme, and its secret fields did not provide a clear
clipboard affordance.

Decision: Keep Project and Thread as separate persisted entities and expose a
small `+` action on every Project row. That action passes the clicked Project
ID through the existing main-process service, creates and selects the new
Thread, and leaves the global New Thread action scoped to the active Project.
Settings uses a fixed navigation column plus an independently scrolling body,
an explicitly themed native-control surface, and a bounded searchable custom
model picker with a hidden native select fallback. API-key fields remain
uncontrolled renderer inputs: keyboard paste and an explicit clipboard button
are supported, temporary reveal is opt-in, and the field is cleared after the
main process receives the secret. Opening Settings unmounts the native Preview
view first so Electron's child view cannot cover the settings surface.

Alternatives rejected: adding Threads only through a global button; rendering
all models through an unbounded native popup; copying configured secrets back
into renderer state; or relying on z-index to place an HTML Settings overlay
above an Electron `WebContentsView`.

Evidence: the Project-specific Thread and Settings interaction paths are
covered by `scripts/e2e.ts`; typecheck, lint, 197 Vitest tests, production
bundle, and Electron smoke passed on 2026-08-14.

## ADR-211 — Keep navigation Project-first and localize the desktop surface

Date: 2026-08-14

Context: The sidebar's date headings made Threads look like a global activity
feed even though each Thread belongs to a Project. The top-level New Thread and
New Worktree controls duplicated actions that are clearer on the Project row or
in the command palette. The desktop surface also needed a user-controlled
Chinese language option without adding a service dependency.

Decision: Render Projects as the primary sidebar hierarchy and list the active
Project's Threads directly beneath it, without Today/Yesterday or other
recency-group headings. Keep Thread creation on each Project's `+` action and
retain the command palette, keyboard shortcut, and empty-state action as
alternate entry points. Store `language` beside the existing local
`AppSettings`, default to `en-US`, accept `zh-CN`, and translate renderer copy
through a small local dictionary/provider. Legacy settings are normalized to
English at read time; credentials and Pi data remain behind the existing
main-process boundaries.

Alternatives rejected: keeping date buckets would preserve a misleading
global chronology; leaving both top-level buttons would keep duplicate entry
points; adding a remote translation service would violate ZoMi's local-first
boundary; and storing language only in renderer state would make the setting
surprising after restart.

Evidence: source E2E asserts the removed top-level controls are absent, the
Project-specific Thread path remains persisted, and Settings can switch to
Chinese and back. The final typecheck, lint, production build, E2E, and smoke
results are recorded in `docs/IMPLEMENTATION_STATUS.md`.

## ADR-208 — Publish source with explicit open-source hygiene boundaries

Date: 2026-08-13

Context: ZoMi is being published as a public repository. The first public
commit must be useful to contributors without leaking local runtime state,
credentials, generated packages, or machine-specific metadata.

Decision: Publish source, tests, product/architecture documentation, UI
evidence, CI, and contributor/security guidance under the MIT license. Exclude
`node_modules`, `out`, `dist`, local SQLite/WAL files, `.env` files, private
keys, credentials, logs, and OS/editor state through `.gitignore`. Keep Pi as a
separately licensed external dependency and document that third-party licenses
remain applicable.

Alternatives rejected: uploading the local build directory would make the
repository unnecessarily large and platform-specific; omitting a license or
security policy would make the public project ambiguous for reuse and reports;
publishing local runtime files would create avoidable privacy and credential
risk.
