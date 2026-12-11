"use client";

import Link from "next/link";
import { useState } from "react";
import type { FormEvent } from "react";
import { ArrowRight, Eye, EyeOff, LockKeyhole, Play } from "lucide-react";

export default function AdminLoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? "Sign-in failed. Please try again.");

      const requestedPath = new URLSearchParams(window.location.search).get("next");
      const returnPath = requestedPath?.startsWith("/") &&
        !requestedPath.startsWith("//") &&
        !requestedPath.includes("\\")
        ? requestedPath
        : "/";
      window.location.replace(returnPath);
    } catch (signInError) {
      setError(signInError instanceof Error ? signInError.message : "Sign-in failed. Please try again.");
      setPending(false);
    }
  }

  return (
    <main className="admin-login-page">
      <div className="login-glow login-glow-one" />
      <div className="login-glow login-glow-two" />
      <section className="login-card" aria-labelledby="login-title">
        <Link className="studio-brand" href="/" aria-label="Shorts Studio">
          <span className="studio-brand-mark"><Play size={19} fill="currentColor" /></span>
          <span><strong>Shorts Studio</strong><small>YouTube automation</small></span>
        </Link>

        <div className="login-heading">
          <h1 id="login-title">Sign in</h1>
          <p>Use your admin account to open the studio.</p>
        </div>

        <form className="admin-login-form" onSubmit={signIn}>
          <label htmlFor="admin-email">Email address</label>
          <input
            id="admin-email"
            name="email"
            type="email"
            autoComplete="username"
            placeholder="you@example.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
            autoFocus
          />

          <div className="login-password-label">
            <label htmlFor="admin-password">Password</label>
          </div>
          <div className="login-password-field">
            <input
              id="admin-password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
            <button
              className="password-visibility-button"
              type="button"
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-pressed={showPassword}
              onClick={() => setShowPassword((visible) => !visible)}
            >
              {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </div>

          {error ? <p className="login-error" role="alert">{error}</p> : null}
          <button className="login-submit-button" type="submit" disabled={pending}>
            {pending ? "Signing in..." : "Sign in"}
            {!pending && <ArrowRight size={17} aria-hidden="true" />}
          </button>
        </form>

        <div className="login-security-note">
          <LockKeyhole size={15} aria-hidden="true" />
          <p>Your session expires after 8 hours.</p>
        </div>
      </section>

    </main>
  );
}
