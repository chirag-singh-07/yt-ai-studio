export const dynamic = "force-dynamic";

export async function GET() {
  const databaseConfigured = Boolean(process.env.DATABASE_URL);
  const redisConfigured = Boolean(process.env.REDIS_URL);

  return Response.json({
    status: databaseConfigured && redisConfigured ? "degraded" : "not-configured",
    database: databaseConfigured ? "configured" : "not-configured",
    redis: redisConfigured ? "configured" : "not-configured",
    timezone: process.env.APP_TIMEZONE ?? "Asia/Kolkata",
  });
}
