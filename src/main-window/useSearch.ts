/**
 * The search of the big window. shared/search/searchCore.ts asks and holds the answer; this adds what only the results
 * view has: one kind in pages, the one picked row, and Enter that waits for the answer to what is typed.
 */
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue';
import { createSearch, emptyState, PAGE_SIZE, type SearchKind, type SearchKindTotal, type SearchState } from '../../shared/search/searchCore';
import { layout, step, walkOrder } from './searchLayout';

export function useSearch(openPath: (p: string) => void) {
  const query = ref('');
  const shown = ref(false);
  const state = shallowRef<SearchState>(emptyState());
  const kind = ref<SearchKind | null>(null);
  const page = ref(1);
  const columns = ref(3);
  /** The filter row keeps its numbers while one kind is shown. */
  const kinds = shallowRef<SearchKindTotal[]>([]);
  const picked = ref(0);
  let waiting = false;

  const cols = computed(() => layout(kind.value ? null : state.value.answer, columns.value));
  const order = computed(() => (kind.value ? state.value.answer?.results ?? [] : walkOrder(cols.value)));

  const go = (path: string) => {
    clear();
    openPath(path);
  };
  const box = createSearch({
    fetch: async (q) => {
      const only = kind.value ? { kind: kind.value, page: page.value } : undefined;
      const reply = (await window.logMonitorApi.invoke('search-api:query', q, only)) as { success?: boolean; data?: unknown } | null;
      if (!reply?.success) throw new Error('no answer');
      return reply.data;
    },
    onChange: (s) => {
      const fresh = s.answer !== state.value.answer;
      state.value = s;
      if (s.phase === 'loading') return;
      if (s.phase === 'ready' && fresh) {
        picked.value = 0;
        if (!kind.value) kinds.value = s.answer!.kinds;
        if (waiting && order.value[0]) return go(order.value[0].page);
      }
      waiting = false;
    },
    timeoutMs: 6000,
    isOnline: () => navigator.onLine,
  });
  const open = computed(() => shown.value && state.value.phase !== 'idle');

  function clear() {
    waiting = false;
    query.value = '';
    shown.value = false;
    kind.value = null;
    page.value = 1;
    kinds.value = [];
    box.clear();
  }
  const input = () => {
    shown.value = true;
    waiting = false;
    // Another text: the filter and its page belonged to the old one.
    if (query.value.trim() !== state.value.q) {
      kind.value = null;
      page.value = 1;
    }
    box.type(query.value);
  };
  /** A filter, or a page of it. null = everything. */
  const show = (k: SearchKind | null, p = 1) => {
    kind.value = k;
    page.value = p;
    box.retry();
  };
  const move = (by: 1 | -1) => (picked.value = step(picked.value, by, order.value.length));
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape') return clear();
    if (!open.value) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      move(e.key === 'ArrowDown' ? 1 : -1);
    } else if (e.key === 'Enter') {
      // Never a row of an older text: wait for the answer to this one.
      if (state.value.phase === 'loading') waiting = true;
      else if (state.value.phase === 'ready' && order.value[picked.value]) go(order.value[picked.value].page);
    }
  };
  onBeforeUnmount(() => box.stop());
  return { query, open, state, kind, page, kinds, cols, columns, order, picked, pageSize: PAGE_SIZE, input, key, show, go, clear, retry: box.retry };
}
export type Search = ReturnType<typeof useSearch>;
