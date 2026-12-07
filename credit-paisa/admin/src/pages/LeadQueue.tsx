import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarClock, CheckCircle2, ExternalLink, PhoneCall, PhoneOff, Radio, StickyNote, Users } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { Badge, Button, ButtonLink, Card, CardHeader, EmptyState, ErrorBanner, Field, Input, KeyValues, Loading, Meter, PageHeader, Segmented, StatusBadge, Textarea, Time } from '../components/ui'
import { api, errorText } from '../lib/api'
import { useAuth } from '../lib/auth'
import { cn } from '../lib/cn'
import { dateTime, inr, relTime } from '../lib/format'
import { languageLabel, leadDisposition, leadPriority, leadSource, leadStatus } from '../lib/labels'
import { toast } from '../lib/toast'
import type { Lead, LeadActivity, LeadQueue as Queue } from '../lib/types'

const AVAILABILITY_OPTIONS = [
  { value: 'available' as const, label: 'Available' },
  { value: 'busy' as const, label: 'On a call' },
  { value: 'break' as const, label: 'Break' },
  { value: 'offline' as const, label: 'Offline' },
]

/**
 * The tele-sales desk: one screen an executive works all day.
 *
 * Nothing is picked from a shared pool — the engine hands leads out by availability,
 * language and how much each person is already holding (backend services/leads.py). What this
 * screen owes them is the next number to dial, everything known about that customer, and one
 * honest place to say what happened on the call.
 */
export default function LeadQueuePage() {
  const qc = useQueryClient()
  const { session } = useAuth()
  const [selected, setSelected] = useState<string | null>(null)
  const q = useQuery({ queryKey: ['leads', 'queue'], queryFn: () => api.get<Queue>('/leads/queue'), refetchInterval: 30_000 })

  const setAvailability = useMutation({
    mutationFn: (availability: string) => api.put<{ availability: string }>('/leads/availability', { availability }),
    onSuccess: (res) => {
      toast(res.availability === 'available' ? 'You are on — leads will come to you' : 'New leads paused')
      qc.invalidateQueries({ queryKey: ['leads'] })
    },
    onError: (e) => toast(errorText(e), 'critical'),
  })

  const queue = q.data
  const list = [...(queue?.now ?? []), ...(queue?.later ?? [])]
  // The lead on screen: whatever was picked, or the top of the queue once that one is gone.
  const activeId = (selected && list.some((l) => l.id === selected) ? selected : list[0]?.id) ?? null

  if (q.isLoading) return <Loading />
  if (q.error) return <ErrorBanner error={q.error} onRetry={() => q.refetch()} />
  if (!queue) return null

  const today = queue.today
  return (
    <>
      <PageHeader
        title="My calls"
        subtitle={`${session?.staff.name ?? ''} · leads come to you automatically while you are available`}
        actions={
          <Segmented
            label="Availability"
            value={queue.availability as 'available'}
            onChange={(v) => setAvailability.mutate(v)}
            options={AVAILABILITY_OPTIONS}
          />
        }
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-4">
        <Tile label="To call now" value={queue.now.length} icon={PhoneCall} tone="accent" />
        <Tile label="Not called yet" value={`${today.uncontacted} / ${queue.caps.max_uncontacted}`} icon={Users} tone={today.uncontacted >= queue.caps.max_uncontacted ? 'critical' : 'neutral'} />
        <Tile label="Called today" value={today.called} icon={Radio} />
        <Tile label="Finished today" value={today.converted} icon={CheckCircle2} tone="good" />
      </div>

      {today.uncontacted >= queue.caps.max_uncontacted ? (
        <Card className="mb-5 border-warn-soft bg-warn-soft p-4 text-[13.5px]">
          You are holding {today.uncontacted} leads you have not called. No new ones will come until you work through
          these — that cap is there so leads do not go cold in one person's queue.
        </Card>
      ) : null}

      {!list.length ? (
        <EmptyState icon={PhoneOff} title="Nothing to call right now">
          {queue.availability === 'available'
            ? 'New leads will appear here on their own as customers drop off. Keep this page open.'
            : 'You are not marked available, so no new leads are coming. Switch to Available when you are ready.'}
        </EmptyState>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[360px_minmax(0,1fr)]">
          <Card className="overflow-hidden">
            <CardHeader title="Your queue" subtitle={`${queue.now.length} due now · ${queue.later.length} scheduled later`} />
            <ul className="max-h-[70vh] overflow-y-auto border-t border-line">
              {list.map((lead) => (
                <li key={lead.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(lead.id)}
                    className={cn(
                      'flex w-full flex-col gap-1 border-b border-line px-4 py-3 text-left hover:bg-page',
                      activeId === lead.id && 'bg-brand-soft',
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{lead.name ?? 'Name not given'}</span>
                      <StatusBadge value={leadPriority(lead.priority)} />
                    </span>
                    <span className="flex flex-wrap items-center gap-x-2 text-[12.5px] text-muted">
                      <span>{lead.city ?? '—'}</span>·<span>{languageLabel(lead.language)}</span>·
                      <span className="tnum">{inr(lead.loan_amount)}</span>
                    </span>
                    <span className="flex items-center gap-2 text-[12px] text-muted">
                      <StatusBadge value={leadStatus(lead.status)} />
                      {lead.callback_at ? <span>Call back {relTime(lead.callback_at)}</span> : <span>{lead.progress_pct}% done</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
          {activeId ? <LeadWorkspace key={activeId} leadId={activeId} dispositions={queue.dispositions} /> : null}
        </div>
      )}
    </>
  )
}

function Tile({ label, value, icon: Icon, tone = 'neutral' }: { label: string; value: string | number; icon: typeof PhoneCall; tone?: 'neutral' | 'accent' | 'good' | 'critical' }) {
  const colour = tone === 'accent' ? 'text-accent-dark' : tone === 'good' ? 'text-brand-dark' : tone === 'critical' ? 'text-critical' : 'text-ink'
  return (
    <Card className="flex items-center gap-3 p-4">
      <Icon size={20} className={colour} aria-hidden />
      <div>
        <p className={cn('tnum text-[20px] leading-tight font-bold', colour)}>{value}</p>
        <p className="text-[12.5px] text-muted">{label}</p>
      </div>
    </Card>
  )
}

interface Detail {
  lead: Lead
  activities: LeadActivity[]
  application: { id: string; ref_no: string; status: string; current_step: string; progress_pct: number; data: Record<string, unknown>; eligible_count: number; best_offer_amount: number | null; last_activity_at: string | null } | null
  customer: { id: string; name: string | null; language: string; phone: string | null } | null
}

/** Everything known about the person you are about to ring, and the form to log the call. */
function LeadWorkspace({ leadId, dispositions }: { leadId: string; dispositions: Queue['dispositions'] }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['lead', leadId], queryFn: () => api.get<Detail>(`/leads/${leadId}`) })
  // Keyed on the lead by the parent, so switching leads starts this form clean.
  const [disposition, setDisposition] = useState('')
  const [notes, setNotes] = useState('')
  const [callbackAt, setCallbackAt] = useState('')

  const log = useMutation({
    mutationFn: () =>
      api.post(`/leads/${leadId}/call`, {
        disposition,
        notes: notes.trim() || null,
        callback_at: callbackAt ? new Date(callbackAt).toISOString() : null,
      }),
    onSuccess: () => {
      toast('Call logged', 'good')
      setDisposition('')
      setNotes('')
      setCallbackAt('')
      qc.invalidateQueries({ queryKey: ['leads'] })
      qc.invalidateQueries({ queryKey: ['lead', leadId] })
    },
    onError: (e) => toast(errorText(e), 'critical'),
  })

  if (q.isLoading) return <Loading />
  if (q.error) return <ErrorBanner error={q.error} onRetry={() => q.refetch()} />
  const d = q.data
  if (!d) return null
  const { lead, application: app } = d
  const needsTime = dispositions.find((x) => x.value === disposition)?.needs_time
  const dialable = lead.phone && !lead.phone.includes('X')

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Card>
        <div className="flex flex-wrap items-start gap-4 p-5">
          <div className="min-w-0 flex-1">
            <h2 className="font-brand text-[22px] font-bold text-ink">{lead.name ?? 'Name not given'}</h2>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[13px] text-muted">
              <span>{lead.city ?? 'City not given'}{lead.state ? `, ${lead.state}` : ''}</span>·
              <span>Speaks {languageLabel(lead.language)}</span>·
              <span>{leadSource(lead.source)}</span>
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <StatusBadge value={leadStatus(lead.status)} />
              <StatusBadge value={leadPriority(lead.priority)} />
              {lead.attempts ? <Badge tone="neutral">{lead.attempts} {lead.attempts === 1 ? 'try' : 'tries'} so far</Badge> : null}
              {lead.disposition ? <Badge tone="info">Last: {leadDisposition(lead.disposition)}</Badge> : null}
            </div>
          </div>
          <div className="flex flex-col items-end gap-2">
            <p className="tnum text-[22px] font-bold">{lead.phone ?? 'No number'}</p>
            {dialable ? (
              <a
                href={`tel:+91${lead.phone}`}
                className="inline-flex h-11 items-center gap-2 rounded-lg bg-brand px-5 text-[15px] font-semibold text-white hover:bg-brand-dark"
              >
                <PhoneCall size={18} aria-hidden /> Call now
              </a>
            ) : (
              <p className="text-[12.5px] text-muted">Your role does not show full numbers.</p>
            )}
          </div>
        </div>

        {app ? (
          <div className="border-t border-line px-5 py-4">
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <span className="text-[13px] font-semibold">Application {app.ref_no}</span>
              <Link to={`/applications/${app.id}`} className="inline-flex items-center gap-1 text-[12.5px] text-ink underline underline-offset-2">
                <ExternalLink size={13} aria-hidden /> Open the full application
              </Link>
              <span className="ml-auto text-[12.5px] text-muted">Last touched <Time iso={app.last_activity_at} relative /></span>
            </div>
            <Meter pct={app.progress_pct} tone="accent" />
            <p className="mt-1.5 text-[12.5px] text-muted">
              {app.progress_pct}% filled, stopped on the “{app.current_step}” step
              {app.eligible_count ? ` · ${app.eligible_count} lenders matched, best ${inr(app.best_offer_amount)}` : ''}
            </p>
            <KeyValues
              className="mt-3"
              items={[
                ['Wants', inr(lead.loan_amount)],
                ['For', String(app.data?.loan_purpose ?? '—').replace(/_/g, ' ')],
                ['Work', String(app.data?.employment_type ?? '—').replace(/_/g, ' ')],
                ['Monthly income', app.data?.monthly_income ? inr(Number(app.data.monthly_income)) : '—'],
              ]}
            />
          </div>
        ) : null}
      </Card>

      <Card>
        <CardHeader icon={PhoneCall} title="What happened on the call" subtitle="This is the only record of it. Pick the outcome as soon as you hang up." />
        <div className="flex flex-col gap-4 border-t border-line p-5">
          <div className="flex flex-wrap gap-2">
            {dispositions.map((d) => (
              <button
                key={d.value}
                type="button"
                onClick={() => setDisposition(d.value)}
                className={cn(
                  'rounded-lg border px-3 py-2 text-[13px] font-medium transition-colors',
                  disposition === d.value ? 'border-ink bg-ink text-white' : 'border-line-strong bg-white hover:bg-page',
                )}
              >
                {d.label}
              </button>
            ))}
          </div>
          {needsTime ? (
            <Field label="Call back on" hint="The lead comes back to the top of your queue at this time." htmlFor="cb">
              <Input id="cb" type="datetime-local" value={callbackAt} onChange={(e) => setCallbackAt(e.target.value)} />
            </Field>
          ) : null}
          <Field label="Notes" optional hint="What they said, in their words where it matters. The next person to call reads this.">
            <Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button variant="ink" icon={PhoneCall} loading={log.isPending} disabled={!disposition} onClick={() => log.mutate()}>
              Log the call
            </Button>
            <ButtonLink to={`/applications/${lead.application_id}`} variant="ghost" icon={ExternalLink}>
              Open application
            </ButtonLink>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader icon={StickyNote} title="History" subtitle="Every call, note and hand-over on this lead" />
        <ol className="border-t border-line px-5 py-4">
          {d.activities.map((a) => (
            <li key={a.id} className="flex gap-3 border-b border-line py-2.5 last:border-b-0">
              <span className="mt-0.5">
                {a.type === 'call' ? <PhoneCall size={15} className="text-ink" aria-hidden /> : a.type === 'assigned' ? <Users size={15} className="text-muted" aria-hidden /> : <StickyNote size={15} className="text-muted" aria-hidden />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[13.5px]">
                  {a.disposition ? <span className="font-semibold">{leadDisposition(a.disposition)}. </span> : null}
                  {a.notes ?? (a.type === 'call' ? 'No notes left.' : '')}
                </p>
                <p className="mt-0.5 text-[12px] text-muted">
                  {a.staff_name ?? 'System'} · {dateTime(a.created_at)}
                  {a.duration_seconds ? ` · ${Math.round(a.duration_seconds / 60)} min` : ''}
                </p>
              </div>
            </li>
          ))}
          {!d.activities.length ? <li className="py-2 text-[13px] text-muted">Nothing yet — you are the first to call.</li> : null}
        </ol>
      </Card>

      {lead.callback_at ? (
        <p className="flex items-center gap-2 text-[13px] text-muted">
          <CalendarClock size={15} aria-hidden /> Scheduled to call back {dateTime(lead.callback_at)}
        </p>
      ) : null}
    </div>
  )
}
