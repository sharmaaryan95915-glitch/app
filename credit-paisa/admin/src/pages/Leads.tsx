import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleDot, PhoneCall, PhoneForwarded, Users, Zap } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { Button, Card, EmptyState, ErrorBanner, FilterBar, Loading, Meter, Modal, Notice, PageHeader, Pagination, Segmented, Select, StatusBadge, Table, Td, Th, Time } from '../components/ui'
import { api, errorText } from '../lib/api'
import { cn } from '../lib/cn'
import { inr } from '../lib/format'
import { useUrlFilters } from '../lib/hooks'
import { availability, LANGUAGES, LEAD_DISPOSITIONS, LEAD_PRIORITY, LEAD_SOURCES, LEAD_STATUS, labelledOptions, languageLabel, leadDisposition, leadPriority, leadSource, leadStatus, optionsOf } from '../lib/labels'
import { toast } from '../lib/toast'
import type { Lead, LeadBoard, Paged } from '../lib/types'

/**
 * The supervisor's half of tele-sales: who is on shift, what each person is holding, and
 * every lead in the system. Handing leads out is the engine's job (backend
 * services/leads.py) — what a manager does here is see where it is stuck and override it.
 */
export default function LeadsPage() {
  const [view, setView] = useState<'board' | 'list'>('board')
  return (
    <>
      <PageHeader
        title="Tele-sales"
        subtitle="Leads are raised when a customer who signed in stops part-way, and handed out by availability, language and how much each person already holds."
        actions={
          <Segmented
            label="View"
            value={view}
            onChange={setView}
            options={[
              { value: 'board', label: 'Team board' },
              { value: 'list', label: 'All leads' },
            ]}
          />
        }
      />
      {view === 'board' ? <Board /> : <LeadList />}
    </>
  )
}

function Board() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['leads', 'board'], queryFn: () => api.get<LeadBoard>('/leads/board'), refetchInterval: 30_000 })
  const run = useMutation({
    mutationFn: () => api.post<{ assigned: number; released: number; waiting: number }>('/leads/run-assignment'),
    onSuccess: (r) => {
      toast(
        r.assigned
          ? `${r.assigned} handed out${r.waiting ? `, ${r.waiting} still waiting for someone free` : ''}`
          : r.waiting
            ? `Nobody free — ${r.waiting} leads waiting`
            : 'Nothing was waiting',
        r.assigned ? 'good' : undefined,
      )
      qc.invalidateQueries({ queryKey: ['leads'] })
    },
    onError: (e) => toast(errorText(e), 'critical'),
  })

  if (q.isLoading) return <Loading />
  if (q.error) return <ErrorBanner error={q.error} onRetry={() => q.refetch()} />
  const d = q.data
  if (!d) return null
  const onShift = d.agents.filter((a) => a.availability === 'available').length

  return (
    <>
      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Waiting to be given out" value={d.queue.unassigned} tone={d.queue.unassigned > 0 ? 'accent' : 'neutral'} />
        <Stat label="With someone, not called yet" value={d.queue.assigned} />
        <Stat label="Callbacks booked" value={d.queue.callback} />
        <Stat label="Finished their application today" value={d.today.converted} tone="good" />
      </div>

      {d.queue.unassigned > 0 && onShift === 0 ? (
        <Notice tone="warn" icon={Users} className="mb-5">
          <strong>{d.queue.unassigned} leads are waiting and nobody is marked available.</strong> Leads are only handed to
          people who are on shift — ask the team to switch themselves to Available, or hand these out by hand below.
        </Notice>
      ) : null}

      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-semibold">The desk</h2>
            <p className="text-[13px] text-muted">
              {onShift} of {d.agents.length} available · {d.today.handed_out} leads handed out today · {d.today.called} calls made
            </p>
          </div>
          <Button icon={Zap} variant="ink" loading={run.isPending} onClick={() => run.mutate()}>
            Hand out waiting leads
          </Button>
        </div>
        <Table>
          <thead>
            <tr>
              <Th>Executive</Th>
              <Th>Status</Th>
              <Th>Speaks</Th>
              <Th align="right">Given today</Th>
              <Th align="right">Not called yet</Th>
              <Th align="right">Open</Th>
              <Th align="right">Calls today</Th>
              <Th>Taking leads?</Th>
            </tr>
          </thead>
          <tbody>
            {d.agents.map((a) => {
              const blocked = a.at_daily_cap || a.at_uncontacted_cap || a.availability !== 'available'
              return (
                <tr key={a.id}>
                  <Td>
                    <span className="font-semibold">{a.name}</span>
                    <span className="block text-[12px] text-muted">{a.email}</span>
                  </Td>
                  <Td>
                    <StatusBadge value={availability(a.availability)} />
                  </Td>
                  <Td className="text-muted">{a.languages.length ? a.languages.map(languageLabel).join(', ') : 'Any language'}</Td>
                  <Td align="right" className="tnum">
                    {a.assigned_today} / {a.daily_lead_cap}
                  </Td>
                  <Td align="right" className={cn('tnum', a.at_uncontacted_cap && 'font-semibold text-critical')}>
                    {a.uncontacted} / {a.max_uncontacted}
                  </Td>
                  <Td align="right" className="tnum">{a.open}</Td>
                  <Td align="right" className="tnum">{a.called_today}</Td>
                  <Td className="text-[12.5px] text-muted">
                    {a.availability !== 'available'
                      ? 'No — not on shift'
                      : a.at_uncontacted_cap
                        ? 'Paused — too many uncalled'
                        : a.at_daily_cap
                          ? 'Paused — daily cap reached'
                          : 'Yes'}
                    {blocked ? null : null}
                  </Td>
                </tr>
              )
            })}
          </tbody>
        </Table>
      </Card>
    </>
  )
}

function Stat({ label, value, tone = 'neutral' }: { label: string; value: number; tone?: 'neutral' | 'accent' | 'good' }) {
  const colour = tone === 'accent' ? 'text-accent-dark' : tone === 'good' ? 'text-brand-dark' : 'text-ink'
  return (
    <Card className="p-4">
      <p className={cn('tnum text-[26px] leading-none font-bold', colour)}>{value}</p>
      <p className="mt-1.5 text-[13px] text-muted">{label}</p>
    </Card>
  )
}

function LeadList() {
  const { values, page, set, setPage } = useUrlFilters({ status: '', priority: '', source: '', language: '', disposition: '', assigned_to: '' })
  const [moving, setMoving] = useState<Lead | null>(null)
  const q = useQuery({
    queryKey: ['leads', 'list', values, page],
    queryFn: () => api.get<Paged<Lead> & { counts: Record<string, number> }>('/leads', { ...values, page, page_size: 25 }),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  })
  const filtered = Object.values(values).some(Boolean)

  return (
    <>
      <FilterBar>
        <Select aria-label="Status" className="w-56" value={values.status} onChange={(e) => set({ status: e.target.value })} options={[{ value: 'open', label: 'Open (anything not closed)' }, ...labelledOptions(LEAD_STATUS)]} placeholder="All statuses" />
        <Select aria-label="Owner" className="w-48" value={values.assigned_to} onChange={(e) => set({ assigned_to: e.target.value })} options={[{ value: 'none', label: 'Nobody yet' }, { value: 'me', label: 'Mine' }]} placeholder="Anyone" />
        <Select aria-label="Priority" className="w-36" value={values.priority} onChange={(e) => set({ priority: e.target.value })} options={labelledOptions(LEAD_PRIORITY)} placeholder="Any priority" />
        <Select aria-label="Why" className="w-52" value={values.source} onChange={(e) => set({ source: e.target.value })} options={optionsOf(LEAD_SOURCES)} placeholder="Any reason" />
        <Select aria-label="Language" className="w-36" value={values.language} onChange={(e) => set({ language: e.target.value })} options={optionsOf(LANGUAGES)} placeholder="Any language" />
        <Select aria-label="Last outcome" className="w-48" value={values.disposition} onChange={(e) => set({ disposition: e.target.value })} options={optionsOf(LEAD_DISPOSITIONS)} placeholder="Any outcome" />
        {filtered ? (
          <Button variant="ghost" size="sm" onClick={() => set({ status: '', priority: '', source: '', language: '', disposition: '', assigned_to: '' })}>
            Clear filters
          </Button>
        ) : null}
      </FilterBar>

      {q.isError ? <ErrorBanner error={q.error} onRetry={() => void q.refetch()} className="mb-4" /> : null}
      <Card className={q.isPlaceholderData ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
        {q.isPending ? (
          <Loading />
        ) : q.data && !q.data.items.length ? (
          <EmptyState icon={PhoneCall} title="No leads match">
            Leads appear on their own when a signed-in customer stops part-way through the journey.
          </EmptyState>
        ) : q.data ? (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>Customer</Th>
                  <Th>Wants</Th>
                  <Th>Why we are calling</Th>
                  <Th>Status</Th>
                  <Th>With</Th>
                  <Th>Last outcome</Th>
                  <Th>Updated</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {q.data.items.map((lead) => (
                  <tr key={lead.id}>
                    <Td>
                      <Link to={`/applications/${lead.application_id}`} className="font-semibold text-ink hover:underline">
                        {lead.name ?? 'Name not given'}
                      </Link>
                      <span className="block text-[12px] text-muted">
                        {lead.phone ?? 'No number'} · {lead.city ?? '—'} · {languageLabel(lead.language)}
                      </span>
                    </Td>
                    <Td>
                      <span className="tnum font-semibold">{inr(lead.loan_amount)}</span>
                      <Meter pct={lead.progress_pct} tone="accent" className="mt-1.5 w-24" />
                      <span className="mt-0.5 block text-[11.5px] text-muted">{lead.progress_pct}% filled</span>
                    </Td>
                    <Td className="text-muted">{leadSource(lead.source)}</Td>
                    <Td>
                      <StatusBadge value={leadStatus(lead.status)} />
                      <span className="mt-1 block">
                        <StatusBadge value={leadPriority(lead.priority)} />
                      </span>
                    </Td>
                    <Td className="text-muted">{lead.assigned_to ?? 'Nobody yet'}</Td>
                    <Td className="text-muted">
                      {lead.disposition ? leadDisposition(lead.disposition) : '—'}
                      {lead.attempts ? <span className="block text-[11.5px]">{lead.attempts} tried</span> : null}
                    </Td>
                    <Td>
                      <Time iso={lead.last_contact_at ?? lead.created_at} relative className="text-muted" />
                    </Td>
                    <Td align="right">
                      <Button size="sm" variant="ghost" icon={PhoneForwarded} onClick={() => setMoving(lead)}>
                        Move
                      </Button>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={page} pageSize={q.data.page_size} total={q.data.total} onPage={setPage} />
          </>
        ) : null}
      </Card>

      <MoveModal lead={moving} onClose={() => setMoving(null)} />
    </>
  )
}

function MoveModal({ lead, onClose }: { lead: Lead | null; onClose: () => void }) {
  const qc = useQueryClient()
  const [staffId, setStaffId] = useState('')
  const agents = useQuery({
    queryKey: ['leads', 'agents'],
    queryFn: () => api.get<{ agents: { id: string; name: string; availability: string; languages: string[] }[] }>('/leads/agents/list'),
    enabled: !!lead,
  })
  const move = useMutation({
    mutationFn: () => api.post(`/leads/${lead?.id}/assign`, { staff_id: staffId || null }),
    onSuccess: () => {
      toast('Lead moved', 'good')
      qc.invalidateQueries({ queryKey: ['leads'] })
      setStaffId('')
      onClose()
    },
    onError: (e) => toast(errorText(e), 'critical'),
  })
  return (
    <Modal
      open={!!lead}
      onClose={onClose}
      title={`Move ${lead?.name ?? 'this lead'}`}
      subtitle="Leave the picker empty to let the engine choose whoever is free and speaks the language."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="ink" icon={PhoneForwarded} loading={move.isPending} onClick={() => move.mutate()}>
            {staffId ? 'Move to this person' : 'Let the engine pick'}
          </Button>
        </>
      }
    >
      <Select
        aria-label="Executive"
        value={staffId}
        onChange={(e) => setStaffId(e.target.value)}
        placeholder="Whoever is free (recommended)"
        options={(agents.data?.agents ?? []).map((a) => ({
          value: a.id,
          label: `${a.name} — ${a.availability}${a.languages.length ? ` (${a.languages.map(languageLabel).join(', ')})` : ''}`,
        }))}
      />
      <p className="mt-3 flex items-start gap-2 text-[12.5px] text-muted">
        <CircleDot size={14} className="mt-0.5 shrink-0" aria-hidden />
        Moving a lead by hand skips the daily and uncalled caps, so use it to unstick one lead, not to fill a queue.
      </p>
    </Modal>
  )
}
