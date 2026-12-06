import { useState, type FormEvent } from 'react'
import { friendlyError } from '@/lib/errors'
import { supabase, supabaseConfigured } from '@/lib/supabase'

export function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    if (error) setError(friendlyError(error))
    setBusy(false)
  }

  return (
    <div className="login">
      <form className="card" onSubmit={submit}>
        <div className="mark" aria-hidden="true">M</div>
        <h1>Sistema Mastrocola</h1>
        <p className="muted">Entrá con tu email y contraseña.</p>
        {!supabaseConfigured && (
          <div className="callout warn" style={{ marginTop: 14 }}>
            <div><b>Falta la configuración.</b> Copiá <code>.env.example</code> a <code>.env.local</code> y completá los datos de Supabase.</div>
          </div>
        )}
        <label className="f" htmlFor="email" style={{ marginTop: 18 }}>Email</label>
        <input id="email" className="input" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
        <label className="f" htmlFor="password">Contraseña</label>
        <input id="password" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        {error && <p className="err" role="alert">{error}</p>}
        <button className="btn primary lg block" style={{ marginTop: 18 }} disabled={busy || !supabaseConfigured}>
          {busy ? 'Entrando…' : 'Entrar'}
        </button>
      </form>
    </div>
  )
}
