import Constants from 'expo-constants';
import { Platform } from 'react-native';

import type {
  AgentTurnResponse,
  AppConfig,
  AppNotification,
  Application,
  ChatMessage,
  Conversation,
  Customer,
  KycEntry,
  KycResult,
  LangCode,
  LenderPublic,
  LenderStep,
  OffersResponse,
  OtpChallenge,
  Session,
  Ticket,
  TicketMessage,
  Tracking,
} from './types';

/**
 * API base URL. Set EXPO_PUBLIC_API_URL for staging / production builds.
 * In development it finds the backend on the machine running Metro, so a
 * phone on the same Wi-Fi works without configuration.
 */
function resolveBaseUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL;
  if (fromEnv) return fromEnv.replace(/\/$/, '');
  const fromConfig: unknown = (Constants.expoConfig?.extra as { apiUrl?: unknown } | undefined)?.apiUrl;
  if (typeof fromConfig === 'string' && fromConfig) return fromConfig.replace(/\/$/, '');
  if (Platform.OS === 'web') {
    const host = globalThis.location?.hostname || 'localhost';
    return `${globalThis.location?.protocol === 'https:' ? 'https' : 'http'}://${host}:8000`;
  }
  const devHost = Constants.expoConfig?.hostUri?.split(':')[0];
  if (devHost) return `http://${devHost}:8000`;
  return Platform.OS === 'android' ? 'http://10.0.2.2:8000' : 'http://localhost:8000';
}

export const API_URL = resolveBaseUrl();

export class ApiError extends Error {
  status: number;
  data: any;
  retryAfter?: number;

  constructor(status: number, message: string, data?: any) {
    super(message);
    this.status = status;
    this.data = data;
    this.retryAfter = typeof data?.retry_after === 'number' ? data.retry_after : undefined;
  }

  get isNetwork() {
    return this.status === 0;
  }
}

let authToken: string | null = null;
let onUnauthorized: (() => void) | null = null;

export function setAuthToken(token: string | null) {
  authToken = token;
}

export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorized = fn;
}

function messageFrom(data: any, status: number): string {
  const detail = data?.detail;
  if (typeof detail === 'string') return detail;
  if (detail && typeof detail.message === 'string') return detail.message;
  if (status === 0) return 'network';
  return `Request failed (${status})`;
}

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

export async function request<T>(method: Method, path: string, body?: unknown, timeoutMs = 25000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
  if (authToken) headers.Authorization = `Bearer ${authToken}`;
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
      signal: controller.signal,
    });
  } catch {
    throw new ApiError(0, 'network');
  } finally {
    clearTimeout(timer);
  }
  let data: any = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { detail: text };
    }
  }
  if (!res.ok) {
    if (res.status === 401 && authToken && onUnauthorized) onUnauthorized();
    throw new ApiError(res.status, messageFrom(data, res.status), data);
  }
  return data as T;
}

const get = <T>(path: string) => request<T>('GET', path);
const post = <T>(path: string, body: unknown = {}) => request<T>('POST', path, body);
const patch = <T>(path: string, body: unknown) => request<T>('PATCH', path, body);

export const api = {
  config: () => get<AppConfig>('/api/v1/config'),
  lenders: () => get<{ lenders: LenderPublic[] }>('/api/v1/lenders'),
  pincode: (pin: string) =>
    get<{ pincode: string; city: string | null; state: string | null; tier: number | null }>(`/api/v1/pincode/${pin}`),
  install: (body: Record<string, unknown>) => post<{ ok: boolean; first_open: boolean }>('/api/v1/installs', body),
  events: (body: { device_id: string | null; events: { name: string; props: Record<string, unknown> }[] }) =>
    post('/api/v1/events', body),

  // auth
  guest: (device_id: string, language: LangCode) => post<Session>('/api/v1/auth/guest', { device_id, language }),
  requestOtp: (body: {
    channel: 'sms' | 'whatsapp' | 'email';
    phone?: string;
    email?: string;
    purpose?: 'login' | 'link' | 'resume';
    resume_token?: string;
    language: LangCode;
  }) => post<OtpChallenge>('/api/v1/auth/otp/request', body),
  verifyOtp: (body: {
    code: string;
    phone?: string;
    email?: string;
    purpose?: 'login' | 'link' | 'resume';
    resume_token?: string;
    device_id?: string;
    language?: LangCode;
    whatsapp_opt_in?: boolean;
  }) => post<Session>('/api/v1/auth/otp/verify', body),
  me: () => get<{ customer: Customer }>('/api/v1/me'),
  updateMe: (body: {
    name?: string;
    language?: LangCode;
    push_token?: string;
    consents?: Partial<Record<'marketing' | 'whatsapp' | 'reminders', boolean>>;
  }) => patch<{ customer: Customer }>('/api/v1/me', body),
  notifications: () => get<{ notifications: AppNotification[] }>('/api/v1/me/notifications'),
  exportData: () => get<Record<string, unknown>>('/api/v1/me/export'),
  requestDeletion: () => post<{ ok: boolean; requested_at: string }>('/api/v1/me/delete'),

  // applications
  startApplication: (body: { channel: 'voice' | 'form' | 'chat'; language?: LangCode; data?: Record<string, unknown>; force_new?: boolean }) =>
    post<{ application: Application; resumed: boolean }>('/api/v1/applications', body),
  applications: () => get<{ applications: Application[] }>('/api/v1/applications'),
  application: (id: string) => get<{ application: Application }>(`/api/v1/applications/${id}`),
  updateApplication: (id: string, body: { data: Record<string, unknown>; channel?: 'voice' | 'form' | 'chat'; step?: string }) =>
    patch<{ application: Application; errors: Record<string, { code: string; message: string }> }>(
      `/api/v1/applications/${id}`,
      body,
    ),
  consent: (id: string, body: { share_with_lenders: boolean; bureau_check: boolean; method: 'tap' | 'voice'; words?: string }) =>
    post<{ application: Application }>(`/api/v1/applications/${id}/consent`, body),
  submit: (id: string, sort = 'apr') => post<OffersResponse>(`/api/v1/applications/${id}/submit?sort=${sort}`),

  // Verification. None of these can block the journey: when a check is off or a vendor is
  // down the answer is status 'unchecked' with a reason, and the customer carries on.
  kyc: () => get<{ kyc: Record<string, KycEntry> }>('/api/v1/kyc'),
  verifyPan: (pan: string, application_id?: string) => post<KycResult>('/api/v1/kyc/pan', { pan, application_id }),
  aadhaarOtp: (aadhaar: string) =>
    post<{ status: 'sent' | 'failed' | 'unchecked'; reason: string | null; request_id: string | null }>(
      '/api/v1/kyc/aadhaar/otp',
      { aadhaar },
    ),
  verifyAadhaar: (request_id: string, otp: string, application_id?: string) =>
    post<KycResult>('/api/v1/kyc/aadhaar/verify', { request_id, otp, application_id }),
  offers: (id: string, sort = 'apr') => get<OffersResponse>(`/api/v1/applications/${id}/offers?sort=${sort}`),
  applyOffer: (offerId: string) =>
    post<{ click_id: string; redirect_url: string; lender: string; tracking_link: string }>(`/api/v1/offers/${offerId}/apply`),
  tracking: (appId: string) => get<Tracking>(`/api/v1/applications/${appId}/tracking`),
  lenderSteps: () => get<{ steps: LenderStep[]; count: number }>('/api/v1/lender-steps'),
  stepOpened: (stepId: string) => post<{ step: LenderStep }>(`/api/v1/lender-steps/${stepId}/opened`),
  stepDone: (stepId: string) => post<{ step: LenderStep }>(`/api/v1/lender-steps/${stepId}/done`),
  clickStatus: (clickId: string, status: 'applied' | 'approved' | 'disbursed' | 'rejected' | 'not_applied', amount?: number) =>
    post(`/api/v1/clicks/${clickId}/status`, { status, amount }),
  resume: (token: string, device_id: string) =>
    post<
      | { otp_required: true; channel: 'sms' | 'email'; destination_masked: string }
      | { otp_required: false; token: string; customer: Customer; application: Application }
    >(`/api/v1/resume/${token}`, { device_id }),

  // Saathi
  agentTurn: (body: {
    conversation_id?: string | null;
    application_id?: string | null;
    channel: 'voice' | 'chat';
    text?: string;
    event?: 'start' | 'resume';
    selected?: Record<string, unknown>;
    input_mode: 'voice' | 'text';
    language: LangCode;
  }) => post<AgentTurnResponse>('/api/v1/agent/turn', body),
  conversation: (id: string, after?: string) =>
    get<{ conversation: Conversation; messages: ChatMessage[] }>(
      `/api/v1/conversations/${id}${after ? `?after=${encodeURIComponent(after)}` : ''}`,
    ),
  parse: (field: string, text: string, language: LangCode) =>
    post<{ ok: boolean; value: any; error?: string; message?: string }>('/api/v1/parse', { field, text, language }),
  stt: (form: FormData) => request<{ text: string; language: string | null }>('POST', '/api/v1/voice/stt', form, 40000),
  tts: (text: string, language: LangCode) =>
    post<{ audio_base64: string; mime: string }>('/api/v1/voice/tts', { text, language }),

  // support
  tickets: () => get<{ tickets: Ticket[] }>('/api/v1/tickets'),
  ticket: (id: string) => get<{ ticket: Ticket; messages: TicketMessage[] }>(`/api/v1/tickets/${id}`),
  createTicket: (body: { category: Ticket['category']; subject: string; description: string; application_id?: string | null }) =>
    post<{ ticket: Ticket }>('/api/v1/tickets', { ...body, channel: 'app' }),
  replyTicket: (id: string, body: string) =>
    post<{ message: TicketMessage; ticket: Ticket }>(`/api/v1/tickets/${id}/messages`, { body }),
  rateTicket: (id: string, score: number) => post<{ ticket: Ticket }>(`/api/v1/tickets/${id}/csat`, { score }),
};
