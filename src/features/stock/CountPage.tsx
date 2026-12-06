import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { normalizeScan } from '@/domain/scan'
import { friendlyError } from '@/lib/errors'
import { newKey } from '@/lib/idempotency'
import { beep } from '@/lib/sound'
import { Icon } from '@/ui/icons'
import { useToast } from '@/ui/Toast'
import { adjustStock, searchProducts } from './api'
import { useRefreshStock } from './hooks'

interface Line { id: string; code: string; name: string; shelf: string | null; before: number; counted: boolean; qty: number }

export function CountPage() {
  const navigate = useNavigate()
  const toast = useToast()
  const refresh = useRefreshStock()
  const inputRef = useRef<HTMLInputElement>(null)
  const [q, setQ] = useState('')
  const [lines, setLines] = useState<Line[]>([])
  const [flash, setFlash] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [key, setKey] = useState(newKey)

  const focus = () => inputRef.current?.focus()
  useEffect(focus, [])

  function bump(id: string, delta: number) {
    setLines((ls) => ls.map((l) => (l.id === id ? { ...l, qty: Math.max(0, l.qty + delta) } : l)))
  }

  async function onScan() {
    const code = normalizeScan(q)
    if (!code) return
    setQ('')
    try {
      const r = await searchProducts({ q: code, status: 'all', shelf: '', sort: 'name', dir: 'asc' }, 0, 8)
      const hit = r.rows.find((x) => x.exact) ?? (r.rows.length === 1 ? r.rows[0] : undefined)
      if (!hit) {
        toast(r.rows.length ? `Hay varios productos con “${code}”. Escaneá la etiqueta o escribí el código completo.` : `No encontramos “${code}”`, 'warn')
        return
      }
      beep()
      setFlash(hit.id)
      setTimeout(() => setFlash(null), 900)
      setLines((ls) => {
        const found = ls.find((l) => l.id === hit.id)
        if (found) return ls.map((l) => (l.id === hit.id ? { ...l, qty: l.qty + 1 } : l))
        return [{ id: hit.id, code: hit.code, name: hit.name, shelf: hit.shelf, before: hit.stock, counted: hit.counted, qty: 1 }, ...ls]
      })
    } catch (e) {
      toast(friendlyError(e), 'bad')
    } finally {
      focus()
    }
  }

  async function save() {
    if (!lines.length) return
    setBusy(true)
    try {
      const r = await adjustStock(key, lines.map((l) => ({ product_id: l.id, new_qty: l.qty })), 'Conteo inicial')
      toast(`Conteo guardado: ${lines.length} productos (${r.changed} con diferencia)`)
      setLines([])
      setKey(newKey())
      refresh()
    } catch (e) {
      toast(friendlyError(e), 'bad')
    } finally {
      setBusy(false)
      focus()
    }
  }

  const units = lines.reduce((n, l) => n + l.qty, 0)

  return (
    <div className="page in">
      <p className="lead">Escaneá la etiqueta de cada repuesto: cada lectura suma 1 unidad. Si hay varias, escaneá de nuevo o escribí la cantidad. Al terminar, guardá el conteo.</p>
      <div className="card">
        <div className="row" style={{ marginBottom: 14 }}>
          <div className="sfield" style={{ flex: 1, minWidth: 230 }}>
            <Icon name="scan" />
            <input ref={inputRef} className="input" value={q} onChange={(e) => setQ(e.target.value)} onBlur={() => setTimeout(() => {
              const a = document.activeElement
              if (!a || a === document.body) focus()
            }, 50)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void onScan() } }}
              placeholder="Escaneá o escribí el código (REP-0001) y tocá Enter" autoComplete="off" aria-label="Código a contar" />
          </div>
          <button className="btn" onClick={() => navigate('/stock')}>Volver a Stock</button>
          <button className="btn primary" disabled={!lines.length || busy} onClick={() => void save()}>{busy ? 'Guardando…' : `Guardar conteo (${lines.length})`}</button>
        </div>

        {lines.length === 0 ? (
          <div className="empty"><b>Todavía no contaste nada</b>Escaneá el primer repuesto para empezar.</div>
        ) : (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>Producto</th><th>Lugar</th><th className="r">Antes</th><th className="r">Contado</th><th /></tr></thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.id} style={flash === l.id ? { background: 'var(--accent-soft)' } : undefined}>
                    <td><span className="pname">{l.name}</span><span className="psub">{l.code}</span></td>
                    <td>{l.shelf ? <span className="tag">{l.shelf}</span> : <span className="muted">—</span>}</td>
                    <td className="r num muted">{l.counted ? l.before : 'sin contar'}</td>
                    <td className="r">
                      <input className="input num" type="number" min={0} style={{ width: 90, textAlign: 'right' }} value={l.qty} aria-label={`Cantidad de ${l.name}`}
                        onChange={(e) => { const n = Math.max(0, Math.floor(Number(e.target.value) || 0)); setLines((ls) => ls.map((x) => (x.id === l.id ? { ...x, qty: n } : x))) }} />
                    </td>
                    <td className="r">
                      <button className="btn sm" onClick={() => bump(l.id, -1)} aria-label="Restar uno">−</button>{' '}
                      <button className="btn sm" onClick={() => setLines((ls) => ls.filter((x) => x.id !== l.id))} aria-label="Quitar de la lista">Quitar</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted" style={{ marginTop: 12, fontSize: 12.5 }}>{lines.length} productos · {units.toLocaleString('es-AR')} unidades contadas. Lo que no escanees queda como estaba.</p>
      </div>
    </div>
  )
}
