import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Headset } from 'lucide-react'

import { SlaText } from '../components/bits'
import { Badge, Card, Checkbox, EmptyState, ErrorBanner, FilterBar, Loading, PageHeader, Pagination, RowLink, SearchBox, Segmented, Select, StatusBadge, Table, Td, Th, Time } from '../components/ui'
import { api } from '../lib/api'
import { useUrlFilters } from '../lib/hooks'
import { ACTIVE_TICKET_STATUSES, labelledOptions, optionsOf, priority, PRIORITY, TICKET_CATEGORY, ticketCategory, ticketStatus } from '../lib/labels'
import type { Paged, TicketRow } from '../lib/types'

interface TicketsResponse extends Paged<TicketRow> {
  counts: Record<string, number>
}

const ACTIVE = ACTIVE_TICKET_STATUSES.join(',')
const TABS = [
  { value: ACTIVE, label: 'Active' },
  { value: 'open', label: 'New' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'waiting_customer', label: 'Waiting on customer' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'closed', label: 'Closed' },
  { value: 'all', label: 'All' },
]

export default function Tickets() {
  const { values, page, set, setPage } = useUrlFilters({ status: ACTIVE, q: '', category: '', priority: '', assigned: '', sla: '' })
  const q = useQuery({
    queryKey: ['tickets', values, page],
    queryFn: () =>
      api.get<TicketsResponse>('/tickets', {
        status: values.status === 'all' ? undefined : values.status,
        q: values.q,
        category: values.category,
        priority: values.priority,
        assigned: values.assigned,
        sla_breached: values.sla === '1' ? true : undefined,
        page,
        page_size: 25,
      }),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  })
  const counts = q.data?.counts ?? {}
  const count = (v: string) => (v === 'all' ? Object.values(counts).reduce((a, b) => a + b, 0) : v.split(',').reduce((a, s) => a + (counts[s] ?? 0), 0))

  return (
    <>
      <PageHeader
        title="Queries & complaints"
        subtitle="Support requests from the app, Saathi and the help screen. Reply here: the customer gets a notification and sees the answer in the app."
      />
      <div className="mb-3">
        <Segmented label="Ticket status" value={values.status} onChange={(v) => set({ status: v })} options={TABS.map((t) => ({ ...t, count: count(t.value) }))} />
      </div>
      <FilterBar>
        <SearchBox value={values.q} onChange={(v) => set({ q: v })} placeholder="TKT number, subject, name or phone" />
        <Select aria-label="Category" className="w-44" value={values.category} onChange={(e) => set({ category: e.target.value })} options={optionsOf(TICKET_CATEGORY)} placeholder="Any category" />
        <Select aria-label="Priority" className="w-36" value={values.priority} onChange={(e) => set({ priority: e.target.value })} options={labelledOptions(PRIORITY)} placeholder="Any priority" />
        <Select
          aria-label="Assigned to"
          className="w-40"
          value={values.assigned}
          onChange={(e) => set({ assigned: e.target.value })}
          options={[
            { value: 'me', label: 'Assigned to me' },
            { value: 'none', label: 'Unassigned' },
          ]}
          placeholder="Anyone"
        />
        <div className="rounded-lg border border-line bg-white px-3 py-2">
          <Checkbox label="Past response time only" checked={values.sla === '1'} onChange={(on) => set({ sla: on ? '1' : '' })} />
        </div>
      </FilterBar>

      {q.isError ? <ErrorBanner error={q.error} onRetry={() => void q.refetch()} className="mb-4" /> : null}
      <Card className={q.isPlaceholderData ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
        {q.isPending ? (
          <Loading />
        ) : q.data && q.data.items.length === 0 ? (
          <EmptyState icon={Headset} title="No tickets here">
            {values.sla === '1' ? 'Nothing is past its response time. Well done.' : 'Try another tab or clear the filters.'}
          </EmptyState>
        ) : q.data ? (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>Ticket</Th>
                  <Th>Customer</Th>
                  <Th>Category</Th>
                  <Th>Priority</Th>
                  <Th>Status</Th>
                  <Th>Response</Th>
                  <Th>Assigned to</Th>
                  <Th>Raised</Th>
                </tr>
              </thead>
              <tbody>
                {q.data.items.map((t) => (
                  <RowLink key={t.id} to={`/tickets/${t.id}`} label={`Open ticket ${t.ref_no}`}>
                    <Td>
                      <span className="block font-semibold text-ink">{t.ref_no}</span>
                      <span className="block max-w-72 truncate text-[12.5px] text-muted">{t.subject}</span>
                    </Td>
                    <Td>
                      <span className="block max-w-40 truncate font-medium">{t.customer?.name || 'Guest'}</span>
                      <span className="tnum text-[12px] text-muted">{t.customer?.phone ?? '—'}</span>
                    </Td>
                    <Td>
                      {t.category === 'complaint' || t.category === 'grievance' ? (
                        <Badge tone="serious">{ticketCategory(t.category)}</Badge>
                      ) : (
                        <span className="whitespace-nowrap">{ticketCategory(t.category)}</span>
                      )}
                    </Td>
                    <Td>
                      <StatusBadge value={priority(t.priority)} />
                    </Td>
                    <Td>
                      <StatusBadge value={ticketStatus(t.status)} />
                    </Td>
                    <Td>
                      <SlaText ticket={t} />
                    </Td>
                    <Td className={t.assigned_to ? 'whitespace-nowrap' : 'text-muted'}>{t.assigned_to ?? 'Unassigned'}</Td>
                    <Td>
                      <Time iso={t.created_at} relative className="text-muted" />
                    </Td>
                  </RowLink>
                ))}
              </tbody>
            </Table>
            <Pagination page={page} pageSize={25} total={q.data.total} onPage={setPage} />
          </>
        ) : null}
      </Card>
    </>
  )
}
