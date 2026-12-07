import { formatMoney, toCents } from '@/lib/money'
import { Barcode } from '@/ui/Barcode'

export interface LabelProduct { code: string; name: string; price: number; shelf: string | null }
/** Producto de la lista: puede no tener código todavía (sin clasificar). */
export type MaybeCodeProduct = Omit<LabelProduct, 'code'> & { code: string | null }

/** Etiqueta de producto (como en el prototipo). El código de barras es Code 39 del código propio (ej.: CE-001). */
export function Label({ p, showPrice }: { p: LabelProduct; showPrice: boolean }) {
  return (
    <div className="label">
      <b>{p.name}</b>
      {showPrice && <div className="pr">{formatMoney(toCents(p.price))}</div>}
      <Barcode code={p.code} height={40} />
      <div className="sh">{p.code}{p.shelf ? ` · Est. ${p.shelf}` : ''}</div>
    </div>
  )
}
