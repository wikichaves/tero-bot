import { tuyaFetch } from "../src/lib/tuya/client";
import { Client } from "pg";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { setTimeout as pause } from "node:timers/promises";
import {
  type Page,
  type Profile,
  profileFor,
  report,
  save,
} from "./breaker-report";
import { z } from "zod";

const options = z.object({
  from: z.string().datetime({ offset: true }),
  to: z.string().datetime({ offset: true }),
  devices: z
    .array(
      z.object({
        property: z.string().min(1),
        alias: z.string().regex(/^[\p{L}\d][\p{L}\d -]{0,48}$/u),
        phaseVerified: z.boolean().default(false),
      }),
    )
    .min(1)
    .max(12),
});
type State = { profile: Profile; pages: Page[] };
type ResponsePage = {
  logs: { code: string; value: string; event_time: number }[];
  has_next: boolean;
  current_row_key?: string;
  next_row_key?: string;
};

async function main() {
  const cfg = options.parse(JSON.parse(readFileSync(process.argv[2], "utf8")));
  const from = Date.parse(cfg.from),
    to = Date.parse(cfg.to);
  if (
    to <= from ||
    to > Date.now() ||
    to - from > 86400000 ||
    new Set(cfg.devices.map((d) => d.alias)).size !== cfg.devices.length
  )
    throw Error();
  const dir = resolve(process.argv[3]);
  if (
    dir.startsWith(process.cwd() + "/") ||
    dir === process.cwd() ||
    !process.env.DATABASE_URL
  )
    throw Error();
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const rows = await db
    .query<{ name: string; tuya_device_id: string }>(
      `select trim(p.name) as name,d.tuya_device_id from property_devices d join properties p on p.id=d.property_id where d.device_kind='breaker' and trim(p.name)=any($1::text[])`,
      [cfg.devices.map((d) => d.property)],
    )
    .finally(() => db.end());
  let calls = 0;
  const reports = [];
  const hash = createHash("sha256")
    .update(JSON.stringify(cfg))
    .digest("hex")
    .slice(0, 16);
  const folder = join(dir, hash);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  for (const device of cfg.devices) {
    const matches = rows.rows.filter((r) => r.name === device.property);
    if (matches.length !== 1 || !matches[0].tuya_device_id) throw Error();
    const id = matches[0].tuya_device_id;
    const file = join(
      folder,
      "." +
        createHash("sha256")
          .update(id + device.alias)
          .digest("hex"),
    );
    async function get<T>(
      path: string,
      query: Record<string, string | number> = {},
    ): Promise<T> {
      for (let attempt = 0; attempt < 4; attempt++) {
        if (++calls > 200) throw Error();
        await pause(2200 * 4 ** attempt);
        try {
          return await tuyaFetch<T>(
            "GET",
            "/v1.0/devices/" + encodeURIComponent(id) + path,
            { query },
          );
        } catch {
          console.warn({ device: device.alias, calls, attempt });
        }
      }
      throw Error();
    }
    const state: State = existsSync(file)
      ? JSON.parse(readFileSync(file, "utf8"))
      : {
          profile: profileFor(
            device.alias,
            device.phaseVerified,
            {
              ...(await get<{
                model: string;
                product_name: string;
                online: boolean;
              }>("")),
              at: Date.now(),
            },
            (
              await get<{ status: Parameters<typeof profileFor>[3] }>(
                "/specifications",
              )
            ).status,
          ),
          pages: [],
        };
    while (state.pages.at(-1)?.next !== null) {
      const key = state.pages.at(-1)?.next;
      const result = await get<ResponsePage>("/logs", {
        start_time: from,
        end_time: to,
        type: 7,
        size: 100,
        ...(key ? { start_row_key: key } : {}),
      });
      const next = result.next_row_key || result.current_row_key;
      if (
        typeof result.has_next !== "boolean" ||
        (result.has_next && (!next || state.pages.some((p) => p.next === next)))
      )
        throw Error();
      state.pages.push({
        received: Date.now(),
        next: result.has_next ? next! : null,
        rows: result.logs.map((l) => [l.event_time, l.code, l.value]),
      });
      writeFileSync(file + ".tmp", JSON.stringify(state), { mode: 0o600 });
      renameSync(file + ".tmp", file);
    }
    const r = report(state.profile, state.pages, from, to);
    reports.push(r);
    console.log({
      device: device.alias,
      calls,
      pages: r.pages,
      events: r.events.length,
      excluded: r.excluded,
      gaps: r.phaseAGapsOver20s.length,
    });
  }
  save(folder, reports);
  console.log(folder);
}
main().catch(() => {
  console.error(
    "Capture stopped. Check configuration, quota and connection. Completed pages retained.",
  );
  process.exitCode = 1;
});
