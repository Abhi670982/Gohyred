'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Plus,
  Pencil,
  Trash2,
  X,
  Loader2,
  Upload,
  FolderKanban,
  ChevronUp,
  ChevronDown,
  Eye,
  EyeOff,
  AlertTriangle,
  Check,
  Image as ImageIcon,
  ExternalLink,
} from 'lucide-react';

interface Project {
  id: string;
  title: string;
  description: string;
  imageUrl: string | null;
  projectUrl: string | null;
  technologies: string[];
  sortOrder: number;
  isPublished: boolean;
}

interface ProjectForm {
  title: string;
  description: string;
  imageUrl: string;
  projectUrl: string;
  technologies: string;
  isPublished: boolean;
}

const EMPTY_FORM: ProjectForm = {
  title: '',
  description: '',
  imageUrl: '',
  projectUrl: '',
  technologies: '',
  isPublished: true,
};

const TITLE_MAX = 120;
const DESCRIPTION_MAX = 600;

function toForm(project: Project): ProjectForm {
  return {
    title: project.title,
    description: project.description,
    imageUrl: project.imageUrl ?? '',
    projectUrl: project.projectUrl ?? '',
    technologies: (project.technologies ?? []).join(', '),
    isPublished: project.isPublished,
  };
}

export default function AdminServicesOurWork() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<ProjectForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchProjects = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/services/projects');
      const data = await res.json();
      if (data.success) {
        setProjects(data.data);
        setPageError(null);
      } else {
        setPageError(data.error || 'Failed to load projects');
      }
    } catch {
      setPageError('Failed to load projects');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchProjects();
  }, [fetchProjects]);

  const flash = (message: string) => {
    setNotice(message);
    setTimeout(() => setNotice(null), 3000);
  };

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setUploadError(null);
    setEditorOpen(true);
  };

  const openEdit = (project: Project) => {
    setEditingId(project.id);
    setForm(toForm(project));
    setFormError(null);
    setUploadError(null);
    setEditorOpen(true);
  };

  const closeEditor = () => {
    setEditorOpen(false);
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setUploadError(null);
  };

  const updateField = <K extends keyof ProjectForm>(key: K, value: ProjectForm[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleImageSelected = async (file: File) => {
    setUploadError(null);
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/admin/services/projects/upload-image', { method: 'POST', body: fd });
      const data = await res.json();
      if (data.success) {
        updateField('imageUrl', data.url);
      } else {
        setUploadError(data.error || 'Upload failed');
      }
    } catch {
      setUploadError('Upload failed. Please try again.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const saveProject = async () => {
    setFormError(null);
    if (!form.title.trim()) {
      setFormError('Title is required.');
      return;
    }
    const techList = form.technologies
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    if (techList.length > 12) {
      setFormError('Maximum 12 technology tags.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        title: form.title,
        description: form.description,
        imageUrl: form.imageUrl || null,
        projectUrl: form.projectUrl || null,
        technologies: techList,
        isPublished: form.isPublished,
      };
      const res = await fetch(
        editingId ? `/api/admin/services/projects/${editingId}` : '/api/admin/services/projects',
        {
          method: editingId ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );
      const data = await res.json();
      if (data.success) {
        closeEditor();
        await fetchProjects();
        flash(editingId ? 'Project updated.' : 'Project added.');
      } else {
        setFormError(data.error || 'Failed to save project.');
      }
    } catch {
      setFormError('Failed to save project. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/admin/services/projects/${deleteTarget.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        setProjects((prev) => prev.filter((p) => p.id !== deleteTarget.id));
        flash('Project removed.');
      } else {
        setPageError(data.error || 'Failed to remove project.');
      }
    } catch {
      setPageError('Failed to remove project.');
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  const togglePublished = async (project: Project) => {
    try {
      const res = await fetch(`/api/admin/services/projects/${project.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isPublished: !project.isPublished }),
      });
      const data = await res.json();
      if (data.success) {
        setProjects((prev) =>
          prev.map((p) => (p.id === project.id ? { ...p, isPublished: !project.isPublished } : p))
        );
      } else {
        setPageError(data.error || 'Failed to update visibility.');
      }
    } catch {
      setPageError('Failed to update visibility.');
    }
  };

  const move = async (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= projects.length) return;
    const reordered = [...projects];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(target, 0, moved);

    const ids = reordered.map((p) => p.id);
    // Optimistic reorder — sortOrder = array position
    setProjects(reordered.map((p, i) => ({ ...p, sortOrder: i })));

    const results = await Promise.all(
      ids.map((id, i) =>
        fetch(`/api/admin/services/projects/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sortOrder: i }),
        }).then((r) => r.json()).catch(() => ({ success: false }))
      )
    );
    if (results.some((r) => !r.success)) {
      setPageError('Order update failed — reloading.');
      await fetchProjects();
    }
  };

  const sortedProjects = useMemo(
    () => [...projects].sort((a, b) => a.sortOrder - b.sortOrder),
    [projects]
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1">
            <Link href="/admin-console/services" className="hover:text-primary">Services</Link>
            <span>/</span>
            <span className="text-foreground font-medium">Our Work</span>
          </div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <FolderKanban className="w-6 h-6 text-primary" /> Our Work
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Projects shown in the "Our Work" section of the Services page (published only, in order).
          </p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-white text-sm font-semibold hover:opacity-90 transition-opacity"
        >
          <Plus className="w-4 h-4" /> Add Project
        </button>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-sm px-4 py-2.5 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" /> {notice}
        </div>
      )}
      {pageError && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400 text-sm px-4 py-2.5 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" /> {pageError}
        </div>
      )}

      {/* List */}
      {loading ? (
        <div className="flex items-center justify-center py-16 text-muted-foreground">
          <Loader2 className="w-5 h-5 animate-spin mr-2" /> Loading projects…
        </div>
      ) : sortedProjects.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card/40 py-16 text-center">
          <FolderKanban className="w-10 h-10 text-muted-foreground/40 mx-auto mb-3" />
          <p className="text-sm font-medium text-foreground">No projects yet</p>
          <p className="text-xs text-muted-foreground mt-1">
            Add your first project — it will appear on the Services page once published.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {sortedProjects.map((project, index) => (
            <div
              key={project.id}
              className={`flex items-center gap-4 rounded-xl border bg-card p-4 ${
                project.isPublished ? 'border-border' : 'border-border/50 opacity-60'
              }`}
            >
              <div className="flex flex-col gap-1 text-muted-foreground/60">
                <button
                  onClick={() => move(index, -1)}
                  disabled={index === 0}
                  className="disabled:opacity-30 hover:text-foreground transition-colors"
                  aria-label="Move up"
                >
                  <ChevronUp className="w-4 h-4" />
                </button>
                <button
                  onClick={() => move(index, 1)}
                  disabled={index === sortedProjects.length - 1}
                  className="disabled:opacity-30 hover:text-foreground transition-colors"
                  aria-label="Move down"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>
              </div>

              {project.imageUrl ? (
                <img
                  src={project.imageUrl}
                  alt=""
                  className="w-14 h-10 rounded-md object-cover ring-1 ring-border shrink-0"
                />
              ) : (
                <div className="w-14 h-10 rounded-md bg-muted flex items-center justify-center text-muted-foreground shrink-0">
                  <ImageIcon className="w-4 h-4" />
                </div>
              )}

              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-sm text-foreground">{project.title}</span>
                  {!project.isPublished && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                      Unpublished
                    </span>
                  )}
                </div>
                {project.description && (
                  <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{project.description}</p>
                )}
                {project.technologies.length > 0 && (
                  <p className="text-[10px] text-muted-foreground/70 mt-0.5">
                    {project.technologies.join(' · ')}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {project.projectUrl && (
                  <a
                    href={project.projectUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-2 rounded-lg hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
                    title="Open project URL"
                  >
                    <ExternalLink className="w-4 h-4" />
                  </a>
                )}
                <button
                  onClick={() => togglePublished(project)}
                  className="p-2 rounded-lg hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
                  title={project.isPublished ? 'Unpublish' : 'Publish'}
                >
                  {project.isPublished ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                </button>
                <button
                  onClick={() => openEdit(project)}
                  className="p-2 rounded-lg hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
                  title="Edit"
                >
                  <Pencil className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setDeleteTarget(project)}
                  className="p-2 rounded-lg hover:bg-red-500/10 transition-colors text-muted-foreground hover:text-red-500"
                  title="Remove"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Editor drawer */}
      {editorOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div className="absolute inset-0 bg-black/50" onClick={closeEditor} />
          <div className="relative ml-auto w-full max-w-md h-full bg-background border-l border-border shadow-2xl overflow-y-auto">
            <div className="sticky top-0 bg-background/95 backdrop-blur border-b border-border px-5 py-4 flex items-center justify-between">
              <h2 className="font-semibold text-foreground">
                {editingId ? 'Edit Project' : 'Add Project'}
              </h2>
              <button
                onClick={closeEditor}
                className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Project image */}
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1.5">
                  Project Image / Screenshot
                </label>
                <div className="flex items-center gap-3">
                  {form.imageUrl ? (
                    <img
                      src={form.imageUrl}
                      alt="Preview"
                      className="w-20 h-14 rounded-md object-cover ring-1 ring-border"
                    />
                  ) : (
                    <div className="w-20 h-14 rounded-md bg-muted flex items-center justify-center text-muted-foreground">
                      <ImageIcon className="w-5 h-5" />
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploading}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border text-xs font-medium text-foreground hover:bg-muted transition-colors disabled:opacity-50"
                    >
                      {uploading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5" />
                      )}
                      {uploading ? 'Uploading…' : form.imageUrl ? 'Replace image' : 'Upload image'}
                    </button>
                    {form.imageUrl && (
                      <button
                        type="button"
                        onClick={() => updateField('imageUrl', '')}
                        className="block text-xs text-muted-foreground hover:text-red-500 transition-colors"
                      >
                        Remove image
                      </button>
                    )}
                    <p className="text-[10px] text-muted-foreground">PNG, JPEG or WebP · max 5MB</p>
                  </div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handleImageSelected(file);
                    }}
                  />
                </div>
                {uploadError && <p className="text-xs text-red-500 mt-1.5">{uploadError}</p>}
              </div>

              {/* Title */}
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1.5">
                  Title <span className="text-red-500">*</span>
                </label>
                <input
                  value={form.title}
                  onChange={(e) => updateField('title', e.target.value)}
                  maxLength={TITLE_MAX}
                  className="w-full rounded-lg border border-border bg-transparent px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                  placeholder="e.g. Gohyred Platform"
                />
              </div>

              {/* Description */}
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1.5">Short Description</label>
                <textarea
                  value={form.description}
                  onChange={(e) => updateField('description', e.target.value)}
                  maxLength={DESCRIPTION_MAX}
                  rows={3}
                  className="w-full rounded-lg border border-border bg-transparent px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 resize-none"
                  placeholder="One or two lines about this project"
                />
                <p className="text-[10px] text-muted-foreground mt-1 text-right">
                  {form.description.length}/{DESCRIPTION_MAX}
                </p>
              </div>

              {/* Project URL */}
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1.5">
                  Project URL <span className="font-normal text-muted-foreground">(optional)</span>
                </label>
                <input
                  value={form.projectUrl}
                  onChange={(e) => updateField('projectUrl', e.target.value)}
                  maxLength={500}
                  className="w-full rounded-lg border border-border bg-transparent px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                  placeholder="https://…"
                />
              </div>

              {/* Technologies */}
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1.5">
                  Technologies <span className="font-normal text-muted-foreground">(comma-separated, max 12)</span>
                </label>
                <input
                  value={form.technologies}
                  onChange={(e) => updateField('technologies', e.target.value)}
                  className="w-full rounded-lg border border-border bg-transparent px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                  placeholder="Next.js, PostgreSQL, AI"
                />
              </div>

              {/* Published toggle */}
              <label className="flex items-center gap-2.5 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={form.isPublished}
                  onChange={(e) => updateField('isPublished', e.target.checked)}
                  className="w-4 h-4 accent-[var(--primary)]"
                />
                <span className="text-sm text-foreground">Published (visible on the Services page)</span>
              </label>

              {formError && (
                <p className="text-xs text-red-500 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">
                  {formError}
                </p>
              )}

              <div className="flex gap-3 pt-2">
                <button
                  onClick={saveProject}
                  disabled={saving}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-primary text-white text-sm font-semibold hover:opacity-90 transition-opacity disabled:opacity-60"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  {editingId ? 'Save Changes' : 'Add Project'}
                </button>
                <button
                  onClick={closeEditor}
                  className="px-4 py-2.5 rounded-lg border border-border text-sm font-medium text-foreground hover:bg-muted transition-colors"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete confirmation */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50" onClick={() => setDeleteTarget(null)} />
          <div className="relative bg-background border border-border rounded-2xl shadow-2xl p-6 w-full max-w-sm">
            <h3 className="font-semibold text-foreground mb-1">Remove project?</h3>
            <p className="text-sm text-muted-foreground mb-5">
              <span className="font-medium text-foreground">{deleteTarget.title}</span> will be
              removed from the Services page. This cannot be undone.
            </p>
            <div className="flex gap-3">
              <button
                onClick={confirmDelete}
                disabled={deleting}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-red-500 text-white text-sm font-semibold hover:bg-red-600 transition-colors disabled:opacity-60"
              >
                {deleting && <Loader2 className="w-4 h-4 animate-spin" />}
                Remove
              </button>
              <button
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2.5 rounded-lg border border-border text-sm font-medium text-foreground hover:bg-muted transition-colors"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
