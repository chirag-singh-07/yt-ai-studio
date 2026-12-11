"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { Music2 } from "lucide-react";
import { ShortsComposition } from "@/remotion/ShortsComposition";
import { DEFAULT_SOUNDTRACK_VOLUME, shortsSchema, type ShortsProps } from "@/remotion/types";

const Player = dynamic(
  () => import("@remotion/player").then((module) => module.Player),
  { ssr: false },
);

interface PreviewScene {
  text: string;
  startTime: number;
  endTime: number;
  animation: string;
  config: { emphasizedWords?: string[] } | null;
}

interface PreviewScript {
  id: string;
  estimatedSeconds: number;
  status: string;
  topic: { title: string; category: string };
  scenes: PreviewScene[];
  video?: { metadata: UploadMetadata | null } | null;
}

interface UploadMetadata {
  title: string;
  description: string;
  hashtags: string[];
  tags: string[];
}

export default function VideoStudioPage() {
  const [scripts, setScripts] = useState<PreviewScript[]>([]);
  const [selected, setSelected] = useState<PreviewScript | null>(null);
  const [scriptId, setScriptId] = useState("");
  const [backgroundColor, setBackgroundColor] = useState("#000000");
  const [status, setStatus] = useState("");
  const [renderJobId, setRenderJobId] = useState("");
  const [rendering, setRendering] = useState(false);
  const [presentation, setPresentation] = useState<"typewriter" | "scenes">("typewriter");
  const [tracks, setTracks] = useState<string[]>([]);
  const [track, setTrack] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([fetch("/api/scripts", { signal: controller.signal }), fetch("/api/music", { signal: controller.signal })])
      .then(async ([scriptResponse, musicResponse]) => {
        if (scriptResponse.ok) setScripts((await scriptResponse.json()).scripts ?? []);
        if (musicResponse.ok) setTracks((await musicResponse.json()).tracks ?? []);
        else setStatus("Could not read the soundtrack folder.");
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus("Could not load Video Studio.");
      });
    return () => controller.abort();
  }, []);

  function selectScript(script: PreviewScript) {
    setSelected(script);
    setScriptId(script.id);
    setRenderJobId("");
    setStatus("");
  }

  async function startRender() {
    if (!scriptId) {
      setStatus("Select a script first.");
      return;
    }
    setRendering(true);
    setStatus("Preparing metadata and starting the render…");
    try {
      const response = await fetch("/api/video-renders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scriptId, backgroundColor, presentation, musicTrack: track }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Could not start render.");
      setRenderJobId(payload.renderJobId);
      setSelected((previous) => previous?.id === scriptId ? { ...previous, video: { metadata: payload.metadata } } : previous);
      setScripts((previous) => previous.map((script) => script.id === scriptId
        ? { ...script, video: { metadata: payload.metadata } }
        : script));
      setStatus("Render queued.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not start render.");
    } finally {
      setRendering(false);
    }
  }

  async function checkStatus() {
    if (!renderJobId) return;
    const response = await fetch(`/api/video-renders/${renderJobId}`);
    const payload = await response.json();
    setStatus(
      response.ok
        ? `${payload.status} · ${payload.progress}% · ${payload.outputVerified ? "MP4 verified" : "output not yet verified"}`
        : payload.error ?? "Could not read render status.",
    );
  }

  const music = track === undefined ? tracks[0] ?? null : track;
  const metadata = selected?.video?.metadata;
  const playerProps: ShortsProps | null = selected ? {
    durationSeconds: selected.estimatedSeconds,
    backgroundColor,
    primaryColor: "#FFFFFF",
    fontWeight: 800,
    lineSpacing: 1.12,
    presentation,
    music: music ? { src: `/api/music/${encodeURIComponent(music)}`, volume: DEFAULT_SOUNDTRACK_VOLUME } : undefined,
    scenes: selected.scenes.map((scene) => ({
      text: scene.text,
      startTime: scene.startTime,
      endTime: scene.endTime,
      animation: scene.animation as ShortsProps["scenes"][number]["animation"],
      emphasizedWords: scene.config?.emphasizedWords ?? [],
      position: "CENTER",
    })),
  } : null;

  return (
    <main className="workspace-page">
      <header className="workspace-header">
        <div><p className="eyebrow">Vertical renderer</p><h1>Video Studio</h1></div>
      </header>
      <section className="video-layout">
        <aside className="video-controls">
          <label htmlFor="presentation">Text animation</label>
          <select id="presentation" value={presentation} onChange={(event) => setPresentation(event.target.value === "scenes" ? "scenes" : "typewriter")}>
            <option value="typewriter">Italic typewriter</option>
            <option value="scenes">Individual scenes</option>
          </select>
          <label htmlFor="background">Background color</label>
          <input id="background" type="color" value={backgroundColor} onChange={(event) => setBackgroundColor(event.target.value)} />
          <label htmlFor="soundtrack" className="video-field-label"><Music2 size={14} /> Soundtrack</label>
          <select id="soundtrack" value={music ?? ""} onChange={(event) => setTrack(event.target.value || null)}>
            <option value="">No music</option>
            {tracks.map((name) => <option value={name} key={name}>{name.replaceAll("_", " ")}</option>)}
          </select>
          {!tracks.length && <p className="form-help">Audio files in assets/music appear here.</p>}
          <label>Available scripts</label>
          <div className="script-selector">
            {scripts.map((script) => (
              <button
                className={selected?.id === script.id ? "selected" : ""}
                key={script.id}
                disabled={rendering}
                onClick={() => selectScript(script)}
              >
                <span>{script.topic.title}</span><strong>{script.estimatedSeconds}s</strong>
              </button>
            ))}
          </div>
          {selected ? (
            <div className="render-actions">
              <button className="primary-button" onClick={startRender} disabled={rendering || selected.status !== "SCRIPT_READY" || Boolean(selected.video)}>
                {rendering ? "Preparing…" : "Render MP4"}
              </button>
              {renderJobId ? <button className="secondary-button" onClick={checkStatus}>Check status</button> : null}
            </div>
          ) : null}
          {selected && selected.status !== "SCRIPT_READY" && !selected.video && <p className="form-help">Approve the script first.</p>}
          {status ? <p className="form-status" role="status">{status}</p> : null}
        </aside>

        <div className="video-preview">
          {playerProps ? (
            <Player
              component={ShortsComposition as never}
              schema={shortsSchema}
              inputProps={playerProps}
              durationInFrames={playerProps.durationSeconds * 30}
              fps={30}
              compositionWidth={1080}
              compositionHeight={1920}
              controls
              style={{ width: "min(100%, 405px)", aspectRatio: "9 / 16" }}
            />
          ) : (
            <div className="script-empty"><strong>No preview selected</strong><p>Select a saved script to preview its sequential 9:16 scenes.</p></div>
          )}
        </div>
      </section>
      {metadata && (
        <section className="dashboard-panel video-metadata" aria-labelledby="metadata-title">
          <div className="dashboard-panel-heading"><h2 id="metadata-title">YouTube metadata</h2></div>
          <dl>
            <div><dt>Title</dt><dd>{metadata.title}</dd></div>
            <div><dt>Description</dt><dd>{metadata.description}</dd></div>
            <div><dt>Hashtags</dt><dd>{metadata.hashtags.join(" ")}</dd></div>
            <div><dt>Tags</dt><dd>{metadata.tags.join(", ")}</dd></div>
          </dl>
        </section>
      )}
    </main>
  );
}
