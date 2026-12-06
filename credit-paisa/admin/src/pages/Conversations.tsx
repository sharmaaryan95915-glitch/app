import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bot, Hand, MessagesSquare, Send, Undo2, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useParams } from 'react-router'

import { ChannelTag } from '../components/bits'
import { Avatar, Badge, Button, Card, EmptyState, ErrorBanner, FilterBar, Loading, Notice, Pagination, PageHeader, Segmented, StatusBadge, Textarea } from '../components/ui'
import { api, errorText } from '../lib/api'
import { useAuth } from '../lib/auth'
import { cn } from '../lib/cn'
import { dateOnly, relTime, timeOnly } from '../lib/format'
import { useUrlFilters } from '../lib/hooks'
import { appStatus, convStatus, fieldLabel, stepLabel } from '../lib/labels'
import { toast } from '../lib/toast'
import type { Application, Conversation, ConversationMessage, ConversationRow, Customer, Paged } from '../lib/types'

interface ListResponse extends Paged<ConversationRow> {
  counts: Record<string, number>
}
interface DetailResponse {
  conversation: Conversation
  messages: ConversationMessage[]
  application: Application | null
  customer: Customer | null
}

const TABS = [
  { value: 'escalated', label: 'Needs a person' },
  { value: 'human', label: 'With staff' },
  { value: 'bot', label: 'With Saathi' },
  { value: 'closed', label: 'Closed' },
  { value: 'all', label: 'All' },
]
const TOOLS: Record<string, string> = {
  save_details: 'saved answers',
  record_consent: 'recorded consent',
  find_offers: 'matched lenders',
  get_application_status: 'checked status',
  create_support_ticket: 'raised a ticket',
  calculate_emi: 'calculated an EMI',
}
const ROLE_PREFIX: Record<string, string> = { user: '', assistant: 'Saathi: ', staff: 'Staff: ' }

export default function Conversations() {
  const { id } = useParams()
  const location = useLocation()
  const { values, page, set, setPage } = useUrlFilters({ status: 'escalated' })
  const list = useQuery({
    queryKey: ['conversations', values, page],
    queryFn: () => api.get<ListResponse>('/conversations', { status: values.status === 'all' ? undefined : values.status, page, page_size: 30 }),
    placeholderData: keepPreviousData,
    refetchInterval: 10_000,
  })
  const counts = list.data?.counts ?? {}
  const all = Object.values(counts).reduce((a, b) => a + b, 0)

  return (
    <>
      <PageHeader
        title="Saathi live chats"
        subtitle="Saathi, the AI assistant, talks customers through their application by voice or chat. Step in when someone asks for a person or gets stuck, then hand back."
      />
      <FilterBar>
        <Segmented
          label="Chat status"
          value={values.status}
          onChange={(v) => set({ status: v })}
          options={TABS.map((t) => ({ ...t, count: t.value === 'all' ? all : (counts[t.value] ?? 0) }))}
        />
      </FilterBar>

      <div className="grid gap-4 lg:h-[calc(100vh-232px)] lg:min-h-[560px] lg:grid-cols-[360px_minmax(0,1fr)]">
        <Card className="flex max-h-[70vh] min-h-0 flex-col overflow-hidden lg:max-h-none">
          {list.isPending ? (
            <Loading />
          ) : list.isError ? (
            <div className="p-4">
              <ErrorBanner error={list.error} onRetry={() => void list.refetch()} />
            </div>
          ) : list.data.items.length === 0 ? (
            <EmptyState icon={MessagesSquare} title={values.status === 'escalated' ? 'Nobody is waiting for a person' : 'No chats here'}>
              {values.status === 'escalated' ? 'When a customer asks for a team member, or Saathi raises a complaint, the chat appears here.' : 'Try another tab.'}
            </EmptyState>
          ) : (
            <>
              <ul className={cn('min-h-0 flex-1 divide-y divide-line overflow-y-auto', list.isPlaceholderData && 'opacity-60')}>
                {list.data.items.map((c) => {
                  const on = c.id === id
                  return (
                    <li key={c.id}>
                      <Link
                        to={{ pathname: `/conversations/${c.id}`, search: location.search }}
                        aria-current={on ? 'true' : undefined}
                        className={cn('flex gap-3 px-4 py-3 transition-colors', on ? 'bg-ink-soft' : 'hover:bg-page')}
                      >
                        <Avatar name={c.customer?.name ?? 'Guest'} size={34} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center justify-between gap-2">
                            <span className="truncate text-[14px] font-semibold text-text">{c.customer?.name || 'Guest'}</span>
                            <span className="shrink-0 text-[12px] text-faint">{relTime(c.last_message_at)}</span>
                          </span>
                          <span className="block truncate text-[13px] text-muted">
                            {c.last_message ? `${ROLE_PREFIX[c.last_message.role] ?? ''}${c.last_message.text}` : 'No messages yet'}
                          </span>
                          <span className="mt-1 flex flex-wrap items-center gap-1.5">
                            {values.status === 'all' ? <StatusBadge value={convStatus(c.status)} /> : null}
                            {c.status === 'escalated' && c.escalation_reason ? <Badge tone="critical">{c.escalation_reason.split(': ').pop()}</Badge> : null}
                            <span className="text-[12px] text-faint">
                              {c.application_ref ?? 'No application'}
                              {c.current_step ? ` · ${stepLabel(c.current_step)}` : ''}
                            </span>
                          </span>
                        </span>
                      </Link>
                    </li>
                  )
                })}
              </ul>
              {list.data.total > 30 ? (
                <div className="border-t border-line">
                  <Pagination page={page} pageSize={30} total={list.data.total} onPage={setPage} />
                </div>
              ) : null}
            </>
          )}
        </Card>

        <Card className="flex min-h-[520px] flex-col overflow-hidden">
          {id ? (
            <Thread key={id} id={id} />
          ) : (
            <div className="flex flex-1 items-center justify-center">
              <EmptyState icon={Bot} title="Choose a chat to read it">
                Chats refresh every few seconds. Taking over pauses Saathi for that customer until you hand back.
              </EmptyState>
            </div>
          )}
        </Card>
      </div>
    </>
  )
}

function Thread({ id }: { id: string }) {
  const { can, session } = useAuth()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['conversation', id], queryFn: () => api.get<DetailResponse>(`/conversations/${id}`), refetchInterval: 5000 })
  const [text, setText] = useState('')
  const box = useRef<HTMLDivElement | null>(null)
  const count = q.data?.messages.length ?? 0
  useEffect(() => {
    const el = box.current
    if (el) el.scrollTop = el.scrollHeight
  }, [count])

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['conversation', id] })
    void qc.invalidateQueries({ queryKey: ['conversations'] })
  }
  const act = useMutation({
    mutationFn: (kind: 'takeover' | 'release' | 'close') =>
      kind === 'takeover' ? api.post(`/conversations/${id}/takeover`) : api.post(`/conversations/${id}/release`, {}, { close: kind === 'close' }),
    onSuccess: (_r, kind) => {
      toast(kind === 'takeover' ? 'You are in the chat. Saathi is paused for this customer.' : kind === 'close' ? 'Chat closed' : 'Handed back to Saathi')
      refresh()
    },
    onError: (e) => toast(errorText(e), 'critical'),
  })
  const send = useMutation({
    mutationFn: (body: string) => api.post(`/conversations/${id}/messages`, { text: body }),
    onSuccess: () => {
      setText('')
      refresh()
    },
    onError: (e) => toast(errorText(e), 'critical'),
  })

  if (q.isPending) return <Loading />
  if (q.isError)
    return (
      <div className="p-5">
        <ErrorBanner error={q.error} onRetry={() => void q.refetch()} />
      </div>
    )

  const { conversation: conv, messages, application: app, customer } = q.data
  const name = customer?.name || (app?.data.full_name as string | undefined) || 'Guest customer'
  const canWrite = can('conversations:write')
  const mine = conv.assigned_staff_id === session?.staff.id
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (text.trim()) send.mutate(text.trim())
  }

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar name={name} size={40} />
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 text-[15px] font-semibold">
              {customer ? (
                <Link to={`/customers/${customer.id}`} className="truncate hover:underline">
                  {name}
                </Link>
              ) : (
                name
              )}
              <StatusBadge value={convStatus(conv.status)} />
            </p>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12.5px] text-muted">
              {customer?.phone ? <span className="tnum">{customer.phone}</span> : null}
              <ChannelTag channel={conv.channel} language={conv.language} />
              {app ? (
                <Link to={`/applications/${app.id}`} className="font-semibold text-ink hover:underline">
                  {app.ref_no} · {stepLabel(app.current_step)} · {app.progress_pct}%
                </Link>
              ) : null}
              {app ? <StatusBadge value={appStatus(app.status)} /> : null}
            </p>
          </div>
        </div>
        {canWrite ? (
          <div className="flex flex-wrap gap-2">
            {conv.status === 'bot' || conv.status === 'escalated' ? (
              <Button variant="primary" icon={Hand} loading={act.isPending && act.variables === 'takeover'} onClick={() => act.mutate('takeover')}>
                Take over chat
              </Button>
            ) : null}
            {conv.status === 'human' || conv.status === 'escalated' ? (
              <Button icon={Undo2} loading={act.isPending && act.variables === 'release'} onClick={() => act.mutate('release')}>
                Hand back to Saathi
              </Button>
            ) : null}
            {conv.status !== 'closed' ? (
              <Button variant="ghost" icon={X} loading={act.isPending && act.variables === 'close'} onClick={() => act.mutate('close')}>
                Close
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      {conv.status === 'escalated' ? (
        <Notice tone="critical" icon={Hand} className="mx-5 mt-4">
          <strong>Waiting for a person:</strong> {conv.escalation_reason ?? 'the customer asked for help'}. Saathi told the customer a team member will reply here.
        </Notice>
      ) : conv.status === 'human' ? (
        <Notice tone="saffron" icon={Hand} className="mx-5 mt-4">
          {mine ? 'You are handling this chat.' : 'A team member is handling this chat.'} Saathi stays paused until someone hands back. Replies reach the
          customer in the app and as a notification.
        </Notice>
      ) : null}

      <div ref={box} className="min-h-0 flex-1 overflow-y-auto bg-[#fafbfd] px-5 py-4">
        <p className="mb-3 text-center text-[12px] text-faint">Started {dateOnly(messages[0]?.created_at ?? conv.last_message_at)}</p>
        <div className="flex flex-col gap-3">
          {messages.map((m) => (
            <Bubble key={m.id} m={m} me={session?.staff.id} />
          ))}
        </div>
        {app?.next_field && app.status === 'in_progress' ? (
          <p className="mt-4 text-center text-[12px] text-faint">Next question Saathi will ask: {fieldLabel(app.next_field)}</p>
        ) : null}
      </div>

      {canWrite && conv.status !== 'closed' ? (
        <form onSubmit={submit} className="flex items-end gap-2 border-t border-line bg-white px-5 py-3">
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                if (text.trim()) send.mutate(text.trim())
              }
            }}
            placeholder={conv.status === 'human' ? 'Reply to the customer… (Enter to send, Shift+Enter for a new line)' : 'Sending a message takes over from Saathi'}
            aria-label="Reply to the customer"
            className="min-h-11 flex-1 resize-none"
            rows={1}
            maxLength={2000}
          />
          <Button type="submit" variant="ink" icon={Send} loading={send.isPending} disabled={!text.trim()}>
            Send
          </Button>
        </form>
      ) : conv.status === 'closed' ? (
        <p className="border-t border-line px-5 py-3 text-center text-[13px] text-muted">This chat is closed. If the customer writes again, Saathi starts a new conversation.</p>
      ) : null}
    </>
  )
}

function Bubble({ m, me }: { m: ConversationMessage; me: string | undefined }) {
  if (m.role === 'system')
    return (
      <p className="text-center text-[12px] text-faint">
        {m.text} · {timeOnly(m.created_at)}
      </p>
    )
  if (m.role === 'tool') {
    const calls = Array.isArray(m.tool_calls) ? (m.tool_calls as { name: string; input?: unknown; result?: unknown }[]) : []
    if (!calls.length) return null
    return (
      <details className="mx-auto w-fit max-w-[85%] rounded-lg border border-dashed border-line-strong bg-white px-3 py-1.5 text-[12px] text-muted">
        <summary className="cursor-pointer select-none">Saathi {calls.map((c) => TOOLS[c.name] ?? c.name).join(', ')}</summary>
        <pre className="mt-2 max-h-48 overflow-auto text-[11.5px] whitespace-pre-wrap">{JSON.stringify(calls, null, 2)}</pre>
      </details>
    )
  }
  const customer = m.role === 'user'
  const who = customer
    ? `Customer${m.input_mode === 'voice' ? ' · spoke' : m.input_mode === 'tap' ? ' · tapped' : ''}`
    : m.role === 'staff'
      ? m.staff_id && m.staff_id === me
        ? 'You'
        : 'Staff'
      : 'Saathi'
  return (
    <div className={cn('flex flex-col', customer ? 'items-start' : 'items-end')}>
      <span className="mb-1 px-1 text-[11.5px] font-semibold text-muted">
        {who} · {timeOnly(m.created_at)}
      </span>
      <div
        className={cn(
          'max-w-[78%] rounded-2xl px-4 py-2.5 text-[14px] leading-relaxed whitespace-pre-wrap',
          customer ? 'rounded-tl-md border border-line bg-white' : m.role === 'staff' ? 'rounded-tr-md bg-saffron-soft' : 'rounded-tr-md bg-ink-soft',
        )}
      >
        {m.text}
      </div>
    </div>
  )
}
