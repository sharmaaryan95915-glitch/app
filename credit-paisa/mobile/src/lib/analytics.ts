import { api } from './api';
import { useApp } from './store';

/** Screen and funnel events for the admin dashboard. Batched; never carries personal data. */
const queue: { name: string; props: Record<string, unknown> }[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

export function track(name: string, props: Record<string, unknown> = {}) {
  queue.push({ name, props: { ...props, at: new Date().toISOString() } });
  if (queue.length >= 20) void flush();
  else if (!timer) timer = setTimeout(() => void flush(), 8000);
}

export async function flush() {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!queue.length) return;
  const events = queue.splice(0, 100);
  try {
    await api.events({ device_id: useApp.getState().deviceId || null, events });
  } catch {
    if (queue.length < 300) queue.unshift(...events);
  }
}
