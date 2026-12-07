/** Plain-English labels for the codes the API uses, plus badge tones. */
import { titleCase } from './format'

export type Tone = 'neutral' | 'info' | 'ink' | 'accent' | 'good' | 'warn' | 'serious' | 'critical'
export interface Labelled {
  label: string
  tone: Tone
}

const lookup = (map: Record<string, string>) => (key: string | null | undefined) =>
  key == null ? '—' : (map[key] ?? titleCase(key))

const toneLookup = (map: Record<string, Labelled>) => (key: string | null | undefined): Labelled =>
  key == null ? { label: '—', tone: 'neutral' } : (map[key] ?? { label: titleCase(key), tone: 'neutral' })

export const APP_STATUS: Record<string, Labelled> = {
  draft: { label: 'Not started', tone: 'neutral' },
  in_progress: { label: 'In progress', tone: 'info' },
  offers_ready: { label: 'Offers ready', tone: 'ink' },
  no_offers: { label: 'No offers', tone: 'serious' },
  redirected: { label: 'Sent to lender', tone: 'accent' },
  applied: { label: 'Applied at lender', tone: 'accent' },
  approved: { label: 'Approved', tone: 'good' },
  disbursed: { label: 'Disbursed', tone: 'good' },
  rejected: { label: 'Rejected', tone: 'critical' },
  expired: { label: 'Expired', tone: 'neutral' },
}
export const appStatus = toneLookup(APP_STATUS)

export const CLICK_STATUS: Record<string, Labelled> = {
  clicked: { label: 'Opened lender link', tone: 'accent' },
  applied: { label: 'Applied', tone: 'info' },
  approved: { label: 'Approved', tone: 'good' },
  disbursed: { label: 'Disbursed', tone: 'good' },
  rejected: { label: 'Rejected', tone: 'critical' },
}
export const clickStatus = toneLookup(CLICK_STATUS)

export const CLICK_SOURCES: Record<string, string> = { postback: 'Lender (postback)', customer: 'Customer', click: 'No update yet' }
export const clickSource = lookup(CLICK_SOURCES)

export const STEPS: Record<string, string> = {
  loan: 'Loan need',
  personal: 'About you',
  work: 'Work & income',
  credit: 'Credit profile',
  review: 'Review & consent',
  offers: 'Offers',
}
export const STEP_ORDER = ['loan', 'personal', 'work', 'credit', 'review']
export const stepLabel = lookup(STEPS)

export const CHANNELS: Record<string, string> = { voice: 'Voice', form: 'Form', chat: 'Chat' }
export const channelLabel = lookup(CHANNELS)

export const LANGUAGES: Record<string, string> = {
  hi: 'Hindi',
  en: 'English',
  bn: 'Bengali',
  mr: 'Marathi',
  te: 'Telugu',
  ta: 'Tamil',
  gu: 'Gujarati',
  kn: 'Kannada',
  ml: 'Malayalam',
  pa: 'Punjabi',
  or: 'Odia',
}
export const languageLabel = lookup(LANGUAGES)

export const PURPOSES: Record<string, string> = {
  business: 'Business / shop',
  agriculture: 'Agriculture',
  personal: 'Personal need',
  medical: 'Medical',
  education: 'Education',
  home_improvement: 'Home repair',
  vehicle: 'Vehicle',
  wedding: 'Wedding',
  unknown: 'Not given yet',
}
export const purposeLabel = lookup(PURPOSES)

export const EMPLOYMENT: Record<string, string> = {
  salaried: 'Salaried',
  business_owner: 'Shop / business owner',
  msme: 'MSME (Udyam / GST)',
  farmer: 'Farmer',
  gig_worker: 'Gig worker',
  professional: 'Self-employed professional',
  other: 'Other',
  unknown: 'Not given yet',
}
export const employmentLabel = lookup(EMPLOYMENT)

export const BUSINESS_TYPES: Record<string, string> = {
  kirana_retail: 'Kirana / retail',
  trading_wholesale: 'Trading / wholesale',
  manufacturing: 'Manufacturing',
  services: 'Services',
  food_restaurant: 'Food / restaurant',
  transport: 'Transport',
  agri_business: 'Agri business',
  other: 'Other',
}

export const CREDIT_BANDS: Record<string, string> = {
  '750_plus': '750 and above',
  '700_749': '700 – 749',
  '650_699': '650 – 699',
  below_650: 'Below 650',
  unknown: "Doesn't know",
}

export const INCOME_MODES: Record<string, string> = { bank: 'Bank transfer', upi: 'UPI', cash: 'Cash', mixed: 'Mixed' }
export const GENDERS: Record<string, string> = { male: 'Male', female: 'Female', other: 'Other' }

export const FIELDS: Record<string, string> = {
  loan_purpose: 'Loan purpose',
  loan_amount: 'Loan amount',
  tenure_months: 'Tenure',
  full_name: 'Full name',
  age: 'Age',
  gender: 'Gender',
  pincode: 'Pincode',
  email: 'Email',
  employment_type: 'Work type',
  monthly_income: 'Monthly income',
  business_type: 'Business type',
  work_years: 'Years in this work',
  land_acres: 'Land (acres)',
  annual_turnover: 'Annual turnover',
  gst_registered: 'GST registered',
  udyam_registered: 'Udyam registered',
  income_mode: 'Income received by',
  existing_emi: 'Existing EMIs / month',
  credit_score_range: 'Credit score',
  has_defaults: 'Missed EMIs in the past',
  has_bank_account: 'Has a bank account',
  pan: 'PAN',
}
export const fieldLabel = lookup(FIELDS)

export const FIELDS_BY_STEP: Record<string, string[]> = {
  loan: ['loan_purpose', 'loan_amount', 'tenure_months'],
  personal: ['full_name', 'age', 'gender', 'pincode', 'email'],
  work: ['employment_type', 'business_type', 'work_years', 'land_acres', 'monthly_income', 'annual_turnover', 'income_mode', 'gst_registered', 'udyam_registered'],
  credit: ['existing_emi', 'credit_score_range', 'has_defaults', 'has_bank_account', 'pan'],
}

const MONEY_FIELDS = new Set(['loan_amount', 'monthly_income', 'annual_turnover', 'existing_emi'])
const OPTION_MAPS: Record<string, Record<string, string>> = {
  loan_purpose: PURPOSES,
  employment_type: EMPLOYMENT,
  business_type: BUSINESS_TYPES,
  credit_score_range: CREDIT_BANDS,
  income_mode: INCOME_MODES,
  gender: GENDERS,
}

export function fieldValue(key: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (MONEY_FIELDS.has(key) && typeof value === 'number') return `₹${value.toLocaleString('en-IN')}`
  if (key === 'tenure_months') return `${value} months`
  if (key === 'work_years') return `${value} years`
  if (OPTION_MAPS[key]) return OPTION_MAPS[key][String(value)] ?? titleCase(String(value))
  return String(value)
}

export const TICKET_STATUS: Record<string, Labelled> = {
  open: { label: 'Open', tone: 'critical' },
  in_progress: { label: 'In progress', tone: 'info' },
  waiting_customer: { label: 'Waiting on customer', tone: 'warn' },
  resolved: { label: 'Resolved', tone: 'good' },
  closed: { label: 'Closed', tone: 'neutral' },
}
export const ticketStatus = toneLookup(TICKET_STATUS)
export const ACTIVE_TICKET_STATUSES = ['open', 'in_progress', 'waiting_customer']

export const TICKET_CATEGORY: Record<string, string> = {
  query: 'Question',
  complaint: 'Complaint',
  grievance: 'Grievance',
  lender_issue: 'Lender issue',
  technical: 'App problem',
  data_privacy: 'Data & privacy',
}
export const ticketCategory = lookup(TICKET_CATEGORY)

export const PRIORITY: Record<string, Labelled> = {
  low: { label: 'Low', tone: 'neutral' },
  medium: { label: 'Medium', tone: 'info' },
  high: { label: 'High', tone: 'serious' },
  urgent: { label: 'Urgent', tone: 'critical' },
}
export const priority = toneLookup(PRIORITY)

export const CONV_STATUS: Record<string, Labelled> = {
  escalated: { label: 'Needs a person', tone: 'critical' },
  human: { label: 'With staff', tone: 'accent' },
  bot: { label: 'With Saathi', tone: 'ink' },
  closed: { label: 'Closed', tone: 'neutral' },
}
export const convStatus = toneLookup(CONV_STATUS)

export const NOTIF_STATUS: Record<string, Labelled> = {
  sent: { label: 'Sent', tone: 'good' },
  failed: { label: 'Failed', tone: 'critical' },
  queued: { label: 'Queued', tone: 'info' },
  skipped: { label: 'Skipped', tone: 'neutral' },
}
export const notifStatus = toneLookup(NOTIF_STATUS)

export const NOTIF_CHANNELS: Record<string, string> = { push: 'Push', whatsapp: 'WhatsApp', sms: 'SMS', email: 'Email' }
export const notifChannel = lookup(NOTIF_CHANNELS)

export const TEMPLATES: Record<string, string> = {
  otp: 'Login OTP',
  resume_1: 'Resume reminder 1',
  resume_2: 'Resume reminder 2',
  resume_3: 'Resume reminder 3',
  offers_ready: 'Offers ready',
  ticket_update: 'Support reply',
  staff_reply: 'Live chat reply',
}
export const templateLabel = lookup(TEMPLATES)

export const EVENTS: Record<string, string> = {
  started: 'Started an application',
  assistant_opened: 'Opened Saathi',
  fields_updated: 'Updated details',
  step_completed: 'Finished a step',
  field_error: 'Entered something invalid',
  consent_given: 'Gave consent',
  consent_declined: 'Declined consent',
  offers_generated: 'Got matched with lenders',
  lender_redirect: 'Went to a lender',
  lender_applied: 'Applied at lender',
  lender_approved: 'Approved by lender',
  lender_disbursed: 'Loan disbursed',
  lender_rejected: 'Rejected by lender',
  lender_not_applied: 'Did not apply at lender',
  nudge_sent: 'Reminder sent',
  nudge_clicked: 'Opened a reminder',
  resumed: 'Came back',
  reactivated: 'Reopened an expired application',
  expired: 'Expired after inactivity',
  nudges_paused: 'Reminders paused',
  nudges_resumed: 'Reminders resumed',
  ticket_created: 'Raised a support request',
  deletion_requested: 'Asked to delete their data',
  screen_view: 'Viewed a screen',
}
export const eventLabel = lookup(EVENTS)

export const ROLES: Record<string, { label: string; blurb: string }> = {
  super_admin: { label: 'Super admin', blurb: 'Everything, including other super admins' },
  admin: { label: 'Admin', blurb: 'Everything except managing super admins' },
  ops_manager: { label: 'Operations manager', blurb: 'Applications, drop-offs, reminders, support, exports' },
  lender_manager: { label: 'Lender partnerships', blurb: 'Lenders, eligibility rules and UTM links' },
  support_agent: { label: 'Support agent', blurb: 'Tickets, live chat and reminders' },
  analyst: { label: 'Analyst', blurb: 'Read-only reports and exports, numbers masked' },
  telecaller: { label: 'Tele-sales executive', blurb: 'Their own lead queue and the numbers to call' },
}
export const roleLabel = (r: string) => ROLES[r]?.label ?? titleCase(r)

export const PERMISSIONS: Record<string, string> = {
  dashboard: 'Overview & analytics',
  applications: 'See applications',
  'applications:write': 'Edit applications',
  customers: 'See customers',
  'customers:write': 'Block customers',
  pii: 'See full phone & email',
  dropoffs: 'See drop-offs',
  nudges: 'Send reminders',
  lenders: 'See lenders',
  'lenders:write': 'Edit lenders & links',
  tickets: 'See tickets',
  'tickets:write': 'Reply to tickets',
  conversations: 'See Saathi chats',
  'conversations:write': 'Take over chats',
  notifications: 'Message outbox',
  exports: 'Download CSV exports',
  leads: 'See leads',
  'leads:work': 'Call leads',
  'leads:assign': 'Hand out & move leads',
  audit: 'Audit log',
  staff: 'Manage staff',
  settings: 'Change settings',
}

export const LENDER_TYPES = ['Bank', 'NBFC', 'SFB', 'MFI', 'Fintech NBFC', 'Cooperative']

/** Select options from a label map, without the "not given yet" placeholder. */
export const optionsOf = (map: Record<string, string>) =>
  Object.entries(map)
    .filter(([k]) => k !== 'unknown')
    .map(([value, label]) => ({ value, label }))

export const labelledOptions = (map: Record<string, Labelled>) => Object.entries(map).map(([value, l]) => ({ value, label: l.label }))

export const CONSENTS: Record<string, string> = {
  share_with_lenders: 'Share details with matched lenders',
  bureau_check: 'Lenders may check credit bureau',
  whatsapp: 'Updates on WhatsApp',
  reminders: 'Reminders about unfinished applications',
  marketing: 'Offers and marketing messages',
  processing: 'Process data to find loan offers',
}
export const consentLabel = lookup(CONSENTS)

export const PLATFORMS: Record<string, string> = { android: 'Android', ios: 'iPhone', web: 'Web' }
export const platformLabel = lookup(PLATFORMS)

/** Period presets used by the dashboards and the message log. */
export const PERIODS = [
  { value: '1', label: 'Today' },
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
]

export const AUDIT_ACTIONS: Record<string, string> = {
  login: 'Signed in',
  login_failed: 'Failed sign-in',
  login_sms: 'Customer signed in by SMS code',
  login_whatsapp: 'Customer signed in by WhatsApp code',
  login_email: 'Customer signed in by email code',
  view_application: 'Viewed an application',
  view_customer: 'Viewed a customer',
  export: 'Downloaded a CSV',
  staff_created: 'Added a staff member',
  staff_updated: 'Changed a staff member',
  setting_changed: 'Changed a setting',
  lender_created: 'Added a lender',
  lender_updated: 'Edited a lender',
  lender_activated: 'Made a lender live',
  lender_paused: 'Paused a lender',
  lenders_imported: 'Imported lenders',
  lender_postback: 'Lender sent a status update',
  application_updated: 'Edited an application',
  nudge_sent: 'Sent a reminder',
  nudges_run: 'Ran due reminders',
  customer_updated: 'Changed a customer',
  deletion_requested: 'Customer asked to delete their data',
  conversation_takeover: 'Took over a chat',
  conversation_reply: 'Replied in a chat',
  conversation_released: 'Handed a chat back to Saathi',
  conversation_closed: 'Closed a chat',
  ticket_updated: 'Updated a ticket',
  ticket_reply: 'Replied to a ticket',
  ticket_note: 'Added a ticket note',
}
export const auditAction = lookup(AUDIT_ACTIONS)

/** Analytics events the app sends (mobile/src/lib/analytics.ts), in customer-journey words. */
export const APP_EVENTS: Record<string, string> = {
  language_selected: 'Chose a language',
  guest_login: 'Continued as guest',
  otp_requested: 'Asked for an OTP',
  login_success: 'Signed in with OTP',
  saathi_opened: 'Opened Saathi (voice or chat)',
  saathi_turn: 'Spoke or typed to Saathi',
  form_opened: 'Opened the form',
  form_step_done: 'Finished a form step',
  offers_generated: 'Got lender matches',
  offers_viewed: 'Looked at offers',
  lender_redirect: 'Went to a lender',
  lender_self_report: 'Told us if they applied',
  lender_status_reported: 'Told us the lender’s decision',
  resumed: 'Came back from a reminder',
  ticket_created: 'Raised a query or complaint',
  consent_changed: 'Changed a consent',
  data_exported: 'Downloaded their data',
  deletion_requested: 'Asked to delete their data',
}
export const appEvent = lookup(APP_EVENTS)


/** Identity checks on the customer record (Admin > Customers > one customer). */
export const KYC_LABELS: Record<string, string> = {
  pan: 'PAN',
  aadhaar: 'Aadhaar',
  bank: 'Bank account',
  bureau: 'Credit bureau',
}

export const KYC_STATUS: Record<string, string> = {
  verified: 'Verified',
  pulled: 'Pulled',
  unchecked: 'Not checked',
  failed: 'No match',
}


/** The steps a lender runs after it approves. Order matches the backend's KINDS. */
export const LENDER_STEP_KINDS: { value: string; label: string; hint: string }[] = [
  { value: 'kyc', label: 'KYC', hint: 'Aadhaar / PAN KYC link from the lender' },
  { value: 'video_kyc', label: 'Video KYC', hint: 'V-KYC call booking or link' },
  { value: 'documents', label: 'Documents', hint: 'Bank statement, salary slip, PDD upload' },
  { value: 'selfie', label: 'Selfie / photo', hint: 'Live photo capture' },
  { value: 'bank_verification', label: 'Bank account check', hint: 'Penny-drop or account verification' },
  { value: 'nach', label: 'e-NACH', hint: 'Auto-debit mandate registration' },
  { value: 'emandate', label: 'e-Mandate', hint: 'Where the lender treats this separately from NACH' },
  { value: 'agreement', label: 'Loan agreement', hint: 'e-Sign / sanction letter' },
  { value: 'reference', label: 'References', hint: 'Reference contact details' },
  { value: 'physical_verification', label: 'Physical verification', hint: 'Field visit — usually no link, add instructions' },
  { value: 'other', label: 'Something else', hint: 'Anything the lender asks for that is not listed' },
]

export const LENDER_STEP_STATUS: Record<string, Labelled> = {
  pending: { label: 'Pending', tone: 'warn' },
  opened: { label: 'Opened', tone: 'info' },
  done: { label: 'Done', tone: 'good' },
  not_needed: { label: 'Not needed', tone: 'neutral' },
  expired: { label: 'Expired', tone: 'critical' },
}
export const lenderStepStatus = toneLookup(LENDER_STEP_STATUS)


/** Tele-sales. The engine that fills this queue lives in backend services/leads.py. */
export const LEAD_STATUS: Record<string, Labelled> = {
  new: { label: 'Waiting to be given out', tone: 'warn' },
  assigned: { label: 'To call', tone: 'accent' },
  contacted: { label: 'Spoken to', tone: 'info' },
  callback: { label: 'Call back', tone: 'ink' },
  converted: { label: 'Finished the application', tone: 'good' },
  lost: { label: 'Lost', tone: 'critical' },
  closed: { label: 'Closed', tone: 'neutral' },
}
export const leadStatus = toneLookup(LEAD_STATUS)

export const LEAD_PRIORITY: Record<string, Labelled> = {
  hot: { label: 'Hot', tone: 'critical' },
  warm: { label: 'Warm', tone: 'warn' },
  cold: { label: 'Cold', tone: 'neutral' },
}
export const leadPriority = toneLookup(LEAD_PRIORITY)

export const LEAD_SOURCES: Record<string, string> = {
  dropoff: 'Stopped part-way',
  offers_idle: 'Saw offers, did not go',
  no_offers: 'No offers matched',
  lender_stuck: 'Stuck with the lender',
  manual: 'Raised by staff',
}
export const leadSource = lookup(LEAD_SOURCES)

export const LEAD_DISPOSITIONS: Record<string, string> = {
  interested: 'Interested, will finish',
  call_back: 'Asked to call back',
  no_answer: 'No answer',
  switched_off: 'Phone switched off',
  busy: 'Busy, call later',
  language_barrier: 'Language problem',
  wrong_number: 'Wrong number',
  not_interested: 'Not interested',
  took_loan_elsewhere: 'Took a loan elsewhere',
  not_eligible: 'Not eligible anywhere',
  do_not_call: 'Asked not to be called',
  converted: 'Finished the application',
}
export const leadDisposition = lookup(LEAD_DISPOSITIONS)

export const AVAILABILITY: Record<string, Labelled> = {
  available: { label: 'Available', tone: 'good' },
  busy: { label: 'On a call', tone: 'warn' },
  break: { label: 'On a break', tone: 'info' },
  offline: { label: 'Offline', tone: 'neutral' },
}
export const availability = toneLookup(AVAILABILITY)
