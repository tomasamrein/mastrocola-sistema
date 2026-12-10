import { useState, type FormEvent } from 'react'
import { formatCuit, isValidCuit } from '@/domain/clients'
import { friendlyError } from '@/lib/errors'
import { fromCents, parseMoney } from '@/lib/money'
import { Modal } from '@/ui/Modal'
import { useToast } from '@/ui/Toast'
import { saveClient, type Client } from './api'
import { useRefreshClients } from './hooks'

const asField = (n: number | undefined) => (n ? String(n).replace('.', ',') : '')

/** Alta y edición de cliente (taller). `client` null = alta. */
export function ClientFormModal({ client, onClose, onSaved }: { client: Client | null; onClose: () => void; onSaved: (c: Client) => void }) {
  const toast = useToast()
  const refresh = useRefreshClients()
  const [name, setName] = useState(client?.name ?? '')
  const [city, setCity] = useState(client?.city ?? '')
  const [phone, setPhone] = useState(client?.phone ?? '')
  const [cuit, setCuit] = useState(formatCuit(client?.cuit))
  const [limit, setLimit] = useState(asField(client?.credit_limit))
  const [opening, setOpening] = useState(asField(client?.opening_balance))
  const [openingDate, setOpeningDate] = useState(client?.opening_date ?? '')
  const [notes, setNotes] = useState(client?.notes ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const limitC = parseMoney(limit || '0')
    const openC = parseMoney(opening || '0')
    if (!name.trim()) return setError('Falta el nombre del cliente')
    if (cuit.trim() && !isValidCuit(cuit)) return setError('El CUIT no es válido. Revisá los números.')
    if (limitC === null || limitC < 0) return setError('El límite de crédito no es válido')
    if (openC === null || openC < 0) return setError('El saldo inicial no es válido')
    setError('')
    setBusy(true)
    try {
      const saved = await saveClient(client?.id ?? null, {
        name: name.trim(), city: city.trim(), phone: phone.trim(), cuit: cuit.replace(/\D/g, ''),
        credit_limit: fromCents(limitC), opening_balance: fromCents(openC), opening_date: openingDate, notes: notes.trim(),
      })
      refresh()
      toast(client ? 'Guardamos los cambios' : `Creamos a ${saved.name}`)
      onSaved(saved)
      onClose()
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={client ? 'Editar cliente' : 'Nuevo cliente'} sub="Taller o cliente con cuenta corriente"
      footer={<><button className="btn" type="button" onClick={onClose}>Cancelar</button><button className="btn primary" type="submit" form="client-form" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button></>}>
      <form id="client-form" onSubmit={(e) => void submit(e)} noValidate>
        <label className="f" htmlFor="cl-name">Nombre</label>
        <input id="cl-name" className="input" data-autofocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej.: Taller Rodríguez" />
        <div className="fgrid">
          <div><label className="f" htmlFor="cl-city">Localidad</label><input id="cl-city" className="input" value={city} onChange={(e) => setCity(e.target.value)} /></div>
          <div><label className="f" htmlFor="cl-phone">Teléfono / WhatsApp</label><input id="cl-phone" className="input" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
          <div><label className="f" htmlFor="cl-cuit">CUIT</label><input id="cl-cuit" className="input" inputMode="numeric" value={cuit} onChange={(e) => setCuit(e.target.value)} placeholder="20-12345678-6" /></div>
          <div><label className="f" htmlFor="cl-limit">Límite de crédito ($)</label><input id="cl-limit" className="input" inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} placeholder="0 = sin límite" /></div>
          <div><label className="f" htmlFor="cl-open">Saldo inicial que debe ($)</label><input id="cl-open" className="input" inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} placeholder="0" /></div>
          <div><label className="f" htmlFor="cl-opendate">Fecha de ese saldo</label><input id="cl-opendate" className="input" type="date" value={openingDate} onChange={(e) => setOpeningDate(e.target.value)} /></div>
        </div>
        <p className="muted" style={{ fontSize: 12, marginTop: 6 }}>
          El saldo inicial es lo que ya te debía antes de usar el sistema. La fecha define cuánto hace que lo debe{opening && parseMoney(opening) ? `` : ''}.
        </p>
        <label className="f" htmlFor="cl-notes">Notas</label>
        <textarea id="cl-notes" className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        {error && <p className="err" role="alert" style={{ marginTop: 10 }}>{error}</p>}
      </form>
    </Modal>
  )
}
