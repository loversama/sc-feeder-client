/**
 * A pattern asked of every line of a log costs the most when it does not match: the engine tries it from each place in
 * the line. Most patterns name a fixed piece of text that any match must hold, and looking for that first is far cheaper.
 * The piece is read from the pattern itself, so the two cannot drift apart; where none can be read for certain, the
 * pattern is simply asked.
 */
const known = new WeakMap<RegExp, string[] | null>();

/** For each alternative of the pattern, a text every match of it holds. null: at least one has none that is certain. */
export function needlesOf(re: RegExp): string[] | null {
    if (re.ignoreCase) return null;
    const src = re.source;
    const out: string[] = [];
    let run = '', best = '', depth = 0;
    const end = () => { if (run.length > best.length) best = run; run = ''; };
    for (let i = 0; i < src.length; i++) {
        let c = src[i];
        if (c === '[') {
            // a class is one unknown character; a ] inside it is escaped
            for (i++; i < src.length && src[i] !== ']'; i++) if (src[i] === '\\') i++;
            end();
            continue;
        }
        if (c === '(' || c === ')') { depth += c === '(' ? 1 : -1; end(); continue; }
        if (c === '\\') {
            c = src[++i];
            // \d \s \b \1 \u.. and the like are not the letter after the backslash
            if (/[0-9A-Za-z]/.test(c)) {
                if (/[cxuk]/.test(c)) return null;
                end();
                continue;
            }
        } else if (depth === 0 && c === '|') {
            end();
            if (!best) return null;
            out.push(best);
            best = '';
            continue;
        } else if (c === '{') {
            // how often the thing before it comes: may be never
            run = run.slice(0, -1);
            end();
            const close = src.indexOf('}', i);
            if (close > 0 && /^\{\d+(,\d*)?\}$/.test(src.slice(i, close + 1))) i = close;
            continue;
        } else if (c === '?' || c === '*') { run = run.slice(0, -1); end(); continue; }
        else if ('.^$+'.includes(c)) { end(); continue; }
        if (depth === 0) run += c;
    }
    end();
    if (!best) return null;
    out.push(best);
    return out;
}

function may(line: string, re: RegExp): boolean {
    let needles = known.get(re);
    if (needles === undefined) known.set(re, (needles = needlesOf(re)));
    return !needles || needles.some((n) => line.includes(n));
}

/** `line.match(re)` */
export const find = (line: string, re: RegExp): RegExpMatchArray | null => (may(line, re) ? line.match(re) : null);
/** `re.test(line)`, for patterns without the g or y flag. */
export const finds = (line: string, re: RegExp): boolean => may(line, re) && re.test(line);
