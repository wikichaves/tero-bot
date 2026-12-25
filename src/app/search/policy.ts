import type { UserRole } from "@/lib/types";

export type Hit = {
  title: string;
  href: string;
  group: string;
  detail?: string;
};

export function permissions(role: UserRole) {
  const admin = role === "admin";
  const manager = admin || role === "gestor";
  return {
    admin,
    manager,
    tasks: manager || role === "mantenimiento",
    calendar: manager || role === "agency",
  };
}

export function normalize(text: string) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

// Only letters, numbers and spaces may enter PostgREST filter expressions.
export function searchTerm(value: unknown) {
  if (typeof value !== "string" || value.length > 80) return "";
  const term = value.replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return term.length >= 2 ? term : "";
}
