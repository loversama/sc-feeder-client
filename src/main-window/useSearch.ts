/** The search box of the big window: shared/search/searchCore.ts does the work, this is its Vue side. */
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue';
import { createSearch, emptyState, orderedResults, type SearchKind, type SearchState } from '../../shared/search/searchCore';

/** The website's search page has every result. */
export const allResultsPath = (query: string, kind?: SearchKind) => `/search?q=${encodeURIComponent(query.trim())}${kind ? `&kind=${kind}` : ''}`;

export function useSearch(openPath: (p: string) => void) {
  const query = ref('');
  const shown = ref(false);
  const state = shallowRef<SearchState>(emptyState());
  const box = createSearch({
    fetch: async (q) => {
      const reply = (await window.logMonitorApi.invoke('search-api:query', q)) as { success?: boolean; data?: unknown } | null;
      if (!reply?.success) throw new Error('no answer');
      return reply.data;
    },
    onChange: (s) => (state.value = s),
    timeoutMs: 6000,
    isOnline: () => navigator.onLine,
  });
  const open = computed(() => shown.value && state.value.phase !== 'idle');

  const clear = () => {
    query.value = '';
    shown.value = false;
    box.clear();
  };
  const input = () => {
    shown.value = true;
    box.type(query.value);
  };
  const go = (path: string) => {
    clear();
    openPath(path);
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape') return clear();
    if (!open.value) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      // The last stop is the "All results" row below the results.
      box.move(e.key === 'ArrowDown' ? 1 : -1, orderedResults(state.value.answer).length + 1);
    } else if (e.key === 'Enter') go(box.picked()?.page ?? allResultsPath(query.value));
  };
  onBeforeUnmount(() => box.stop());
  return { query, open, state, input, key, go, clear, retry: box.retry };
}
