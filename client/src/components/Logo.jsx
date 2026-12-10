import { useId } from "react";

// PaySplit mark (from the Figma): a solid circle "split" by a thin diagonal gap,
// with the split line poking out of the circle at both ends.
export default function Logo({ size = 28, color = "#0b9cf5" }) {
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        {/* cuts a thin diagonal gap through the circle */}
        <mask id={`${id}-gap`}>
          <rect width="32" height="32" fill="#fff" />
          <line x1="4" y1="28" x2="28" y2="4" stroke="#000" strokeWidth="2.4" />
        </mask>
        {/* shows the line only OUTSIDE the circle */}
        <mask id={`${id}-outside`}>
          <rect width="32" height="32" fill="#fff" />
          <circle cx="16" cy="16" r="12" fill="#000" />
        </mask>
      </defs>
      <circle cx="16" cy="16" r="12" fill={color} mask={`url(#${id}-gap)`} />
      <line x1="4" y1="28" x2="28" y2="4" stroke={color} strokeWidth="1.6" strokeLinecap="round" mask={`url(#${id}-outside)`} />
    </svg>
  );
}
