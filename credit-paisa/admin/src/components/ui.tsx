import { ArrowLeft, Check, ChevronLeft, ChevronRight, Copy, LoaderCircle, RefreshCw, Search, TriangleExclamationPoint, X, type LucideIcon } from 'lucide-react'
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react'
import { Link } from 'react-router'

import { errorText } from '../lib/api'
import { cn } from '../lib/cn'
import { dateTime, initials, relTime } from '../lib/format'
import { useDebounced } from '../lib/hooks'
import type { Labelled, Tone } from '../lib/labels'
import { getToasts, subscribeToasts } from '../lib/toast'


// ---------------------------------------------------------------- buttons
type Variant = 'primary' | 'ink' | 'secondary' | 'ghost' | 'danger'
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-saffron text-white hover:bg-saffron-dark shadow-sm shadow-saffron/30',
  ink: 'bg-ink text-white hover:bg-ink-2',
  secondary: 'bg-white text-text border border-line-strong hover:bg-page',
  ghost: 'text-ink hover:bg-ink-soft',
  danger: 'bg-white text-critical border border-critical/40 hover:bg-critical-soft',
}
const SIZES = { sm: 'h-8 px-3 text-[13px] gap-1.5 rounded-lg', md: 'h-10 px-4 text-sm gap-2 rounded-lg' }

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: keyof typeof SIZES
  icon?: LucideIcon
  iconRight?: LucideIcon
  loading?: boolean
}

export function Button({ variant = 'secondary', size = 'md', icon: Icon, iconRight: IconRight, loading, className, children, disabled, type = 'button', ...rest }: ButtonProps) {
  const iconSize = size === 'sm' ? 15 : 17
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cn(
        'inline-flex shrink-0 items-center justify-center font-semibold whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-55',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...rest}
    >
      {loading ? <LoaderCircle size={iconSize} className="animate-spin" aria-hidden /> : Icon ? <Icon size={iconSize} aria-hidden /> : null}
      {children}
      {IconRight ? <IconRight size={iconSize} aria-hidden /> : null}
    </button>
  )
}

export function ButtonLink({ to, variant = 'secondary', size = 'md', icon: Icon, children, className }: { to: string; variant?: Variant; size?: keyof typeof SIZES; icon?: LucideIcon; children: ReactNode; className?: string }) {
  return (
    <Link to={to} className={cn('inline-flex items-center justify-center font-semibold whitespace-nowrap transition-colors', VARIANTS[variant], SIZES[size], className)}>
      {Icon ? <Icon size={size === 'sm' ? 15 : 17} aria-hidden /> : null}
      {children}
    </Link>
  )
}

export function IconButton({ icon: Icon, label, onClick, className, tone = 'default' }: { icon: LucideIcon; label: string; onClick?: () => void; className?: string; tone?: 'default' | 'inverse' }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn('inline-flex size-9 items-center justify-center rounded-lg transition-colors', tone === 'inverse' ? 'text-white/80 hover:bg-white/10' : 'text-muted hover:bg-ink-soft hover:text-ink', className)}
    >
      <Icon size={18} aria-hidden />
    </button>
  )
}

// ---------------------------------------------------------------- surfaces
export function Card({ children, className, as: As = 'section' }: { children: ReactNode; className?: string; as?: 'section' | 'div' | 'article' }) {
  return <As className={cn('rounded-xl border border-line bg-white shadow-[0_1px_2px_rgba(11,42,111,0.05)]', className)}>{children}</As>
}

export function CardHeader({ title, subtitle, actions, icon: Icon }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; icon?: LucideIcon }) {
  return (
    <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-3">
      <div className="flex min-w-0 items-start gap-2.5">
        {Icon ? <Icon size={18} className="mt-0.5 shrink-0 text-ink" aria-hidden /> : null}
        <div className="min-w-0">
          <h2 className="text-[15px] leading-snug font-semibold text-text">{title}</h2>
          {subtitle ? <p className="mt-0.5 text-[13px] leading-snug text-muted">{subtitle}</p> : null}
        </div>
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  )
}

export function PageHeader({ title, subtitle, actions, back }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; back?: { to: string; label: string } }) {
  return (
    <div className="mb-6">
      {back ? (
        <Link to={back.to} className="mb-2 inline-flex items-center gap-1 text-[13px] font-semibold text-muted hover:text-ink">
          <ArrowLeft size={15} aria-hidden /> {back.label}
        </Link>
      ) : null}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-brand text-[26px] leading-tight font-bold text-ink">{title}</h1>
          {subtitle ? <p className="mt-1 text-[14px] text-muted">{subtitle}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- badges
const TONES: Record<Tone, { pill: string; dot: string }> = {
  neutral: { pill: 'bg-[#eef0f4] text-[#3d4659]', dot: 'bg-[#8a93a6]' },
  info: { pill: 'bg-info-soft text-info', dot: 'bg-info' },
  ink: { pill: 'bg-ink-soft text-ink', dot: 'bg-ink' },
  saffron: { pill: 'bg-saffron-soft text-saffron-dark', dot: 'bg-saffron' },
  good: { pill: 'bg-good-soft text-good', dot: 'bg-good' },
  warn: { pill: 'bg-warn-soft text-warn', dot: 'bg-[#e0a100]' },
  serious: { pill: 'bg-serious-soft text-serious', dot: 'bg-serious' },
  critical: { pill: 'bg-critical-soft text-critical', dot: 'bg-critical' },
}

export function Badge({ tone = 'neutral', children, dot = false, className }: { tone?: Tone; children: ReactNode; dot?: boolean; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] leading-5 font-semibold whitespace-nowrap', TONES[tone].pill, className)}>
      {dot ? <span className={cn('size-1.5 rounded-full', TONES[tone].dot)} aria-hidden /> : null}
      {children}
    </span>
  )
}

export function StatusBadge({ value }: { value: Labelled }) {
  return (
    <Badge tone={value.tone} dot>
      {value.label}
    </Badge>
  )
}

// ---------------------------------------------------------------- form controls
const control =
  'rounded-lg border border-line-strong bg-white px-3 text-[14px] text-text placeholder:text-faint transition-colors focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/15 disabled:bg-page disabled:text-muted'

/** Controls fill their container unless the caller gives a width (Tailwind can't resolve two width classes). */
const width = (className?: string) => (/(^|\s)(w|max-w|min-w|flex)-/.test(className ?? '') ? '' : 'w-full')

export function Field({ label, hint, error, children, htmlFor, className, optional }: { label: ReactNode; hint?: ReactNode; error?: string | null; children: ReactNode; htmlFor?: string; className?: string; optional?: boolean }) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="mb-1.5 block text-[13px] font-semibold text-text">
        {label}
        {optional ? <span className="font-normal text-faint"> · optional</span> : null}
      </label>
      {children}
      {error ? <p className="mt-1 text-[12.5px] text-critical">{error}</p> : hint ? <p className="mt-1 text-[12.5px] text-muted">{hint}</p> : null}
    </div>
  )
}

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(control, width(className), 'h-10', className)} {...rest} />
}

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(control, width(className), 'min-h-24 py-2 leading-relaxed', className)} {...rest} />
}

export interface Option {
  value: string
  label: string
}

export function Select({ options, placeholder, className, ...rest }: SelectHTMLAttributes<HTMLSelectElement> & { options: Option[]; placeholder?: string }) {
  return (
    <select className={cn(control, width(className), 'h-10 pr-8', className)} {...rest}>
      {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  )
}

export function Checkbox({ checked, onChange, label, description, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; description?: ReactNode; disabled?: boolean }) {
  const id = useId()
  return (
    <label htmlFor={id} className={cn('flex items-start gap-2.5', disabled ? 'opacity-60' : 'cursor-pointer')}>
      <input id={id} type="checkbox" className="mt-0.5 size-4 accent-ink" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="block text-[14px] leading-snug text-text">{label}</span>
        {description ? <span className="block text-[12.5px] text-muted">{description}</span> : null}
      </span>
    </label>
  )
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn('relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50', checked ? 'bg-good' : 'bg-[#c9cfdb]')}
    >
      <span className={cn('inline-block size-5 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-5.5' : 'translate-x-0.5')} />
    </button>
  )
}

/** Pill tabs for presets (period, status). Counts are optional. */
export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; count?: number }[]; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-line bg-white p-1">
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={cn('inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] font-semibold transition-colors', on ? 'bg-ink text-white' : 'text-muted hover:bg-page hover:text-text')}
          >
            {o.label}
            {o.count !== undefined ? <span className={cn('tnum rounded px-1.5 text-[12px]', on ? 'bg-white/15' : 'bg-page text-muted')}>{o.count}</span> : null}
          </button>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------- overlays
function useDialog(open: boolean, onClose: () => void) {
  const panel = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    const t = setTimeout(() => {
      const target = panel.current?.querySelector<HTMLElement>('[autofocus], input:not([type=hidden]), textarea, select, button:not([data-close])')
      ;(target ?? panel.current)?.focus()
    }, 30)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      clearTimeout(t)
      document.body.style.overflow = overflow
      previous?.focus?.()
    }
  }, [open, onClose])
  return panel
}

export function Modal({ open, onClose, title, subtitle, children, footer, wide }: { open: boolean; onClose: () => void; title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const panel = useDialog(open, onClose)
  const titleId = useId()
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/40 p-4 pt-[8vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className={cn('w-full rounded-2xl bg-white shadow-2xl outline-none', wide ? 'max-w-4xl' : 'max-w-lg')}>
        <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
          <div>
            <h2 id={titleId} className="text-[17px] font-semibold text-text">
              {title}
            </h2>
            {subtitle ? <p className="mt-0.5 text-[13px] text-muted">{subtitle}</p> : null}
          </div>
          <button type="button" data-close aria-label="Close" onClick={onClose} className="-mr-2 rounded-lg p-1.5 text-muted hover:bg-page hover:text-text">
            <X size={18} aria-hidden />
          </button>
        </div>
        <div className="px-6 py-5">{children}</div>
        {footer ? <div className="flex justify-end gap-2 border-t border-line px-6 py-4">{footer}</div> : null}
      </div>
    </div>
  )
}

export function Drawer({ open, onClose, title, subtitle, children, footer }: { open: boolean; onClose: () => void; title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  const panel = useDialog(open, onClose)
  const titleId = useId()
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-ink/40" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl outline-none">
        <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
          <div className="min-w-0">
            <h2 id={titleId} className="truncate text-[18px] font-semibold text-text">
              {title}
            </h2>
            {subtitle ? <p className="mt-0.5 text-[13px] text-muted">{subtitle}</p> : null}
          </div>
          <button type="button" data-close aria-label="Close" onClick={onClose} className="-mr-2 rounded-lg p-1.5 text-muted hover:bg-page hover:text-text">
            <X size={18} aria-hidden />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer ? <div className="flex justify-end gap-2 border-t border-line bg-white px-6 py-4">{footer}</div> : null}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- states
export function Spinner({ size = 18, className }: { size?: number; className?: string }) {
  return <LoaderCircle size={size} className={cn('animate-spin text-ink', className)} aria-hidden />
}

export function Loading({ label = 'Loading…', className }: { label?: string; className?: string }) {
  return (
    <div role="status" className={cn('flex items-center justify-center gap-2 py-16 text-[14px] text-muted', className)}>
      <Spinner /> {label}
    </div>
  )
}

export function ErrorBanner({ error, onRetry, className }: { error: unknown; onRetry?: () => void; className?: string }) {
  return (
    <div role="alert" className={cn('flex items-start gap-3 rounded-xl border border-critical/30 bg-critical-soft px-4 py-3 text-[14px] text-critical', className)}>
      <TriangleExclamationPoint size={18} className="mt-0.5 shrink-0" aria-hidden />
      <p className="flex-1">{errorText(error)}</p>
      {onRetry ? (
        <Button size="sm" variant="secondary" icon={RefreshCw} onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  )
}

export function Notice({ tone = 'info', icon: Icon, children, className }: { tone?: Tone; icon?: LucideIcon; children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-start gap-2.5 rounded-xl px-4 py-3 text-[13.5px] leading-relaxed', TONES[tone].pill, className)}>
      {Icon ? <Icon size={17} className="mt-0.5 shrink-0" aria-hidden /> : null}
      <div className="flex-1">{children}</div>
    </div>
  )
}

export function EmptyState({ icon: Icon, title, children, action }: { icon: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <div className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-ink-soft text-ink">
        <Icon size={22} aria-hidden />
      </div>
      <p className="text-[15px] font-semibold text-text">{title}</p>
      {children ? <p className="mt-1 max-w-md text-[13.5px] text-muted">{children}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  )
}

// ---------------------------------------------------------------- tables
export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('overflow-x-auto', className)}>
      <table className="w-full border-collapse text-left text-[13.5px]">{children}</table>
    </div>
  )
}

export function Th({ children, className, align = 'left' }: { children?: ReactNode; className?: string; align?: 'left' | 'right' | 'center' }) {
  return (
    <th scope="col" className={cn('border-b border-line bg-[#fafbfd] px-4 py-2.5 text-[12px] font-semibold tracking-wide whitespace-nowrap text-muted uppercase', align === 'right' && 'text-right', align === 'center' && 'text-center', className)}>
      {children}
    </th>
  )
}

export function Td({ children, className, align = 'left', colSpan }: { children?: ReactNode; className?: string; align?: 'left' | 'right' | 'center'; colSpan?: number }) {
  return (
    <td colSpan={colSpan} className={cn('border-b border-line px-4 py-3 align-middle', align === 'right' && 'tnum text-right', align === 'center' && 'text-center', className)}>
      {children}
    </td>
  )
}

/** A table row that opens a record. The link keeps it keyboard- and middle-click friendly. */
export function RowLink({ to, children, label }: { to: string; children: ReactNode; label: string }) {
  return (
    <tr className="group relative cursor-pointer transition-colors hover:bg-[#f7f9fd]">
      {children}
      <td className="w-0 border-b border-line p-0">
        <Link to={to} aria-label={label} className="absolute inset-0 focus-visible:outline-offset-[-2px]" />
      </td>
    </tr>
  )
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  if (total === 0) return null
  const from = (page - 1) * pageSize + 1
  const to = Math.min(total, page * pageSize)
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3 text-[13px] text-muted">
      <span className="tnum">
        {from.toLocaleString('en-IN')}–{to.toLocaleString('en-IN')} of {total.toLocaleString('en-IN')}
      </span>
      <div className="flex items-center gap-1">
        <Button size="sm" variant="ghost" icon={ChevronLeft} disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <span className="tnum px-2">
          Page {page} of {pages}
        </span>
        <Button size="sm" variant="ghost" iconRight={ChevronRight} disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- small pieces
export function Avatar({ name, size = 36, className }: { name: string | null | undefined; size?: number; className?: string }) {
  return (
    <span
      aria-hidden
      style={{ width: size, height: size, fontSize: size * 0.38 }}
      className={cn('inline-flex shrink-0 items-center justify-center rounded-full bg-ink-soft font-semibold text-ink', className)}
    >
      {initials(name)}
    </span>
  )
}

export function Time({ iso, relative = false, className }: { iso: string | null | undefined; relative?: boolean; className?: string }) {
  if (!iso) return <span className={className}>—</span>
  return (
    <time dateTime={iso} title={`${dateTime(iso)} IST`} className={cn('whitespace-nowrap', className)}>
      {relative ? relTime(iso) : dateTime(iso)}
    </time>
  )
}

export function KeyValues({ items, className }: { items: [ReactNode, ReactNode][]; className?: string }) {
  return (
    <dl className={cn('grid grid-cols-[minmax(120px,40%)_1fr] gap-x-4 gap-y-2.5 text-[14px]', className)}>
      {items.map(([k, v], i) => (
        <div key={i} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd className="min-w-0 font-medium break-words text-text">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false)
  return (
    <Button
      size="sm"
      variant="secondary"
      icon={done ? Check : Copy}
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setDone(true)
          setTimeout(() => setDone(false), 1500)
        })
      }}
    >
      {done ? 'Copied' : label}
    </Button>
  )
}

/** A number tile. `to` makes the whole tile a link to the list behind the number. */
export function Stat({ label, value, sub, icon: Icon, tone, to, className }: { label: string; value: ReactNode; sub?: ReactNode; icon?: LucideIcon; tone?: Tone; to?: string; className?: string }) {
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-semibold text-muted">{label}</span>
        {Icon ? (
          <span className={cn('flex size-7 items-center justify-center rounded-lg', tone ? TONES[tone].pill : 'bg-ink-soft text-ink')}>
            <Icon size={15} aria-hidden />
          </span>
        ) : null}
      </div>
      <div className="mt-1.5 text-[26px] leading-tight font-bold text-text">{value}</div>
      {sub ? <div className="mt-0.5 text-[12.5px] text-muted">{sub}</div> : null}
    </>
  )
  const cls = cn('block rounded-xl border border-line bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(11,42,111,0.05)]', className)
  return to ? (
    <Link to={to} className={cn(cls, 'transition-colors hover:border-ink/30 hover:bg-[#fbfcff]')}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  )
}

// ---------------------------------------------------------------- toasts
export function Toaster() {
  const items = useSyncExternalStore(subscribeToasts, getToasts)
  return (
    <div aria-live="polite" className="pointer-events-none fixed right-6 bottom-6 z-[60] flex flex-col gap-2">
      {items.map((t) => (
        <div
          key={t.id}
          className={cn('pointer-events-auto flex items-center gap-2 rounded-xl px-4 py-3 text-[14px] font-medium text-white shadow-lg', t.tone === 'good' ? 'bg-ink' : 'bg-critical')}
        >
          {t.tone === 'good' ? <Check size={16} aria-hidden /> : <TriangleExclamationPoint size={16} aria-hidden />}
          {t.text}
        </div>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------- filters
/** One left-aligned row of filters above the content they scope. */
export function FilterBar({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('mb-4 flex flex-wrap items-center gap-2.5', className)}>{children}</div>
}

/** Search box that reports a settled value; follows the URL when it changes elsewhere. */
export function SearchBox({ value, onChange, placeholder, className }: { value: string; onChange: (v: string) => void; placeholder: string; className?: string }) {
  const [text, setText] = useState(value)
  const [external, setExternal] = useState(value)
  if (value !== external) {
    setExternal(value)
    setText(value)
  }
  const settled = useDebounced(text)
  const latest = useRef({ value, onChange })
  useEffect(() => {
    latest.current = { value, onChange }
  })
  useEffect(() => {
    if (settled !== latest.current.value) latest.current.onChange(settled)
  }, [settled])
  return (
    <div className={cn('relative w-full max-w-xs', className)}>
      <Search size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" aria-hidden />
      <input
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className={cn(control, 'h-10 w-full pl-9')}
      />
    </div>
  )
}

/** Thin meter: the fill carries progress, the track is a lighter step of the same hue. */
export function Meter({ pct, className, tone = 'ink' }: { pct: number; className?: string; tone?: 'ink' | 'good' | 'saffron' }) {
  const fill = tone === 'good' ? 'bg-good' : tone === 'saffron' ? 'bg-saffron' : 'bg-ink'
  const track = tone === 'good' ? 'bg-good-soft' : tone === 'saffron' ? 'bg-saffron-soft' : 'bg-ink-soft'
  return (
    <div className={cn('h-1.5 w-full overflow-hidden rounded-full', track, className)} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
      <div className={cn('h-full rounded-full', fill)} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </div>
  )
}
