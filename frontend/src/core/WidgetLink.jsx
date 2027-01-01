import { useEffect, useRef, useState } from "react";
import Skeleton from "./Skeleton.jsx";
import Copy from "./Copy.jsx";
import { api } from "../api.js";
import { Err } from "./motion.jsx";

/** Settings > Phone widget: a private link (backend app/widget.py) for a Home Screen widget that reads this league's Today
 *  calls. It is shown once, when made; a new one stops the old one. */
export default function WidgetLink({ leagueId }) {
  return <Link key={leagueId} path={`/leagues/${leagueId}/widget`} />;
}

function Link({ path }) {
  const [on, setOn] = useState(null);
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const button = useRef(null);
  useEffect(() => { api.get(path).then((r) => setOn(r.on)).catch((e) => setError(e.message)); }, [path]);
  const make = () => { setError(""); api.post(path).then((r) => { setUrl(r.url); setOn(true); }).catch((e) => setError(e.message)); };
  const off = () => { setError(""); api.del(path).then(() => { setUrl(""); setOn(false); }).catch((e) => setError(e.message)); };
  if (on === null) return error ? <Err>{error}</Err> : <Skeleton kind="inline" label="Checking the widget link" />;
  return (
    <div className="widget-link" data-setting="widget-link" data-testid="widget-link">
      <p className="small muted">This league's Today calls and matchup. Anyone who has the link can read them, nothing else.</p>
      {url && <p data-testid="widget-url"><Copy text={url} /><span className="small muted"> Copy it now: it's shown only once.</span></p>}
      {on && !url && <p className="small">Your link is on.</p>}
      <p className="row">
        <button ref={button} className={on ? "small" : "primary"} onClick={make} data-testid="widget-make">{on ? "New link" : "Make a link"}</button>
        {on && <button className="small" onClick={off} data-testid="widget-off">Turn off</button>}
        {on && <span className="small muted">A new link stops the old one.</span>}
      </p>
      <Err as="span" className="warn-text small" field={button}>{error}</Err>
    </div>
  );
}
