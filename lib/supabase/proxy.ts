import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isValidResumeTarget } from "@/lib/gravitas-workspace";

export async function updateSession(
  request: NextRequest,
  { requireUser = true }: { requireUser?: boolean } = {},
) {
  let supabaseResponse = NextResponse.next({
    request,
  });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );

          supabaseResponse = NextResponse.next({
            request,
          });

          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Public audit routes may need the authenticated identity in the same
  // request. Carry only the verified user ID internally; strip any incoming
  // value first so a browser can never nominate an account for itself.
  const forwardedHeaders = new Headers(request.headers);
  forwardedHeaders.delete("x-mr-authenticated-user-id");
  if (user?.id) forwardedHeaders.set("x-mr-authenticated-user-id", user.id);
  const forwardedResponse = NextResponse.next({
    request: { headers: forwardedHeaders },
  });
  supabaseResponse.cookies.getAll().forEach(({ name, value, ...options }) =>
    forwardedResponse.cookies.set(name, value, options),
  );
  supabaseResponse = forwardedResponse;

  const pathname = request.nextUrl.pathname;
  const isLoginPage = pathname === "/login";
  const isAuthRoute = pathname.startsWith("/auth");
  const isStripeWebhook = pathname === "/api/stripe/webhook";

  if (
    requireUser &&
    !user &&
    !isLoginPage &&
    !isAuthRoute &&
    !isStripeWebhook
  ) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  if (user && isLoginPage) {
    const requestedTarget = request.nextUrl.searchParams.get("next");
    // A person who is already signed in may arrive here from an audit report
    // recovery link. Preserve that safe destination instead of silently
    // sending them to the editor root (which can begin a new Jump In flow).
    return NextResponse.redirect(
      new URL(
        isValidResumeTarget(requestedTarget) ? requestedTarget : "/",
        request.url,
      ),
    );
  }

  return supabaseResponse;
}
