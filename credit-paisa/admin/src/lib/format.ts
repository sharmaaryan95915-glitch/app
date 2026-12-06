/** Formatting for Indian staff: rupees in lakh/crore, times in IST. */

const IST = 'Asia/Kolkata'

export function num(n: number | null | undefined): string {
  return n == null ? '—' : n.toLocaleString('en-IN')
}

export function inr(n: number | null | undefined): string {
  return n == null ? '—' : `₹${Math.round(n).toLocaleString('en-IN')}`
}

/** ₹45K, ₹2.5L, ₹1.2Cr: how Indian teams read amounts at a glance. */
export function inrShort(n: number | null | undefined): string {
  if (n == null) return '—'
  const trim = (v: number) => (v >= 100 ? Math.round(v).toString() : v.toFixed(1).replace(/\.0$/, ''))
  if (n >= 1e7) return `₹${trim(n / 1e7)}Cr`
  if (n >= 1e5) return `₹${trim(n / 1e5)}L`
  if (n >= 1e3) return `₹${trim(n / 1e3)}K`
  return `₹${Math.round(n)}`
}

/** 1,284 · 12.9K · 3.4L for counts on axes and tiles. */
export function compact(n: number): string {
  if (n >= 1e5) return `${(n / 1e5).toFixed(1).replace(/\.0$/, '')}L`
  if (n >= 1e4) return `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}K`
  return n.toLocaleString('en-IN')
}

export function pct(n: number | null | undefined, digits = 1): string {
  return n == null || Number.isNaN(n) ? '—' : `${n.toFixed(digits).replace(/\.0$/, '')}%`
}

export function share(part: number, whole: number): number {
  return whole > 0 ? (100 * part) / whole : 0
}

const dtFmt = new Intl.DateTimeFormat('en-IN', { timeZone: IST, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const dtYearFmt = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})
const dFmt = new Intl.DateTimeFormat('en-IN', { timeZone: IST, day: 'numeric', month: 'short', year: 'numeric' })
const tFmt = new Intl.DateTimeFormat('en-IN', { timeZone: IST, hour: 'numeric', minute: '2-digit' })

export function dateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return (d.getFullYear() === new Date().getFullYear() ? dtFmt : dtYearFmt).format(d)
}

export function dateOnly(iso: string | null | undefined): string {
  return iso ? dFmt.format(new Date(iso)) : '—'
}

export function timeOnly(iso: string | null | undefined): string {
  return iso ? tFmt.format(new Date(iso)) : '—'
}

/** "2026-11-08" (an IST day key from the API) → "8 Nov". */
export function dayLabel(key: string): string {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
}

export function minutesLabel(min: number): string {
  if (min < 60) return `${Math.max(1, Math.round(min))} min`
  if (min < 60 * 24) return `${Math.round(min / 60)} h`
  return `${Math.round(min / 1440)} d`
}

/** "5 min ago", "3 h ago", "in 2 d" (for SLA due times). */
export function relTime(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return '—'
  const diffMin = (new Date(iso).getTime() - now) / 60000
  if (Math.abs(diffMin) < 1) return 'just now'
  const label = minutesLabel(Math.abs(diffMin))
  return diffMin < 0 ? `${label} ago` : `in ${label}`
}

export function initials(name: string | null | undefined): string {
  if (!name) return '?'
  const parts = name.replace(/\(.*?\)/g, '').trim().split(/\s+/)
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() || '?'
}

export function titleCase(s: string): string {
  return s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())
}

/** 21 → "9 PM", 0 → "12 AM" (IST clock hours from Settings). */
export function hourLabel(hour: number): string {
  const h = ((hour % 24) + 24) % 24
  return `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`
}

/** Exact, spelled-out duration for settings: 30 → "30 minutes", 1440 → "1 day", 4320 → "3 days". */
export function durationLabel(minutes: number): string {
  const unit = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
  if (minutes >= 1440 && minutes % 1440 === 0) return unit(minutes / 1440, 'day')
  if (minutes >= 60 && minutes % 60 === 0) return unit(minutes / 60, 'hour')
  return unit(minutes, 'minute')
}

/** "today" or "in the last 30 days", for chart titles driven by the period filter. */
export function periodText(days: number): string {
  return days === 1 ? 'today' : `in the last ${days} days`
}
