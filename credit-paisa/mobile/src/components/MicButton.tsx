import { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Pressable, StyleSheet, View } from 'react-native';

import { colors, shadow } from '@/lib/theme';

import { Icon, tap } from './ui';

export type MicState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'disabled';

/** The big "Bolo" button. Rings pulse while listening; a spinner while Saathi thinks. */
export function MicButton({ state, onPress, size = 88, label }: { state: MicState; onPress: () => void; size?: number; label: string }) {
  // Lazy state keeps one Animated.Value per mount without reading a ref during render.
  const [pulse] = useState(() => new Animated.Value(0));
  const [breathe] = useState(() => new Animated.Value(0));

  useEffect(() => {
    let loop: Animated.CompositeAnimation | null = null;
    if (state === 'listening') {
      pulse.setValue(0);
      loop = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 1400, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    } else if (state === 'speaking' || state === 'idle') {
      breathe.setValue(0);
      loop = Animated.loop(
        Animated.sequence([
          Animated.timing(breathe, { toValue: 1, duration: state === 'speaking' ? 500 : 1600, useNativeDriver: true }),
          Animated.timing(breathe, { toValue: 0, duration: state === 'speaking' ? 500 : 1600, useNativeDriver: true }),
        ]),
      );
    }
    loop?.start();
    return () => loop?.stop();
  }, [state, pulse, breathe]);

  const ring = (delay: number) => {
    const v = Animated.modulo(Animated.add(pulse, delay), 1);
    return {
      opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0] }),
      transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.9] }) }],
    };
  };

  const bg =
    state === 'thinking' ? colors.ink : state === 'disabled' ? '#C9CED8' : state === 'speaking' ? colors.ink2 : colors.saffron;
  const scale = breathe.interpolate({ inputRange: [0, 1], outputRange: [1, state === 'speaking' ? 1.06 : 1.03] });

  return (
    <View style={{ width: size * 1.9, height: size * 1.9, alignItems: 'center', justifyContent: 'center' }}>
      {state === 'listening' ? (
        <>
          <Animated.View style={[styles.ring, { width: size, height: size, borderRadius: size / 2 }, ring(0)]} />
          <Animated.View style={[styles.ring, { width: size, height: size, borderRadius: size / 2 }, ring(0.5)]} />
        </>
      ) : null}
      <Animated.View style={{ transform: [{ scale }] }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          disabled={state === 'disabled' || state === 'thinking'}
          onPress={() => {
            tap();
            onPress();
          }}
          style={({ pressed }) => [
            { width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' },
            state !== 'disabled' && shadow.raised,
            pressed && { transform: [{ scale: 0.96 }] },
          ]}
        >
          {state === 'thinking' ? (
            <ActivityIndicator color="#fff" size="large" />
          ) : (
            <Icon
              name={state === 'listening' ? 'stop' : state === 'speaking' ? 'waveform' : 'microphone'}
              size={size * 0.44}
              color="#fff"
            />
          )}
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  ring: { position: 'absolute', backgroundColor: colors.saffron },
});
