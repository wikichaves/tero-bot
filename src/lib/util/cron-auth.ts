import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

/** Return a 401 response unless the request carries the configured cron secret. */
export function requireCronSecret(request: Request, error: "Unauthorized" | "unauthorized" = "Unauthorized"): Response | null {
  const secret = process.env.CRON_SECRET;
  const authorization = request.headers.get("authorization");
  const expected = secret ? `Bearer ${secret}` : "";

  if (!secret || !authorization || !constantTimeEqual(authorization, expected)) {
    return NextResponse.json({ error }, { status: 401 });
  }
  return null;
}

function constantTimeEqual(value: string, expected: string): boolean {
  const actualBytes = Buffer.from(value);
  const expectedBytes = Buffer.from(expected);
  if (actualBytes.length !== expectedBytes.length) return false;
  return timingSafeEqual(actualBytes, expectedBytes);
}
