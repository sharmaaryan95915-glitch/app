import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, Bot, CircleCheck, Headset, Info, Lock, Megaphone, Plus, Scale, X, type LucideIcon } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router'

import { Button, Card, CardHeader, Checkbox, ErrorBanner, Field, IconButton, Input, Loading, Notice, PageHeader, Select, Switch, Textarea } from '../components/ui'
import { api, errorText } from '../lib/api'
import { durationLabel, hourLabel } from '../lib/format'
import { NOTIF_CHANNELS } from '../lib/labels'
import { toast } from '../lib/toast'
import type { NudgeSettings, Settings } from '../lib/types'

interface SettingsResponse {
  settings: Settings
  editable: boolean
  /** The server has Anthropic credentials, so Saathi can use Claude when the switch is on. */
  ai_available: boolean
}

const whole = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max

export default function SettingsPage() {
  const q = useQuery({ queryKey: ['settings'], queryFn: () => api.get<SettingsResponse>('/settings') })
  const { hash } = useLocation()
  const loaded = q.isSuccess
  useEffect(() => {
    // /settings#reminders (linked from Drop-offs): the cards render after the data loads, so scroll then.
    if (loaded && hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' })
  }, [loaded, hash])
  const header = (
    <PageHeader
      title="Settings"
      subtitle="Contact details customers see in the app, the grievance officer, the reminder schedule, Saathi and the in-app notice. Changes apply right away and are recorded in the audit log."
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
  const { settings: s, editable, ai_available } = q.data
  return (
    <>
      {header}
      {!editable ? (
        <Notice tone="neutral" icon={Lock} className="mb-5">
          Read only: your role can see these settings but not change them.
        </Notice>
      ) : null}
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <SettingCard k="support" title="Customer support" subtitle="Shown on the Help screen and in Saathi's answers" icon={Headset} value={s.support} editable={editable} check={(v) => (!v.phone.trim() || !v.email.includes('@') ? 'Add a helpline number and a valid email' : null)}>
          {(v, set) => (
            <>
              <div className="grid grid-cols-2 gap-4">
                <Field label="Helpline" htmlFor="sup-phone">
                  <Input id="sup-phone" value={v.phone} onChange={(e) => set({ phone: e.target.value })} inputMode="tel" />
                </Field>
                <Field label="WhatsApp" htmlFor="sup-wa">
                  <Input id="sup-wa" value={v.whatsapp} onChange={(e) => set({ whatsapp: e.target.value })} inputMode="tel" />
                </Field>
              </div>
              <Field label="Email" htmlFor="sup-email">
                <Input id="sup-email" type="email" value={v.email} onChange={(e) => set({ email: e.target.value })} />
              </Field>
              <Field label="Working hours" htmlFor="sup-hours">
                <Input id="sup-hours" value={v.hours} onChange={(e) => set({ hours: e.target.value })} placeholder="9 AM - 7 PM, Mon-Sat" />
              </Field>
            </>
          )}
        </SettingCard>

        <SettingCard
          k="grievance_officer"
          title="Grievance redressal officer"
          subtitle="RBI digital lending rules require these details in the app and on the website"
          icon={Scale}
          value={s.grievance_officer}
          editable={editable}
          check={(v) =>
            v.name.trim().length < 2 || !v.email.includes('@') || !v.phone.trim() || !v.address.trim()
              ? 'Name, phone, email and address are all required'
              : !whole(v.response_days, 1, 30)
                ? 'Resolve within 1 to 30 days'
                : null
          }
        >
          {(v, set) => (
            <>
              <Field label="Name and designation" htmlFor="gro-name">
                <Input id="gro-name" value={v.name} onChange={(e) => set({ name: e.target.value })} />
              </Field>
              <div className="grid grid-cols-2 gap-4">
                <Field label="Phone" htmlFor="gro-phone">
                  <Input id="gro-phone" value={v.phone} onChange={(e) => set({ phone: e.target.value })} inputMode="tel" />
                </Field>
                <Field label="Email" htmlFor="gro-email">
                  <Input id="gro-email" type="email" value={v.email} onChange={(e) => set({ email: e.target.value })} />
                </Field>
              </div>
              <Field label="Postal address" htmlFor="gro-address">
                <Textarea id="gro-address" value={v.address} onChange={(e) => set({ address: e.target.value })} className="min-h-16" />
              </Field>
              <Field label="Resolve complaints within (days)" htmlFor="gro-days" hint="Customers can approach the RBI Ombudsman if a complaint is not resolved within 30 days">
                <Input id="gro-days" type="number" min={1} max={30} value={v.response_days} onChange={(e) => set({ response_days: Number(e.target.value) })} className="w-32" />
              </Field>
            </>
          )}
        </SettingCard>

        <SettingCard
          k="nudges"
          id="reminders"
          className="xl:col-span-2"
          title="Reminders for unfinished applications"
          subtitle="Sent when a customer stops part-way, in their language, with a link back to the same step"
          icon={Bell}
          value={s.nudges}
          editable={editable}
          check={(v) =>
            v.channels.length === 0
              ? 'Pick at least one channel'
              : v.quiet_start_hour === v.quiet_end_hour
                ? 'Quiet hours need different start and end times'
                : !whole(v.offers_reminder_hours, 1, 720)
                  ? 'Unused offers: 1 to 720 hours'
                  : !whole(v.expire_after_days, 1, 365)
                    ? 'Close after 1 to 365 days'
                    : null
          }
        >
          {(v, set) => <ReminderFields v={v} set={set} />}
        </SettingCard>

        <SettingCard k="ai" title="Saathi AI assistant" subtitle="How Saathi understands what customers say or type" icon={Bot} value={s.ai} editable={editable}>
          {(v, set) => (
            <>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-[14px] font-medium">Use Claude for Saathi</p>
                  <p className="mt-0.5 text-[13px] text-muted">
                    On: Saathi understands free-form answers in 11 languages. Off: Saathi asks guided questions with the built-in rules engine. Applications keep
                    working either way, so you can switch off during an outage or to control cost.
                  </p>
                </div>
                <Switch checked={v.enabled} onChange={(on) => set({ enabled: on })} label="Use Claude for Saathi" />
              </div>
              {ai_available ? (
                <Notice tone={v.enabled ? 'good' : 'neutral'} icon={v.enabled ? CircleCheck : Info}>
                  {v.enabled ? 'Saathi is using Claude.' : 'Claude is set up on the server but switched off here: Saathi uses the rules engine.'}
                </Notice>
              ) : (
                <Notice tone="warn" icon={Info}>
                  Saathi is using the rules engine: the server has no Anthropic API key. Engineering can add one (see the backend README); this switch then takes effect.
                </Notice>
              )}
            </>
          )}
        </SettingCard>

        <SettingCard k="banner" title="Notice in the app" subtitle="A short message on the home screen, for example a holiday or outage notice" icon={Megaphone} value={s.banner} editable={editable} check={(v) => (v.enabled && !v.text.trim() ? 'Write the message before showing the notice' : null)}>
          {(v, set) => (
            <>
              <div className="flex items-center justify-between gap-4">
                <p className="text-[14px] font-medium">Show the notice</p>
                <Switch checked={v.enabled} onChange={(on) => set({ enabled: on })} label="Show the notice" disabled={!editable} />
              </div>
              <Field label="Message" htmlFor="banner-text" hint={`${v.text.length}/160. Keep it short and simple: many customers read in a second language.`}>
                <Textarea id="banner-text" value={v.text} maxLength={160} onChange={(e) => set({ text: e.target.value })} className="min-h-16" placeholder="e.g. Diwali holiday: lenders may take an extra day to disburse." />
              </Field>
            </>
          )}
        </SettingCard>
      </div>
    </>
  )
}

function SettingCard<T extends object>({
  k,
  title,
  subtitle,
  icon,
  value,
  editable,
  children,
  check,
  id,
  className,
}: {
  k: string
  title: string
  subtitle?: string
  icon: LucideIcon
  value: T
  editable: boolean
  children: (v: T, set: (patch: Partial<T>) => void) => ReactNode
  /** Returns why the draft can't be saved yet, shown beside the Save button. */
  check?: (v: T) => string | null
  id?: string
  className?: string
}) {
  const qc = useQueryClient()
  const [draft, setDraft] = useState<T>(value)
  const changed = JSON.stringify(draft) !== JSON.stringify(value)
  const problem = changed && check ? check(draft) : null
  const save = useMutation({
    mutationFn: () => api.put<{ settings: Settings }>(`/settings/${k}`, { value: draft }),
    onSuccess: (r) => {
      qc.setQueryData<SettingsResponse>(['settings'], (old) => (old ? { ...old, settings: r.settings } : old))
      setDraft(r.settings[k as keyof Settings] as T)
      toast(`${title} saved`)
    },
    onError: (e) => toast(errorText(e), 'critical'),
  })
  return (
    <Card className={className}>
      <div id={id} className="scroll-mt-20">
        <CardHeader icon={icon} title={title} subtitle={subtitle} />
      </div>
      <fieldset disabled={!editable} className="flex min-w-0 flex-col gap-4 border-t border-line px-5 py-5">
        {children(draft, (patch) => setDraft((d) => ({ ...d, ...patch })))}
      </fieldset>
      {editable ? (
        <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">
          {problem ? <p className="mr-auto text-[12.5px] text-critical">{problem}</p> : null}
          {changed ? (
            <Button size="sm" variant="ghost" onClick={() => setDraft(value)}>
              Undo changes
            </Button>
          ) : null}
          <Button size="sm" variant="ink" disabled={!changed || Boolean(problem)} loading={save.isPending} onClick={() => save.mutate()}>
            Save
          </Button>
        </div>
      ) : null}
    </Card>
  )
}

const HOURS = Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: hourLabel(h) }))
// 5 min .. 14 days. A value saved outside this list (e.g. by the API) still shows as its own option.
const DELAY_PRESETS = [5, 10, 15, 30, 60, 120, 180, 360, 720, 1440, 2880, 4320, 7200, 10080, 14400, 20160]

function delayOptions(current: number) {
  const values = DELAY_PRESETS.includes(current) ? DELAY_PRESETS : [...DELAY_PRESETS, current].sort((a, b) => a - b)
  return values.map((m) => ({ value: String(m), label: durationLabel(m) }))
}

function ReminderFields({ v, set }: { v: NudgeSettings; set: (patch: Partial<NudgeSettings>) => void }) {
  const delays = v.delays_minutes
  const setDelay = (i: number, minutes: number) => set({ delays_minutes: delays.map((d, j) => (j === i ? minutes : d)) })
  const unordered = delays.some((d, i) => i > 0 && d <= delays[i - 1])
  const nextDelay = DELAY_PRESETS.find((m) => m > (delays[delays.length - 1] ?? 0)) ?? (delays[delays.length - 1] ?? 1440) * 2
  return (
    <div className="grid gap-x-10 gap-y-5 lg:grid-cols-2">
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-[14px] font-medium">Send reminders automatically</p>
            <p className="text-[12.5px] text-muted">Staff can still send one by hand from an application</p>
          </div>
          <Switch checked={v.enabled} onChange={(on) => set({ enabled: on })} label="Send reminders automatically" />
        </div>
        <div>
          <p className="text-[13px] font-semibold">Remind when the customer has been away for</p>
          <p className="mb-2 text-[12.5px] text-muted">Each reminder waits for the one before it. Up to 5.</p>
          <ol className="flex flex-col gap-2">
            {delays.map((m, i) => (
              <li key={i} className="flex items-center gap-2">
                <span className="w-24 text-[13px] text-muted">Reminder {i + 1}</span>
                <Select aria-label={`Reminder ${i + 1}: send after`} value={String(m)} onChange={(e) => setDelay(i, Number(e.target.value))} options={delayOptions(m)} className="w-40" />
                {delays.length > 1 ? (
                  <IconButton icon={X} label={`Remove reminder ${i + 1}`} onClick={() => set({ delays_minutes: delays.filter((_, j) => j !== i) })} />
                ) : null}
              </li>
            ))}
          </ol>
          {delays.length < 5 ? (
            <Button size="sm" variant="ghost" icon={Plus} className="mt-2" onClick={() => set({ delays_minutes: [...delays, nextDelay] })}>
              Add a reminder
            </Button>
          ) : null}
          {unordered ? <p className="mt-1 text-[12.5px] text-muted">Saved in order, shortest wait first.</p> : null}
        </div>
      </div>
      <div className="flex flex-col gap-4">
        <div>
          <p className="mb-2 text-[13px] font-semibold">Send by</p>
          <div className="grid grid-cols-2 gap-2">
            {Object.entries(NOTIF_CHANNELS).map(([ch, label]) => (
              <Checkbox
                key={ch}
                label={label}
                checked={v.channels.includes(ch)}
                onChange={(on) => set({ channels: on ? [...v.channels, ch] : v.channels.filter((c) => c !== ch) })}
              />
            ))}
          </div>
          <p className="mt-1.5 text-[12.5px] text-muted">Only channels the customer verified are used. WhatsApp needs their opt-in.</p>
        </div>
        <div>
          <p className="mb-2 text-[13px] font-semibold">Quiet hours (IST): no reminders between</p>
          <div className="flex items-center gap-2">
            <Select aria-label="Quiet hours start" value={String(v.quiet_start_hour)} onChange={(e) => set({ quiet_start_hour: Number(e.target.value) })} options={HOURS} className="w-32" />
            <span className="text-[13px] text-muted">and</span>
            <Select aria-label="Quiet hours end" value={String(v.quiet_end_hour)} onChange={(e) => set({ quiet_end_hour: Number(e.target.value) })} options={HOURS} className="w-32" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Remind about unused offers after (hours)" htmlFor="n-offers">
            <Input id="n-offers" type="number" min={1} max={720} value={v.offers_reminder_hours} onChange={(e) => set({ offers_reminder_hours: Number(e.target.value) })} />
          </Field>
          <Field label="Close unfinished applications after (days)" htmlFor="n-expire">
            <Input id="n-expire" type="number" min={1} max={365} value={v.expire_after_days} onChange={(e) => set({ expire_after_days: Number(e.target.value) })} />
          </Field>
        </div>
      </div>
    </div>
  )
}
