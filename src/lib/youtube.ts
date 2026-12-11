import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { Prisma, PrismaClient, YouTubeChannel } from "@prisma/client";
import { z } from "zod";

export const YOUTUBE_CHANNEL_KEY = "active-youtube-channel";
export const YOUTUBE_OAUTH_COOKIE = "shorts_youtube_oauth";
export const YOUTUBE_CALLBACK_PATH = "/api/youtube/callback";
export const YOUTUBE_SCOPES = [
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.readonly",
];

const uploadEndpoint = "https://www.googleapis.com/upload/youtube/v3/videos";
const uploadHosts = new Set(["www.googleapis.com", "youtube.googleapis.com"]);
const chunkSize = 8 * 1024 * 1024;
const tokenSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  expires_in: z.number().int().positive(),
  scope: z.string().optional(),
});
const channelSchema = z.object({
  items: z.array(z.object({
    id: z.string().min(1),
    snippet: z.object({ title: z.string().min(1) }),
  })),
});
const uploadedVideoSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
  status: z.object({ privacyStatus: z.enum(["private", "unlisted", "public"]) }).optional(),
});

export class YouTubeError extends Error {
  constructor(message: string, public readonly retryable = false) {
    super(message);
  }
}

export function getYouTubeConfig() {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const redirectUri = process.env.GOOGLE_REDIRECT_URI?.trim();
  if (!clientId || !clientSecret || !redirectUri || !process.env.SESSION_SECRET?.trim()) return null;

  let redirect: URL;
  try {
    redirect = new URL(redirectUri);
  } catch {
    return null;
  }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(redirect.hostname);
  if ((redirect.protocol !== "https:" && !(redirect.protocol === "http:" && loopback))
    || redirect.pathname !== YOUTUBE_CALLBACK_PATH || redirect.search || redirect.hash
    || redirect.username || redirect.password) return null;
  return { clientId, clientSecret, redirectUri, redirect };
}

export function oauthCookieOptions(secure: boolean) {
  return { httpOnly: true, secure, sameSite: "lax" as const, path: "/api/youtube" };
}

function encryptionKey() {
  const secret = process.env.SESSION_SECRET?.trim();
  if (!secret) throw new YouTubeError("Set SESSION_SECRET and reconnect YouTube.");
  return createHash("sha256").update("yt-ai-studio:youtube:v1\0").update(secret).digest();
}

export function sealYouTubeValue(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString("base64url")).join(".");
}

export function openYouTubeValue(value: string) {
  try {
    const parts = value.split(".");
    if (parts.length !== 3) throw new Error("Invalid encrypted data.");
    const [iv, tag, encrypted] = parts.map((part) => Buffer.from(part, "base64url"));
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
  } catch {
    throw new YouTubeError("Saved YouTube credentials could not be opened. Reconnect YouTube.");
  }
}

async function googleRequest(url: string | URL, options: RequestInit) {
  try {
    return await fetch(url, { ...options, cache: "no-store", signal: AbortSignal.timeout(45_000) });
  } catch {
    throw new YouTubeError("YouTube did not respond.", true);
  }
}

function statusError(action: string, status: number) {
  return new YouTubeError(
    status === 401 ? "YouTube authorization expired. Reconnect the channel."
      : `${action} failed (HTTP ${status}).`,
    status === 408 || status === 429 || status >= 500,
  );
}

async function getTokens(parameters: Record<string, string>) {
  const config = getYouTubeConfig();
  if (!config) throw new YouTubeError("Google OAuth is not configured.");
  const response = await googleRequest("https://oauth2.googleapis.com/token", {
    method: "POST",
    redirect: "error",
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      ...parameters,
    }),
  });
  if (response.status === 400) throw new YouTubeError("Google authorization is no longer valid. Reconnect YouTube.");
  if (!response.ok) throw statusError("Google authorization", response.status);
  return tokenSchema.parse(await response.json());
}

export async function authorizeYouTubeChannel(code: string, verifier: string) {
  const config = getYouTubeConfig();
  if (!config) throw new YouTubeError("Google OAuth is not configured.");
  const tokens = await getTokens({
    grant_type: "authorization_code",
    code,
    code_verifier: verifier,
    redirect_uri: config.redirectUri,
  });
  if (!tokens.refresh_token || !YOUTUBE_SCOPES.every((scope) => tokens.scope?.split(" ").includes(scope))) {
    throw new YouTubeError("Allow both YouTube permissions and offline access, then try again.");
  }
  const url = new URL("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true");
  const response = await googleRequest(url, {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
    redirect: "error",
  });
  if (!response.ok) throw statusError("Channel lookup", response.status);
  const { items } = channelSchema.parse(await response.json());
  if (items.length !== 1) throw new YouTubeError("Authorize a Google identity with one selected YouTube channel.");
  return {
    channelId: items[0].id,
    name: items[0].snippet.title,
    accessToken: sealYouTubeValue(tokens.access_token),
    refreshToken: sealYouTubeValue(tokens.refresh_token),
    tokenExpiresAt: new Date(Date.now() + tokens.expires_in * 1000),
  };
}

export async function getConnectedChannel(prisma: Pick<Prisma.TransactionClient, "applicationSettings" | "youTubeChannel">) {
  const connection = await prisma.applicationSettings.findUnique({ where: { key: YOUTUBE_CHANNEL_KEY } });
  if (typeof connection?.value !== "string") return null;
  return prisma.youTubeChannel.findUnique({ where: { id: connection.value } });
}

export async function getYouTubeAccessToken(prisma: PrismaClient, channel: YouTubeChannel) {
  if (channel.accessToken && (channel.tokenExpiresAt?.getTime() ?? 0) > Date.now() + 120_000) {
    return openYouTubeValue(channel.accessToken);
  }
  if (!channel.refreshToken) throw new YouTubeError("Reconnect YouTube to refresh channel access.");
  const tokens = await getTokens({
    grant_type: "refresh_token",
    refresh_token: openYouTubeValue(channel.refreshToken),
  });
  await prisma.youTubeChannel.updateMany({
    where: { id: channel.id, refreshToken: channel.refreshToken },
    data: {
      accessToken: sealYouTubeValue(tokens.access_token),
      refreshToken: tokens.refresh_token ? sealYouTubeValue(tokens.refresh_token) : undefined,
      tokenExpiresAt: new Date(Date.now() + tokens.expires_in * 1000),
    },
  });
  return tokens.access_token;
}

function verifiedUploadUrl(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new YouTubeError("YouTube returned an unexpected upload URL.");
  }
  if (url.protocol !== "https:" || !uploadHosts.has(url.hostname) || url.port
    || url.username || url.password || url.pathname !== "/upload/youtube/v3/videos") {
    throw new YouTubeError("YouTube returned an unexpected upload URL.");
  }
  return url;
}

export async function openUploadSession(
  token: string,
  size: number,
  snippet: { title: string; description: string; tags?: string[]; categoryId?: string },
  visibility: "private" | "unlisted" | "public",
) {
  const url = new URL(uploadEndpoint);
  url.search = "uploadType=resumable&part=snippet,status";
  const response = await googleRequest(url, {
    method: "POST",
    redirect: "error",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "X-Upload-Content-Length": String(size),
      "X-Upload-Content-Type": "video/mp4",
    },
    body: JSON.stringify({ snippet: { categoryId: "22", ...snippet }, status: { privacyStatus: visibility } }),
  });
  if (!response.ok) throw statusError("Starting the upload", response.status);
  const location = response.headers.get("location");
  if (!location) throw new YouTubeError("YouTube did not provide an upload session.");
  return verifiedUploadUrl(location).toString();
}

type UploadProgress = { bytes: number } | { video: z.infer<typeof uploadedVideoSchema> };

async function readUploadResponse(response: Response, size: number): Promise<UploadProgress> {
  if (response.status === 308) {
    const range = response.headers.get("range");
    const received = range?.match(/^bytes=0-(\d+)$/);
    const bytes = received ? Number(received[1]) + 1 : 0;
    if ((range && !received) || bytes >= size) throw new YouTubeError("YouTube returned an invalid upload byte range.");
    return { bytes };
  }
  if (response.status === 404 || response.status === 410) {
    throw new YouTubeError("The upload session expired. Check YouTube Studio before uploading this Short again.");
  }
  if (!response.ok) throw statusError("YouTube upload", response.status);
  const video = uploadedVideoSchema.safeParse(await response.json().catch(() => null));
  if (!video.success) throw new YouTubeError("YouTube accepted the upload but did not return a usable video ID. Check YouTube Studio.");
  return { video: video.data };
}

export async function uploadNextChunk(
  sessionUrl: string,
  token: string,
  size: number,
  read: (offset: number, length: number) => Promise<Uint8Array<ArrayBuffer>>,
): Promise<UploadProgress> {
  const url = verifiedUploadUrl(sessionUrl);
  const authorization = { Authorization: `Bearer ${token}` };
  const probe = await googleRequest(url, {
    method: "PUT",
    redirect: "manual",
    headers: { ...authorization, "Content-Length": "0", "Content-Range": `bytes */${size}` },
    body: new Uint8Array(0),
  });
  const progress = await readUploadResponse(probe, size);
  if ("video" in progress) return progress;
  const offset = progress.bytes;
  const length = Math.min(chunkSize, size - offset);
  const body = await read(offset, length);
  const response = await googleRequest(url, {
    method: "PUT",
    redirect: "manual",
    headers: {
      ...authorization,
      "Content-Type": "video/mp4",
      "Content-Length": String(length),
      "Content-Range": `bytes ${offset}-${offset + length - 1}/${size}`,
    },
    body,
  });
  const result = await readUploadResponse(response, size);
  if ("bytes" in result && result.bytes <= offset) throw new YouTubeError("YouTube did not advance the upload.", true);
  return result;
}
