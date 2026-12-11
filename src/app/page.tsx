"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PublishingSchedule, UploadHistory, type PublishingData } from "./dashboard-publishing";
import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  CircleAlert,
  Clapperboard,
  FileText,
  Layers3,
  LoaderCircle,
  Play,
  Plus,
  RefreshCw,
  Upload,
} from "lucide-react";

interface DashboardData {
  stats: {
    totalTopics: number;
    pendingTopics: number;
    scriptsForReview: number;
    totalVideos: number;
    renderingVideos: number;
    publishedVideos: number;
    failedJobs: number;
  };
  recentActivity: Array<{
    id: string;
    title: string;
    type: "script" | "video";
    status: string;
    createdAt: string;
  }>;
  publishing: PublishingData;
}

function formatStatus(status: string) {
  return status.toLowerCase().replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

const activityDate = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});

export default function Home() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [requestId, setRequestId] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let refresh: ReturnType<typeof setTimeout>;

    async function loadDashboard() {
      try {
        const response = await fetch("/api/dashboard", { signal: controller.signal });
        if (!response.ok) throw new Error("Dashboard request failed.");
        const dashboard: DashboardData = await response.json();
        if (!controller.signal.aborted) {
          setData(dashboard);
          setError(false);
        }
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          refresh = setTimeout(() => void loadDashboard(), 15_000);
        }
      }
    }

    void loadDashboard();
    return () => {
      controller.abort();
      clearTimeout(refresh);
    };
  }, [requestId]);

  function reload() {
    setError(false);
    setLoading(true);
    setRequestId((id) => id + 1);
  }

  function changeSchedule(enabled: boolean) {
    setData((current) => current && ({
      ...current,
      publishing: { ...current.publishing, enabled, paused: !enabled, nextSlot: null },
    }));
    setRequestId((id) => id + 1);
  }

  const stats = data?.stats;
  const metrics = [
    { label: "Topics in library", value: stats?.totalTopics, detail: stats && `${stats.pendingTopics} ready to use`, icon: Layers3, href: "/topic-library" },
    { label: "Scripts in review", value: stats?.scriptsForReview, detail: "Awaiting approval", icon: FileText, href: "/script-studio" },
    { label: "Videos rendering", value: stats?.renderingVideos, detail: stats && `${stats.totalVideos} video records in total`, icon: Clapperboard, href: "/video-studio" },
    { label: "YouTube uploads", value: stats?.publishedVideos, detail: "Completed uploads", icon: Upload },
  ];

  const steps = [
    { title: "Choose a topic", detail: "Add, import, or pick an idea from your library.", icon: Layers3, href: "/topic-library" },
    { title: "Write and review", detail: "Generate a script and approve it for production.", icon: FileText, href: "/script-studio" },
    { title: "Preview and render", detail: "Check the vertical preview and render a local MP4.", icon: Clapperboard, href: "/video-studio" },
  ];

  return (
    <main className="dashboard-page">
      <header className="dashboard-heading">
        <div>
          <h1>Dashboard</h1>
          <p>Manage your YouTube Shorts production.</p>
        </div>
        <Link className="dashboard-button" href="/topic-library"><Plus size={17} /> Add topics</Link>
      </header>

      <section className="dashboard-hero" aria-labelledby="production-title">
        <div className="dashboard-hero-copy">
          <span className="dashboard-kicker"><Clapperboard size={15} /> Shorts production</span>
          <h2 id="production-title">Create your next Short.</h2>
          <p>Turn a topic into a 30–50 second script, review it, then render it as a vertical video.</p>
          <Link className="dashboard-button dashboard-button-primary" href="/script-studio">Create a script <ArrowRight size={17} /></Link>
        </div>
        <div className="dashboard-hero-art" aria-hidden="true">
          <div className="dashboard-art-grid" />
          <div className="dashboard-art-orbit" />
          <div className="dashboard-art-frame dashboard-art-frame-back" />
          <div className="dashboard-art-frame dashboard-art-frame-middle" />
          <div className="dashboard-art-frame dashboard-art-frame-front">
            <span className="dashboard-art-format">9:16</span>
            <span className="dashboard-art-play"><Play size={28} fill="currentColor" /></span>
            <span className="dashboard-art-track"><span /></span>
          </div>
          <Plus className="dashboard-art-cross dashboard-art-cross-top" size={19} strokeWidth={1} />
          <Plus className="dashboard-art-cross dashboard-art-cross-bottom" size={15} strokeWidth={1} />
        </div>
      </section>

      {error && (
        <div className="dashboard-alert" role="alert">
          <CircleAlert size={18} />
          <span>Workspace data is unavailable. Check the database connection and try again.</span>
          <button type="button" onClick={reload}><RefreshCw size={14} /> Retry</button>
        </div>
      )}
      {!!stats?.failedJobs && (
        <div className="dashboard-alert" role="status">
          <CircleAlert size={18} />
          <span>{stats.failedJobs} failed render {stats.failedJobs === 1 ? "job needs" : "jobs need"} attention.</span>
        </div>
      )}

      <section className="dashboard-overview" aria-labelledby="overview-title" aria-busy={loading}>
        <h2 id="overview-title">Studio overview</h2>
        <div className="dashboard-metrics">
          {metrics.map(({ label, value, detail, icon: Icon, href }) => {
            const content = (
              <>
                <span className="dashboard-metric-top">
                  <span className="dashboard-icon"><Icon size={18} strokeWidth={1.7} /></span>
                  {href && <ArrowUpRight size={16} className="dashboard-card-arrow" />}
                </span>
                <span className="dashboard-metric-label">{label}</span>
                <strong className="dashboard-metric-value">
                  {loading ? <span className="dashboard-skeleton" aria-label="Loading" /> : value?.toLocaleString("en-IN") ?? "—"}
                </strong>
                <span className="dashboard-metric-detail">{detail ?? "—"}</span>
              </>
            );
            return href
              ? <Link className="dashboard-metric-card" key={label} href={href}>{content}</Link>
              : <article className="dashboard-metric-card" key={label}>{content}</article>;
          })}
        </div>
      </section>

      <div className="dashboard-content-grid">
        <section className="dashboard-panel" aria-labelledby="workflow-title">
          <div className="dashboard-panel-heading">
            <h2 id="workflow-title">Production workflow</h2>
            <ArrowDownRight size={19} className="dashboard-card-arrow" aria-hidden="true" />
          </div>
          <ol className="dashboard-steps">
            {steps.map(({ title, detail, icon: Icon, href }) => (
              <li key={href}>
                <Link className="dashboard-step" href={href}>
                  <span className="dashboard-icon"><Icon size={17} strokeWidth={1.7} /></span>
                  <span className="dashboard-step-copy"><strong>{title}</strong><small>{detail}</small></span>
                  <ChevronRight size={17} className="dashboard-card-arrow" />
                </Link>
              </li>
            ))}
          </ol>
        </section>

        <PublishingSchedule
          data={data?.publishing}
          loading={loading}
          onScheduleChange={changeSchedule}
          onTestQueued={() => setRequestId((id) => id + 1)}
        />
      </div>

      <UploadHistory data={data?.publishing} loading={loading} />

      <section className="dashboard-panel" aria-labelledby="activity-title" aria-busy={loading}>
        <div className="dashboard-panel-heading">
          <h2 id="activity-title">Recent activity</h2>
          <Activity size={19} className="dashboard-card-arrow" aria-hidden="true" />
        </div>
        {loading ? (
          <div className="dashboard-activity-empty" role="status"><LoaderCircle size={18} className="dashboard-spinner" /> Loading recent activity…</div>
        ) : data?.recentActivity.length ? (
          <ul className="dashboard-activity-list">
            {data.recentActivity.map((item) => (
              <li className="dashboard-activity-row" key={item.id}>
                <Link href={item.type === "script" ? "/script-studio" : "/video-studio"} className="dashboard-activity-item">
                  <span className="dashboard-icon">{item.type === "script" ? <FileText size={16} /> : <Clapperboard size={16} />}</span>
                  <span className="dashboard-step-copy"><strong>{item.title}</strong><small>{item.type === "script" ? "Script" : "Video"}</small></span>
                </Link>
                <span className="dashboard-status">{formatStatus(item.status)}</span>
                <time dateTime={item.createdAt}>{activityDate.format(new Date(item.createdAt))}</time>
              </li>
            ))}
          </ul>
        ) : (
          <div className="dashboard-activity-empty">
            <span className="dashboard-icon"><Activity size={17} /></span>
            <div className="dashboard-step-copy">
              <strong>{error ? "Activity unavailable" : "No activity yet"}</strong>
              {!error && <small>Scripts and videos will appear here as you create them.</small>}
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
