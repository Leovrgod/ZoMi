/**
 * Only the current renderer entry document may be loaded from file://.
 * Development navigation is constrained to the exact Vite server origin.
 */
export function isAllowedRendererNavigation(candidateUrl: string, appEntryUrl: string, devServerUrl?: string): boolean {
  if (candidateUrl === appEntryUrl) return true;
  if (!devServerUrl) return false;
  try {
    return new URL(candidateUrl).origin === new URL(devServerUrl).origin;
  } catch {
    return false;
  }
}
