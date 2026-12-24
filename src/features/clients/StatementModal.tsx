import { useState } from 'react'
import { friendlyError } from '@/lib/errors'
import { newKey } from '@/lib/idempotency'
import { Icon } from '@/ui/icons'
import { Modal } from '@/ui/Modal'
import { usePrint } from '@/ui/Print'
import { useToast } from '@/ui/Toast'
import { useBusiness } from '../stock/hooks'
import { createStatement } from './api'
import { useRefreshClients, useStatement, useStatementPreview } from './hooks'
import { StatementPaper } from './StatementPaper'
import { statementMessage } from '@/domain/doc-messages'
import { WhatsAppButton } from '@/ui/WhatsAppButton'

/**
 * Resumen de cuenta. Con `savedId` muestra uno ya emitido; sin él, la vista previa
 * (borrador sin número) con "Emitir y numerar", que lo guarda y lo deja listo para imprimir.
 */
export function StatementModal({ clientId, savedId, onClose }: { clientId: string; savedId?: string; onClose: () => void }) {
  const toast = useToast()
  const print = usePrint()
  const { data: biz } = useBusiness()
  const refresh = useRefreshClients()
  const [emittedId, setEmittedId] = useState<string | null>(savedId ?? null)
  const [busy, setBusy] = useState(false)
  const [key] = useState(newKey)
  const preview = useStatementPreview(emittedId ? null : clientId)
  const saved = useStatement(emittedId)
  const doc = emittedId ? saved.data : preview.data

  async function emit() {
    setBusy(true)
    try {
      const r = await createStatement(key, clientId)
      refresh()
      setEmittedId(r.id)
      toast(`Resumen ${r.number} emitido`)
    } catch (e) {
      toast(friendlyError(e), 'bad')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open onClose={onClose} size="lg" title={doc?.number ? `Resumen de cuenta ${doc.number}` : 'Resumen de cuenta'}
      sub={emittedId ? undefined : 'Vista previa: todavía no tiene número'}
      footer={<>
        <button className="btn" onClick={onClose}>Cerrar</button>
        {!emittedId && <button className="btn primary" disabled={!doc || busy} onClick={() => void emit()}>{busy ? 'Emitiendo…' : 'Emitir y numerar'}</button>}
        {emittedId && <WhatsAppButton phone={doc?.client.phone} text={doc ? statementMessage(biz?.name ?? 'MAS Repuestos', doc) : null} />}
        {emittedId && <button className="btn primary" disabled={!doc} onClick={() => doc && print(<StatementPaper doc={doc} biz={biz} />)}><Icon name="print" />Imprimir</button>}
      </>}
    >
      {!doc ? <div className="empty">Cargando…</div> : <StatementPaper doc={doc} biz={biz} />}
    </Modal>
  )
}
