import { Fragment, useContext } from "react";
import { useMobile } from "../lockin/SeasonPage.jsx";
import { UserContext } from "./Auth.jsx";

const BLANK = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
const NAME_WIDTHS = [8, 6.5, 9, 7, 7.5, 6, 8.5];

export const usePremium = () => (useContext(UserContext)?.kind ?? "user") !== "user";
export const POSITIONS = ["PG", "SG", "SF", "PF", "C"];
export const nameWidth = (i) => NAME_WIDTHS[i % NAME_WIDTHS.length];
export const many = (n, f) => Array.from({ length: n }, (_, i) => <Fragment key={i}>{f(i)}</Fragment>);
export const T = ({ w, children = "\u00a0" }) => <var className="sk" style={w ? { width: `${w}em` } : undefined}>{children}</var>;
export const Pic = ({ size = "", kind = "headshot" }) => <img className={`pic ${size} ${kind} sk-pic`} src={BLANK} alt="" />;
export const Lines = ({ n = 2, phone = n, last = 60 }) => {
  const count = useMobile() ? phone : n;
  return many(count, (i) => <><var className="sk" style={{ width: i === count - 1 ? `${last}%` : "100%" }}>{"\u00a0"}</var>{" "}</>);
};
export const PosTags = ({ i = 0 }) => <T w={i % 3 ? 3.4 : 1.6} />;
export const cells = (n, text = "00.0", cls = "num") => many(n, () => <td className={cls}><T>{text}</T></td>);
