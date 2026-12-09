import { Barcode } from '@/ui/Barcode'

export interface LabelProduct { code: string; name: string }

/** Etiqueta de producto: solo el nombre y el código de barras (Code 39 del código propio, ej.: MAS-001). Sin precio. */
export function Label({ p }: { p: LabelProduct }) {
  return (
    <div className="label">
      <b>{p.name}</b>
      <Barcode code={p.code} height={40} />
      <div className="sh">{p.code}</div>
    </div>
  )
}
