// Ariadne as in the 3D view (three/characters.ts), 16×16 pixels of the palette: plum hair in a bun, a white dress, a
// yarn ball in her hand. Its thread runs along the bottom row and leaves at the right edge, where the panel's header
// carries it on.
const COLORS: Record<string, string> = { p: 'plum', s: 'skin', b: 'bg', w: 'wine', i: 'ink', t: 'thread' }
const ROWS = [
  '.......pppp.....',
  '.......pppp.....',
  '.....pppppppp...',
  '....pppppppppp..',
  '....pppssssppp..',
  '....ppsssssspp..',
  '....psbssssbsp..',
  '....psbssssbsp..',
  '....pssssssssp..',
  '....ppsswwsspp..',
  '......ssssss....',
  '..tt....ss......',
  '.tttt..iiii.....',
  'ttwwtsiiiiiiii..',
  'twttwssiiiiiiii.',
  '.ttttttttttttttt',
]

export default function Portrait() {
  return (
    <svg viewBox="0 0 16 16" className="size-12 shrink-0 bg-mid" shapeRendering="crispEdges" aria-hidden>
      {ROWS.flatMap((row, y) => [...row].map((c, x) => (c === '.' ? null : <rect key={`${x} ${y}`} x={x} y={y} width={1} height={1} fill={`var(--color-${COLORS[c]})`} />)))}
    </svg>
  )
}
