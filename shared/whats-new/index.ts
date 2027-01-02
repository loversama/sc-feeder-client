import type { NoteLine, ReleaseNotes } from '../release-notes';
import type { Release } from './types';
import { V050 } from './0.5.0';
import { V051 } from './0.5.1';
import { V053 } from './0.5.3';
import { V054 } from './0.5.4';
import { V055 } from './0.5.5';

export * from './types';

/** Newest first. A version without a file here has no page; Settings then lists what GitHub has. */
export const RELEASES: readonly Release[] = [V055, V054, V053, V051, V050];

/** "0.5.0-alpha" and "v0.5.0" are 0.5.0. Null for anything that is not a version. */
const parts = (v: string): number[] | null => /^v?(\d+)\.(\d+)\.(\d+)/.exec(v)?.slice(1).map(Number) ?? null;
/** Below 0: `a` is older than `b`. Something that is no version is older than every version. */
export function compareVersions(a: string, b: string): number {
  const [x, y] = [parts(a) ?? [-1, 0, 0], parts(b) ?? [-1, 0, 0]];
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

export const releaseFor = (version: string): Release | null => RELEASES.find((r) => compareVersions(r.version, version) === 0) ?? null;

/** Show the page by itself? `seen` is the version whose page the player had, '' for none yet. */
export const whatsNewDue = (version: string, seen: string): boolean => !!releaseFor(version) && compareVersions(seen, version) < 0;

export const topicsOf = (r: Release) => r.topics.filter((t) => t.on);
export const alsoOf = (r: Release) => r.also.filter((a) => a.on).map((a) => a.text);

/** The same news as lines of text, as the list in the settings draws them. */
export function linesOf(r: Release): NoteLine[] {
  const out: NoteLine[] = [];
  for (const t of [...(r.themes?.on ? [r.themes] : []), ...topicsOf(r)]) {
    out.push({ kind: 'heading', text: t.title }, { kind: 'item', text: t.text });
    if (t.more) out.push({ kind: 'item', text: t.more });
  }
  const also = alsoOf(r);
  if (also.length) out.push({ kind: 'heading', text: 'Also new' }, ...also.map((text) => ({ kind: 'item', text }) as const));
  return out;
}

/** The text of the GitHub release. */
export const releaseMarkdown = (r: Release): string =>
  [`## VOIDLOG.GG ${r.version}`, ...linesOf(r).map((l) => (l.kind === 'heading' ? `\n### ${l.text}` : `- ${l.text}`))].join('\n') + '\n';

/** GitHub's list with the app's own words where it has them, also without a connection. Nothing newer than the installed version is added. */
export function withOwnNotes(list: readonly ReleaseNotes[], installed: string): ReleaseNotes[] {
  const out = list.map((n) => {
    const own = releaseFor(n.version);
    return own ? { ...n, lines: linesOf(own) } : n;
  });
  for (const r of RELEASES)
    if (compareVersions(r.version, installed) <= 0 && !out.some((n) => compareVersions(n.version, r.version) === 0)) out.push({ version: compareVersions(r.version, installed) ? r.version : installed, publishedAt: '', lines: linesOf(r) });
  return out.sort((a, b) => compareVersions(b.version, a.version));
}
