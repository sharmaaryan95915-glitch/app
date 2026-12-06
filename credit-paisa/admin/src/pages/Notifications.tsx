import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Bell, Mail, MessageCircle, Send, Smartphone, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router'

import { Card, EmptyState, ErrorBanner, FilterBar, Loading, PageHeader, Pagination, Segmented, Select, StatusBadge, Table, Td, Th, Time } from '../components/ui'
import { api } from '../lib/api'
import { num, pct, share } from '../lib/format'
import { useUrlFilters } from '../lib/hooks'
import { labelledOptions, NOTIF_CHANNELS, NOTIF_STATUS, notifChannel, notifStatus, optionsOf, PERIODS, TEMPLATES, templateLabel } from '../lib/labels'
import type { Notification, Paged } from '../lib/types'

interface OutboxResponse extends Paged<Notification> {
  by_channel: Record<string, { sent: number; failed: number; queued: number; skipped: number; clicked: number }>
}

const ICONS: Record<string, LucideIcon> = { push: Smartphone, whatsapp: MessageCircle, sms: Send, email: Mail }

export default function Notifications() {
  const { values, page, set, setPage } = useUrlFilters({ days: '7', channel: '', status: '', template: '' })
  const q = useQuery({
    queryKey: ['notifications', values, page],
    queryFn: () => api.get<OutboxResponse>('/notifications', { ...values, page, page_size: 50 }),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  })
  const stats = q.data?.by_channel ?? {}

  return (
    <>
      <PageHeader
        title="Messages sent"
        subtitle="Every login code, reminder and update sent to customers by app notification, WhatsApp, SMS or email, with delivery status and whether the link was opened."
      />
      <FilterBar>
        <Segmented label="Period" value={values.days} onChange={(v) => set({ days: v })} options={PERIODS} />
        <Select aria-label="Channel" className="w-40" value={values.channel} onChange={(e) => set({ channel: e.target.value })} options={optionsOf(NOTIF_CHANNELS)} placeholder="Any channel" />
        <Select aria-label="Status" className="w-36" value={values.status} onChange={(e) => set({ status: e.target.value })} options={labelledOptions(NOTIF_STATUS)} placeholder="Any status" />
        <Select aria-label="Message type" className="w-48" value={values.template} onChange={(e) => set({ template: e.target.value })} options={optionsOf(TEMPLATES)} placeholder="Any message" />
      </FilterBar>

      <div className={`mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4 ${q.isPlaceholderData ? 'opacity-60' : ''}`}>
        {Object.keys(NOTIF_CHANNELS).map((ch) => {
          const s = stats[ch] ?? { sent: 0, failed: 0, queued: 0, skipped: 0, clicked: 0 }
          const Icon = ICONS[ch] ?? Bell
          const attempted = s.sent + s.failed
          return (
            <div key={ch} className="rounded-xl border border-line bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(11,42,111,0.05)]">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-semibold text-muted">{notifChannel(ch)}</span>
                <span className="flex size-7 items-center justify-center rounded-lg bg-ink-soft text-ink">
                  <Icon size={15} aria-hidden />
                </span>
              </div>
              <div className="mt-1.5 text-[26px] leading-tight font-bold">{num(s.sent)}</div>
              <div className="mt-0.5 text-[12.5px] text-muted">
                delivered · {pct(share(s.clicked, s.sent), 0)} opened
                {s.failed ? <span className="text-critical"> · {num(s.failed)} failed ({pct(share(s.failed, attempted), 0)})</span> : null}
              </div>
            </div>
          )
        })}
      </div>

      {q.isError ? <ErrorBanner error={q.error} onRetry={() => void q.refetch()} className="mb-4" /> : null}
      <Card className={q.isPlaceholderData ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
        {q.isPending ? (
          <Loading />
        ) : q.data && q.data.items.length === 0 ? (
          <EmptyState icon={Bell} title="No messages match">
            Try a longer period or clear the filters.
          </EmptyState>
        ) : q.data ? (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>Sent</Th>
                  <Th>Message</Th>
                  <Th>Channel</Th>
                  <Th>To</Th>
                  <Th>Status</Th>
                  <Th>Opened</Th>
                  <Th>Application</Th>
                </tr>
              </thead>
              <tbody>
                {q.data.items.map((n) => (
                  <tr key={n.id}>
                    <Td>
                      <Time iso={n.created_at} className="text-muted" />
                    </Td>
                    <Td className="max-w-[420px]">
                      <span className="block font-medium">
                        {templateLabel(n.template)}
                        {n.language ? <span className="font-normal text-muted"> · {n.language.toUpperCase()}</span> : null}
                      </span>
                      <span className="line-clamp-2 text-[12.5px] text-muted" title={n.body}>
                        {n.body}
                      </span>
                    </Td>
                    <Td className="whitespace-nowrap">{notifChannel(n.channel)}</Td>
                    <Td className="tnum max-w-48 truncate text-muted">{n.channel === 'push' ? 'App' : (n.to ?? '—')}</Td>
                    <Td>
                      <StatusBadge value={notifStatus(n.status)} />
                      {n.error ? <span className="mt-1 block max-w-56 text-[12px] text-critical">{n.error}</span> : null}
                    </Td>
                    <Td>{n.clicked_at ? <Time iso={n.clicked_at} relative className="text-good" /> : <span className="text-muted">—</span>}</Td>
                    <Td>
                      {n.application_id ? (
                        <Link to={`/applications/${n.application_id}`} className="font-semibold whitespace-nowrap text-ink hover:underline">
                          Open
                        </Link>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={page} pageSize={50} total={q.data.total} onPage={setPage} />
          </>
        ) : null}
      </Card>
    </>
  )
}
