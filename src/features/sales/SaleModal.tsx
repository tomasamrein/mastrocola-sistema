import { formatMoney, toCents } from '@/lib/money'
import { Icon } from '@/ui/icons'
import { Modal } from '@/ui/Modal'
import { usePrint } from '@/ui/Print'
import { useBusiness } from '../stock/hooks'
import { useSale } from './hooks'
import { RemitoPaper } from './RemitoPaper'

/** Un remito ya emitido, para verlo o reimprimirlo. */
export function SaleModal({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: doc, isLoading } = useSale(id)
  const { data: biz } = useBusiness()
  const print = usePrint()
  return (
    <Modal
      open onClose={onClose} size="lg" title={doc ? `Remito ${doc.number}` : 'Remito'} sub={doc ? formatMoney(toCents(doc.total)) : undefined}
      footer={<><button className="btn" onClick={onClose}>Cerrar</button><button className="btn primary" disabled={!doc} onClick={() => doc && print(<RemitoPaper sale={doc} biz={biz} />)}><Icon name="print" />Imprimir</button></>}
    >
      {isLoading ? <div className="empty">Cargando…</div> : doc ? <RemitoPaper sale={doc} biz={biz} /> : <div className="empty">No encontramos el remito.</div>}
    </Modal>
  )
}
