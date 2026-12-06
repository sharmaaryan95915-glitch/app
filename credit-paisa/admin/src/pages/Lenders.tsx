import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, FlaskConical, Info, Landmark, Link as LinkIcon, Pencil, Plus, TriangleExclamationPoint, Upload } from 'lucide-react'
import { useState, type ReactNode } from 'react'

import { LenderName } from '../components/bits'
import { Badge, Button, Card, Checkbox, Drawer, EmptyState, ErrorBanner, Field, Input, Loading, Modal, Notice, PageHeader, Select, Stat, Switch, Table, Td, Textarea, Th } from '../components/ui'
import { api, download, errorText } from '../lib/api'
import { useAuth } from '../lib/auth'
import { inr, inrShort, num, pct, share } from '../lib/format'
import { CREDIT_BANDS, employmentLabel, EMPLOYMENT, GENDERS, LENDER_TYPES, PURPOSES, purposeLabel } from '../lib/labels'
import { toast } from '../lib/toast'
import type { Lender, LendersResponse } from '../lib/types'

// ---------------------------------------------------------------- helpers
const bandFloor = (band: string) => (band === 'below_650' ? 'any score' : `${band.split('_')[0]}+`)

function rules(c: Record<string, unknown>): string[] {
  const out: string[] = []
  const n = (k: string) => (typeof c[k] === 'number' ? (c[k] as number) : undefined)
  const list = (k: string) => (Array.isArray(c[k]) ? (c[k] as (string | number)[]) : [])
  if (n('min_age') || n('max_age')) out.push(`Age ${n('min_age') ?? 18}–${n('max_age') ?? 'any'}`)
  if (n('min_monthly_income')) out.push(`Income ${inrShort(n('min_monthly_income'))}+/mo`)
  if (typeof c.min_credit_band === 'string') out.push(`Score ${bandFloor(c.min_credit_band)}`)
  if (list('employment_types').length) out.push(list('employment_types').map((e) => employmentLabel(String(e))).join(', '))
  if (n('min_work_years')) out.push(`${n('min_work_years')}+ yrs in work`)
  if (list('city_tiers').length) out.push(`Tier ${list('city_tiers').join('/')} cities`)
  if (list('states').length) out.push(list('states').length > 2 ? `${list('states').length} states` : list('states').join(', '))
  if (list('genders').length) out.push(`${list('genders').map((g) => GENDERS[String(g)] ?? g).join('/')} only`)
  if (c.requires_gst) out.push('GST registered')
  if (c.requires_udyam) out.push('Udyam registered')
  if (n('min_land_acres')) out.push(`${n('min_land_acres')}+ acres`)
  if (n('min_annual_turnover')) out.push(`Turnover ${inrShort(n('min_annual_turnover'))}+`)
  if (c.allow_new_to_credit === false) out.push('No first-time borrowers')
  return out
}

function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

const PLACEHOLDERS = ['{click_id}', '{sub_id}', '{application_ref}', '{amount}']

/** The link a customer would open, filled the same way the server fills it. */
function previewLink(url: string, slug: string): string {
  const filled = url
    .trim()
    .replaceAll('{click_id}', 'c_8f3a2b1e')
    .replaceAll('{sub_id}', 'c_8f3a2b1e')
    .replaceAll('{application_ref}', 'CP2612010001')
    .replaceAll('{amount}', '150000')
  try {
    const u = new URL(filled)
    if (!PLACEHOLDERS.some((p) => url.includes(p)) && !u.searchParams.has('cp_click_id')) u.searchParams.set('cp_click_id', 'c_8f3a2b1e')
    if (!u.searchParams.has('utm_source')) u.searchParams.set('utm_source', 'creditpaisa')
    if (!u.searchParams.has('utm_medium')) u.searchParams.set('utm_medium', 'app')
    if (!u.searchParams.has('utm_campaign')) u.searchParams.set('utm_campaign', slug || 'lender-slug')
    return u.toString()
  } catch {
    return ''
  }
}

const slugify = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80)

// ---------------------------------------------------------------- page
export default function Lenders() {
  const { can } = useAuth()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['lenders'], queryFn: () => api.get<LendersResponse>('/lenders') })
  const [editing, setEditing] = useState<Lender | 'new' | null>(null)
  const [importing, setImporting] = useState(false)
  const [testing, setTesting] = useState(false)
  const [exporting, setExporting] = useState(false)
  const canWrite = can('lenders:write')

  const refresh = () => void qc.invalidateQueries({ queryKey: ['lenders'] })
  const toggle = useMutation({
    mutationFn: (id: string) => api.post<{ lender: Lender }>(`/lenders/${id}/toggle`),
    onSuccess: (r) => {
      toast(r.lender.is_active ? `${r.lender.name} is live: customers can see it` : `${r.lender.name} paused: hidden from new offers`)
      refresh()
    },
    onError: (e) => toast(errorText(e), 'critical'),
  })
  const exportCsv = async () => {
    setExporting(true)
    try {
      await download('/lenders/export.csv', undefined, 'creditpaisa-lenders.csv')
    } catch (e) {
      toast(errorText(e), 'critical')
    } finally {
      setExporting(false)
    }
  }

  const header = (
    <PageHeader
      title="Lenders & links"
      subtitle="Partner lenders, the rules that decide who sees them, and the tracked links customers open to apply. A customer only sees a lender when every rule passes."
      actions={
        <>
          <Button icon={FlaskConical} onClick={() => setTesting(true)}>
            Test a profile
          </Button>
          <Button icon={Download} loading={exporting} onClick={exportCsv}>
            Export CSV
          </Button>
          {canWrite ? (
            <>
              <Button icon={Upload} onClick={() => setImporting(true)}>
                Import CSV
              </Button>
              <Button variant="primary" icon={Plus} onClick={() => setEditing('new')}>
                Add lender
              </Button>
            </>
          ) : null}
        </>
      }
    />
  )

  if (q.isPending)
    return (
      <>
        {header}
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
  const active = d.lenders.filter((x) => x.is_active)
  const demo = d.lenders.filter((x) => x.name.includes('(Demo)') || x.utm_url.includes('example.com'))
  const total = (k: keyof Lender['stats']) => d.lenders.reduce((a, x) => a + (x.stats[k] ?? 0), 0)

  return (
    <>
      {header}

      {demo.length ? (
        <Notice tone="warn" icon={TriangleExclamationPoint} className="mb-5">
          <strong>{demo.length} demo lenders with example links.</strong> Before launch, import your partner lenders and their UTM links (Import CSV: the columns{' '}
          <code>name</code> and <code>utm_url</code> are enough, everything else is optional), check them with “Test a profile”, then pause or remove the demo
          ones.
        </Notice>
      ) : null}

      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat label="Live lenders" value={`${active.length} of ${d.lenders.length}`} sub="Paused lenders are hidden from new offers" icon={Landmark} />
        <Stat label="Offers made" value={num(total('eligible_offers'))} sub="Times a lender matched a customer" />
        <Stat label="Sent to lenders" value={num(total('clicks'))} sub={`${pct(share(total('applied'), total('clicks')), 0)} applied at the lender`} />
        <Stat label="Disbursed" value={num(total('disbursed'))} sub={`${inrShort(total('disbursed_amount'))} reported by lenders`} tone="good" />
      </div>

      <Card>
        {d.lenders.length === 0 ? (
          <EmptyState icon={Landmark} title="No lenders yet" action={canWrite ? <Button icon={Upload} onClick={() => setImporting(true)}>Import CSV</Button> : null}>
            Add partner lenders one by one or import them from a spreadsheet.
          </EmptyState>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Lender</Th>
                <Th>Loans</Th>
                <Th>Interest · fee</Th>
                <Th>Main rules</Th>
                <Th>Tracked link</Th>
                <Th align="right">Results</Th>
                <Th>Live</Th>
                <Th>
                  <span className="sr-only">Edit</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {d.lenders.map((x) => {
                const r = rules(x.criteria)
                const tracked = PLACEHOLDERS.some((p) => x.utm_url.includes(p))
                return (
                  <tr key={x.id} className={x.is_active ? '' : 'bg-page/60'}>
                    <Td className="min-w-56">
                      <LenderName lender={x} sub={[x.lender_type, x.rbi_reg_no ? `RBI ${x.rbi_reg_no}` : null].filter(Boolean).join(' · ')} />
                    </Td>
                    <Td>
                      <span className="block max-w-48 truncate" title={x.products.map(purposeLabel).join(', ')}>
                        {x.products.length ? x.products.map(purposeLabel).join(', ') : 'All purposes'}
                      </span>
                      <span className="tnum text-[12px] whitespace-nowrap text-muted">
                        {inrShort(x.min_amount)}–{inrShort(x.max_amount)} · {x.min_tenure_months}–{x.max_tenure_months} mo
                      </span>
                    </Td>
                    <Td className="whitespace-nowrap">
                      <span className="tnum block">
                        {x.interest_min}–{x.interest_max}%
                      </span>
                      <span className="tnum text-[12px] text-muted">fee {x.processing_fee_pct}%</span>
                    </Td>
                    {/* The column is narrow, so show the first rules in full and count the rest; the drawer has them all. */}
                    <Td className="min-w-44">
                      <span className="line-clamp-2 text-[13px]" title={r.join(' · ')}>
                        {r.length ? r.slice(0, 2).join(' · ') : <span className="text-muted">No extra rules</span>}
                      </span>
                      {r.length > 2 ? <span className="text-[12px] text-muted">+{r.length - 2} more</span> : null}
                    </Td>
                    <Td>
                      <a href={x.utm_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-ink hover:underline" title={x.utm_url}>
                        <LinkIcon size={13} aria-hidden />
                        {host(x.utm_url)}
                      </a>
                      <span className="block text-[12px]">{tracked ? <span className="text-good">Click ID passed</span> : <span className="text-warn">We add cp_click_id</span>}</span>
                    </Td>
                    <Td align="right" className="whitespace-nowrap">
                      <span className="block">
                        {num(x.stats.clicks ?? 0)} sent · {num(x.stats.disbursed ?? 0)} disbursed
                      </span>
                      <span className="text-[12px] text-muted">{x.stats.disbursed_amount ? inrShort(x.stats.disbursed_amount) : '—'}</span>
                    </Td>
                    <Td>
                      <Switch checked={x.is_active} onChange={() => toggle.mutate(x.id)} label={`${x.is_active ? 'Pause' : 'Make live'} ${x.name}`} disabled={!canWrite || toggle.isPending} />
                    </Td>
                    <Td align="right">
                      <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setEditing(x)}>
                        {canWrite ? 'Edit' : 'View'}
                      </Button>
                    </Td>
                  </tr>
                )
              })}
            </tbody>
          </Table>
        )}
      </Card>
      <p className="mt-3 text-[12.5px] text-muted">
        Offers are ranked by cost to the customer (APR), never by what a lender pays Credit Paisa. Every change here is recorded in the audit log.
      </p>

      {editing ? (
        <LenderDrawer
          key={editing === 'new' ? 'new' : editing.id}
          lender={editing === 'new' ? null : editing}
          meta={d}
          readOnly={!canWrite}
          onClose={() => setEditing(null)}
          onSaved={refresh}
        />
      ) : null}
      <ImportModal open={importing} onClose={() => setImporting(false)} columns={d.csv_columns} onDone={refresh} />
      <TestModal open={testing} onClose={() => setTesting(false)} />
    </>
  )
}

// ---------------------------------------------------------------- add / edit
type Val = string | boolean | string[]
type Draft = Record<string, Val>

const text = (v: unknown) => (v === null || v === undefined ? '' : String(v))
const listText = (v: unknown) => (Array.isArray(v) ? v.join(', ') : '')

function toDraft(x: Lender | null): Draft {
  const c = x?.criteria ?? {}
  return {
    name: x?.name ?? '',
    slug: x?.slug ?? '',
    lender_type: x?.lender_type ?? 'NBFC',
    rbi_reg_no: text(x?.rbi_reg_no),
    logo_url: text(x?.logo_url),
    brand_color: x?.brand_color ?? '#1A3A85',
    products: x?.products ?? ['business'],
    min_amount: text(x?.min_amount ?? 10000),
    max_amount: text(x?.max_amount ?? 500000),
    min_tenure_months: text(x?.min_tenure_months ?? 3),
    max_tenure_months: text(x?.max_tenure_months ?? 36),
    interest_min: text(x?.interest_min ?? 12),
    interest_max: text(x?.interest_max ?? 24),
    processing_fee_pct: text(x?.processing_fee_pct ?? 2),
    processing_fee_min: text(x?.processing_fee_min ?? 0),
    penal_charges: text(x?.penal_charges),
    disbursal_time: x?.disbursal_time ?? '24-48 hours',
    utm_url: x?.utm_url ?? '',
    kfs_url: text(x?.kfs_url),
    grievance_name: text(x?.grievance_name),
    grievance_email: text(x?.grievance_email),
    grievance_phone: text(x?.grievance_phone),
    documents: listText(x?.documents ?? ['PAN', 'Aadhaar', 'Bank statement']),
    is_active: x?.is_active ?? true,
    daily_lead_cap: text(x?.daily_lead_cap),
    payout_per_lead: text(x?.payout_per_lead ?? 0),
    notes: text(x?.notes),
    // eligibility rules
    'c.min_age': text(c.min_age),
    'c.max_age': text(c.max_age),
    'c.min_monthly_income': text(c.min_monthly_income),
    'c.employment_types': (c.employment_types as string[] | undefined) ?? [],
    'c.min_work_years': text(c.min_work_years),
    'c.min_credit_band': text(c.min_credit_band),
    'c.allow_new_to_credit': c.allow_new_to_credit !== false,
    'c.allow_defaults': c.allow_defaults === true,
    'c.states': listText(c.states),
    'c.excluded_pincode_prefixes': listText(c.excluded_pincode_prefixes),
    'c.city_tiers': ((c.city_tiers as number[] | undefined) ?? []).map(String),
    'c.requires_gst': c.requires_gst === true,
    'c.requires_udyam': c.requires_udyam === true,
    'c.min_land_acres': text(c.min_land_acres),
    'c.min_annual_turnover': text(c.min_annual_turnover),
    'c.genders': (c.genders as string[] | undefined) ?? [],
    'c.requires_bank_account': c.requires_bank_account !== false,
    'c.max_foir': c.max_foir === undefined ? '' : String(Math.round(Number(c.max_foir) * 100)),
  }
}

function toPayload(d: Draft): Record<string, unknown> {
  const str = (k: string) => String(d[k] ?? '').trim()
  const opt = (k: string) => str(k) || null
  const n = (k: string) => (str(k) === '' ? undefined : Number(str(k).replace(/,/g, '')))
  const list = (k: string) =>
    str(k)
      .split(/[,|;]/)
      .map((x) => x.trim())
      .filter(Boolean)
  const criteria: Record<string, unknown> = {}
  for (const k of ['min_age', 'max_age', 'min_monthly_income', 'min_work_years', 'min_land_acres', 'min_annual_turnover']) {
    const v = n(`c.${k}`)
    if (v !== undefined && !Number.isNaN(v) && v > 0) criteria[k] = v
  }
  if (str('c.min_credit_band')) criteria.min_credit_band = str('c.min_credit_band')
  const emp = d['c.employment_types'] as string[]
  if (emp.length) criteria.employment_types = emp
  if (d['c.allow_new_to_credit'] === false) criteria.allow_new_to_credit = false
  if (d['c.allow_defaults'] === true) criteria.allow_defaults = true
  if (list('c.states').length) criteria.states = list('c.states')
  if (list('c.excluded_pincode_prefixes').length) criteria.excluded_pincode_prefixes = list('c.excluded_pincode_prefixes')
  const tiers = (d['c.city_tiers'] as string[]).map(Number).sort()
  if (tiers.length) criteria.city_tiers = tiers
  if (d['c.requires_gst'] === true) criteria.requires_gst = true
  if (d['c.requires_udyam'] === true) criteria.requires_udyam = true
  const genders = d['c.genders'] as string[]
  if (genders.length) criteria.genders = genders
  if (d['c.requires_bank_account'] === false) criteria.requires_bank_account = false
  const foir = n('c.max_foir')
  if (foir !== undefined && !Number.isNaN(foir) && foir > 0) criteria.max_foir = foir / 100

  return {
    name: str('name'),
    slug: opt('slug'),
    lender_type: str('lender_type'),
    rbi_reg_no: opt('rbi_reg_no'),
    logo_url: opt('logo_url'),
    brand_color: str('brand_color'),
    products: d.products,
    min_amount: n('min_amount'),
    max_amount: n('max_amount'),
    min_tenure_months: n('min_tenure_months'),
    max_tenure_months: n('max_tenure_months'),
    interest_min: n('interest_min'),
    interest_max: n('interest_max'),
    processing_fee_pct: n('processing_fee_pct'),
    processing_fee_min: n('processing_fee_min'),
    penal_charges: opt('penal_charges'),
    disbursal_time: str('disbursal_time') || '24-48 hours',
    utm_url: str('utm_url'),
    kfs_url: opt('kfs_url'),
    grievance_name: opt('grievance_name'),
    grievance_email: opt('grievance_email'),
    grievance_phone: opt('grievance_phone'),
    documents: list('documents'),
    criteria,
    is_active: d.is_active,
    daily_lead_cap: n('daily_lead_cap') ?? null,
    payout_per_lead: n('payout_per_lead') ?? 0,
    notes: opt('notes'),
  }
}

function Section({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-b border-line pb-6 last:border-0">
      <h3 className="text-[15px] font-semibold text-text">{title}</h3>
      {hint ? <p className="mt-0.5 text-[13px] text-muted">{hint}</p> : null}
      <div className="mt-4 grid grid-cols-2 gap-4">{children}</div>
    </section>
  )
}

function LenderDrawer({ lender, meta, readOnly, onClose, onSaved }: { lender: Lender | null; meta: LendersResponse; readOnly: boolean; onClose: () => void; onSaved: () => void }) {
  const [d, setD] = useState<Draft>(() => toDraft(lender))
  const set = (k: string, v: Val) => setD((p) => ({ ...p, [k]: v }))
  const bind = (k: string) => ({ id: `f-${k}`, value: String(d[k] ?? ''), disabled: readOnly, onChange: (e: { target: { value: string } }) => set(k, e.target.value) })
  const toggleIn = (k: string, value: string, on: boolean) => set(k, on ? [...(d[k] as string[]), value] : (d[k] as string[]).filter((x) => x !== value))
  const save = useMutation({
    mutationFn: () => (lender ? api.put<{ lender: Lender }>(`/lenders/${lender.id}`, toPayload(d)) : api.post<{ lender: Lender }>('/lenders', toPayload(d))),
    onSuccess: (r) => {
      toast(lender ? `${r.lender.name} saved` : `${r.lender.name} added`)
      onSaved()
      onClose()
    },
  })
  const url = String(d.utm_url)
  const slug = String(d.slug) || slugify(String(d.name))
  const preview = url ? previewLink(url, slug) : ''
  const tracked = PLACEHOLDERS.some((p) => url.includes(p))
  const apiBase = ((import.meta.env.VITE_API_URL as string | undefined) || window.location.origin).replace(/\/$/, '')

  return (
    <Drawer
      open
      onClose={onClose}
      title={lender ? lender.name : 'Add a lender'}
      subtitle={lender ? `Slug ${lender.slug} · changes apply to new offers right away` : 'Customers see a lender only after it is saved as live'}
      footer={
        readOnly ? (
          <Button onClick={onClose}>Close</Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" loading={save.isPending} disabled={String(d.name).trim().length < 2 || !url.trim()} onClick={() => save.mutate()}>
              {lender ? 'Save changes' : 'Add lender'}
            </Button>
          </>
        )
      }
    >
      {save.isError ? <ErrorBanner error={save.error} className="mb-5" /> : null}
      <div className="flex flex-col gap-6">
        <Section title="Lender">
          <Field label="Name customers see" htmlFor="f-name" className="col-span-2">
            <Input {...bind('name')} placeholder="e.g. Gramin Vikas Small Finance Bank" />
          </Field>
          <Field label="Type" htmlFor="f-lender_type">
            <Select {...bind('lender_type')} options={LENDER_TYPES.map((t) => ({ value: t, label: t }))} />
          </Field>
          <Field label="RBI registration no." htmlFor="f-rbi_reg_no" optional>
            <Input {...bind('rbi_reg_no')} placeholder="CoR / licence number" />
          </Field>
          <Field label="Brand colour" htmlFor="f-brand_color" hint="Used for the lender's badge in the app">
            <div className="flex gap-2">
              <input type="color" aria-label="Pick colour" value={String(d.brand_color)} disabled={readOnly} onChange={(e) => set('brand_color', e.target.value.toUpperCase())} className="h-10 w-12 cursor-pointer rounded-lg border border-line-strong bg-white p-1" />
              <Input {...bind('brand_color')} className="flex-1" />
            </div>
          </Field>
          <Field label="Logo URL" htmlFor="f-logo_url" optional>
            <Input {...bind('logo_url')} placeholder="https://…/logo.png" />
          </Field>
        </Section>

        <Section
          title="Tracked link (UTM)"
          hint={
            <>
              The link customers open to apply. Put <code>{'{click_id}'}</code> where the lender expects your sub-ID so their status updates come back to the right
              application. <code>{'{application_ref}'}</code> and <code>{'{amount}'}</code> also work. No personal data is ever added to the link.
            </>
          }
        >
          <Field label="Lender's UTM / process link" htmlFor="f-utm_url" className="col-span-2">
            <Input {...bind('utm_url')} placeholder="https://partner.example/apply?src=creditpaisa&sub_id={click_id}" />
          </Field>
          {preview ? (
            <div className="col-span-2 rounded-lg bg-page px-3 py-2.5 text-[12.5px]">
              <p className="mb-1 font-semibold text-muted">A customer would open:</p>
              <p className="font-mono break-all text-text">{preview}</p>
              {!tracked ? (
                <p className="mt-1.5 text-warn">
                  No placeholder in this link, so Credit Paisa adds <code>cp_click_id</code>. Ask the lender which parameter they pass back and use{' '}
                  <code>{'{click_id}'}</code> there.
                </p>
              ) : null}
            </div>
          ) : null}
          <Field label="Key Fact Statement (KFS) link" htmlFor="f-kfs_url" optional className="col-span-2" hint="Shown to customers before they leave for the lender">
            <Input {...bind('kfs_url')} placeholder="https://…/kfs.pdf" />
          </Field>
          <div className="col-span-2 rounded-lg border border-dashed border-line-strong px-3 py-2.5 text-[12.5px] text-muted">
            <p className="mb-1 flex items-center gap-1.5 font-semibold text-text">
              <Info size={14} aria-hidden /> Status updates from the lender (postback)
            </p>
            <p className="font-mono break-all">
              {apiBase}/api/v1/postback/{slug || 'lender-slug'}?secret=POSTBACK_SECRET&amp;click_id=&lt;click_id&gt;&amp;status=applied|approved|disbursed|rejected&amp;amount=&lt;amount&gt;
            </p>
            <p className="mt-1">Share the secret privately. Without postbacks, status comes only from what customers report in the app.</p>
          </div>
        </Section>

        <Section title="Loan terms" hint="Indicative terms shown to customers. The lender makes the final offer.">
          <div className="col-span-2">
            <p className="mb-2 text-[13px] font-semibold text-text">Loan purposes offered</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {meta.products.map((p) => (
                <Checkbox key={p} label={PURPOSES[p] ?? p} disabled={readOnly} checked={(d.products as string[]).includes(p)} onChange={(on) => toggleIn('products', p, on)} />
              ))}
            </div>
          </div>
          <Field label="Smallest loan (₹)" htmlFor="f-min_amount">
            <Input {...bind('min_amount')} inputMode="numeric" />
          </Field>
          <Field label="Largest loan (₹)" htmlFor="f-max_amount">
            <Input {...bind('max_amount')} inputMode="numeric" />
          </Field>
          <Field label="Shortest tenure (months)" htmlFor="f-min_tenure_months">
            <Input {...bind('min_tenure_months')} inputMode="numeric" />
          </Field>
          <Field label="Longest tenure (months)" htmlFor="f-max_tenure_months">
            <Input {...bind('max_tenure_months')} inputMode="numeric" />
          </Field>
          <Field label="Lowest interest (% a year)" htmlFor="f-interest_min">
            <Input {...bind('interest_min')} inputMode="decimal" />
          </Field>
          <Field label="Highest interest (% a year)" htmlFor="f-interest_max">
            <Input {...bind('interest_max')} inputMode="decimal" />
          </Field>
          <Field label="Processing fee (%)" htmlFor="f-processing_fee_pct">
            <Input {...bind('processing_fee_pct')} inputMode="decimal" />
          </Field>
          <Field label="Minimum processing fee (₹)" htmlFor="f-processing_fee_min">
            <Input {...bind('processing_fee_min')} inputMode="numeric" />
          </Field>
          <Field label="Penal charges" htmlFor="f-penal_charges" optional>
            <Input {...bind('penal_charges')} placeholder="e.g. 2% per month on overdue EMI" />
          </Field>
          <Field label="Time to disburse" htmlFor="f-disbursal_time">
            <Input {...bind('disbursal_time')} placeholder="e.g. 24-48 hours" />
          </Field>
          <Field label="Documents needed" htmlFor="f-documents" className="col-span-2" hint="Separate with commas">
            <Input {...bind('documents')} />
          </Field>
        </Section>

        <Section title="Who can see this lender" hint="Leave a rule empty to skip it. Customers who fail any rule see the reason, never the lender's offer.">
          <Field label="Minimum age" htmlFor="f-c.min_age">
            <Input {...bind('c.min_age')} inputMode="numeric" placeholder="No minimum" />
          </Field>
          <Field label="Maximum age" htmlFor="f-c.max_age">
            <Input {...bind('c.max_age')} inputMode="numeric" placeholder="No maximum" />
          </Field>
          <Field label="Minimum monthly income (₹)" htmlFor="f-c.min_monthly_income">
            <Input {...bind('c.min_monthly_income')} inputMode="numeric" placeholder="No minimum" />
          </Field>
          <Field label="Minimum credit score" htmlFor="f-c.min_credit_band">
            <Select {...bind('c.min_credit_band')} options={meta.credit_bands.map((b) => ({ value: b, label: CREDIT_BANDS[b] ?? b }))} placeholder="No minimum" />
          </Field>
          <div className="col-span-2">
            <p className="mb-2 text-[13px] font-semibold text-text">Type of work accepted</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {meta.employment_types.map((e) => (
                <Checkbox key={e} label={EMPLOYMENT[e] ?? e} disabled={readOnly} checked={(d['c.employment_types'] as string[]).includes(e)} onChange={(on) => toggleIn('c.employment_types', e, on)} />
              ))}
            </div>
            <p className="mt-1.5 text-[12.5px] text-muted">None ticked means every type of work.</p>
          </div>
          <Field label="Minimum years in this work" htmlFor="f-c.min_work_years">
            <Input {...bind('c.min_work_years')} inputMode="decimal" placeholder="No minimum" />
          </Field>
          <Field label="Max share of income for EMIs (%)" htmlFor="f-c.max_foir" hint="FOIR. Default 50%">
            <Input {...bind('c.max_foir')} inputMode="numeric" placeholder="50" />
          </Field>
          <div className="col-span-2">
            <p className="mb-2 text-[13px] font-semibold text-text">City tiers served</p>
            <div className="flex gap-6">
              {['1', '2', '3'].map((t) => (
                <Checkbox key={t} label={`Tier ${t}`} disabled={readOnly} checked={(d['c.city_tiers'] as string[]).includes(t)} onChange={(on) => toggleIn('c.city_tiers', t, on)} />
              ))}
            </div>
            <p className="mt-1.5 text-[12.5px] text-muted">None ticked means all of India.</p>
          </div>
          <Field label="Only these states" htmlFor="f-c.states" optional hint="Full names, separated by commas">
            <Input {...bind('c.states')} placeholder="e.g. Rajasthan, Madhya Pradesh" />
          </Field>
          <Field label="Excluded pincodes (starting with)" htmlFor="f-c.excluded_pincode_prefixes" optional>
            <Input {...bind('c.excluded_pincode_prefixes')} placeholder="e.g. 110, 4000" />
          </Field>
          <div className="col-span-2 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <Checkbox label="Accept first-time borrowers" description="No credit score yet" disabled={readOnly} checked={d['c.allow_new_to_credit'] === true} onChange={(on) => set('c.allow_new_to_credit', on)} />
            <Checkbox label="Accept customers who missed EMIs" disabled={readOnly} checked={d['c.allow_defaults'] === true} onChange={(on) => set('c.allow_defaults', on)} />
            <Checkbox label="Bank account required" disabled={readOnly} checked={d['c.requires_bank_account'] === true} onChange={(on) => set('c.requires_bank_account', on)} />
            <Checkbox label="GST registration required" disabled={readOnly} checked={d['c.requires_gst'] === true} onChange={(on) => set('c.requires_gst', on)} />
            <Checkbox label="Udyam (MSME) registration required" disabled={readOnly} checked={d['c.requires_udyam'] === true} onChange={(on) => set('c.requires_udyam', on)} />
          </div>
          <Field label="Minimum land (acres)" htmlFor="f-c.min_land_acres" hint="For farm loans">
            <Input {...bind('c.min_land_acres')} inputMode="decimal" placeholder="No minimum" />
          </Field>
          <Field label="Minimum annual turnover (₹)" htmlFor="f-c.min_annual_turnover" hint="For business loans">
            <Input {...bind('c.min_annual_turnover')} inputMode="numeric" placeholder="No minimum" />
          </Field>
          <div className="col-span-2">
            <p className="mb-2 text-[13px] font-semibold text-text">Special programme for</p>
            <div className="flex gap-6">
              {Object.entries(GENDERS).map(([g, label]) => (
                <Checkbox key={g} label={label} disabled={readOnly} checked={(d['c.genders'] as string[]).includes(g)} onChange={(on) => toggleIn('c.genders', g, on)} />
              ))}
            </div>
            <p className="mt-1.5 text-[12.5px] text-muted">None ticked means everyone. Tick “Female” for women-only schemes.</p>
          </div>
        </Section>

        <Section title="Grievance officer" hint="Shown to customers with every offer, as the RBI digital lending rules require.">
          <Field label="Name" htmlFor="f-grievance_name">
            <Input {...bind('grievance_name')} />
          </Field>
          <Field label="Phone" htmlFor="f-grievance_phone">
            <Input {...bind('grievance_phone')} inputMode="tel" />
          </Field>
          <Field label="Email" htmlFor="f-grievance_email" className="col-span-2">
            <Input {...bind('grievance_email')} type="email" />
          </Field>
        </Section>

        <Section title="Partnership" hint="Commercial terms never change the order of offers: customers always see the cheapest first.">
          <Field label="Most leads per day" htmlFor="f-daily_lead_cap" optional hint="The lender is hidden for the day once reached">
            <Input {...bind('daily_lead_cap')} inputMode="numeric" placeholder="No limit" />
          </Field>
          <Field label="Payout per lead (₹)" htmlFor="f-payout_per_lead">
            <Input {...bind('payout_per_lead')} inputMode="decimal" />
          </Field>
          <Field label="Internal notes" htmlFor="f-notes" optional className="col-span-2">
            <Textarea {...bind('notes')} />
          </Field>
          <div className="col-span-2 flex items-center justify-between rounded-lg bg-page px-3 py-2.5">
            <div>
              <p className="text-[14px] font-medium">Live</p>
              <p className="text-[12.5px] text-muted">When off, the lender is hidden from new offers</p>
            </div>
            <Switch checked={d.is_active === true} onChange={(on) => set('is_active', on)} label="Live" disabled={readOnly} />
          </div>
        </Section>
      </div>
    </Drawer>
  )
}

// ---------------------------------------------------------------- CSV import
interface ImportResult {
  dry_run: boolean
  summary: { created?: number; updated?: number; error?: number }
  rows: { line: number; name: string | null; slug?: string; action: 'created' | 'updated' | 'error'; error?: string }[]
}

const EXAMPLE: Record<string, string> = {
  name: 'Example Finance',
  lender_type: 'NBFC',
  rbi_reg_no: 'N-00.00000',
  utm_url: 'https://partner.example/apply?src=creditpaisa&sub_id={click_id}',
  kfs_url: 'https://partner.example/kfs.pdf',
  products: 'business|personal',
  min_amount: '10000',
  max_amount: '500000',
  min_tenure_months: '6',
  max_tenure_months: '36',
  interest_min: '14',
  interest_max: '26',
  processing_fee_pct: '2',
  disbursal_time: '24-48 hours',
  documents: 'PAN|Aadhaar|Bank statement',
  grievance_name: 'Grievance Officer',
  grievance_email: 'grievance@partner.example',
  grievance_phone: '1800-000-0000',
  is_active: 'false',
  min_age: '21',
  max_age: '60',
  min_monthly_income: '15000',
  employment_types: 'business_owner|msme',
  min_credit_band: '650_699',
}

function csvTemplate(columns: string[]): string {
  const cell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  return `${columns.join(',')}\n${columns.map((c) => cell(EXAMPLE[c] ?? '')).join(',')}\n`
}

function saveText(name: string, body: string) {
  const url = URL.createObjectURL(new Blob([body], { type: 'text/csv' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}

function ImportModal({ open, onClose, columns, onDone }: { open: boolean; onClose: () => void; columns: string[]; onDone: () => void }) {
  const [csv, setCsv] = useState('')
  const [result, setResult] = useState<ImportResult | null>(null)
  const run = useMutation({
    mutationFn: (dry: boolean) => api.post<ImportResult>('/lenders/import', { csv, dry_run: dry }),
    onSuccess: (r) => {
      setResult(r)
      if (!r.dry_run) {
        toast(`${r.summary.created ?? 0} lenders added, ${r.summary.updated ?? 0} updated`)
        onDone()
      }
    },
  })
  const close = () => {
    setCsv('')
    setResult(null)
    run.reset()
    onClose()
  }
  const errors = result?.summary.error ?? 0
  const good = (result?.summary.created ?? 0) + (result?.summary.updated ?? 0)
  const done = result && !result.dry_run

  return (
    <Modal
      open={open}
      onClose={close}
      wide
      title="Import lenders from a spreadsheet"
      subtitle="Upload a CSV (save your Excel or Google Sheet as CSV). Only name and utm_url are required. Rows that match an existing lender's slug update it."
      footer={
        done ? (
          <Button variant="ink" onClick={close}>
            Done
          </Button>
        ) : (
          <>
            <Button variant="ghost" icon={Download} onClick={() => saveText('creditpaisa-lenders-template.csv', csvTemplate(columns))} className="mr-auto">
              Download template
            </Button>
            <Button onClick={() => run.mutate(true)} loading={run.isPending && run.variables === true} disabled={csv.trim().length < 10}>
              Check file
            </Button>
            <Button variant="primary" icon={Upload} onClick={() => run.mutate(false)} loading={run.isPending && run.variables === false} disabled={!result?.dry_run || good === 0}>
              Import {good ? `${good} lender${good > 1 ? 's' : ''}` : ''}
            </Button>
          </>
        )
      }
    >
      {run.isError ? <ErrorBanner error={run.error} className="mb-4" /> : null}
      {!done ? (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-line-strong bg-white px-3 py-2 text-[13.5px] font-semibold hover:bg-page">
              <Upload size={16} aria-hidden /> Choose CSV file
              <input
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file)
                    void file.text().then((t) => {
                      setCsv(t)
                      setResult(null)
                    })
                }}
              />
            </label>
            <span className="text-[13px] text-muted">or paste the rows below</span>
          </div>
          <Textarea
            value={csv}
            onChange={(e) => {
              setCsv(e.target.value)
              setResult(null)
            }}
            placeholder={'name,utm_url,products,min_amount,max_amount\nMy Partner NBFC,https://partner.example/apply?sub_id={click_id},business|personal,10000,300000'}
            className="min-h-40 font-mono text-[12.5px]"
            aria-label="CSV rows"
          />
          <p className="mt-2 text-[12.5px] text-muted">
            Lists (products, documents, employment_types, states) use <code>|</code> between values. Yes/no columns accept true/false. New lenders can start
            paused with <code>is_active=false</code> so you can test them first.
          </p>
        </>
      ) : null}

      {result ? (
        <div className="mt-4">
          <div className="mb-3 flex flex-wrap gap-2">
            {result.summary.created ? <Badge tone="good">{result.summary.created} new</Badge> : null}
            {result.summary.updated ? <Badge tone="info">{result.summary.updated} updates</Badge> : null}
            {errors ? <Badge tone="critical">{errors} with errors</Badge> : null}
            <span className="text-[13px] text-muted">{result.dry_run ? 'Checked only: nothing saved yet.' : 'Saved.'}</span>
          </div>
          <div className="max-h-72 overflow-y-auto rounded-lg border border-line">
            <Table>
              <thead>
                <tr>
                  <Th>Row</Th>
                  <Th>Lender</Th>
                  <Th>Result</Th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((r) => (
                  <tr key={r.line}>
                    <Td className="tnum text-muted">{r.line}</Td>
                    <Td>{r.name || '—'}</Td>
                    <Td>
                      {r.action === 'error' ? (
                        <span className="text-critical">{r.error}</span>
                      ) : r.action === 'created' ? (
                        <Badge tone="good">New lender</Badge>
                      ) : (
                        <Badge tone="info">Updates existing</Badge>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
          {result.dry_run && errors ? <p className="mt-2 text-[12.5px] text-muted">Rows with errors are skipped. Fix them in the file and check again, or import the rest.</p> : null}
        </div>
      ) : null}
    </Modal>
  )
}

// ---------------------------------------------------------------- test a profile
interface MatchResult {
  lender: string
  active: boolean
  eligible: boolean
  amount: number | null
  emi: number | null
  tenure_months: number | null
  rate: number | null
  apr: number | null
  reasons: string[]
}

const PROFILE_DEFAULT: Record<string, string> = {
  loan_purpose: 'business',
  loan_amount: '150000',
  tenure_months: '',
  age: '35',
  gender: 'female',
  pincode: '302001',
  employment_type: 'business_owner',
  work_years: '4',
  monthly_income: '30000',
  existing_emi: '0',
  credit_score_range: '700_749',
  has_defaults: 'false',
  gst_registered: 'false',
}

function TestModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [p, setP] = useState(PROFILE_DEFAULT)
  const bind = (k: string) => ({ id: `t-${k}`, value: p[k], onChange: (e: { target: { value: string } }) => setP((prev) => ({ ...prev, [k]: e.target.value })) })
  const run = useMutation({
    mutationFn: () => {
      const data: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(p)) {
        if (v === '') continue
        data[k] = v === 'true' ? true : v === 'false' ? false : /^\d+(\.\d+)?$/.test(v) && k !== 'pincode' ? Number(v) : v
      }
      return api.post<{ errors: Record<string, string>; results: MatchResult[] }>('/lenders/test-match', { data })
    },
  })
  const yesNo = [
    { value: 'false', label: 'No' },
    { value: 'true', label: 'Yes' },
  ]
  const res = run.data
  return (
    <Modal open={open} onClose={onClose} wide title="Test a customer profile" subtitle="See which lenders would match, with the amount, EMI and the reasons others say no. Nothing is saved.">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Field label="Loan purpose" htmlFor="t-loan_purpose">
          <Select {...bind('loan_purpose')} options={Object.entries(PURPOSES).filter(([k]) => k !== 'unknown').map(([value, label]) => ({ value, label }))} />
        </Field>
        <Field label="Amount (₹)" htmlFor="t-loan_amount">
          <Input {...bind('loan_amount')} inputMode="numeric" />
        </Field>
        <Field label="Tenure (months)" htmlFor="t-tenure_months" optional>
          <Input {...bind('tenure_months')} inputMode="numeric" placeholder="Auto" />
        </Field>
        <Field label="Age" htmlFor="t-age">
          <Input {...bind('age')} inputMode="numeric" />
        </Field>
        <Field label="Work type" htmlFor="t-employment_type">
          <Select {...bind('employment_type')} options={Object.entries(EMPLOYMENT).filter(([k]) => k !== 'unknown').map(([value, label]) => ({ value, label }))} />
        </Field>
        <Field label="Monthly income (₹)" htmlFor="t-monthly_income">
          <Input {...bind('monthly_income')} inputMode="numeric" />
        </Field>
        <Field label="Existing EMIs (₹/month)" htmlFor="t-existing_emi">
          <Input {...bind('existing_emi')} inputMode="numeric" />
        </Field>
        <Field label="Years in this work" htmlFor="t-work_years">
          <Input {...bind('work_years')} inputMode="decimal" />
        </Field>
        <Field label="Credit score" htmlFor="t-credit_score_range">
          <Select {...bind('credit_score_range')} options={Object.entries(CREDIT_BANDS).map(([value, label]) => ({ value, label }))} />
        </Field>
        <Field label="Pincode" htmlFor="t-pincode">
          <Input {...bind('pincode')} inputMode="numeric" maxLength={6} />
        </Field>
        <Field label="Gender" htmlFor="t-gender">
          <Select {...bind('gender')} options={Object.entries(GENDERS).map(([value, label]) => ({ value, label }))} />
        </Field>
        <Field label="Missed EMIs before?" htmlFor="t-has_defaults">
          <Select {...bind('has_defaults')} options={yesNo} />
        </Field>
      </div>
      <div className="mt-4 flex items-center gap-3">
        <Button variant="ink" icon={FlaskConical} loading={run.isPending} onClick={() => run.mutate()}>
          Check lenders
        </Button>
        {res ? (
          <span className="text-[13.5px] text-muted">
            {res.results.filter((r) => r.eligible && r.active).length} live lenders match · {res.results.filter((r) => r.eligible && !r.active).length} paused lenders would match
          </span>
        ) : null}
      </div>
      {run.isError ? <ErrorBanner error={run.error} className="mt-4" /> : null}
      {res && Object.keys(res.errors).length ? (
        <Notice tone="warn" className="mt-4">
          Some answers were not accepted: {Object.entries(res.errors).map(([k, v]) => `${k}: ${v}`).join('; ')}
        </Notice>
      ) : null}
      {res ? (
        <div className="mt-4 max-h-[46vh] overflow-y-auto rounded-lg border border-line">
          <Table>
            <thead>
              <tr>
                <Th>Lender</Th>
                <Th>Result</Th>
                <Th align="right">Amount</Th>
                <Th align="right">EMI</Th>
                <Th align="right">Rate · APR</Th>
              </tr>
            </thead>
            <tbody>
              {res.results.map((r) => (
                <tr key={r.lender}>
                  <Td>
                    <span className="block font-medium">{r.lender}</span>
                    {!r.active ? <span className="text-[12px] text-muted">Paused</span> : null}
                  </Td>
                  <Td className="max-w-80">{r.eligible ? <Badge tone="good">Eligible</Badge> : <span className="text-[13px] text-muted">{r.reasons.join('; ')}</span>}</Td>
                  <Td align="right">{r.eligible ? inr(r.amount) : '—'}</Td>
                  <Td align="right">{r.eligible ? `${inr(r.emi)} × ${r.tenure_months}` : '—'}</Td>
                  <Td align="right">{r.eligible ? `${r.rate}% · ${r.apr}%` : '—'}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      ) : null}
    </Modal>
  )
}
