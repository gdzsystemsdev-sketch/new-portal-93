import { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  CloudUpload as UploadCloud,
  Loader as Loader2,
  Trash2,
  FileText,
  PencilLine,
  Plus,
  Search,
  Check,
  Users,
  ChevronDown,
} from 'lucide-react';
import { loadCreators } from '@/lib/creatorStore';
import { loadTeamRecords, TEAM_ROLES } from '@/lib/teamOnboarding';
import {
  RESOURCE_CATEGORIES,
  AUDIENCE_SCOPES,
  AUDIENCE_LABEL,
  addCustomCategory,
  loadCustomCategories,
  readUploadFile,
  fmtFileSize,
  type AudienceScope,
  type LibraryResource,
  type NewResourceInput,
  type ResourceCategory,
} from '@/lib/library';

interface UploadResourceModalProps {
  open: boolean;
  existing: LibraryResource | null;
  onClose: () => void;
  onCreate: (input: NewResourceInput) => Promise<boolean>;
  onUpdate: (id: string, patch: Partial<NewResourceInput>) => Promise<boolean>;
  onDelete: (id: string) => Promise<void>;
}

const MAX_FILE_BYTES = 10 * 1024 * 1024;

interface ModelOption {
  id: string;
  name: string;
}

interface TeamOption {
  id: string;
  name: string;
  role: string;
}

export default function UploadResourceModal({
  open,
  existing,
  onClose,
  onCreate,
  onUpdate,
  onDelete,
}: UploadResourceModalProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<string>('Onboarding');
  const [customCategories, setCustomCategories] = useState<string[]>([]);
  const [newCategory, setNewCategory] = useState('');

  const [audienceScope, setAudienceScope] = useState<AudienceScope>('models');
  const [assignedModelIds, setAssignedModelIds] = useState<string[]>([]);
  const [assignedTeamMemberIds, setAssignedTeamMemberIds] = useState<string[]>([]);
  const [modelQuery, setModelQuery] = useState('');
  const [teamQuery, setTeamQuery] = useState('');
  const [teamRoleFilter, setTeamRoleFilter] = useState<string>('all');
  const [modelsOpen, setModelsOpen] = useState(false);
  const [teamOpen, setTeamOpen] = useState(false);

  const [models, setModels] = useState<ModelOption[]>([]);
  const [teamMembers, setTeamMembers] = useState<TeamOption[]>([]);

  const [file, setFile] = useState<{ name: string; type: string; size: number; content: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setCustomCategories(loadCustomCategories());
    let cancelled = false;
    (async () => {
      const { creators } = await loadCreators();
      if (cancelled) return;
      setModels(
        creators
          .map((c) => ({ id: c.id, name: c.display_name || c.handle }))
          .filter((c) => c.id && c.name)
      );
    })();
    setTeamMembers(
      loadTeamRecords()
        .filter((record) => record.status === 'approved')
        .map((record) => ({
          id: record.id,
          name: record.fullName,
          role: record.roles[0] || record.requestedRole || '',
        }))
        .filter((m) => m.id && m.name)
    );
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (existing) {
      setTitle(existing.title);
      setDescription(existing.description);
      setCategory(existing.category || 'Onboarding');
      setAudienceScope(existing.audienceScope ?? 'models');
      setAssignedModelIds(existing.assignedModelIds ?? []);
      setAssignedTeamMemberIds(existing.assignedTeamMemberIds ?? []);
      setFile(null);
    } else {
      setTitle('');
      setDescription('');
      setCategory('Onboarding');
      setAudienceScope('models');
      setAssignedModelIds([]);
      setAssignedTeamMemberIds([]);
      setFile(null);
    }
    setModelQuery('');
    setTeamQuery('');
    setTeamRoleFilter('all');
    setModelsOpen(false);
    setTeamOpen(false);
    setNewCategory('');
    setError(null);
  }, [open, existing]);

  if (!open) return null;

  const fieldClass =
    'w-full rounded-lg border border-white/10 bg-black/50 px-3 py-2.5 text-sm text-white placeholder:text-[#555555] outline-none transition-colors focus:border-[#FF1493]/60';

  const allCategories: string[] = [...RESOURCE_CATEGORIES, ...customCategories];

  const acceptFile = async (incoming: File | null | undefined) => {
    if (!incoming) return;
    if (incoming.size > MAX_FILE_BYTES) {
      setError('That file is larger than 10 MB. Please upload a smaller file.');
      return;
    }
    setError(null);
    setReading(true);
    try {
      const read = await readUploadFile(incoming);
      setFile(read);
      if (!title.trim()) setTitle(incoming.name.replace(/\.[^.]+$/, ''));
    } catch {
      setError('Could not read that file. Please try again.');
    } finally {
      setReading(false);
    }
  };

  const handleAddCategory = () => {
    const next = addCustomCategory(newCategory);
    setCustomCategories(next);
    const trimmed = newCategory.trim();
    if (trimmed) setCategory(trimmed);
    setNewCategory('');
  };

  const toggleId = (list: string[], id: string): string[] =>
    list.includes(id) ? list.filter((entry) => entry !== id) : [...list, id];

  const filteredModels = useMemo(() => {
    const term = modelQuery.trim().toLowerCase();
    if (!term) return models;
    return models.filter((m) => m.name.toLowerCase().includes(term));
  }, [models, modelQuery]);

  const filteredTeam = useMemo(() => {
    const term = teamQuery.trim().toLowerCase();
    return teamMembers.filter((m) => {
      if (teamRoleFilter !== 'all' && m.role !== teamRoleFilter) return false;
      if (!term) return true;
      return m.name.toLowerCase().includes(term) || m.role.toLowerCase().includes(term);
    });
  }, [teamMembers, teamQuery, teamRoleFilter]);

  const modelLabel = (id: string) => models.find((m) => m.id === id)?.name ?? id;
  const teamLabel = (id: string) => teamMembers.find((m) => m.id === id)?.name ?? id;

  const valid = title.trim() !== '' && (existing !== null || file !== null);

  const handleSave = async () => {
    if (saving || !valid) return;
    setSaving(true);
    setError(null);
    const base = {
      title: title.trim(),
      description: description.trim(),
      category,
      audienceScope,
      assignedModelIds: audienceScope === 'team' ? [] : assignedModelIds,
      assignedTeamMemberIds: audienceScope === 'models' ? [] : assignedTeamMemberIds,
    };
    const ok =
      existing !== null
        ? await onUpdate(existing.id, base)
        : file !== null &&
          (await onCreate({
            ...base,
            file_name: file.name,
            file_type: file.type,
            file_size: file.size,
            file_content: file.content,
          }));
    setSaving(false);
    if (ok) {
      onClose();
    } else {
      setError('Could not save the resource. Please try again.');
    }
  };

  const handleDelete = async () => {
    if (!existing || deleting) return;
    setDeleting(true);
    await onDelete(existing.id);
    setDeleting(false);
    onClose();
  };

  const chipClass = (active: boolean) =>
    'rounded-lg border px-3 py-2 text-xs transition-colors ' +
    (active
      ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
      : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={existing ? 'Edit resource' : 'Upload resource'}
        className="relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-white/10 bg-[#0A0A0A] p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between">
          <div>
            <h3 className="text-lg font-semibold text-white">{existing ? 'Edit Resource' : 'Upload Resource / PDF'}</h3>
            <p className="mt-1 text-xs text-[#888888]">
              {existing
                ? 'Update the title, description, category, or audience.'
                : 'Add a guide, script, or setup document to the library.'}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-2 text-[#888888] transition-colors hover:bg-white/5 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        {!existing && (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              acceptFile(e.dataTransfer.files?.[0]);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={
              'mt-6 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-7 text-center transition-colors ' +
              (dragging ? 'border-[#FF1493] bg-[#FF1493]/10' : 'border-white/15 bg-black/40 hover:border-white/30')
            }
          >
            <UploadCloud size={24} className="text-[#FF1493]" />
            {reading ? (
              <p className="flex items-center gap-2 text-sm text-[#888888]">
                <Loader2 size={14} className="animate-spin" /> Reading file...
              </p>
            ) : file ? (
              <>
                <p className="flex items-center gap-2 text-sm text-white">
                  <FileText size={14} className="shrink-0 text-[#FF1493]" />
                  <span className="max-w-[240px] truncate">{file.name}</span>
                </p>
                <p className="text-xs text-[#888888]">{fmtFileSize(file.size)} — click to replace</p>
              </>
            ) : (
              <>
                <p className="text-sm text-white">Drag and drop a PDF or file here</p>
                <p className="text-xs text-[#888888]">or click to browse — up to 10 MB</p>
              </>
            )}
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              onChange={(e) => {
                acceptFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </div>
        )}

        <div className="mt-6 space-y-4">
          <div>
            <label className="mb-1.5 block text-xs text-[#888888]">Title</label>
            <input
              className={fieldClass}
              placeholder="e.g. New Creator Onboarding Guide"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs text-[#888888]">Description</label>
            <textarea
              className={fieldClass + ' min-h-[70px] resize-y'}
              placeholder="One or two lines describing what this resource covers"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs text-[#888888]">Category</label>
            <div className="flex flex-wrap gap-2">
              {allCategories.map((c) => (
                <button key={c} onClick={() => setCategory(c)} className={chipClass(category === c)}>
                  {c}
                </button>
              ))}
            </div>
            <div className="mt-2 flex gap-2">
              <input
                className={fieldClass}
                placeholder="+ Add / Type Category (e.g. Chatter Scripts)"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCategory();
                  }
                }}
              />
              <button
                onClick={handleAddCategory}
                disabled={!newCategory.trim()}
                className="flex shrink-0 items-center gap-1.5 rounded-lg border border-[#FF1493]/40 bg-[#FF1493]/10 px-3 py-2.5 text-xs font-medium text-[#FF1493] transition-colors hover:bg-[#FF1493]/20 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Plus size={13} />
                Add
              </button>
            </div>
          </div>
          <div>
            <label className="mb-1.5 block text-xs text-[#888888]">Target Audience</label>
            <div className="grid grid-cols-3 gap-2">
              {AUDIENCE_SCOPES.map((scope) => (
                <button
                  key={scope}
                  onClick={() => setAudienceScope(scope)}
                  className={
                    'rounded-lg border px-3 py-2 text-xs transition-colors ' +
                    (audienceScope === scope
                      ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
                      : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white')
                  }
                >
                  {AUDIENCE_LABEL[scope]}
                </button>
              ))}
            </div>
          </div>

          {(audienceScope === 'models' || audienceScope === 'both') && (
            <div className="relative rounded-xl border border-white/10 bg-[#111111] p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-xs font-medium text-white">
                  <Users size={13} className="text-[#FF1493]" />
                  Assigned Models
                  <span className="rounded-full border border-[#FF1493]/30 bg-[#FF1493]/10 px-2 py-0.5 text-[10px] text-[#FF1493]">
                    {assignedModelIds.length}
                  </span>
                </p>
                <div className="flex gap-2">
                  <button
                    onClick={() => setAssignedModelIds(models.map((m) => m.id))}
                    className="rounded-full border border-white/10 bg-black/40 px-2.5 py-1 text-[10px] text-[#888888] transition-colors hover:border-[#FF1493]/50 hover:text-white"
                  >
                    Select All Models
                  </button>
                  <button
                    onClick={() => setAssignedModelIds([])}
                    className="rounded-full border border-white/10 bg-black/40 px-2.5 py-1 text-[10px] text-[#888888] transition-colors hover:border-white/25 hover:text-white"
                  >
                    Clear
                  </button>
                </div>
              </div>
              <button
                onClick={() => setModelsOpen((v) => !v)}
                className="mt-2 flex w-full items-center justify-between rounded-lg border border-white/10 bg-black/50 px-3 py-2.5 text-sm text-[#888888] transition-colors hover:border-white/25"
              >
                {assignedModelIds.length === 0
                  ? 'No models assigned'
                  : assignedModelIds.length <= 2
                    ? assignedModelIds.map(modelLabel).join(', ')
                    : `${assignedModelIds.length} models selected`}
                <ChevronDown size={14} className={modelsOpen ? 'rotate-180 transition-transform' : 'transition-transform'} />
              </button>
              {modelsOpen && (
                <div className="mt-2 space-y-2">
                  <div className="relative">
                    <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#666666]" />
                    <input
                      value={modelQuery}
                      onChange={(e) => setModelQuery(e.target.value)}
                      placeholder="Search models..."
                      className="w-full rounded-lg border border-white/10 bg-black/50 py-2 pl-8 pr-3 text-xs text-white placeholder:text-[#555555] outline-none focus:border-[#FF1493]/60"
                    />
                  </div>
                  <div className="max-h-40 space-y-1 overflow-y-auto">
                    {filteredModels.length === 0 ? (
                      <p className="px-2 py-2 text-xs text-[#666666]">No models match that search</p>
                    ) : (
                      filteredModels.map((m) => {
                        const selected = assignedModelIds.includes(m.id);
                        return (
                          <button
                            key={m.id}
                            onClick={() => setAssignedModelIds((prev) => toggleId(prev, m.id))}
                            className={
                              'flex w-full items-center justify-between rounded-lg border px-3 py-2 text-xs transition-colors ' +
                              (selected
                                ? 'border-[#FF1493]/40 bg-[#FF1493]/10 text-white'
                                : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white')
                            }
                          >
                            {m.name}
                            {selected && <Check size={13} className="text-[#FF1493]" />}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {(audienceScope === 'team' || audienceScope === 'both') && (
            <div className="relative rounded-xl border border-white/10 bg-[#111111] p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-xs font-medium text-white">
                  <Users size={13} className="text-sky-300" />
                  Assigned Team
                  <span className="rounded-full border border-sky-400/30 bg-sky-400/10 px-2 py-0.5 text-[10px] text-sky-300">
                    {assignedTeamMemberIds.length}
                  </span>
                </p>
                <div className="flex gap-2">
                  <button
                    onClick={() => setAssignedTeamMemberIds(filteredTeam.map((m) => m.id))}
                    className="rounded-full border border-white/10 bg-black/40 px-2.5 py-1 text-[10px] text-[#888888] transition-colors hover:border-sky-400/50 hover:text-white"
                  >
                    Select All Team
                  </button>
                  <button
                    onClick={() => setAssignedTeamMemberIds([])}
                    className="rounded-full border border-white/10 bg-black/40 px-2.5 py-1 text-[10px] text-[#888888] transition-colors hover:border-white/25 hover:text-white"
                  >
                    Clear
                  </button>
                </div>
              </div>
              <div className="mt-2 flex items-center gap-2">
                <select
                  value={teamRoleFilter}
                  onChange={(e) => setTeamRoleFilter(e.target.value)}
                  className="rounded-lg border border-white/10 bg-black/50 px-3 py-2 text-xs text-white outline-none focus:border-[#FF1493]/60"
                >
                  <option value="all">All Roles</option>
                  {TEAM_ROLES.map((role) => (
                    <option key={role} value={role}>
                      {role}
                    </option>
                  ))}
                </select>
                <button
                  onClick={() => setTeamOpen((v) => !v)}
                  className="flex flex-1 items-center justify-between rounded-lg border border-white/10 bg-black/50 px-3 py-2 text-sm text-[#888888] transition-colors hover:border-white/25"
                >
                  {assignedTeamMemberIds.length === 0
                    ? 'No team members assigned'
                    : assignedTeamMemberIds.length <= 2
                      ? assignedTeamMemberIds.map(teamLabel).join(', ')
                      : `${assignedTeamMemberIds.length} team members selected`}
                  <ChevronDown size={14} className={teamOpen ? 'rotate-180 transition-transform' : 'transition-transform'} />
                </button>
              </div>
              {teamOpen && (
                <div className="mt-2 space-y-2">
                  <div className="relative">
                    <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#666666]" />
                    <input
                      value={teamQuery}
                      onChange={(e) => setTeamQuery(e.target.value)}
                      placeholder="Search team members..."
                      className="w-full rounded-lg border border-white/10 bg-black/50 py-2 pl-8 pr-3 text-xs text-white placeholder:text-[#555555] outline-none focus:border-[#FF1493]/60"
                    />
                  </div>
                  <div className="max-h-40 space-y-1 overflow-y-auto">
                    {filteredTeam.length === 0 ? (
                      <p className="px-2 py-2 text-xs text-[#666666]">No team members match that search or role</p>
                    ) : (
                      filteredTeam.map((m) => {
                        const selected = assignedTeamMemberIds.includes(m.id);
                        return (
                          <button
                            key={m.id}
                            onClick={() => setAssignedTeamMemberIds((prev) => toggleId(prev, m.id))}
                            className={
                              'flex w-full items-center justify-between rounded-lg border px-3 py-2 text-xs transition-colors ' +
                              (selected
                                ? 'border-sky-400/40 bg-sky-400/10 text-white'
                                : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white')
                            }
                          >
                            <span>
                              {m.name}
                              {m.role && <span className="ml-2 text-[10px] text-[#666666]">{m.role}</span>}
                            </span>
                            {selected && <Check size={13} className="text-sky-300" />}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {existing && (
            <p className="flex items-center gap-2 rounded-lg border border-white/10 bg-[#111111] px-3 py-2.5 text-xs text-[#888888]">
              <FileText size={13} className="shrink-0 text-[#FF1493]" />
              {existing.file_name} — file cannot be replaced; delete and re-upload to change it
            </p>
          )}
        </div>

        {error && <p className="mt-4 text-xs text-red-400">{error}</p>}

        <div className="mt-6 flex items-center justify-between gap-3">
          {existing ? (
            <button
              onClick={handleDelete}
              disabled={deleting || saving}
              className="flex items-center gap-1.5 rounded-lg border border-red-400/30 bg-red-400/10 px-3 py-2.5 text-sm text-red-300 transition-colors hover:border-red-400/60 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Trash2 size={14} />
              {deleting ? 'Removing...' : 'Delete Resource'}
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-3">
            <button
              onClick={onClose}
              className="rounded-lg px-4 py-2.5 text-sm text-[#888888] transition-colors hover:bg-white/5 hover:text-white"
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              disabled={!valid || saving}
              className="flex items-center gap-2 rounded-lg bg-[#FF1493] px-4 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : existing ? <PencilLine size={14} /> : null}
              {saving ? 'Saving...' : existing ? 'Save Changes' : 'Upload Resource'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
