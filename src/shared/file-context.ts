export interface FileContextValue {
  path: string;
  content: string;
}

export type FileContextReader = (path: string) => Promise<FileContextValue>;

export class FileContextReadError extends Error {
  readonly path: string;

  constructor(path: string, cause: unknown) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    super("Could not read @" + path + (detail ? ": " + detail.slice(0, 500) : ""));
    this.name = "FileContextReadError";
    this.path = path;
  }
}

const FILE_MENTION_PATTERN = /@([A-Za-z0-9_./-]+)/g;

function escapeAttribute(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

/** Append validated file contents to the actual prompt sent to Pi. */
export function appendFileContexts(text: string, files: readonly FileContextValue[]): string {
  if (files.length === 0) return text;
  return text + files.map((file) => "\n\n<file-context path=\"" + escapeAttribute(file.path) + "\">\n" + file.content + "\n</file-context>").join("");
}

/**
 * Expand up to five @file mentions through the caller's validated reader.
 * The reader stays outside this shared helper so the renderer cannot acquire
 * filesystem access without going through the typed main-process bridge.
 */
export async function addFileContexts(text: string, readFile: FileContextReader): Promise<string> {
  const matches = [...text.matchAll(FILE_MENTION_PATTERN)].slice(0, 5);
  if (matches.length === 0) return text;
  const contexts: FileContextValue[] = [];
  for (const match of matches) {
    const path = match[1];
    try { contexts.push(await readFile(path)); }
    catch (error) { throw new FileContextReadError(path, error); }
  }
  return appendFileContexts(text, contexts);
}
