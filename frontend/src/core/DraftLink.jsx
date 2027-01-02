export default function DraftLink({ year, onOpen, children }) {
  if (!onOpen) return <>{children}</>;
  return (
    <span className="team-link" role="link" tabIndex={0} title={`Open the ${year} draft class`} data-testid="draft-link"
      onClick={onOpen} onKeyDown={(e) => { if (e.key === "Enter") onOpen(); }}>{children}</span>
  );
}
