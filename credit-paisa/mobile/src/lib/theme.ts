/**
 * Credit Paisa design tokens — taken straight from the logo.
 *
 * The mark is three colours and each keeps its job here:
 *
 * - **Deep blue** (the shield, and "Credit") is structure: headings, the nav bar,
 *   anything selected. It is the colour of the institution behind the app.
 * - **Green** ("Paisa", and the #InstantFundsForEveryone ribbon) is action and
 *   approval: primary buttons, progress, "approved", "disbursed".
 * - **Orange** (the tagline) is kept for one thing — the voice journey, the part
 *   of this app nobody else has — plus the few badges that need an eye.
 *
 * Holding to those three jobs is what makes the screens look like the logo
 * rather than merely use its colours. Every touch target is at least 48 dp.
 */
export const colors = {
  ink: '#00357F',
  ink2: '#0A4A9E',
  blue: '#0A74D1',
  inkSoft: '#E4EEF9',

  green: '#178A0E',
  greenDark: '#0F6A0A',
  greenSoft: '#E4F3E2',
  lime: '#4FA200',

  accent: '#F05000',
  accentDark: '#C23F00',
  accentSoft: '#FFEDE3',
  gold: '#E8A200',

  bg: '#F4F8FC',
  surface: '#FFFFFF',
  text: '#10243F',
  muted: '#55637A',
  faint: '#8694AB',
  line: '#E6ECF4',
  lineCool: '#D7E1F0',
  danger: '#C62828',
  dangerSoft: '#FDECEC',
  warning: '#9A5B00',
  warningSoft: '#FFF4E0',
  overlay: 'rgba(0, 53, 127, 0.45)',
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
    shadowColor: '#00357F',
    shadowOpacity: 0.09,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  raised: {
    shadowColor: '#F05000',
    shadowOpacity: 0.35,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
};

/** Status colours used by badges across the app. */
export const statusTone: Record<string, { fg: string; bg: string }> = {
  draft: { fg: colors.muted, bg: '#EDF1F6' },
  clicked: { fg: colors.ink, bg: colors.inkSoft },
  in_progress: { fg: colors.warning, bg: colors.warningSoft },
  offers_ready: { fg: colors.ink, bg: colors.inkSoft },
  no_offers: { fg: colors.muted, bg: '#EDF1F6' },
  redirected: { fg: colors.accentDark, bg: colors.accentSoft },
  applied: { fg: colors.accentDark, bg: colors.accentSoft },
  approved: { fg: colors.greenDark, bg: colors.greenSoft },
  disbursed: { fg: colors.greenDark, bg: colors.greenSoft },
  rejected: { fg: colors.danger, bg: colors.dangerSoft },
  expired: { fg: colors.muted, bg: '#EDF1F6' },
  open: { fg: colors.warning, bg: colors.warningSoft },
  waiting_customer: { fg: colors.accentDark, bg: colors.accentSoft },
  resolved: { fg: colors.greenDark, bg: colors.greenSoft },
  closed: { fg: colors.muted, bg: '#EDF1F6' },
};
