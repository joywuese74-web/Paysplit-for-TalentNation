// PaySplit mark: a blue circle with a diagonal "split"
export default function Logo({ size = 28 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="15" fill="#0b9cf5" />
      <path d="M9 23 L23 9" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
      <path d="M14 25 L25 14" stroke="#fff" strokeWidth="2" strokeLinecap="round" opacity="0.7" />
    </svg>
  );
}
