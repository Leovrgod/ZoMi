export interface CompactionDisplayState {
  text: string;
  isError: boolean;
}

export function compactionDisplayState(input: { aborted: boolean; errorMessage?: string }): CompactionDisplayState {
  if (input.aborted) return { text: "Compaction cancelled; the existing context was kept.", isError: true };
  if (input.errorMessage) return { text: "Compaction failed: " + input.errorMessage, isError: true };
  return { text: "Context compacted successfully.", isError: false };
}
