export function formatRelativeTime(iso: string, now = Date.now()): string {
  const timestamp = Date.parse(iso);
  if (!Number.isFinite(timestamp)) return "";
  const delta = Math.max(0, now - timestamp);
  const minutes = Math.floor(delta / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return minutes + "m";
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + "h";
  const days = Math.floor(hours / 24);
  if (days < 7) return days + "d";
  return new Date(timestamp).toLocaleDateString();
}

export function formatWorkingElapsed(startedAt: string, now = Date.now()): string {
  const timestamp = Date.parse(startedAt);
  if (!Number.isFinite(timestamp)) return "Working";
  const seconds = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (seconds < 60) return "Working " + seconds + "s";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return "Working " + minutes + "m";
  return "Working " + Math.floor(minutes / 60) + "h " + (minutes % 60) + "m";
}

export type ThreadDateGroup = "today" | "yesterday" | "week" | "earlier";

export function threadDateGroup(iso: string, now = new Date()): ThreadDateGroup {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "earlier";
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86_400_000;
  const startOfWeek = startOfToday - now.getDay() * 86_400_000;
  const time = date.getTime();
  if (time >= startOfToday) return "today";
  if (time >= startOfYesterday) return "yesterday";
  if (time >= startOfWeek) return "week";
  return "earlier";
}

export function threadDateGroupLabel(group: ThreadDateGroup): string {
  return { today: "Today", yesterday: "Yesterday", week: "This week", earlier: "Earlier" }[group];
}
