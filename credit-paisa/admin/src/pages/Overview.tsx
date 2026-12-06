import { keepPreviousData, useQuery } from '@tanstack/react-query'
import {
  Activity,
  BadgeIndianRupee,
  CircleCheck,
  CircleX,
  Footprints,
  Headset,
  Landmark,
  Megaphone,
  MessagesSquare,
  Smartphone,
  TriangleExclamationPoint,
} from 'lucide-react'
import { Link } from 'react-router'

import { BarList, BarsTable, ChartCard, MiniTable, PartsTable, SegmentedBar, TrendChart } from '../components/charts'
import { Card, CardHeader, ErrorBanner, Loading, PageHeader, Segmented, Stat, Time } from '../components/ui'
import { api } from '../lib/api'
import { funnelItems, OTHER, rankItems, SERIES, type Part } from '../lib/chart'
import { eventDetail, eventIcon } from '../lib/events'
import { dayLabel, inrShort, num, pct, periodText } from '../lib/format'
import { useUrlFilters } from '../lib/hooks'
import { channelLabel, employmentLabel, eventLabel, languageLabel, PERIODS, purposeLabel, stepLabel } from '../lib/labels'
import type { LiveEvent, Overview as OverviewData } from '../lib/types'


// Colours follow the entity, so filtering a period never repaints a tier.
const TIERS: Part[] = [
  { key: 'Tier 1', label: 'Tier 1', value: 0, color: SERIES[2] },
  { key: 'Tier 2', label: 'Tier 2', value: 0, color: SERIES[0] },
  { key: 'Tier 3', label: 'Tier 3', value: 0, color: SERIES[1] },
  { key: 'Unknown', label: 'Pincode not given yet', value: 0, color: OTHER },
]

const TREND = [
  { key: 'installs', label: 'App installs', color: SERIES[0] },
  { key: 'started', label: 'Applications started', color: SERIES[1] },
  { key: 'offers', label: 'Got offers', color: SERIES[2] },
  { key: 'lender', label: 'Went to a lender', color: SERIES[3] },
]

function LiveFeed() {
  const q = useQuery({
    queryKey: ['live'],
    queryFn: () => api.get<{ events: LiveEvent[] }>('/live', { limit: 10 }),
    refetchInterval: 15_000,
  })
  return (
    <Card className="flex flex-col">
      <CardHeader icon={Activity} title="Live activity" subtitle="Updates every 15 seconds" />
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <div className="px-5 pb-4">
          <ErrorBanner error={q.error} onRetry={() => void q.refetch()} />
        </div>
      ) : (
        <ul className="flex flex-col px-2 pb-3">
          {q.data.events.map((e) => {
            const Icon = eventIcon(e.type)
            return (
              <li key={e.id}>
                <Link to={`/applications/${e.application_id}`} className="flex items-start gap-3 rounded-lg px-3 py-2 hover:bg-page">
                  <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-ink-soft text-ink">
                    <Icon size={15} aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-medium text-text">
                      {eventLabel(e.type)}
                      {eventDetail(e) ? <span className="font-normal text-muted"> · {eventDetail(e)}</span> : null}
                    </span>
                    <span className="block truncate text-[12px] text-muted">
                      {e.ref_no}
                      {e.city ? ` · ${e.city}` : ''}
                    </span>
                  </span>
                  <Time iso={e.at} relative className="text-[12px] text-faint" />
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}

export default function Overview() {
  const { values, set } = useUrlFilters({ days: '30' })
  const days = Number(values.days) || 30
  const q = useQuery({
    queryKey: ['overview', days],
    queryFn: () => api.get<OverviewData>('/overview', { days }),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  })

  const header = (
    <PageHeader
      title="Overview"
      subtitle="How customers are moving through Credit Paisa, from install to disbursal. All times are IST."
    />
  )
  const filters = (
    <div className="mb-5 flex flex-wrap items-center gap-3">
      <Segmented label="Period" value={values.days} onChange={(v) => set({ days: v })} options={PERIODS} />
      {q.isFetching ? <span className="text-[12.5px] text-muted">Refreshing…</span> : null}
    </div>
  )

  if (q.isPending)
    return (
      <>
        {header}
        {filters}
        <Loading />
      </>
    )
  if (q.isError)
    return (
      <>
        {header}
        <ErrorBanner error={q.error} onRetry={() => void q.refetch()} />
      </>
    )

  const d = q.data
  const k = d.kpis
  const dim = q.isPlaceholderData
  const funnel = funnelItems(d.funnel)
  const stops = d.dropoff_by_step.map((s) => ({ key: s.step, label: stepLabel(s.step), value: s.count, to: `/dropoffs?step=${s.step}` }))
  const channels: Part[] = ['voice', 'form', 'chat'].map((c, i) => ({ key: c, label: channelLabel(c), value: d.channels[c] ?? 0, color: SERIES[i] }))
  const tiers: Part[] = TIERS.map((t) => ({ ...t, value: d.tiers[t.key] ?? 0 }))
  const platforms: Part[] = ['android', 'ios', 'web'].map((p, i) => ({ key: p, label: p === 'ios' ? 'iPhone' : p === 'android' ? 'Android' : 'Web', value: d.platforms[p] ?? 0, color: SERIES[i] }))
  const languages = rankItems(d.languages, languageLabel, 7, (l) => `/applications?language=${l}`)
  const purposes = rankItems(d.purposes, purposeLabel, 8, (p) => (p === 'unknown' ? undefined : `/applications?purpose=${p}`))
  const employment = rankItems(d.employment, employmentLabel, 8)
  const cities = d.top_cities.map((c) => ({ key: c.city, label: c.city, value: c.count }))

  return (
    <>
      {header}
      {filters}

      {/* Needs a person now */}
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat label="Stuck right now" value={num(k.stuck_now)} sub="Idle 30+ min mid-application" icon={Footprints} tone={k.stuck_now ? 'serious' : 'good'} to="/dropoffs" />
        <Stat label="Chats waiting for a person" value={num(k.conversations_waiting)} sub={`${num(k.conversations_human)} being handled by staff`} icon={MessagesSquare} tone={k.conversations_waiting ? 'critical' : 'good'} to="/conversations?status=escalated" />
        <Stat label="Tickets past response time" value={num(k.sla_breached)} sub={`${num(k.open_tickets)} open in total`} icon={Headset} tone={k.sla_breached ? 'critical' : 'good'} to="/tickets?sla=1" />
        <Stat label="Open complaints & grievances" value={num(k.complaints_open)} sub="Resolve within 30 days (RBI)" icon={TriangleExclamationPoint} tone={k.complaints_open ? 'warn' : 'good'} to="/tickets?category=complaint" />
      </div>

      {/* Headline + volume */}
      <div className={`mb-5 grid gap-3 transition-opacity lg:grid-cols-[1.2fr_2fr] ${dim ? 'opacity-50' : ''}`}>
        <Card className="flex flex-col justify-between px-6 py-5">
          <div>
            <p className="text-[13px] font-semibold text-muted">Applications started {periodText(days)}</p>
            <p className="mt-1 text-[56px] leading-none font-bold text-ink">{num(k.applications_started)}</p>
          </div>
          <dl className="mt-5 grid grid-cols-3 gap-3 border-t border-line pt-4 text-[13px]">
            <div>
              <dt className="text-muted">By voice</dt>
              <dd className="text-[17px] font-bold">{pct(k.voice_share)}</dd>
            </div>
            <div>
              <dt className="text-muted">Finished details</dt>
              <dd className="text-[17px] font-bold">{pct(k.completion_rate)}</dd>
            </div>
            <div>
              <dt className="text-muted">New customers</dt>
              <dd className="text-[17px] font-bold">{num(k.new_customers)}</dd>
            </div>
          </dl>
        </Card>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <Stat label="App installs" value={num(k.installs)} sub={`${num(k.registered_customers)} signed up with phone or email`} icon={Smartphone} />
          <Stat label="Shown lender offers" value={num(k.offers_shown)} sub={`${pct((100 * k.offers_shown) / Math.max(1, k.applications_started))} of applications started`} icon={BadgeIndianRupee} />
          <Stat label="Went to a lender" value={num(k.went_to_lender)} sub="Opened a lender's tracked link" icon={Landmark} />
          <Stat label="Loans disbursed" value={num(k.disbursed)} sub={`${inrShort(k.disbursed_amount)} reported by lenders`} icon={CircleCheck} tone="good" />
          <Stat label="Reminders sent" value={num(k.nudges_sent)} sub={`${pct(k.nudge_click_rate)} opened the resume link`} icon={Megaphone} to="/dropoffs" />
          <Stat label="No lender matched" value={num(k.no_offers)} sub="Review lender rules for gaps" icon={CircleX} tone={k.no_offers ? 'warn' : undefined} to="/applications?status=no_offers" />
        </div>
      </div>

      <div className="mb-5 grid gap-3 xl:grid-cols-[1fr_1.35fr]">
        <ChartCard title="Loan funnel" subtitle={`Customers at each stage ${periodText(days)}. Hover a bar for step conversion.`} table={<BarsTable items={funnel} head={['Stage', 'Customers']} />} dimmed={dim}>
          <BarList items={funnel} labelWidth={160} />
        </ChartCard>
        <ChartCard
          title="Daily activity"
          subtitle="Count per day (IST)"
          dimmed={dim}
          table={<MiniTable head={['Day', ...TREND.map((t) => t.label)]} rows={d.series.map((r) => [dayLabel(r.date), num(r.installs), num(r.started), num(r.offers), num(r.lender)])} />}
        >
          <TrendChart data={d.series} series={TREND} />
        </ChartCard>
      </div>

      <div className="mb-5 grid gap-3 lg:grid-cols-3">
        <ChartCard title="Where customers stop" subtitle="Unfinished applications idle 30+ minutes, by step. Click a step to see them." table={<BarsTable items={stops} head={['Step', 'Customers']} />} dimmed={dim}>
          <BarList items={stops} labelWidth={130} emptyText="Nobody is stuck right now." />
        </ChartCard>
        <ChartCard title="How customers apply" subtitle="Channel the application started on" table={<PartsTable parts={channels} />} dimmed={dim}>
          <div className="pt-6">
            <SegmentedBar parts={channels} />
          </div>
          <p className="mt-6 text-[13px] text-muted">
            Voice is the default. Customers can switch to the form or chat at any step without losing answers.
          </p>
        </ChartCard>
        <ChartCard title="Languages" subtitle="Language of each application" table={<BarsTable items={languages} head={['Language', 'Applications']} />} dimmed={dim}>
          <BarList items={languages} labelWidth={100} />
        </ChartCard>
      </div>

      <div className="mb-5 grid gap-3 lg:grid-cols-3">
        <ChartCard title="Loan purpose" table={<BarsTable items={purposes} head={['Purpose', 'Applications']} />} dimmed={dim}>
          <BarList items={purposes} labelWidth={125} />
        </ChartCard>
        <ChartCard title="Type of work" table={<BarsTable items={employment} head={['Work type', 'Applications']} />} dimmed={dim}>
          <BarList items={employment} labelWidth={160} />
        </ChartCard>
        <ChartCard title="Top cities" subtitle="From the pincode customers gave" table={<BarsTable items={cities} head={['City', 'Applications']} />} dimmed={dim}>
          <BarList items={cities} labelWidth={130} />
        </ChartCard>
      </div>

      <div className="grid gap-3 lg:grid-cols-[1fr_1fr_1.25fr]">
        <div className="flex flex-col gap-3">
          <ChartCard title="City tier" subtitle="Tier 2 and 3 are the focus market" table={<PartsTable parts={tiers} />} dimmed={dim}>
            <div className="pt-6">
              <SegmentedBar parts={tiers} />
            </div>
          </ChartCard>
          <ChartCard title="App installs by platform" table={<PartsTable parts={platforms} />} dimmed={dim}>
            <div className="pt-6">
              <SegmentedBar parts={platforms} />
            </div>
          </ChartCard>
        </div>
        <Card className="px-5 py-4">
          <h2 className="text-[15px] font-semibold">What to do next</h2>
          <ul className="mt-3 flex flex-col gap-2.5 text-[13.5px] leading-snug">
            <li>
              <Link className="font-semibold text-ink hover:underline" to="/conversations?status=escalated">
                Answer chats waiting for a person
              </Link>
              <span className="block text-muted">Saathi hands over when a customer asks for a human or is unhappy.</span>
            </li>
            <li>
              <Link className="font-semibold text-ink hover:underline" to="/dropoffs?contactable=yes">
                Remind customers who stopped midway
              </Link>
              <span className="block text-muted">Reminders go out automatically outside quiet hours (set in Settings); you can also send one now.</span>
            </li>
            <li>
              <Link className="font-semibold text-ink hover:underline" to="/tickets?sla=1">
                Clear overdue tickets
              </Link>
              <span className="block text-muted">Complaints about lenders asking for upfront fees are high priority.</span>
            </li>
            <li>
              <Link className="font-semibold text-ink hover:underline" to="/lenders">
                Check lender links and rules
              </Link>
              <span className="block text-muted">Paste each partner's UTM link and test a sample profile before going live.</span>
            </li>
          </ul>
        </Card>
        <LiveFeed />
      </div>
    </>
  )
}
