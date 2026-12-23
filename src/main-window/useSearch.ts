/**
 * The search of the big window. shared/search/searchCore.ts asks, holds the answer and says which row is picked and
 * what Enter does; this adds what only the results view has: the columns, and one kind in pages.
 */
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue';
import { createSearch, emptyState, PAGE_SIZE, type SearchKind, type SearchKindTotal, type SearchState } from '../../shared/search/searchCore';
import { layout, step, walkOrder } from '../../shared/search/searchLayout';

export function useSearch(openPath: (p: string) => void) {
  const query = ref('');
  const shown = ref(false);
  const state = shallowRef<SearchState>(emptyState());
  /** What is asked for. */
  const kind = ref<SearchKind | null>(null);
  const page = ref(1);
  /** What the answer on screen was asked for: until the next one is there, it keeps that layout. */
  const view = shallowRef<{ kind: SearchKind | null; page: number }>({ kind: null, page: 1 });
  const columns = ref(3);
  /** The filter row keeps its numbers while one kind is shown, and after an error. */
  const kinds = shallowRef<SearchKindTotal[]>([]);
  /** The text those numbers are for. */
  let kindsFor = '';

  const box = createSearch({
    fetch: async (q) => {
      const only = kind.value ? { kind: kind.value, page: page.value } : undefined;
      const reply = (await window.logMonitorApi.invoke('search-api:query', q, only)) as { success?: boolean; data?: unknown } | null;
      if (!reply?.success) throw new Error('no answer');
      return reply.data;
    },
    /** The order the arrow keys walk; the first of it is picked. Called for a new answer, so by what was asked. */
    rows: (a) => (kind.value ? a?.results ?? [] : walkOrder(layout(a, columns.value))),
    onChange: (s) => {
      if (s.phase === 'ready' && s.answer !== state.value.answer) {
        view.value = { kind: kind.value, page: page.value };
        if (!kind.value) [kinds.value, kindsFor] = [s.answer!.kinds, s.q];
      }
      // No answer for another text: the filters of the one before do not stand over it.
      if ((s.phase === 'error' || s.phase === 'offline') && s.q !== kindsFor) kinds.value = [];
      state.value = s;
    },
    timeoutMs: 6000,
    isOnline: () => navigator.onLine,
  });
  const open = computed(() => shown.value && state.value.phase !== 'idle');
  const cols = computed(() => layout(view.value.kind ? null : state.value.answer, columns.value));
  const order = computed(() => (view.value.kind ? state.value.answer?.results ?? [] : walkOrder(cols.value)));

  const clear = () => {
    query.value = '';
    shown.value = false;
    kind.value = null;
    page.value = 1;
    view.value = { kind: null, page: 1 };
    kinds.value = [];
    box.clear();
  };
  const go = (path: string) => {
    clear();
    openPath(path);
  };
  const input = () => {
    shown.value = true;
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
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape') return clear();
    if (!open.value) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      box.select(step(state.value.selected, e.key === 'ArrowDown' ? 1 : -1, order.value.length));
    } else if (e.key === 'Enter') {
      // null: nothing picked, the results stay as they are. undefined: typing went on.
      void box.enter().then((row) => row && go(row.page));
    }
  };
  onBeforeUnmount(() => box.stop());
  return { query, open, state, kind, view, kinds, cols, columns, order, pageSize: PAGE_SIZE, input, key, show, go, clear, retry: box.retry, select: box.select };
}
export type Search = ReturnType<typeof useSearch>;
