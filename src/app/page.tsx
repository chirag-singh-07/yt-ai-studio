const navItems = [
  "Dashboard", "Topic Library", "Script Studio",
  "Video Studio", "Video Templates", "Music Library", "Thumbnail Studio",
  "Metadata Studio", "Automation Settings", "Publishing Schedule",
  "YouTube Channel", "Upload History", "Analytics", "AI Providers", "Settings",
];

const stats = [
  ["Total videos", "0"],
  ["Published", "0"],
  ["Awaiting upload", "0"],
  ["Failed jobs", "0"],
];

const stages = [
  ["Topic selection", "Idle"],
  ["Script generation", "Idle"],
  ["Video rendering", "Idle"],
  ["Music processing", "Idle"],
  ["Thumbnail", "Idle"],
  ["Metadata", "Idle"],
  ["YouTube upload", "Idle"],
];

export default function Home() {
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">AS</div>
          <div><strong>AI Shorts</strong><span>Automation Studio</span></div>
        </div>
        <nav className="nav" aria-label="Primary navigation">
          {navItems.map((item, index) => (
            <a className={index === 0 ? "nav-item active" : "nav-item"} href={index === 0 ? "/" : `/${item.toLowerCase().replaceAll(" ", "-")}`} key={item}>
              <span className="nav-dot" />{item}
            </a>
          ))}
        </nav>
        <div className="sidebar-user">
          <div className="avatar">CS</div>
          <div><strong>Studio Admin</strong><span>Local owner</span></div>
          <span>+</span>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div><p className="eyebrow">Production overview</p><h1>Dashboard</h1></div>
          <div className="header-actions">
            <a className="status-chip" href="/api/health"><span className="status-dot" />System status</a>
            <button className="icon-button" aria-label="Pause automation">II</button>
            <button className="primary-button">Run now</button>
          </div>
        </header>

        <section className="stats-grid">
          {stats.map(([label, value]) => (
            <article className="stat-card" key={label}>
              <div className="stat-icon">+</div>
              <div><p>{label}</p><strong>{value}</strong></div>
            </article>
          ))}
        </section>

        <section className="content-grid">
          <article className="panel automation-panel">
            <div className="panel-heading">
              <div><p className="eyebrow">Background pipeline</p><h2>Automation status</h2></div>
              <span className="mode-chip">Review mode</span>
            </div>
            <div className="stage-list">
              {stages.map(([stage, state]) => (
                <div className="stage-row" key={stage}>
                  <span className="stage-icon">O</span><span>{stage}</span><span className="stage-state">{state}</span>
                </div>
              ))}
            </div>
          </article>

          <article className="panel schedule-panel">
            <div className="panel-heading">
              <div><p className="eyebrow">Asia/Kolkata</p><h2>Upcoming schedule</h2></div>
              <span>12h</span>
            </div>
            <div className="schedule-list">
              <div className="schedule-row"><span className="schedule-time">08:00</span><div><strong>Morning Short</strong><p>Not scheduled</p></div></div>
              <div className="schedule-row"><span className="schedule-time">20:00</span><div><strong>Evening Short</strong><p>Not scheduled</p></div></div>
            </div>
          </article>
        </section>

        <section className="panel activity-panel">
          <div className="panel-heading"><div><p className="eyebrow">Latest events</p><h2>Recent activity</h2></div></div>
          <div className="empty-state">
            <div className="empty-icon">O</div>
            <div><strong>No production activity yet</strong><p>Configure PostgreSQL, Redis and an AI provider to begin the automation pipeline.</p></div>
          </div>
        </section>
      </main>
    </div>
  );
}
