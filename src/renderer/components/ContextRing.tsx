import type { JSX } from "react";
import type { PiSessionUsage } from "../../shared/domain";

export function ContextRing({ usage }: { usage?: PiSessionUsage }): JSX.Element {
  const percent = usage?.contextUsage?.percent;
  const value = percent === null || percent === undefined ? 0 : Math.max(0, Math.min(100, percent));
  const radius = 7;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (value / 100) * circumference;
  const label = percent === null || percent === undefined ? "Context unavailable" : Math.round(value) + "% context used";
  return (
    <span className="context-ring" title={label} aria-label={label}>
      <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
        <circle cx="10" cy="10" r={radius} fill="none" stroke="currentColor" strokeWidth="2" opacity="0.22" />
        <circle cx="10" cy="10" r={radius} fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray={circumference} strokeDashoffset={offset} strokeLinecap="round" transform="rotate(-90 10 10)" />
      </svg>
    </span>
  );
}
