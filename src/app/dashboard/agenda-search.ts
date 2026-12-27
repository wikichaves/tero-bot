const normalize = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
const words = (s: string): string[] => s.match(/\p{L}+|\d+/gu) ?? [];

// Restricted Damerau-Levenshtein, including adjacent swapped letters.
function closeWord(a: string, b: string) {
  const limit = a.length >= 7 ? 2 : 1;
  if (a.length < 4 || Math.abs(a.length - b.length) > limit) return false;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  let older = previous;
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(previous[j] + 1, row[j-1] + 1, previous[j-1] + Number(a[i-1] !== b[j-1]));
      if (i > 1 && j > 1 && a[i-1] === b[j-2] && a[i-2] === b[j-1])
        row[j] = Math.min(row[j], older[j-2] + 1);
    }
    older = previous;
    previous = row;
    if (Math.min(...row) > limit) return false;
  }
  return previous[b.length] <= limit;
}

const calendars = ["es", "en"].map(locale =>
  new Intl.DateTimeFormat(locale, { weekday: "long", month: "long", timeZone: "UTC" })
);

// Avoid fuzzy matches between distinct valid dates such as junio and julio.
const calendarNames = new Set(
  ["es", "en"].flatMap(locale => (["month", "weekday"] as const).flatMap(part => {
    const formatter = new Intl.DateTimeFormat(locale, { [part]: "long", timeZone: "UTC" });
    return Array.from({ length: 12 }, (_, i) =>
      normalize(formatter.format(Date.UTC(2026, part === "month" ? i : 0, i + 1))));
  }))
);

export function agendaSearch(query: string, today: string) {
  const dates: string[] = [];
  const houses: string[] = [];
  const input = normalize(query).replace(/\bpasado manana\b/g, "pasadomanana")
    .replace(/\bcheck[ -](in|out)\b/g, "check$1")
    .replace(/\bcasa\s*(?:bosque\s*)?(\d+)\b/g, (_, number) => {
      houses.push(number);
      return "casa ";
    })
    .replace(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/g, "$3/$2/$1")
    .replace(/\b(\d{1,2})[-/.](\d{1,2})(?:[-/.](\d{4}|\d{2}))?\b/g,
      (_, day, month, year) => {
        dates.push([year?.length === 2 ? "20" + year : year, month.padStart(2,"0"), day.padStart(2,"0")].filter(Boolean).join("-"));
        return " ";
      });
  const terms = words(input).filter(w => !["de","del","el","la"].includes(w));
  return (date: string, property: string, fields: (string | null | undefined)[], notes?: string | null) => {
    if (!houses.every(n => words(normalize(property)).includes(n))) return false;
    if (!dates.every(d => date.endsWith(d))) return false;
    if (!terms.length) return true;
    const instant = new Date(date);
    const relative = ["hoy today", "manana tomorrow", "pasadomanana"][(+instant - Date.parse(today)) / 86400000];
    const calendar = calendars.flatMap(f => f.formatToParts(instant)
      .filter(p => p.type === "month" || p.type === "weekday").map(p => normalize(p.value)));
    const tokens = words(normalize([property, ...fields].join(" ")));
    const noteWords = words(normalize(notes ?? ""));
    const relativeWords = words(relative ?? "");
    const hasMonth = terms.some(t => t.length >= 3 && calendar.some(m => m.startsWith(t) || closeWord(t,m)));
    return terms.every(term => {
      if (["hoy", "today", "manana", "tomorrow", "pasadomanana"].includes(term)) return relativeWords.includes(term);
      if (/^\d+$/.test(term)) {
        if (term.length === 4) return term === date.slice(0, 4);
        return Number(term) === Number(date.slice(-2)) || (!hasMonth && tokens.includes(term));
      }
      if (noteWords.some(w => w.includes(term))) return true;
      if (calendarNames.has(term)) return calendar.includes(term) || tokens.includes(term);
      return calendar.some(w => w.startsWith(term) || closeWord(term,w)) ||
        tokens.some(w => w.includes(term) || closeWord(term,w));
    });
  };
}

export function highlightParts(text: string, query: string, exact = false) {
  const terms = words(normalize(query)).filter(w => !["de", "del", "el", "la"].includes(w));
  const parts: { text: string; hit: boolean }[] = [];
  let start = 0;
  for (const match of text.matchAll(/[\p{L}\p{M}]+|\d+/gu)) {
    const token = normalize(match[0]);
    const spans: [number, number][] = [];
    for (const term of terms) {
      if (/^\d/.test(term)) {
        if (Number(term) === Number(token)) spans.push([0, token.length]);
        continue;
      }
      for (let i = token.indexOf(term); i >= 0; i = token.indexOf(term, i + term.length))
        spans.push([i, i + term.length]);
    }
    if (!exact && !spans.length && terms.some(t => closeWord(t, token)))
      spans.push([0, token.length]);
    for (const [from, to] of spans.sort((a, b) => a[0] - b[0])) {
      const left = Math.max(start, match.index + from);
      const right = match.index + to;
      if (right <= left) continue;
      if (left > start) parts.push({ text: text.slice(start, left), hit: false });
      parts.push({ text: text.slice(left, right), hit: true });
      start = right;
    }
  }
  if (start < text.length) parts.push({ text: text.slice(start), hit: false });
  return parts;
}
