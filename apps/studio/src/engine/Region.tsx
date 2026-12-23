import type { Problem } from "@rune/engine/errors";
import { Component, type ReactNode } from "react";
import { Button } from "../ui/primitives.tsx";
import { reportError } from "./errors.ts";

/** Keeps a crash inside one panel: the rest of the app goes on, and this part can be reopened. */
export class Region extends Component<
  { name: string; children: ReactNode },
  { problem: Problem | null }
> {
  override state: { problem: Problem | null } = { problem: null };
  static getDerivedStateFromError() {
    return { problem: { code: "unknown", message: "", actions: [], transient: false } };
  }
  override componentDidCatch(error: unknown) {
    this.setState({ problem: reportError(error, this.props.name) });
  }
  override render() {
    const { problem } = this.state;
    if (!problem) return this.props.children;
    const outdated = problem.code === "outdated-app";
    return (
      <div className="region-failed" role="alert">
        <p>{outdated ? problem.message : `${this.props.name} stopped working.`}</p>
        <Button
          onPress={() => (outdated ? window.location.reload() : this.setState({ problem: null }))}
        >
          {outdated ? "Reload" : "Reopen"}
        </Button>
      </div>
    );
  }
}
