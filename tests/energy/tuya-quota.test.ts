import test from "node:test";
import assert from "node:assert/strict";
import { quotaAlert, isTuyaQuota } from "../../src/lib/util/tuya-quota";
test("share only explicit IoT Core quota errors from the two breaker jobs", () => {
  const message = "IoT Core trial quota is exhausted.";
  assert.ok(isTuyaQuota(new Error(message)));
  for (const name of ["power-outage", "breaker-archive"]) {
    assert.ok(
      quotaAlert(name, "HTTP 503: " + JSON.stringify({ error: message })),
    );
    assert.equal(
      quotaAlert(name, "Breaker monitoring incomplete: 6 devices"),
      false,
    );
    assert.equal(quotaAlert(name, 'HTTP 503: {"failed":6}'), false);
  }
  assert.equal(quotaAlert("sync", message), false);
});
