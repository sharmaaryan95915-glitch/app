export type LangCode = 'en' | 'hi' | 'bn' | 'mr' | 'te' | 'ta' | 'gu' | 'kn' | 'ml' | 'pa' | 'or';

export interface Language {
  code: LangCode;
  name: string;
  native: string;
  speech: string;
}

export interface Consent {
  granted: boolean;
  at: string;
}

export interface Customer {
  id: string;
  name: string | null;
  phone: string | null;
  phone_verified: boolean;
  email: string | null;
  email_verified: boolean;
  is_guest: boolean;
  language: LangCode;
  city: string | null;
  state: string | null;
  consents: Record<string, Consent>;
  created_at: string;
}

export type AppStatus =
  | 'draft'
  | 'in_progress'
  | 'offers_ready'
  | 'no_offers'
  | 'redirected'
  | 'applied'
  | 'approved'
  | 'disbursed'
  | 'rejected'
  | 'expired';

export type StepKey = 'loan' | 'personal' | 'work' | 'credit' | 'review';

export interface LenderRedirect {
  id: string;
  lender: { id: string; name: string; brand_color: string; logo_url: string | null } | null;
  amount: number | null;
  status: 'clicked' | 'applied' | 'approved' | 'disbursed' | 'rejected';
  status_source: string | null;
  disbursed_amount: number | null;
  created_at: string;
  status_updated_at: string | null;
}

/** One step a lender asks for after it approves: KYC, video KYC, e-NACH, the agreement. */
export interface LenderStep {
  id: string;
  click_id: string;
  kind: string;
  title: string;
  status: 'pending' | 'opened' | 'done' | 'not_needed' | 'expired';
  instructions: string | null;
  has_link: boolean;
  needs_link: boolean;
  open_url: string | null;
  due_at: string | null;
  opened_at: string | null;
  completed_at: string | null;
  created_at: string | null;
  application_id?: string;
  lender?: { id: string; name: string; brand_color: string; logo_url: string | null } | null;
}

export interface TrackedLender {
  click_id: string;
  lender: {
    id: string;
    name: string;
    brand_color: string;
    logo_url: string | null;
    disbursal_time?: string;
    grievance_email?: string | null;
    grievance_phone?: string | null;
  } | null;
  status: LenderRedirect['status'];
  status_source: string | null;
  amount: number | null;
  stage: { index: number; total: number; rejected: boolean };
  applied_at: string | null;
  updated_at: string | null;
  tasks: LenderStep[];
  pending_count: number;
}

export interface Tracking {
  lenders: TrackedLender[];
  pending_count: number;
}

export interface Application {
  id: string;
  ref_no: string;
  status: AppStatus;
  current_step: StepKey | 'offers';
  current_step_title: string;
  progress_pct: number;
  channel: 'voice' | 'form' | 'chat';
  language: LangCode;
  data: Record<string, any>;
  missing_required: string[];
  next_field: string | null;
  is_complete: boolean;
  consent_given: boolean | null;
  eligible_count: number | null;
  best_offer_amount: number | null;
  created_at: string;
  updated_at: string;
  submitted_at: string | null;
  resume_token: string;
  lender_redirects?: LenderRedirect[];
}

export interface LenderPublic {
  id: string;
  name: string;
  slug: string;
  type: string;
  rbi_reg_no: string | null;
  logo_url: string | null;
  brand_color: string;
  products: string[];
  min_amount: number;
  max_amount: number;
  min_tenure_months: number;
  max_tenure_months: number;
  interest_min: number;
  interest_max: number;
  processing_fee_pct: number;
  penal_charges: string | null;
  disbursal_time: string;
  documents: string[];
  kfs_url: string | null;
  grievance: { name: string | null; email: string | null; phone: string | null };
}

export interface Offer {
  id: string;
  rank: number | null;
  eligible: boolean;
  lender: LenderPublic;
  amount: number | null;
  max_amount: number | null;
  tenure_months: number | null;
  interest_rate: number | null;
  interest_min: number | null;
  interest_max: number | null;
  apr: number | null;
  emi: number | null;
  processing_fee: number | null;
  total_interest: number | null;
  total_payable: number | null;
  reasons: string[];
  matched: string[];
  indicative: boolean;
}

export interface OffersResponse {
  application: Application;
  sort: 'apr' | 'emi' | 'amount';
  offers: Offer[];
  not_eligible: Offer[];
  disclosure: string;
}

export type QuickReply = { field: string; value: string | number | boolean } | { action: 'consent'; value: 'yes' | 'no' };

export type AgentCard =
  | { type: 'consent' }
  | { type: 'offers'; count: number | null; best_amount: number | null }
  | { type: 'no_offers' }
  | { type: 'ticket'; ref: string | null };

export interface AgentReply {
  text: string | null;
  speak: string | null;
  quick_replies: QuickReply[];
  ask_field: string | null;
  card: AgentCard | null;
  engine: 'claude' | 'rules' | 'human';
  human_active: boolean;
}

export interface Conversation {
  id: string;
  application_id: string | null;
  channel: 'voice' | 'chat';
  language: LangCode;
  status: 'bot' | 'human' | 'closed';
  engine: string | null;
  message_count: number;
  last_message_at: string | null;
}

export interface AgentTurnResponse {
  conversation: Conversation;
  application: Application;
  reply: AgentReply;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'staff';
  text: string;
  input_mode: string | null;
  language: string | null;
  created_at: string;
}

export interface Ticket {
  id: string;
  ref_no: string;
  category: 'query' | 'complaint' | 'grievance' | 'lender_issue' | 'technical' | 'data_privacy';
  subject: string;
  description: string;
  status: 'open' | 'in_progress' | 'waiting_customer' | 'resolved' | 'closed';
  priority: string;
  channel: string;
  application_id: string | null;
  created_at: string;
  updated_at: string | null;
  resolved_at: string | null;
  csat: number | null;
}

export interface TicketMessage {
  id: string;
  author_type: 'customer' | 'staff' | 'system';
  author_name: string | null;
  body: string;
  internal: boolean;
  created_at: string;
}

export interface AppNotification {
  id: string;
  channel: string;
  template: string;
  subject: string | null;
  body: string;
  link: string | null;
  status: string;
  created_at: string;
}

export interface AppConfig {
  app_name: string;
  tagline: string;
  languages: Language[];
  default_language: LangCode;
  ai: { engine: 'claude' | 'rules' };
  voice: { server_stt: boolean; server_tts: boolean };
  /** Which checks are connected and switched on. The app only offers these. */
  verification: { pan: boolean; aadhaar: boolean; bank_account: boolean };
  partner_lenders: number;
  support: { phone?: string; whatsapp?: string; email?: string; hours?: string };
  grievance_officer: { name?: string; email?: string; phone?: string; address?: string };
  banner: { enabled?: boolean; text?: string; tone?: string } | null;
  otp_dev_mode: boolean;
  legal: { privacy_url: string; terms_url: string; lenders_url: string };
}

export interface Session {
  token: string;
  customer: Customer;
}

export type KycStatus = 'verified' | 'unchecked' | 'failed';

export interface KycEntry {
  status: KycStatus;
  last4: string | null;
  name: string | null;
  verified_at: string | null;
  attempts_left: number;
}

export interface KycResult {
  status: KycStatus;
  name: string | null;
  last4: string | null;
  reason: string | null;
  /** Fields the check filled in for the customer, e.g. { full_name, age }. */
  filled: Record<string, string | number>;
  application: Application | null;
}

export interface OtpChallenge {
  challenge_id?: string;
  channel: 'sms' | 'whatsapp' | 'email';
  destination_masked: string;
  expires_in: number;
  resend_in: number;
  dev_code?: string | null;
}
