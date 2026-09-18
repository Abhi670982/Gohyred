'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  X,
  Loader2,
  Upload,
  Users,
  GripVertical,
  Eye,
  EyeOff,
  AlertTriangle,
  Image as ImageIcon,
} from 'lucide-react';

interface TeamMember {
  id: string;
  name: string;
  role: string;
  description: string;
  badge: string;
  photoUrl: string | null;
  linkedinUrl: string | null;
  twitterUrl: string | null;
  githubUrl: string | null;
  email: string | null;
  otherUrl: string | null;
  isActive: boolean;
  sortOrder: number;
}

interface MemberForm {
  name: string;
  role: string;
  description: string;
  badge: string;
  photoUrl: string;
  linkedinUrl: string;
  twitterUrl: string;
  githubUrl: string;
  email: string;
  otherUrl: string;
  isActive: boolean;
}

const EMPTY_FORM: MemberForm = {
  name: '',
  role: '',
  description: '',
  badge: '',
  photoUrl: '',
  linkedinUrl: '',
  twitterUrl: '',
  githubUrl: '',
  email: '',
  otherUrl: '',
  isActive: true,
};

const DESCRIPTION_MAX = 500;

function toForm(member: TeamMember): MemberForm {
  return {
    name: member.name,
    role: member.role,
    description: member.description,
    badge: member.badge ?? '',
    photoUrl: member.photoUrl ?? '',
    linkedinUrl: member.linkedinUrl ?? '',
    twitterUrl: member.twitterUrl ?? '',
    githubUrl: member.githubUrl ?? '',
    email: (member.email ?? '').replace(/^mailto:/, ''),
    otherUrl: member.otherUrl ?? '',
    isActive: member.isActive,
  };
}

export default function AdminAboutTeam() {
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Editor state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<MemberForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Photo upload state
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [deleteTarget, setDeleteTarget] = useState<TeamMember | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchMembers = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/about-team');
      const data = await res.json();
      if (data.success) {
        setMembers(data.data);
        setPageError(null);
      } else {
        setPageError(data.error || 'Failed to load team members');
      }
    } catch {
      setPageError('Failed to load team members');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchMembers();
  }, [fetchMembers]);

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setUploadError(null);
    setEditorOpen(true);
  };

  const openEdit = (member: TeamMember) => {
    setEditingId(member.id);
    setForm(toForm(member));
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

  const updateField = <K extends keyof MemberForm>(key: K, value: MemberForm[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handlePhotoSelected = async (file: File) => {
    setUploadError(null);
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/admin/about-team/upload-photo', { method: 'POST', body: fd });
      const data = await res.json();
      if (data.success) {
        updateField('photoUrl', data.url);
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

  const saveMember = async () => {
    setFormError(null);
    if (!form.name.trim() || !form.role.trim()) {
      setFormError('Name and role are required.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: form.name,
        role: form.role,
        description: form.description,
        badge: form.badge,
        photoUrl: form.photoUrl || null,
        linkedinUrl: form.linkedinUrl,
        twitterUrl: form.twitterUrl,
        githubUrl: form.githubUrl,
        email: form.email,
        otherUrl: form.otherUrl,
        isActive: form.isActive,
      };
      const res = await fetch(
        editingId ? `/api/admin/about-team/${editingId}` : '/api/admin/about-team',
        {
          method: editingId ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );
      const data = await res.json();
      if (data.success) {
        closeEditor();
        await fetchMembers();
        setNotice(editingId ? 'Team member updated.' : 'Team member added.');
        setTimeout(() => setNotice(null), 3000);
      } else {
        setFormError(data.error || 'Failed to save team member.');
      }
    } catch {
      setFormError('Failed to save team member. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/admin/about-team/${deleteTarget.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        setMembers((prev) => prev.filter((m) => m.id !== deleteTarget.id));
        setNotice('Team member removed.');
        setTimeout(() => setNotice(null), 3000);
      } else {
        setPageError(data.error || 'Failed to remove team member.');
      }
    } catch {
      setPageError('Failed to remove team member.');
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  const toggleActive = async (member: TeamMember) => {
    try {
      const res = await fetch(`/api/admin/about-team/${member.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !member.isActive }),
      });
      const data = await res.json();
      if (data.success) {
        setMembers((prev) =>
          prev.map((m) => (m.id === member.id ? { ...m, isActive: !member.isActive } : m))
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
    if (target < 0 || target >= members.length) return;
    const reordered = [...members];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(target, 0, moved);

    const ids = reordered.map((m) => m.id);
    // Optimistic reorder — sortOrder = array position
    setMembers(reordered.map((m, i) => ({ ...m, sortOrder: i })));

    const results = await Promise.all(
      ids.map((id, i) =>
        fetch(`/api/admin/about-team/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sortOrder: i }),
        }).then((r) => r.json()).catch(() => ({ success: false }))
      )
    );
    if (results.some((r) => !r.success)) {
      setPageError('Order update failed — reloading.');
      await fetchMembers();
    }
  };

  const sortedMembers = useMemo(
    () => [...members].sort((a, b) => a.sortOrder - b.sortOrder),
    [members]
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <Users className="w-6 h-6 text-primary" /> About Team
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Manage the team shown in the “Meet the Team” section of the public About page.
          </p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-white text-sm font-semibold hover:opacity-90 transition-opacity"
        >
          <Plus className="w-4 h-4" /> Add Team Member
        </button>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-sm px-4 py-2.5">
          {notice}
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
          <Loader2 className="w-5 h-5 animate-spin mr-2" /> Loading team…
        </div>
      ) : sortedMembers.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card/40 py-16 text-center">
          <Users className="w-10 h-10 text-muted-foreground/40 mx-auto mb-3" />
          <p className="text-sm font-medium text-foreground">No team members yet</p>
          <p className="text-xs text-muted-foreground mt-1">
            Add your first member — they will appear on the About page immediately.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {sortedMembers.map((member, index) => (
            <div
              key={member.id}
              className={`flex items-center gap-4 rounded-xl border bg-card p-4 ${
                member.isActive ? 'border-border' : 'border-border/50 opacity-60'
              }`}
            >
              <div className="flex flex-col gap-1 text-muted-foreground/60">
                <button
                  onClick={() => move(index, -1)}
                  disabled={index === 0}
                  className="disabled:opacity-30 hover:text-foreground transition-colors"
                  aria-label="Move up"
                >
                  <GripVertical className="w-4 h-4 -rotate-90" />
                </button>
                <button
                  onClick={() => move(index, 1)}
                  disabled={index === sortedMembers.length - 1}
                  className="disabled:opacity-30 hover:text-foreground transition-colors rotate-180"
                  aria-label="Move down"
                >
                  <GripVertical className="w-4 h-4 -rotate-90 rotate-180" />
                </button>
              </div>

              {member.photoUrl ? (
                <img
                  src={member.photoUrl}
                  alt={member.name}
                  className="w-12 h-12 rounded-full object-cover ring-1 ring-border"
                />
              ) : (
                <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center text-muted-foreground font-bold">
                  {member.name.charAt(0).toUpperCase()}
                </div>
              )}

              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-sm text-foreground">{member.name}</span>
                  {member.badge && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/25 font-semibold">
                      {member.badge}
                    </span>
                  )}
                  <span className="text-xs text-muted-foreground">· {member.role}</span>
                  {!member.isActive && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                      Hidden
                    </span>
                  )}
                </div>
                {member.description && (
                  <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1">
                    {member.description}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => toggleActive(member)}
                  className="p-2 rounded-lg hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
                  title={member.isActive ? 'Hide from About page' : 'Show on About page'}
                >
                  {member.isActive ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                </button>
                <button
                  onClick={() => openEdit(member)}
                  className="p-2 rounded-lg hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
                  title="Edit"
                >
                  <Pencil className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setDeleteTarget(member)}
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
                {editingId ? 'Edit Team Member' : 'Add Team Member'}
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
              {/* Photo */}
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1.5">
                  Profile Photo
                </label>
                <div className="flex items-center gap-3">
                  {form.photoUrl ? (
                    <img
                      src={form.photoUrl}
                      alt="Preview"
                      className="w-16 h-16 rounded-full object-cover ring-1 ring-border"
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
                      <ImageIcon className="w-6 h-6" />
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
                      {uploading ? 'Uploading…' : form.photoUrl ? 'Replace photo' : 'Upload photo'}
                    </button>
                    {form.photoUrl && (
                      <button
                        type="button"
                        onClick={() => updateField('photoUrl', '')}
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
                      if (file) handlePhotoSelected(file);
                    }}
                  />
                </div>
                {uploadError && <p className="text-xs text-red-500 mt-1.5">{uploadError}</p>}
              </div>

              {/* Name & role */}
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1.5">
                  Name <span className="text-red-500">*</span>
                </label>
                <input
                  value={form.name}
                  onChange={(e) => updateField('name', e.target.value)}
                  maxLength={80}
                  className="w-full rounded-lg border border-border bg-transparent px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                  placeholder="Full name"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1.5">
                  Role / Title <span className="text-red-500">*</span>
                </label>
                <input
                  value={form.role}
                  onChange={(e) => updateField('role', e.target.value)}
                  maxLength={100}
                  className="w-full rounded-lg border border-border bg-transparent px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                  placeholder="e.g. Co-Founder & Engineer"
                />
              </div>

              {/* Badge (optional, e.g. "Founder") */}
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1.5">
                  Badge <span className="font-normal text-muted-foreground">(optional — e.g. "Founder")</span>
                </label>
                <input
                  value={form.badge}
                  onChange={(e) => updateField('badge', e.target.value)}
                  maxLength={40}
                  className="w-full rounded-lg border border-border bg-transparent px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                  placeholder="Founder, CEO… (leave empty for none)"
                />
              </div>

              {/* Description */}
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1.5">
                  Short Description
                </label>
                <textarea
                  value={form.description}
                  onChange={(e) => updateField('description', e.target.value)}
                  maxLength={DESCRIPTION_MAX}
                  rows={3}
                  className="w-full rounded-lg border border-border bg-transparent px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 resize-none"
                  placeholder="One or two lines about this person"
                />
                <p className="text-[10px] text-muted-foreground mt-1 text-right">
                  {form.description.length}/{DESCRIPTION_MAX}
                </p>
              </div>

              {/* Social links */}
              <div className="space-y-3 pt-1">
                <label className="block text-xs font-semibold text-foreground">Social Links</label>
                {(
                  [
                    { key: 'linkedinUrl', label: 'LinkedIn', placeholder: 'https://linkedin.com/in/…' },
                    { key: 'twitterUrl', label: 'X / Twitter', placeholder: 'https://x.com/…' },
                    { key: 'githubUrl', label: 'GitHub', placeholder: 'https://github.com/…' },
                    { key: 'email', label: 'Email', placeholder: 'name@example.com' },
                    { key: 'otherUrl', label: 'Other link', placeholder: 'https://…' },
                  ] as const
                ).map((field) => (
                  <div key={field.key}>
                    <label className="block text-[11px] text-muted-foreground mb-1">
                      {field.label}
                    </label>
                    <input
                      value={form[field.key]}
                      onChange={(e) => updateField(field.key, e.target.value)}
                      maxLength={500}
                      className="w-full rounded-lg border border-border bg-transparent px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                      placeholder={field.placeholder}
                    />
                  </div>
                ))}
              </div>

              {/* Active toggle */}
              <label className="flex items-center gap-2.5 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => updateField('isActive', e.target.checked)}
                  className="w-4 h-4 accent-[var(--primary)]"
                />
                <span className="text-sm text-foreground">
                  Show on the public About page
                </span>
              </label>

              {formError && (
                <p className="text-xs text-red-500 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">
                  {formError}
                </p>
              )}

              <div className="flex gap-3 pt-2">
                <button
                  onClick={saveMember}
                  disabled={saving}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-primary text-white text-sm font-semibold hover:opacity-90 transition-opacity disabled:opacity-60"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  {editingId ? 'Save Changes' : 'Add Member'}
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
            <h3 className="font-semibold text-foreground mb-1">Remove team member?</h3>
            <p className="text-sm text-muted-foreground mb-5">
              <span className="font-medium text-foreground">{deleteTarget.name}</span> will be
              removed from the public About page. This cannot be undone.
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
