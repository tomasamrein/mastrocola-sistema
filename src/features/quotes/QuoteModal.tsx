import { useNavigate } from 'react-router'
import { formatMoney, toCents } from '@/lib/money'
import { Icon } from '@/ui/icons'
import { Modal } from '@/ui/Modal'
import { usePrint } from '@/ui/Print'
import { useBusiness } from '../stock/hooks'
import { useQuote } from './hooks'
import { QuotePaper } from './QuotePaper'
import { quoteMessage } from '@/domain/doc-messages'
import { WhatsAppButton } from '@/ui/WhatsAppButton'

/** Un presupuesto emitido: verlo, imprimirlo o convertirlo en venta. */
export function QuoteModal({ id, onClose, justSaved = false }: { id: string; onClose: () => void; justSaved?: boolean }) {
  const { data: doc, isLoading } = useQuote(id)
  const { data: biz } = useBusiness()
  const print = usePrint()
  const navigate = useNavigate()
  const canConvert = doc && doc.status !== 'converted'
  return (
    <Modal
      open onClose={onClose} size="lg" title={doc ? `Presupuesto ${doc.number}` : 'Presupuesto'}
      sub={doc ? formatMoney(toCents(doc.total)) : undefined}
      footer={<>
        <button className="btn" onClick={onClose}>{justSaved ? 'Seguir vendiendo' : 'Cerrar'}</button>
        <WhatsAppButton phone={doc?.client?.phone} text={doc ? quoteMessage(biz?.name ?? 'MAS Repuestos', doc) : null} />
        <button className="btn" disabled={!doc} onClick={() => doc && print(<QuotePaper quote={doc} biz={biz} />)}><Icon name="print" />Imprimir</button>
        {canConvert && <button className="btn primary" onClick={() => navigate(`/venta?presupuesto=${doc.id}`)}><Icon name="swap" />Convertir en venta</button>}
      </>}
    >
      {justSaved && doc && <div className="okbar"><Icon name="check" /><span>Presupuesto {doc.number} guardado · válido hasta el {doc.valid_until.split('-').reverse().join('/')}</span></div>}
      {doc?.status === 'converted' && doc.sale && <div className="callout good" style={{ marginBottom: 12 }}><Icon name="check" /><div>Ya se convirtió en la venta {doc.sale.number}.</div></div>}
      {isLoading ? <div className="empty">Cargando…</div> : doc ? <QuotePaper quote={doc} biz={biz} /> : <div className="empty">No encontramos el presupuesto.</div>}
    </Modal>
  )
}
