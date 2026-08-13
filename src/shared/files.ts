export interface FileNode {
  name: string;
  relativePath: string;
  kind: "file" | "directory";
  size?: number;
  children?: FileNode[];
}

export interface FileContent {
  path: string;
  content: string;
  /** File extension hint for safe renderer-side syntax highlighting. */
  language?: string;
}
