import type { BrowserWindow, IpcMainInvokeEvent } from "electron";

/**
 * Privileged IPC is accepted only from the current window's top-level
 * renderer frame. A matching WebContents alone is not sufficient if a child
 * frame ever gains a way to invoke the global handler.
 */
export function isAuthorizedRendererIpc(
  event: Pick<IpcMainInvokeEvent, "sender" | "senderFrame">,
  window: Pick<BrowserWindow, "webContents">,
): boolean {
  return event.sender === window.webContents && event.senderFrame === window.webContents.mainFrame;
}
