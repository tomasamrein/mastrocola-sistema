import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Page } from '@playwright/test'

export const EMAIL = process.env.E2E_EMAIL ?? ''
export const PASSWORD = process.env.E2E_PASSWORD ?? ''
const URL = process.env.VITE_SUPABASE_URL ?? ''
const KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.VITE_SUPABASE_ANON_KEY ?? ''

export async function login(page: Page) {
  await page.goto('/')
  await page.getByLabel('Email').fill(EMAIL)
  await page.getByLabel('Contraseña').fill(PASSWORD)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await page.getByRole('link', { name: 'Stock' }).first().waitFor()
}

/** Cliente de Supabase con la sesión del usuario de prueba, para armar y limpiar datos. */
export async function api(): Promise<SupabaseClient> {
  const sb = createClient(URL, KEY, { auth: { persistSession: false } })
  const { error } = await sb.auth.signInWithPassword({ email: EMAIL, password: PASSWORD })
  if (error) throw new Error(`No pude entrar con el usuario de prueba: ${error.message}`)
  return sb
}

/** EAN-13 único para no chocar con productos reales. */
export const fakeEan = () => `99${Date.now().toString().slice(-8)}${Math.floor(Math.random() * 100).toString().padStart(2, '0')}`

export async function createProduct(sb: SupabaseClient, name: string, ean: string) {
  const { data, error } = await sb.rpc('upsert_product', { p_id: null, p_data: { name, ean, min_stock: 1, cost: 0, price: 0, shelf: null } })
  if (error) throw new Error(error.message)
  return (data as { id: string }).id
}

export async function stockOf(sb: SupabaseClient, id: string): Promise<number> {
  const { data, error } = await sb.from('products').select('stock').eq('id', id).single()
  if (error) throw new Error(error.message)
  return (data as { stock: number }).stock
}

/** Sin historial se borra; con historial se archiva (el libro nunca se borra). */
export async function cleanup(sb: SupabaseClient, ids: string[]) {
  if (ids.length) {
    const { error } = await sb.rpc('delete_products', { p_ids: ids })
    if (error) throw new Error(`No pude limpiar los productos de prueba: ${error.message}`)
  }
  await sb.auth.signOut()
}
