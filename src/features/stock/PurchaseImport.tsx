import { decodeCsv, parseCsv } from '@/domain/csv'
import type { Cell } from '@/domain/import-products'
import { buildPurchaseRows, detectPurchaseColumns, mergeByProduct, resolvePurchase, type Resolved } from '@/domain/purchase-import'
import type { Cents } from '@/lib/money'
import { formatMoney } from '@/lib/money'
import { Icon } from '@/ui/icons'
import { Modal } from '@/ui/Modal'
import { matchPurchaseCodes, type PurchaseMatch } from './api'

export interface ImportedLine { product: PurchaseMatch; qty: number; cost: Cents | null }
export interface PurchaseReport { file: string; loaded: number; units: number; problems: Resolved[] }

/** Lee la planilla de compras, reconoce los productos y devuelve los renglones listos para el ingreso. */
export async function readPurchaseFile(file: File): Promise<{ lines: ImportedLine[]; report: PurchaseReport }> {
  const isCsv = /\.(csv|txt)$/i.test(file.name)
  if (!isCsv && !/\.xlsx$/i.test(file.name)) throw new Error('Leemos archivos .xlsx o .csv. Si es .xls, abrilo en Excel y guardalo como “Libro de Excel (.xlsx)”.')
  let rows: Cell[][]
  if (isCsv) rows = parseCsv(decodeCsv(await file.arrayBuffer()))
  else {
    const { readSheet } = await import('read-excel-file/browser')
    rows = (await readSheet(file)) as Cell[][]
  }
  const cols = detectPurchaseColumns(rows)
  if (!cols) throw new Error('No encontramos las columnas. La planilla tiene que tener títulos de “Código” (o “Código de barras”) y “Cantidad”; el “Costo” o “Precio unitario” es opcional.')
  const parsed = buildPurchaseRows(rows, cols)
  if (!parsed.length) throw new Error('La planilla no tiene renglones de productos.')
  const hits = await matchPurchaseCodes([...new Set(parsed.flatMap((r) => r.codes))])
  const resolved = resolvePurchase(parsed, hits)
  const byId = new Map(hits.map((h) => [h.id, h]))
  const merged = mergeByProduct(resolved.flatMap((r) => (r.kind === 'ok' ? [{ productId: r.productId, qty: r.row.qty, cost: r.row.cost }] : [])))
  const lines = merged.map((m) => ({ product: byId.get(m.productId)!, qty: m.qty, cost: m.cost }))
  return {
    lines,
    report: { file: file.name, loaded: lines.length, units: lines.reduce((n, l) => n + l.qty, 0), problems: resolved.filter((r) => r.kind !== 'ok') },
  }
}

const WHY: Record<Exclude<Resolved['kind'], 'ok'>, string> = {
  missing: 'No está cargado en el sistema',
  ambiguous: 'El código coincide con varios productos',
  error: '',
}

/** Resumen de la importación: lo que entró a la lista y los renglones que hay que resolver a mano. */
export function PurchaseReportModal({ report, onClose }: { report: PurchaseReport; onClose: () => void }) {
  const p = report.problems
  return (
    <Modal open onClose={onClose} size="lg" title="Planilla de compras leída" sub={report.file}
      footer={<button className="btn primary" onClick={onClose}>Revisar el ingreso</button>}>
      <div className="okbar"><Icon name="check" /><span>{report.loaded} {report.loaded === 1 ? 'producto' : 'productos'} ({report.units.toLocaleString('es-AR')} unidades) se sumaron a la lista. Revisá cantidades y costos antes de confirmar.</span></div>
      {p.length > 0 && (
        <>
          <p className="muted" style={{ margin: '14px 0 8px', fontSize: 13 }}>
            {p.length} {p.length === 1 ? 'renglón no se pudo cargar' : 'renglones no se pudieron cargar'}. Escanealos o cargá el producto y volvé a importar.
          </p>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>Fila</th><th>Código</th><th>Descripción</th><th className="r">Cant.</th><th>Motivo</th></tr></thead>
              <tbody>
                {p.map((r) => (
                  <tr key={r.row.line}>
                    <td className="num muted">{r.row.line}</td>
                    <td><span className="tag">{r.row.codes.join(' · ') || '—'}</span></td>
                    <td>{r.row.name ?? <span className="muted">—</span>}</td>
                    <td className="r num">{r.row.qty || '—'}</td>
                    <td><span className={`badge ${r.kind === 'missing' ? 'b-low' : 'b-out'}`}>{r.kind === 'error' ? r.row.error : WHY[r.kind as 'missing' | 'ambiguous']}</span>{r.row.cost !== null && <span className="psub">costo {formatMoney(r.row.cost, { decimals: 2 })}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Modal>
  )
}
