import { NextRequest, NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { SCHEDULE_ID } from "@/lib/automation-schedule";
import {
  authorizeYouTubeChannel,
  getYouTubeConfig,
  oauthCookieOptions,
  YOUTUBE_CHANNEL_KEY,
  YOUTUBE_OAUTH_COOKIE,
} from "@/lib/youtube";

export async function GET(request: NextRequest) {
  const config = getYouTubeConfig();
  if (!config) return Response.json({ error: "Google OAuth is not configured." }, { status: 503 });
  const { redirect } = config;

  function returnToStudio(status: "connected" | "denied" | "invalid" | "failed") {
    const target = new URL("/", redirect);
    target.searchParams.set("youtube", status);
    target.hash = "publishing";
    const response = NextResponse.redirect(target, 303);
    response.cookies.set(YOUTUBE_OAUTH_COOKIE, "", {
      ...oauthCookieOptions(target.protocol === "https:"),
      maxAge: 0,
    });
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
    return response;
  }

  const [expectedState, verifier] = request.cookies.get(YOUTUBE_OAUTH_COOKIE)?.value.split(".") ?? [];
  const { searchParams } = request.nextUrl;
  if (!expectedState || !verifier || expectedState !== searchParams.get("state")) return returnToStudio("invalid");
  if (searchParams.has("error")) return returnToStudio("denied");

  const code = searchParams.get("code");
  const prisma = getPrisma();
  if (!code || !prisma) return returnToStudio("failed");
  try {
    const credentials = await authorizeYouTubeChannel(code, verifier);
    await prisma.$transaction(async (transaction) => {
      const previous = await transaction.applicationSettings.findUnique({ where: { key: YOUTUBE_CHANNEL_KEY } });
      const channel = await transaction.youTubeChannel.upsert({
        where: { channelId: credentials.channelId },
        create: credentials,
        update: credentials,
      });
      await transaction.applicationSettings.upsert({
        where: { key: YOUTUBE_CHANNEL_KEY },
        create: { key: YOUTUBE_CHANNEL_KEY, value: channel.id },
        update: { value: channel.id },
      });
      if (previous?.value !== channel.id) {
        await transaction.automationSchedule.updateMany({
          where: { id: SCHEDULE_ID, enabled: true, paused: false },
          data: { paused: true },
        });
        if (typeof previous?.value === "string") {
          await transaction.youTubeChannel.updateMany({
            where: { id: previous.value },
            data: { accessToken: null, refreshToken: null, tokenExpiresAt: null },
          });
        }
      }
    });
    return returnToStudio("connected");
  } catch {
    return returnToStudio("failed");
  }
}
