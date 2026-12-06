import { View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';

import { colors, fonts } from '@/lib/theme';

import { Txt } from './ui';

/** Emblem: a saffron speech bubble carrying the rupee sign. Voice + money. */
export function Emblem({ size = 44, bg = colors.ink }: { size?: number; bg?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" accessibilityLabel="Credit Paisa">
      <Rect x="0" y="0" width="64" height="64" rx="18" fill={bg} />
      <Rect x="10" y="10" width="44" height="37" rx="13" fill={colors.saffron} />
      <Path d="M17 42 L14 55 L29 46 Z" fill={colors.saffron} />
      <Path
        d="M24 18.5 H40 M24 24.5 H40 M28.5 18.5 C37.5 18.5 37.5 30.5 28.5 30.5 H25 M28.5 30.5 L38.5 39.5"
        stroke="#fff"
        strokeWidth={3.4}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </Svg>
  );
}

export function Logo({ size = 40, tone = 'light', tagline }: { size?: number; tone?: 'light' | 'dark'; tagline?: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Emblem size={size} bg={tone === 'dark' ? '#0E3488' : colors.ink} />
      <View>
        <Txt v="h1" style={{ fontFamily: fonts.display, fontSize: size * 0.62, lineHeight: size * 0.8 }} color={tone === 'dark' ? '#fff' : colors.ink}>
          Credit <Txt v="h1" color={colors.saffron} style={{ fontFamily: fonts.display, fontSize: size * 0.62, lineHeight: size * 0.8 }}>Paisa</Txt>
        </Txt>
        {tagline ? (
          <Txt v="caption" color={tone === 'dark' ? 'rgba(255,255,255,0.75)' : colors.muted} style={{ fontSize: 11, lineHeight: 14 }}>
            {tagline}
          </Txt>
        ) : null}
      </View>
    </View>
  );
}
