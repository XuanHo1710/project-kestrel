/** Our own mark: a speech bubble with eyes. */
export function BotMark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <path d="M9 4h14a6 6 0 0 1 6 6v8a6 6 0 0 1-6 6h-8l-6 5v-5a6 6 0 0 1-6-6v-8a6 6 0 0 1 6-6z" fill="#0b4a45" />
      <rect x="10.5" y="10" width="3.5" height="7.5" rx="1.75" fill="#3fe0bd" />
      <rect x="18" y="10" width="3.5" height="7.5" rx="1.75" fill="#3fe0bd" />
    </svg>
  );
}
