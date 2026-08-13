export interface GitStatus {
  isRepository: boolean;
  branch?: string;
  files: Array<{ path: string; index: string; worktree: string }>;
  error?: string;
}
