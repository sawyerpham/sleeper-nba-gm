import { useEffect, useState } from "react";
import Icon from "./Icon.jsx";
import { shake } from "./motion.jsx";

/** Text that copies itself when clicked, then shows a check for a moment; it shakes if the browser refuses. */
export default function Copy({ text }) {
  const [done, setDone] = useState(false);
  useEffect(() => { if (!done) return undefined; const t = setTimeout(() => setDone(false), 1500); return () => clearTimeout(t); }, [done]);
  const copy = async (e) => { const el = e.currentTarget; try { await navigator.clipboard.writeText(text); setDone(true); } catch { shake(el); } };
  return <button type="button" className={`ap-copy ${done ? "done" : ""}`} onClick={copy} title="Click to copy">{text}<Icon name="check" /><span className="sr-only" role="status">{done && "Copied"}</span></button>;
}
