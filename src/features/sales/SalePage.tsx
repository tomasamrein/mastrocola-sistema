import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { addToCart, belowMinimum, cartProblems, cartTotals, DISCOUNTS, type CartLine } from '@/domain/cart'
import { normalizeScan } from '@/domain/scan'
import { friendlyError } from '@/lib/errors'
import { newKey } from '@/lib/idempotency'
import { formatMoney, toCents } from '@/lib/money'
import { beep } from '@/lib/sound'
import { useDebounced } from '@/lib/useDebounced'
import { Icon } from '@/ui/icons'
import { Modal } from '@/ui/Modal'
import { usePrint } from '@/ui/Print'
import { useToast } from '@/ui/Toast'
import { getClient, getClientBalance, type ClientRow } from '../clients/api'
import { useRefreshClients } from '../clients/hooks'
import { getProduct, searchProducts, type ProductRow, type StockFilters } from '../stock/api'
import { createQuote, getQuote } from '../quotes/api'
import { useRefreshQuotes } from '../quotes/hooks'
import { QuoteModal } from '../quotes/QuoteModal'
import { useBusiness, useRefreshStock } from '../stock/hooks'
import { CreditLimitError, createSale, METHOD_LABEL, type PayMethod, type PayType, type SaleResult } from './api'
import { ClientPickModal } from './ClientPickModal'
import { useSale } from './hooks'
import { RemitoPaper } from './RemitoPaper'

interface SaleClient { id: string; name: string; creditLimit: number; balance: number }

const filters = (q: string): StockFilters => ({ q, status: 'all', shelf: '', supplier: '', dictionary: '', sort: 'name', dir: 'asc' })
const fromRow = (c: ClientRow): SaleClient => ({ id: c.id, name: c.name, creditLimit: c.credit_limit, balance: c.balance })

export function SalePage() {
  const toast = useToast()
  const refreshStock = useRefreshStock()
  const refreshClients = useRefreshClients()
  const refreshQuotes = useRefreshQuotes()
  const [params, setParams] = useSearchParams()
  const inputRef = useRef<HTMLInputElement>(null)
  const [lines, setLines] = useState<CartLine[]>([])
  // El lector manda lecturas más rápido de lo que React re-dibuja: el carrito se lee de una referencia siempre al día.
  const linesRef = useRef<CartLine[]>([])
  const update = (fn: (ls: CartLine[]) => CartLine[]) => { linesRef.current = fn(linesRef.current); setLines(linesRef.current) }
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const [flash, setFlash] = useState<string | null>(null)
  const [discount, setDiscount] = useState<number>(0)
  const [client, setClient] = useState<SaleClient | null>(null)
  const [payType, setPayType] = useState<PayType>('contado')
  const [method, setMethod] = useState<PayMethod>('efectivo')
  const [picking, setPicking] = useState(false)
  const [limitAsk, setLimitAsk] = useState<CreditLimitError | null>(null)
  const [done, setDone] = useState<SaleResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [key, setKey] = useState(newKey)
  // Si la venta se armó desde un presupuesto, se guarda el vínculo para marcarlo como convertido al confirmar.
  const [fromQuote, setFromQuote] = useState<{ id: string; number: string; total: number } | null>(null)
  const [savedQuote, setSavedQuote] = useState<string | null>(null)

  const focus = () => inputRef.current?.focus()
  useEffect(focus, [])
  useEffect(() => { if (!picking && !limitAsk && !done && !savedQuote) setTimeout(focus, 50) }, [picking, limitAsk, done, savedQuote])
  // Si cambia algo de la venta, es otra operación: clave nueva (así un reintento no devuelve la venta anterior).
  useEffect(() => setKey(newKey()), [lines, discount, client, payType, method, fromQuote])

  // Venir desde la ficha del cliente: /venta?cliente=<id>
  const clientParam = params.get('cliente')
  useEffect(() => {
    if (!clientParam) return
    void (async () => {
      try {
        const [c, balance] = await Promise.all([getClient(clientParam), getClientBalance(clientParam)])
        setClient({ id: c.id, name: c.name, creditLimit: c.credit_limit, balance })
        setPayType('cuenta')
      } catch (e) { toast(friendlyError(e), 'bad') }
      setParams({}, { replace: true })
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientParam])

  // Convertir un presupuesto: /venta?presupuesto=<id>. Se arma el carrito con los precios y el stock de hoy.
  const quoteParam = params.get('presupuesto')
  useEffect(() => {
    if (!quoteParam) return
    void (async () => {
      try {
        const qd = await getQuote(quoteParam)
        if (qd.status === 'converted') { toast(`Ese presupuesto ya es la venta ${qd.sale?.number ?? ''}`, 'warn'); return }
        const prods = await Promise.all(qd.items.map((i) => getProduct(i.product_id)))
        const built: CartLine[] = []
        const skipped: string[] = []
        qd.items.forEach((it, k) => {
          const p = prods[k]!
          if (!p.active || p.stock <= 0 || p.price <= 0) { skipped.push(`${it.name} (no se puede vender hoy)`); return }
          const qty = Math.min(it.qty, p.stock)
          if (qty < it.qty) skipped.push(`${it.name} (solo hay ${p.stock})`)
          built.push({ productId: p.id, name: p.name, code: p.code, price: toCents(p.price), cost: toCents(p.cost), shelf: p.shelf, qty, stock: p.stock, minStock: p.min_stock })
        })
        update(() => built)
        setDiscount(qd.discount_pct)
        if (qd.client) {
          const [c, balance] = await Promise.all([getClient(qd.client.id), getClientBalance(qd.client.id)])
          setClient({ id: c.id, name: c.name, creditLimit: c.credit_limit, balance })
          setPayType('cuenta')
        } else { setClient(null); setPayType('contado') }
        setFromQuote({ id: qd.id, number: qd.number, total: qd.total })
        if (skipped.length) toast(`Revisá: ${skipped.join(', ')}`, 'warn')
      } catch (e) { toast(friendlyError(e), 'bad') }
      setParams({}, { replace: true })
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quoteParam])

  const dq = useDebounced(q.trim(), 150)
  const { data: sugg } = useQuery({ queryKey: ['sale-sugg', dq], queryFn: () => searchProducts(filters(dq), 0, 8), enabled: dq.length >= 2 })
  const suggestions = dq.length >= 2 && q.trim() === dq ? (sugg?.rows ?? []) : []
  useEffect(() => setActive(0), [dq])

  const totals = cartTotals(lines, discount)
  const problems = cartProblems(lines)
  const quoteProblems = cartProblems(lines, true)
  const low = belowMinimum(lines)
  const onAccount = payType === 'cuenta' && client !== null

  function addProduct(p: ProductRow) {
    if (!p.active) return toast(`“${p.name}” está archivado`, 'warn')
    if (p.price <= 0) return toast(`“${p.name}” no tiene precio cargado`, 'warn')
    const r = addToCart(linesRef.current, { productId: p.id, name: p.name, code: p.code, price: toCents(p.price), cost: toCents(p.cost), shelf: p.shelf, stock: Math.max(p.stock, 0), minStock: p.min_stock })
    if (r.over) toast(p.stock > 0 ? `De “${p.name}” solo hay ${p.stock}: se puede presupuestar, no vender` : `“${p.name}” no tiene stock: se puede presupuestar, no vender`, 'warn')
    update(() => r.lines)
    beep()
    setFlash(p.id)
    setTimeout(() => setFlash(null), 900)
  }

  async function onEnter() {
    const text = normalizeScan(q)
    if (!text) return
    setQ('')
    try {
      const r = await searchProducts(filters(text), 0, 8)
      const exact = r.rows.find((x) => x.exact)
      if (exact) return addProduct(exact)
      const pick = /^\d{6,}$/.test(text) ? (r.rows.length === 1 ? r.rows[0] : undefined) : (suggestions[active] ?? (r.rows.length === 1 ? r.rows[0] : undefined))
      if (pick) return addProduct(pick)
      toast(`No encontramos “${text}” en el sistema`, 'warn')
    } catch (e) {
      toast(friendlyError(e), 'bad')
    }
  }

  const setQty = (id: string, qty: number) => update((ls) => ls.map((l) => (l.productId === id ? { ...l, qty: Math.max(1, Math.round(qty) || 1) } : l)))
  const bump = (id: string, d: number) => update((ls) => ls.flatMap((l) => (l.productId !== id ? [l] : l.qty + d < 1 ? [] : [{ ...l, qty: l.qty + d }])))
  const pickClient = (c: ClientRow | null) => {
    setPicking(false)
    setClient(c ? fromRow(c) : null)
    setPayType(c ? 'cuenta' : 'contado')
  }

  async function confirm(allowOverLimit = false) {
    if (!lines.length || problems.length) return
    setBusy(true)
    try {
      const r = await createSale({
        key, clientId: client?.id ?? null, payType: client ? payType : 'contado', method: payType === 'contado' || !client ? method : null,
        discountPct: discount, items: lines.map((l) => ({ product_id: l.productId, qty: l.qty })), allowOverLimit, quoteId: fromQuote?.id,
      })
      setLimitAsk(null)
      setDone(r)
      update(() => []); setDiscount(0); setClient(null); setPayType('contado'); setFromQuote(null)
      beep()
      refreshStock()
      refreshClients()
      refreshQuotes()
    } catch (e) {
      if (e instanceof CreditLimitError) setLimitAsk(e)
      else toast(friendlyError(e), 'bad')
    } finally {
      setBusy(false)
    }
  }

  async function saveQuote() {
    if (!lines.length || quoteProblems.length) return
    setBusy(true)
    try {
      const r = await createQuote(key, client?.id ?? null, discount, lines.map((l) => ({ product_id: l.productId, qty: l.qty })))
      setSavedQuote(r.id)
      update(() => []); setDiscount(0); setClient(null); setPayType('contado')
      refreshQuotes()
    } catch (e) {
      toast(friendlyError(e), 'bad')
    } finally {
      setBusy(false)
    }
  }

  // F4: guardar presupuesto (sin pisar los atajos globales: F2 venta, Ctrl/⌘ K y "/" buscador).
  const saveQuoteRef = useRef(saveQuote)
  saveQuoteRef.current = saveQuote
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'F4' && !document.querySelector('[role=dialog]')) { e.preventDefault(); void saveQuoteRef.current() } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const useBar = onAccount && client.creditLimit > 0 ? Math.min(100, ((client.balance + fromCents(totals.total)) / client.creditLimit) * 100) : null
  const afterBalance = onAccount ? client.balance + fromCents(totals.total) : 0

  return (
    <div className="page in">
      <p className="lead">Escaneá el repuesto, elegí el taller y listo: el stock, la cuenta corriente y el remito se actualizan solos.</p>
      {fromQuote && (
        <div className="callout info" style={{ marginBottom: 14 }}>
          <Icon name="swap" />
          <div><b>Armado desde el presupuesto {fromQuote.number}.</b> Revisá las cantidades y confirmá.
            {toCents(fromQuote.total) !== totals.total && lines.length > 0 && <> Se presupuestó en {formatMoney(toCents(fromQuote.total))} y hoy, con los precios actuales, da {formatMoney(totals.total)}.</>}
          </div>
        </div>
      )}
      <div className="venta">
        <div className="card">
          <div className="scanwrap">
            <Icon name="scan" />
            <input
              ref={inputRef} className="input scan" value={q} autoComplete="off" aria-label="Código o nombre del repuesto"
              placeholder="Escaneá el código o buscá por nombre"
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); void onEnter() }
                else if (e.key === 'ArrowDown' && suggestions.length) { e.preventDefault(); setActive((a) => Math.min(a + 1, suggestions.length - 1)) }
                else if (e.key === 'ArrowUp' && suggestions.length) { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)) }
                else if (e.key === 'Escape') setQ('')
              }}
            />
            {suggestions.length > 0 && (
              <div className="sugg" role="listbox">
                {suggestions.map((p, i) => (
                  <button key={p.id} type="button" role="option" aria-selected={i === active} className={i === active ? 'on' : ''} onMouseDown={(e) => e.preventDefault()} onClick={() => { setQ(''); addProduct(p) }}>
                    <span><b>{p.name}</b><br /><small className="muted">{[p.code, p.brand, p.shelf].filter(Boolean).join(' · ')}</small></span>
                    <span style={{ textAlign: 'right' }}><b className="num">{p.price > 0 ? formatMoney(toCents(p.price)) : 'Sin precio'}</b><br /><small className="muted">{p.stock > 0 ? `${p.stock} en stock` : 'Sin stock'}</small></span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div style={{ marginTop: 14 }}>
            {lines.length === 0 ? <div className="empty"><b>Todavía no hay repuestos en la venta</b>Escaneá un código para sumar el primero.</div> : (
              <div className="tbl-wrap">
                <table className="tbl">
                  <thead><tr><th>Repuesto</th><th className="r hs">Precio</th><th className="r">Cant.</th><th className="r">Subtotal</th><th /></tr></thead>
                  <tbody>
                    {lines.map((l) => (
                      <tr key={l.productId} className={flash === l.productId ? 'flash' : ''}>
                        <td>
                          <span className="pname">{l.name}</span>
                          <span className="psub">
                            {l.code ?? 'sin código'}{l.shelf && <> · <span className="tag">{l.shelf}</span></>}
                            {l.qty > l.stock ? <span className="badge b-out" style={{ marginLeft: 6 }}>{l.stock > 0 ? `Solo hay ${l.stock}` : 'Sin stock'}</span>
                              : l.minStock > 0 && l.stock - l.qty <= l.minStock ? <span className="badge b-low" style={{ marginLeft: 6 }}>Quedará bajo el mínimo</span> : null}
                          </span>
                        </td>
                        <td className="r num hs">{formatMoney(l.price)}</td>
                        <td className="r">
                          <div className="qty">
                            <button type="button" onClick={() => bump(l.productId, -1)} aria-label={`Quitar uno de ${l.name}`}>−</button>
                            <input type="number" min={1} value={l.qty} aria-label={`Cantidad de ${l.name}`} onChange={(e) => setQty(l.productId, Number(e.target.value))} />
                            <button type="button" onClick={() => bump(l.productId, 1)} aria-label={`Sumar uno de ${l.name}`}>+</button>
                          </div>
                        </td>
                        <td className="r num"><b>{formatMoney(l.price * l.qty)}</b></td>
                        <td className="r"><button type="button" className="x" onClick={() => update((ls) => ls.filter((x) => x.productId !== l.productId))} aria-label={`Quitar ${l.name}`}>×</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <div className="card">
          <h2>Resumen</h2>
          <label className="f">Cliente</label>
          <button type="button" className="input" style={{ textAlign: 'left', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }} onClick={() => setPicking(true)}>
            <span>{client ? <>{client.name}{client.balance > 0 && <span className="muted"> · debe {formatMoney(toCents(client.balance))}</span>}</> : 'Mostrador (sin cuenta)'}</span>
            <span className="muted" style={{ fontSize: 12 }}>Cambiar</span>
          </button>

          <label className="f">Forma de pago</label>
          <div className="seg full" role="group" aria-label="Forma de pago">
            <button type="button" aria-pressed={payType === 'cuenta' && !!client} disabled={!client} style={client ? undefined : { opacity: 0.45 }} onClick={() => setPayType('cuenta')}>Cuenta corriente</button>
            <button type="button" aria-pressed={payType === 'contado' || !client} onClick={() => setPayType('contado')}>Contado</button>
          </div>
          {(payType === 'contado' || !client) && (
            <div className="seg full" style={{ marginTop: 8 }} role="group" aria-label="Cómo se cobra">
              {(['efectivo', 'transferencia'] as const).map((m) => <button key={m} type="button" aria-pressed={method === m} onClick={() => setMethod(m)}>{METHOD_LABEL[m]}</button>)}
            </div>
          )}

          {onAccount && (
            <div className="cred">
              <div className="sumrow"><span>Saldo actual</span><b className="num">{formatMoney(toCents(client.balance))}</b></div>
              <div className="sumrow"><span>Con esta venta</span><b className="num">{formatMoney(toCents(afterBalance))}</b></div>
              {useBar !== null && <>
                <div className={`pbar ${useBar > 100 ? 'bad' : useBar > 85 ? 'warn' : ''}`}><i style={{ width: `${useBar}%` }} /></div>
                <span style={{ color: useBar > 100 ? 'var(--bad)' : 'var(--muted)' }}>
                  {useBar > 100 ? `Pasa el límite de ${formatMoney(toCents(client.creditLimit))} por ${formatMoney(toCents(afterBalance - client.creditLimit))}` : `Límite ${formatMoney(toCents(client.creditLimit))} · disponible ${formatMoney(toCents(client.creditLimit - afterBalance))}`}
                </span>
              </>}
            </div>
          )}

          <label className="f" htmlFor="vd">Descuento</label>
          <select id="vd" className="input" value={discount} onChange={(e) => setDiscount(Number(e.target.value))}>
            {DISCOUNTS.map((d) => <option key={d} value={d}>{d ? `${d}%` : 'Sin descuento'}</option>)}
          </select>

          <div className="total"><span>Total a cobrar</span><b className="num">{formatMoney(totals.total)}</b></div>
          {totals.discount > 0 && <>
            <div className="sumrow"><span>Subtotal</span><span className="num">{formatMoney(totals.subtotal)}</span></div>
            <div className="sumrow"><span>Descuento {discount}%</span><span className="num">-{formatMoney(totals.discount)}</span></div>
          </>}
          {lines.length > 0 && (
            <div className="sumrow"><span>Ganancia estimada</span>
              <span className="num" style={{ color: 'var(--good)', fontWeight: 600 }}>{formatMoney(totals.profit)} · {totals.total ? Math.round((totals.profit / totals.total) * 100) : 0}%</span>
            </div>
          )}

          <button type="button" className="btn primary lg block" style={{ marginTop: 14 }} disabled={!lines.length || problems.length > 0 || busy} onClick={() => void confirm()}>
            <Icon name="check" />{busy ? 'Registrando…' : 'Confirmar venta'}
          </button>
          <div className="row" style={{ marginTop: 8 }}>
            {!fromQuote && <button type="button" className="btn block sp" disabled={!lines.length || quoteProblems.length > 0 || busy} onClick={() => void saveQuote()} title="Atajo: F4"><Icon name="documentos" />Guardar presupuesto <kbd>F4</kbd></button>}
            <button type="button" className="btn ghost" disabled={!lines.length && !fromQuote} onClick={() => { update(() => []); setDiscount(0); setFromQuote(null) }}>Vaciar</button>
          </div>
          {problems.map((p) => <p key={p} className="hint" style={{ color: 'var(--bad)' }}>{p}. {quoteProblems.length === 0 ? 'Para vender, ajustá la cantidad; como presupuesto se puede guardar igual.' : 'Cargá el precio para seguir.'}</p>)}
          {low.length > 0 && problems.length === 0 && <p className="hint">{low.length === 1 ? `“${low[0]!.name}” va a quedar` : `${low.length} productos van a quedar`} bajo el mínimo: conviene pedir.</p>}
        </div>
      </div>

      {picking && <ClientPickModal onPick={pickClient} onClose={() => setPicking(false)} />}

      {limitAsk && (
        <Modal
          open onClose={() => setLimitAsk(null)} size="sm" title="Pasa el límite de crédito"
          footer={<><button className="btn" onClick={() => setLimitAsk(null)}>No vender</button><button className="btn primary" disabled={busy} onClick={() => void confirm(true)}>Vender igual</button></>}
        >
          <p>{client?.name} tiene un límite de <b>{formatMoney(toCents(limitAsk.limit))}</b> y con esta venta quedaría debiendo <b>{formatMoney(toCents(limitAsk.after))}</b>. ¿Querés venderle igual?</p>
          <p className="hint">Queda registrado en la auditoría.</p>
        </Modal>
      )}

      {done && <DoneModal sale={done} onClose={() => setDone(null)} />}
      {savedQuote && <QuoteModal id={savedQuote} justSaved onClose={() => setSavedQuote(null)} />}
    </div>
  )
}

const fromCents = (c: number) => c / 100

function DoneModal({ sale, onClose }: { sale: SaleResult; onClose: () => void }) {
  const { data: doc } = useSale(sale.id)
  const { data: biz } = useBusiness()
  const print = usePrint()
  const lowItems = sale.items.filter((i) => i.min_stock > 0 && i.stock_after <= i.min_stock)
  return (
    <Modal
      open onClose={onClose} size="lg" title="Venta registrada" sub={`Remito ${sale.number} · ${formatMoney(toCents(sale.total))}`}
      footer={<>
        <button className="btn" disabled={!doc} onClick={() => doc && print(<RemitoPaper sale={doc} biz={biz} />)}><Icon name="print" />Imprimir remito</button>
        <button className="btn primary" onClick={onClose} data-autofocus><Icon name="plus" />Nueva venta</button>
      </>}
    >
      <div className="okbar"><Icon name="check" /><span>Remito {sale.number} listo · stock actualizado{doc?.payment_type === 'cuenta' ? ' · sumado a la cuenta corriente' : doc?.payment_method ? ` · cobrado en ${METHOD_LABEL[doc.payment_method].toLowerCase()}` : ''}</span></div>
      {lowItems.length > 0 && <div className="callout warn" style={{ marginBottom: 12 }}><Icon name="alert" /><div><b>Quedaron bajo el mínimo:</b> {lowItems.map((i) => `${i.name} (${i.stock_after})`).join(', ')}</div></div>}
      {doc ? <RemitoPaper sale={doc} biz={biz} /> : <div className="empty">Cargando remito…</div>}
    </Modal>
  )
}
