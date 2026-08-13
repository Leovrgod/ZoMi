const SAFE_ENVIRONMENT_KEYS = new Set([
  "PATH", "Path", "HOME", "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA", "PROGRAMDATA",
  "SystemRoot", "WINDIR", "ComSpec", "PATHEXT", "TEMP", "TMP", "TMPDIR", "SHELL", "TERM", "COLORTERM",
  "TERM_PROGRAM", "TERM_PROGRAM_VERSION", "LANG", "LC_ALL", "LC_CTYPE", "USER", "USERNAME", "LOGNAME",
  "PWD", "OLDPWD", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_RUNTIME_DIR", "CI", "NO_COLOR",
  "PI_SESSION_ID", "PI_SESSION_FILE", "PI_PROVIDER", "PI_MODEL", "PI_REASONING_LEVEL",
]);

// Treat a standalone KEY token as credential-shaped too. Providers and local
// tooling commonly use OPENAI_KEY/DEEPSEEK_KEY instead of *_API_KEY; passing
// either form into an Agent or User Terminal child would cross the same
// renderer/logging boundary. Keep token boundaries so unrelated names such as
// KEYBOARD_LAYOUT are not removed accidentally.
const CREDENTIAL_ENVIRONMENT_KEY = /(?:^|[_-])(?:key|api[_-]?key|access[_-]?key|secret|token|password|passwd|credential|private[_-]?key|client[_-]?secret|authorization|auth|cookie|session)(?:$|[_-])/i;

// Keep explicitly configured names portable between POSIX and Windows
// process environments. This is intentionally stricter than Node's permissive
// in-memory process.env object: child-process creation must not receive empty,
// separator-containing, or control-character keys.
const PORTABLE_ENVIRONMENT_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;

// These variables let a configured child process change its interpreter,
// module search path, dynamic loader, shell startup, Git workspace/config,
// transport, or external command hooks before the requested operation runs.
// Keep only Git author/committer metadata; all other GIT_* controls are
// application-owned and must not redirect a workspace or invoke a hook.
const PROCESS_CONTROL_ENVIRONMENT_KEY = /^(?:NODE_OPTIONS|NODE_PATH|ELECTRON_RUN_AS_NODE|BASH_ENV|ENV|RUBYOPT|PERL5OPT|PYTHONPATH|PYTHONSTARTUP|LD_[A-Z0-9_]+|DYLD_[A-Z0-9_]+|GIT_(?!(?:AUTHOR|COMMITTER)_(?:NAME|EMAIL|DATE)$)[A-Z0-9_]+|SSH_ASKPASS)$/i;

const SAFE_MCP_INHERITED_KEYS = new Set([
  "PATH", "Path", "HOME", "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA", "PROGRAMDATA",
  "SystemRoot", "WINDIR", "ComSpec", "PATHEXT", "TEMP", "TMP", "TMPDIR", "SHELL", "TERM", "COLORTERM",
  "TERM_PROGRAM", "TERM_PROGRAM_VERSION", "LANG", "LC_ALL", "LC_CTYPE", "USER", "USERNAME", "LOGNAME",
  "PWD", "OLDPWD", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_RUNTIME_DIR", "CI", "NO_COLOR",
]);

/**
 * Keep normal developer-process settings while preventing conventional secret
 * environment variables from entering user Terminal or Pi bash processes.
 * Explicit MCP env values are merged separately because the user configured
 * those values for a specific MCP server.
 */
export function safeProcessEnvironment(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(source)
    .filter((entry): entry is [string, string] => typeof entry[1] === "string")
    .filter(([key]) => !isProcessControlEnvironmentKey(key))
    .filter(([key]) => SAFE_ENVIRONMENT_KEYS.has(key) || !CREDENTIAL_ENVIRONMENT_KEY.test(key)));
}

/**
 * Prevent inherited child environments from changing the interpreter,
 * module-resolution, dynamic-loader, or shell-startup behavior before the
 * requested local operation starts. This applies to every ordinary child
 * process; MCP also calls the same predicate for explicitly configured vars.
 */
export function isProcessControlEnvironmentKey(key: string): boolean {
  return PROCESS_CONTROL_ENVIRONMENT_KEY.test(key);
}

export function isMcpProcessControlEnvironmentKey(key: string): boolean {
  return isProcessControlEnvironmentKey(key);
}

export function isPortableEnvironmentKey(key: string): boolean {
  return PORTABLE_ENVIRONMENT_KEY.test(key);
}

/**
 * Build the environment for a local stdio MCP child. The inherited process
 * environment is allowlisted first; explicit values remain available for the
 * server the user configured, except for interpreter/loader/shell startup
 * controls that could change how the child starts.
 */
export function safeMcpEnvironment(
  inherited: NodeJS.ProcessEnv,
  configured: NodeJS.ProcessEnv = {},
): Record<string, string> {
  const inheritedAllowlist = Object.fromEntries(Object.entries(inherited)
    .filter(([key]) => SAFE_MCP_INHERITED_KEYS.has(key)));
  const safeConfigured = Object.fromEntries(Object.entries(configured)
    .filter((entry): entry is [string, string] => typeof entry[1] === "string")
    .filter(([key]) => isPortableEnvironmentKey(key))
    .filter(([key]) => !isMcpProcessControlEnvironmentKey(key)));
  return {
    ...(safeProcessEnvironment(inheritedAllowlist) as Record<string, string>),
    ...safeConfigured,
  };
}
