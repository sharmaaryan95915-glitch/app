import { Eye, EyeOff, Headset, LogIn, Mic, ShieldCheck } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'

import { Logo } from '../components/Layout'
import { Button, ErrorBanner, Field, Input } from '../components/ui'
import { useAuth } from '../lib/auth'

const DEMO = import.meta.env.DEV

export default function Login() {
  const { session, login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const from = (location.state as { from?: string } | null)?.from ?? '/'

  if (session) return <Navigate to={from} replace />

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await login(email.trim(), password)
      navigate(from, { replace: true })
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <div className="hidden bg-ink p-12 text-white lg:flex lg:flex-col">
        <Logo inverse />
        <div className="mt-auto max-w-lg">
          <h1 className="font-brand text-[40px] leading-[1.1] font-bold">Every loan journey across Bharat, in one place.</h1>
          <p className="mt-4 text-[16px] leading-relaxed text-white/75">
            See where customers get stuck, step into a Saathi voice chat when someone needs a person, answer queries and complaints, and keep lender links and rules up to date.
          </p>
          <ul className="mt-8 flex flex-col gap-3 text-[14.5px] text-white/85">
            <li className="flex items-center gap-3">
              <Mic size={18} className="text-saffron" aria-hidden /> Voice-first applications in 11 languages
            </li>
            <li className="flex items-center gap-3">
              <Headset size={18} className="text-saffron" aria-hidden /> Live takeover of Saathi conversations
            </li>
            <li className="flex items-center gap-3">
              <ShieldCheck size={18} className="text-saffron" aria-hidden /> Role-based access, masked numbers and a full audit trail
            </li>
          </ul>
        </div>
        <p className="mt-12 text-[13px] text-white/45">Built for Bharat · Think for India · Scale for Hindustan</p>
      </div>

      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <Logo />
          </div>
          <h2 className="font-brand text-[28px] font-bold text-ink">Staff sign in</h2>
          <p className="mt-1 text-[14px] text-muted">Use your Credit Paisa work email.</p>

          <form onSubmit={submit} className="mt-8 flex flex-col gap-4">
            {error ? <ErrorBanner error={error} /> : null}
            <Field label="Work email" htmlFor="email">
              <Input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@creditpaisa.in" autoFocus />
            </Field>
            <Field label="Password" htmlFor="password">
              <div className="relative">
                <Input id="password" type={show ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="pr-11" />
                <button
                  type="button"
                  onClick={() => setShow((v) => !v)}
                  aria-label={show ? 'Hide password' : 'Show password'}
                  className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-md p-1.5 text-muted hover:bg-page"
                >
                  {show ? <EyeOff size={17} aria-hidden /> : <Eye size={17} aria-hidden />}
                </button>
              </div>
            </Field>
            <Button type="submit" variant="ink" icon={LogIn} loading={busy} className="mt-2 h-11">
              Sign in
            </Button>
          </form>

          <p className="mt-6 text-[12.5px] leading-relaxed text-muted">
            Access is logged. Customer phone numbers and emails are masked unless your role allows them. Forgot your password? Ask a super admin to reset it.
          </p>

          {DEMO ? (
            <div className="mt-6 rounded-xl border border-dashed border-line-strong bg-white p-4 text-[12.5px] text-muted">
              <p className="font-semibold text-text">Development only: demo staff</p>
              <p className="mt-1">
                <code>admin@creditpaisa.example</code>, <code>ops@…</code>, <code>support@…</code>, <code>lenders@…</code>, <code>analyst@…</code> with password <code>Demo@12345</code>.
              </p>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
