import { type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const publicRoutes = [
    "/",
    "/founder",
    "/check",
    "/jump-in",
    "/quick-tester",
    "/audit",
    "/mind-reading-guide",
    "/reader-side",
    "/commercial",
    "/sitemap.xml",
    "/multirrupt-answers",
    "/contact-us",
    "/hidden-campaign",
    "/api/audit",
    "/api/jump-in",
    // A document is read transiently before Jump In asks the visitor to sign in.
    // The route only returns extracted text; it cannot run an analysis or retain a file.
    "/api/documents",
    "/api/acquisition",
    "/api/signals",
    "/api/stripe/conversion",
    "/api/sources/url",
  ];

  const isPublicRoute = publicRoutes.some((route) =>
    route === "/" ? pathname === "/" : pathname === route || pathname.startsWith(`${route}/`)
  );

  if (isPublicRoute) {
    // Public audit and acquisition pages must remain reachable before sign-in,
    // but an existing Supabase session still needs its cookies refreshed. If we
    // bypass the refresh here, a signed-in reader can start an audit and then
    // appear signed out when they reload to reopen the saved report.
    return await updateSession(request, { requireUser: false });
  }

  return await updateSession(request);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
