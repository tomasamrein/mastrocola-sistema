import { code39 } from '@/domain/code39'

export function Barcode({ code, height = 56 }: { code: string; height?: number }) {
  const { bars, width } = code39(code)
  return (
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Código de barras ${code}`}>
      <rect width={width} height={height} fill="#fff" />
      {bars.map((b, i) => (
        <rect key={i} x={b.x} y={0} width={b.w} height={height} fill="#000" />
      ))}
    </svg>
  )
}
