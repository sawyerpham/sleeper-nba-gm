import { useEffect, useState } from "react";
import { getKeep, peek } from "../api.js";

/** A GET that shows the last answer to `path` at once (when one is under 15 minutes old) while it fetches a fresh one; null
 *  until there is something to show. `path` null asks nothing. `refresh` (any value) asks again when it changes. `fallback`
 *  is shown if the request fails. */
export default function useGet(path, { refresh, fallback = null } = {}) {
  const [data, set] = useState(() => (path ? peek(path) : null));
  useEffect(() => {
    set(path ? peek(path) : null);
    if (!path) return undefined;
    let live = true;
    getKeep(path).then((d) => live && set(d)).catch(() => live && set(fallback));
    return () => { live = false; };
  }, [path, refresh]);
  return data;
}
