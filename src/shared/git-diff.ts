export type GitDiffStatus = "added" | "modified" | "deleted" | "renamed" | "untracked";

export interface GitDiffFile {
  path: string;
  previousPath?: string;
  status: GitDiffStatus;
  patch: string;
}

export interface GitDiffLine {
  type: "hunk" | "add" | "del" | "ctx" | "meta";
  text: string;
  oldLine?: number;
  newLine?: number;
}

export function parseUnifiedDiff(diff: string): GitDiffFile[] {
  const files: GitDiffFile[] = [];
  const sections = diff.split(/(?=^diff --git )/m).map((section) => section.trimEnd()).filter(Boolean);
  for (const section of sections) {
    const header = section.match(/^diff --git a\/(.+?) b\/(.+)$/m);
    if (!header) continue;
    const previousPath = unquoteGitPath(header[1]);
    const path = unquoteGitPath(header[2]);
    const status: GitDiffStatus = /^new file mode /m.test(section)
      ? "added"
      : /^deleted file mode /m.test(section)
        ? "deleted"
        : /^rename from /m.test(section) || previousPath !== path
          ? "renamed"
          : "modified";
    files.push({
      path: path === "/dev/null" ? previousPath : path,
      previousPath: previousPath !== path ? previousPath : undefined,
      status,
      patch: section,
    });
  }
  return files;
}

export function parseDiffLines(patch: string): GitDiffLine[] {
  const lines: GitDiffLine[] = [];
  let oldLine = 0;
  let newLine = 0;
  for (const raw of patch.split(/\r?\n/)) {
    if (raw.startsWith("@@")) {
      const match = raw.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)/);
      oldLine = match ? Number(match[1]) : oldLine;
      newLine = match ? Number(match[2]) : newLine;
      lines.push({ type: "hunk", text: raw });
      continue;
    }
    if (raw.startsWith("diff ") || raw.startsWith("index ") || raw.startsWith("--- ") || raw.startsWith("+++ ") || raw.startsWith("new file") || raw.startsWith("deleted file") || raw.startsWith("similarity ") || raw.startsWith("rename ")) {
      lines.push({ type: "meta", text: raw });
      continue;
    }
    if (raw.startsWith("+")) {
      lines.push({ type: "add", text: raw.slice(1), newLine });
      newLine += 1;
      continue;
    }
    if (raw.startsWith("-")) {
      lines.push({ type: "del", text: raw.slice(1), oldLine });
      oldLine += 1;
      continue;
    }
    if (raw.startsWith("\\")) {
      lines.push({ type: "meta", text: raw });
      continue;
    }
    lines.push({ type: "ctx", text: raw.startsWith(" ") ? raw.slice(1) : raw, oldLine, newLine });
    oldLine += 1;
    newLine += 1;
  }
  return lines;
}

function unquoteGitPath(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) return trimmed.slice(1, -1);
  return trimmed;
}
