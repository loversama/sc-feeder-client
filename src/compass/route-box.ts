/**
 * The compass with a route under it (ROUTE-DESIGN.md): strip, one row of marks, and the step box. Plain DOM with the
 * Web Animations API; only transform and opacity move, and nothing runs while nothing changes (the jump arrows are
 * the one loop). Every text from outside goes in as text, never as markup.
 */
import './route.css';
import { wrap180 } from '../../shared/location/geo';
import { cardinal, headingText, inSpace, joinMarkers, KIND_RANK, markerFar, markerName, ticks, type CompassMarker, type CompassState } from '../../shared/location/compass';
import { cutMiddle, type RouteBoxState, type RouteGlyph } from '../../shared/location/route-words';

const OUT = 'cubic-bezier(.2,.8,.2,1)';
const IN = 'cubic-bezier(.5,0,.9,.4)';
/** Pixels for one degree of heading. */
const PX = 520 / 120;
/** Room for names beside the diamonds. */
const PLAY = 13;
const ENDS = 256;
const SEEN = 50 * PX;
/** How long a finished step shows its tick. */
const TICK_HOLD = 430;

const RING = '<svg viewBox="0 0 44 44"><circle cx="22" cy="22" r="17.5" stroke="rgba(255,255,255,.35)" stroke-width="1.4" stroke-dasharray="2.2 3.3"/></svg>';
const full = (w = 3) => `<svg viewBox="0 0 44 44"><circle cx="22" cy="22" r="17.5" stroke="#fff" stroke-width="${w}"/></svg>`;
const chev = (cls: string) => [0, 1, 2].map((i) => `<svg class="${cls}" viewBox="0 0 44 44" style="opacity:.6"><path class="bk" d="M16 ${19 + i * 6}l6-5 6 5"/><path d="M16 ${19 + i * 6}l6-5 6 5"/></svg>`).join('');
const GLYPHS: Record<RouteGlyph, string> = {
  jump: RING + chev(''),
  spool: `${RING}<div class="half r"><i></i></div><div class="half l"><i></i></div>${chev('')}`,
  run: `<div class="breathe" style="position:absolute;inset:0">${full()}</div>${chev('chev')}`,
  gate: `${RING}<svg viewBox="0 0 44 44"><circle cx="22" cy="22" r="9.5"/><path d="M18.5 24l3.5-3.5 3.5 3.5"/></svg>`,
  ground: `${RING}<svg class="ptr" viewBox="0 0 44 44"><path d="M22 9.5l7.5 22L22 27l-7.5 4.5z" style="fill:#fff;stroke:rgba(0,0,0,.7);stroke-width:1"/></svg><svg class="aim" viewBox="0 0 44 44"><circle cx="22" cy="22" r="7.5" style="stroke:#a5a5ff"/><circle cx="22" cy="22" r="3" style="stroke:none;fill:#fff"/></svg><b class="letters"></b>`,
  ended: `${full(1.4)}<svg viewBox="0 0 44 44"><path d="M17 17h10v10H17z"/></svg>`,
  done: `${full()}<svg class="tk" viewBox="0 0 44 44"><path d="M14 22.5l5.5 5.5L30 17" style="stroke-width:3"/></svg>`,
  lost: `${RING}<svg viewBox="0 0 44 44"><path d="M12.5 22h5M20 22h4M26.5 22h5" style="stroke:#b4b4c0;stroke-width:3"/></svg>`,
};
const WALKER = '<svg class="walker" viewBox="0 0 12 14"><circle cx="7" cy="2" r="1.7"/><path d="M7 4.5L5.5 8.5l2 2V13.5M5.5 8.5L3.5 13M6.5 5.5L3.5 7v2M7 5.5l1.5 2 2 1"/></svg>';
const EDGE = '<svg viewBox="0 0 18 18"><path d="M11 3L5 9l6 6"/><path d="M11 3L5 9l6 6"/></svg>';
const NAMES: Record<number, string> = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
const HTML = `
<div class="tapebg"></div><div class="tape"><div class="reel"></div><div class="needle"></div></div>
<div class="lane"><div class="lanebg" style="opacity:0"></div><div class="mark greyable" style="opacity:0"><i></i><i class="full"></i><b class="pulse"></b></div><div class="edge l">${EDGE}</div><div class="edge r">${EDGE}</div><div class="chip"></div></div>
<div class="body"><div class="bodybg" style="opacity:0"></div><div class="topline"></div><div class="dial" style="opacity:0"></div>
<div class="mid"><div class="steps" style="opacity:0"><div class="words"></div><div class="segs"></div></div><div class="title" style="opacity:0"></div><div class="detail" style="opacity:0"></div><div class="then" style="opacity:0"></div></div>
<div class="num greyable" style="opacity:0"><div class="big"></div><div class="small"></div></div></div>`;

const SUN = '<svg class="sun" viewBox="-8 -8 16 16"><circle r="3.2"/><path d="M0-7.4V-5M0 5V7.4M-7.4 0H-5M5 0H7.4M-5.2-5.2L-3.6-3.6M3.6 3.6L5.2 5.2M-5.2 5.2L-3.6 3.6M3.6-3.6L5.2-5.2"/></svg>';

/**
 * The strip's whole tape, drawn once from -180 to 540 degrees: passing 0 jumps by a full turn, which looks the same.
 * `space`: numbers only, counted the way they run (1, -1), none when the view lies on its side (0).
 */
function tape(space?: number): string {
  return Array.from({ length: 145 }, (_, i) => i * 5 - 180)
    .map((d) => {
      const a = (d + 360) % 360;
      const label = space === 0 ? '' : ((space === undefined ? NAMES[a] : undefined) ?? (a % 15 ? '' : String(a)));
      return `<div class="tick ${label ? 'named' : ''} ${a % 45 ? '' : 'major'}" style="left:${d * PX * (space || 1)}px"><i></i>${label}</div>`;
    })
    .join('');
}

type Pin = { el: HTMLElement; marker: CompassMarker; x: number; on: boolean; side: number; level: number; push: number; w?: [number, number]; text: string };

export class RouteBox {
  #root: HTMLElement;
  #less = false;
  #open = false;
  #space = false;
  #heading = 0;
  #side = 0;
  #locked = false;
  #pulsedAt = -Infinity;
  #step = -1;
  #holding: number | undefined;
  #latest: RouteBoxState | null = null;
  /** The narrow box on foot: as wide as its words, and never narrower again while they stay the same. */
  #width = 0;
  #widthFor = '';
  #pins = new Map<string, Pin>();

  constructor(host: HTMLElement) {
    this.#root = document.createElement('div');
    this.#root.className = 'rt';
    this.#root.innerHTML = HTML;
    host.append(this.#root);
    this.#$('.reel').innerHTML = tape();
    void document.fonts.ready.then(() => {
      this.#pins.forEach((p) => (p.w = undefined));
      this.#width = 0;
      this.#size();
    });
  }

  destroy(): void {
    clearTimeout(this.#holding);
    this.#root.remove();
  }

  #$<T extends HTMLElement = HTMLElement>(s: string): T {
    return this.#root.querySelector(s) as T;
  }

  #animate(el: Element, frames: Keyframe[], duration: number, delay = 0, easing = OUT): Animation {
    if (this.#less) {
      frames = frames.map(({ transform, ...f }) => f);
      duration = 160;
      delay = 0;
    }
    return el.animate(frames, { duration, delay, easing, fill: 'both' });
  }

  setLess(less: boolean): void {
    this.#less = less;
    this.#root.classList.toggle('less', less);
  }

  #kind: CompassState['strip'] = 'nose';
  #held = false;

  /** What the tape is drawn for: `undefined` = N, E, S, W; else the way the numbers run in space. */
  #scale: number | undefined;

  /** The strip above the box (null = the compass is switched off): its direction and the other marks. */
  compass(state: CompassState | null): void {
    this.#setSpace(state === null);
    this.#kind = state?.strip ?? 'none';
    const was = this.#held;
    this.#held = !!state?.held;
    this.#root.classList.toggle('held', this.#held);
    this.#root.classList.toggle('walked', this.#kind === 'walked');
    this.#root.classList.toggle('rest', !!state && state.strip === 'none');
    if (!state) return;
    const heading = state.heading;
    // with no direction the marks are in the list under the box
    const markers = state.strip === 'none' ? [] : state.markers;
    const reel = this.#$('.reel');
    const space = inSpace(state.strip);
    const scale = space ? (state.scale ?? 1) : undefined;
    const redrawn = scale !== this.#scale;
    if (redrawn) {
      // the other scale fades in, it does not slide there
      if (!this.#less) reel.animate([{ opacity: 0 }, { opacity: 1 }], 450);
      reel.innerHTML = tape(scale) + (space ? SUN : '');
      this.#scale = scale;
    }
    this.#root.classList.toggle('open', space);
    this.#root.classList.toggle('course', state.strip === 'course');
    const wrapped = redrawn || Math.abs(heading - this.#heading) > 180;
    this.#heading = heading;
    const sun = reel.querySelector<SVGElement>('.sun');
    if (sun) {
      // the sun is on the tape: where it is seen, counted the way the tape runs
      const d = state.sun ? wrap180(state.sun.bearing - heading) : 180;
      sun.style.display = Math.abs(d) <= 60 ? '' : 'none';
      sun.style.left = `${(heading * (scale || 1) + d) * PX}px`;
      for (const t of reel.querySelectorAll<HTMLElement>('.tick')) t.classList.toggle('under', !!state.sun && t.textContent === '0' && Math.abs(d + heading * (scale || 1) - parseFloat(t.style.left) / PX) < 9);
    }
    // back from a held direction the strip is just there: it does not turn across to it
    reel.style.transition = wrapped || was !== this.#held ? 'none' : '';
    reel.style.transform = `translateX(${-heading * PX * (scale || 1)}px)`;
    const chip = this.#$('.chip');
    if (this.#kind === 'walked' && state.ship) chip.textContent = `Ship faced ${cardinal(heading)}`;
    else if (this.#kind === 'walked') {
      chip.innerHTML = WALKER;
      chip.append(`Walking ${cardinal(heading)}`);
    } else chip.textContent = state.strip === 'course' ? `~${headingText(heading)}` : headingText(heading);
    this.#marks(joinMarkers(heading, markers));
  }

  #marks(markers: CompassMarker[]): void {
    const lane = this.#$('.lane');
    const keep = new Set(markers.map((m) => m.key));
    for (const [key, p] of this.#pins) {
      if (keep.has(key)) continue;
      p.el.remove();
      this.#pins.delete(key);
    }
    for (const m of markers) {
      let p = this.#pins.get(m.key);
      if (!p) {
        const el = document.createElement('div');
        el.className = `pin ${m.kind}`;
        el.append(document.createElement('b'), document.createElement('span'));
        el.style.transition = 'none';
        lane.append(el);
        requestAnimationFrame(() => (el.style.transition = ''));
        p = { el, marker: m, x: 0, on: false, side: 1, level: -1, push: 0, text: '' };
        this.#pins.set(m.key, p);
      }
      p.marker = m;
      p.el.classList.toggle('stale', !!m.stale);
      const text = `${markerName(m)}\n${markerFar(m)}`;
      if (text !== p.text) {
        p.text = text;
        const far = document.createElement('em');
        far.textContent = markerFar(m);
        p.el.querySelector('span')!.replaceChildren(markerName(m), far);
        p.w = undefined;
      }
    }
    this.#words();
  }

  /** Names beside the diamonds: whole, then without the distance, then none; people before places, nearer first. */
  #words(): void {
    const bearing = this.#latest?.bearing ?? null;
    const d = bearing === null ? null : wrap180(bearing - this.#heading);
    const ring: [number, number][] = d === null ? [] : [this.#side ? (this.#side < 0 ? [-260, -228] : [228, 260]) : [d * PX - 8, d * PX + 8]];
    const pins = [...this.#pins.values()].sort((a, b) => KIND_RANK[a.marker.kind] - KIND_RANK[b.marker.kind] || a.marker.distance - b.marker.distance);
    for (const p of pins) {
      p.x = wrap180(p.marker.bearing - this.#heading) * PX;
      p.on = Math.abs(p.x) <= SEEN;
      if (!p.w) {
        const span = p.el.querySelector('span')!;
        const far = span.querySelector('em')!.offsetWidth;
        p.w = [span.offsetWidth - far - 5, span.offsetWidth];
      }
    }
    const names: [number, number][] = [];
    const dots = (not: Pin, list: Pin[]): [number, number][] => list.filter((o) => o !== not && o.on).map((o) => [o.x - 6, o.x + 6]);
    const box = (p: Pin, side: number, level: number): [number, number] => {
      const w = p.w![level === 2 ? 1 : 0];
      const o = 9 + p.push;
      return side > 0 ? [p.x + o, p.x + o + w] : [p.x - o - w, p.x - o];
    };
    const clear = ([l, r]: [number, number], rects: [number, number][], m: number) => l - m >= -ENDS && r + m <= ENDS && rects.every(([a, b]) => r + m <= a || l - m >= b);
    for (const p of pins) {
      let side = 0;
      let level = 0;
      p.push = 0;
      if (p.on) {
        const rects = [...names, ...ring, ...dots(p, pins)];
        // a person's words go where they leave a goal's sign free; where there is no such room the sign gives way (below)
        const clearOfGoals = [...names, ...ring, ...dots(p, pins.filter((o) => o.marker.kind !== 'mission'))];
        for (const l of [2, 1]) for (const free of [rects, clearOfGoals]) for (const k of [p.side, -p.side]) if (!side && clear(box(p, k, l), free, l > p.level || k !== p.side ? PLAY : 2)) [side, level] = [k, l];
        if (!side && p.marker.kind === 'party') {
          // a party member gives way only to another one; the name moves out from under the target's ring
          const past = (k: number) => {
            const at = d !== null && !this.#side ? k * (d * PX - p.x) : -99;
            return at > -8 && at < p.w![0] + 17 ? Math.max(0, at + 3) : 0;
          };
          const others = [...names, ...dots(p, pins.filter((o) => o.marker.kind === 'party'))];
          for (const m of [2, PLAY]) {
            for (const k of m === 2 ? (p.level > 0 ? [p.side] : []) : [p.side, -p.side]) {
              if (side) break;
              p.push = past(k);
              if (clear(box(p, k, 1), others, m)) [side, level] = [k, 1];
              else p.push = 0;
            }
          }
        }
      }
      const span = p.el.querySelector('span')!;
      if (side && side !== p.side && p.level > 0) {
        const a = this.#animate(span, [{ opacity: 0 }, { opacity: 1 }], 160, 0, 'linear');
        a.finished.then(() => a.cancel(), () => 0);
      }
      if (side) p.side = side;
      span.style.transform = p.push ? `translateX(${p.side * p.push}px)` : '';
      p.level = p.on ? level : -1;
      if (level) names.push(box(p, p.side, level));
      p.el.style.transform = `translateX(${p.x}px)`;
      const covered = p.marker.kind === 'mission' && !level && names.some(([l, r]) => p.x + 6 > l && p.x - 6 < r);
      p.el.style.opacity = p.on && !covered ? '1' : '0';
      p.el.classList.toggle('flip', p.side < 0);
      p.el.classList.toggle('bare', !level);
      p.el.classList.toggle('short', level < 2);
      p.el.classList.remove('out-l', 'out-r');
    }
    // people out of the strip's view wait at their edge, as on the strip alone: where that covers nothing
    for (const edge of [-1, 1]) {
      const p = pins.find((o) => !o.on && (o.marker.kind === 'party' || o.marker.kind === 'org') && Math.sign(o.x) === edge);
      if (!p) continue;
      // past the route's own arrow, where it points to this side
      p.x = edge * (ENDS - (this.#side === edge ? 26 : 2) - 2);
      p.push = 0;
      const others = [...names, ...ring, ...dots(p, pins)];
      const level = [2, 1].find((l) => clear(box(p, -edge, l), others, 2));
      if (!level) continue;
      names.push(box(p, -edge, level));
      p.el.querySelector('span')!.style.transform = '';
      p.el.style.transform = `translateX(${p.x}px)`;
      p.el.style.opacity = '1';
      p.el.classList.add(edge < 0 ? 'out-l' : 'out-r');
      p.el.classList.toggle('flip', edge > 0);
      p.el.classList.remove('bare');
      p.el.classList.toggle('short', level < 2);
    }
  }

  /** The target's ring on the strip, and the dial's arrow. */
  #aim(bearing: number | null): void {
    const mark = this.#$('.mark');
    const d = bearing === null || this.#space || this.#held || (this.#kind !== 'nose' && !inSpace(this.#kind)) ? null : wrap180(bearing - this.#heading);
    mark.style.opacity = d === null ? '0' : '';
    // no heading: the dial has no arrow either ("straight up" would read as "straight ahead"), it shows the target's sign
    const ptr = this.#root.querySelector<SVGElement>('.glyph:last-child .ptr');
    if (ptr) ptr.style.display = d === null ? 'none' : '';
    const sign = this.#root.querySelector<SVGElement>('.glyph:last-child .aim');
    if (sign) sign.style.display = d === null ? '' : 'none';
    if (d === null) {
      this.#side = 0;
      this.#locked = false;
    } else {
      this.#side = Math.abs(d) > (this.#side ? 55 : 57) ? Math.sign(d) : 0;
      mark.style.transform = `translateX(${Math.max(-57, Math.min(57, d)) * PX}px)`;
      const was = this.#locked;
      this.#locked = !this.#side && Math.abs(d) <= (was ? 5 : 3);
      // one calm pulse when the course is met
      if (this.#locked && !was && !this.#less && performance.now() - this.#pulsedAt > 5000) {
        this.#pulsedAt = performance.now();
        this.#$('.pulse').animate([{ opacity: 0.9, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(2.6)' }], { duration: 600, easing: 'ease-out' });
      }
      if (ptr) ptr.style.transform = `rotate(${d}deg)`;
    }
    this.#root.classList.toggle('side-l', this.#side < 0);
    this.#root.classList.toggle('side-r', this.#side > 0);
    this.#root.classList.toggle('locked', this.#locked);
  }

  /** Words change by leaving and coming; `dir` = from which side the next step comes. */
  #swap(host: HTMLElement, text: string, dir = 0, key = ''): void {
    const id = `${text}|${key}`;
    if ((host.lastElementChild as HTMLElement | null)?.dataset.h === id) return;
    const next = document.createElement('span');
    next.dataset.h = id;
    next.textContent = text;
    if (key) {
      const b = document.createElement('b');
      b.className = 'key';
      b.textContent = key;
      next.append(b);
    }
    if (host.closest('.num')) next.style.cssText = 'position:absolute;right:0';
    for (const old of [...host.children]) {
      this.#animate(old, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${-dir * 18}px)` }], 130, 0, IN).finished.then(() => old.remove(), () => 0);
    }
    host.append(next);
    this.#animate(next, [{ opacity: 0, transform: `translateX(${dir * 26}px)` }, { opacity: 1, transform: 'none' }], dir ? 260 : 180, 110);
  }

  /** Too long: smaller first, then the name is cut in the middle. */
  #fit(host: HTMLElement, names: string[], smaller?: string): void {
    const s = host.lastElementChild as HTMLElement;
    if (s.scrollWidth <= 324) return;
    if (smaller) s.style.fontSize = smaller;
    s.textContent = cutMiddle(s.textContent ?? '', names, (t) => {
      s.textContent = t;
      return s.scrollWidth <= 324;
    });
  }

  #glyph(kind: RouteGlyph): void {
    const dial = this.#$('.dial');
    const old = [...dial.children] as HTMLElement[];
    if (old[old.length - 1]?.dataset.k === kind) return;
    for (const o of old) this.#animate(o, [{ opacity: 1 }, { opacity: 0 }], 130, 0, 'linear').finished.then(() => o.remove(), () => 0);
    const next = document.createElement('div');
    next.className = 'glyph';
    next.dataset.k = kind;
    next.innerHTML = GLYPHS[kind];
    dial.append(next);
    this.#animate(next, [{ opacity: 0 }, { opacity: 1 }], 180, old.length ? 110 : 0, 'linear');
    if (kind === 'done') this.#animate(next.querySelector('.tk')!, [{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'none' }], 260, 110);
  }

  #segs(of: number, done: number, now: number): void {
    const host = this.#$('.segs');
    host.style.gap = of > 20 ? '1px' : '';
    while (host.children.length < of) host.append(document.createElement('u'));
    while (host.children.length > of) host.lastElementChild!.remove();
    [...(host.children as unknown as HTMLElement[])].forEach((u, i) => {
      u.style.setProperty('--f', i < done ? '1' : '0');
      u.classList.toggle('now', i === now);
    });
  }

  route(s: RouteBoxState): void {
    const before = this.#latest;
    this.#latest = s;
    if (!this.#open) {
      this.#step = s.step;
      this.#apply(s, 0);
      this.#show();
      return;
    }
    if (this.#holding !== undefined) return; // the newest is applied when the tick is over
    if (before && before.id === s.id && s.step > this.#step && s.stage !== 'arrived') {
      // the finished step keeps its words for a moment, under a tick
      this.#glyph('done');
      this.#segs(s.of, this.#step + 1, -1);
      this.#swap(this.#$('.detail'), '');
      this.#swap(this.#$('.then'), '');
      this.#swap(this.#$('.big'), '');
      this.#swap(this.#$('.small'), '');
      this.#step = s.step;
      this.#holding = window.setTimeout(() => {
        this.#holding = undefined;
        const d = this.#latest!.bearing === null ? 1 : Math.sign(wrap180(this.#latest!.bearing - this.#heading)) || 1;
        this.#apply(this.#latest!, d);
      }, this.#less ? 170 : TICK_HOLD);
      return;
    }
    this.#step = s.step;
    this.#apply(s, 0);
  }

  #apply(s: RouteBoxState, dir: number): void {
    this.#glyph(s.glyph);
    this.#swap(this.#$('.steps .words'), s.stepLine);
    this.#segs(s.of, s.stage === 'arrived' ? s.of : s.step, s.stage === 'arrived' || s.stage === 'ended' ? -1 : s.step);
    this.#swap(this.#$('.title'), s.title, dir);
    this.#fit(this.#$('.title'), s.names, '14px');
    this.#swap(this.#$('.detail'), s.detail, dir, s.key);
    if (!s.key) this.#fit(this.#$('.detail'), s.names);
    this.#root.classList.toggle('more', !!s.then);
    this.#root.classList.toggle('compact', !!s.compact);
    this.#swap(this.#$('.then'), s.then, dir);
    this.#fit(this.#$('.then'), s.names);
    this.#swap(this.#$('.small'), s.small);
    // the distance is written as it is: it runs, it does not swap
    const big = this.#$('.big');
    const span = big.lastElementChild as HTMLElement | null;
    if (span && big.children.length === 1 && span.textContent && s.big) {
      if (span.textContent !== s.big) span.textContent = s.big;
      span.dataset.h = `${s.big}|`;
    } else this.#swap(big, s.big, dir);
    this.#root.classList.toggle('lost', s.stage === 'lost');
    this.#root.classList.toggle('busy', !!s.busy);
    const halves = [this.#root.querySelector<HTMLElement>('.glyph:last-child .half.r i'), this.#root.querySelector<HTMLElement>('.glyph:last-child .half.l i')];
    if (halves[0] && halves[1]) {
      halves[0].style.transform = `rotate(${45 + Math.min(s.spool, 0.5) * 360}deg)`;
      halves[1].style.transform = `rotate(${45 + Math.max(0, s.spool - 0.5) * 360}deg)`;
    }
    this.#size();
    this.#aim(s.bearing);
    // on foot the dial says the way in letters, in place of the target's sign
    const letters = this.#root.querySelector<HTMLElement>('.glyph:last-child .letters');
    if (letters) {
      letters.textContent = s.letters ?? '';
      if (s.letters) this.#root.querySelector<SVGElement>('.glyph:last-child .aim')!.style.display = 'none';
    }
    this.#words();
  }

  /** On foot, with no strip above it, the box is only as wide as what it says, under the same middle. */
  #size(): void {
    const s = this.#latest, body = this.#$('.body');
    if (!s?.compact || !this.#space) {
      this.#width = 0;
      body.style.left = body.style.right = body.style.width = '';
      return;
    }
    const wide = (sel: string) => (this.#$(sel).lastElementChild as HTMLElement | null)?.offsetWidth ?? 0;
    const words = Math.max(wide('.title'), wide('.detail'), wide('.then'));
    // a distance of its own stands at the right
    const need = Math.min(520, Math.ceil((66 + words + (s.big ? 110 : 16)) / 20) * 20);
    const same = `${s.step}|${s.detail}|${s.then}|${!!s.big}`;
    this.#width = same === this.#widthFor ? Math.max(this.#width, need) : need;
    this.#widthFor = same;
    body.style.width = `${this.#width}px`;
    body.style.left = `${(520 - this.#width) / 2}px`;
    body.style.right = 'auto';
  }

  #parts = () => ['.dial', '.steps', '.title', '.detail', '.then', '.num'].map((s) => this.#$(s));

  #strip(on: boolean): void {
    if (!this.#space) this.#animate(this.#$('.tapebg'), on ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }], on ? 130 : 80, on ? 0 : 280, 'linear');
    this.#$('.tape').classList.toggle('bare', on);
  }

  #show(): void {
    this.#open = true;
    this.#strip(true);
    if (this.#space) this.#animate(this.#$('.topline'), [{ opacity: 1, transform: 'scaleX(0)' }, { opacity: 1, transform: 'none' }], 200);
    else this.#animate(this.#$('.lanebg'), [{ transform: 'scaleY(0)', opacity: 1 }, { transform: 'none', opacity: 1 }], 130, 0, 'linear');
    const t = this.#space ? 140 : 110;
    this.#animate(this.#$('.bodybg'), [{ transform: 'scaleY(0)', opacity: 1 }, { transform: 'none', opacity: 1 }], 260, t);
    this.#parts().forEach((p, i) => this.#animate(p, [{ opacity: 0, transform: 'translateY(-7px)' }, { opacity: 1, transform: 'none' }], 200, t + 130 + i * 50));
  }

  /** Folds away; resolves when nothing of it is left to see. */
  hide(): Promise<void> {
    if (!this.#open) return Promise.resolve();
    this.#open = false;
    clearTimeout(this.#holding);
    this.#holding = undefined;
    this.#strip(false);
    this.#$('.mark').style.opacity = '0';
    this.#parts().forEach((p, i) => this.#animate(p, [{ opacity: 1 }, { opacity: 0 }], 90, (4 - i) * 15, 'linear'));
    this.#animate(this.#$('.bodybg'), [{ transform: 'none' }, { transform: 'scaleY(0)' }], 170, 110, IN);
    if (this.#space) this.#animate(this.#$('.topline'), [{ opacity: 1, transform: 'none' }, { opacity: 1, transform: 'scaleX(0)' }], 150, 260, IN);
    else this.#animate(this.#$('.lanebg'), [{ transform: 'none' }, { transform: 'scaleY(0)' }], 80, 280, 'linear');
    return new Promise((resolve) => setTimeout(resolve, this.#less ? 170 : 420));
  }

  /** The heading is gone (open space, a jump) or back: the box moves up to hang from the line alone. */
  #setSpace(on: boolean): void {
    if (this.#space === on) return;
    this.#space = on;
    const now = !this.#open;
    this.#size();
    for (const s of ['.tape', '.lane', ...(this.#open ? ['.tapebg'] : [])]) {
      this.#animate(this.#$(s), on ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 0 }, { opacity: 1 }], now ? 1 : 160, on || now ? 0 : 140, 'linear');
    }
    this.#animate(this.#$('.topline'), [{ opacity: on ? 0 : 1, transform: 'none' }, { opacity: on ? 1 : 0, transform: 'none' }], now ? 1 : 160, 0, 'linear');
    this.#$('.body').animate(on ? [{ transform: 'none' }, { transform: 'translateY(-60px)' }] : [{ transform: 'translateY(-60px)' }, { transform: 'none' }], { duration: this.#less || now ? 1 : 260, delay: now || this.#less ? 0 : on ? 80 : 0, easing: OUT, fill: 'both' });
  }
}
