/**
 * Corre supabase/tests/*.test.sql contra la base de desarrollo.
 * Cada archivo es un bloque DO que termina en `raise exception 'TESTS_OK ...'`:
 * ese "error" es el éxito (y deshace los datos). Cualquier otro error es una falla.
 *
 *   SUPABASE_DB_URL=postgresql://postgres:***@db.<ref>.supabase.co:5432/postgres npm run test:sql [filtro]
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import pg from 'pg'

const url = process.env.SUPABASE_DB_URL
if (!url) {
  console.error('Falta SUPABASE_DB_URL (Supabase → Project Settings → Database → Connection string).')
  process.exit(2)
}

const dir = join(import.meta.dirname, '..', 'supabase', 'tests')
const filter = process.argv[2]
const files = readdirSync(dir).filter((f) => f.endsWith('.test.sql') && (!filter || f.includes(filter))).sort()

const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } })
await client.connect()
let failed = 0
for (const f of files) {
  try {
    await client.query(readFileSync(join(dir, f), 'utf8'))
    console.log(`✗ ${f}: terminó sin TESTS_OK`)
    failed++
  } catch (e) {
    const msg = (e as Error).message
    if (msg.startsWith('TESTS_OK')) console.log(`✓ ${f}`)
    else { console.log(`✗ ${f}: ${msg}`); failed++ }
  }
}
await client.end()
console.log(failed ? `\n${failed} archivo(s) con fallas` : `\n${files.length} archivo(s) OK`)
process.exit(failed ? 1 : 0)
