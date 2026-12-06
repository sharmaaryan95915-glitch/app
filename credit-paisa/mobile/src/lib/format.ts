/** Indian number formatting: ₹1,50,000 and "1.5 lakh". */
export function groupIndian(n: number): string {
  const sign = n < 0 ? '-' : '';
  const [intPart, dec] = Math.abs(Math.round(n * 100) / 100).toString().split('.');
  const last3 = intPart.slice(-3);
  const rest = intPart.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}` : last3;
  return sign + grouped + (dec ? `.${dec}` : '');
}

export function inr(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return '—';
  return `₹${groupIndian(Math.round(n))}`;
}

const UNIT_WORDS: Record<string, { thousand: string; lakh: string; crore: string }> = {
  en: { thousand: 'thousand', lakh: 'lakh', crore: 'crore' },
  hi: { thousand: 'हज़ार', lakh: 'लाख', crore: 'करोड़' },
  mr: { thousand: 'हजार', lakh: 'लाख', crore: 'कोटी' },
  bn: { thousand: 'হাজার', lakh: 'লাখ', crore: 'কোটি' },
  gu: { thousand: 'હજાર', lakh: 'લાખ', crore: 'કરોડ' },
  pa: { thousand: 'ਹਜ਼ਾਰ', lakh: 'ਲੱਖ', crore: 'ਕਰੋੜ' },
  te: { thousand: 'వేలు', lakh: 'లక్షలు', crore: 'కోట్లు' },
  ta: { thousand: 'ஆயிரம்', lakh: 'லட்சம்', crore: 'கோடி' },
  kn: { thousand: 'ಸಾವಿರ', lakh: 'ಲಕ್ಷ', crore: 'ಕೋಟಿ' },
  ml: { thousand: 'ആയിരം', lakh: 'ലക്ഷം', crore: 'കോടി' },
  or: { thousand: 'ହଜାର', lakh: 'ଲକ୍ଷ', crore: 'କୋଟି' },
};

/** 150000 -> "1.5 lakh" (in the customer's language). */
export function amountWords(n: number | null | undefined, lang = 'en'): string {
  if (!n || n < 1000) return '';
  const w = UNIT_WORDS[lang] ?? UNIT_WORDS.en;
  const fmt = (v: number) => (Number.isInteger(v) ? v.toString() : v.toFixed(2).replace(/\.?0+$/, ''));
  if (n >= 1e7) return `${fmt(n / 1e7)} ${w.crore}`;
  if (n >= 1e5) return `${fmt(n / 1e5)} ${w.lakh}`;
  return `${fmt(n / 1e3)} ${w.thousand}`;
}

/** Compact amount for tight spaces: ₹2L, ₹50K. */
export function inrShort(n: number | null | undefined): string {
  if (n == null) return '—';
  if (n >= 1e7) return `₹${+(n / 1e7).toFixed(2)}Cr`;
  if (n >= 1e5) return `₹${+(n / 1e5).toFixed(2)}L`;
  if (n >= 1e3) return `₹${+(n / 1e3).toFixed(1)}K`;
  return `₹${n}`;
}

export function digitsOnly(s: string): string {
  return s.replace(/\D/g, '');
}

/** EMI for a reducing-balance loan. */
export function emi(principal: number, annualRatePct: number, months: number): number {
  if (!principal || !months) return 0;
  const r = annualRatePct / 12 / 100;
  if (r === 0) return principal / months;
  const f = Math.pow(1 + r, months);
  return (principal * r * f) / (f - 1);
}

export function shortDate(iso: string | null | undefined, lang = 'en'): string {
  if (!iso) return '';
  const d = new Date(iso);
  try {
    return d.toLocaleDateString(lang === 'en' ? 'en-IN' : `${lang}-IN`, { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return d.toDateString();
  }
}

export function timeAgo(iso: string | null | undefined, t: (k: string, v?: Record<string, string | number>) => string): string {
  if (!iso) return '';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return t('time.just_now');
  if (s < 3600) return t('time.minutes', { n: Math.floor(s / 60) });
  if (s < 86400) return t('time.hours', { n: Math.floor(s / 3600) });
  return t('time.days', { n: Math.floor(s / 86400) });
}

export function maskPhone(p: string | null | undefined): string {
  if (!p) return '';
  return `+91 ${p.slice(0, 5)} ${p.slice(5)}`;
}
