export interface PreviewBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

const LOCAL_PREVIEW_URL_PATTERN = /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?(?:[/?#][^\s"'<>)]*)?/gi;

/** Find a user-confirmable local dev URL in untrusted tool output. */
export function findLocalPreviewUrl(value: unknown): string | undefined {
  let text: string;
  if (typeof value === "string") text = value;
  else {
    try {
      text = JSON.stringify(value) ?? "";
    } catch {
      return undefined;
    }
  }
  for (const match of text.matchAll(LOCAL_PREVIEW_URL_PATTERN)) {
    const candidate = match[0].replace(/[.,;!?]+$/, "");
    try {
      const parsed = validatePreviewUrl(candidate);
      const hostname = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
      if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1") return parsed.toString();
    } catch {
      // Tool output is untrusted; skip malformed or credential-bearing URLs.
    }
  }
  return undefined;
}

export function validatePreviewUrl(value: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(value.trim());
  } catch {
    throw new Error("Preview URL is invalid");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("Preview URL must use HTTP or HTTPS");
  if (parsed.username || parsed.password) throw new Error("Preview URL must not contain username or password");
  if (hasCredentialBearingQuery(parsed)) throw new Error("Preview URL must not contain credential-shaped query data");
  if (/\b(?:sk|key|token|secret|password)[-_][A-Za-z0-9._~-]{8,}/i.test(parsed.href)) {
    throw new Error("Preview URL must not contain credential-shaped values");
  }
  return parsed;
}

export function isAllowedPreviewUrl(value: string): boolean {
  try {
    validatePreviewUrl(value);
    return true;
  } catch {
    return false;
  }
}

function hasCredentialBearingQuery(parsed: URL): boolean {
  for (const key of parsed.searchParams.keys()) {
    if (/(?:api[-_]?key|access[-_]?key|auth(?:orization)?|credential|password|passwd|private[-_]?key|secret|token)/i.test(key)) return true;
  }
  return false;
}
