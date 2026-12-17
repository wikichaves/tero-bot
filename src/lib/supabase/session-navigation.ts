import { NextResponse } from "next/server";

export function sessionDestination(pathname: string, signedIn: boolean) {
  if (signedIn) return pathname === "/login" ? "/dashboard" : null;
  if (pathname === "/" || pathname === "/login" || pathname === "/login/" ||
      pathname === "/auth" || pathname.startsWith("/auth/")) return null;
  return "/login";
}

// A redirect replaces NextResponse.next(). Keep refreshed/cleared auth
// cookies, but not middleware headers or the previous route's query string.
export function sessionRedirect(
  requestUrl: string,
  destination: "/login" | "/dashboard",
  response: NextResponse,
) {
  const redirect = NextResponse.redirect(new URL(destination, requestUrl));
  for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
  redirect.headers.set("Cache-Control", "private, no-store");
  return redirect;
}
