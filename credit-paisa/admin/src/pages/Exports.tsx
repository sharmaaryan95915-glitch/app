import { Download, FileSpreadsheet, Headset, Landmark, ShieldCheck, Smartphone, Users, type LucideIcon } from 'lucide-react'
import { useState } from 'react'

import { Button, Card, Notice, PageHeader, Select } from '../components/ui'
import { download, errorText } from '../lib/api'
import { useAuth } from '../lib/auth'
import { toast } from '../lib/toast'

interface ExportDef {
  kind: string
  title: string
  about: string
  columns: string
  icon: LucideIcon
  path: string
  periods: boolean
  perm: string
}

const EXPORTS: ExportDef[] = [
  {
    kind: 'applications',
    title: 'Applications',
    about: 'One row per loan application started in the period.',
    columns: 'Ref no., status, step, progress, channel, language, purpose, amount, work type, income, city, tier, lenders matched, best offer, reminders, phone',
    icon: FileSpreadsheet,
    path: '/exports/applications.csv',
    periods: true,
    perm: 'exports',
  },
  {
    kind: 'clicks',
    title: 'Lender clicks & outcomes',
    about: 'Every time a customer opened a lender link, with the status the lender or customer reported. Use it to reconcile payouts.',
    columns: 'Click ID, date, lender, application, amount, status, reported by, disbursed amount',
    icon: Landmark,
    path: '/exports/clicks.csv',
    periods: true,
    perm: 'exports',
  },
  {
    kind: 'customers',
    title: 'Customers',
    about: 'Customers who joined in the period, guests included.',
    columns: 'ID, joined, name, phone, email, guest, language, city, state, status',
    icon: Users,
    path: '/exports/customers.csv',
    periods: true,
    perm: 'exports',
  },
  {
    kind: 'tickets',
    title: 'Queries & complaints',
    about: 'Support tickets raised in the period, for grievance reporting.',
    columns: 'Ref no., date, category, priority, status, subject, channel, response due, resolved, rating',
    icon: Headset,
    path: '/exports/tickets.csv',
    periods: true,
    perm: 'exports',
  },
  {
    kind: 'installs',
    title: 'App installs',
    about: 'First opens of the app with the campaign that brought them. Device IDs are shortened.',
    columns: 'Device (short), first open, platform, app version, language, UTM source / medium / campaign, opens, signed in',
    icon: Smartphone,
    path: '/exports/installs.csv',
    periods: true,
    perm: 'exports',
  },
  {
    kind: 'lenders',
    title: 'Lenders, rules & links',
    about: 'Every lender with its terms, eligibility rules and UTM link, in the same format the import accepts.',
    columns: 'All lender columns, including utm_url and every rule',
    icon: Landmark,
    path: '/lenders/export.csv',
    periods: false,
    perm: 'lenders',
  },
]

const PERIOD_OPTIONS = [
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
  { value: '365', label: 'Last 12 months' },
  { value: '3650', label: 'Everything' },
]

export default function Exports() {
  const { can } = useAuth()
  const items = EXPORTS.filter((e) => can(e.perm))
  return (
    <>
      <PageHeader title="Downloads" subtitle="CSV files that open in Excel or Google Sheets, for reporting, reconciliation with lenders and regulatory returns." />
      <Notice tone={can('pii') ? 'info' : 'neutral'} icon={ShieldCheck} className="mb-5">
        {can('pii')
          ? 'Your role can see full phone numbers and emails, so downloads include them. Keep files on company devices and delete them when done.'
          : 'Phone numbers and emails are masked in your downloads because your role cannot see personal details.'}{' '}
        Every download is recorded in the audit log.
      </Notice>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {items.map((e) => (
          <ExportCard key={e.kind} def={e} />
        ))}
      </div>
    </>
  )
}

function ExportCard({ def }: { def: ExportDef }) {
  const [days, setDays] = useState('30')
  const [busy, setBusy] = useState(false)
  const Icon = def.icon
  const run = async () => {
    setBusy(true)
    try {
      await download(def.path, def.periods ? { days } : undefined, `creditpaisa-${def.kind}.csv`)
      toast(`${def.title} downloaded`)
    } catch (err) {
      toast(errorText(err), 'critical')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card className="flex flex-col p-5">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-ink-soft text-ink">
          <Icon size={20} aria-hidden />
        </span>
        <div>
          <h2 className="text-[15.5px] font-semibold">{def.title}</h2>
          <p className="mt-0.5 text-[13.5px] text-muted">{def.about}</p>
        </div>
      </div>
      <p className="mt-3 text-[12.5px] leading-relaxed text-faint">
        <span className="font-semibold text-muted">Columns: </span>
        {def.columns}
      </p>
      <div className="mt-auto flex items-center gap-2 pt-4">
        {def.periods ? (
          <Select aria-label={`${def.title} period`} className="flex-1" value={days} onChange={(e) => setDays(e.target.value)} options={PERIOD_OPTIONS} />
        ) : (
          <span className="flex-1 text-[13px] text-muted">All lenders</span>
        )}
        <Button variant="ink" icon={Download} loading={busy} onClick={run}>
          Download
        </Button>
      </div>
    </Card>
  )
}
