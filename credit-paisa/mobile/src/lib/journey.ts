/**
 * The loan journey, mirrored from the backend (backend/app/services/journey.py).
 * The server validates every value again; this copy drives the form screens.
 */
import type { StepKey } from './types';

export type FieldKind = 'enum' | 'amount' | 'int' | 'float' | 'text' | 'email' | 'pan' | 'pincode' | 'bool' | 'tenure';

export interface FieldDef {
  key: string;
  step: StepKey;
  kind: FieldKind;
  required?: boolean;
  options?: string[];
  min?: number;
  max?: number;
  requiredWhen?: { field: string; values: string[] };
  visibleWhen?: { field: string; values: string[] };
  hint?: boolean;
  layout?: 'grid' | 'chips' | 'list';
}

export const STEPS: StepKey[] = ['loan', 'personal', 'work', 'credit', 'review'];

const BUSINESS = ['business_owner', 'msme'];
const WORK_YEARS = ['salaried', 'business_owner', 'msme', 'farmer', 'gig_worker', 'professional'];

export const FIELDS: FieldDef[] = [
  {
    key: 'loan_purpose', step: 'loan', kind: 'enum', required: true, layout: 'grid',
    options: ['business', 'agriculture', 'personal', 'medical', 'education', 'home_improvement', 'vehicle', 'wedding'],
  },
  { key: 'loan_amount', step: 'loan', kind: 'amount', required: true, min: 5000, max: 5000000, hint: true },
  { key: 'tenure_months', step: 'loan', kind: 'tenure', min: 3, max: 84 },

  { key: 'full_name', step: 'personal', kind: 'text', required: true, hint: true },
  { key: 'age', step: 'personal', kind: 'int', required: true, min: 18, max: 75 },
  { key: 'pincode', step: 'personal', kind: 'pincode', required: true },
  { key: 'gender', step: 'personal', kind: 'enum', options: ['male', 'female', 'other'], layout: 'chips' },
  { key: 'email', step: 'personal', kind: 'email' },

  {
    key: 'employment_type', step: 'work', kind: 'enum', required: true, layout: 'grid',
    options: ['salaried', 'business_owner', 'msme', 'farmer', 'gig_worker', 'professional', 'other'],
  },
  {
    key: 'business_type', step: 'work', kind: 'enum', layout: 'chips',
    options: ['kirana_retail', 'trading_wholesale', 'manufacturing', 'services', 'food_restaurant', 'transport', 'agri_business', 'other'],
    requiredWhen: { field: 'employment_type', values: BUSINESS },
    visibleWhen: { field: 'employment_type', values: BUSINESS },
  },
  {
    key: 'work_years', step: 'work', kind: 'float', min: 0, max: 60,
    requiredWhen: { field: 'employment_type', values: WORK_YEARS },
    visibleWhen: { field: 'employment_type', values: WORK_YEARS },
  },
  {
    key: 'land_acres', step: 'work', kind: 'float', min: 0, max: 1000,
    requiredWhen: { field: 'employment_type', values: ['farmer'] },
    visibleWhen: { field: 'employment_type', values: ['farmer'] },
  },
  { key: 'monthly_income', step: 'work', kind: 'amount', required: true, min: 0, max: 10000000, hint: true },
  { key: 'income_mode', step: 'work', kind: 'enum', options: ['bank', 'upi', 'cash', 'mixed'], layout: 'chips' },
  { key: 'gst_registered', step: 'work', kind: 'bool', visibleWhen: { field: 'employment_type', values: BUSINESS } },
  { key: 'udyam_registered', step: 'work', kind: 'bool', visibleWhen: { field: 'employment_type', values: BUSINESS } },

  { key: 'existing_emi', step: 'credit', kind: 'amount', required: true, min: 0, max: 10000000, hint: true },
  {
    key: 'credit_score_range', step: 'credit', kind: 'enum', required: true, layout: 'list',
    options: ['750_plus', '700_749', '650_699', 'below_650', 'unknown'],
  },
  { key: 'has_defaults', step: 'credit', kind: 'bool' },
  { key: 'has_bank_account', step: 'credit', kind: 'bool' },
  { key: 'pan', step: 'credit', kind: 'pan', hint: true },
];

export const FIELD_BY_KEY: Record<string, FieldDef> = Object.fromEntries(FIELDS.map((f) => [f.key, f]));

export function isRequired(f: FieldDef, data: Record<string, any>): boolean {
  if (f.required) return true;
  return !!f.requiredWhen && f.requiredWhen.values.includes(data[f.requiredWhen.field]);
}

export function isVisible(f: FieldDef, data: Record<string, any>): boolean {
  return !f.visibleWhen || f.visibleWhen.values.includes(data[f.visibleWhen.field]);
}

export function fieldsFor(step: StepKey, data: Record<string, any>): FieldDef[] {
  return FIELDS.filter((f) => f.step === step && isVisible(f, data));
}

export function isEmpty(v: unknown): boolean {
  return v === undefined || v === null || v === '';
}

export function missingIn(step: StepKey, data: Record<string, any>): string[] {
  return fieldsFor(step, data)
    .filter((f) => isRequired(f, data) && isEmpty(data[f.key]))
    .map((f) => f.key);
}

/** Icons (MaterialCommunityIcons) shown on option tiles. */
export const OPTION_ICONS: Record<string, string> = {
  'loan_purpose.business': 'storefront-outline',
  'loan_purpose.agriculture': 'tractor',
  'loan_purpose.personal': 'account-cash-outline',
  'loan_purpose.medical': 'medical-bag',
  'loan_purpose.education': 'school-outline',
  'loan_purpose.home_improvement': 'hammer-wrench',
  'loan_purpose.vehicle': 'motorbike',
  'loan_purpose.wedding': 'ring',
  'employment_type.salaried': 'briefcase-outline',
  'employment_type.business_owner': 'store-outline',
  'employment_type.msme': 'factory',
  'employment_type.farmer': 'sprout-outline',
  'employment_type.gig_worker': 'moped-outline',
  'employment_type.professional': 'stethoscope',
  'employment_type.other': 'account-outline',
};

/** Tile accent colours for loan purposes on the home screen. */
export const PURPOSE_TINT: Record<string, string> = {
  business: '#FFE6D6',
  agriculture: '#E1F2DB',
  personal: '#E4EEF9',
  medical: '#FCE6E6',
  education: '#DFEEFB',
  home_improvement: '#EDEFE0',
  vehicle: '#E8E7F6',
  wedding: '#FDF0C6',
};

export const AMOUNT_PRESETS = [25000, 50000, 100000, 200000, 500000];
export const TENURE_PRESETS = [6, 12, 18, 24, 36, 48, 60];
