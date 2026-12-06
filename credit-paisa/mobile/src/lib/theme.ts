/**
 * Credit Paisa design tokens.
 *
 * Navy ("ink") carries trust, saffron carries action and warmth, India green
 * marks success. The warm cream background is easier on low-cost screens in
 * daylight than pure white. Every touch target is at least 48 dp.
 */
export const colors = {
  ink: '#0B2A6F',
  ink2: '#1A3A85',
  inkSoft: '#E8EDF8',
  saffron: '#FF7A1A',
  saffronDark: '#D9600A',
  saffronSoft: '#FFF0E3',
  gold: '#FFB347',
  green: '#138808',
  greenSoft: '#E6F4E4',
  bg: '#FFF8F0',
  surface: '#FFFFFF',
  text: '#14213D',
  muted: '#5B6478',
  faint: '#8A93A6',
  line: '#F1E6DA',
  lineCool: '#E3E8F2',
  danger: '#C62828',
  dangerSoft: '#FDECEC',
  warning: '#A15C00',
  warningSoft: '#FFF4E0',
  overlay: 'rgba(11, 42, 111, 0.45)',
};

export const fonts = {
  display: 'Baloo2_800ExtraBold',
  heading: 'Baloo2_700Bold',
  headingSemi: 'Baloo2_600SemiBold',
  body: 'Mukta_400Regular',
  bodyMedium: 'Mukta_500Medium',
  bodySemi: 'Mukta_600SemiBold',
  bodyBold: 'Mukta_700Bold',
};

export const radius = { sm: 10, md: 14, lg: 20, xl: 28, pill: 999 };

export const space = (n: number) => n * 4;

export const shadow = {
  card: {
    shadowColor: '#0B2A6F',
    shadowOpacity: 0.08,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  raised: {
    shadowColor: '#FF7A1A',
    shadowOpacity: 0.35,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
};

/** Status colours used by badges across the app. */
export const statusTone: Record<string, { fg: string; bg: string }> = {
  draft: { fg: colors.muted, bg: '#EEF0F4' },
  clicked: { fg: colors.ink, bg: colors.inkSoft },
  in_progress: { fg: colors.warning, bg: colors.warningSoft },
  offers_ready: { fg: colors.ink, bg: colors.inkSoft },
  no_offers: { fg: colors.muted, bg: '#EEF0F4' },
  redirected: { fg: colors.saffronDark, bg: colors.saffronSoft },
  applied: { fg: colors.saffronDark, bg: colors.saffronSoft },
  approved: { fg: colors.green, bg: colors.greenSoft },
  disbursed: { fg: colors.green, bg: colors.greenSoft },
  rejected: { fg: colors.danger, bg: colors.dangerSoft },
  expired: { fg: colors.muted, bg: '#EEF0F4' },
  open: { fg: colors.warning, bg: colors.warningSoft },
  waiting_customer: { fg: colors.saffronDark, bg: colors.saffronSoft },
  resolved: { fg: colors.green, bg: colors.greenSoft },
  closed: { fg: colors.muted, bg: '#EEF0F4' },
};
