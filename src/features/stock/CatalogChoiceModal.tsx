import { formatMoney, toCents } from '@/lib/money'
import { Modal } from '@/ui/Modal'
import type { CatalogHit } from './api'

interface Props {
  /** código que se escaneó; null = cerrado */
  code: string | null
  hits: CatalogHit[]
  onClose: () => void
  onPick: (h: CatalogHit) => void
  /** el producto no es ninguno de la lista: elegirlo a mano o crearlo */
  onOther: () => void
}

/** El código está en más de un proveedor (o en el mismo proveedor con más de un código): se elige cuál pasa al sistema. */
export function CatalogChoiceModal({ code, hits, onClose, onPick, onOther }: Props) {
  const cheapest = Math.min(...hits.map((h) => h.cost ?? Infinity))
  return (
    <Modal open={code !== null} onClose={onClose} title="Este producto lo tienen varios proveedores"
      sub={<>Código <span className="mono">{code}</span>. Elegí de cuál lo cargamos: queda con la etiqueta de ese proveedor y su precio de lista (sin IVA).</>}
      footer={<button className="btn" onClick={onOther}>No es ninguno de estos</button>}>
      <div className="list">
        {hits.map((h) => (
          <div key={h.id} className="li click" role="button" tabIndex={0} onClick={() => onPick(h)} onKeyDown={(e) => { if (e.key === 'Enter') onPick(h) }}>
            <div className="t">
              <b>{h.name}</b>
              <span>{h.supplier} · {h.brand ?? 'Sin marca'} · código {h.code}{h.matched === 'code' ? ' (coincide el código del proveedor)' : ''}</span>
            </div>
            <div className="r">
              <b className="num">{h.cost === null ? 'Sin precio' : formatMoney(toCents(h.cost))}</b>
              {h.cost !== null && h.cost === cheapest && hits.length > 1 && <div><span className="badge b-ok">Más barato</span></div>}
            </div>
          </div>
        ))}
      </div>
    </Modal>
  )
}
