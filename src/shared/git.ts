import type { GitDiffFile } from "./git-diff";

export interface GitStatus {
  isRepository: boolean;
  branch?: string;
  head?: string;
  files: Array<{ path: string; index: string; worktree: string }>;
  error?: string;
}

export interface GitReview {
  status: GitStatus;
  files: GitDiffFile[];
  diff: string;
}

export type { GitDiffFile } from "./git-diff";
