import courtside from "../courtside/Skeletons.jsx";
import scorebook from "../scorebook/Skeletons.jsx";
import shared from "./SharedSkeletons.jsx";
import { useUiPref } from "./uiPrefs.js";

export default function Skeleton({ kind, label = "Loading", ...shape }) {
  const own = useUiPref("theme") === "courtside" ? courtside : scorebook;
  const Shape = own[kind] || shared[kind];
  return (
    <>
      <data className="skel" data-testid="skeleton" inert><Shape {...shape} /></data>
      <span className="sr-only" role="status">{label}</span>
    </>
  );
}
