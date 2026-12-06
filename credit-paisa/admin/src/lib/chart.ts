import { pct, share } from './format'

/**
 * Chart colours, from the validated data-viz reference palette.
 *
 * Slots 1-4 (blue, orange, aqua, yellow) pass the colour-blind and
 * normal-vision separation checks as adjacent series on white. Orange, aqua
 * and yellow sit below 3:1 contrast, so every chart that uses them also has a
 * legend and a table view. Slots 1-3 also pass "all pairs", so they are the
 * only colours used together in a segmented (part-to-whole) bar.
 *
 * A seven-stage funnel cannot use an ordinal ramp (only five blue steps keep
 * visible gaps), so funnel and ranked bars are one series in slot 1, with order
 * carried by position and labels.
 */
export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600'] as const
export const OTHER = '#b8bfcc'
export const GRID = '#e7e7e7'
export const AXIS = '#c2c2c2'
export const TEXT = '#14213d'
export const TEXT_2 = '#5b6478'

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
