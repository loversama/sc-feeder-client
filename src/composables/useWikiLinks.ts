/**
 * Which names have a page on voidlog.gg, asked once per name and window and then read from memory. `wikiPage` is
 * called while drawing: it answers at once (nothing yet = plain text) and the line redraws when the answer comes.
 */
import { shallowReactive } from 'vue';
import type { WikiAsk } from '../../shared/wiki-names';

const pages = shallowReactive(new Map<string, string>());
/** When a name was asked. One without a page is asked again after a while: the site's list may not have been there. */
const asked = new Map<string, number>();
const AGAIN = 10 * 60_000;
let queue: WikiAsk[] = [];

async function flush(): Promise<void> {
  const batch = queue.splice(0, 400);
  if (queue.length) setTimeout(flush, 0);
  try {
    const found = (await window.logMonitorApi?.eventPageLinks?.(batch)) ?? {};
    for (const [key, page] of Object.entries(found)) pages.set(key, page);
  } catch {
    for (const a of batch) asked.delete(a.proven ? `${a.kind}:${a.id}:proven` : `${a.kind}:${a.id}`);
  }
}

export function wikiPage(ask: WikiAsk | null | undefined): string | undefined {
  if (!ask?.id) return undefined;
  const key = `${ask.kind}:${ask.id}`;
  const page = pages.get(key);
  // the same name with their profile now seen is a new question
  const question = ask.proven ? `${key}:proven` : key;
  if (!page && !(Date.now() - (asked.get(question) ?? -AGAIN) < AGAIN)) {
    asked.set(question, Date.now());
    if (!queue.length) setTimeout(flush, 0);
    queue.push({ kind: ask.kind, id: ask.id, ...(ask.proven ? { proven: true } : {}) });
  }
  return page;
}

export const openWikiPage = (page: string): void => void window.logMonitorApi?.openEventPage?.(page);
