"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";

type TopicPriority = "LOW" | "MEDIUM" | "HIGH";
type TopicStatus =
  | "PENDING"
  | "QUEUED"
  | "SCRIPT_GENERATED"
  | "VIDEO_GENERATED"
  | "UPLOADED"
  | "FAILED"
  | "SKIPPED";

interface Topic {
  id: string;
  title: string;
  category: string;
  priority: TopicPriority;
  libraryStatus: TopicStatus;
  createdAt: string;
  updatedAt: string;
  scripts: Array<{ id: string }>;
  videos: Array<{
    id: string;
    status: string;
    published: { youtubeId: string; youtubeUrl: string } | null;
    metadata: { title: string } | null;
  }>;
}

interface TopicStats {
  total: number;
  pending: number;
  queued: number;
  scriptsGenerated: number;
  videosGenerated: number;
  uploaded: number;
  failed: number;
}

interface ImportPreview {
  fileName: string;
  format: string;
  totalRows: number;
  readyCount: number;
  skippedCount: number;
  rows: Array<{
    rowNumber: number;
    topic: string;
    category: string;
    priority: string;
    status: "READY" | "DUPLICATE" | "INVALID";
    reason?: string;
  }>;
}

interface TopicForm {
  title: string;
  category: string;
  priority: TopicPriority;
}

const emptyStats: TopicStats = {
  total: 0,
  pending: 0,
  queued: 0,
  scriptsGenerated: 0,
  videosGenerated: 0,
  uploaded: 0,
  failed: 0,
};

const statusOptions: TopicStatus[] = [
  "PENDING",
  "QUEUED",
  "SCRIPT_GENERATED",
  "VIDEO_GENERATED",
  "UPLOADED",
  "FAILED",
  "SKIPPED",
];

function displayStatus(topic: Topic): TopicStatus {
  if (topic.videos.some((video) => video.published)) return "UPLOADED";
  if (topic.videos.some((video) => ["GENERATED", "UPLOADED", "PUBLISHED"].includes(video.status))) {
    return "VIDEO_GENERATED";
  }
  if (topic.scripts.length > 0) return "SCRIPT_GENERATED";
  return topic.libraryStatus;
}

function formatStatus(status: string) {
  return status.replaceAll("_", " ").toLocaleLowerCase("en").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

async function responseError(response: Response) {
  const body = await response.json().catch(() => ({})) as { error?: string };
  return body.error ?? "The request could not be completed.";
}

export default function TopicLibraryPage() {
  const [topics, setTopics] = useState<Topic[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [stats, setStats] = useState<TopicStats>(emptyStats);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [editingTopic, setEditingTopic] = useState<Topic | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<TopicForm>({ title: "", category: "", priority: "MEDIUM" });
  const [savingTopic, setSavingTopic] = useState(false);
  const [selectingTopic, setSelectingTopic] = useState(false);

  const loadTopics = useCallback(async () => {
    setLoading(true);
    setPageError("");
    const params = new URLSearchParams();
    if (search.trim()) params.set("q", search.trim());
    if (categoryFilter) params.set("category", categoryFilter);
    try {
      const response = await fetch(`/api/topics?${params.toString()}`);
      if (!response.ok) throw new Error(await responseError(response));
      const data = await response.json() as {
        topics: Topic[];
        categories: string[];
        stats: TopicStats;
      };
      setTopics(data.topics);
      setCategories(data.categories);
      setStats(data.stats);
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "The Topic Library could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [categoryFilter, search]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadTopics(), 200);
    return () => window.clearTimeout(timer);
  }, [loadTopics]);

  const visibleTopics = useMemo(
    () => statusFilter ? topics.filter((topic) => displayStatus(topic) === statusFilter) : topics,
    [statusFilter, topics],
  );

  function openAddForm() {
    setEditingTopic(null);
    setForm({ title: "", category: "", priority: "MEDIUM" });
    setFormOpen(true);
  }

  function openEditForm(topic: Topic) {
    setEditingTopic(topic);
    setForm({ title: topic.title, category: topic.category, priority: topic.priority });
    setFormOpen(true);
  }

  function closeForm() {
    if (savingTopic) return;
    setFormOpen(false);
    setEditingTopic(null);
  }

  async function saveTopic(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingTopic(true);
    setNotice("");
    try {
      const response = await fetch(editingTopic ? `/api/topics/${editingTopic.id}` : "/api/topics", {
        method: editingTopic ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      if (!response.ok) throw new Error(await responseError(response));
      setFormOpen(false);
      setEditingTopic(null);
      setNotice(editingTopic ? "Topic updated." : "Topic added to the library.");
      await loadTopics();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The topic could not be saved.");
    } finally {
      setSavingTopic(false);
    }
  }

  async function deleteTopic(topic: Topic) {
    if (!window.confirm(`Delete “${topic.title}” from the Topic Library?`)) return;
    setNotice("");
    try {
      const response = await fetch(`/api/topics/${topic.id}`, { method: "DELETE" });
      if (!response.ok) throw new Error(await responseError(response));
      setNotice("Topic deleted.");
      await loadTopics();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The topic could not be deleted.");
    }
  }

  async function selectNextTopic() {
    setSelectingTopic(true);
    setNotice("");
    setPageError("");
    try {
      const response = await fetch("/api/topics/select", { method: "POST" });
      const payload = await response.json().catch(() => ({})) as {
        topic?: Topic;
        error?: string;
      };
      if (!response.ok) throw new Error(payload.error ?? "A topic could not be selected.");
      setNotice(`Queued “${payload.topic?.title ?? "selected topic"}” for processing.`);
      await loadTopics();
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "A topic could not be selected.");
    } finally {
      setSelectingTopic(false);
    }
  }

  async function selectTopic(topic: Topic) {
    setSelectingTopic(true);
    setNotice("");
    setPageError("");
    try {
      const response = await fetch(`/api/topics/${topic.id}/select`, { method: "POST" });
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? "The topic could not be selected.");
      setNotice(`Queued “${topic.title}” for processing.`);
      await loadTopics();
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "The topic could not be selected.");
    } finally {
      setSelectingTopic(false);
    }
  }

  async function resetTopic(topic: Topic) {
    if (!window.confirm(`Reset “${topic.title}” so it can be processed manually again?`)) return;
    setSelectingTopic(true);
    setNotice("");
    setPageError("");
    try {
      const response = await fetch(`/api/topics/${topic.id}/reset`, { method: "POST" });
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? "The topic could not be reset.");
      setNotice(`Reset “${topic.title}” to pending.`);
      await loadTopics();
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "The topic could not be reset.");
    } finally {
      setSelectingTopic(false);
    }
  }

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    setSelectedFile(event.target.files?.[0] ?? null);
    setPreview(null);
    setNotice("");
  }

  async function sendImport(path: string, confirmed = false) {
    if (!selectedFile) throw new Error("Choose a topic file first.");
    const body = new FormData();
    body.append("file", selectedFile);
    if (confirmed) body.append("confirmed", "true");
    const response = await fetch(path, { method: "POST", body });
    if (!response.ok) throw new Error(await responseError(response));
    return response.json();
  }

  async function previewImport() {
    setImportBusy(true);
    setPageError("");
    setNotice("");
    try {
      const data = await sendImport("/api/topics/import/preview") as ImportPreview;
      setPreview(data);
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "The file preview could not be created.");
    } finally {
      setImportBusy(false);
    }
  }

  async function confirmImport() {
    setImportBusy(true);
    setPageError("");
    setNotice("");
    try {
      const data = await sendImport("/api/topics/import", true) as {
        importedCount: number;
        skippedCount: number;
        duplicateCount: number;
        invalidCount: number;
      };
      setNotice(
        `Imported ${data.importedCount} topic${data.importedCount === 1 ? "" : "s"}; ` +
        `skipped ${data.skippedCount} (${data.duplicateCount} duplicate, ${data.invalidCount} invalid).`,
      );
      setPreview(null);
      setSelectedFile(null);
      await loadTopics();
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "The topics could not be imported.");
    } finally {
      setImportBusy(false);
    }
  }

  function cancelImport() {
    setPreview(null);
    setSelectedFile(null);
    setNotice("Import cancelled. No topics were saved.");
  }

  const statItems = [
    ["Total topics", stats.total],
    ["Pending", stats.pending],
    ["Queued", stats.queued],
    ["Scripts generated", stats.scriptsGenerated],
    ["Videos generated", stats.videosGenerated],
    ["Completed (uploaded)", stats.uploaded],
    ["Failed", stats.failed],
  ] as const;

  return (
    <main className="workspace-page topic-library-page">
      <header className="workspace-header topic-library-header">
        <div>
          <a className="topic-back-link" href="/">← Dashboard</a>
          <p className="eyebrow">Manage your next Shorts</p>
          <h1>Topic Library</h1>
          <p className="topic-page-intro">Import a list or add topics manually. Duplicate titles are skipped.</p>
        </div>
        <div className="topic-header-actions">
          <button className="secondary-button" onClick={() => void selectNextTopic()} disabled={selectingTopic}>
            {selectingTopic ? "Selecting…" : "Select next topic"}
          </button>
          <button className="primary-button" onClick={openAddForm}>Add topic</button>
        </div>
      </header>

      <section className="topic-stats-grid" aria-label="Topic library statistics">
        {statItems.map(([label, value]) => (
          <article className="topic-stat-card" key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
          </article>
        ))}
      </section>

      {pageError ? <p className="topic-alert topic-alert-error" role="alert">{pageError}</p> : null}
      {notice ? <p className="topic-alert" role="status">{notice}</p> : null}

      <section className="topic-import-panel">
        <div className="topic-section-heading">
          <div><p className="eyebrow">CSV · XLSX · TXT · JSON</p><h2>Upload topic list</h2></div>
          <span className="topic-muted">Maximum 1,000 rows · 5 MB</span>
        </div>
        <div className="topic-upload-controls">
          <label className="topic-file-picker">
            <span>{selectedFile ? selectedFile.name : "Choose a file"}</span>
            <input
              type="file"
              accept=".csv,.xlsx,.txt,.json"
              onChange={chooseFile}
              disabled={importBusy}
            />
          </label>
          <button className="secondary-button" onClick={() => void previewImport()} disabled={!selectedFile || importBusy}>
            {importBusy && !preview ? "Reading…" : "Preview import"}
          </button>
        </div>
        {preview ? (
          <div className="topic-import-preview">
            <div className="topic-preview-summary">
              <div>
                <strong>{preview.fileName}</strong>
                <p>{preview.readyCount} ready · {preview.skippedCount} will be skipped · {preview.totalRows} rows</p>
              </div>
              <div className="topic-preview-actions">
                <button className="secondary-button" onClick={cancelImport} disabled={importBusy}>Cancel</button>
                <button
                  className="primary-button"
                  onClick={() => void confirmImport()}
                  disabled={!preview.readyCount || importBusy}
                >
                  {importBusy ? "Importing…" : `Import ${preview.readyCount} topics`}
                </button>
              </div>
            </div>
            <div className="topic-preview-table-wrap">
              <table className="topic-table topic-preview-table">
                <thead><tr><th>Row</th><th>Topic</th><th>Category</th><th>Priority</th><th>Result</th></tr></thead>
                <tbody>
                  {preview.rows.map((row) => (
                    <tr key={`${row.rowNumber}-${row.topic}`}>
                      <td>{row.rowNumber}</td>
                      <td>{row.topic || "—"}</td>
                      <td>{row.category}</td>
                      <td>{formatStatus(row.priority)}</td>
                      <td>
                        <span className={`topic-import-result result-${row.status.toLocaleLowerCase("en")}`}>
                          {row.status === "READY" ? "Ready" : row.reason ?? formatStatus(row.status)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </section>

      <section className="topic-library-panel">
        <div className="topic-section-heading">
          <div><p className="eyebrow">Your saved topics</p><h2>All topics</h2></div>
          <span className="topic-muted">{visibleTopics.length} shown · up to 500</span>
        </div>
        <div className="topic-filter-row">
          <label className="topic-search-field">
            <span className="sr-only">Search topics</span>
            <input
              type="search"
              placeholder="Search topics or categories"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <label className="topic-filter-field">
            <span className="sr-only">Filter by category</span>
            <select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}>
              <option value="">All categories</option>
              {categories.map((category) => <option value={category} key={category}>{category}</option>)}
            </select>
          </label>
          <label className="topic-filter-field">
            <span className="sr-only">Filter by status</span>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="">All statuses</option>
              {statusOptions.map((status) => <option value={status} key={status}>{formatStatus(status)}</option>)}
            </select>
          </label>
        </div>

        <div className="topic-table-wrap">
          <table className="topic-table">
            <thead>
              <tr><th>Topic</th><th>Category</th><th>Priority</th><th>Status</th><th>Generated video</th><th>Added</th><th><span className="sr-only">Actions</span></th></tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td className="topic-table-message" colSpan={7}>Loading topics…</td></tr>
              ) : visibleTopics.length === 0 ? (
                <tr><td className="topic-table-message" colSpan={7}>No topics found. Add one or import a topic list to get started.</td></tr>
              ) : visibleTopics.map((topic) => {
                const status = displayStatus(topic);
                const video = topic.videos[0];
                return (
                  <tr key={topic.id}>
                    <td className="topic-title-cell">{topic.title}</td>
                    <td>{topic.category}</td>
                    <td><span className={`topic-priority priority-${topic.priority.toLocaleLowerCase("en")}`}>{formatStatus(topic.priority)}</span></td>
                    <td><span className={`topic-status status-${status.toLocaleLowerCase("en").replaceAll("_", "-")}`}>{formatStatus(status)}</span></td>
                    <td>
                      {video ? (
                        <span className="topic-video-association">
                          {video.published
                            ? <a href={video.published.youtubeUrl} target="_blank" rel="noreferrer">View on YouTube</a>
                            : <span>{video.metadata?.title ?? video.id.slice(0, 10)} · {formatStatus(video.status)}</span>}
                        </span>
                      ) : <span className="topic-muted">Not generated</span>}
                    </td>
                    <td>{formatDate(topic.createdAt)}</td>
                    <td>
                      <div className="topic-row-actions">
                        {status === "PENDING" ? (
                          <button className="topic-text-button" onClick={() => void selectTopic(topic)} disabled={selectingTopic}>
                            Select
                          </button>
                        ) : null}
                        {status !== "PENDING" ? (
                          <button className="topic-text-button" onClick={() => void resetTopic(topic)} disabled={selectingTopic}>
                            Reset
                          </button>
                        ) : null}
                        <button className="topic-text-button" onClick={() => openEditForm(topic)}>Edit</button>
                        <button className="topic-text-button topic-delete-button" onClick={() => void deleteTopic(topic)}>Delete</button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {formOpen ? (
        <div className="topic-modal-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) closeForm();
        }}>
          <section className="topic-modal" role="dialog" aria-modal="true" aria-labelledby="topic-form-title">
            <div className="topic-section-heading">
              <div>
                <p className="eyebrow">{editingTopic ? "Update library entry" : "Manual entry"}</p>
                <h2 id="topic-form-title">{editingTopic ? "Edit topic" : "Add a topic"}</h2>
              </div>
              <button className="topic-close-button" onClick={closeForm} aria-label="Close dialog">×</button>
            </div>
            <form className="topic-form" onSubmit={(event) => void saveTopic(event)}>
              <label>
                Topic
                <textarea
                  value={form.title}
                  onChange={(event) => setForm({ ...form, title: event.target.value })}
                  maxLength={300}
                  required
                  autoFocus
                />
              </label>
              <label>
                Category
                <input
                  value={form.category}
                  onChange={(event) => setForm({ ...form, category: event.target.value })}
                  maxLength={80}
                  placeholder="Uncategorized"
                />
              </label>
              <label>
                Priority
                <select
                  value={form.priority}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (value === "LOW" || value === "MEDIUM" || value === "HIGH") {
                      setForm({ ...form, priority: value });
                    }
                  }}
                >
                  <option value="HIGH">High</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="LOW">Low</option>
                </select>
              </label>
              <div className="topic-form-actions">
                <button className="secondary-button" type="button" onClick={closeForm} disabled={savingTopic}>Cancel</button>
                <button className="primary-button" type="submit" disabled={savingTopic}>
                  {savingTopic ? "Saving…" : editingTopic ? "Save changes" : "Add topic"}
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}
    </main>
  );
}
