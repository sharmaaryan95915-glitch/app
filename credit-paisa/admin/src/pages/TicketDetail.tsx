import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bot, FileText, Info, Lock, MessageSquareText, Send, Star, UserRound } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { useParams } from 'react-router'

import { LinkRow, SlaText } from '../components/bits'
import { Avatar, Badge, Button, Card, CardHeader, ErrorBanner, Field, KeyValues, Loading, Notice, PageHeader, Segmented, Select, StatusBadge, Textarea } from '../components/ui'
import { api, errorText } from '../lib/api'
import { useAuth } from '../lib/auth'
import { dateTime, inr } from '../lib/format'
import {
  appStatus,
  labelledOptions,
  optionsOf,
  priority as priorityLabel,
  PRIORITY,
  roleLabel,
  stepLabel,
  TICKET_CATEGORY,
  TICKET_STATUS,
  ticketCategory,
  ticketStatus,
} from '../lib/labels'
import { cn } from '../lib/cn'
import { toast } from '../lib/toast'
import type { Application, Customer, Ticket, TicketMessage } from '../lib/types'

interface Detail {
  ticket: Ticket & { assigned_staff_id: string | null; conversation_id: string | null }
  messages: TicketMessage[]
  customer: Customer | null
  application: Application | null
  assignable: { id: string; name: string; role: string }[]
}

type Patch = Partial<Record<'status' | 'priority' | 'category' | 'assigned_staff_id', string | null>>

const CHANNELS: Record<string, string> = { app: 'the app', saathi: 'Saathi chat', voice: 'Saathi voice', chat: 'Saathi chat', form: 'the help screen' }

export default function TicketDetail() {
  const { id = '' } = useParams()
  const { can, session } = useAuth()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['ticket', id], queryFn: () => api.get<Detail>(`/tickets/${id}`), refetchInterval: 30_000 })
  const [mode, setMode] = useState<'reply' | 'note'>('reply')
  const [body, setBody] = useState('')

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['ticket', id] })
    void qc.invalidateQueries({ queryKey: ['tickets'] })
  }
  const patch = useMutation({
    mutationFn: (p: Patch) => api.patch(`/tickets/${id}`, p),
    onSuccess: () => {
      toast('Ticket updated')
      refresh()
    },
    onError: (e) => toast(errorText(e), 'critical'),
  })
  const send = useMutation({
    mutationFn: () => api.post(`/tickets/${id}/messages`, { body: body.trim(), internal: mode === 'note' }),
    onSuccess: () => {
      toast(mode === 'note' ? 'Note added' : 'Reply sent to the customer')
      setBody('')
      refresh()
    },
    onError: (e) => toast(errorText(e), 'critical'),
  })

  const back = { to: '/tickets', label: 'Queries & complaints' }
  if (q.isPending) return <Loading />
  if (q.isError)
    return (
      <>
        <PageHeader back={back} title="Ticket" />
        <ErrorBanner error={q.error} onRetry={() => void q.refetch()} />
      </>
    )

  const { ticket: t, messages, customer: c, application: a, assignable } = q.data
  const canWrite = can('tickets:write')
  const closed = t.status === 'closed'
  const serious = t.category === 'complaint' || t.category === 'grievance' || t.category === 'lender_issue'
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (body.trim()) send.mutate()
  }

  return (
    <>
      <PageHeader
        back={back}
        title={
          <span className="flex flex-wrap items-center gap-3">
            {t.ref_no}
            <StatusBadge value={ticketStatus(t.status)} />
            <StatusBadge value={priorityLabel(t.priority)} />
          </span>
        }
        subtitle={`${t.subject} · raised ${dateTime(t.created_at)} from ${CHANNELS[t.channel] ?? t.channel}`}
      />

      {serious && !['resolved', 'closed'].includes(t.status) ? (
        <Notice tone="warn" icon={Info} className="mb-5">
          {t.category === 'lender_issue'
            ? 'Lender issue: forward the details to the lender’s grievance officer (see Lenders) and keep the customer updated here. Remind them never to pay any fee before a loan is sanctioned.'
            : 'Complaints and grievances must be resolved within 30 days. If a lender does not resolve a complaint in that time, the customer can approach the RBI Ombudsman.'}
        </Notice>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card className="flex min-w-0 flex-col">
          <CardHeader icon={MessageSquareText} title="Conversation" subtitle="Customer messages on the left; replies on the right. Internal notes are never shown to the customer." />
          <div className="flex flex-col gap-4 border-t border-line bg-[#fafbfd] px-5 py-5">
            <Message author={c?.name || 'Customer'} side="left" at={t.created_at} tone="customer">
              <span className="mb-1 block font-semibold">{t.subject}</span>
              {t.description || <span className="text-muted">No description.</span>}
            </Message>
            {messages.map((m) =>
              m.author_type === 'system' ? (
                <p key={m.id} className="text-center text-[12px] text-faint">
                  {m.author_name ? `${m.author_name}: ` : ''}
                  {m.body} · {dateTime(m.created_at)}
                </p>
              ) : (
                <Message
                  key={m.id}
                  author={m.author_type === 'customer' ? m.author_name || c?.name || 'Customer' : `${m.author_name ?? 'Staff'}${m.internal ? ' · internal note' : ''}`}
                  side={m.author_type === 'customer' ? 'left' : 'right'}
                  at={m.created_at}
                  tone={m.author_type === 'customer' ? 'customer' : m.internal ? 'note' : 'staff'}
                >
                  {m.body}
                </Message>
              ),
            )}
          </div>

          {canWrite && !closed ? (
            <form onSubmit={submit} className="border-t border-line px-5 py-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <Segmented
                  label="Message type"
                  value={mode}
                  onChange={setMode}
                  options={[
                    { value: 'reply', label: 'Reply to customer' },
                    { value: 'note', label: 'Internal note' },
                  ]}
                />
                <span className="text-[12.5px] text-muted">
                  {mode === 'reply' ? 'The customer gets a notification and an email if they have one.' : 'Only staff can see notes.'}
                </span>
              </div>
              <Textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder={mode === 'reply' ? 'Write in simple words. Customers may read in Hindi or their own language.' : 'e.g. Spoke to the lender, refund in 3 days'}
                aria-label={mode === 'reply' ? 'Reply to the customer' : 'Internal note'}
                maxLength={4000}
                className={cn(mode === 'note' && 'bg-warn-soft/40')}
              />
              <div className="mt-3 flex justify-end">
                <Button type="submit" variant={mode === 'reply' ? 'primary' : 'ink'} icon={mode === 'reply' ? Send : Lock} loading={send.isPending} disabled={!body.trim()}>
                  {mode === 'reply' ? 'Send reply' : 'Add note'}
                </Button>
              </div>
            </form>
          ) : closed ? (
            <p className="border-t border-line px-5 py-3 text-center text-[13px] text-muted">This ticket is closed. Reopen it from the status list to reply.</p>
          ) : null}
        </Card>

        <div className="flex flex-col gap-5">
          <Card>
            <CardHeader title="Ticket details" />
            <div className="flex flex-col gap-3.5 px-5 pb-5">
              <Field label="Status" htmlFor="t-status">
                <Select id="t-status" value={t.status} disabled={!canWrite || patch.isPending} onChange={(e) => patch.mutate({ status: e.target.value })} options={labelledOptions(TICKET_STATUS)} />
              </Field>
              <Field label="Priority" htmlFor="t-priority">
                <Select id="t-priority" value={t.priority} disabled={!canWrite || patch.isPending} onChange={(e) => patch.mutate({ priority: e.target.value })} options={labelledOptions(PRIORITY)} />
              </Field>
              <Field label="Category" htmlFor="t-category">
                <Select id="t-category" value={t.category} disabled={!canWrite || patch.isPending} onChange={(e) => patch.mutate({ category: e.target.value })} options={optionsOf(TICKET_CATEGORY)} />
              </Field>
              <Field label="Assigned to" htmlFor="t-assignee">
                <Select
                  id="t-assignee"
                  value={t.assigned_staff_id ?? ''}
                  disabled={!canWrite || patch.isPending}
                  onChange={(e) => patch.mutate({ assigned_staff_id: e.target.value || null })}
                  options={assignable.map((s) => ({ value: s.id, label: `${s.name} · ${roleLabel(s.role)}` }))}
                  placeholder="Unassigned"
                />
              </Field>
              {canWrite && session && t.assigned_staff_id !== session.staff.id ? (
                <Button size="sm" variant="ghost" className="self-start" onClick={() => patch.mutate({ assigned_staff_id: session.staff.id })}>
                  Assign to me
                </Button>
              ) : null}
              <KeyValues
                className="mt-1 border-t border-line pt-3.5"
                items={[
                  ['Response due', <SlaText key="sla" ticket={t} />],
                  ['Category', ticketCategory(t.category)],
                  ['Last update', dateTime(t.updated_at)],
                  ['Resolved', t.resolved_at ? dateTime(t.resolved_at) : '—'],
                  [
                    'Customer rating',
                    t.csat ? (
                      <span className="inline-flex items-center gap-1" aria-label={`${t.csat} out of 5`}>
                        {Array.from({ length: 5 }, (_, i) => (
                          <Star key={i} size={15} className={i < (t.csat ?? 0) ? 'fill-[#f2a600] text-[#f2a600]' : 'text-line-strong'} aria-hidden />
                        ))}
                      </span>
                    ) : (
                      'Not rated'
                    ),
                  ],
                ]}
              />
            </div>
          </Card>

          <Card>
            <CardHeader icon={UserRound} title="Customer" />
            {c ? (
              <ul className="border-t border-line pb-1">
                <LinkRow
                  to={`/customers/${c.id}`}
                  icon={<Avatar name={c.name ?? 'Guest'} size={32} />}
                  title={c.name || 'Guest'}
                  meta={[c.phone, c.email].filter(Boolean).join(' · ') || 'No contact details'}
                  badge={c.is_guest ? <Badge>Guest</Badge> : null}
                />
              </ul>
            ) : (
              <p className="border-t border-line px-5 py-3 text-[13.5px] text-muted">Not linked to a customer.</p>
            )}
          </Card>

          {a ? (
            <Card>
              <CardHeader icon={FileText} title="Application" />
              <ul className="border-t border-line pb-1">
                <LinkRow
                  to={`/applications/${a.id}`}
                  title={`${a.ref_no} · ${a.loan_amount ? inr(a.loan_amount) : 'amount not given'}`}
                  meta={`${stepLabel(a.current_step)} · ${a.progress_pct}%`}
                  badge={<StatusBadge value={appStatus(a.status)} />}
                />
              </ul>
            </Card>
          ) : null}

          {t.conversation_id ? (
            <Card>
              <CardHeader icon={Bot} title="Raised from a Saathi chat" />
              <ul className="border-t border-line pb-1">
                <LinkRow to={`/conversations/${t.conversation_id}?status=all`} title="Open the chat" meta="Read what the customer told Saathi" />
              </ul>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  )
}

function Message({ author, side, at, tone, children }: { author: string; side: 'left' | 'right'; at: string; tone: 'customer' | 'staff' | 'note'; children: ReactNode }) {
  return (
    <div className={cn('flex flex-col', side === 'left' ? 'items-start' : 'items-end')}>
      <span className="mb-1 inline-flex items-center gap-1 px-1 text-[11.5px] font-semibold text-muted">
        {tone === 'note' ? <Lock size={11} aria-hidden /> : null}
        {author} · {dateTime(at)}
      </span>
      <div
        className={cn(
          'max-w-[80%] rounded-2xl px-4 py-2.5 text-[14px] leading-relaxed whitespace-pre-wrap',
          tone === 'customer' && 'rounded-tl-md border border-line bg-white',
          tone === 'staff' && 'rounded-tr-md bg-ink-soft',
          tone === 'note' && 'rounded-tr-md border border-dashed border-[#e0a100] bg-warn-soft',
        )}
      >
        {children}
      </div>
    </div>
  )
}
