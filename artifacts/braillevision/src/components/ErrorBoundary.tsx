import { Component, type ReactNode } from "react";

/** If the page breaks, say so in words. A blank screen tells a blind person nothing. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };

  static getDerivedStateFromError() {
    return { broken: true };
  }

  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <main className="wrap intro" role="alert">
        <h1>Something went wrong</h1>
        <p>VisionX stopped working. Reload the page to start again.</p>
        <p><button type="button" className="btn btn-main" autoFocus onClick={() => window.location.reload()}>Reload the page</button></p>
      </main>
    );
  }
}
