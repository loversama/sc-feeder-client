import { onBeforeUnmount, ref } from 'vue';

type Wall = { onEvent(cb: (event: string) => void): () => void };

/**
 * Whose page this is. `who` is undefined until the app has said; `account` goes up with every change, so that a page
 * keyed by it starts afresh.
 */
export function useAccount(api: Wall | undefined) {
  const account = ref(0);
  const who = ref<string | null | undefined>(undefined);
  const ask = async () => {
    const asked = account.value;
    const id = (await window.voidlogTelemetry?.accountId?.().catch(() => null)) ?? null;
    if (asked === account.value) who.value = id;
  };
  void ask();
  const stop = api?.onEvent((event) => {
    if (event !== 'reset') return;
    account.value++;
    who.value = undefined;
    void ask();
  });
  onBeforeUnmount(() => stop?.());
  return { who, account };
}
