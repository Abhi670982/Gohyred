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
  MessageSquare,
  ChevronUp,
  ChevronDown,
  Eye,
  EyeOff,
  AlertTriangle,
  Check,
  Image as ImageIcon,
} from 'lucide-react';

interface Testimonial {
  id: string;
  quote: string;
  clientName: string;
  clientRole: string;
  company: string;
  avatarUrl: string | null;
  sortOrder: number;
  isPublished: boolean;
}

interface TestimonialForm {
  quote: string;
  clientName: string;
  clientRole: string;
  company: string;
  avatarUrl: string;
  isPublished: boolean;
}

const EMPTY_FORM: TestimonialForm = {
  quote: '',
  clientName: '',
  clientRole: '',
  company: '',
  avatarUrl: '',
  isPublished: true,
};

const QUOTE_MAX = 800;
const NAME_MAX = 80;
const ROLE_MAX = 100;
const COMPANY_MAX = 100;

function toForm(item: Testimonial): TestimonialForm {
  return {
    quote: item.quote,
    clientName: item.clientName,
    clientRole: item.clientRole,
    company: item.company,
    avatarUrl: item.avatarUrl ?? '',
    isPublished: item.isPublished,
  };
}

export default function AdminServicesClientFeedback() {
  const [items, setItems] = useState<Testimonial[]>([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<TestimonialForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [deleteTarget, setDeleteTarget] = useState<Testimonial | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchItems = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/services/testimonials');
      const data = await res.json();
      if (data.success) {
        setItems(data.data);
        setPageError(null);
      } else {
        setPageError(data.error || 'Failed to load client feedback');
      }
    } catch {
      setPageError('Failed to load client feedback');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchItems();
  }, [fetchItems]);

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

  const openEdit = (item: Testimonial) => {
    setEditingId(item.id);
    setForm(toForm(item));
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

  const updateField = <K extends keyof TestimonialForm>(key: K, value: TestimonialForm[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleAvatarSelected = async (file: File) => {
    setUploadError(null);
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/admin/services/projects/upload-image', { method: 'POST', body: fd });
      const data = await res.json();
      if (data.success) {
        updateField('avatarUrl', data.url);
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

  const saveItem = async () => {
    setFormError(null);
    if (!form.quote.trim() || !form.clientName.trim()) {
      setFormError('Quote and client name are required.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        quote: form.quote,
        clientName: form.clientName,
        clientRole: form.clientRole,
        company: form.company,
        avatarUrl: form.avatarUrl || null,
        isPublished: form.isPublished,
      };
      const res = await fetch(
        editingId
          ? `/api/admin/services/testimonials/${editingId}`
          : '/api/admin/services/testimonials',
        {
          method: editingId ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );
      const data = await res.json();
      if (data.success) {
        closeEditor();
        await fetchItems();
        flash(editingId ? 'Feedback updated.' : 'Feedback added.');
      } else {
        setFormError(data.error || 'Failed to save feedback.');
      }
    } catch {
      setFormError('Failed to save feedback. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/admin/services/testimonials/${deleteTarget.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        setItems((prev) => prev.filter((t) => t.id !== deleteTarget.id));
        flash('Feedback removed.');
      } else {
        setPageError(data.error || 'Failed to remove feedback.');
      }
    } catch {
      setPageError('Failed to remove feedback.');
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  const togglePublished = async (item: Testimonial) => {
    try {
      const res = await fetch(`/api/admin/services/testimonials/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isPublished: !item.isPublished }),
      });
      const data = await res.json();
      if (data.success) {
        setItems((prev) =>
          prev.map((t) => (t.id === item.id ? { ...t, isPublished: !item.isPublished } : t))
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
    if (target < 0 || target >= items.length) return;
    const reordered = [...items];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(target, 0, moved);

    const ids = reordered.map((t) => t.id);
    setItems(reordered.map((t, i) => ({ ...t, sortOrder: i })));

    const results = await Promise.all(
      ids.map((id, i) =>
        fetch(`/api/admin/services/testimonials/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sortOrder: i }),
        }).then((r) => r.json()).catch(() => ({ success: false }))
      )
    );
    if (results.some((r) => !r.success)) {
      setPageError('Order update failed — reloading.');
      await fetchItems();
    }
  };

  const sortedItems = useMemo(
    () => [...items].sort((a, b) => a.sortOrder - b.sortOrder),
    [items]
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1">
            <Link href="/admin-console/services" className="hover:text-primary">Services</Link>
            <span>/</span>
            <span className="text-foreground font-medium">Client Feedback</span>
          </div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <MessageSquare className="w-6 h-6 text-primary" /> Client Feedback
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Testimonials shown in the "Client Feedback" section of the Services page.
          </p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-white text-sm font-semibold hover:opacity-90 transition-opacity"
        >
          <Plus className="w-4 h-4" /> Add Feedback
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
          <Loader2 className="w-5 h-5 animate-spin mr-2" /> Loading feedback…
        </div>
      ) : sortedItems.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card/40 py-16 text-center">
          <MessageSquare className="w-10 h-10 text-muted-foreground/40 mx-auto mb-3" />
          <p className="text-sm font-medium text-foreground">No client feedback yet</p>
          <p className="text-xs text-muted-foreground mt-1">
            Add real client testimonials — they will appear on the Services page once published.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {sortedItems.map((item, index) => (
            <div
              key={item.id}
              className={`flex items-center gap-4 rounded-xl border bg-card p-4 ${
                item.isPublished ? 'border-border' : 'border-border/50 opacity-60'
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
                  disabled={index === sortedItems.length - 1}
                  className="disabled:opacity-30 hover:text-foreground transition-colors"
                  aria-label="Move down"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>
              </div>

              {item.avatarUrl ? (
                <img
                  src={item.avatarUrl}
                  alt=""
                  className="w-10 h-10 rounded-full object-cover ring-1 ring-border shrink-0"
                />
              ) : (
                <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center text-muted-foreground font-bold shrink-0">
                  {item.clientName.charAt(0).toUpperCase()}
                </div>
              )}

              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-sm text-foreground">{item.clientName}</span>
                  {!item.isPublished && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                      Unpublished
                    </span>
                  )}
                </div>
                {(item.clientRole || item.company) && (
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {[item.clientRole, item.company].filter(Boolean).join(', ')}
                  </p>
                )}
                <p className="text-xs text-muted-foreground/80 mt-0.5 line-clamp-1">&ldquo;{item.quote}&rdquo;</p>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => togglePublished(item)}
                  className="p-2 rounded-lg hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
                  title={item.isPublished ? 'Unpublish' : 'Publish'}
                >
                  {item.isPublished ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                </button>
                <button
                  onClick={() => openEdit(item)}
                  className="p-2 rounded-lg hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
                  title="Edit"
                >
                  <Pencil className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setDeleteTarget(item)}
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
                {editingId ? 'Edit Feedback' : 'Add Feedback'}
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
              {/* Avatar */}
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1.5">
                  Client Photo <span className="font-normal text-muted-foreground">(optional)</span>
                </label>
                <div className="flex items-center gap-3">
                  {form.avatarUrl ? (
                    <img
                      src={form.avatarUrl}
                      alt="Preview"
                      className="w-14 h-14 rounded-full object-cover ring-1 ring-border"
                    />
                  ) : (
                    <div className="w-14 h-14 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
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
                      {uploading ? 'Uploading…' : form.avatarUrl ? 'Replace photo' : 'Upload photo'}
                    </button>
                    {form.avatarUrl && (
                      <button
                        type="button"
                        onClick={() => updateField('avatarUrl', '')}
                        className="block text-xs text-muted-foreground hover:text-red-500 transition-colors"
                      >
                        Remove photo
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
                      if (file) handleAvatarSelected(file);
                    }}
                  />
                </div>
                {uploadError && <p className="text-xs text-red-500 mt-1.5">{uploadError}</p>}
              </div>

              {/* Quote */}
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1.5">
                  Quote <span className="text-red-500">*</span>
                </label>
                <textarea
                  value={form.quote}
                  onChange={(e) => updateField('quote', e.target.value)}
                  maxLength={QUOTE_MAX}
                  rows={4}
                  className="w-full rounded-lg border border-border bg-transparent px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 resize-none"
                  placeholder="What the client said about working with you"
                />
                <p className="text-[10px] text-muted-foreground mt-1 text-right">
                  {form.quote.length}/{QUOTE_MAX}
                </p>
              </div>

              {/* Client name / role / company */}
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1.5">
                  Client Name <span className="text-red-500">*</span>
                </label>
                <input
                  value={form.clientName}
                  onChange={(e) => updateField('clientName', e.target.value)}
                  maxLength={NAME_MAX}
                  className="w-full rounded-lg border border-border bg-transparent px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                  placeholder="e.g. Jane Sharma"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-foreground mb-1.5">Role</label>
                  <input
                    value={form.clientRole}
                    onChange={(e) => updateField('clientRole', e.target.value)}
                    maxLength={ROLE_MAX}
                    className="w-full rounded-lg border border-border bg-transparent px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                    placeholder="e.g. Founder"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-foreground mb-1.5">Company</label>
                  <input
                    value={form.company}
                    onChange={(e) => updateField('company', e.target.value)}
                    maxLength={COMPANY_MAX}
                    className="w-full rounded-lg border border-border bg-transparent px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                    placeholder="e.g. Acme Pvt Ltd"
                  />
                </div>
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
                  onClick={saveItem}
                  disabled={saving}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-primary text-white text-sm font-semibold hover:opacity-90 transition-opacity disabled:opacity-60"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  {editingId ? 'Save Changes' : 'Add Feedback'}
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
            <h3 className="font-semibold text-foreground mb-1">Remove feedback?</h3>
            <p className="text-sm text-muted-foreground mb-5">
              Feedback from <span className="font-medium text-foreground">{deleteTarget.clientName}</span> will
              be removed from the Services page. This cannot be undone.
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
