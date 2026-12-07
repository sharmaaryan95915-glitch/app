/** Shapes returned by the /api/admin endpoints (see backend/app/routers/admin). */

export type Role = 'super_admin' | 'admin' | 'ops_manager' | 'lender_manager' | 'support_agent' | 'analyst'

export interface Staff {
  id: string
  name: string
  email: string
  role: Role
  is_active: boolean
  last_login_at: string | null
  created_at: string | null
  availability: string
  languages: string[]
  daily_lead_cap: number
  max_uncontacted: number
  works_leads: boolean
}

export interface Session {
  staff: Staff
  permissions: string[]
}

export interface Paged<T> {
  total: number
  page: number
  page_size: number
  items: T[]
}

export interface Consent {
  granted: boolean
  at?: string
  version?: string
  method?: string
}

export interface Customer {
  id: string
  name: string | null
  phone: string | null
  phone_verified: boolean
  email: string | null
  email_verified: boolean
  is_guest: boolean
  language: string | null
  status: string
  city: string | null
  state: string | null
  pincode: string | null
  consents: Record<string, Consent>
  /** PAN, Aadhaar, bank and bureau checks. Numbers are masked unless the role has `pii`. */
  kyc: Record<string, KycRecord>
  acquisition: Record<string, string>
  created_at: string | null
  last_seen_at: string | null
  deletion_requested_at: string | null
  applications?: number
}

export interface KycRecord {
  status: string
  number?: string | null
  name?: string | null
  dob?: string | null
  provider?: string | null
  reason?: string | null
  verified_at?: string | null
  at?: string | null
  ifsc?: string | null
  name_at_bank?: string | null
  score?: number | null
  band?: string | null
  active_loans?: number | null
  existing_emi?: number | null
  pulled_at?: string | null
}

export type JourneyData = Record<string, string | number | boolean | null | undefined>

export interface Application {
  id: string
  ref_no: string
  status: string
  current_step: string
  current_step_title: string
  progress_pct: number
  channel: string
  language: string
  data: JourneyData
  missing_required: string[]
  next_field: string | null
  is_complete: boolean
  consent_given: boolean
  eligible_count: number
  best_offer_amount: number | null
  created_at: string
  updated_at: string
  submitted_at: string | null
  customer: Customer | null
  city: string | null
  state: string | null
  city_tier: number | null
  loan_purpose: string | null
  loan_amount: number | null
  employment_type: string | null
  monthly_income: number | null
  channels_used: string[]
  nudge_count: number
  last_nudge_at: string | null
  nudges_paused: boolean
  resumed_count: number
  staff_notes: string | null
  last_activity_at: string
}

export interface DropoffItem extends Application {
  idle_minutes: number
  contactable: boolean
  stuck_on_field: string | null
  last_error_field: string | null
}

export interface LenderBrief {
  id: string
  name: string
  slug?: string
  type?: string
  rbi_reg_no?: string | null
  brand_color: string
  logo_url: string | null
}

export interface Offer {
  id: string
  rank: number | null
  eligible: boolean
  lender: LenderBrief & Record<string, unknown>
  amount: number
  max_amount: number
  tenure_months: number
  interest_rate: number
  apr: number
  emi: number
  processing_fee: number
  total_interest: number
  total_payable: number
  reasons: string[]
  matched: string[]
}

export interface Click {
  id: string
  lender: LenderBrief | null
  amount: number
  status: string
  status_source: string | null
  disbursed_amount: number | null
  created_at: string
  status_updated_at: string | null
  steps?: LenderStep[]
}

/** One post-approval step a lender asked for: KYC, video KYC, e-NACH, the agreement. */
export interface LenderStep {
  id: string
  click_id: string
  kind: string
  title: string
  status: 'pending' | 'opened' | 'done' | 'not_needed' | 'expired'
  instructions: string | null
  has_link: boolean
  needs_link: boolean
  open_url: string | null
  due_at: string | null
  opened_at: string | null
  completed_at: string | null
  created_at: string | null
  url?: string | null
  label?: string | null
  source?: string
  created_by?: string | null
  reminders?: number
  notified_at?: string | null
  last_reminder_at?: string | null
}

export interface AppEvent {
  id: string
  type: string
  step: string | null
  payload: Record<string, unknown> | null
  at: string
}

export interface LiveEvent extends AppEvent {
  ref_no: string
  city: string | null
  application_id: string
}

export interface Notification {
  id: string
  customer_id: string | null
  application_id: string | null
  channel: string
  template: string
  language: string | null
  to: string | null
  subject: string | null
  body: string
  link: string | null
  status: string
  provider: string | null
  error: string | null
  created_at: string
  sent_at: string | null
  clicked_at: string | null
}

export interface Conversation {
  id: string
  application_id: string | null
  channel: string
  language: string
  status: string
  engine: string
  message_count: number
  last_message_at: string
  escalation_reason?: string | null
  assigned_staff_id?: string | null
}

export interface ConversationRow extends Conversation {
  customer: { id: string; name: string | null; phone: string | null } | null
  application_ref: string | null
  current_step: string | null
  last_message: { text: string; role: string } | null
}

export interface ConversationMessage {
  id: string
  role: 'user' | 'assistant' | 'staff' | 'system' | 'tool'
  text?: string
  input_mode?: string | null
  staff_id?: string | null
  tool_calls?: unknown
  created_at: string
}

export interface Ticket {
  id: string
  ref_no: string
  category: string
  subject: string
  description: string
  status: string
  priority: string
  channel: string
  application_id: string | null
  created_at: string
  updated_at: string
  resolved_at: string | null
  csat: number | null
  sla_due_at?: string | null
}

export interface TicketRow extends Ticket {
  sla_breached: boolean
  assigned_to: string | null
  customer: { id: string; name: string | null; phone: string | null } | null
}

export interface TicketMessage {
  id: string
  author_type: 'customer' | 'staff' | 'system'
  author_name: string | null
  body: string
  internal: boolean
  created_at: string
}

export interface LenderStats {
  clicks?: number
  applied?: number
  approved?: number
  disbursed?: number
  rejected?: number
  disbursed_amount?: number
  eligible_offers?: number
}

export interface Lender {
  id: string
  name: string
  slug: string
  lender_type: string
  rbi_reg_no: string | null
  logo_url: string | null
  brand_color: string
  products: string[]
  min_amount: number
  max_amount: number
  min_tenure_months: number
  max_tenure_months: number
  interest_min: number
  interest_max: number
  processing_fee_pct: number
  processing_fee_min: number
  penal_charges: string | null
  disbursal_time: string
  utm_url: string
  kfs_url: string | null
  grievance_name: string | null
  grievance_email: string | null
  grievance_phone: string | null
  documents: string[]
  criteria: Record<string, unknown>
  is_active: boolean
  daily_lead_cap: number | null
  payout_per_lead: number
  notes: string | null
  created_at: string | null
  updated_at: string | null
  stats: LenderStats
}

export interface LendersResponse {
  lenders: Lender[]
  products: string[]
  employment_types: string[]
  credit_bands: string[]
  criteria_fields: Record<string, string>
  csv_columns: string[]
}

export interface Overview {
  period_days: number
  kpis: {
    installs: number
    new_customers: number
    registered_customers: number
    applications_started: number
    offers_shown: number
    no_offers: number
    went_to_lender: number
    disbursed: number
    disbursed_amount: number
    completion_rate: number
    stuck_now: number
    open_tickets: number
    sla_breached: number
    complaints_open: number
    conversations_waiting: number
    conversations_human: number
    nudges_sent: number
    nudge_click_rate: number
    voice_share: number
  }
  funnel: { key: string; label: string; value: number }[]
  dropoff_by_step: { step: string; count: number }[]
  series: { date: string; installs: number; started: number; offers: number; lender: number }[]
  channels: Record<string, number>
  languages: Record<string, number>
  purposes: Record<string, number>
  employment: Record<string, number>
  tiers: Record<string, number>
  top_cities: { city: string; count: number }[]
  platforms: Record<string, number>
}

export interface AuditEntry {
  id: string
  actor_type: string
  actor_name: string | null
  action: string
  entity_type: string | null
  entity_id: string | null
  details: Record<string, unknown> | null
  ip: string | null
  at: string
}

export interface NudgeSettings {
  enabled: boolean
  delays_minutes: number[]
  channels: string[]
  quiet_start_hour: number
  quiet_end_hour: number
  expire_after_days: number
  offers_reminder_hours: number
}

export interface Settings {
  support: { phone: string; email: string; whatsapp: string; hours: string }
  grievance_officer: { name: string; email: string; phone: string; address: string; response_days: number }
  nudges: NudgeSettings
  ai: { enabled: boolean }
  banner: { enabled: boolean; text: string }
}


// ---------------------------------------------------------------- tele-sales leads
export interface Lead {
  id: string
  application_id: string
  customer_id: string
  ref_no: string | null
  name: string | null
  phone: string | null
  source: string
  band: number
  status: string
  priority: 'hot' | 'warm' | 'cold'
  assigned_staff_id: string | null
  assigned_to: string | null
  assigned_at: string | null
  attempts: number
  disposition: string | null
  callback_at: string | null
  language: string
  city: string | null
  state: string | null
  loan_amount: number | null
  progress_pct: number
  app_status: string | null
  notes: string | null
  first_contact_at: string | null
  last_contact_at: string | null
  created_at: string | null
  closed_at: string | null
}

export interface LeadActivity {
  id: string
  type: string
  staff_name: string | null
  disposition: string | null
  notes: string | null
  duration_seconds: number | null
  created_at: string | null
}

export interface LeadQueue {
  availability: string
  now: Lead[]
  later: Lead[]
  today: { called: number; converted: number; in_queue: number; uncontacted: number }
  caps: { daily_lead_cap: number; max_uncontacted: number }
  dispositions: { value: string; label: string; needs_time: boolean }[]
}

export interface LeadBoard {
  agents: {
    id: string
    name: string
    email: string
    availability: string
    languages: string[]
    daily_lead_cap: number
    max_uncontacted: number
    assigned_today: number
    uncontacted: number
    open: number
    called_today: number
    at_daily_cap: boolean
    at_uncontacted_cap: boolean
  }[]
  queue: { unassigned: number; assigned: number; contacted: number; callback: number }
  today: { converted: number; called: number; handed_out: number }
}
