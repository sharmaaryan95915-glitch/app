import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Activity,
  CircleCheck,
  CirclePause,
  ExternalLink,
  FlaskConical,
  KeyRound,
  Lock,
  MessageSquare,
  Plug,
  Power,
  RotateCcw,
  ShieldCheck,
  TriangleExclamationPoint,
  type LucideIcon,
} from 'lucide-react'
import { useState } from 'react'

import {
  Badge,
  Button,
  Card,
  ErrorBanner,
  Field,
  Input,
  Loading,
  Notice,
  PageHeader,
  Select,
  Switch,
  Table,
  Td,
  Th,
  Time,
} from '../components/ui'
import { api, errorText } from '../lib/api'
import { toast } from '../lib/toast'
import type { Tone } from '../lib/labels'

/* ------------------------------------------------------------------ types */
interface FieldDef {
  name: string
  label: string
  hint: string
  required: boolean
  secret: boolean
  kind: 'text' | 'number' | 'url' | 'select'
  options: string[]
  placeholder: string
}
interface ProviderDef {
  key: string
  label: string
  docs: string
  fields: FieldDef[]
}
type Health = 'live' | 'off' | 'paused' | 'unconfigured'
interface ServiceState {
  provider: string
  enabled: boolean
  sandbox: boolean
  config: Record<string, string | number>
  secrets_set: string[]
  missing: string[]
  health: Health
  from_env: boolean
  auto_disabled: boolean
  auto_disabled_at: string | null
  consecutive_failures: number
  calls_ok: number
  calls_failed: number
  last_ok_at: string | null
  last_error_at: string | null
  last_error: string | null
  last_test_at: string | null
  last_test_ok: boolean | null
  updated_by: string | null
  updated_at: string | null
}
interface Service {
  key: string
  label: string
  group: 'messaging' | 'verification'
  purpose: string
  when_off: string
  optional: boolean
  test_hint: string
  providers: ProviderDef[]
  state: ServiceState
}
interface Payload {
  categories: Service[]
  editable: boolean
  secrets_key_set: boolean
  breaker: { threshold: number; cooldown_minutes: number }
}
interface CallRow {
  id: number
  provider: string
  operation: string
  ok: boolean
  status_code: number | null
  latency_ms: number | null
  error: string | null
  customer_id: string | null
  at: string
}

const HEALTH: Record<Health, { label: string; tone: Tone; icon: LucideIcon }> = {
  live: { label: 'Live', tone: 'good', icon: CircleCheck },
  off: { label: 'Off', tone: 'neutral', icon: Power },
  paused: { label: 'Paused by failures', tone: 'critical', icon: CirclePause },
  unconfigured: { label: 'Needs keys', tone: 'warn', icon: KeyRound },
}

/* ------------------------------------------------------------------ page */
export default function IntegrationsPage() {
  const q = useQuery({ queryKey: ['integrations'], queryFn: () => api.get<Payload>('/integrations') })
  const header = (
    <PageHeader
      title="Integrations"
      subtitle="Every outside service the app uses, and a switch for each. Turning one off never stops a customer: the journey carries on without it, so a vendor having a bad day costs you a feature, not a loan."
    />
  )
  if (q.isPending)
    return (
      <>
        {header}
        <Loading />
      </>
    )
  if (q.isError)
    return (
      <>
        {header}
        <ErrorBanner error={q.error} onRetry={() => void q.refetch()} />
      </>
    )

  const { categories, editable, secrets_key_set, breaker } = q.data
  const groups: { key: Service['group']; title: string; blurb: string; icon: LucideIcon }[] = [
    { key: 'messaging', title: 'Messages', blurb: 'How we reach a customer. If one is off the others take over.', icon: MessageSquare },
    { key: 'verification', title: 'Verification', blurb: 'Checks that fill the form in for the customer and tell lenders the details are real.', icon: ShieldCheck },
  ]
  return (
    <>
      {header}
      {!editable ? (
        <Notice tone="neutral" icon={Lock} className="mb-5">
          Read only: your role can see which services are connected, but not change them or see their keys.
        </Notice>
      ) : null}
      {!secrets_key_set ? (
        <Notice tone="warn" icon={KeyRound} className="mb-5">
          <b>SECRETS_KEY is not set on the API.</b> Keys you save here are encrypted with a value derived from
          JWT_SECRET instead, so changing JWT_SECRET would make every saved key unreadable. Set SECRETS_KEY before
          you put real credentials in.
        </Notice>
      ) : null}
      <Notice tone="info" icon={Activity} className="mb-6">
        A service that fails {breaker.threshold} times in a row pauses itself and tries again after{' '}
        {breaker.cooldown_minutes} minutes, so one dead vendor does not make every customer wait for a timeout.
        You can also pause one yourself with its switch — do that the moment a provider tells you they are down.
      </Notice>

      {groups.map((g) => (
        <section key={g.key} className="mb-8">
          <h2 className="mb-1 flex items-center gap-2 font-brand text-[19px] font-bold text-ink">
            <g.icon size={18} aria-hidden /> {g.title}
          </h2>
          <p className="mb-4 text-[13.5px] text-muted">{g.blurb}</p>
          <div className="grid items-start gap-5 xl:grid-cols-2">
            {categories.filter((c) => c.group === g.key).map((c) => (
              <ServiceCard key={c.key} service={c} editable={editable} />
            ))}
          </div>
        </section>
      ))}
    </>
  )
}

/* ------------------------------------------------------------------ one service */
function ServiceCard({ service, editable }: { service: Service; editable: boolean }) {
  const qc = useQueryClient()
  const s = service.state
  const [provider, setProvider] = useState(s.provider)
  const [values, setValues] = useState<Record<string, string>>({})
  const [showLog, setShowLog] = useState(false)
  const [test, setTest] = useState({ to: '', value: '', ifsc: '', name: '' })
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)

  const def = service.providers.find((p) => p.key === provider)
  const connected = provider !== 'console'
  const refresh = () => qc.invalidateQueries({ queryKey: ['integrations'] })

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.put<{ state: ServiceState }>(`/integrations/${service.key}`, body),
    onSuccess: () => {
      setValues({})
      toast(`${service.label} saved`)
      void refresh()
    },
    onError: (e) => toast(errorText(e), 'critical'),
  })
  const runTest = useMutation({
    mutationFn: () => api.post<{ ok: boolean; message: string }>(`/integrations/${service.key}/test`, test),
    onSuccess: (r) => {
      setResult(r)
      void refresh()
    },
    onError: (e) => setResult({ ok: false, message: errorText(e) }),
  })
  const resume = useMutation({
    mutationFn: () => api.post(`/integrations/${service.key}/resume`),
    onSuccess: () => {
      toast(`${service.label} is live again`)
      void refresh()
    },
    onError: (e) => toast(errorText(e), 'critical'),
  })

  const health = HEALTH[s.health]
  const dirty = provider !== s.provider || Object.values(values).some((v) => v.trim() !== '')
  const submit = () => {
    const config: Record<string, string> = {}
    for (const [k, v] of Object.entries(values)) if (v.trim() !== '') config[k] = v.trim()
    save.mutate({ provider, config })
  }

  return (
    <Card className="flex flex-col">
      <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-brand text-[17px] font-bold text-ink">{service.label}</h3>
            <Badge tone={health.tone} dot>
              {health.label}
            </Badge>
            {!service.optional && s.health !== 'live' ? <Badge tone="warn">Recommended</Badge> : null}
          </div>
          <p className="mt-1 max-w-prose text-[13.5px] text-muted">{service.purpose}</p>
        </div>
        <div className="shrink-0">
          <Switch
            checked={s.enabled && connected}
            disabled={!editable || !connected}
            label={s.enabled && connected ? 'On' : 'Off'}
            onChange={(v) => save.mutate({ enabled: v })}
          />
        </div>
      </div>

      <div className="flex flex-col gap-4 px-5 py-4">
        <Notice tone={s.health === 'live' ? 'neutral' : 'info'} icon={Power}>
          <b>While this is off:</b> {service.when_off}
        </Notice>

        {s.auto_disabled ? (
          <Notice tone="critical" icon={TriangleExclamationPoint}>
            Paused after {s.consecutive_failures} failures in a row
            {s.last_error ? ` — last error: ${s.last_error}` : ''}.{' '}
            {editable ? (
              <Button size="sm" variant="secondary" icon={RotateCcw} className="mt-2" loading={resume.isPending} onClick={() => resume.mutate()}>
                Try again now
              </Button>
            ) : null}
          </Notice>
        ) : null}

        {s.from_env ? (
          <Notice tone="info" icon={Plug}>
            Configured from the API's environment variables. Saving here moves it into the console, where it can be
            switched off without a deploy.
          </Notice>
        ) : null}

        <Field label="Provider" htmlFor={`${service.key}-provider`}>
          <Select
            id={`${service.key}-provider`}
            value={provider}
            disabled={!editable}
            onChange={(e) => {
              setProvider(e.target.value)
              setValues({})
            }}
            options={service.providers.map((p) => ({ value: p.key, label: p.label }))}
          />
        </Field>

        {def && def.fields.length > 0 ? (
          <fieldset disabled={!editable} className="grid gap-3 sm:grid-cols-2">
            {def.fields.map((f) => {
              const isSet = s.secrets_set.includes(f.name)
              const saved = s.config[f.name]
              return (
                <Field
                  key={f.name}
                  label={f.label}
                  htmlFor={`${service.key}-${f.name}`}
                  optional={!f.required}
                  hint={
                    f.secret
                      ? isSet
                        ? 'Saved. Type a new value to replace it — it is never shown again.'
                        : f.hint || 'Stored encrypted; never shown again after you save.'
                      : f.hint
                  }
                >
                  <Input
                    id={`${service.key}-${f.name}`}
                    type={f.secret ? 'password' : f.kind === 'number' ? 'number' : 'text'}
                    autoComplete={f.secret ? 'new-password' : 'off'}
                    placeholder={f.secret ? (isSet ? '••••••••  (saved)' : f.placeholder || 'Paste the key') : f.placeholder || (saved != null ? String(saved) : '')}
                    value={values[f.name] ?? (f.secret ? '' : saved != null ? String(saved) : '')}
                    onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
                  />
                </Field>
              )
            })}
          </fieldset>
        ) : null}

        {s.missing.length > 0 && connected ? (
          <Notice tone="warn" icon={KeyRound}>
            Still needed before this can be switched on: {s.missing.join(', ')}.
          </Notice>
        ) : null}

        {editable ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" loading={save.isPending} disabled={!dirty} onClick={submit}>
              Save
            </Button>
            {def?.docs ? (
              <a className="inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-ink hover:underline" href={def.docs} target="_blank" rel="noreferrer noopener">
                <ExternalLink size={14} aria-hidden /> {def.label} docs
              </a>
            ) : null}
            <span className="ml-auto text-[12.5px] text-faint">
              {s.updated_by ? (
                <>
                  Last changed by {s.updated_by} <Time iso={s.updated_at} relative />
                </>
              ) : null}
            </span>
          </div>
        ) : null}
      </div>

      {connected && editable ? (
        <div className="border-t border-line bg-[#fafbfd] px-5 py-4">
          <h4 className="flex items-center gap-2 text-[13px] font-bold tracking-wide text-muted uppercase">
            <FlaskConical size={15} aria-hidden /> Test it
          </h4>
          <p className="mt-1 text-[13px] text-muted">
            {service.test_hint} This makes one real call and costs a vendor credit — which is the point: a test that
            cannot fail proves nothing.
          </p>
          <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto]">
            <div className="grid gap-2 sm:grid-cols-2">
              {service.group === 'messaging' || service.key === 'bureau' ? (
                <Input aria-label="Send to" placeholder={service.key === 'email' ? 'name@example.com' : service.key === 'push' ? 'ExponentPushToken[…]' : '98765 43210'} value={test.to} onChange={(e) => setTest({ ...test, to: e.target.value })} />
              ) : null}
              {service.group === 'verification' ? (
                <Input aria-label="Value to check" placeholder={service.key === 'pan' ? 'ABCDE1234F' : service.key === 'aadhaar' ? '12 digits' : service.key === 'bureau' ? 'PAN (optional)' : 'Account number'} value={test.value} onChange={(e) => setTest({ ...test, value: e.target.value })} />
              ) : null}
              {service.key === 'bank_account' ? <Input aria-label="IFSC" placeholder="IFSC" value={test.ifsc} onChange={(e) => setTest({ ...test, ifsc: e.target.value })} /> : null}
              {service.key === 'bureau' || service.key === 'bank_account' ? <Input aria-label="Name" placeholder="Name on the record" value={test.name} onChange={(e) => setTest({ ...test, name: e.target.value })} /> : null}
            </div>
            <Button variant="secondary" icon={FlaskConical} loading={runTest.isPending} onClick={() => runTest.mutate()}>
              Run test
            </Button>
          </div>
          {result ? (
            <Notice tone={result.ok ? 'good' : 'critical'} icon={result.ok ? CircleCheck : TriangleExclamationPoint} className="mt-3">
              {result.message}
            </Notice>
          ) : null}
        </div>
      ) : null}

      <div className="mt-auto border-t border-line px-5 py-3">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[12.5px] text-muted">
          <span className="tnum">
            <b className="text-good">{s.calls_ok}</b> ok · <b className={s.calls_failed ? 'text-critical' : ''}>{s.calls_failed}</b> failed
          </span>
          {s.last_ok_at ? (
            <span>
              Last worked <Time iso={s.last_ok_at} relative />
            </span>
          ) : null}
          {s.last_test_at ? (
            <span>
              Last test {s.last_test_ok ? 'passed' : 'failed'} <Time iso={s.last_test_at} relative />
            </span>
          ) : null}
          <button type="button" className="ml-auto font-semibold text-ink hover:underline" onClick={() => setShowLog((v) => !v)}>
            {showLog ? 'Hide calls' : 'Recent calls'}
          </button>
        </div>
        {showLog ? <CallLog serviceKey={service.key} /> : null}
      </div>
    </Card>
  )
}

/* ------------------------------------------------------------------ call log */
function CallLog({ serviceKey }: { serviceKey: string }) {
  const q = useQuery({
    queryKey: ['integration-calls', serviceKey],
    queryFn: () => api.get<{ calls: CallRow[] }>(`/integrations/${serviceKey}/calls`, { limit: 25 }),
  })
  if (q.isPending) return <Loading label="Reading the call log…" />
  if (q.isError) return <ErrorBanner error={q.error} onRetry={() => void q.refetch()} />
  if (q.data.calls.length === 0) return <p className="py-3 text-[13px] text-muted">No calls yet.</p>
  return (
    <div className="mt-3 max-h-72 overflow-auto">
      <Table>
        <thead>
          <tr>
            <Th>When</Th>
            <Th>Operation</Th>
            <Th>Result</Th>
            <Th align="right">Took</Th>
          </tr>
        </thead>
        <tbody>
          {q.data.calls.map((c) => (
            <tr key={c.id}>
              <Td>
                <Time iso={c.at} relative />
              </Td>
              <Td>{c.operation}</Td>
              <Td>
                {c.ok ? (
                  <Badge tone="good">OK{c.status_code ? ` ${c.status_code}` : ''}</Badge>
                ) : (
                  <span className="flex flex-col gap-0.5">
                    <Badge tone="critical">Failed{c.status_code ? ` ${c.status_code}` : ''}</Badge>
                    {c.error ? <span className="text-[12px] text-muted">{c.error}</span> : null}
                  </span>
                )}
              </Td>
              <Td align="right" className="tnum">
                {c.latency_ms != null ? `${c.latency_ms} ms` : '—'}
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  )
}
