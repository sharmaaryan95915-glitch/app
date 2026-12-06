import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Smartphone } from 'lucide-react'

import { BarList, BarsTable, ChartCard, MiniTable, PartsTable, SegmentedBar, TrendChart } from '../components/charts'
import { Card, EmptyState, ErrorBanner, Loading, PageHeader, Segmented } from '../components/ui'
import { api } from '../lib/api'
import { funnelItems, rankItems, SERIES, type Part } from '../lib/chart'
import { dayLabel, num, pct, periodText, share } from '../lib/format'
import { useUrlFilters } from '../lib/hooks'
import { appEvent, fieldLabel, languageLabel, PERIODS, platformLabel } from '../lib/labels'

interface InstallsData {
  total: number
  series: { date: string; installs: number }[]
  platforms: Record<string, number>
  sources: Record<string, number>
  campaigns: Record<string, number>
  languages: Record<string, number>
  app_versions: Record<string, number>
  conversion: { installs: number; signed_in: number; started_application: number }
  active_last_7_days: number
}

interface EventsData {
  events: { name: string; count: number }[]
  field_errors: Record<string, number>
}

const INSTALLS = [{ key: 'installs', label: 'Installs', color: SERIES[0] }]
const PLATFORM_ORDER = ['android', 'ios', 'web']

const sourceLabel = (s: string) => (s === 'organic' ? 'No campaign (organic)' : s)
const versionLabel = (v: string) => (v === 'unknown' ? 'Not reported' : `v${v}`)
const langLabel = (l: string) => (l === 'unknown' ? 'Not chosen yet' : languageLabel(l))

export default function Analytics() {
  const { values, set } = useUrlFilters({ days: '30' })
  const days = Number(values.days) || 30
  const installs = useQuery({
    queryKey: ['analytics', 'installs', days],
    queryFn: () => api.get<InstallsData>('/analytics/installs', { days }),
    placeholderData: keepPreviousData,
  })
  const events = useQuery({
    queryKey: ['analytics', 'events', days],
    queryFn: () => api.get<EventsData>('/analytics/events', { days }),
    placeholderData: keepPreviousData,
  })

  const header = (
    <PageHeader
      title="App analytics"
      subtitle="Where installs come from, which phones and languages people use, and what they do in the app. Loan numbers are on the Overview."
    />
  )
  const filters = (
    <div className="mb-5 flex flex-wrap items-center gap-3">
      <Segmented label="Period" value={values.days} onChange={(v) => set({ days: v })} options={PERIODS} />
      {installs.isFetching || events.isFetching ? <span className="text-[12.5px] text-muted">Refreshing…</span> : null}
    </div>
  )
  if (installs.isPending)
    return (
      <>
        {header}
        {filters}
        <Loading />
      </>
    )
  if (installs.isError)
    return (
      <>
        {header}
        {filters}
        <ErrorBanner error={installs.error} onRetry={() => void installs.refetch()} />
      </>
    )

  const d = installs.data
  const dim = installs.isPlaceholderData
  const c = d.conversion
  const funnel = funnelItems([
    { key: 'installs', label: 'Installed the app', value: c.installs },
    { key: 'signed_in', label: 'Signed in or guest', value: c.signed_in },
    { key: 'started', label: 'Started a loan application', value: c.started_application },
  ])
  const platforms: Part[] = PLATFORM_ORDER.map((p, i) => ({ key: p, label: platformLabel(p), value: d.platforms[p] ?? 0, color: SERIES[i] }))
  const sources = rankItems(d.sources, sourceLabel, 8)
  const campaigns = rankItems(d.campaigns, (k) => k, 8)
  const languages = rankItems(d.languages, langLabel, 8)
  const versions = rankItems(d.app_versions, versionLabel, 6)

  const ev = events.data
  const evDim = events.isPlaceholderData
  const usage = rankItems(Object.fromEntries((ev?.events ?? []).map((e) => [e.name, e.count])), appEvent, 12)
  const fieldErrors = rankItems(ev?.field_errors ?? {}, fieldLabel, 10)

  return (
    <>
      {header}
      {filters}

      {d.total === 0 ? (
        <Card className="mb-5">
          <EmptyState icon={Smartphone} title={`No new installs ${periodText(days)}`}>
            Installs are counted on the first open of the app. Try a longer period.
          </EmptyState>
        </Card>
      ) : null}

      <div className={`mb-5 grid gap-3 transition-opacity lg:grid-cols-[1fr_2fr] ${dim ? 'opacity-50' : ''}`}>
        <Card className="flex flex-col justify-between px-6 py-5">
          <div>
            <p className="text-[13px] font-semibold text-muted">New installs {periodText(days)}</p>
            <p className="mt-1 text-[56px] leading-none font-bold text-ink">{num(d.total)}</p>
            <p className="mt-2 text-[13px] text-muted">Counted on the first open of the app on a phone</p>
          </div>
          <dl className="mt-5 grid grid-cols-3 gap-3 border-t border-line pt-4 text-[13px]">
            <div>
              <dt className="text-muted">Signed in</dt>
              <dd className="text-[17px] font-bold">{pct(share(c.signed_in, c.installs))}</dd>
            </div>
            <div>
              <dt className="text-muted">Started a loan</dt>
              <dd className="text-[17px] font-bold">{pct(share(c.started_application, c.installs))}</dd>
            </div>
            <div>
              <dt className="text-muted">Opened this week</dt>
              <dd className="text-[17px] font-bold">{num(d.active_last_7_days)}</dd>
            </div>
          </dl>
        </Card>
        <ChartCard
          title="Installs per day"
          subtitle="First opens per day (IST)"
          table={<MiniTable head={['Day', 'Installs']} rows={d.series.map((r) => [dayLabel(r.date), num(r.installs)])} />}
        >
          <TrendChart data={d.series} series={INSTALLS} height={230} />
        </ChartCard>
      </div>

      <div className={`mb-5 grid gap-3 transition-opacity lg:grid-cols-3 ${dim ? 'opacity-50' : ''}`}>
        <ChartCard title="From install to loan application" subtitle="Hover a bar for the step's conversion" table={<BarsTable items={funnel} head={['Stage', 'Installs']} />}>
          <BarList items={funnel} labelWidth={150} />
        </ChartCard>
        <ChartCard title="Phones" subtitle="Platform of each new install" table={<PartsTable parts={platforms} />}>
          <div className="pt-6">
            <SegmentedBar parts={platforms} />
          </div>
          <p className="mt-6 text-[13px] text-muted">Most of Bharat is on Android: keep the app light for low-cost phones and slow networks.</p>
        </ChartCard>
        <ChartCard title="App versions" subtitle="Version on the last open. Old versions may miss fixes." table={<BarsTable items={versions} head={['Version', 'Installs']} />}>
          <BarList items={versions} labelWidth={110} />
        </ChartCard>
      </div>

      <div className={`mb-5 grid gap-3 transition-opacity lg:grid-cols-3 ${dim ? 'opacity-50' : ''}`}>
        <ChartCard title="Where installs come from" subtitle="UTM source on the install link" table={<BarsTable items={sources} head={['Source', 'Installs']} />}>
          <BarList items={sources} labelWidth={150} />
        </ChartCard>
        <ChartCard title="Campaigns" subtitle="UTM campaign, for installs that had one" table={<BarsTable items={campaigns} head={['Campaign', 'Installs']} />}>
          <BarList items={campaigns} labelWidth={150} emptyText="No campaign installs in this period." />
        </ChartCard>
        <ChartCard title="App language" subtitle="Language chosen on the phone" table={<BarsTable items={languages} head={['Language', 'Installs']} />}>
          <BarList items={languages} labelWidth={110} />
        </ChartCard>
      </div>

      {events.isError ? <ErrorBanner error={events.error} onRetry={() => void events.refetch()} className="mb-5" /> : null}
      <div className="grid gap-3 lg:grid-cols-[1.4fr_1fr]">
        <ChartCard title="What people do in the app" subtitle={`Actions recorded ${periodText(days)}, most common first`} table={<BarsTable items={usage} head={['Action', 'Times']} />} dimmed={evDim}>
          {events.isPending ? <Loading /> : <BarList items={usage} labelWidth={210} />}
        </ChartCard>
        <ChartCard
          title="Answers customers got wrong"
          subtitle="Fields that failed a check, in any channel. Frequent ones may need a clearer question."
          table={<BarsTable items={fieldErrors} head={['Field', 'Times']} />}
          dimmed={evDim}
        >
          {events.isPending ? <Loading /> : <BarList items={fieldErrors} labelWidth={150} emptyText="No failed answers in this period." />}
        </ChartCard>
      </div>
    </>
  )
}
