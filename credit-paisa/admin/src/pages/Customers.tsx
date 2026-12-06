import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { BadgeCheck, Users } from 'lucide-react'

import { Avatar, Badge, Card, EmptyState, ErrorBanner, FilterBar, Loading, PageHeader, Pagination, RowLink, SearchBox, Segmented, Table, Td, Th, Time } from '../components/ui'
import { api } from '../lib/api'
import { dateOnly } from '../lib/format'
import { useUrlFilters } from '../lib/hooks'
import { languageLabel } from '../lib/labels'
import type { Customer, Paged } from '../lib/types'

const KINDS = [
  { value: '', label: 'Everyone' },
  { value: 'registered', label: 'Signed in' },
  { value: 'guest', label: 'Guests' },
]

export default function Customers() {
  const { values, page, set, setPage } = useUrlFilters({ q: '', kind: '' })
  const q = useQuery({
    queryKey: ['customers', values, page],
    queryFn: () => api.get<Paged<Customer>>('/customers', { ...values, page, page_size: 25 }),
    placeholderData: keepPreviousData,
  })

  return (
    <>
      <PageHeader
        title="Customers"
        subtitle="Everyone who opened the app. Guests can apply without an account; signing in with a phone OTP or email links their applications."
      />
      <FilterBar>
        <SearchBox value={values.q} onChange={(v) => set({ q: v })} placeholder="Name, phone, email or city" />
        <Segmented label="Account type" value={values.kind} onChange={(v) => set({ kind: v })} options={KINDS} />
      </FilterBar>

      {q.isError ? <ErrorBanner error={q.error} onRetry={() => void q.refetch()} className="mb-4" /> : null}
      <Card className={q.isPlaceholderData ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
        {q.isPending ? (
          <Loading />
        ) : q.data && q.data.items.length === 0 ? (
          <EmptyState icon={Users} title="No customers match">
            Try another name, number or city.
          </EmptyState>
        ) : q.data ? (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>Customer</Th>
                  <Th>Phone</Th>
                  <Th>Email</Th>
                  <Th>Language</Th>
                  <Th>Location</Th>
                  <Th align="right">Applications</Th>
                  <Th>Joined</Th>
                  <Th>Last seen</Th>
                </tr>
              </thead>
              <tbody>
                {q.data.items.map((c) => (
                  <RowLink key={c.id} to={`/customers/${c.id}`} label={`Open customer ${c.name ?? c.phone ?? c.id}`}>
                    <Td>
                      <span className="flex items-center gap-3">
                        <Avatar name={c.name ?? (c.is_guest ? 'Guest' : null)} size={32} />
                        <span className="min-w-0">
                          <span className="block max-w-48 truncate font-medium">{c.name || (c.is_guest ? 'Guest' : 'No name yet')}</span>
                          <span className="flex flex-wrap gap-1 pt-0.5">
                            {c.is_guest ? <Badge>Guest</Badge> : <Badge tone="ink">Signed in</Badge>}
                            {c.status === 'blocked' ? <Badge tone="critical">Blocked</Badge> : null}
                            {c.deletion_requested_at ? <Badge tone="serious">Deletion asked</Badge> : null}
                          </span>
                        </span>
                      </span>
                    </Td>
                    <Td>
                      {c.phone ? (
                        <span className="tnum inline-flex items-center gap-1 whitespace-nowrap">
                          {c.phone}
                          {c.phone_verified ? <BadgeCheck size={15} className="text-good" aria-label="Verified" /> : null}
                        </span>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </Td>
                    <Td>
                      {c.email ? (
                        <span className="inline-flex max-w-56 items-center gap-1">
                          <span className="truncate">{c.email}</span>
                          {c.email_verified ? <BadgeCheck size={15} className="shrink-0 text-good" aria-label="Verified" /> : null}
                        </span>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </Td>
                    <Td>{languageLabel(c.language)}</Td>
                    <Td>
                      <span className="block whitespace-nowrap">{c.city ?? '—'}</span>
                      {c.state ? <span className="text-[12px] text-muted">{c.state}</span> : null}
                    </Td>
                    <Td align="right">{c.applications ?? 0}</Td>
                    <Td className="whitespace-nowrap text-muted">{dateOnly(c.created_at)}</Td>
                    <Td>
                      <Time iso={c.last_seen_at} relative className="text-muted" />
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
