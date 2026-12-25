import { supabase } from '@/lib/supabase';
import { readKV, writeKV } from '@/lib/snapshotStore';
import { safeTrim } from '@/lib/strings';

export const RESOURCE_CATEGORIES = [
  'Onboarding',
  'Platform Compliance',
  'Technical Setup',
  'Streaming Performance',
] as const;
export type ResourceCategory = (typeof RESOURCE_CATEGORIES)[number];

/* ---------- Custom (admin-typed) categories ---------- */

const CUSTOM_CATEGORIES_KEY = 'minicookies_library_custom_categories';

export function loadCustomCategories(): string[] {
  const parsed = readKV<unknown>(CUSTOM_CATEGORIES_KEY, []);
  if (!Array.isArray(parsed)) return [];
  return parsed.map((entry) => safeTrim(entry)).filter(Boolean);
}

export function addCustomCategory(name: string): string[] {
  const trimmed = safeTrim(name);
  const existing = loadCustomCategories();
  if (!trimmed) return existing;
  const lower = trimmed.toLowerCase();
  const isPreset = RESOURCE_CATEGORIES.some((entry) => entry.toLowerCase() === lower);
  if (isPreset || existing.some((entry) => entry.toLowerCase() === lower)) return existing;
  const next = [trimmed, ...existing];
  writeKV(CUSTOM_CATEGORIES_KEY, next);
  return next;
}

/* ---------- Target audience ---------- */

export const AUDIENCE_SCOPES = ['models', 'team', 'both'] as const;
export type AudienceScope = (typeof AUDIENCE_SCOPES)[number];

export const AUDIENCE_LABEL: Record<AudienceScope, string> = {
  models: 'Models',
  team: 'Team',
  both: 'Both',
};

export const AUDIENCE_PILL_CLASS: Record<AudienceScope, string> = {
  models: 'border-[#FF1493]/30 bg-[#FF1493]/10 text-[#FF1493]',
  team: 'border-sky-400/30 bg-sky-400/10 text-sky-300',
  both: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300',
};

export const CATEGORY_PILL_CLASS: Record<ResourceCategory, string> = {
  Onboarding: 'border-sky-400/30 bg-sky-400/10 text-sky-300',
  'Platform Compliance': 'border-amber-400/30 bg-amber-400/10 text-amber-300',
  'Technical Setup': 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300',
  'Streaming Performance': 'border-[#FF1493]/30 bg-[#FF1493]/10 text-[#FF1493]',
};

export interface LibraryResource {
  id: string;
  title: string;
  description: string;
  category: ResourceCategory | string;
  audienceScope: AudienceScope;
  /** Explicit model assignment — empty array = none assigned. */
  assignedModelIds: string[];
  /** Explicit team-member assignment — empty array = none assigned. */
  assignedTeamMemberIds: string[];
  file_name: string;
  file_type: string;
  file_size: number;
  file_content: string;
  created_at: string;
  updated_at: string;
}

export interface NewResourceInput {
  title: string;
  description: string;
  category: string;
  audienceScope: AudienceScope;
  assignedModelIds: string[];
  assignedTeamMemberIds: string[];
  file_name: string;
  file_type: string;
  file_size: number;
  file_content: string;
}

function stringListValue(value: unknown): string[] {
  return Array.isArray(value) ? value.map((entry) => safeTrim(entry)).filter(Boolean) : [];
}

/* Legacy rows stored `visibility` ('all_creators' / 'onboarding_only') —
   both map onto the Models audience so nothing is lost on migration. */
function normalizeResource(row: Record<string, unknown>): LibraryResource {
  const scopeRaw = safeTrim(row.audienceScope);
  const audienceScope = (AUDIENCE_SCOPES as readonly string[]).includes(scopeRaw)
    ? (scopeRaw as AudienceScope)
    : 'models';
  return {
    id: safeTrim(row.id),
    title: safeTrim(row.title),
    description: safeTrim(row.description),
    category: safeTrim(row.category) || 'Onboarding',
    audienceScope,
    assignedModelIds: stringListValue(row.assignedModelIds),
    assignedTeamMemberIds: stringListValue(row.assignedTeamMemberIds),
    file_name: safeTrim(row.file_name),
    file_type: safeTrim(row.file_type) || 'application/octet-stream',
    file_size: Number(row.file_size) || 0,
    file_content: safeTrim(row.file_content),
    created_at: safeTrim(row.created_at),
    updated_at: safeTrim(row.updated_at),
  };
}

export async function loadResources(): Promise<LibraryResource[]> {
  const { data, error } = await supabase
    .from('library_resources')
    .select('id, title, description, category, audienceScope, assignedModelIds, assignedTeamMemberIds, file_name, file_type, file_size, created_at, updated_at')
    .order('created_at', { ascending: false });
  if (error || !data) return [];
  return (data as Record<string, unknown>[]).map(normalizeResource);
}

export async function insertResource(input: NewResourceInput): Promise<LibraryResource | null> {
  const { data, error } = await supabase.from('library_resources').insert(input).select().single();
  if (error || !data) return null;
  return data as LibraryResource;
}

export async function updateResource(
  id: string,
  patch: Partial<NewResourceInput>
): Promise<LibraryResource | null> {
  const { data, error } = await supabase
    .from('library_resources')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('id, title, description, category, audienceScope, assignedModelIds, assignedTeamMemberIds, file_name, file_type, file_size, created_at, updated_at')
    .single();
  if (error || !data) return null;
  return data as LibraryResource;
}

export async function deleteResource(id: string): Promise<boolean> {
  const { error } = await supabase.from('library_resources').delete().eq('id', id);
  return !error;
}

export async function fetchResourceFile(id: string): Promise<{ fileName: string; fileType: string; content: string } | null> {
  const { data, error } = await supabase
    .from('library_resources')
    .select('file_name, file_type, file_content')
    .eq('id', id)
    .maybeSingle();
  if (error || !data) return null;
  return { fileName: data.file_name, fileType: data.file_type, content: data.file_content };
}

function bytesToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export async function readUploadFile(file: File): Promise<{
  name: string;
  type: string;
  size: number;
  content: string;
}> {
  const buffer = await file.arrayBuffer();
  return {
    name: file.name,
    type: file.type || 'application/octet-stream',
    size: file.size,
    content: bytesToBase64(buffer),
  };
}

export function downloadResourceFile(
  resource: Pick<LibraryResource, 'id' | 'file_name'>,
  content: string,
  fileType: string
) {
  const binary = atob(content);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const blob = new Blob([bytes], { type: fileType || 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = resource.file_name;
  a.click();
  URL.revokeObjectURL(url);
}

export function fmtFileSize(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

export function fmtUploadDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
