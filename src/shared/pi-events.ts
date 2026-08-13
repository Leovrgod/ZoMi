import type { AgentMessage, ZomiEvent } from "./domain";

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export function safeValue(value: unknown): unknown {
  if (value === null || typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "string") return redactSensitiveText(value);
  if (Array.isArray(value)) return value.slice(0, 100).map(safeValue);
  if (typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value).slice(0, 100)) {
      output[key] = /key|token|secret|password|authorization/i.test(key) ? "[redacted]" : safeValue(item);
    }
    return output;
  }
  return String(value);
}

export function safeMessages(messages: readonly unknown[]): unknown[] {
  return messages.map(safeValue);
}

/**
 * Redacts streamed text without releasing a partial credential-shaped token
 * when Pi splits it across message_update events. A small trailing window is
 * held back for normal text; complete or potentially incomplete sensitive
 * spans extend that hold from their start. The final flush is always fully
 * redacted.
 */
export class StreamingTextRedactor {
  private pending = "";

  push(value: string): string {
    this.pending += value;
    const holdStart = Math.max(0, this.pending.length - 512);
    const boundary = Math.min(holdStart, findIncompleteSensitiveStart(this.pending) ?? holdStart, findCrossingSensitiveStart(this.pending, holdStart) ?? holdStart);
    if (boundary <= 0) return "";
    const stable = this.pending.slice(0, boundary);
    this.pending = this.pending.slice(boundary);
    return redactSensitiveText(stable);
  }

  flush(): string {
    const value = redactSensitiveText(this.pending);
    this.pending = "";
    return value;
  }
}

export function redactSensitiveText(value: string): string {
  return value
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [redacted]")
    .replace(/\b(?:sk|key|token|secret|password)[-_][A-Za-z0-9._~-]{8,}/gi, "[redacted]")
    .replace(/\b(api[-_ ]?key|access[-_ ]?token|refresh[-_ ]?token|authorization|secret|password)\s*[:=]\s*[^\s,;]+/gi, "$1=[redacted]");
}

const INCOMPLETE_SENSITIVE_PATTERNS = [
  /(?:^|[^A-Za-z0-9_])(Bearer\s+[A-Za-z0-9._~+/=-]*)$/i,
  /(?:^|[^A-Za-z0-9_])((?:api[-_ ]?key|access[-_ ]?token|refresh[-_ ]?token|authorization|secret|password)\s*[:=]\s*[^\s,;]*)$/i,
  /(?:^|[^A-Za-z0-9_])((?:sk|key|token|secret|password)[-_][A-Za-z0-9._~-]*)$/i,
];

const COMPLETE_SENSITIVE_PATTERNS = [
  /(?:^|[^A-Za-z0-9_])(Bearer\s+[A-Za-z0-9._~+/=-]+)(?=$|[^A-Za-z0-9._~+/=-])/gi,
  /(?:^|[^A-Za-z0-9_])((?:api[-_ ]?key|access[-_ ]?token|refresh[-_ ]?token|authorization|secret|password)\s*[:=]\s*[^\s,;]+)(?=$|[\s,;])/gi,
  /(?:^|[^A-Za-z0-9_])((?:sk|key|token|secret|password)[-_][A-Za-z0-9._~-]{8,})(?=$|[^A-Za-z0-9._~-])/gi,
];

function findIncompleteSensitiveStart(value: string): number | undefined {
  let earliest: number | undefined;
  for (const pattern of INCOMPLETE_SENSITIVE_PATTERNS) {
    const match = value.match(pattern);
    const candidate = match?.[1];
    if (!candidate || match?.index === undefined) continue;
    const start = match.index + match[0].lastIndexOf(candidate);
    if (earliest === undefined || start < earliest) earliest = start;
  }
  return earliest;
}

function findCrossingSensitiveStart(value: string, boundary: number): number | undefined {
  let earliest: number | undefined;
  for (const pattern of COMPLETE_SENSITIVE_PATTERNS) {
    for (const match of value.matchAll(pattern)) {
      const candidate = match[1];
      if (!candidate || match.index === undefined) continue;
      const start = match.index + match[0].lastIndexOf(candidate);
      if (start < boundary && start + candidate.length > boundary && (earliest === undefined || start < earliest)) earliest = start;
    }
  }
  return earliest;
}

export function normalizeMessage(threadId: string, message: unknown, fallbackId: string = crypto.randomUUID()): ZomiEvent | null {
  if (!message || typeof message !== "object") return null;
  const record = message as Record<string, unknown>;
  const role = stringValue(record.role);
  if (role !== "user" && role !== "assistant" && role !== "tool" && role !== "system") return null;
  const content = record.content;
  const images = Array.isArray(content) ? content.flatMap((item) => {
    if (typeof item !== "object" || item === null) return [];
    const candidate = item as Record<string, unknown>;
    return candidate.type === "image" && typeof candidate.data === "string" && typeof candidate.mimeType === "string"
      ? [{ type: "image" as const, data: candidate.data, mimeType: candidate.mimeType }]
      : [];
  }) : [];
  const text = typeof content === "string"
    ? redactSensitiveText(content)
    : Array.isArray(content)
      ? redactSensitiveText(content.map((item) => typeof item === "object" && item !== null ? stringValue((item as Record<string, unknown>).text) : undefined).filter((item): item is string => Boolean(item)).join(""))
      : "";
  const normalized: AgentMessage = { id: stringValue(record.id) ?? fallbackId, role, text, images: images.length ? images : undefined, createdAt: new Date().toISOString() };
  return { type: "agent.message.completed", threadId, message: normalized };
}
