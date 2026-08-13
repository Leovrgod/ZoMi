import { shell, WebContentsView } from "electron";
import type { BrowserWindow } from "electron";
import { isAllowedPreviewUrl, validatePreviewUrl, type PreviewBounds } from "../../shared/preview";
import { redactSensitiveText } from "../../shared/pi-events";
import type { ZomiEvent } from "../../shared/domain";

export class PreviewService {
  private view: WebContentsView | undefined;
  private currentUrl: string | undefined;
  private lastBounds: PreviewBounds | undefined;
  private openQueue: Promise<void> = Promise.resolve();
  private openRevision = 0;
  private activeOpenRevision = 0;
  private lifecycleRevision = 0;

  constructor(private readonly window: BrowserWindow, private readonly emit: (event: ZomiEvent) => void) {}

  async open(url: string): Promise<void> {
    const parsed = parsePreviewUrl(url);
    const requestRevision = ++this.openRevision;
    const queued = this.openQueue.then(
      () => this.openLatest(parsed, requestRevision),
      () => this.openLatest(parsed, requestRevision),
    );
    this.openQueue = queued.then(() => undefined, () => undefined);
    return queued;
  }

  private async openLatest(parsed: URL, requestRevision: number): Promise<void> {
    // A newer request or a closed panel supersedes queued work. This keeps a
    // stale navigation from resurrecting a Preview after the user closed it.
    if (requestRevision !== this.openRevision || this.window.isDestroyed()) return;
    this.activeOpenRevision = requestRevision;
    this.currentUrl = parsed.toString();
    const view = this.view ?? this.createView();
    const lifecycleRevision = this.lifecycleRevision;
    if (this.lastBounds) view.setBounds(this.lastBounds);
    try {
      await view.webContents.loadURL(parsed.toString());
    } catch (error) {
      // Closing a panel/window invalidates the view while loadURL is pending.
      // That lifecycle race is expected and must not become a renderer error.
      if (!this.isCurrentView(view) || lifecycleRevision !== this.lifecycleRevision || requestRevision !== this.openRevision) return;
      throw error;
    }
    if (!this.isCurrentView(view) || lifecycleRevision !== this.lifecycleRevision || requestRevision !== this.openRevision) return;
  }

  private createView(): WebContentsView {
    const view = new WebContentsView({
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    this.view = view;
    this.window.contentView.addChildView(view);
    const isCurrentView = (): boolean => this.isCurrentView(view);
    view.webContents.setWindowOpenHandler(({ url: nextUrl }) => {
      if (isCurrentView() && isAllowedPreviewUrl(nextUrl)) void shell.openExternal(nextUrl);
      return { action: "deny" };
    });
    view.webContents.on("will-navigate", (event, nextUrl) => {
      if (isCurrentView() && !isAllowedPreviewUrl(nextUrl)) event.preventDefault();
    });
    view.webContents.on("will-redirect", (event, nextUrl) => {
      if (isCurrentView() && !isAllowedPreviewUrl(nextUrl)) event.preventDefault();
    });
    view.webContents.on("did-start-loading", () => {
      if (isCurrentView() && this.isCurrentLoad(view)) this.emit({ type: "preview.state", state: "loading", url: this.currentUrl });
    });
    view.webContents.on("did-navigate", (_event, nextUrl) => {
      if (this.isCurrentLoad(view)) this.updateCurrentUrl(nextUrl);
    });
    view.webContents.on("did-navigate-in-page", (_event, nextUrl) => {
      if (this.isCurrentLoad(view) && isAllowedPreviewUrl(nextUrl)) this.updateCurrentUrl(nextUrl);
    });
    view.webContents.on("did-stop-loading", () => {
      if (!isCurrentView() || !this.isCurrentLoad(view)) return;
      this.syncCurrentUrl();
      this.emit({ type: "preview.state", state: "loaded", url: this.currentUrl });
    });
    view.webContents.on("did-fail-load", (_event, errorCode, errorDescription) => {
      if (isCurrentView() && this.isCurrentLoad(view) && errorCode !== -3) this.emit({ type: "preview.state", state: "error", url: this.currentUrl, message: redactSensitiveText(errorDescription) });
    });
    return view;
  }

  setBounds(bounds: PreviewBounds): void {
    this.lastBounds = {
      x: Math.max(0, Math.round(bounds.x)),
      y: Math.max(0, Math.round(bounds.y)),
      width: Math.max(40, Math.round(bounds.width)),
      height: Math.max(40, Math.round(bounds.height)),
    };
    if (this.view && this.isCurrentView(this.view)) this.view.setBounds(this.lastBounds);
  }

  back(): void {
    if (this.view && this.isCurrentView(this.view) && this.view.webContents.canGoBack()) this.view.webContents.goBack();
  }

  forward(): void {
    if (this.view && this.isCurrentView(this.view) && this.view.webContents.canGoForward()) this.view.webContents.goForward();
  }

  reload(): void {
    if (this.view && this.isCurrentView(this.view)) this.view.webContents.reload();
  }

  async openExternal(): Promise<void> {
    if (this.currentUrl && this.view && this.isCurrentView(this.view)) await shell.openExternal(this.currentUrl);
  }

  private isCurrentView(view: WebContentsView): boolean {
    return this.view === view && !view.webContents.isDestroyed() && !this.window.isDestroyed();
  }

  private isCurrentLoad(view: WebContentsView): boolean {
    return this.isCurrentView(view) && this.activeOpenRevision === this.openRevision;
  }

  private updateCurrentUrl(value: string): void {
    if (isAllowedPreviewUrl(value)) this.currentUrl = validatePreviewUrl(value).toString();
  }

  private syncCurrentUrl(): void {
    if (!this.view || !this.isCurrentView(this.view)) return;
    const value = this.view.webContents.getURL();
    if (value) this.updateCurrentUrl(value);
  }

  close(): void {
    this.lifecycleRevision += 1;
    this.openRevision += 1;
    const view = this.view;
    this.view = undefined;
    this.currentUrl = undefined;
    if (!view) return;
    if (!this.window.isDestroyed()) this.window.contentView.removeChildView(view);
    if (!view.webContents.isDestroyed()) view.webContents.close();
    this.emit({ type: "preview.state", state: "idle" });
  }

  dispose(): void {
    this.close();
  }
}

function parsePreviewUrl(value: string): URL {
  return validatePreviewUrl(value);
}
