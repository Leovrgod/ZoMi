import { Component, StrictMode, type ErrorInfo, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";

interface RenderErrorBoundaryProps {
  children: ReactNode;
}

interface RenderErrorBoundaryState {
  failed: boolean;
}

class RenderErrorBoundary extends Component<RenderErrorBoundaryProps, RenderErrorBoundaryState> {
  state: RenderErrorBoundaryState = { failed: false };

  static getDerivedStateFromError(): RenderErrorBoundaryState {
    return { failed: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Keep unexpected render failures out of the conversation and console;
    // provider/tool content may be present in an exception's details.
  }

  render(): ReactNode {
    if (this.state.failed) {
      return (
        <main className="render-error-state" role="alert">
          <div className="render-error-card">
            <div className="brand-mark" aria-hidden="true">Z</div>
            <p className="eyebrow">ZOMI WORKSPACE</p>
            <h1>ZoMi needs to reload this workspace</h1>
            <p>The view hit an unexpected rendering error. Your local Projects, Threads, Pi sessions, and Goal Ledger remain on disk.</p>
            <button className="primary-button" type="button" onClick={() => window.location.reload()}>Reload ZoMi</button>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RenderErrorBoundary>
      <App />
    </RenderErrorBoundary>
  </StrictMode>,
);
