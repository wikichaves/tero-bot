// Return only fixed translation keys. Never forward fragments of private notes.
export function staffBeds(note: string | null) {
  const text = (note ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  if (/\b(no|sin|excepto|quizas|tal vez|not|don't)\b|[?¿]/.test(text)) return "confirm";
  const separate = /\b(separar (en |las )?(dos |2 )?camas|camas separadas|separate beds|twin beds)\b/.test(text);
  const together = /\b((unir|juntar) (las )?(dos |2 )?camas|camas (juntas|unidas)|beds together)\b/.test(text);
  if (separate === together) return "confirm";
  const second = /\b(segundo|segudo|2do) (cuarto|dormitorio)\b/.test(text);
  if (separate) return second ? "secondSeparate" : "separate";
  return second ? "secondTogether" : "together";
}
