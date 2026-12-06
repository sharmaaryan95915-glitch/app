/**
 * Charts for the admin dashboard, following the data-viz method:
 * thin marks, recessive grid, a legend for 2+ series, a hover/focus readout on
 * every mark, and a table view for every chart (values never depend on hover).
 */
import { ChartColumn, Table2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps } from 'recharts'

import { AXIS, GRID, SERIES, TEXT_2, type BarItem, type Part } from '../lib/chart'
import { cn } from '../lib/cn'
import { compact, dayLabel, pct, share } from '../lib/format'
import { useElementWidth } from '../lib/hooks'
import { Card } from './ui'

// ---------------------------------------------------------------- container
export function ChartCard({ title, subtitle, table, children, className, actions, dimmed }: { title: string; subtitle?: ReactNode; table: ReactNode; children: ReactNode; className?: string; actions?: ReactNode; dimmed?: boolean }) {
  const [asTable, setAsTable] = useState(false)
  return (
    <Card className={cn('flex flex-col', className)}>
      <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-2">
        <div className="min-w-0">
          <h2 className="text-[15px] leading-snug font-semibold text-text">{title}</h2>
          {subtitle ? <p className="mt-0.5 text-[13px] leading-snug text-muted">{subtitle}</p> : null}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {actions}
          <button
            type="button"
            aria-pressed={asTable}
            onClick={() => setAsTable((v) => !v)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-semibold text-muted hover:bg-page hover:text-ink"
          >
            {asTable ? <ChartColumn size={15} aria-hidden /> : <Table2 size={15} aria-hidden />}
            {asTable ? 'Chart' : 'Table'}
          </button>
        </div>
      </div>
      {/* While data reloads, hold the previous render at reduced opacity. */}
      <div className={cn('flex-1 px-5 pb-4 transition-opacity', dimmed && 'opacity-50')}>{asTable ? table : children}</div>
    </Card>
  )
}

export function MiniTable({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="max-h-[320px] overflow-auto rounded-lg border border-line">
      <table className="w-full text-left text-[13px]">
        <thead className="sticky top-0 bg-[#fafbfd]">
          <tr>
            {head.map((h, i) => (
              <th key={h} scope="col" className={cn('border-b border-line px-3 py-2 font-semibold text-muted', i > 0 && 'text-right')}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className={cn('border-b border-line px-3 py-1.5 last:border-b-0', j > 0 && 'tnum text-right')}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ---------------------------------------------------------------- legend
export interface SeriesDef {
  key: string
  label: string
  color: string
}

export function Legend({ series, kind = 'line' }: { series: SeriesDef[]; kind?: 'line' | 'rect' }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-muted" aria-label="Legend">
      {series.map((s) => (
        <li key={s.key} className="inline-flex items-center gap-1.5">
          {kind === 'line' ? (
            <span aria-hidden className="h-[3px] w-3.5 rounded-full" style={{ background: s.color }} />
          ) : (
            <span aria-hidden className="size-2.5 rounded-[3px]" style={{ background: s.color }} />
          )}
          {s.label}
        </li>
      ))}
    </ul>
  )
}

// ---------------------------------------------------------------- time series
type Row = Record<string, number | string>

function TrendTooltip({ active, payload, label, series }: TooltipContentProps & { series: SeriesDef[] }) {
  if (!active || !payload?.length) return null
  const values = new Map(payload.map((p) => [String(p.dataKey), Number(p.value)]))
  return (
    <div className="min-w-40 rounded-lg border border-line bg-white px-3 py-2 shadow-lg">
      <p className="mb-1 text-[12px] font-semibold text-muted">{dayLabel(String(label))}</p>
      {series.map((s) => (
        <div key={s.key} className="flex items-center justify-between gap-4 py-0.5">
          <span className="inline-flex items-center gap-1.5 text-[12.5px] text-muted">
            <span aria-hidden className="h-[3px] w-3 rounded-full" style={{ background: s.color }} />
            {s.label}
          </span>
          <span className="tnum text-[13px] font-bold text-text">{(values.get(s.key) ?? 0).toLocaleString('en-IN')}</span>
        </div>
      ))}
    </div>
  )
}

/** Daily counts, one 2px line per series, crosshair + one tooltip listing every series. */
export function TrendChart({ data, series, height = 260 }: { data: Row[]; series: SeriesDef[]; height?: number }) {
  const ticks = data.length > 14 ? Math.ceil(data.length / 7) : 1
  return (
    <div>
      {series.length > 1 ? (
        <div className="mb-2">
          <Legend series={series} />
        </div>
      ) : null}
      <div style={{ height }} role="img" aria-label={`Line chart: ${series.map((s) => s.label).join(', ')} per day`}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -12 }}>
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis
              dataKey="date"
              tickFormatter={dayLabel}
              interval={ticks - 1}
              tickLine={false}
              axisLine={{ stroke: AXIS }}
              tick={{ fill: TEXT_2, fontSize: 12 }}
              tickMargin={8}
            />
            <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: TEXT_2, fontSize: 12 }} tickFormatter={(v: number) => compact(v)} width={44} />
            <Tooltip cursor={{ stroke: AXIS, strokeWidth: 1 }} content={(props) => <TrendTooltip {...props} series={series} />} />
            {series.map((s) => (
              <Line
                key={s.key}
                type="linear"
                dataKey={s.key}
                name={s.label}
                stroke={s.color}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                dot={false}
                activeDot={{ r: 4, fill: s.color, stroke: '#fff', strokeWidth: 2 }}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- ranked / funnel bars
/**
 * Horizontal bars, one series in slot 1: 16px thick, square at the baseline,
 * 4px rounded data end, the value at the tip. Each bar is focusable and shows
 * its label, value and note on hover or focus.
 */
export function BarList({ items, format = (v) => v.toLocaleString('en-IN'), color = SERIES[0], labelWidth = 150, emptyText = 'No data for this period.' }: { items: BarItem[]; format?: (v: number) => string; color?: string; labelWidth?: number; emptyText?: string }) {
  const max = Math.max(...items.map((i) => i.value), 0)
  if (!items.length || max === 0) return <p className="py-8 text-center text-[13.5px] text-muted">{emptyText}</p>
  return (
    <ul className="flex flex-col gap-1.5">
      {items.map((item) => {
        const width = max ? (item.value / max) * 100 : 0
        const inner = (
          <>
            <span className="truncate text-[13px] text-text" style={{ width: labelWidth }} title={item.label}>
              {item.label}
            </span>
            <span className="relative flex flex-1 items-center">
              <span
                className="h-4 rounded-r-[4px] transition-[filter] group-hover:brightness-110 group-focus-visible:brightness-110"
                style={{ width: `max(${width}%, ${item.value > 0 ? 2 : 0}px)`, background: color }}
              />
              <span className="tnum ml-2 text-[12.5px] font-semibold whitespace-nowrap text-text">{format(item.value)}</span>
              <span
                role="tooltip"
                className="pointer-events-none absolute bottom-full left-0 z-10 mb-1 hidden rounded-lg border border-line bg-white px-2.5 py-1.5 text-[12.5px] whitespace-nowrap shadow-lg group-hover:block group-focus-visible:block"
              >
                <strong className="tnum text-[13px] text-text">{format(item.value)}</strong> <span className="text-muted">{item.label}</span>
                {item.note ? <span className="block text-muted">{item.note}</span> : null}
              </span>
            </span>
          </>
        )
        const cls = 'group flex items-center gap-3 rounded-md px-1 py-1 outline-none hover:bg-page focus-visible:bg-page'
        return (
          <li key={item.key}>
            {item.to ? (
              <Link to={item.to} className={cls} aria-label={`${item.label}: ${format(item.value)}`}>
                {inner}
              </Link>
            ) : (
              <div tabIndex={0} className={cls} aria-label={`${item.label}: ${format(item.value)}${item.note ? `, ${item.note}` : ''}`}>
                {inner}
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

// ---------------------------------------------------------------- part-to-whole
/**
 * Tall segmented bar (28px): one whole split into parts with a 2px surface gap.
 * A block prints its share only when the text fits; every value is in the
 * hover/focus readout and the table view. The legend names the parts in order.
 */
export function SegmentedBar({ parts, format = (v) => v.toLocaleString('en-IN') }: { parts: Part[]; format?: (v: number) => string }) {
  const [ref, width] = useElementWidth<HTMLDivElement>()
  const total = parts.reduce((s, p) => s + p.value, 0)
  const shown = parts.filter((p) => p.value > 0)
  if (!total) return <p className="py-6 text-center text-[13.5px] text-muted">No data for this period.</p>
  const gaps = (shown.length - 1) * 2
  return (
    <div>
      <div ref={ref} className="flex h-7 w-full gap-[2px]" role="list" aria-label={`Split of ${format(total)}`}>
        {shown.map((p) => {
          const s = share(p.value, total)
          const px = ((width - gaps) * s) / 100
          const text = pct(s, 0)
          const fits = px >= text.length * 7.5 + 12
          return (
            <div
              key={p.key}
              role="listitem"
              tabIndex={0}
              aria-label={`${p.label}: ${format(p.value)} (${pct(s)})`}
              className="group relative flex h-full min-w-[3px] items-center rounded-[4px] px-1.5 outline-none hover:brightness-110 focus-visible:ring-2 focus-visible:ring-ink"
              style={{ flexGrow: p.value, flexBasis: 0, background: p.color }}
            >
              {fits ? <span className="text-[12px] font-bold text-white">{text}</span> : null}
              <span
                role="tooltip"
                className="pointer-events-none absolute bottom-full left-0 z-10 mb-1.5 hidden rounded-lg border border-line bg-white px-2.5 py-1.5 text-[12.5px] whitespace-nowrap shadow-lg group-hover:block group-focus-visible:block"
              >
                <strong className="tnum text-[13px] text-text">{format(p.value)}</strong> <span className="text-muted">· {pct(s)}</span>
                <span className="block text-muted">{p.label}</span>
              </span>
            </div>
          )
        })}
      </div>
      <div className="mt-2.5">
        <Legend series={shown.map((p) => ({ key: p.key, label: p.label, color: p.color }))} kind="rect" />
      </div>
    </div>
  )
}

export function PartsTable({ parts, format = (v) => v.toLocaleString('en-IN') }: { parts: Part[]; format?: (v: number) => string }) {
  const total = parts.reduce((s, p) => s + p.value, 0)
  return <MiniTable head={['', 'Count', 'Share']} rows={parts.map((p) => [p.label, format(p.value), pct(share(p.value, total))])} />
}

export function BarsTable({ items, head = ['', 'Count'], format = (v) => v.toLocaleString('en-IN') }: { items: BarItem[]; head?: [string, string]; format?: (v: number) => string }) {
  const hasNotes = items.some((i) => i.note)
  return <MiniTable head={hasNotes ? [...head, 'Conversion'] : head} rows={items.map((i) => (hasNotes ? [i.label, format(i.value), i.note ?? ''] : [i.label, format(i.value)]))} />
}
