import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "../ui/primitives.tsx";

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error("Unhandled UI error", error, info.componentStack);
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="screen-center" role="alert">
        <div className="screen-card">
          <h1>Something went wrong</h1>
          <p>
            Rune hit an unexpected problem. Your project is saved locally and has not been changed.
            Reloading usually fixes this.
          </p>
          <div className="row">
            <Button variant="primary" onPress={() => window.location.reload()}>
              Reload
            </Button>
            <Button
              onPress={() => {
                window.location.hash = "#/";
                this.setState({ failed: false });
              }}
            >
              Back to projects
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
