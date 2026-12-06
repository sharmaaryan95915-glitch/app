import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BellRing, Footprints, Moon, PhoneOff, Play, Send, Settings2, UserCheck } from 'lucide-react'
import { Link } from 'react-router'

import { ChannelTag } from '../components/bits'
import { BarList, BarsTable, ChartCard, PartsTable, SegmentedBar } from '../components/charts'
import { Badge, Button, ButtonLink, Card, EmptyState, ErrorBanner, FilterBar, Loading, Meter, Notice, PageHeader, Pagination, RowLink, Segmented, Select, Stat, Table, Td, Th, Time } from '../components/ui'
import { api, errorText } from '../lib/api'
import { useAuth } from '../lib/auth'
import { rankItems, SERIES, type Part } from '../lib/chart'
import { hourLabel, minutesLabel, num, pct, relTime, share } from '../lib/format'
import { useUrlFilters } from '../lib/hooks'
import { channelLabel, fieldLabel, STEP_ORDER, stepLabel } from '../lib/labels'
import { toast } from '../lib/toast'
import type { DropoffItem, NudgeSettings, Paged } from '../lib/types'

interface DropoffsResponse extends Paged<DropoffItem> {
  summary: {
    stuck: number
    contactable: number
    by_step: { step: string; count: number }[]
    by_channel: Record<string, number>
    reminders_sent: number
    top_error_fields: Record<string, number>
    quiet_hours_now: boolean
  }
}

const IDLE = [
  { value: '30', label: '30+ min' },
  { value: '120', label: '2+ hours' },
  { value: '1440', label: '1+ day' },
  { value: '10080', label: '7+ days' },
]

const IDLE_TEXT: Record<string, string> = { '30': '30+ minutes', '120': '2+ hours', '1440': '1+ day', '10080': '7+ days' }

function schedule(s: NudgeSettings | undefined): string {
  if (!s) return '—'
  if (!s.enabled) return 'Off'
  return s.delays_minutes.map((m) => minutesLabel(m)).join(', ')
}

export default function Dropoffs() {
  const { can } = useAuth()
  const qc = useQueryClient()
  const { values, page, set, setPage } = useUrlFilters({ idle: '30', step: '', reach: '' })
  const q = useQuery({
    queryKey: ['dropoffs', values, page],
    queryFn: () =>
      api.get<DropoffsResponse>('/dropoffs', {
        idle_minutes: values.idle,
        step: values.step,
        contactable: values.reach === '' ? undefined : values.reach === 'yes',
        page,
        page_size: 25,
      }),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  })
  const cfg = useQuery({
    queryKey: ['nudge-settings'],
    queryFn: () => api.get<{ settings: NudgeSettings }>('/nudges/settings'),
    enabled: can('nudges'),
  })

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['dropoffs'] })
    void qc.invalidateQueries({ queryKey: ['overview'] })
  }
  const run = useMutation({
    mutationFn: () => api.post<{ sent: number; skipped: number; expired: number; quiet_hours: boolean }>('/nudges/run'),
    onSuccess: (r) => {
      toast(
        r.quiet_hours
          ? `Quiet hours: nothing sent.${r.expired ? ` ${r.expired} old applications expired.` : ''}`
          : `${r.sent} reminders sent, ${r.skipped} skipped${r.expired ? `, ${r.expired} expired` : ''}`,
      )
      refresh()
    },
    onError: (e) => toast(errorText(e), 'critical'),
  })
  const remind = useMutation({
    mutationFn: (id: string) => api.post(`/applications/${id}/nudge`, {}),
    onSuccess: () => {
      toast('Reminder sent')
      refresh()
    },
    onError: (e) => toast(errorText(e), 'critical'),
  })

  const header = (
    <PageHeader
      title="Drop-offs & reminders"
      subtitle="Customers who stopped part-way: where they stopped, whether we can reach them, and the reminders they got. Every reminder carries a link back to the same step."
      actions={
        can('nudges') ? (
          <>
            {can('settings') ? (
              <ButtonLink to="/settings#reminders" icon={Settings2} variant="ghost">
                Reminder schedule
              </ButtonLink>
            ) : null}
            <Button variant="primary" icon={Play} loading={run.isPending} onClick={() => run.mutate()}>
              Run due reminders now
            </Button>
          </>
        ) : null
      }
    />
  )
  const filters = (
    <FilterBar>
      <Segmented label="Inactive for" value={values.idle} onChange={(v) => set({ idle: v })} options={IDLE} />
      <Select aria-label="Stopped at step" className="w-48" value={values.step} onChange={(e) => set({ step: e.target.value })} options={STEP_ORDER.map((s) => ({ value: s, label: stepLabel(s) }))} placeholder="Any step" />
      <Select
        aria-label="Can be reached"
        className="w-52"
        value={values.reach}
        onChange={(e) => set({ reach: e.target.value })}
        options={[
          { value: 'yes', label: 'Can be reached' },
          { value: 'no', label: "Can't be reached" },
        ]}
        placeholder="Reachable or not"
      />
    </FilterBar>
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
        {filters}
        <ErrorBanner error={q.error} onRetry={() => void q.refetch()} />
      </>
    )

  const d = q.data
  const s = d.summary
  const dim = q.isPlaceholderData
  const idleText = IDLE_TEXT[values.idle] ?? `${values.idle}+ minutes`
  const steps = s.by_step.map((x) => ({ key: x.step, label: stepLabel(x.step), value: x.count, to: `/dropoffs?idle=${values.idle}&step=${x.step}` }))
  const channels: Part[] = ['voice', 'form', 'chat'].map((c, i) => ({ key: c, label: channelLabel(c), value: s.by_channel[c] ?? 0, color: SERIES[i] }))
  const errors = rankItems(
    Object.fromEntries(Object.entries(s.top_error_fields).filter(([k]) => k && k !== 'null')),
    fieldLabel,
    6,
  )

  return (
    <>
      {header}
      {filters}

      {s.quiet_hours_now ? (
        <Notice tone="info" icon={Moon} className="mb-4">
          Quiet hours now
          {cfg.data ? ` (${hourLabel(cfg.data.settings.quiet_start_hour)} to ${hourLabel(cfg.data.settings.quiet_end_hour)} IST)` : ''}. Automatic and manual
          reminders wait until they end.
        </Notice>
      ) : null}

      <div className={`mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4 ${dim ? 'opacity-60' : ''}`}>
        <Stat label="Stopped part-way" value={num(s.stuck)} sub={`Inactive ${idleText}`} icon={Footprints} tone={s.stuck ? 'serious' : 'good'} />
        <Stat label="Can be reached" value={num(s.contactable)} sub={`${pct(share(s.contactable, s.stuck), 0)} have a verified phone, email or app`} icon={UserCheck} />
        <Stat label="Reminders already sent" value={num(s.reminders_sent)} sub="To the customers in this list" icon={BellRing} />
        <Stat label="Automatic schedule" value={<span className="text-[20px]">{schedule(cfg.data?.settings)}</span>} sub="After the customer goes quiet" icon={Settings2} />
      </div>

      <div className="mb-5 grid gap-3 lg:grid-cols-3">
        <ChartCard title="Where they stopped" subtitle="Click a step to filter the list" table={<BarsTable items={steps} head={['Step', 'Customers']} />} dimmed={dim}>
          <BarList items={steps} labelWidth={130} emptyText="Nobody has stopped part-way." />
        </ChartCard>
        <ChartCard title="How they were applying" subtitle="Channel the application started on" table={<PartsTable parts={channels} />} dimmed={dim}>
          <div className="pt-6">
            <SegmentedBar parts={channels} />
          </div>
          <p className="mt-6 text-[13px] text-muted">If one channel loses more people than its share of starts, check that flow first.</p>
        </ChartCard>
        <ChartCard title="Answers that caused errors" subtitle="Invalid answers in the last 30 days, all customers" table={<BarsTable items={errors} head={['Question', 'Errors']} />} dimmed={dim}>
          <BarList items={errors} labelWidth={140} emptyText="No invalid answers in the last 30 days." />
        </ChartCard>
      </div>

      <Card className={dim ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
        {d.items.length === 0 ? (
          <EmptyState icon={Footprints} title="Nobody matches these filters">
            Try a shorter inactive time or another step.
          </EmptyState>
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>Application</Th>
                  <Th>Customer</Th>
                  <Th>Stopped at</Th>
                  <Th>Stuck on</Th>
                  <Th>Inactive</Th>
                  <Th>Applied by</Th>
                  <Th>Reminders</Th>
                  <Th align="right">
                    <span className="sr-only">Action</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {d.items.map((a) => (
                  <RowLink key={a.id} to={`/applications/${a.id}`} label={`Open application ${a.ref_no}`}>
                    <Td>
                      <span className="block font-semibold text-ink">{a.ref_no}</span>
                      <Time iso={a.created_at} className="text-[12px] text-muted" />
                    </Td>
                    <Td>
                      <span className="block max-w-44 truncate font-medium">{(a.data.full_name as string | undefined) || a.customer?.name || 'Guest'}</span>
                      {a.contactable ? (
                        <span className="tnum text-[12px] text-muted">{a.customer?.phone ?? a.customer?.email ?? 'App notifications'}</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[12px] text-serious">
                          <PhoneOff size={12} aria-hidden /> No way to reach
                        </span>
                      )}
                    </Td>
                    <Td className="min-w-32">
                      <span className="mb-1 block text-[12.5px] whitespace-nowrap">
                        {stepLabel(a.current_step)} · {a.progress_pct}%
                      </span>
                      <Meter pct={a.progress_pct} />
                    </Td>
                    <Td>
                      {a.stuck_on_field ? <span className="block whitespace-nowrap">{fieldLabel(a.stuck_on_field)}</span> : <span className="text-muted">—</span>}
                      {a.last_error_field ? <span className="block text-[12px] whitespace-nowrap text-warn">Error on {fieldLabel(a.last_error_field)}</span> : null}
                    </Td>
                    <Td className="whitespace-nowrap">{minutesLabel(a.idle_minutes)}</Td>
                    <Td>
                      <ChannelTag channel={a.channel} language={a.language} />
                    </Td>
                    <Td>
                      {a.nudges_paused ? (
                        <Badge>Paused</Badge>
                      ) : a.nudge_count ? (
                        <>
                          <span className="block whitespace-nowrap">{a.nudge_count} sent</span>
                          <span className="text-[12px] whitespace-nowrap text-muted">last {relTime(a.last_nudge_at)}</span>
                        </>
                      ) : (
                        <span className="text-muted">None yet</span>
                      )}
                    </Td>
                    <Td align="right">
                      {can('nudges') && a.contactable && !a.nudges_paused ? (
                        <Button
                          size="sm"
                          icon={Send}
                          className="relative z-10"
                          loading={remind.isPending && remind.variables === a.id}
                          disabled={s.quiet_hours_now}
                          title={s.quiet_hours_now ? 'Quiet hours: try again when they end' : undefined}
                          onClick={() => remind.mutate(a.id)}
                        >
                          Remind
                        </Button>
                      ) : null}
                    </Td>
                  </RowLink>
                ))}
              </tbody>
            </Table>
            <Pagination page={page} pageSize={25} total={d.total} onPage={setPage} />
          </>
        )}
      </Card>
      <p className="mt-3 text-[12.5px] text-muted">
        Customers who turned reminders off are never messaged. Need a different message?{' '}
        <Link to="/notifications" className="font-semibold text-ink hover:underline">
          See every message sent
        </Link>
        .
      </p>
    </>
  )
}
