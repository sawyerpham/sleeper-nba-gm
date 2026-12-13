import { useLayoutEffect, useRef, useState } from "react";

export default function DragScroll({ className, children, ...rest }) {
  const ref = useRef(null), drag = useRef(null);
  const [on, setOn] = useState(false);
  useLayoutEffect(() => {
    const fit = () => { const el = ref.current; if (el) el.style.maxHeight = `${Math.max(160, window.innerHeight - el.getBoundingClientRect().top - 24)}px`; };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  });
  const down = (e) => { if (e.button === 0) drag.current = { y: e.clientY, top: ref.current.scrollTop, moved: false }; };
  const move = (e) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moved && Math.abs(e.clientY - d.y) > 4) { d.moved = true; setOn(true); ref.current.setPointerCapture(e.pointerId); }
    if (d.moved) ref.current.scrollTop = d.top - (e.clientY - d.y);
  };
  const up = () => { setOn(false); if (drag.current && !drag.current.moved) drag.current = null; };
  const click = (e) => { if (drag.current?.moved) { e.stopPropagation(); e.preventDefault(); } drag.current = null; };
  return <div ref={ref} {...rest} className={`${className} drag-scroll vertical ${on ? "dragging" : ""}`} onPointerDown={down} onPointerMove={move}
    onPointerUp={up} onPointerCancel={() => { setOn(false); drag.current = null; }} onClickCapture={click}>{children}</div>;
}
