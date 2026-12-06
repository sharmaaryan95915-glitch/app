import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BadgeIndianRupee, Bell, Bot, CircleX, Headset, Landmark, ListChecks, Mail, Send, StickyNote, Timer, UserRound } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useParams } from 'react-router'

import { ChannelIcon, LenderName, LinkRow } from '../components/bits'
import { Avatar, Badge, Button, ButtonLink, Card, CardHeader, Checkbox, CopyButton, ErrorBanner, KeyValues, Loading, Meter, Modal, Notice, PageHeader, StatusBadge, Switch, Table, Td, Textarea, Th, Time } from '../components/ui'
import { api, errorText } from '../lib/api'
import { useAuth } from '../lib/auth'
import { eventDetail, eventIcon } from '../lib/events'
import { dateOnly, dateTime, inr, inrShort, relTime } from '../lib/format'
import {
  appStatus,
  channelLabel,
  clickSource,
  clickStatus,
  convStatus,
  eventLabel,
  fieldLabel,
  FIELDS_BY_STEP,
  fieldValue,
  languageLabel,
  NOTIF_CHANNELS,
  notifChannel,
  notifStatus,
  purposeLabel,
  stepLabel,
  templateLabel,
  ticketStatus,
} from '../lib/labels'
import { toast } from '../lib/toast'
import type { AppEvent, Application, Click, Conversation, Notification, Offer, Ticket } from '../lib/types'

interface Detail {
  application: Application
  events: AppEvent[]
  offers: Offer[]
  not_eligible: Offer[]
  clicks: Click[]
  notifications: Notification[]
  conversations: Conversation[]
  tickets: Ticket[]
  resume_link: string | null
}

const UNFINISHED = ['draft', 'in_progress']
const REMINDABLE = ['draft', 'in_progress', 'offers_ready']

export default function ApplicationDetail() {
  const { id = '' } = useParams()
  const { can } = useAuth()
  const qc = useQueryClient()
  const key = ['application', id]
  const q = useQuery({ queryKey: key, queryFn: () => api.get<Detail>(`/applications/${id}`), refetchInterval: 30_000 })
  const [nudgeOpen, setNudgeOpen] = useState(false)

  const patch = useMutation({
    mutationFn: (body: { staff_notes?: string; nudges_paused?: boolean }) => api.patch<{ application: Application }>(`/applications/${id}`, body),
    onSuccess: (_res, body) => {
      toast(body.staff_notes !== undefined ? 'Notes saved' : body.nudges_paused ? 'Automatic reminders paused' : 'Automatic reminders on')
      void qc.invalidateQueries({ queryKey: key })
      void qc.invalidateQueries({ queryKey: ['applications'] })
    },
    onError: (e) => toast(errorText(e), 'critical'),
  })

  const back = { to: '/applications', label: 'Applications' }
  if (q.isPending) return <Loading />
  if (q.isError)
    return (
      <>
        <PageHeader back={back} title="Application" />
        <ErrorBanner error={q.error} onRetry={() => void q.refetch()} />
      </>
    )

  const d = q.data
  const a = d.application
  const c = a.customer
  const name = (a.data.full_name as string | undefined) || c?.name || (c?.is_guest ? 'Guest customer' : 'Customer')
  const unfinished = UNFINISHED.includes(a.status)

  return (
    <>
      <PageHeader
        back={back}
        title={
          <span className="flex flex-wrap items-center gap-3">
            {a.ref_no}
            <StatusBadge value={appStatus(a.status)} />
          </span>
        }
        subtitle={`${name} · started ${dateTime(a.created_at)} · last active ${relTime(a.last_activity_at)}`}
        actions={<CopyButton text={a.ref_no} label="Copy ref no." />}
      />

      <Card className="mb-5 grid grid-cols-2 gap-px overflow-hidden bg-line md:grid-cols-5">
        <SummaryCell label="Progress">
          <span className="text-[22px] font-bold">{a.progress_pct}%</span>
          <span className="mt-0.5 mb-2 block text-[12.5px] text-muted">{a.is_complete ? 'All answers given' : `At: ${stepLabel(a.current_step)}`}</span>
          <Meter pct={a.progress_pct} tone={a.progress_pct >= 100 ? 'good' : 'ink'} />
        </SummaryCell>
        <SummaryCell label="Loan">
          <span className="text-[22px] font-bold">{a.loan_amount ? inr(a.loan_amount) : '—'}</span>
          <span className="mt-0.5 block text-[12.5px] text-muted">
            {purposeLabel(a.loan_purpose)}
            {a.data.tenure_months ? ` · ${a.data.tenure_months} months` : ''}
          </span>
        </SummaryCell>
        <SummaryCell label="Lender offers">
          <span className="text-[22px] font-bold">{a.eligible_count}</span>
          <span className="mt-0.5 block text-[12.5px] text-muted">{a.eligible_count ? `best up to ${inrShort(a.best_offer_amount)}` : a.status === 'no_offers' ? 'No lender matched' : 'Not matched yet'}</span>
        </SummaryCell>
        <SummaryCell label="Applied by">
          <span className="flex flex-wrap gap-x-3 gap-y-1 pt-1">
            {(a.channels_used.length ? a.channels_used : [a.channel]).map((ch) => (
              <span key={ch} className="inline-flex items-center gap-1.5 text-[15px] font-semibold">
                <ChannelIcon channel={ch} size={16} className="text-ink" />
                {channelLabel(ch)}
              </span>
            ))}
          </span>
          <span className="mt-1 block text-[12.5px] text-muted">in {languageLabel(a.language)}</span>
        </SummaryCell>
        <SummaryCell label="Location">
          <span className="text-[17px] font-semibold">{a.city ?? '—'}</span>
          <span className="mt-0.5 block text-[12.5px] text-muted">
            {[a.state, a.city_tier ? `Tier ${a.city_tier}` : null, a.data.pincode ? String(a.data.pincode) : null].filter(Boolean).join(' · ') || 'Pincode not given yet'}
          </span>
        </SummaryCell>
      </Card>

      {unfinished && a.missing_required.length ? (
        <Notice tone="warn" icon={ListChecks} className="mb-5">
          <strong>Still needed:</strong> {a.missing_required.map((f) => fieldLabel(f)).join(', ')}.
          {a.next_field ? ` Saathi will ask for “${fieldLabel(a.next_field)}” next when the customer comes back.` : ''}
        </Notice>
      ) : null}
      {a.status === 'expired' ? (
        <Notice tone="neutral" icon={Timer} className="mb-5">
          Expired after a long time without activity. Opening the resume link reopens it where the customer stopped.
        </Notice>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-5">
          <Answers app={a} />
          <Offers app={a} offers={d.offers} />
          {d.not_eligible.length ? <NotEligible offers={d.not_eligible} /> : null}
          {d.clicks.length ? <Clicks clicks={d.clicks} /> : null}
          <Timeline events={d.events} />
        </div>

        <div className="flex flex-col gap-5">
          <Card>
            <CardHeader icon={UserRound} title="Customer" actions={c ? <ButtonLink to={`/customers/${c.id}`} size="sm" variant="ghost">Open profile</ButtonLink> : null} />
            {c ? (
              <div className="px-5 pb-5">
                <div className="mb-4 flex items-center gap-3">
                  <Avatar name={name} size={40} />
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{name}</p>
                    <p className="text-[12.5px] text-muted">
                      {c.is_guest ? 'Guest, not signed in' : 'Signed in'} · since {dateOnly(c.created_at)}
                    </p>
                  </div>
                </div>
                <KeyValues
                  items={[
                    ['Phone', c.phone ? <Verified text={c.phone} ok={c.phone_verified} /> : '—'],
                    ['Email', c.email ? <Verified text={c.email} ok={c.email_verified} /> : '—'],
                    ['App language', languageLabel(c.language)],
                    ['Account', c.status === 'blocked' ? <Badge tone="critical">Blocked</Badge> : 'Active'],
                  ]}
                />
              </div>
            ) : (
              <p className="px-5 pb-5 text-[13.5px] text-muted">No customer record.</p>
            )}
          </Card>

          <Card>
            <CardHeader icon={Bell} title="Reminders" subtitle={a.nudge_count ? `${a.nudge_count} sent, last ${relTime(a.last_nudge_at)}` : 'None sent yet'} />
            <div className="flex flex-col gap-4 px-5 pb-5">
              {REMINDABLE.includes(a.status) ? (
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[14px] font-medium">Automatic reminders</p>
                    <p className="text-[12.5px] text-muted">{a.nudges_paused ? 'Paused for this application' : 'On, on the schedule in Settings'}</p>
                  </div>
                  <Switch
                    checked={!a.nudges_paused}
                    onChange={(on) => patch.mutate({ nudges_paused: !on })}
                    label="Automatic reminders"
                    disabled={!can('applications:write') || patch.isPending}
                  />
                </div>
              ) : (
                <p className="text-[13px] text-muted">
                  {a.status === 'expired'
                    ? 'Reminders stopped when the application expired.'
                    : 'Reminders stop once the customer reaches a lender or no lender matches.'}
                </p>
              )}
              {can('nudges') && REMINDABLE.includes(a.status) ? (
                <Button variant="primary" icon={Send} onClick={() => setNudgeOpen(true)}>
                  Remind now
                </Button>
              ) : null}
              {d.resume_link ? (
                <div>
                  <p className="mb-1.5 text-[12.5px] text-muted">Resume link: opens the app where the customer stopped</p>
                  <div className="flex items-center gap-2">
                    <code className="min-w-0 flex-1 truncate rounded-md bg-page px-2 py-1.5 text-[12px]">{d.resume_link}</code>
                    <CopyButton text={d.resume_link} />
                  </div>
                </div>
              ) : null}
            </div>
          </Card>

          <StaffNotes key={a.id} app={a} canEdit={can('applications:write')} saving={patch.isPending} onSave={(staff_notes) => patch.mutate({ staff_notes })} />

          {d.conversations.length ? (
            <Card>
              <CardHeader icon={Bot} title="Saathi conversations" />
              <ul className="border-t border-line pb-1">
                {d.conversations.map((conv) => (
                  <LinkRow
                    key={conv.id}
                    to={`/conversations/${conv.id}`}
                    title={`${channelLabel(conv.channel)} · ${languageLabel(conv.language)}`}
                    meta={`${conv.message_count} messages · ${relTime(conv.last_message_at)}`}
                    badge={<StatusBadge value={convStatus(conv.status)} />}
                  />
                ))}
              </ul>
            </Card>
          ) : null}

          {d.tickets.length ? (
            <Card>
              <CardHeader icon={Headset} title="Support requests" />
              <ul className="border-t border-line pb-1">
                {d.tickets.map((t) => (
                  <LinkRow key={t.id} to={`/tickets/${t.id}`} title={t.subject} meta={`${t.ref_no} · ${dateTime(t.created_at)}`} badge={<StatusBadge value={ticketStatus(t.status)} />} />
                ))}
              </ul>
            </Card>
          ) : null}

          <Card>
            <CardHeader icon={Mail} title="Messages sent" subtitle={d.notifications.length ? undefined : 'No reminders or updates sent for this application'} />
            {d.notifications.length ? (
              <ul className="divide-y divide-line border-t border-line">
                {d.notifications.map((n) => (
                  <li key={n.id} className="px-5 py-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13.5px] font-medium">
                        {templateLabel(n.template)} · {notifChannel(n.channel)}
                      </span>
                      <StatusBadge value={notifStatus(n.status)} />
                    </div>
                    <p className="mt-1 line-clamp-2 text-[12.5px] text-muted">{n.body}</p>
                    <p className="mt-1 text-[12px] text-faint">
                      <Time iso={n.created_at} />
                      {n.clicked_at ? ' · opened' : ''}
                      {n.error ? <span className="text-critical"> · {n.error}</span> : null}
                    </p>
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>
        </div>
      </div>

      <NudgeModal
        open={nudgeOpen}
        onClose={() => setNudgeOpen(false)}
        app={a}
        onSent={() => {
          void qc.invalidateQueries({ queryKey: key })
          void qc.invalidateQueries({ queryKey: ['dropoffs'] })
        }}
      />
    </>
  )
}

function SummaryCell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="bg-white px-5 py-4">
      <span className="mb-1 block text-[12px] font-semibold tracking-wide text-muted uppercase">{label}</span>
      {children}
    </div>
  )
}

function Verified({ text, ok }: { text: string; ok: boolean }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className="tnum break-all">{text}</span>
      {ok ? <Badge tone="good">Verified</Badge> : <Badge>Not verified</Badge>}
    </span>
  )
}

function Answers({ app }: { app: Application }) {
  const missing = new Set(app.missing_required)
  const has = (f: string) => app.data[f] !== undefined && app.data[f] !== null && app.data[f] !== ''
  return (
    <Card>
      <CardHeader icon={ListChecks} title="Customer's answers" subtitle="As given in the app, by voice, form or Saathi chat" />
      <div className="grid gap-x-10 gap-y-6 border-t border-line px-5 py-5 md:grid-cols-2">
        {Object.entries(FIELDS_BY_STEP).map(([step, fields]) => {
          const rows = fields.filter((f) => has(f) || missing.has(f))
          return (
            <section key={step}>
              <h3 className="mb-2.5 text-[12px] font-semibold tracking-wide text-muted uppercase">{stepLabel(step)}</h3>
              {rows.length ? (
                <KeyValues items={rows.map((f) => [fieldLabel(f), has(f) ? fieldValue(f, app.data[f]) : <Badge tone="warn">Missing</Badge>])} />
              ) : (
                <p className="text-[13.5px] text-faint">Not answered yet</p>
              )}
            </section>
          )
        })}
        <section>
          <h3 className="mb-2.5 text-[12px] font-semibold tracking-wide text-muted uppercase">{stepLabel('review')}</h3>
          <KeyValues
            items={[
              ['Share with lenders', app.consent_given ? <Badge tone="good">Consent given</Badge> : <Badge>Not yet</Badge>],
              ['Submitted', app.submitted_at ? dateTime(app.submitted_at) : '—'],
            ]}
          />
        </section>
      </div>
    </Card>
  )
}

function Offers({ app, offers }: { app: Application; offers: Offer[] }) {
  return (
    <Card>
      <CardHeader
        icon={BadgeIndianRupee}
        title="Lender offers"
        subtitle={offers.length ? `${offers.length === 1 ? '1 lender' : `${offers.length} lenders`} matched, best first. Amounts are indicative; the lender makes the final decision.` : undefined}
      />
      {offers.length ? (
        <Table className="border-t border-line">
          <thead>
            <tr>
              <Th>#</Th>
              <Th>Lender</Th>
              <Th align="right">Amount</Th>
              <Th align="right">EMI</Th>
              <Th align="right">Tenure</Th>
              <Th align="right">Interest</Th>
              <Th align="right">APR</Th>
              <Th align="right">Fee</Th>
            </tr>
          </thead>
          <tbody>
            {offers.map((o) => (
              <tr key={o.id}>
                <Td className="tnum text-muted">{o.rank}</Td>
                <Td>
                  <LenderName lender={o.lender} sub={o.lender.type} />
                </Td>
                <Td align="right">
                  <span className="font-semibold">{inr(o.amount)}</span>
                  {o.max_amount > o.amount ? <span className="block text-[12px] text-muted">up to {inrShort(o.max_amount)}</span> : null}
                </Td>
                <Td align="right">{inr(o.emi)}</Td>
                <Td align="right">{o.tenure_months} mo</Td>
                <Td align="right">{o.interest_rate}%</Td>
                <Td align="right">{o.apr}%</Td>
                <Td align="right">{inr(o.processing_fee)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      ) : (
        <p className="border-t border-line px-5 py-4 text-[13.5px] text-muted">
          {app.status === 'no_offers'
            ? 'No lender matched this profile. Each lender’s reasons are listed below.'
            : 'Offers appear once the customer answers every step and agrees to share details with lenders.'}
        </p>
      )}
    </Card>
  )
}

function NotEligible({ offers }: { offers: Offer[] }) {
  return (
    <Card>
      <CardHeader icon={CircleX} title={`Not eligible with ${offers.length === 1 ? '1 lender' : `${offers.length} lenders`}`} subtitle="Each lender's reasons, useful for explaining options to the customer or spotting rules that are too strict" />
      <ul className="divide-y divide-line border-t border-line">
        {offers.map((o) => (
          <li key={o.id} className="grid gap-x-6 gap-y-1 px-5 py-3 md:grid-cols-[260px_1fr]">
            <LenderName lender={o.lender} />
            <span className="self-center text-[13.5px] text-muted">{o.reasons.join('; ') || 'No reason recorded'}</span>
          </li>
        ))}
      </ul>
    </Card>
  )
}

function Clicks({ clicks }: { clicks: Click[] }) {
  return (
    <Card>
      <CardHeader icon={Landmark} title="Went to lender" subtitle="Each time the customer opened a lender's tracked link, and what the lender reported back" />
      <Table className="border-t border-line">
        <thead>
          <tr>
            <Th>Lender</Th>
            <Th align="right">Amount</Th>
            <Th>Status</Th>
            <Th>Reported by</Th>
            <Th align="right">Disbursed</Th>
            <Th>Opened</Th>
          </tr>
        </thead>
        <tbody>
          {clicks.map((k) => (
            <tr key={k.id}>
              <Td>
                <LenderName lender={k.lender} />
              </Td>
              <Td align="right">{inr(k.amount)}</Td>
              <Td>
                <StatusBadge value={clickStatus(k.status)} />
              </Td>
              <Td className="text-muted">{clickSource(k.status_source)}</Td>
              <Td align="right">{k.disbursed_amount ? inr(k.disbursed_amount) : '—'}</Td>
              <Td>
                <Time iso={k.created_at} className="text-muted" />
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Card>
  )
}

function Timeline({ events }: { events: AppEvent[] }) {
  const [all, setAll] = useState(false)
  const list = events.filter((e) => e.type !== 'screen_view').reverse()
  const shown = all ? list : list.slice(0, 12)
  return (
    <Card>
      <CardHeader icon={Timer} title="Timeline" subtitle="Everything that happened on this application, newest first" />
      <ol className="border-t border-line px-5 py-4">
        {shown.map((e, i) => {
          const Icon = eventIcon(e.type)
          const detail = eventDetail(e)
          return (
            <li key={e.id} className="relative flex gap-3 pb-4 last:pb-0">
              {i < shown.length - 1 ? <span aria-hidden className="absolute top-8 bottom-0 left-[13px] w-px bg-line" /> : null}
              <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-ink-soft text-ink">
                <Icon size={14} aria-hidden />
              </span>
              <div className="min-w-0 flex-1 pt-0.5">
                <p className="text-[13.5px] font-medium text-text">
                  {eventLabel(e.type)}
                  {detail ? <span className="font-normal text-muted"> · {detail}</span> : null}
                </p>
                <Time iso={e.at} className="text-[12px] text-faint" />
              </div>
            </li>
          )
        })}
      </ol>
      {list.length > 12 ? (
        <div className="border-t border-line px-5 py-2.5">
          <Button size="sm" variant="ghost" onClick={() => setAll((v) => !v)}>
            {all ? 'Show fewer' : `Show all ${list.length} events`}
          </Button>
        </div>
      ) : null}
    </Card>
  )
}

function StaffNotes({ app, canEdit, saving, onSave }: { app: Application; canEdit: boolean; saving: boolean; onSave: (text: string) => void }) {
  const [text, setText] = useState(app.staff_notes ?? '')
  const changed = text !== (app.staff_notes ?? '')
  return (
    <Card>
      <CardHeader icon={StickyNote} title="Staff notes" subtitle="Only staff see these" />
      <div className="px-5 pb-5">
        {canEdit ? (
          <>
            <Textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Called on 12 Dec, will upload bank statement tomorrow" maxLength={4000} aria-label="Staff notes" />
            <div className="mt-2 flex justify-end">
              <Button size="sm" variant="ink" disabled={!changed} loading={saving} onClick={() => onSave(text)}>
                Save notes
              </Button>
            </div>
          </>
        ) : (
          <p className="text-[13.5px] whitespace-pre-wrap text-muted">{app.staff_notes || 'No notes.'}</p>
        )}
      </div>
    </Card>
  )
}

function NudgeModal({ open, onClose, app, onSent }: { open: boolean; onClose: () => void; app: Application; onSent: () => void }) {
  const [channels, setChannels] = useState<string[]>(Object.keys(NOTIF_CHANNELS))
  const send = useMutation({
    mutationFn: () => api.post<{ sent: Notification[] }>(`/applications/${app.id}/nudge`, { channels }),
    onSuccess: (res) => {
      toast(`Reminder sent by ${res.sent.map((n) => notifChannel(n.channel)).join(', ')}`)
      onSent()
      onClose()
    },
  })
  const template = app.status === 'offers_ready' ? 'offers_ready' : `resume_${Math.min(app.nudge_count + 1, 3)}`
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Send a reminder now"
      subtitle={`${templateLabel(template)} for ${app.ref_no}, with a link that reopens the app where the customer stopped`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" icon={Send} loading={send.isPending} disabled={!channels.length} onClick={() => send.mutate()}>
            Send reminder
          </Button>
        </>
      }
    >
      {send.isError ? <ErrorBanner error={send.error} className="mb-4" /> : null}
      <p className="mb-3 text-[13.5px] text-muted">Send by:</p>
      <div className="grid grid-cols-2 gap-3">
        {Object.entries(NOTIF_CHANNELS).map(([value, label]) => (
          <Checkbox
            key={value}
            label={label}
            checked={channels.includes(value)}
            onChange={(on) => setChannels((prev) => (on ? [...prev, value] : prev.filter((x) => x !== value)))}
          />
        ))}
      </div>
      <p className="mt-4 text-[12.5px] leading-relaxed text-muted">
        Channels the customer can't be reached on are skipped. The message goes in the customer's language. Nothing is sent during quiet hours (set in Settings) or if the
        customer turned reminders off.
      </p>
    </Modal>
  )
}
