"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import type { ReactNode } from "react";
import {
  ChevronRight,
  Clapperboard,
  Cpu,
  FileText,
  Layers3,
  LayoutDashboard,
  LogOut,
  PanelLeft,
  Play,
  UserRound,
  X,
} from "lucide-react";

const navigation = [
  { label: "Dashboard", href: "/", icon: LayoutDashboard },
  { label: "Topic Library", href: "/topic-library", icon: Layers3 },
  { label: "Script Studio", href: "/script-studio", icon: FileText },
  { label: "Video Studio", href: "/video-studio", icon: Clapperboard },
  { label: "AI Providers", href: "/ai-providers", icon: Cpu },
];

function isActiveRoute(pathname: string, href: string) {
  return href === "/" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
}

export function DashboardShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState("");

  if (pathname === "/login") return children;

  const currentPage = navigation.find(({ href }) => isActiveRoute(pathname, href))?.label ?? "Workspace";

  async function signOut() {
    setSigningOut(true);
    setError("");
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("Could not end the session.");
      window.location.replace("/login");
    } catch {
      setError("Could not end the session.");
      setSigningOut(false);
    }
  }

  return (
    <div className="studio-app" onKeyDown={(event) => {
      if (event.key === "Escape") setSidebarOpen(false);
    }}>
      {sidebarOpen && <button className="studio-sidebar-backdrop" type="button" aria-label="Close navigation" onClick={() => setSidebarOpen(false)} />}
      <aside id="studio-sidebar" className={`studio-sidebar${sidebarOpen ? " studio-sidebar-open" : ""}`}>
        <div className="studio-brand-row">
          <Link className="studio-brand" href="/" onClick={() => setSidebarOpen(false)}>
            <span className="studio-brand-mark"><Play size={19} fill="currentColor" /></span>
            <span><strong>Shorts Studio</strong><small>YouTube automation</small></span>
          </Link>
          <button className="studio-mobile-close" type="button" aria-label="Close navigation" onClick={() => setSidebarOpen(false)}>
            <X size={19} />
          </button>
        </div>

        <nav className="studio-navigation" aria-label="Main navigation">
          <p>Workspace</p>
          {navigation.map(({ label, href, icon: Icon }) => {
            const active = isActiveRoute(pathname, href);
            return (
              <Link
                className="studio-nav-link"
                href={href}
                key={href}
                aria-current={active ? "page" : undefined}
                onClick={() => setSidebarOpen(false)}
              >
                <Icon size={18} strokeWidth={1.7} />
                <span>{label}</span>
                {active && <ChevronRight size={15} className="studio-nav-indicator" />}
              </Link>
            );
          })}
        </nav>

        <div className="studio-profile">
          <span className="studio-profile-avatar"><UserRound size={17} strokeWidth={1.7} /></span>
          <span><strong>Studio Admin</strong><small>Private workspace</small></span>
        </div>
      </aside>

      <div className="studio-main-column">
        <header className="studio-topbar">
          <div className="studio-topbar-leading">
            <button
              className="studio-menu-button"
              type="button"
              aria-label="Open navigation"
              aria-controls="studio-sidebar"
              aria-expanded={sidebarOpen}
              onClick={() => setSidebarOpen(true)}
            >
              <PanelLeft size={19} />
            </button>
            <div className="studio-breadcrumb"><span>Studio</span><ChevronRight size={14} /><strong>{currentPage}</strong></div>
          </div>
          <div className="studio-topbar-actions">
            {error && <span className="studio-signout-error" role="alert">{error}</span>}
            <button className="studio-signout-button" type="button" onClick={() => void signOut()} disabled={signingOut}>
              <LogOut size={16} />
              <span>{signingOut ? "Signing out…" : "Sign out"}</span>
            </button>
          </div>
        </header>
        <div className="studio-page-content">{children}</div>
      </div>
    </div>
  );
}
