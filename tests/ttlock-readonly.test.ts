import assert from "node:assert/strict";
import test from "node:test";
import { createReadonlyClient, READ_PATHS, TTLockReadError } from "../src/lib/ttlock/readonly";
import { API_ORIGIN, CASA_BOSQUE_PROPERTIES, MODULES } from "../src/lib/ttlock/config";
import { previewReservationAccess } from "../src/lib/ttlock/planner";

const outside = 37473398;
const inside = 37472930;
const clientId = "synthetic-client-not-a-secret";
const accessToken = "synthetic-token-not-a-secret";
const credentials = { clientId, accessToken };
const sensitive = {
  lockData: "SENTINEL", noKeyPwd: "SENTINEL", lockKey: "SENTINEL", adminPwd: "SENTINEL",
  aesKeyStr: "SENTINEL", accessToken: "SENTINEL", refresh_token: "SENTINEL",
  password: "SENTINEL", keyboardPwd: "SENTINEL", futureSecretField: "SENTINEL", errmsg: "SENTINEL",
};
function payloadClient(payload: unknown, status = 200) {
  return createReadonlyClient({ ...credentials, fetcher: async () => new Response(JSON.stringify(payload), { status }) });
}
function errorCode(code: string) {
  return (error: unknown) => {
    assert.ok(error instanceof TTLockReadError);
    assert.equal(error.code, code);
    assert.equal(String(error).includes("SENTINEL"), false);
    assert.equal(JSON.stringify(error).includes(accessToken), false);
    return true;
  };
}

test("POSTs only to EU with form credentials, date, no URL secrets and no redirects/cache", async () => {
  const client = createReadonlyClient({ ...credentials, now: () => 1796952000000,
    fetcher: async (input, init) => {
      assert.equal(input, API_ORIGIN + "/v3/lock/detail");
      assert.equal(init?.method, "POST");
      assert.equal(init?.redirect, "error");
      assert.equal(init?.cache, "no-store");
      assert.equal(new Headers(init?.headers).get("content-type"), "application/x-www-form-urlencoded");
      const form = new URLSearchParams(String(init?.body));
      assert.deepEqual(Object.fromEntries(form), { lockId: String(outside), clientId, accessToken, date: "1796952000000" });
      assert.ok(init?.signal instanceof AbortSignal);
      return new Response(JSON.stringify({ lockId: outside, ...sensitive }));
    } });
  assert.deepEqual(await client.lockDetail(outside), { lockId: outside });
});

test("there is no raw request/actuator/passcode API", () => {
  const client = payloadClient({});
  assert.deepEqual(Object.keys(client).sort(), ["gatewaysByLock", "listAuthorizedLocks", "lockDetail"]);
  assert.deepEqual(READ_PATHS, ["/v3/key/list", "/v3/lock/detail", "/v3/gateway/listByLock"]);
  assert.ok(Object.isFrozen(client));
});

for (const id of [0, 1, -1, NaN, "37473398", { clientId: "evil", accessToken: "evil" }]) {
  test("rejects out-of-scope lock without network: " + String(id), async () => {
    let calls = 0;
    const client = createReadonlyClient({ ...credentials, fetcher: async () => { calls++; throw Error("must not call"); } });
    await assert.rejects(client.lockDetail(id as number), errorCode("SCOPE"));
    await assert.rejects(client.gatewaysByLock(id as number), errorCode("SCOPE"));
    assert.equal(calls, 0);
  });
}

test("rejects blank credentials and invalid timeout without disclosure", () => {
  for (const options of [{ ...credentials, clientId: "" }, { ...credentials, accessToken: " " },
    { ...credentials, timeoutMs: 0 }, { ...credentials, timeoutMs: Infinity }]) {
    assert.throws(() => createReadonlyClient(options), errorCode("CONFIG"));
  }
});

test("positive lock projection excludes every raw and nested secret", async () => {
  const result = await payloadClient({ ...sensitive, lockId: outside, lockAlias: "Casa Bosque Afuera",
    keyboardPwdVersion: 4, electricQuantity: 90, timezoneRawOffset: -10800000 }).lockDetail(outside);
  assert.deepEqual(result, { lockId: outside, lockAlias: "Casa Bosque Afuera",
    keyboardPwdVersion: 4, electricQuantity: 90, timezoneRawOffset: -10800000 });
  assert.equal(JSON.stringify(result).includes("SENTINEL"), false);
});

test("safe field cannot smuggle a nested object", async () => {
  await assert.rejects(payloadClient({ lockId: outside, lockAlias: { accessToken: "SENTINEL" } }).lockDetail(outside), errorCode("RESPONSE"));
});

test("detail must belong to requested lock", async () => {
  await assert.rejects(payloadClient({ lockId: inside }).lockDetail(outside), errorCode("RESPONSE"));
});

test("API success may omit errcode or include zero", async () => {
  for (const value of [{ lockId: outside }, { lockId: outside, errcode: 0 }])
    assert.equal((await payloadClient(value).lockDetail(outside)).lockId, outside);
});

test("HTTP 200 with nonzero errcode is a redacted failure", async () => {
  await assert.rejects(payloadClient({ errcode: -1003, errmsg: "SENTINEL" }).lockDetail(outside), error => {
    assert.ok(errorCode("API")(error));
    assert.equal((error as TTLockReadError).providerCode, -1003);
    return true;
  });
});

for (const payload of [null, [], { errcode: "SENTINEL" }, { errcode: false }, {}]) {
  test("rejects malformed detail response " + JSON.stringify(payload), async () => {
    await assert.rejects(payloadClient(payload).lockDetail(outside), errorCode("RESPONSE"));
  });
}

test("HTTP error never exposes provider body", async () => {
  await assert.rejects(payloadClient({ ...sensitive }, 403).lockDetail(outside), errorCode("HTTP"));
});

test("malformed JSON and transport errors are redacted", async () => {
  const malformed = createReadonlyClient({ ...credentials, fetcher: async () => new Response("SENTINEL") });
  await assert.rejects(malformed.lockDetail(outside), errorCode("RESPONSE"));
  const failed = createReadonlyClient({ ...credentials, fetcher: async () => { throw Error("SENTINEL " + accessToken); } });
  await assert.rejects(failed.lockDetail(outside), errorCode("NETWORK"));
});

test("timeout bounds an unresponsive fetch even when mock ignores abort", async () => {
  let signal: AbortSignal | null | undefined;
  const client = createReadonlyClient({ ...credentials, timeoutMs: 10, fetcher: async (_url, init) => {
    signal = init?.signal;
    return new Promise<Response>(() => {});
  } });
  await assert.rejects(client.lockDetail(outside), errorCode("TIMEOUT"));
  assert.equal(signal?.aborted, true);
});

test("timeout also bounds body decoding", async () => {
  const client = createReadonlyClient({ ...credentials, timeoutMs: 10, fetcher: async () => ({
    status: 200, json: () => new Promise(() => {}),
  }) as unknown as Response });
  await assert.rejects(client.lockDetail(outside), errorCode("TIMEOUT"));
});

test("gateways project metadata, not connectivity or raw response", async () => {
  const result = await payloadClient({ list: [{ gatewayId: 42, rssi: -70, rssiUpdateDate: 1796952000000, ...sensitive }], ...sensitive }).gatewaysByLock(outside);
  assert.deepEqual(result, { lockId: outside, count: 1,
    gateways: [{ gatewayId: 42, rssi: -70, rssiUpdateDate: 1796952000000 }], physicalConnectivityVerified: false });
});

test("zero gateways is a valid read, not evidence of an online lock", async () => {
  const result = await payloadClient({ list: [] }).gatewaysByLock(inside);
  assert.equal(result.count, 0);
  assert.equal(result.physicalConnectivityVerified, false);
});

test("invalid gateway rows fail closed", async () => {
  for (const list of [null, [null], [{}], [{ gatewayId: "bad" }]]) {
    await assert.rejects(payloadClient({ list }).gatewaysByLock(outside), errorCode("RESPONSE"));
  }
});

test("key list supports authorized-admin keys and filters unrelated locks", async () => {
  const result = await payloadClient({ total: 3, pageNo: 1, list: [
    { lockId: inside, userType: 110302, keyRight: 1, keyStatus: "110401", ...sensitive },
    { lockId: outside, lockAlias: "Afuera", ...sensitive }, { lockId: 12345, ...sensitive },
  ] }).listAuthorizedLocks();
  assert.equal(result.locks.length, 2);
  assert.equal(result.physicalConnectivityVerified, false);
  assert.equal(JSON.stringify(result).includes("SENTINEL"), false);
  assert.equal(result.locks[0].userType, 110302);
});

test("key list paginates rather than silently ignoring a later module", async () => {
  const pages: number[] = [];
  const client = createReadonlyClient({ ...credentials, fetcher: async (_url, init) => {
    const form = new URLSearchParams(String(init?.body));
    const page = Number(form.get("pageNo")); pages.push(page);
    assert.equal(form.get("pageSize"), "100");
    const list = page === 1 ? [{ lockId: outside }, ...Array.from({ length: 99 }, (_, i) => ({ lockId: i + 1 }))]
      : [{ lockId: inside }];
    return new Response(JSON.stringify({ total: 101, pageNo: page, list }));
  } });
  const result = await client.listAuthorizedLocks();
  assert.deepEqual(pages, [1, 2]);
  assert.deepEqual(result.locks.map(row => row.lockId), [outside, inside]);
});

test("incomplete pagination returns no partial success", async () => {
  await assert.rejects(payloadClient({ total: 2, list: [] }).listAuthorizedLocks(), errorCode("PAGINATION"));
});

test("duplicate mapped lock is rejected rather than overwritten", async () => {
  await assert.rejects(payloadClient({ total: 2, list: [{ lockId: outside }, { lockId: outside }] }).listAuthorizedLocks(), errorCode("PAGINATION"));
});

const row = {
  id: "11111111-1111-4111-8111-111111111111",
  property_id: Object.keys(CASA_BOSQUE_PROPERTIES)[0],
  check_in: "2026-12-20", check_out: "2026-12-23", status: "confirmed", source: "airbnb",
};
const schedule = { checkIn: "15:00", checkOut: "11:00" }; // synthetic test policy, NOT approved live hours

test("real snake_case reservation contract previews both shared modules", () => {
  const result = previewReservationAccess(row, schedule);
  assert.equal(result.eligible, true);
  if (!result.eligible) return;
  assert.deepEqual(result.modules.map(item => item.lockId), [outside, inside]);
  assert.equal(result.startAt, "2026-12-20T18:00:00.000Z");
  assert.equal(result.endAtExclusive, "2026-12-23T14:00:00.000Z");
  assert.equal(result.timeZone, "America/Montevideo");
  assert.equal(result.mode, "preview_only");
  assert.equal(result.readyForGuest, false);
  assert.equal(result.modules.every(item => item.state === "not_programmed"), true);
  assert.deepEqual(result.capabilities, { unlock: false, generatePin: false, writePin: false, sendGuestMessage: false });
  assert.equal("pin" in result, false);
});

test("all four properties use the common entrance, not individual house locks", () => {
  assert.equal(Object.keys(CASA_BOSQUE_PROPERTIES).length, 4);
  for (const property_id of Object.keys(CASA_BOSQUE_PROPERTIES))
    assert.equal(previewReservationAccess({ ...row, property_id }, schedule).eligible, true);
  assert.deepEqual(MODULES.map(item => item.lockId), [outside, inside]);
});

test("per-reservation verified times override an explicit fallback policy", () => {
  const result = previewReservationAccess({ ...row, check_in_time: "16:30", check_out_time: "10:15" }, schedule);
  assert.ok(result.eligible);
  if (result.eligible) {
    assert.equal(result.startAt, "2026-12-20T19:30:00.000Z");
    assert.equal(result.endAtExclusive, "2026-12-23T13:15:00.000Z");
  }
});

test("missing schedule fails closed, never inventing check-in/check-out hours", () => {
  const result = previewReservationAccess(row);
  assert.equal(result.eligible, false);
  assert.equal(result.readyForGuest, false);
});

for (const patch of [
  { status: "cancelled" }, { status: "pending" }, { status: "" }, { status: undefined },
  { source: "owner" }, { source: "ical" }, { source: undefined }, { kind: "block" },
  { property_id: "22222222-2222-4222-8222-222222222222" }, { property_id: "constructor" },
  { check_in: "2026-02-30" }, { check_in: "2026-13-01" }, { check_in: "" },
  { check_in: "2026-12-20T15:00:00Z" }, { check_out: row.check_in }, { check_out: "2026-12-19" },
  { check_in_time: "24:00" }, { check_in_time: " 15:00" }, { check_in_time: "" },
  { id: "" }, { id: undefined },
]) {
  test("planner rejects invalid/excluded row " + JSON.stringify(patch), () => {
    assert.equal(previewReservationAccess({ ...row, ...patch }, schedule).eligible, false);
  });
}

test("raw owner/calendar block records cannot masquerade as a DB reservation", () => {
  assert.equal(previewReservationAccess({ id: row.id, property_id: row.property_id,
    start_date: row.check_in, end_date: row.check_out, kind: "block" }, schedule).eligible, false);
});

test("altered reservations produce a new deterministic preview when dates change", () => {
  const a = previewReservationAccess(row, schedule);
  assert.deepEqual(a, previewReservationAccess(row, schedule));
  const b = previewReservationAccess({ ...row, status: "altered", check_out: "2026-12-24" }, schedule);
  assert.ok(a.eligible && b.eligible);
  if (a.eligible && b.eligible) assert.notEqual(a.previewId, b.previewId);
});

test("distinct reservations cannot collapse to the same preview", () => {
  const a = previewReservationAccess(row, schedule);
  const b = previewReservationAccess({ ...row, id: "33333333-3333-4333-8333-333333333333" }, schedule);
  if (a.eligible && b.eligible) assert.notEqual(a.previewId, b.previewId);
  else assert.fail("expected eligible simulations");
});

test("preview never includes guest PII or arbitrary source fields", () => {
  assert.equal(JSON.stringify(previewReservationAccess({ ...row, guest_name: "SENTINEL",
    guest_phone: "SENTINEL", notes: "SENTINEL", ...sensitive }, schedule)).includes("SENTINEL"), false);
});
