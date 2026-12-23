import { classify } from "@rune/engine/errors";
import { Component, type ReactNode } from "react";
import { reportError } from "../engine/errors.ts";
import { Button } from "../ui/primitives.tsx";

export class ErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean; outdated: boolean }
> {
  override state = { failed: false, outdated: false };
  static getDerivedStateFromError(error: unknown) {
    return { failed: true, outdated: classify(error).code === "outdated-app" };
  }
  override componentDidCatch(error: unknown) {
    reportError(error, "app");
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="screen-center" role="alert">
        <div className="screen-card">
          <h1>{this.state.outdated ? "Rune was updated" : "Something went wrong"}</h1>
          <p>
            {this.state.outdated ? "Reload to continue." : "Your saved projects are not affected."}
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
