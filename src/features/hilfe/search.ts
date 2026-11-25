/** 0.301 Suche in der Hilfe: unempfindlich gegen Groß/klein, Umlaute (ä = ae = a) und Tippfehler am Wortende. */
import { FAQ, FEATURES, SHORTCUTS, type HelpFaq, type HelpFeature, type HelpShortcut } from './registry';

export function norm(s: string): string {
  return s.toLowerCase()
    .replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u')
    .replace(/[^a-z0-9+?]+/g, ' ').trim();
}

const words = (q: string) => norm(q).split(' ').filter(Boolean);

/** Punkte für ein Suchwort in einem Text: Wortanfang zählt mehr als mitten im Wort */
function hit(w: string, text: string): number {
  if (!text) return 0;
  if (text === w) return 4;
  if (text.startsWith(w) || text.includes(` ${w}`)) return 3;
  if (text.includes(w)) return 2;
  // „glaesern“ findet auch „glaeserne“, „zaeune“ findet „zaun“ nicht – kurze Stämme: letzte Buchstaben weg
  if (w.length >= 5 && text.includes(w.slice(0, -1))) return 1;
  return 0;
}

/** Punkte eines Eintrags; 0 = passt nicht (jedes Wort muss irgendwo vorkommen) */
export function score(q: string, title: string, extra: string[], body = ''): number {
  const ws = words(q);
  if (!ws.length) return 1;
  const t = norm(title), x = extra.map(norm), b = norm(body);
  let sum = 0;
  for (const w of ws) {
    const s = Math.max(hit(w, t) * 3, ...x.map((e) => hit(w, e) * 2), hit(w, b));
    if (!s) return 0;
    sum += s;
  }
  return sum;
}

function rank<T>(list: T[], f: (x: T) => number): T[] {
  return list.map((x, i) => ({ x, s: f(x), i })).filter((r) => r.s > 0).sort((a, b) => b.s - a.s || a.i - b.i).map((r) => r.x);
}

export const searchFeatures = (q: string): HelpFeature[] =>
  rank(FEATURES, (f) => score(q, f.title, [...f.keywords, ...(f.keys ?? [])], `${f.text} ${f.steps.join(' ')}`));

export const searchShortcuts = (q: string): HelpShortcut[] =>
  rank(SHORTCUTS, (s) => score(q, s.what, s.keys, FEATURES.find((f) => f.id === s.feature)?.title ?? ''));

export const searchFaq = (q: string): HelpFaq[] =>
  rank(FAQ, (f) => score(q, f.q, f.keywords ?? [], f.steps.join(' ')));
