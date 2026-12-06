/** Small domain pieces shared by several pages: channel tags, lender marks, list links. */
import { AlarmClock, ChevronRight, FileText, Keyboard, MessageSquareText, Mic } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'

import { cn } from '../lib/cn'
import { initials, relTime } from '../lib/format'
import { useNow } from '../lib/hooks'
import { ACTIVE_TICKET_STATUSES, channelLabel, languageLabel } from '../lib/labels'

const CHANNEL_ICONS = { voice: Mic, form: Keyboard, chat: MessageSquareText } as const

export function ChannelIcon({ channel, size = 14, className }: { channel: string; size?: number; className?: string }) {
  const Icon = CHANNEL_ICONS[channel as keyof typeof CHANNEL_ICONS] ?? FileText
  return <Icon size={size} className={className} aria-hidden />
}

/** "Voice · Hindi" with the channel's icon. */
export function ChannelTag({ channel, language, className }: { channel: string; language?: string | null; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap text-muted', className)}>
      <ChannelIcon channel={channel} />
      <span>
        {channelLabel(channel)}
        {language ? ` · ${languageLabel(language)}` : ''}
      </span>
    </span>
  )
}

interface LenderLike {
  name: string
  brand_color?: string | null
}

/** The lender's initials on its brand colour, the way customers see lenders in the app. */
export function LenderMark({ lender, size = 30 }: { lender: LenderLike; size?: number }) {
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-lg font-bold text-white"
      style={{ width: size, height: size, fontSize: size * 0.36, background: lender.brand_color || '#1a3a85' }}
    >
      {initials(lender.name)}
    </span>
  )
}

export function LenderName({ lender, sub }: { lender: LenderLike | null | undefined; sub?: ReactNode }) {
  if (!lender) return <span className="text-muted">Unknown lender</span>
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <LenderMark lender={lender} />
      <span className="min-w-0">
        <span className="block font-medium text-text">{lender.name}</span>
        {sub ? <span className="block text-[12px] text-muted">{sub}</span> : null}
      </span>
    </span>
  )
}

/** A row in a side card that opens a related record. */
export function LinkRow({ to, title, meta, badge, icon }: { to: string; title: ReactNode; meta?: ReactNode; badge?: ReactNode; icon?: ReactNode }) {
  return (
    <li>
      <Link to={to} className="flex items-center gap-3 px-5 py-2.5 transition-colors hover:bg-page">
        {icon}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13.5px] font-medium text-text">{title}</span>
          {meta ? <span className="block truncate text-[12px] text-muted">{meta}</span> : null}
        </span>
        {badge}
        <ChevronRight size={16} className="shrink-0 text-faint" aria-hidden />
      </Link>
    </li>
  )
}

/** "Overdue 3 h" / "in 5 h" for active tickets; nothing once resolved. */
export function SlaText({ ticket }: { ticket: { status: string; sla_due_at?: string | null; sla_breached?: boolean } }) {
  const now = useNow()
  if (!ticket.sla_due_at || !ACTIVE_TICKET_STATUSES.includes(ticket.status)) return <span className="text-muted">—</span>
  const due = new Date(ticket.sla_due_at).getTime()
  if (due < now || ticket.sla_breached)
    return (
      <span className="inline-flex items-center gap-1 font-semibold whitespace-nowrap text-critical">
        <AlarmClock size={14} aria-hidden /> Overdue {relTime(ticket.sla_due_at, now).replace(' ago', '')}
      </span>
    )
  return <span className="whitespace-nowrap text-muted">Due {relTime(ticket.sla_due_at, now)}</span>
}
