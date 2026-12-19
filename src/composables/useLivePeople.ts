/** Org mates whose telemetry the server lets this user open, shared by every name in the feed. */
import { onBeforeUnmount, onMounted, shallowRef } from 'vue';
import type { TelemetryPerson } from '../../shared/telemetry/page-types';

const byName = shallowRef(new Map<string, TelemetryPerson>());
let users = 0;
let timer: ReturnType<typeof setInterval> | undefined;

async function refresh(): Promise<void> {
  // Only while names are really on screen: not minimised, and not behind the Controls tab.
  if (document.visibilityState !== 'visible' || !document.querySelector<HTMLElement>('.kill-feed-container')?.offsetParent) return;
  const list = (await window.voidlogTelemetry?.people().catch(() => [])) ?? [];
  byName.value = new Map(list.map((p) => [p.username.toLowerCase(), p]));
}

export function useLivePeople() {
  onMounted(() => {
    if (users++) return;
    void refresh();
    timer = setInterval(refresh, 60_000);
  });
  onBeforeUnmount(() => {
    if (--users) return;
    clearInterval(timer);
  });
  return { find: (name: string) => byName.value.get(String(name ?? '').toLowerCase()) };
}
