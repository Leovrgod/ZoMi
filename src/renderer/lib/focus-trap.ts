import { useEffect, useRef } from "react";

export function useModalFocusTrap(dialogRef: { current: HTMLDivElement | null }): void {
  const previouslyFocusedRef = useRef<HTMLElement | null>(typeof document !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previouslyFocused = previouslyFocusedRef.current;
    const getFocusable = (): HTMLElement[] => Array.from(dialog.querySelectorAll<HTMLElement>([
      "button:not([disabled])",
      "input:not([disabled])",
      "select:not([disabled])",
      "textarea:not([disabled])",
      "a[href]",
      '[tabindex]:not([tabindex="-1"])',
    ].join(","))).filter((element) => !element.hidden && element.getClientRects().length > 0);
    const focusFirst = (): void => {
      const first = getFocusable()[0];
      (first ?? dialog).focus({ preventScroll: true });
    };
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Tab") return;
      const focusable = getFocusable();
      if (!focusable.length) {
        event.preventDefault();
        dialog.focus({ preventScroll: true });
        return;
      }
      const current = document.activeElement;
      if (event.shiftKey && current === focusable[0]) {
        event.preventDefault();
        focusable[focusable.length - 1]?.focus({ preventScroll: true });
      } else if (!event.shiftKey && current === focusable[focusable.length - 1]) {
        event.preventDefault();
        focusable[0]?.focus({ preventScroll: true });
      }
    };
    const handleFocusIn = (event: FocusEvent): void => {
      if (event.target instanceof Node && !dialog.contains(event.target)) focusFirst();
    };
    focusFirst();
    dialog.addEventListener("keydown", handleKeyDown);
    document.addEventListener("focusin", handleFocusIn);
    return () => {
      dialog.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("focusin", handleFocusIn);
      if (previouslyFocused?.isConnected) previouslyFocused.focus({ preventScroll: true });
    };
  }, [dialogRef]);
}
