/** Where the results stand (plans/search-look-1223.md B and C), and so the order the arrow keys walk. Pure. */
import { bestMatch, groupResults, type ResultGroup, type SearchAnswer, type SearchKind, type SearchResult } from '../../shared/search/searchCore';

export const PER_GROUP = 6;
export const TILE_KINDS: readonly SearchKind[] = ['ship', 'weapon', 'armour', 'location', 'item'];
export const columnCount = (width: number): number => (width >= 960 ? 3 : width >= 620 ? 2 : 1);

export type Block = { best: SearchResult; group?: undefined } | { best?: undefined; group: ResultGroup };

const HEAD = 30, ROW = 45, BEST = 252, GAP = 8;
const height = (b: Block) => (b.best ? BEST : HEAD + b.group.results.length * ROW) + GAP;

/** The best match stands first; panels go one after another into the column that is shortest at that moment. */
export function layout(answer: SearchAnswer | null, columns: number): Block[][] {
  const cols: Block[][] = Array.from({ length: columns }, () => []);
  if (!answer) return cols;
  // Not large when only a similar name was found: it is a guess.
  const best = answer.similar ? null : bestMatch(answer);
  const groups = groupResults(answer, best).map((group) => ({ group: { ...group, results: group.results.slice(0, PER_GROUP) } }));
  const blocks: Block[] = [...(best ? [{ best }] : []), ...groups];
  const tall = cols.map(() => 0);
  for (const block of blocks) {
    const at = tall.indexOf(Math.min(...tall));
    cols[at].push(block);
    tall[at] += height(block);
  }
  return cols;
}

/** A panel offers "Show all" when the kind has more than what stands on screen, the large card included. */
export const hasMore = (group: ResultGroup, cols: Block[][]): boolean =>
  group.more || group.total > group.results.length + (cols[0]?.[0]?.best?.kind === group.kind ? 1 : 0);

/** Column by column, top to bottom. */
export const walkOrder = (cols: Block[][]): SearchResult[] => cols.flat().flatMap((b) => (b.best ? [b.best] : b.group.results));

/** Up/Down in the results: round and round, first to last and back. From nothing picked: the first, or the last. */
export const step = (at: number, by: 1 | -1, count: number): number => (!count ? -1 : at < 0 ? (by > 0 ? 0 : count - 1) : (at + by + count) % count);

/** Pages of one kind; `more` = there are more than the total says, so a full page has a next one. */
export function pageCount(kind: { total: number; more: boolean } | undefined, page: number, shown: number, size: number): number {
  if (!kind) return 1;
  const known = Math.max(1, Math.ceil(kind.total / size));
  return Math.min(200, kind.more && shown === size ? Math.max(known, page + 1) : known);
}

/** An event's time on a row (the full one is its tooltip): "3 h ago" for a day, then "22 Dec", with the year if not this one. */
export function shortTime(at: string | undefined, now = new Date()): string {
  const then = new Date(at ?? '');
  if (Number.isNaN(then.getTime())) return '';
  const minutes = Math.floor((now.getTime() - then.getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  return then.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(then.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
}
