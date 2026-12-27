import { highlightParts } from "./agenda-search";

export function Highlight({ text, query, exact }: { text: string; query: string; exact?: boolean }) {
  if (!query) return text;
  return highlightParts(text, query, exact).map((part, index) =>
    part.hit ? <mark key={index} className="rounded-sm bg-status-warning/25 text-foreground">{part.text}</mark> : part.text
  );
}
