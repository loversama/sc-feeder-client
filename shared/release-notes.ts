/** The GitHub release notes, as Settings > About lists them. Pure, so it can be tested. */
export type NoteLine = { kind: 'heading' | 'item' | 'text'; text: string };
export type ReleaseNotes = { version: string; publishedAt: string; lines: NoteLine[] };

/** Markdown to plain text: the page draws text only, never HTML from outside. */
const plain = (s: string) =>
  s
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|`)/g, '')
    .trim();

export function noteLines(body: string): NoteLine[] {
  const out: NoteLine[] = [];
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || /^(-{3,}|<!--.*-->)$/.test(line)) continue;
    // The release's own title repeats the version that stands above it.
    if (!out.length && /^#+\s*(what'?s new|voidlog(\.gg)?\s+v?\d)/i.test(line)) continue;
    const heading = /^#+\s+(.*)$/.exec(line) ?? /^\*\*([^*]+)\*\*:?$/.exec(line);
    const item = /^[-*+]\s+(.*)$/.exec(line);
    const text = plain((heading ?? item)?.[1] ?? line);
    if (text) out.push({ kind: heading ? 'heading' : item ? 'item' : 'text', text });
  }
  return out;
}

/** The API's release list, newest first; drafts and anything without a version or notes left out. */
export function releasesFrom(list: unknown): ReleaseNotes[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((r: any) => r && !r.draft && typeof r.tag_name === 'string' && typeof r.body === 'string')
    .map((r: any) => ({ version: r.tag_name.replace(/^v/, ''), publishedAt: String(r.published_at ?? ''), lines: noteLines(r.body) }))
    .filter((r) => r.lines.length)
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}
