/**
 * The name of a place on the screen when you arrive, like a place in a film. Draws and nothing else: when it appears,
 * and in which window, is decided elsewhere. Only transform and opacity move.
 */
import './place-title.css';
import { FACES } from '../../shared/themes/faces';
import type { Theme } from '../../shared/themes/types';
import type { PlaceTitle } from '../../shared/place-title';

/** What can be drawn; `movie` is the same in every theme: white, no line, no frame. */
export type Drawn = 'title' | 'caption' | 'jump' | 'movie';

export const PLACE_TITLE_MS = 3800;
const CANCEL_MS = 120;

/** How a theme draws lines and moves letters. */
type Hand = 'line' | 'term' | 'glass' | 'bracket';
export function handOf(t: Theme): Hand {
  if (t.frame.shape === 'brackets') return 'bracket';
  if (t.frame.shape === 'slanted') return 'glass';
  return t.title.wrap === 'angles' ? 'term' : 'line';
}

const el = (cls: string, text = '') => {
  const e = document.createElement('div');
  e.className = cls;
  e.textContent = text;
  return e;
};

/** One row, or the two most even ones. */
export function rowsOf(name: string, longest: number): string[] {
  const words = name.trim().split(/\s+/);
  if (name.length <= longest || words.length < 2) return [words.join(' ')];
  let best = [name];
  for (let i = 1; i < words.length; i++) {
    const two = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
    if (best.length < 2 || Math.max(...two.map((x) => x.length)) < Math.max(...best.map((x) => x.length))) best = two;
  }
  return best;
}

function nameOf(rows: string[]): HTMLElement {
  const name = el('pt-name');
  let i = 0;
  for (const row of rows) {
    const line = el('pt-row');
    const letters = [...row];
    letters.forEach((c, n) => {
      const s = document.createElement('span');
      s.textContent = c === ' ' ? '\u00a0' : c;
      s.style.setProperty('--i', String(i++));
      const d = n - (letters.length - 1) / 2;
      s.style.setProperty('--d', String(d));
      s.style.setProperty('--ad', String(Math.abs(d)));
      line.append(s);
    });
    name.append(line);
  }
  return name;
}

/** The edge of the planet under the name: its line, a second one, and what the theme sets on it. */
function arc(hand: Hand): string {
  const line = (y: number, cls: string) => `<path class="${cls}" pathLength="100" d="M0 ${y + 60} Q600 ${y - 60} 1200 ${y + 60}"/>`;
  const at = (x: number) => ({ y: 60 - 120 * (x / 1200) * (1 - x / 1200) * 2 + 0, a: Math.atan(-0.2 + (0.4 * x) / 1200) });
  let on = '';
  if (hand === 'bracket') for (let x = 120; x <= 1080; x += 20) { const p = at(x); on += `<path class="pt-tk" d="M${x} ${p.y + 6}v${(x - 120) % 120 ? 6 : 13}"/>`; }
  if (hand === 'glass') for (const s of [-1, 1]) for (let n = 0; n < 3; n++) { const x = 600 + s * (262 + n * 15); on += `<path class="pt-tk" d="M${x - s * 4} ${at(x).y + 9}l${s * 7} 6l${-s * 7} 6"/>`; }
  if (hand === 'line') on = '<path class="pt-gem" d="M600 -7l7 7l-7 7l-7 -7z"/>';
  return `<svg class="pt-arc" viewBox="0 -14 1200 90">${line(0, 'pt-l1')}${hand === 'term' ? line(7, 'pt-l1') : ''}${hand === 'glass' ? line(5, 'pt-l2') : ''}${on}</svg>`;
}

export function showPlaceTitle(host: HTMLElement, p: PlaceTitle, look: Drawn, theme: Theme, opts: { calm?: boolean; keepRight?: number } = {}): { root: HTMLElement; done: Promise<void>; cancel(): void } {
  const w = host.clientWidth;
  const h = host.clientHeight;
  const u = Math.min(h / 1080, w / 1500);
  const movie = look === 'movie';
  const hand = movie ? 'line' : handOf(theme);
  const root = el(`pt pt-${look} pt-h-${hand}${opts.calm ? ' pt-calm' : ''}`);
  const c = theme.color;
  const vars: Record<string, string> = {
    '--u': `${u}px`, '--bg': c.bg, '--strong': c.strong, '--acc': c.acc, '--hi': c.accHi, '--acc2': c.acc2, '--dim': c.dim,
    '--title-face': FACES[theme.face.title].family, '--text-face': FACES[theme.face.text].family, '--keep': `${opts.keepRight ?? 0}px`,
  };
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);

  if (movie) for (const [k, v] of [['--bg', '#000'], ['--strong', '#fff'], ['--hi', '#fff'], ['--title-face', FACES.inter.family], ['--text-face', FACES.inter.family]]) root.style.setProperty(k, v);

  const caption = look === 'caption' || movie;
  const rows = rowsOf(p.name, caption ? 24 : 16);
  const box = el('pt-box');
  const name = nameOf(rows);
  const under = nameOf(rows);
  under.classList.add('pt-glow');
  // these two faces have one thin weight only
  if (!movie && ['michroma', 'bruno-ace'].includes(theme.face.title)) name.classList.add('pt-thin');
  const where = [p.body, p.system].filter((x) => x && x !== p.name).join(movie ? ', ' : ' · ');
  const sub = el('pt-sub');
  if (where) sub.append(el('pt-where', where));
  if (p.localTime) sub.append(el('pt-time', p.localTime));

  if (look === 'jump') {
    const far = el('pt-far');
    for (let n = 3; n > 0; n--) { const g = nameOf(rows); g.classList.add('pt-ghost'); g.style.setProperty('--n', String(n)); far.append(g); }
    far.append(under, name);
    box.append(far);
    box.insertAdjacentHTML('beforeend', arc(hand));
  } else {
    const stack = el('pt-stack');
    stack.append(under, name);
    box.append(stack);
    if (!movie) for (const k of ['a', 'b', 'c', 'd']) box.append(el(`pt-ln pt-${k}`));
  }
  if (sub.childElementCount) box.append(sub);
  root.append(box);
  host.append(root);

  // as large as the look allows, as small as the longest row needs
  const most = caption ? 52 : (look === 'jump' ? 112 : 104) * (rows.length > 1 ? 0.76 : 1);
  const room = caption ? Math.min(660 * u, w * 0.45) : Math.min((hand === 'term' && look === 'title' ? 1040 : 1240) * u, w * 0.8);
  root.style.setProperty('--ns', `${most * u}px`);
  const wide = Math.max(...[...name.children].map((r) => (r as HTMLElement).offsetWidth));
  root.style.setProperty('--ns', `${Math.min(most, (most * room) / wide) * u}px`);

  // everything comes from, and leaves towards, the middle of the picture
  root.style.setProperty('--ahead', `${h / 2 - box.offsetTop}px`);

  let finish!: () => void;
  const done = new Promise<void>((r) => (finish = r));
  const end = () => { clearTimeout(timer); root.remove(); finish(); };
  const timer = setTimeout(end, PLACE_TITLE_MS);
  let going = false;
  return { root, done, cancel: () => { if (going) return; going = true; setTimeout(end, CANCEL_MS + 20); root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: CANCEL_MS, fill: 'forwards' }); } };
}
