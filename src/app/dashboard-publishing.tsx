"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowUpRight, CalendarClock, Clapperboard, Link2, Moon, Pause, Play, Sun, Upload } from "lucide-react";

interface UploadStatus {
  id: string;
  title: string;
  status: string;
  progress: number;
  error: string | null;
  youtubeId: string | null;
  createdAt: string;
  endedAt: string | null;
  visibility: string | null;
  metadata: { description: string; hashtags: string[]; tags: string[] } | null;
}

export interface PublishingData {
  enabled: boolean;
  paused: boolean;
  canConnect: boolean;
  canEnable: boolean;
  workerOnline: boolean;
  channel: { name: string } | null;
  nextSlot: string | null;
  timezone: string;
  morningTime: string;
  eveningTime: string;
  visibility: string;
  latestRun: { status: string; stage: string; progress: number; error: string | null; privateTest: boolean } | null;
  uploads: UploadStatus[];
}

const dateTime = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata",
});

const stageLabels: Record<string, string> = {
  TOPIC: "Selecting a topic",
  SCRIPT: "Generating script",
  RENDER: "Rendering Short",
  UPLOAD: "Uploading Short",
};

function ConnectionNotice() {
  const status = useSearchParams().get("youtube");
  const notices: Record<string, string> = {
    connected: "YouTube channel connected.",
    denied: "YouTube permission was declined.",
    invalid: "The connection request expired. Start again from this dashboard.",
    failed: "Could not connect YouTube. Check your OAuth settings and allow both requested permissions.",
  };
  return status && notices[status] ? <p role="status">{notices[status]}</p> : null;
}

export function PublishingSchedule({
  data, loading, onScheduleChange, onTestQueued,
}: {
  data?: PublishingData;
  loading: boolean;
  onScheduleChange: (enabled: boolean) => void;
  onTestQueued: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [queuingTest, setQueuingTest] = useState(false);
  const [error, setError] = useState("");
  async function toggleSchedule() {
    if (!data) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/automation/schedule", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !data.enabled }),
        signal: AbortSignal.timeout(15_000),
      });
      const result = await response.json() as { enabled: boolean; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not save the schedule.");
      onScheduleChange(result.enabled);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not save the schedule.");
    } finally {
      setSaving(false);
    }
  }

  async function runPrivateTest() {
    setQueuingTest(true);
    setError("");
    try {
      const response = await fetch("/api/automation/test", {
        method: "POST", signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) {
        const result = await response.json() as { error?: string };
        throw new Error(result.error ?? "Could not queue the private test.");
      }
      onTestQueued();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not queue the private test.");
    } finally {
      setQueuingTest(false);
    }
  }

  const status = !data ? loading ? "Loading schedule" : "Schedule unavailable"
    : !data.channel ? "Channel not connected"
    : data.enabled ? data.workerOnline ? "Automation enabled" : "Waiting for worker"
    : data.paused ? "Automation paused" : "Automation off";
  const run = data?.latestRun;
  const runActive = run?.status === "RUNNING" || run?.status === "QUEUED";
  const runLabel = run?.status === "COMPLETED" ? "Upload completed"
    : run?.status === "FAILED" ? "Run failed"
    : run?.status === "CANCELLED" ? "Slot skipped" : run ? stageLabels[run.stage] ?? "In progress" : null;

  return (
    <section id="publishing" className="dashboard-panel" aria-labelledby="schedule-title">
      <div className="dashboard-panel-heading">
        <h2 id="schedule-title">Publishing schedule</h2>
        <CalendarClock size={19} className="dashboard-card-arrow" aria-hidden="true" />
      </div>
      <div className="dashboard-schedule">
        <span className="dashboard-status"><span /> {status}</span>
        {data && (
          <>
            <div className="dashboard-publishing-channel">
              <div className="dashboard-step-copy">
                <strong>{data.channel?.name ?? "YouTube channel"}</strong>
                <small>{data.channel ? `New uploads are ${data.visibility}.` : "Connect a channel to enable uploads."}</small>
              </div>
              {data.canConnect && (
                <form method="post" action="/api/youtube/connect">
                  <button type="submit" className="dashboard-button"><Link2 size={15} /> {data.channel ? "Reconnect" : "Connect YouTube"}</button>
                </form>
              )}
            </div>
            <Suspense fallback={null}><ConnectionNotice /></Suspense>
            {!data.canConnect && <p>Configure Google OAuth in the server environment.</p>}
            {data.channel && !data.canEnable && data.canConnect && <p>Configure the AI provider and automation worker to enable the schedule.</p>}
            <div className="dashboard-schedule-times">
              <div><span><Sun size={14} /> Morning</span><strong>{data.morningTime}</strong></div>
              <div><span><Moon size={14} /> Evening</span><strong>{data.eveningTime}</strong></div>
            </div>
            <small>{data.timezone} · Every 12 hours{data.nextSlot ? ` · Next slot ${dateTime.format(new Date(data.nextSlot))}` : ""}</small>
            {data.enabled && !data.workerOnline && <p>The automation worker is offline.</p>}
            {runLabel && (
              <div className="dashboard-step-copy">
                <strong>{run?.privateTest ? "Private test · " : ""}{runLabel}</strong>
                {runActive && (
                  <progress aria-label="Production run progress" max={100} value={run.progress} />
                )}
                {run?.error && <small>{run.error}</small>}
              </div>
            )}
            {error && <p role="alert">{error}</p>}
            <div className="dashboard-publishing-actions">
              {(data.canEnable || data.enabled) && (
                <button type="button" className="dashboard-button" onClick={() => void toggleSchedule()} disabled={saving || queuingTest}>
                  {data.enabled ? <Pause size={15} /> : <Play size={15} />}
                  {saving ? "Saving…" : data.enabled ? "Pause automation" : "Enable automation"}
                </button>
              )}
              {data.canEnable && (
                <button type="button" className="dashboard-button" onClick={() => void runPrivateTest()}
                  disabled={queuingTest || saving || !data.workerOnline || runActive}>
                  <Upload size={15} /> {queuingTest ? "Queuing test…" : "Run private test"}
                </button>
              )}
            </div>
            {data.canEnable && !data.workerOnline && !data.enabled && <p>Start the worker to run a private test.</p>}
          </>
        )}
      </div>
    </section>
  );
}

export function UploadHistory({ data, loading }: { data?: PublishingData; loading: boolean }) {
  return (
    <section className="dashboard-panel" aria-labelledby="upload-title" aria-busy={loading}>
      <div className="dashboard-panel-heading">
        <h2 id="upload-title">YouTube uploads</h2>
        <Upload size={19} className="dashboard-card-arrow" aria-hidden="true" />
      </div>
      {data?.uploads.length ? (
        <ul className="dashboard-activity-list">
          {data.uploads.map((upload) => {
            const active = upload.status === "RUNNING" || upload.status === "QUEUED";
            const label = upload.status === "COMPLETED" ? "Uploaded" : upload.status === "RUNNING" ? "Uploading"
              : upload.status === "QUEUED" && upload.error ? "Retry queued"
              : upload.status.charAt(0) + upload.status.slice(1).toLowerCase();
            const date = upload.endedAt ?? upload.createdAt;
            return (
              <li className="dashboard-upload-row" key={upload.id}>
                <span className="dashboard-icon"><Clapperboard size={16} /></span>
                <div className="dashboard-step-copy">
                  <strong>{upload.title}</strong>
                  <small>{upload.visibility ? `${upload.visibility} · ` : ""}<time dateTime={date}>{dateTime.format(new Date(date))}</time></small>
                  {upload.error && <small>{upload.error}</small>}
                  {upload.metadata && (
                    <details className="dashboard-upload-metadata">
                      <summary>Video details</summary>
                      <dl>
                        <dt>Description</dt>
                        <dd>{upload.metadata.description}</dd>
                        <dt>Hashtags</dt>
                        <dd>{upload.metadata.hashtags.join(" ")}</dd>
                        <dt>Tags</dt>
                        <dd>{upload.metadata.tags.join(", ")}</dd>
                      </dl>
                    </details>
                  )}
                  {active && (
                    <progress aria-label={`Upload progress for ${upload.title}`} max={100} value={upload.progress} />
                  )}
                </div>
                <span className="dashboard-status">{label}{active ? ` · ${upload.progress}%` : ""}</span>
                {upload.youtubeId && (
                  <a className="dashboard-button" href={`https://www.youtube.com/watch?v=${encodeURIComponent(upload.youtubeId)}`}
                    target="_blank" rel="noreferrer">Watch <ArrowUpRight size={14} /></a>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="dashboard-activity-empty">
          <span className="dashboard-icon"><Upload size={16} /></span>
          <div className="dashboard-step-copy">
            <strong>{loading ? "Loading uploads…" : data ? "No uploads yet" : "Upload history unavailable"}</strong>
            {data && <small>Scheduled Shorts appear here once rendering finishes.</small>}
          </div>
        </div>
      )}
    </section>
  );
}
