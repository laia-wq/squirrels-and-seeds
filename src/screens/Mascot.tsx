import { forwardRef } from 'react';

/**
 * The squirrel from the logo, drawn in parts so it can move: the leaf tail wags, and the head and eye can
 * turn toward the mouse (set --ex and --ey, from -1 to 1, on the element).
 */
export const Mascot = forwardRef<SVGSVGElement, { className?: string }>(function Mascot({ className = '' }, ref) {
  return (
    <svg ref={ref} className={`mascot ${className}`} viewBox="-4 4 74 72" aria-hidden="true">
      <g className="m-tail">
        <path d="M28 70C4 64 -2 36 20 8C44 22 50 52 28 70Z" fill="#A5B89B" />
        <path d="M27 64C18 48 18 30 20 18" stroke="#1F3B2D" strokeWidth="2.5" fill="none" strokeLinecap="round" />
      </g>
      <g fill="var(--forest)">
        <ellipse cx="46" cy="54" rx="15" ry="19" />
        <g className="m-head">
          <circle cx="56" cy="32" r="10" />
          <path d="M51 25L53 14L60 23Z" />
          <circle className="m-eye" cx="59" cy="31" r="1.8" fill="var(--bg)" />
        </g>
      </g>
    </svg>
  );
});
