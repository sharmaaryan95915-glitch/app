/** Icons and one-line details for application events (live feed and timelines). */
import {
  Activity,
  BadgeIndianRupee,
  Bell,
  BellOff,
  BellRing,
  CircleCheck,
  CirclePause,
  CirclePlay,
  CircleX,
  FileText,
  Headset,
  Hourglass,
  Landmark,
  Mic,
  MousePointerClick,
  PencilLine,
  RefreshCw,
  ShieldCheck,
  Trash,
  TriangleExclamationPoint,
  type LucideIcon,
} from 'lucide-react'

import { inr } from './format'
import { channelLabel, fieldLabel, languageLabel, notifChannel, stepLabel, templateLabel, ticketCategory } from './labels'
import type { AppEvent } from './types'

const ICONS: Record<string, LucideIcon> = {
  started: FileText,
  assistant_opened: Mic,
  fields_updated: PencilLine,
  step_completed: CircleCheck,
  field_error: TriangleExclamationPoint,
  consent_given: ShieldCheck,
  consent_declined: CircleX,
  offers_generated: BadgeIndianRupee,
  lender_redirect: Landmark,
  lender_applied: Landmark,
  lender_approved: CircleCheck,
  lender_disbursed: BadgeIndianRupee,
  lender_rejected: CircleX,
  lender_not_applied: CircleX,
  nudge_sent: Bell,
  nudge_clicked: BellRing,
  resumed: RefreshCw,
  reactivated: RefreshCw,
  expired: Hourglass,
  nudges_paused: CirclePause,
  nudges_resumed: CirclePlay,
  ticket_created: Headset,
  deletion_requested: Trash,
  screen_view: MousePointerClick,
}

export function eventIcon(type: string): LucideIcon {
  return ICONS[type] ?? (type.startsWith('nudge') ? BellOff : Activity)
}

const VIA: Record<string, string> = {
  form: 'in the form',
  voice: 'by voice',
  chat: 'in chat',
  agent_voice: 'Saathi, by voice',
  agent_text: 'Saathi, typed',
}

/** Problems the API reports for a field, in words a support agent can repeat to a customer. */
export const ERROR_CODES: Record<string, string> = {
  invalid_bool: 'not a yes or no',
  invalid_email: 'email format wrong',
  invalid_name: 'name not valid',
  invalid_option: 'not one of the options',
  invalid_pan: 'PAN format wrong',
  invalid_pincode: 'unknown pincode',
  invalid_value: 'not understood',
  too_large: 'too high',
  too_small: 'too low',
  too_long: 'too long',
  too_short: 'too short',
  unknown_field: 'unknown question',
}

export function eventDetail(e: Pick<AppEvent, 'type' | 'step' | 'payload'>): string {
  const p = (e.payload ?? {}) as Record<string, unknown>
  const s = (k: string) => (p[k] == null ? '' : String(p[k]))
  const join = (...parts: string[]) => parts.filter(Boolean).join(' · ')
  switch (e.type) {
    case 'started':
    case 'assistant_opened':
      return join(channelLabel(s('channel')), s('language') ? languageLabel(s('language')) : '')
    case 'fields_updated': {
      const fields = Array.isArray(p.fields) ? (p.fields as string[]).map((f) => fieldLabel(f)) : []
      const shown = fields.length > 3 ? `${fields.slice(0, 3).join(', ')} +${fields.length - 3}` : fields.join(', ')
      return join(shown, VIA[s('via')] ?? '')
    }
    case 'step_completed':
      return e.step ? `${stepLabel(e.step)} done${s('next') ? `, now ${stepLabel(s('next'))}` : ''}` : ''
    case 'field_error':
      return join(fieldLabel(s('field')), ERROR_CODES[s('code')] ?? s('code').replace(/_/g, ' '))
    case 'consent_given':
    case 'consent_declined':
      return join(s('method') ? `by ${s('method')}` : '', s('words') ? `“${s('words').slice(0, 80)}”` : '')
    case 'offers_generated':
      return join(`${s('eligible') || 0} of ${s('evaluated') || 0} lenders matched`, p.best_amount ? `best ${inr(Number(p.best_amount))}` : '')
    case 'lender_redirect':
      return join(
        s('lender')
          .split('-')
          .map((w) => (w.length <= 3 && w !== 'agri' ? w.toUpperCase() : w[0]?.toUpperCase() + w.slice(1)))
          .join(' '),
        p.amount ? inr(Number(p.amount)) : '',
      )
    case 'lender_applied':
    case 'lender_approved':
    case 'lender_disbursed':
    case 'lender_rejected':
    case 'lender_not_applied':
      return join(p.amount ? inr(Number(p.amount)) : '', s('source') ? `reported by ${s('source')}` : '')
    case 'nudge_sent': {
      const channels = Array.isArray(p.channels) ? (p.channels as string[]).map((c) => notifChannel(c)).join(', ') : ''
      return join(templateLabel(s('template')), channels, p.manual ? `sent by ${s('by') || 'staff'}` : 'automatic')
    }
    case 'nudge_clicked':
      return join(notifChannel(s('channel')), templateLabel(s('template')))
    case 'resumed':
      return s('via') === 'link' ? 'from a reminder link' : ''
    case 'expired':
      return s('inactive_days') ? `after ${s('inactive_days')} days without activity` : ''
    case 'nudges_paused':
      return s('by') ? `by ${s('by')}` : s('reason') ? s('reason').replace(/_/g, ' ') : ''
    case 'nudges_resumed':
      return s('by') ? `by ${s('by')}` : ''
    case 'ticket_created':
      return join(s('ref'), s('category') ? ticketCategory(s('category')) : '')
    default:
      return e.step ? stepLabel(e.step) : ''
  }
}
