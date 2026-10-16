// Squirrel with seed tail. `onDark` uses the cream squirrel for the forest sidebar.
export function Logo({ size = 46, onDark = false }: { size?: number; onDark?: boolean }) {
  const body = onDark ? '#EDEBE0' : 'var(--forest)';
  const eye = onDark ? '#1F3B2D' : 'var(--bg)';
  return (
    <svg width={size} height={size} viewBox="-4 4 74 72" aria-hidden="true">
      <path d="M28 70C4 64 -2 36 20 8C44 22 50 52 28 70Z" fill="#A5B89B" />
      <path d="M27 64C18 48 18 30 20 18" stroke="#1F3B2D" strokeWidth="2.5" fill="none" strokeLinecap="round" />
      <g fill={body}>
        <ellipse cx="46" cy="54" rx="15" ry="19" />
        <circle cx="56" cy="32" r="10" />
        <path d="M51 25L53 14L60 23Z" />
      </g>
      <circle cx="59" cy="31" r="1.8" fill={eye} />
    </svg>
  );
}
