import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Download,
  Eye,
  FileText,
  Loader as Spinner,
  Lock,
  Search,
  X,
} from 'lucide-react';
import {
  downloadResourceFile,
  fetchResourceFile,
  fmtFileSize,
  loadResources,
  type LibraryResource,
} from '@/lib/library';
import { safeTrim } from '@/lib/strings';
import { subscribe } from '@/lib/snapshotStore';
import { isSandboxTeamId, loadActiveTeamMember } from '@/lib/teamViewing';
import { type TeamOnboardingRecord } from '@/lib/teamOnboarding';

const INPUT_CLASS =
  'min-h-[52px] w-full rounded-xl border border-white/10 bg-[#111111] px-4 text-base text-white placeholder:text-[#555555] outline-none transition-colors focus:border-[#FF1493]';

function visibleToMember(
  resources: LibraryResource[],
  memberId: string,
  sandbox: boolean
): LibraryResource[] {
  const id = safeTrim(memberId);
  if (!id) return [];
  return resources.filter((resource) => {
    if (resource.audienceScope !== 'team' && resource.audienceScope !== 'both') return false;
    if (sandbox) return true;
    return resource.assignedTeamMemberIds.includes(id);
  });
}

function fmtDdMmYyyy(iso: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${date.getFullYear()}`;
}

function fileKindLabel(resource: LibraryResource): string {
  const type = (resource.file_type || '').toLowerCase();
  const name = (resource.file_name || '').toLowerCase();
  if (type.includes('pdf') || name.endsWith('.pdf')) return 'PDF';
  if (type.startsWith('image/')) return 'Image';
  if (type.startsWith('video/')) return 'Video';
  if (type.startsWith('audio/')) return 'Audio';
  if (type.startsWith('text/') || /\.(txt|md|csv)$/.test(name)) return 'Text';
  return 'File';
}

const KIND_BADGE_CLASS: Record<string, string> = {
  PDF: 'border-[#FF1493]/30 bg-[#FF1493]/10 text-[#FF1493]',
  Image: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300',
  Video: 'border-sky-400/30 bg-sky-400/10 text-sky-300',
  Audio: 'border-amber-400/30 bg-amber-400/10 text-amber-300',
  Text: 'border-white/15 bg-white/5 text-[#cccccc]',
  File: 'border-white/15 bg-white/5 text-[#888888]',
};

/* ---------- Approval lock — only for genuinely unapproved applicants ---------- */

function ApprovalLock({ member }: { member: TeamOnboardingRecord | null }) {
  return (
    <div className="w-full space-y-6">
      <div>
        <h1 className="text-[25px] font-bold leading-tight text-white">Team Resources</h1>
        <p className="mt-2 text-base leading-relaxed text-[#888888]">
          Shared guides, SOPs and documents for Mini Cookies team members.
        </p>
      </div>
      <div className="flex min-h-[320px] flex-col items-center justify-center gap-3 rounded-2xl border border-white/10 bg-[#0A0A0A] p-10 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FF1493]/15 text-[#FF1493]">
          <Lock size={24} />
        </span>
        <p className="text-lg font-bold text-white">Application Submitted</p>
        <p className="max-w-sm text-base leading-relaxed text-[#888888]">
          Waiting for admin approval. Once your application is approved, the resources assigned to
          you will appear here.
        </p>
        <p className="text-xs text-[#666666]">
          Submitted on: {fmtDdMmYyyy(member?.submittedAt || '')}
        </p>
      </div>
    </div>
  );
}

/* ---------- Library body ---------- */

function TeamResourcesBody({ member, sandbox }: { member: TeamOnboardingRecord | null; sandbox: boolean }) {
  const [resources, setResources] = useState<LibraryResource[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ resource: LibraryResource; content: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const reload = useCallback(() => {
    loadResources().then((rows) => {
      setResources(rows);
      setLoaded(true);
    });
  }, []);

  useEffect(() => {
    reload();
    return subscribe(reload);
  }, [reload]);

  // Identity follows the NavDrawer "Viewing as" selector.
  const [memberId, setMemberId] = useState(() => safeTrim(member?.id));
  useEffect(() => {
    setMemberId(safeTrim(member?.id));
  }, [member?.id]);

  const visible = useMemo(
    () => visibleToMember(resources, memberId, sandbox),
    [resources, memberId, sandbox]
  );

  const categories = useMemo(() => {
    const byLower = new Map<string, string>();
    visible.forEach((r) => {
      const key = safeTrim(r.category).toLowerCase();
      if (key && !byLower.has(key)) byLower.set(key, safeTrim(r.category));
    });
    return [...byLower.values()].sort((a, b) => a.localeCompare(b));
  }, [visible]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return visible.filter((r) => {
      if (activeCategory && safeTrim(r.category).toLowerCase() !== activeCategory.toLowerCase())
        return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        safeTrim(r.file_name).toLowerCase().includes(q)
      );
    });
  }, [visible, activeCategory, query]);

  const grouped = useMemo(() => {
    const map = new Map<string, LibraryResource[]>();
    filtered.forEach((r) => {
      const key = safeTrim(r.category) || 'Uncategorised';
      const list = map.get(key.toLowerCase());
      if (list) list.push(r);
      else map.set(key.toLowerCase(), [r]);
    });
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [filtered]);

  const totalSize = visible.reduce((sum, r) => sum + (Number(r.file_size) || 0), 0);

  const handleView = async (resource: LibraryResource) => {
    setBusyId(resource.id);
    const file = await fetchResourceFile(resource.id);
    setBusyId(null);
    if (!file) return;
    const isPdf = (file.fileType || '').toLowerCase().includes('pdf');
    if (isPdf && file.content) {
      const binary = atob(file.content);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      window.open(url, '_blank');
      return;
    }
    setPreview({ resource, content: file.content });
  };

  const handleDownload = async (resource: LibraryResource) => {
    setBusyId(resource.id);
    const file = await fetchResourceFile(resource.id);
    setBusyId(null);
    if (!file) return;
    downloadResourceFile(resource, file.content, file.fileType);
  };

  if (!loaded) {
    return (
      <div className="flex min-h-[300px] items-center justify-center">
        <Spinner size={22} className="animate-spin text-[#FF1493]" />
      </div>
    );
  }

  return (
    <div className="w-full space-y-6">
      <div>
        <h1 className="text-[25px] font-bold leading-tight text-white">Team Resources</h1>
        <p className="mt-2 text-base leading-relaxed text-[#888888]">
          {sandbox
            ? 'Sandbox preview — every team-scoped resource is shown so the page can be inspected.'
            : 'Guides, SOPs and documents assigned to you by the Mini Cookies team.'}
        </p>
      </div>

      {visible.length === 0 ? (
        <div className="flex min-h-[320px] flex-col items-center justify-center gap-3 rounded-2xl border border-white/10 bg-[#0A0A0A] p-10 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FF1493]/15 text-[#FF1493]">
            <BookOpen size={24} />
          </span>
          <p className="text-lg font-bold text-white">No resources yet</p>
          <p className="max-w-sm text-base leading-relaxed text-[#888888]">
            Nothing has been assigned to you so far. Files the agency uploads for the team will
            appear here automatically.
          </p>
        </div>
      ) : (
        <>
          <div className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-5">
            <div className="relative">
              <Search
                size={18}
                className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#666666]"
              />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search your resources..."
                className={INPUT_CLASS + ' pl-11'}
              />
              {query && (
                <button
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-2 text-[#888888] hover:text-white"
                >
                  <X size={16} />
                </button>
              )}
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                onClick={() => setActiveCategory(null)}
                className={
                  'rounded-full border px-4 py-2 text-xs font-semibold transition-colors ' +
                  (activeCategory === null
                    ? 'border-[#FF1493] bg-[#FF1493] text-white'
                    : 'border-white/10 bg-[#111111] text-[#888888] hover:border-white/25 hover:text-white')
                }
              >
                All Resources
              </button>
              {categories.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setActiveCategory((prev) => (prev === cat ? null : cat))}
                  className={
                    'rounded-full border px-4 py-2 text-xs font-semibold transition-colors ' +
                    (activeCategory === cat
                      ? 'border-[#FF1493] bg-[#FF1493] text-white'
                      : 'border-white/10 bg-[#111111] text-[#888888] hover:border-white/25 hover:text-white')
                  }
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            {[
              { label: 'Your Resources', value: String(visible.length) },
              { label: 'Categories', value: String(categories.length) },
              { label: 'Total Size', value: totalSize > 0 ? fmtFileSize(totalSize) : '—' },
            ].map((kpi) => (
              <div key={kpi.label} className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-5">
                <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#888888]">
                  {kpi.label}
                </p>
                <p className="mt-2 text-2xl font-bold text-white">{kpi.value}</p>
              </div>
            ))}
          </div>

          {grouped.length === 0 ? (
            <div className="flex min-h-[200px] flex-col items-center justify-center gap-2 rounded-2xl border border-white/10 bg-[#0A0A0A] p-10 text-center">
              <Search size={22} className="text-[#666666]" />
              <p className="text-base font-medium text-white">No resources match your search</p>
              <p className="text-sm text-[#666666]">
                Try a different word, or clear the filters above.
              </p>
            </div>
          ) : (
            grouped.map(([categoryKey, rows]) => (
              <section
                key={categoryKey}
                className="overflow-hidden rounded-2xl border border-white/10 bg-[#0A0A0A]"
              >
                <div className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
                  <h2 className="text-base font-bold text-white">{rows[0].category}</h2>
                  <span className="rounded-full border border-[#FF1493]/30 bg-[#FF1493]/10 px-3 py-1 text-xs font-bold text-[#FF1493]">
                    {rows.length} file{rows.length === 1 ? '' : 's'}
                  </span>
                </div>
                <div className="divide-y divide-white/10">
                  {rows.map((resource) => (
                    <div key={resource.id} className="flex items-start gap-4 p-5">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#FF1493]/15 text-[#FF1493]">
                        <FileText size={19} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-bold text-white">{resource.title}</h3>
                          <span
                            className={
                              'rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ' +
                              (KIND_BADGE_CLASS[fileKindLabel(resource)] || KIND_BADGE_CLASS.File)
                            }
                          >
                            {fileKindLabel(resource)}
                          </span>
                        </div>
                        {resource.description && (
                          <p className="mt-1 text-sm leading-relaxed text-[#888888]">
                            {resource.description}
                          </p>
                        )}
                        <p className="mt-2 text-xs text-[#666666]">
                          {safeTrim(resource.file_name) || 'Untitled file'} ·{' '}
                          {fmtFileSize(resource.file_size)} · Uploaded{' '}
                          {fmtDdMmYyyy(resource.created_at)}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
                        <button
                          onClick={() => handleView(resource)}
                          disabled={busyId === resource.id}
                          className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#FF1493] px-4 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                        >
                          {busyId === resource.id ? (
                            <Spinner size={16} className="animate-spin" />
                          ) : (
                            <Eye size={16} />
                          )}
                          View
                        </button>
                        <button
                          onClick={() => handleDownload(resource)}
                          disabled={busyId === resource.id}
                          className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#111111] px-4 text-sm font-semibold text-white transition-colors hover:border-white/25 disabled:opacity-50"
                        >
                          <Download size={16} />
                          Download
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ))
          )}
        </>
      )}

      {preview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="relative w-full max-w-2xl rounded-2xl border border-white/10 bg-[#0A0A0A] p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-lg font-bold text-white">{preview.resource.title}</h2>
              <button
                onClick={() => setPreview(null)}
                aria-label="Close preview"
                className="rounded-lg p-2 text-[#888888] transition-colors hover:bg-white/5 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>
            <pre className="mt-5 max-h-[50vh] overflow-auto whitespace-pre-wrap rounded-xl border border-white/10 bg-[#111111] p-4 text-xs leading-relaxed text-[#888888]">
              {preview.content}
            </pre>
            <button
              onClick={() => handleDownload(preview.resource)}
              className="mt-5 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#FF1493] px-5 text-base font-semibold text-white transition-opacity hover:opacity-90"
            >
              <Download size={17} /> Download File
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------- Page ---------- */

export default function TeamResources() {
  const [member, setMember] = useState<TeamOnboardingRecord | null>(() => loadActiveTeamMember());
  useEffect(() => {
    const sync = () => setMember(loadActiveTeamMember());
    sync();
    window.addEventListener('focus', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('focus', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  if (member && member.status !== 'approved') {
    return <ApprovalLock member={member} />;
  }

  const sandbox = member ? isSandboxTeamId(member.id) : false;
  return <TeamResourcesBody member={member} sandbox={sandbox} />;
}
