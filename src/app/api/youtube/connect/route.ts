import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { getYouTubeConfig, oauthCookieOptions, YOUTUBE_OAUTH_COOKIE, YOUTUBE_SCOPES } from "@/lib/youtube";

export async function POST(request: Request) {
  const config = getYouTubeConfig();
  if (!config) return Response.json({ error: "Google OAuth is not configured." }, { status: 503 });
  if (request.headers.get("origin") !== config.redirect.origin) {
    return Response.json({ error: "Open the studio at the configured Google redirect origin." }, { status: 403 });
  }

  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: YOUTUBE_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent select_account",
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  }).toString();
  const response = NextResponse.redirect(url, 303);
  response.cookies.set(YOUTUBE_OAUTH_COOKIE, `${state}.${verifier}`, {
    ...oauthCookieOptions(config.redirect.protocol === "https:"),
    maxAge: 600,
  });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
