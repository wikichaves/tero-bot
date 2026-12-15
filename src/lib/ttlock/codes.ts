import { z } from "zod";
import { API_ORIGIN, isCasaBosqueLock } from "./config";

const id = z.number().int().positive();
const record = z.object({
  keyboardPwdId: id,
  lockId: id.optional(),
  keyboardPwdName: z.string().nullish(),
  keyboardPwd: z.string().nullish(),
  keyboardPwdType: z.number().int(),
  startDate: z.number().nullish(),
  endDate: z.number().nullish(),
  status: z.number().nullish(),
});
export type Code = z.infer<typeof record>;
export const digits = z.string().regex(/^\d{4,9}$/);
export function summary({ keyboardPwd: pin, ...row }: Code) {
  const title = row.keyboardPwdName?.replace(/\d{4,}/g, "••••");
  return {
    ...row,
    keyboardPwdName: title,
    readable: digits.safeParse(pin).success,
  };
}

export function gateCodes(lockId: number, send = fetch) {
  if (typeof window !== "undefined" || !isCasaBosqueLock(lockId))
    throw Error("scope");
  const clientId = process.env.TTLOCK_CLIENT_ID;
  const accessToken = process.env.TTLOCK_ACCESS_TOKEN;
  if (!clientId || !accessToken) throw Error("config");
  async function post(path: string, fields: Record<string, string>) {
    const body = new URLSearchParams({
      ...fields,
      lockId: String(lockId),
      clientId: clientId!,
      accessToken: accessToken!,
      date: String(Date.now()),
    });
    const response = await send(API_ORIGIN + "/v3/" + path, {
      method: "POST",
      body,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw Error("http");
    const result = await response.json();
    if (result?.errcode !== undefined && result.errcode !== 0)
      throw Error("provider");
    return result;
  }
  return {
    async list() {
      const codes: Code[] = [];
      const ids = new Set<number>();
      let count: number | undefined;
      for (let page = 1; page <= 100; page++) {
        const data = z
          .object({
            total: z.number().int().nonnegative(),
            list: z.array(record).max(100),
          })
          .parse(
            await post("lock/listKeyboardPwd", {
              pageNo: String(page),
              pageSize: "100",
            }),
          );
        count ??= data.total;
        if (data.total !== count) throw Error("changed");
        for (const item of data.list) {
          if (
            ids.has(item.keyboardPwdId) ||
            (item.lockId !== undefined && item.lockId !== lockId)
          )
            throw Error("scope");
          ids.add(item.keyboardPwdId);
          codes.push(item);
        }
        if (codes.length === count) return codes;
        if (!data.list.length || codes.length > count) break;
      }
      throw Error("incomplete");
    },
    async create(
      name: string,
      pin: string,
      range?: { start: number; end: number },
    ) {
      const fields: Record<string, string> = {
        keyboardPwdName: name,
        keyboardPwd: digits.parse(pin),
        addType: "2",
        keyboardPwdType: range ? "3" : "2",
      };
      if (range) {
        fields.startDate = String(range.start);
        fields.endDate = String(range.end);
      }
      return id.parse((await post("keyboardPwd/add", fields)).keyboardPwdId);
    },
    async change(code: number, pin: string) {
      z.object({ errcode: z.literal(0) }).parse(
        await post("keyboardPwd/change", {
          changeType: "2",
          keyboardPwdId: String(id.parse(code)),
          newKeyboardPwd: digits.parse(pin),
        }),
      );
    },
    async remove(code: number) {
      z.object({ errcode: z.literal(0) }).parse(
        await post("keyboardPwd/delete", {
          deleteType: "2",
          keyboardPwdId: String(id.parse(code)),
        }),
      );
    },
  };
}
