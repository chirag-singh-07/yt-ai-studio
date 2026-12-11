import {
  ADMIN_SESSION_COOKIE,
  ADMIN_SESSION_MAX_AGE_SECONDS,
  createAdminSessionToken,
  isAdminAuthConfigured,
  verifyAdminCredentials,
} from "@/lib/admin-auth";

export async function POST(request: Request) {
  if (!isAdminAuthConfigured()) {
    return Response.json(
      { error: "Admin login is not configured. Set APP_ADMIN_EMAIL, APP_ADMIN_PASSWORD, and SESSION_SECRET." },
      { status: 503 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return Response.json({ error: "Email and password are required." }, { status: 400 });
  }

  const credentials = body as { email?: unknown; password?: unknown };
  if (typeof credentials.email !== "string" || typeof credentials.password !== "string") {
    return Response.json({ error: "Email and password are required." }, { status: 400 });
  }

  if (!verifyAdminCredentials(credentials.email, credentials.password)) {
    return Response.json({ error: "The email or password is incorrect." }, { status: 401 });
  }

  const token = createAdminSessionToken();
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return Response.json(
    { authenticated: true },
    {
      headers: {
        "Cache-Control": "no-store",
        "Set-Cookie": `${ADMIN_SESSION_COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${ADMIN_SESSION_MAX_AGE_SECONDS}${secure}`,
      },
    },
  );
}
