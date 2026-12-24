import { useState } from 'react'
import { formatShortDateTime } from '@/lib/dates'
import { formatMoney, toCents } from '@/lib/money'
import { Icon } from '@/ui/icons'
import { Modal } from '@/ui/Modal'
import { usePrint } from '@/ui/Print'
import { ReturnModal, ReturnViewModal } from '../returns/ReturnModal'
import { useBusiness } from '../stock/hooks'
import { useSale } from './hooks'
import { RemitoPaper } from './RemitoPaper'
import { saleMessage } from '@/domain/doc-messages'
import { WhatsAppButton } from '@/ui/WhatsAppButton'

/** Un remito ya emitido, para verlo, reimprimirlo o registrar una devolución. */
export function SaleModal({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: doc, isLoading } = useSale(id)
  const { data: biz } = useBusiness()
  const print = usePrint()
  const [returning, setReturning] = useState(false)
  const [viewReturn, setViewReturn] = useState<{ id: string; justSaved: boolean } | null>(null)
  const canReturn = !!doc && doc.items.some((i) => i.qty - i.returned > 0)
  return (
    <>
      <Modal
        open onClose={onClose} size="lg" title={doc ? `Remito ${doc.number}` : 'Remito'} sub={doc ? formatMoney(toCents(doc.total)) : undefined}
        footer={<>
          <button className="btn" onClick={onClose}>Cerrar</button>
          <button className="btn" disabled={!canReturn} onClick={() => setReturning(true)}><Icon name="swap" />Devolver repuestos</button>
          <WhatsAppButton phone={doc?.client?.phone} text={doc ? saleMessage(biz?.name ?? 'MAS Repuestos', doc) : null} />
          <button className="btn primary" disabled={!doc} onClick={() => doc && print(<RemitoPaper sale={doc} biz={biz} />)}><Icon name="print" />Imprimir</button>
        </>}
      >
        {isLoading ? <div className="empty">Cargando…</div> : doc ? (
          <>
            {doc.returns.length > 0 && (
              <div className="callout info" style={{ marginBottom: 12 }}>
                <Icon name="swap" />
                <div><b>Tiene devoluciones:</b>{' '}
                  {doc.returns.map((r) => (
                    <button key={r.id} className="btn sm" style={{ marginRight: 6 }} onClick={() => setViewReturn({ id: r.id, justSaved: false })}>{r.number} · {formatMoney(toCents(r.total))} · {formatShortDateTime(r.at).split(' ')[0]}</button>
                  ))}
                </div>
              </div>
            )}
            <RemitoPaper sale={doc} biz={biz} />
          </>
        ) : <div className="empty">No encontramos el remito.</div>}
      </Modal>
      {returning && doc && <ReturnModal sale={doc} onClose={() => setReturning(false)} onDone={(r) => { setReturning(false); setViewReturn({ id: r.id, justSaved: true }) }} />}
      {viewReturn && <ReturnViewModal id={viewReturn.id} justSaved={viewReturn.justSaved} onClose={() => setViewReturn(null)} />}
    </>
  )
}
