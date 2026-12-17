import test from "node:test";
import assert from "node:assert/strict";
import { NextResponse } from "next/server";
import { sessionDestination, sessionRedirect } from "../src/lib/supabase/session-navigation";

test("anonymous landing, callback and recovery stay public; siblings do not", () => {
  for (const path of ["/", "/login", "/login/", "/auth/callback", "/auth/reset-password"]) {
    assert.equal(sessionDestination(path, false), null);
  }
  for (const path of ["/dashboard", "/login-settings", "/authors", "/admin/users"]) {
    assert.equal(sessionDestination(path, false), "/login");
    assert.equal(sessionDestination(path, true), null);
  }
  assert.equal(sessionDestination("/login", true), "/dashboard");
});

test("redirects preserve cookie updates without forwarding route parameters", () => {
  const source = NextResponse.next();
  source.cookies.set("session", "fresh", { httpOnly: true, secure: true, path: "/" });
  source.cookies.delete("stale");
  const result = sessionRedirect("https://example.org/login?test=1", "/dashboard", source);
  assert.equal(result.headers.get("location"), "https://example.org/dashboard");
  assert.equal(result.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(result.cookies.getAll(), source.cookies.getAll());
});
