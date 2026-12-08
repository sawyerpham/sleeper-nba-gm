import React from "react";

/** A crash inside shows a message in its place, so the rest of the site keeps working. `at` names what it shows: moving
 *  elsewhere clears the error without remounting what's inside (a `key` would throw its state away). */
export default class ErrorBoundary extends React.Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  componentDidUpdate(prev) { if (this.state.error && prev.at !== this.props.at) this.setState({ error: null }); }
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
