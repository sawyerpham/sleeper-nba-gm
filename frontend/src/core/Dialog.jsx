import React, { useEffect, useRef } from "react";

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/** A pop-up's box: announced as a dialog, takes focus when it opens, keeps Tab inside and gives focus back on close.
 *  `onEscape` only where nothing else already closes it on Escape. */
export default function Dialog({ as: Tag = "div", label, onEscape, children, ...rest }) {
  const box = useRef(null);
  useEffect(() => {
    const was = document.activeElement;
    if (!box.current.contains(was)) box.current.focus({ preventScroll: true });
    return () => { if (was?.isConnected) was.focus({ preventScroll: true }); };
  }, []);
  const onKeyDown = (e) => {
    if (e.key === "Escape") onEscape?.();
    if (e.key !== "Tab") return;
    const all = [...box.current.querySelectorAll(FOCUSABLE)].filter((el) => el.getClientRects().length);
    const first = all[0], last = all[all.length - 1], at = document.activeElement;
    const to = !all.length ? box.current : e.shiftKey && (at === first || at === box.current) ? last : !e.shiftKey && at === last ? first : null;
    if (to) { e.preventDefault(); to.focus(); }
  };
  return <Tag {...rest} ref={box} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} onKeyDown={onKeyDown}>{children}</Tag>;
}
