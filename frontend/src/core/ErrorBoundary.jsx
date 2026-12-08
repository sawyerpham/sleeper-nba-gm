import React from "react";

/** A crash inside shows a message in its place, so the rest of the site keeps working. Give it a `key` that changes
 *  with what it shows, so moving elsewhere clears the error. */
export default class ErrorBoundary extends React.Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="panel crash" role="alert" data-testid="crash">
        <strong>Something broke here.</strong>
        <button type="button" className="primary" onClick={() => window.location.reload()}>Reload</button>
      </div>
    );
  }
}
