import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { CirclePause, Download, FileText } from 'lucide-react'
import { useState } from 'react'

import { ChannelTag } from '../components/bits'
import { Button, Card, EmptyState, ErrorBanner, FilterBar, Loading, Meter, PageHeader, Pagination, RowLink, SearchBox, Select, StatusBadge, Table, Td, Th, Time } from '../components/ui'
import { api, download, errorText } from '../lib/api'
import { useAuth } from '../lib/auth'
import { inr, inrShort } from '../lib/format'
import { useUrlFilters } from '../lib/hooks'
import { appStatus, CHANNELS, LANGUAGES, optionsOf, PURPOSES, purposeLabel, STEP_ORDER, stepLabel } from '../lib/labels'
import { toast } from '../lib/toast'
import type { Application, Paged } from '../lib/types'

const STATUS_OPTIONS = [
  { value: 'draft,in_progress', label: 'Unfinished' },
  { value: 'offers_ready', label: 'Offers ready' },
  { value: 'no_offers', label: 'No lender matched' },
  { value: 'redirected,applied,approved,disbursed,rejected', label: 'Went to a lender' },
  { value: 'disbursed', label: 'Disbursed' },
  { value: 'rejected', label: 'Rejected by lender' },
  { value: 'expired', label: 'Expired' },
]
const DAY_OPTIONS = [
  { value: '1', label: 'Started today' },
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
]

export default function Applications() {
  const { can } = useAuth()
  const { values, page, set, setPage } = useUrlFilters({ q: '', status: '', step: '', channel: '', language: '', purpose: '', days: '' })
  const [exporting, setExporting] = useState(false)
  const q = useQuery({
    queryKey: ['applications', values, page],
    queryFn: () => api.get<Paged<Application>>('/applications', { ...values, page, page_size: 25 }),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  })
  const filtered = Object.values(values).some(Boolean)

  const exportCsv = async () => {
    setExporting(true)
    try {
      await download('/exports/applications.csv', { days: values.days || 3650 }, 'applications.csv')
    } catch (e) {
      toast(errorText(e), 'critical')
    } finally {
      setExporting(false)
    }
  }

  return (
    <>
      <PageHeader
        title="Applications"
        subtitle="Every loan application, newest activity first. Open one to see answers, offers, lender clicks and the full timeline."
        actions={
          can('exports') ? (
            <Button icon={Download} onClick={exportCsv} loading={exporting}>
              Download CSV
            </Button>
          ) : null
        }
      />
      <FilterBar>
        <Select aria-label="Period" className="w-40" value={values.days} onChange={(e) => set({ days: e.target.value })} options={DAY_OPTIONS} placeholder="Any time" />
        <SearchBox value={values.q} onChange={(v) => set({ q: v })} placeholder="Ref no., name, phone, email or city" />
        <Select aria-label="Status" className="w-48" value={values.status} onChange={(e) => set({ status: e.target.value })} options={STATUS_OPTIONS} placeholder="All statuses" />
        <Select aria-label="Step" className="w-44" value={values.step} onChange={(e) => set({ step: e.target.value })} options={STEP_ORDER.map((s) => ({ value: s, label: `At: ${stepLabel(s)}` }))} placeholder="Any step" />
        <Select aria-label="Channel" className="w-36" value={values.channel} onChange={(e) => set({ channel: e.target.value })} options={optionsOf(CHANNELS)} placeholder="Any channel" />
        <Select aria-label="Language" className="w-36" value={values.language} onChange={(e) => set({ language: e.target.value })} options={optionsOf(LANGUAGES)} placeholder="Any language" />
        <Select aria-label="Loan purpose" className="w-44" value={values.purpose} onChange={(e) => set({ purpose: e.target.value })} options={optionsOf(PURPOSES)} placeholder="Any purpose" />
        {filtered ? (
          <Button variant="ghost" size="sm" onClick={() => set({ q: '', status: '', step: '', channel: '', language: '', purpose: '', days: '' })}>
            Clear filters
          </Button>
        ) : null}
      </FilterBar>

      {q.isError ? <ErrorBanner error={q.error} onRetry={() => void q.refetch()} className="mb-4" /> : null}
      <Card className={q.isPlaceholderData ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
        {q.isPending ? (
          <Loading />
        ) : q.data && q.data.items.length === 0 ? (
          <EmptyState icon={FileText} title="No applications match">
            Try a different search or clear the filters.
          </EmptyState>
        ) : q.data ? (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>Application</Th>
                  <Th>Customer</Th>
                  <Th>Loan</Th>
                  <Th>Status</Th>
                  <Th>Progress</Th>
                  <Th>Applied by · place</Th>
                  <Th align="right">Offers</Th>
                  <Th>Last active</Th>
                </tr>
              </thead>
              <tbody>
                {q.data.items.map((a) => (
                  <RowLink key={a.id} to={`/applications/${a.id}`} label={`Open application ${a.ref_no}`}>
                    <Td>
                      <span className="block font-semibold text-ink">{a.ref_no}</span>
                      <Time iso={a.created_at} className="text-[12px] text-muted" />
                    </Td>
                    <Td>
                      <span className="block max-w-44 truncate font-medium">{a.customer?.name || (a.customer?.is_guest ? 'Guest' : '—')}</span>
                      <span className="tnum text-[12px] text-muted">{a.customer?.phone ?? a.customer?.email ?? 'No contact yet'}</span>
                    </Td>
                    <Td>
                      <span className="block whitespace-nowrap">{purposeLabel(a.loan_purpose)}</span>
                      <span className="tnum text-[12px] text-muted">{a.loan_amount ? inr(a.loan_amount) : '—'}</span>
                    </Td>
                    <Td>
                      <StatusBadge value={appStatus(a.status)} />
                    </Td>
                    <Td className="min-w-32">
                      <span className="mb-1 block text-[12.5px] whitespace-nowrap text-muted">
                        {stepLabel(a.current_step)} · {a.progress_pct}%
                      </span>
                      <Meter pct={a.progress_pct} tone={a.progress_pct >= 100 ? 'good' : 'ink'} />
                    </Td>
                    <Td>
                      <ChannelTag channel={a.channel} language={a.language} className="text-text" />
                      <span className="block text-[12px] whitespace-nowrap text-muted">
                        {a.city ?? 'Pincode not given'}
                        {a.city_tier ? ` · Tier ${a.city_tier}` : ''}
                      </span>
                    </Td>
                    <Td align="right">
                      {a.eligible_count ? (
                        <>
                          <span className="block font-semibold">{a.eligible_count}</span>
                          <span className="text-[12px] whitespace-nowrap text-muted">up to {inrShort(a.best_offer_amount)}</span>
                        </>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </Td>
                    <Td>
                      <Time iso={a.last_activity_at} relative className="block" />
                      <span className="inline-flex items-center gap-1 text-[12px] whitespace-nowrap text-muted">
                        {a.nudges_paused ? (
                          <>
                            <CirclePause size={13} aria-hidden /> Reminders paused
                          </>
                        ) : a.nudge_count ? (
                          `${a.nudge_count} reminder${a.nudge_count > 1 ? 's' : ''} sent`
                        ) : (
                          'No reminders'
                        )}
                      </span>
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
