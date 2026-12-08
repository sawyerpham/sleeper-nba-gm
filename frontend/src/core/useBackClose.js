import { useEffect, useRef } from "react";

/** While `open`, the browser's Back (and a phone's back swipe) closes the pop-up instead of leaving the page.
 *  `back` steps to what the pop-up showed before, if anything; it is used first. */
export default function useBackClose(open, close, back) {
  const now = useRef({});
  now.current = { close, back };
  useEffect(() => {
    if (!open) return undefined;
    const id = Math.random();
    const push = () => window.history.pushState({ popup: id }, "");
    push();
    let popped = false;
    const onPop = () => {
      if (window.history.state?.popup === id) return;   // a pop-up above this one closed
      if (now.current.back) { now.current.back(); push(); return; }
      popped = true;
      now.current.close();
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      // Closed some other way: drop our entry, unless the app has moved on since (a tab change added its own). Waits a
      // tick so that tab change is in the history first.
      if (!popped) setTimeout(() => { if (window.history.state?.popup === id) window.history.back(); });
    };
  }, [open]);
}
