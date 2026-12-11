export const SCHEDULE_ID = "shorts-12-hour";
export const AUTOMATION_QUEUE = "youtube-shorts";
export const PRIVATE_TEST_PREFIX = "shorts-private-test-";
export const WORKER_HEARTBEAT_KEY = "shorts-worker-heartbeat";
export const SCHEDULE_TIMES = {
  morningTime: "08:00",
  eveningTime: "20:00",
  timezone: "Asia/Kolkata",
};

const cadenceMs = 12 * 60 * 60 * 1000;
const anchorMs = Date.parse("2020-01-01T08:00:00+05:30");

export function getScheduleSlots(now: Date) {
  const latest = anchorMs + Math.floor((now.getTime() - anchorMs) / cadenceMs) * cadenceMs;
  return { latest: new Date(latest), next: new Date(latest + cadenceMs) };
}

export function getUploadVisibility() {
  const value = process.env.YOUTUBE_UPLOAD_VISIBILITY?.trim();
  return value === "public" || value === "unlisted" ? value : "private";
}

export function workerIsOnline(heartbeat: Date | undefined, now = Date.now()) {
  return Boolean(heartbeat && now - heartbeat.getTime() < 3 * 60 * 1000);
}
