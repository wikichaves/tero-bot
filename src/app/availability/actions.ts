"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { syncAirbnb } from "@/lib/airbnb/sync";
import { syncSucceeded } from "./sync-summary";
import { syncTargets } from "./sync-targets";

export async function syncAvailability(selected: string | null) {
  await requireRole(["admin", "gestor"]);
  const id = z.string().uuid().nullable().parse(selected);
  const targets = await syncTargets(id);
  if (!targets.length) return { ok: false };
  const results = await Promise.allSettled(targets.map(p => syncAirbnb(p.id, p.airbnb_ical_url, true)));
  refresh();
  return { ok: syncSucceeded(results) };
}
