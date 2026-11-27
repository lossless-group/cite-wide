// cite-wide/src/utils/citationTemplate.ts
//
// One citation template, set in Cite Wide's settings, renders every citation
// line the plugin writes: URL extraction, saved citation files, and "Copy
// citation for this note". The default is the Lossless house style:
//
//   {date}. {authors}. "[{title}]({url})". [{publisher}]({publisher_url}).
//   2016, Mar 01. Helmer, Hamilton. "[7 Powers](https://7powers.com/)". [Deep Strategy](https://deepstrategy.com/).
//
// Tokens are `{name}` or `{name:format}`:
//
//   {date}       YYYY, MMM DD by default; {date:MMMM D, YYYY} etc. Tokens:
//                YYYY, MMMM (March), MMM (Mar), MM (03), DD (01), D (1).
//                Only the precision the source stated is shown: a year-only
//                date renders as 2016, never as an invented Jan 01.
//   {authors}    every author as `surName, givenName middleInitial`, joined
//                with "; ". {authors:givenName surName|, } picks the shape
//                and, after `|`, the separator. Words: surName, givenName,
//                middleName, middleInitial, suffix.
//   {author}     the first author only, same format rules.
//   {title} {subtitle} {url} {publisher} {publisher_url}
//   {anything}   any other field by name, such as {isbn_13}.
//
// Missing values never leave debris. The template is read as sentences (split
// after each ". "); a sentence whose tokens are all empty is dropped, a link
// with no address becomes its text, and a doubled period collapses.

export const DEFAULT_CITATION_TEMPLATE = '{date}. {authors}. "[{title}]({url})". [{publisher}]({publisher_url}).';
export const DEFAULT_DATE_FORMAT = 'YYYY, MMM DD';
export const DEFAULT_AUTHOR_FORMAT = 'surName, givenName middleInitial';
export const DEFAULT_AUTHOR_SEPARATOR = '; ';

/** What a citation can say. Any other key is reachable as `{key}`. */
export interface CitationFields {
    title?: string | undefined;
    subtitle?: string | undefined;
    url?: string | undefined;
    /** Names as written: "Hamilton Helmer", "Helmer, Hamilton", or a sort form. */
    authors?: string[] | undefined;
    /** ISO (2016, 2016-03, 2016-03-01), "2016, Mar 01", "March 1, 2016", or anything Date parses. */
    date?: string | undefined;
    publisher?: string | undefined;
    publisher_url?: string | undefined;
    [key: string]: unknown;
}

// --- Dates ---------------------------------------------------------------

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

interface PartialDate { year: number; month?: number; day?: number }

function monthIndex(name: string): number | undefined {
    const i = MONTHS.findIndex(m => m.toLowerCase().startsWith(name.slice(0, 3).toLowerCase()));
    return i >= 0 ? i + 1 : undefined;
}

/** Reads a date at the precision it was written with. */
export function parseCitationDate(raw: unknown): PartialDate | undefined {
    if (typeof raw === 'number' && Number.isInteger(raw) && raw > 0) return { year: raw };
    if (typeof raw !== 'string') return undefined;
    const s = raw.trim();
    if (!s) return undefined;
    let m = /^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?(?:$|T)/.exec(s);
    if (m) return withParts(Number(m[1]), m[2], m[3]);
    m = /^(\d{4}),?\s+([A-Za-z]{3,})\.?(?:\s+(\d{1,2}))?$/.exec(s);
    if (m) return withParts(Number(m[1]), monthIndex(m[2] ?? ''), m[3]);
    m = /^([A-Za-z]{3,})\.?\s+(?:(\d{1,2}),?\s+)?(\d{4})$/.exec(s);
    if (m) return withParts(Number(m[3]), monthIndex(m[1] ?? ''), m[2]);
    const parsed = new Date(s);
    if (Number.isNaN(parsed.getTime())) return undefined;
    return { year: parsed.getUTCFullYear(), month: parsed.getUTCMonth() + 1, day: parsed.getUTCDate() };
}

function withParts(year: number, month: string | number | undefined, day: string | undefined): PartialDate {
    const out: PartialDate = { year };
    const mo = Number(month);
    if (mo >= 1 && mo <= 12) {
        out.month = mo;
        const d = Number(day);
        if (d >= 1 && d <= 31) out.day = d;
    }
    return out;
}

/** Formats a date with YYYY / MMMM / MMM / MM / DD / D, leaving out parts the source didn't state. */
export function formatDate(raw: unknown, format = DEFAULT_DATE_FORMAT): string {
    const d = parseCitationDate(raw);
    if (!d) return typeof raw === 'string' ? raw.trim() : '';
    const out = format.replace(/YYYY|MMMM|MMM|MM|DD|D/g, tok => {
        switch (tok) {
            case 'YYYY': return String(d.year);
            case 'MMMM': return d.month ? MONTHS[d.month - 1] ?? '' : '';
            case 'MMM': return d.month ? (MONTHS[d.month - 1] ?? '').slice(0, 3) : '';
            case 'MM': return d.month ? String(d.month).padStart(2, '0') : '';
            case 'DD': return d.day ? String(d.day).padStart(2, '0') : '';
            default: return d.day ? String(d.day) : '';
        }
    });
    return tidy(out);
}

/** Separators a dropped part left behind: "2016, " → "2016", "Mar , 2016" → "Mar, 2016". */
function tidy(s: string): string {
    return s
        .replace(/\s+([,/])/g, '$1')
        .replace(/([,/-])(\s*[,/-])+/g, '$1')
        .replace(/\s{2,}/g, ' ')
        .replace(/^[\s,/-]+|[\s,/-]+$/g, '');
}

// --- Names ---------------------------------------------------------------

export interface PersonName { surName: string; givenName: string; middleNames: string[]; suffix: string }

const SUFFIX = /^(jr|sr|ii|iii|iv|v|phd|md)\.?$/i;
const PARTICLE = /^(de|da|das|do|dos|del|della|di|du|van|von|der|den|ter|le|la|bin|al|el|st\.?)$/i;

/** `[[People/Jane Doe|Jane]]` → `Jane`; `[[People/Jane Doe]]` → `Jane Doe`. */
function unlink(s: string): string {
    return s.replace(/\[\[(?:[^\]|]*\/)?([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, target: string, alias?: string) => alias ?? target).trim();
}

/**
 * Splits a name into parts. "Surname, Given Middle" and "Given Middle Surname"
 * both work; a trailing Jr./II is kept as the suffix; lowercase particles
 * (van, de) stay with the surname. A one-word name is all surname, which is
 * also how an organization ("Gartner") comes through.
 */
export function parseName(raw: string): PersonName {
    let s = unlink(raw).replace(/\s+/g, ' ').trim();
    let suffix = '';
    const sfx = /,?\s+([A-Za-z]+\.?)$/.exec(s);
    if (sfx && SUFFIX.test(sfx[1] ?? '') && s.split(' ').length > 2) {
        suffix = sfx[1] ?? '';
        s = s.slice(0, sfx.index).trim();
    }
    if (s.includes(',')) {
        const [sur, ...rest] = s.split(',').map(p => p.trim()).filter(Boolean);
        const restWords = rest.join(' ').split(' ').filter(Boolean);
        const last = restWords[restWords.length - 1] ?? '';
        if (!suffix && SUFFIX.test(last)) { suffix = last; restWords.pop(); }
        return { surName: sur ?? '', givenName: restWords[0] ?? '', middleNames: restWords.slice(1), suffix };
    }
    const words = s.split(' ').filter(Boolean);
    if (words.length <= 1) return { surName: words[0] ?? '', givenName: '', middleNames: [], suffix };
    let start = words.length - 1;
    while (start > 1 && PARTICLE.test(words[start - 1] ?? '')) start--;
    return { surName: words.slice(start).join(' '), givenName: words[0] ?? '', middleNames: words.slice(1, start), suffix };
}

/** Renders a name in a shape like `surName, givenName middleInitial`. */
export function formatName(raw: string, format = DEFAULT_AUTHOR_FORMAT): string {
    const n = parseName(raw);
    const initials = n.middleNames.map(m => (/^\p{L}\.$/u.test(m) ? m : `${m.charAt(0)}.`)).join(' ');
    let out = format.replace(/\b(surName|givenName|middleName|middleInitial|suffix)\b/g, (w: string) => {
        switch (w) {
            case 'surName': return n.surName;
            case 'givenName': return n.givenName;
            case 'middleName': return n.middleNames.join(' ');
            case 'middleInitial': return initials;
            default: return n.suffix;
        }
    });
    if (n.suffix && !format.includes('suffix')) out = `${out.trim()} ${n.suffix}`;
    return out.replace(/\s{2,}/g, ' ').replace(/\s+,/g, ',').replace(/^[\s,]+|[\s,]+$/g, '');
}

// --- Rendering -----------------------------------------------------------

function text(v: unknown): string {
    if (typeof v === 'string') return v.trim();
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
    return '';
}

function authorList(fields: CitationFields): string[] {
    return (fields.authors ?? []).map(a => a.trim()).filter(Boolean);
}

/** One token's value; empty when the citation doesn't have it. */
function tokenValue(name: string, format: string | undefined, fields: CitationFields): string {
    switch (name) {
        case 'date': return formatDate(fields.date, format || DEFAULT_DATE_FORMAT);
        case 'authors':
        case 'author': {
            const list = authorList(fields);
            const pipe = format?.lastIndexOf('|') ?? -1;
            const shape = (pipe >= 0 ? format?.slice(0, pipe) : format) || DEFAULT_AUTHOR_FORMAT;
            const sep = pipe >= 0 ? format?.slice(pipe + 1) ?? DEFAULT_AUTHOR_SEPARATOR : DEFAULT_AUTHOR_SEPARATOR;
            const chosen = name === 'author' ? list.slice(0, 1) : list;
            return chosen.map(a => formatName(a, shape)).filter(Boolean).join(sep);
        }
        default: return text(fields[name]);
    }
}

const TOKEN = /\{([A-Za-z_][\w.-]*)(?::([^}]*))?\}/g;

/** Splits a template after each ". " that isn't inside a token. */
function sentences(template: string): string[] {
    const out: string[] = [];
    let depth = 0;
    let cur = '';
    for (let i = 0; i < template.length; i++) {
        const c = template[i] ?? '';
        cur += c;
        if (c === '{') depth++;
        else if (c === '}') depth = Math.max(0, depth - 1);
        else if (c === '.' && depth === 0 && /\s/.test(template[i + 1] ?? '')) {
            out.push(cur);
            cur = '';
        }
    }
    if (cur.trim()) out.push(cur);
    return out.map(s => s.trim()).filter(Boolean);
}

/**
 * Renders a citation (without the `[^hex]: ` prefix) from a template. Empty
 * sentences drop out; `[text]()` becomes `text`; `[](url)` becomes `url`.
 */
export function renderCitation(template: string, fields: CitationFields): string {
    const kept: string[] = [];
    for (const sentence of sentences(template.trim() || DEFAULT_CITATION_TEMPLATE)) {
        let tokens = 0;
        let filled = 0;
        const rendered = sentence.replace(TOKEN, (_m, name: string, format?: string) => {
            tokens++;
            const v = tokenValue(name, format, fields);
            if (v) filled++;
            return v;
        });
        if (tokens > 0 && filled === 0) continue;
        kept.push(rendered
            .replace(/\[([^\]]*)\]\(\s*\)/g, '$1')
            .replace(/\[\s*\]\(([^)]+)\)/g, '$1')
            .replace(/""|“”/g, ''));
    }
    return kept.join(' ')
        .replace(/([^.])\.\.(?!\.)/g, '$1.')
        .replace(/\s{2,}/g, ' ')
        .trim();
}

// --- Fields from a note --------------------------------------------------

function firstText(fm: Record<string, unknown>, keys: string[]): string | undefined {
    for (const k of keys) {
        const v = text(fm[k]);
        if (v) return v;
    }
    return undefined;
}

function names(v: unknown): string[] {
    const one = (x: unknown): string[] => {
        if (typeof x === 'string') return x.split(/\s*;\s*|\s+(?:and|&)\s+/).map(s => s.trim()).filter(Boolean);
        if (x && typeof x === 'object' && !Array.isArray(x)) {
            const r = x as Record<string, unknown>;
            // A sort form ("Pine, B. Joseph, II") says which part is the surname.
            const name = text(r['sort_as']) || text(r['name']);
            return name ? [name] : [];
        }
        return [];
    };
    return Array.isArray(v) ? v.flatMap(one) : one(v);
}

/**
 * A citation's fields from a note's frontmatter: a citation file, a canonical
 * source, or a source note like a book. Canonical keys win; older and
 * book-specific spellings fill in. Every other key stays reachable as `{key}`.
 */
export function citationFieldsFromFrontmatter(fm: Record<string, unknown>, fallbackTitle?: string): CitationFields {
    const authorKeys = ['authors', 'book_authors', 'author'];
    const authorKey = authorKeys.find(k => names(fm[k]).length > 0);
    return {
        ...fm,
        title: firstText(fm, ['title']) ?? fallbackTitle,
        subtitle: firstText(fm, ['subtitle']),
        url: firstText(fm, ['url', 'first_accessed_at_url', 'recently_accessed_at_url', 'google_books_url', 'goodreads_url', 'open_library_url', 'amazon_url']),
        authors: authorKey ? names(fm[authorKey]) : [],
        date: firstText(fm, ['date_published', 'date', 'year_first_published', 'published']),
        publisher: firstText(fm, ['publisher', 'source', 'site_name']),
        publisher_url: firstText(fm, ['publisher_url']),
    };
}
