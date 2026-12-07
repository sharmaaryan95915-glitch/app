import { Image, View } from 'react-native';

import { colors } from '@/lib/theme';

import { Txt } from './ui';

const MARK = require('../../assets/logo-mark.png');
const WORDMARK = require('../../assets/logo-wordmark.png');
const WORDMARK_LIGHT = require('../../assets/logo-wordmark-light.png');

const MARK_RATIO = 432 / 512; // the shield is slightly taller than it is wide
const WORD_RATIO = 839 / 204;

/**
 * The shield from the logo, on its own — used wherever there is no room for the
 * full lockup: the home header, Saathi's avatar, the resume and not-found screens.
 */
export function Emblem({ size = 44 }: { size?: number }) {
  return (
    <Image
      source={MARK}
      style={{ width: Math.round(size * MARK_RATIO), height: size }}
      resizeMode="contain"
      accessibilityLabel="Credit Paisa"
      accessible
    />
  );
}

/**
 * The lockup: shield plus wordmark, with room for a translated tagline underneath.
 *
 * `tone="dark"` swaps in a reversed wordmark — white "Credit", light green "Paisa" —
 * because the printed logo's deep blue disappears against the navy hero.
 */
export function Logo({
  size = 40,
  tone = 'light',
  tagline,
}: {
  size?: number;
  tone?: 'light' | 'dark';
  tagline?: string;
}) {
  const wordHeight = Math.round(size * 0.58);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Emblem size={size} />
      <View style={{ gap: 2 }}>
        <Image
          source={tone === 'dark' ? WORDMARK_LIGHT : WORDMARK}
          style={{ width: Math.round(wordHeight * WORD_RATIO), height: wordHeight }}
          resizeMode="contain"
          accessibilityLabel="Credit Paisa"
          accessible
        />
        {tagline ? (
          <Txt
            v="caption"
            color={tone === 'dark' ? 'rgba(255,255,255,0.8)' : colors.muted}
            style={{ fontSize: 11, lineHeight: 14 }}
          >
            {tagline}
          </Txt>
        ) : null}
      </View>
    </View>
  );
}
