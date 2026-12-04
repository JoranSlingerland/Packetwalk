// The eight pins of an RJ45 plug in T568B order: white-orange, orange,
// white-green, blue, white-blue, green, white-brown, brown.
const PINS = ['orange', 'orange', 'green', 'blue', 'blue', 'green', 'brown', 'brown'] as const
const STRIPED = [0, 2, 4, 6]

export function PinMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 30 14" className={className} aria-hidden>
      {PINS.map((c, i) => (
        <rect
          key={i}
          x={i * 3.75 + 0.5}
          y={0}
          width={2.6}
          height={14}
          rx={0.6}
          fill={`var(--pair-${c})`}
          opacity={STRIPED.includes(i) ? 0.45 : 1}
        />
      ))}
    </svg>
  )
}
