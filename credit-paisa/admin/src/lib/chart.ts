import { pct, share } from './format'

/**
 * Chart colours.
 *
 * Slots 1 and 2 are the logo's own blue and orange. Slots 3 and 4 are not in the
 * logo on purpose: the logo's green sits too close to its orange for a reader
 * with protanopia (ΔE 4.1, well under the floor of 8), so a teal and a dark gold
 * take those places. The set is checked for colour-blind separation, adjacent
 * normal-vision separation and contrast against white — all four pass.
 *
 * Green is reserved here for "good" in the status palette, which is the other
 * reason it is not a series colour: a green bar must never read as a verdict.
 *
 * A seven-stage funnel cannot use an ordinal ramp (only five blue steps keep
 * visible gaps), so funnel and ranked bars are one series in slot 1, with order
 * carried by position and labels.
 */
export const SERIES = ['#0a74d1', '#f05000', '#00917a', '#b8820a'] as const
export const OTHER = '#b4bdcc'
export const GRID = '#e7ebf1'
export const AXIS = '#bcc6d4'
export const TEXT = '#10243f'
export const TEXT_2 = '#55637a'

export interface BarItem {
  key: string
  label: string
  value: number
  /** Extra line for the hover readout, e.g. "64% of the step before". */
  note?: string
  to?: string
}

export interface Part {
  key: string
  label: string
  value: number
  color: string
}

/** Turns a {key: count} map into ranked bars, folding the tail into "Other". */
export function rankItems(counts: Record<string, number>, label: (k: string) => string, limit = 8, link?: (k: string) => string | undefined): BarItem[] {
  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1])
  const head = entries.slice(0, limit).map(([k, v]) => ({ key: k, label: label(k), value: v, to: link?.(k) }))
  const tail = entries.slice(limit).reduce((sum, [, v]) => sum + v, 0)
  return tail > 0 ? [...head, { key: '__other', label: 'Other', value: tail }] : head
}

export function funnelItems(steps: { key: string; label: string; value: number }[]): BarItem[] {
  return steps.map((s, i) => ({
    key: s.key,
    label: s.label,
    value: s.value,
    note: i === 0 ? 'Start of the funnel' : `${pct(share(s.value, steps[i - 1].value))} of “${steps[i - 1].label}”`,
  }))
}
