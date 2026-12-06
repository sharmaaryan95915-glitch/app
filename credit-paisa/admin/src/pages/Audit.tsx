import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ScrollText } from 'lucide-react'
import { Link } from 'react-router'

import { Badge, Card, EmptyState, ErrorBanner, FilterBar, Loading, PageHeader, Pagination, SearchBox, Select, Table, Td, Th, Time } from '../components/ui'
import { api } from '../lib/api'
import { useUrlFilters } from '../lib/hooks'
import { auditAction } from '../lib/labels'
import type { AuditEntry, Paged } from '../lib/types'

interface AuditResponse extends Paged<AuditEntry> {
  actions: string[]
}

const LINKS: Record<string, (id: string) => string> = {
  application: (id) => `/applications/${id}`,
  customer: (id) => `/customers/${id}`,
  ticket: (id) => `/tickets/${id}`,
  conversation: (id) => `/conversations/${id}?status=all`,
}
const ENTITY: Record<string, string> = {
  application: 'Application',
  customer: 'Customer',
  ticket: 'Ticket',
  conversation: 'Chat',
  lender: 'Lender',
  staff: 'Staff',
  setting: 'Setting',
}

function details(d: Record<string, unknown> | null): string {
  if (!d) return ''
  return Object.entries(d)
    .map(([k, v]) => {
      if (v && typeof v === 'object' && !Array.isArray(v) && 'from' in v && 'to' in v) {
        const c = v as { from: unknown; to: unknown }
        return `${k}: ${JSON.stringify(c.from)} → ${JSON.stringify(c.to)}`
      }
      return `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`
    })
    .join(' · ')
}

export default function Audit() {
  const { values, page, set, setPage } = useUrlFilters({ action: '', actor: '' })
  const q = useQuery({
    queryKey: ['audit', values, page],
    queryFn: () => api.get<AuditResponse>('/audit', { ...values, page, page_size: 50 }),
    placeholderData: keepPreviousData,
  })
  return (
    <>
      <PageHeader
        title="Audit log"
        subtitle="Who did what and when: sign-ins, views of personal data, downloads, lender and setting changes, replies and reminders. Entries cannot be edited or deleted here."
      />
      <FilterBar>
        <Select
          aria-label="Action"
          className="w-64"
          value={values.action}
          onChange={(e) => set({ action: e.target.value })}
          options={(q.data?.actions ?? []).map((a) => ({ value: a, label: auditAction(a) }))}
          placeholder="All actions"
        />
        <SearchBox value={values.actor} onChange={(v) => set({ actor: v })} placeholder="Who (staff or customer name)" />
      </FilterBar>
      {q.isError ? <ErrorBanner error={q.error} onRetry={() => void q.refetch()} className="mb-4" /> : null}
      <Card className={q.isPlaceholderData ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
        {q.isPending ? (
          <Loading />
        ) : q.data && q.data.items.length === 0 ? (
          <EmptyState icon={ScrollText} title="Nothing recorded for these filters" />
        ) : q.data ? (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>When</Th>
                  <Th>Who</Th>
                  <Th>What</Th>
                  <Th>Record</Th>
                  <Th>Details</Th>
                  <Th>IP address</Th>
                </tr>
              </thead>
              <tbody>
                {q.data.items.map((e) => {
                  const link = e.entity_type && e.entity_id ? LINKS[e.entity_type]?.(e.entity_id) : undefined
                  const record = e.entity_type ? `${ENTITY[e.entity_type] ?? e.entity_type}${e.entity_id ? ` ${e.entity_id.slice(0, 8)}` : ''}` : '—'
                  const text = details(e.details)
                  return (
                    <tr key={e.id}>
                      <Td>
                        <Time iso={e.at} className="text-muted" />
                      </Td>
                      <Td>
                        <span className="block max-w-48 truncate font-medium">{e.actor_name ?? '—'}</span>
                        <span className="text-[12px] text-muted">{e.actor_type === 'staff' ? 'Staff' : e.actor_type === 'customer' ? 'Customer' : 'System'}</span>
                      </Td>
                      <Td>
                        {e.action === 'login_failed' ? <Badge tone="critical">{auditAction(e.action)}</Badge> : <span className="whitespace-nowrap">{auditAction(e.action)}</span>}
                      </Td>
                      <Td className="whitespace-nowrap">
                        {link ? (
                          <Link to={link} className="font-semibold text-ink hover:underline">
                            {record}
                          </Link>
                        ) : (
                          <span className="text-muted">{record}</span>
                        )}
                      </Td>
                      <Td className="max-w-md">
                        <span className="line-clamp-2 font-mono text-[12px] text-muted" title={text}>
                          {text || '—'}
                        </span>
                      </Td>
                      <Td className="tnum text-[12.5px] text-muted">{e.ip ?? '—'}</Td>
                    </tr>
                  )
                })}
              </tbody>
            </Table>
            <Pagination page={page} pageSize={50} total={q.data.total} onPage={setPage} />
          </>
        ) : null}
      </Card>
    </>
  )
}
