import { describe, expect, it } from 'vitest'
import { describeAudit, type AuditRow } from './audit'

const row = (action: string, before: Record<string, unknown> | null, after: Record<string, unknown> | null, subject: string | null = 'Filtro de aceite'): AuditRow =>
  ({ id: 1, at: '2026-12-24T12:00:00Z', action, table_name: 'products', record_id: 'x', subject, before, after })

// formatMoney usa espacio no cortable entre $ y el número
const clean = (s: string) => s.replace(/ /g, ' ')

describe('historial de cambios', () => {
  it('cambio de precio y costo', () => {
    const d = describeAudit(row('price_change', { price: 1000, cost: 600 }, { price: 1200, cost: 650 }))
    expect(d.title).toBe('Cambio de precio · Filtro de aceite')
    expect(clean(d.detail)).toBe('precio $ 1.000 → $ 1.200 · costo $ 600 → $ 650')
  })
  it('ajuste de stock con motivo', () => {
    expect(describeAudit(row('stock_adjust', { stock: 4 }, { stock: 6, reason: 'Conteo' })).detail).toBe('stock 4 → 6 · Conteo')
  })
  it('límite de crédito: 0 es sin límite', () => {
    expect(clean(describeAudit(row('credit_limit_change', { credit_limit: 0 }, { credit_limit: 50000 }, 'Taller Juan')).detail)).toBe('sin límite → $ 50.000')
  })
  it('anulación de pago con motivo', () => {
    const d = describeAudit(row('payment_voided', null, { amount: 1000, reason: 'Duplicado' }, 'Recibo 0001-00000003'))
    expect(d.title).toBe('Recibo 0001-00000003 anulado')
    expect(clean(d.detail)).toBe('$ 1.000 · Duplicado')
  })
  it('datos del negocio: dice qué campos cambiaron', () => {
    const d = describeAudit(row('business_update', { name: 'A', phone: '1', settings: { debt_days: 30 } }, { name: 'B', phone: '1', settings: { debt_days: 45 } }, 'Datos del negocio'))
    expect(d.detail).toBe('cambió nombre, reglas')
  })
  it('rubros', () => {
    expect(describeAudit(row('category_rename', { name: 'Freno' }, { name: 'Frenos' }, 'Frenos')).detail).toBe('Freno → Frenos')
    expect(describeAudit(row('category_assign', null, { name: 'Frenos', products: 3 }, 'Frenos'))).toEqual({ title: 'Rubro Frenos', detail: '3 productos' })
    expect(describeAudit(row('category_delete', { name: 'Varios', products: 0 }, null)).detail).toBe('')
  })
  it('clientes: eliminar, archivar y restaurar', () => {
    expect(describeAudit(row('client_delete', { name: 'Taller Juan' }, null, 'Taller Juan'))).toEqual({ title: 'Cliente eliminado · Taller Juan', detail: 'no tenía historial' })
    expect(describeAudit(row('client_archive', { active: true }, { active: false }, 'Taller Juan')).title).toBe('Cliente archivado · Taller Juan')
    expect(describeAudit(row('client_restore', { active: false }, { active: true }, 'Taller Juan')).title).toBe('Cliente restaurado · Taller Juan')
  })
  it('acción desconocida no rompe', () => {
    expect(describeAudit(row('otra_cosa', null, null, null)).title).toBe('otra_cosa')
  })
})
