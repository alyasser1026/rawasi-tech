"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from '@/components/authGuard';
import { useOptionalCompany } from '@/lib/CompanyContext';
import { marketingDraftKey, acknowledgeDraft, type MarketingDraft } from '@/lib/marketing/workspace-draft';
import { useWorkspaceDraft } from '@/lib/marketing/use-workspace-draft';
import { marketingRequest } from '@/lib/marketing/client-request';
import './marketing-studio.css';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clapperboard,
  Copy,
  Download,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Layers,
  Megaphone,
  Mic,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  Video,
  Wand2,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  ACCEPTANCE_ITEMS,
  AUDIENCE_SEGMENTS,
  BRAND_PROFILES,
  buildAgentMasterPrompt,
  buildEditingVfxPrompt,
  buildProductionPackMarkdown,
  buildUtmUrl,
  computeProductionPlan,
  CONTENT_GOALS,
  extractHexColors,
  extractProjectMeta,
  extractSceneMeta,
  getPlatformCapability,
  IMAGE_PLATFORMS,
  isEndKeyframeStale,
  mergePlatformCatalog,
  mergeProjectMeta,
  mergeSceneMeta,
  OUTPUT_TYPES,
  parseReplicateAvatarUrl,
  QUALITY_GATES,
  SCENE_TRANSITIONS,
  SKILLS_CATALOG,
  SOCIAL_PLATFORMS,
  SOURCE_PATHS,
  VIDEO_PLATFORMS,
  type AudienceSegmentId,
  type BrandProfileId,
  type ContentGoalId,
  type GateStatus,
  type OutputTypeId,
  type PlatformCapability,
  type SourcePathId,
} from '@/lib/marketing/production-guide';

interface CampaignRow {
  id: string;
  code: string;
  name: string;
  objective: string;
  target_audience: string;
  platforms: string[];
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
  landing_url: string;
  planned_budget: number;
  actual_spend: number;
  currency: string;
  start_date: string | null;
  end_date: string | null;
  status: 'draft' | 'active' | 'paused' | 'completed' | 'archived';
  claims_verified: boolean;
  claims_notes: string;
  notes: string;
  projects_count?: number;
  media_count?: number;
}

interface IdentityAssetRow {
  id: string;
  asset_code: string;
  kind: 'character' | 'product' | 'environment' | 'voice';
  name: string;
  version: number;
  description: string;
  fixed_traits: string;
  allowed_changes: string;
  media_id: string | null;
  media_url: string;
  external_url: string;
  is_active: boolean;
}

interface ProjectRow {
  id: string;
  campaign_id: string;
  code: string;
  title: string;
  goal: string;
  source_path: SourcePathId;
  output_types: OutputTypeId[];
  active_skills: string[];
  target_platforms: string[];
  aspect_ratio: string;
  resolution: string;
  fps: number;
  duration_sec: number;
  dialect: string;
  has_voiceover: boolean;
  has_music: boolean;
  image_platform: string;
  video_platform: string;
  script_text: string;
  voiceover_text: string;
  captions_srt: string;
  gates_state: Record<string, GateStatus>;
  acceptance_checklist: Record<string, 'passed' | 'needs_fix' | 'na'>;
  episode_log?: Record<string, unknown>;
  master_video_url: string;
  external_archive_url: string;
  status: string;
  scenes_count?: number;
}

interface SceneRow {
  id: string;
  project_id: string;
  sort_order: number;
  scene_code: string;
  title: string;
  goal: string;
  duration_sec: number;
  identity_refs: string[];
  start_state: string;
  end_state: string;
  action_craft: string;
  camera_motion: string;
  timing_splits?: unknown;
  vfx_arabic_text: string;
  audio_notes: string;
  keep_constants: string;
  acceptance_criteria: string;
  image_platform: string;
  video_platform: string;
  prompt_base_image: string;
  prompt_start_end: string;
  prompt_motion: string;
  base_image_url: string;
  start_keyframe_url: string;
  start_version: number;
  end_keyframe_url: string;
  end_based_on_start_version: number;
  end_guide_url: string;
  video_clip_url: string;
  voiceover_url: string;
  external_video_url: string;
  status: string;
}

interface GenerationRunRow {
  id: string;
  run_kind: string;
  provider: string;
  model: string;
  status: string;
  output_url: string;
  error_message: string;
  created_at: string;
}

const KIND_LABELS: Record<string, string> = {
  character: 'شخصية (C)',
  product: 'منتج / أداة (P)',
  environment: 'بيئة / موقع (E)',
  voice: 'صوت (V)',
};

const CAMPAIGN_STATUS_LABELS: Record<string, string> = {
  draft: 'مسودة',
  active: 'نشطة',
  paused: 'متوقفة مؤقتاً',
  completed: 'مكتملة',
  archived: 'مؤرشفة',
};

const SCENE_STATUS_LABELS: Record<string, string> = {
  draft: 'مسودة',
  prompts_ready: 'البرومبت جاهز',
  base_ready: 'صورة الأساس جاهزة',
  start_ready: 'START جاهز',
  end_ready: 'START+END جاهزان',
  video_ready: 'الفيديو جاهز',
  approved: 'معتمد',
};

async function authHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token || '';
  return token ? { Authorization: `Bearer ${token}` } : {};
}

const SCOPED_CSS = `
.mkt-root {
  color: var(--text-primary, #16202e);
  font-family: var(--font-ar, 'Cairo', system-ui, sans-serif);
}
.mkt-tnum {
  font-variant-numeric: tabular-nums;
  font-feature-settings: "tnum";
}
.mkt-card {
  position: relative;
  overflow: hidden;
  border-radius: 22px;
  padding: 20px;
  background: var(--surface-card, linear-gradient(180deg, #fffdf8 0%, #fff8ed 58%, #f9efdf 100%));
  box-shadow: var(--shadow-ambient, 0 18px 40px -14px rgba(15, 23, 42, 0.1), 0 8px 20px -8px rgba(249, 115, 22, 0.08));
  color: var(--text-primary, #16202e);
  transition: transform 0.2s ease, box-shadow 0.2s ease;
}
.mkt-card::before {
  content: "";
  position: absolute;
  top: 0;
  left: 10%;
  right: 10%;
  height: 1px;
  background: var(--specular-beam-soft, linear-gradient(90deg, transparent 5%, rgba(255,255,255,0.9) 50%, transparent 95%));
  pointer-events: none;
}
.mkt-subcard {
  border-radius: 16px;
  padding: 14px;
  background: var(--surface-subcard, linear-gradient(180deg, #fcf1df 0%, #f4e5d0 100%));
  color: var(--text-primary, #16202e);
}
.mkt-well {
  width: 100%;
  min-height: 44px;
  border: 0;
  border-radius: 14px;
  padding: 10px 14px;
  background: var(--surface-sunken, #fff5e7);
  box-shadow: var(--shadow-sunken, inset 0 2px 5px rgba(106, 66, 36, 0.11));
  color: var(--text-primary, #16202e);
  font-family: inherit;
  font-size: 13.5px;
  font-weight: 600;
  outline: none;
  box-sizing: border-box;
  transition: box-shadow 0.18s ease;
}
.mkt-well::placeholder {
  color: var(--text-muted, #6b5848);
  opacity: 0.85;
}
.mkt-well:focus {
  box-shadow: var(--shadow-sunken, inset 0 2px 5px rgba(106, 66, 36, 0.11)), 0 0 0 2.5px var(--accent-glow, rgba(249, 115, 22, 0.35));
}
.mkt-well option {
  background: var(--surface-flat, #fff8ed);
  color: var(--text-primary, #16202e);
}
.mkt-btn-primary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border: 0;
  border-radius: 14px;
  min-height: 42px;
  padding: 9px 16px;
  background: var(--accent-gradient, linear-gradient(180deg, #fb923c 0%, #f97316 55%, #d9460f 100%));
  color: var(--action-ink, #ffffff);
  font-family: inherit;
  font-size: 13.5px;
  font-weight: 800;
  box-shadow: 0 8px 20px -6px var(--accent-glow, rgba(249, 115, 22, 0.4));
  cursor: pointer;
  text-decoration: none;
  transition: filter 0.16s ease, transform 0.14s ease;
}
.mkt-btn-primary:hover:not(:disabled) {
  filter: brightness(1.06);
  transform: translateY(-1px);
}
.mkt-btn-primary:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.mkt-btn-ghost {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border: 0;
  border-radius: 14px;
  min-height: 42px;
  padding: 8px 14px;
  background: var(--surface-subcard, linear-gradient(180deg, #fcf1df 0%, #f4e5d0 100%));
  color: var(--text-primary, #16202e);
  font-family: inherit;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  text-decoration: none;
  transition: filter 0.16s ease, transform 0.14s ease;
}
.mkt-btn-ghost:hover:not(:disabled) {
  filter: brightness(0.97);
  transform: translateY(-1px);
}
.mkt-btn-ghost:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.mkt-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 0;
  border-radius: 999px;
  padding: 7px 13px;
  min-height: 34px;
  background: var(--surface-sunken, #fff5e7);
  box-shadow: var(--shadow-sunken, inset 0 1px 3px rgba(106, 66, 36, 0.1));
  color: var(--text-secondary, #201913);
  font-family: inherit;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.16s ease;
}
.mkt-chip.is-on {
  background: var(--accent-gradient, linear-gradient(180deg, #fb923c 0%, #f97316 55%, #d9460f 100%));
  box-shadow: 0 6px 14px -4px var(--accent-glow, rgba(249, 115, 22, 0.35));
  color: #ffffff;
}
.mkt-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border-radius: 999px;
  padding: 3px 10px;
  font-size: 12px;
  font-weight: 800;
  background: var(--accent-soft-bg, rgba(249, 115, 22, 0.13));
  color: var(--accent-ink, #9a3412);
}
.mkt-pill-info {
  background: rgba(14, 165, 233, 0.13);
  color: var(--status-info, #075985);
}
.mkt-pill-ok {
  background: rgba(16, 185, 129, 0.15);
  color: var(--status-positive, #065f46);
}
.mkt-pill-warn {
  background: rgba(245, 158, 11, 0.16);
  color: var(--status-warning, #854d0e);
}
.mkt-pill-bad {
  background: rgba(244, 63, 94, 0.15);
  color: var(--status-negative, #9f1239);
}
.mkt-pill-muted {
  background: var(--surface-sunken, #fff5e7);
  color: var(--text-secondary, #201913);
}
.mkt-label {
  display: block;
  margin-bottom: 5px;
  font-size: 12.5px;
  font-weight: 700;
  color: var(--text-secondary, #201913);
}
.mkt-muted {
  color: var(--text-muted, #524236);
}
.mkt-accent-text {
  color: var(--accent-ink, #9a3412);
}
.mkt-pos-text {
  color: var(--status-positive, #065f46);
}
.mkt-info-text {
  color: var(--status-info, #075985);
}
.mkt-warn-text {
  color: var(--status-warning, #854d0e);
}
.mkt-bad-text {
  color: var(--status-negative, #9f1239);
}
.mkt-scene-item {
  border-radius: 16px;
  padding: 12px;
  background: var(--surface-subcard, linear-gradient(180deg, #fcf1df 0%, #f4e5d0 100%));
  color: var(--text-primary, #16202e);
  cursor: pointer;
  transition: transform 0.15s ease, box-shadow 0.15s ease;
}
.mkt-scene-item.is-active {
  box-shadow: 0 0 0 2.5px var(--accent-main, #f97316), var(--shadow-ambient, 0 12px 28px -10px rgba(249,115,22,0.2));
}
.mkt-media-frame {
  border-radius: 14px;
  overflow: hidden;
  background: var(--surface-sunken, #fff5e7);
  box-shadow: var(--shadow-sunken, inset 0 2px 5px rgba(106, 66, 36, 0.1));
}
.mkt-wizard-opt {
  border: 0;
  border-radius: 16px;
  padding: 14px;
  text-align: right;
  background: var(--surface-subcard, linear-gradient(180deg, #fcf1df 0%, #f4e5d0 100%));
  color: var(--text-primary, #16202e);
  cursor: pointer;
  transition: box-shadow 0.16s ease, transform 0.14s ease;
}
.mkt-wizard-opt.is-active {
  box-shadow: 0 0 0 2.5px var(--accent-main, #f97316), 0 10px 24px -8px var(--accent-glow, rgba(249,115,22,0.28));
}
.mkt-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 10px;
  padding: 6px;
  min-width: 32px;
  min-height: 32px;
  background: var(--surface-sunken, #fff5e7);
  color: var(--text-secondary, #201913);
  cursor: pointer;
}
.mkt-icon-btn:hover {
  filter: brightness(0.95);
}
@media (max-width: 800px) {
  .mkt-btn-primary, .mkt-btn-ghost, .mkt-chip, .mkt-well {
    min-height: 44px;
  }
}
`;

export default function MarketingStudioWorkspace({
  isFullPage = false,
}: {
  isFullPage?: boolean;
}) {
  const { user } = useAuth();
  const company = useOptionalCompany();
  const draft = useWorkspaceDraft(marketingDraftKey(user?.id, company?.activeCompanyId));
  const draftField = <K extends keyof MarketingDraft,>(field: K) => [draft.value[field], (update: React.SetStateAction<MarketingDraft[K]>) => draft.setField(field, update)] as const;
  const saveLocks = useRef(new Set<string>());
  const listLoadSequence = useRef(0);
  const sceneLoadSequence = useRef(0);
  const [saveError, setSaveError] = useState('');
  const [section, setSection] = draftField('section');
  const [loading, setLoading] = useState(true);
  const [migrationMissing, setMigrationMissing] = useState(false);
  const [toastMsg, setToastMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [identityAssets, setIdentityAssets] = useState<IdentityAssetRow[]>([]);
  const [serverProjects, setProjects] = useState<ProjectRow[]>([]);
  const [selectedCampaignId, setSelectedCampaignId] = draftField('selectedCampaignId');
  const [selectedProjectId, setSelectedProjectId] = draftField('selectedProjectId');
  const [serverScenes, setScenes] = useState<SceneRow[]>([]);
  const [runs, setRuns] = useState<GenerationRunRow[]>([]);
  const [selectedSceneId, setSelectedSceneId] = draftField('selectedSceneId');
  const [sceneTab, setSceneTab] = draftField('sceneTab');
  const [studioSubTab, setStudioSubTab] = draftField('studioSubTab');
  const [busyKey, setBusyKey] = useState<string>('');

  const [showNewCampaign, setShowNewCampaign] = draftField('showNewCampaign');
  const [newCamp, setNewCamp] = draftField('newCamp');

  const [showNewProject, setShowNewProject] = draftField('showNewProject');
  const [newProj, setNewProj] = draftField('newProj');

  const [newAsset, setNewAsset] = draftField('newAsset');

  const projects = useMemo(() => serverProjects.map(p => ({ ...p, ...draft.value.projectEdits[p.id] } as ProjectRow)), [serverProjects, draft.value.projectEdits]);
  const scenes = useMemo(() => serverScenes.map(s => ({ ...s, ...draft.value.sceneEdits[s.id] } as SceneRow)), [serverScenes, draft.value.sceneEdits]);
  const editProject = (id: string, patch: Partial<ProjectRow>) => draft.setField('projectEdits', prev => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  const editScene = (id: string, patch: Partial<SceneRow>) => draft.setField('sceneEdits', prev => ({ ...prev, [id]: { ...prev[id], ...patch } }));

  const notify = useCallback((type: 'ok' | 'err', text: string) => {
    setToastMsg({ type, text });
    if (type === 'err') toast.error(text || 'تعذّر تنفيذ العملية', { duration: 8000 });
    else toast.success(text);
    setTimeout(() => setToastMsg((cur) => (cur?.text === text ? null : cur)), 5000);
  }, []);

  const loadAll = useCallback(async () => {
    if (!draft.ready) return;
    const sequence = ++listLoadSequence.current;
    setLoading(true);
    try {
      const headers = await authHeaders();
      const [cRes, iRes, pRes] = await Promise.all([
        fetch('/api/marketing/campaigns', { headers }),
        fetch('/api/marketing/identity', { headers }),
        fetch('/api/marketing/projects', { headers }),
      ]);
      const [cJson, iJson, pJson] = await Promise.all([cRes.json(), iRes.json(), pRes.json()]);
      if (sequence !== listLoadSequence.current) return;

      if (cJson?.migrationMissing || iJson?.migrationMissing || pJson?.migrationMissing) {
        setMigrationMissing(true);
      } else {
        setMigrationMissing(false);
      }
      if (cRes.ok) {
        const list: CampaignRow[] = cJson.campaigns || [];
        setCampaigns(list);
        setSelectedCampaignId(prev => list.some(c => c.id === prev) ? prev : list[0]?.id || '');
      }
      if (iRes.ok) setIdentityAssets(iJson.assets || []);
      if (pRes.ok) {
        const plist: ProjectRow[] = pJson.projects || [];
        setProjects(plist);
        setSelectedProjectId(prev => plist.some(p => p.id === prev) ? prev : plist[0]?.id || '');
      }
      if (!cRes.ok || !iRes.ok || !pRes.ok) throw new Error(cJson.error || iJson.error || pJson.error || 'تعذّر تحميل بيانات التسويق');
    } catch (err: any) {
      if (sequence === listLoadSequence.current) notify('err', err?.message || 'تعذّر تحميل بيانات قسم التسويق');
    } finally {
      if (sequence === listLoadSequence.current) setLoading(false);
    }
  }, [notify, draft.ready]);

  const loadScenes = useCallback(async (projectId: string) => {
    const sequence = ++sceneLoadSequence.current;
    if (!projectId) {
      setScenes([]);
      setRuns([]);
      return;
    }
    try {
      const headers = await authHeaders();
      const res = await fetch(`/api/marketing/scenes?projectId=${encodeURIComponent(projectId)}`, { headers });
      const json = await res.json();
      if (sequence !== sceneLoadSequence.current) return;
      if (res.ok) {
        const list: SceneRow[] = json.scenes || [];
        setScenes(list);
        setRuns(json.runs || []);
        setSelectedSceneId((prev) => (list.some((s) => s.id === prev) ? prev : list[0]?.id || ''));
      }
    } catch {}
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (draft.ready) void loadScenes(selectedProjectId);
  }, [draft.ready, selectedProjectId, loadScenes]);

  const selectedCampaign = useMemo(
    () => campaigns.find((c) => c.id === selectedCampaignId) || campaigns[0] || null,
    [campaigns, selectedCampaignId]
  );

  const campaignProjects = useMemo(
    () => (selectedCampaign ? projects.filter((p) => p.campaign_id === selectedCampaign.id) : projects),
    [projects, selectedCampaign]
  );

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) || campaignProjects[0] || null,
    [projects, selectedProjectId, campaignProjects]
  );

  const selectedScene = useMemo(
    () => scenes.find((s) => s.id === selectedSceneId) || scenes[0] || null,
    [scenes, selectedSceneId]
  );

  const [globalStandards, setGlobalStandards] = useState<{
    custom_platforms: PlatformCapability[];
    custom_rules: string;
  }>(() => {
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem('phi_marketing_custom_standards_v1');
        if (raw) {
          const parsed = JSON.parse(raw);
          return {
            custom_platforms: Array.isArray(parsed?.custom_platforms) ? parsed.custom_platforms : [],
            custom_rules: typeof parsed?.custom_rules === 'string' ? parsed.custom_rules : '',
          };
        }
      }
    } catch {}
    return { custom_platforms: [], custom_rules: '' };
  });

  const [newPlatformDraft, setNewPlatformDraft] = useState<{
    name: string;
    kind: 'image' | 'video';
    supportsStartEnd: boolean;
    maxDurationSec: number;
    notes: string;
  }>({
    name: '',
    kind: 'video',
    supportsStartEnd: true,
    maxDurationSec: 10,
    notes: '',
  });

  const activeProjectMeta = useMemo(
    () => extractProjectMeta(selectedProject?.episode_log),
    [selectedProject?.episode_log]
  );

  const combinedCustomPlatforms = useMemo(() => {
    const byId = new Map<string, PlatformCapability>();
    for (const p of globalStandards.custom_platforms || []) byId.set(p.id, p);
    for (const p of activeProjectMeta.custom_platforms || []) byId.set(p.id, p);
    return Array.from(byId.values());
  }, [globalStandards.custom_platforms, activeProjectMeta.custom_platforms]);

  const allImagePlatforms = useMemo(
    () => mergePlatformCatalog('image', combinedCustomPlatforms),
    [combinedCustomPlatforms]
  );
  const allVideoPlatforms = useMemo(
    () => mergePlatformCatalog('video', combinedCustomPlatforms),
    [combinedCustomPlatforms]
  );

  const selectedSceneMeta = useMemo(
    () => extractSceneMeta(selectedScene?.timing_splits),
    [selectedScene?.timing_splits]
  );

  const editProjectMeta = (project: ProjectRow, patch: Parameters<typeof mergeProjectMeta>[1]) => {
    editProject(project.id, {
      episode_log: mergeProjectMeta(project.episode_log, patch),
    });
  };

  const editSceneMeta = (scene: SceneRow, patch: Parameters<typeof mergeSceneMeta>[1]) => {
    editScene(scene.id, {
      timing_splits: mergeSceneMeta(scene.timing_splits, patch),
    });
  };

  const saveGlobalStandards = (next: { custom_platforms: PlatformCapability[]; custom_rules: string }) => {
    setGlobalStandards(next);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('phi_marketing_custom_standards_v1', JSON.stringify(next));
      }
    } catch {}
  };

  const wizardPlan = useMemo(
    () =>
      computeProductionPlan(newProj.source_path, newProj.output_types, {
        hasVoiceover: newProj.has_voiceover,
        hasMusic: newProj.has_music,
      }),
    [newProj.source_path, newProj.output_types, newProj.has_voiceover, newProj.has_music]
  );

  const copyText = async (text: string, label = 'النص') => {
    try {
      await navigator.clipboard.writeText(text);
      notify('ok', `تم نسخ ${label}`);
    } catch {
      notify('err', 'تعذّر النسخ للحافظة');
    }
  };

  const createCampaign = async () => {
    if (!newCamp.name.trim()) return notify('err', 'اكتب اسم الحملة أولاً');
    setBusyKey('create-campaign');
    try {
      const headers = { ...(await authHeaders()), 'Content-Type': 'application/json' };
      const res = await fetch('/api/marketing/campaigns', {
        method: 'POST',
        headers,
        body: JSON.stringify(newCamp),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'فشل إنشاء الحملة');
      setCampaigns((prev) => [json.campaign, ...prev]);
      setSelectedCampaignId(json.campaign.id);
      setShowNewCampaign(false);
      setNewCamp({
        name: '',
        objective: '',
        target_audience: '',
        platforms: ['Instagram Reels', 'TikTok'],
        utm_source: 'meta',
        utm_medium: 'paid_social',
        utm_campaign: '',
        landing_url: 'https://www.phi-tech.org/store',
        planned_budget: 0,
        currency: 'SAR',
        claims_verified: false,
      });
      notify('ok', 'تم حفظ الحملة الجديدة في الباك إند');
    } catch (err: any) {
      notify('err', err.message);
    } finally {
      setBusyKey('');
    }
  };

  const updateCampaign = async (id: string, patch: Partial<CampaignRow>) => {
    try {
      const headers = { ...(await authHeaders()), 'Content-Type': 'application/json' };
      const res = await fetch('/api/marketing/campaigns', {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ id, ...patch }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setCampaigns((prev) => prev.map((c) => (c.id === id ? { ...c, ...json.campaign } : c)));
      notify('ok', 'تم تحديث الحملة');
    } catch (err: any) {
      notify('err', err.message);
    }
  };

  const deleteCampaign = async (id: string) => {
    if (!confirm('هل تريد حذف الحملة وجميع مشاريعها ومشاهدها؟')) return;
    const headers = await authHeaders();
    const res = await fetch(`/api/marketing/campaigns?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers,
    });
    if (res.ok) {
      setCampaigns((prev) => prev.filter((c) => c.id !== id));
      setProjects((prev) => prev.filter((p) => p.campaign_id !== id));
      notify('ok', 'تم حذف الحملة');
    }
  };

  const createProject = async () => {
    if (!selectedCampaign) return notify('err', 'أنشئ حملة أولاً ثم أضف مشروع فيديو بداخلها');
    if (!newProj.title.trim()) return notify('err', 'اكتب عنوان مشروع الفيديو');
    if (saveLocks.current.has('create-project')) return;
    saveLocks.current.add('create-project');
    listLoadSequence.current++;
    setLoading(false);
    setSaveError('');
    setBusyKey('create-project');
    try {
      const initialEpisodeLog = mergeProjectMeta(null, {
        brand_profile_id: (newProj.brand_profile_id || 'BP-PHI01') as BrandProfileId,
        audience_segment: (newProj.audience_segment || 'AUD-01') as AudienceSegmentId,
        target_market: newProj.target_market || 'الرياض',
        primary_goal: (newProj.primary_goal || 'GOAL-02') as ContentGoalId,
        color_palette: newProj.color_palette,
        custom_platforms: globalStandards.custom_platforms,
        custom_rules: globalStandards.custom_rules,
      });
      const json = await marketingRequest<{ project: ProjectRow }>('/api/marketing/projects', {
        method: 'POST',
        body: JSON.stringify({ ...newProj, campaign_id: selectedCampaign.id, episode_log: initialEpisodeLog }),
      }, () => supabase.auth.getSession());
      if (!json.project?.id) throw new Error('لم يرجع الخادم تأكيدًا صالحًا لإنشاء المشروع');
      setProjects((prev) => [json.project, ...prev]);
      setSelectedProjectId(json.project.id);
      setShowNewProject(false);
      setSection('studio');
      setNewProj((prev) => ({ ...prev, title: '', goal: '' }));
      notify('ok', 'تم إنشاء مشروع الفيديو وحساب المهارات والبوابات تلقائياً');
    } catch (err: any) {
      setSaveError(err?.message || 'تعذّر حفظ المشروع');
      notify('err', err.message);
    } finally {
      saveLocks.current.delete('create-project');
      setBusyKey('');
    }
  };

  const updateProject = async (id: string, patch: Partial<ProjectRow>) => {
    const lock = `save-project-${id}`;
    if (saveLocks.current.has(lock)) return;
    saveLocks.current.add(lock);
    listLoadSequence.current++;
    setLoading(false);
    setSaveError('');
    setBusyKey(`save-project-${id}`);
    try {
      const json = await marketingRequest<{ project: ProjectRow }>('/api/marketing/projects', {
        method: 'PATCH',
        body: JSON.stringify({ id, ...patch }),
      }, () => supabase.auth.getSession());
      if (json.project?.id !== id) throw new Error('لم يرجع الخادم تأكيدًا صالحًا لحفظ المشروع');
      setProjects((prev) => prev.map((p) => (p.id === id ? { ...p, ...json.project } : p)));
      draft.setField('projectEdits', prev => acknowledgeDraft(prev, id, patch));
      notify('ok', 'تم حفظ المشروع');
    } catch (err: any) {
      setSaveError(err?.message || 'تعذّر حفظ المشروع');
      notify('err', err.message);
    } finally {
      saveLocks.current.delete(lock);
      setBusyKey('');
    }
  };

  const addScene = async () => {
    if (!selectedProject) return;
    setBusyKey('add-scene');
    try {
      const headers = { ...(await authHeaders()), 'Content-Type': 'application/json' };
      const nextNum = scenes.length + 1;
      const res = await fetch('/api/marketing/scenes', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          project_id: selectedProject.id,
          scene_code: `SC${String(nextNum).padStart(2, '0')}_SH01`,
          title: `مشهد ${nextNum}`,
          duration_sec: 6,
          image_platform: selectedProject.image_platform,
          video_platform: selectedProject.video_platform,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      if (json.scene) {
        setScenes((prev) => [...prev, json.scene]);
        setSelectedSceneId(json.scene.id);
      }
      notify('ok', 'تمت إضافة مشهد جديد');
    } catch (err: any) {
      notify('err', err.message);
    } finally {
      setBusyKey('');
    }
  };

  const saveScene = async (scene: SceneRow) => {
    const lock = `save-scene-${scene.id}`;
    if (saveLocks.current.has(lock)) return;
    saveLocks.current.add(lock);
    sceneLoadSequence.current++;
    setSaveError('');
    setBusyKey(`save-scene-${scene.id}`);
    try {
      const json = await marketingRequest<{ scene: SceneRow }>('/api/marketing/scenes', {
        method: 'PATCH',
        body: JSON.stringify(scene),
      }, () => supabase.auth.getSession());
      if (json.scene?.id !== scene.id) throw new Error('لم يرجع الخادم تأكيدًا صالحًا لحفظ المشهد');
      setScenes((prev) => prev.map((s) => (s.id === scene.id ? json.scene : s)));
      draft.setField('sceneEdits', prev => acknowledgeDraft(prev, scene.id, scene as unknown as Record<string, unknown>));
      notify('ok', `تم حفظ ${scene.scene_code}`);
    } catch (err: any) {
      setSaveError(err?.message || 'تعذّر حفظ المشهد');
      notify('err', err.message);
    } finally {
      saveLocks.current.delete(lock);
      setBusyKey('');
    }
  };

  const deleteScene = async (id: string) => {
    if (!confirm('حذف هذا المشهد؟')) return;
    const headers = await authHeaders();
    const res = await fetch(`/api/marketing/scenes?id=${encodeURIComponent(id)}`, { method: 'DELETE', headers });
    if (res.ok) {
      const next = scenes.filter((s) => s.id !== id);
      setScenes(next);
      if (selectedSceneId === id) setSelectedSceneId(next[0]?.id || '');
      notify('ok', 'تم حذف المشهد');
    }
  };

  const moveScene = async (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= scenes.length) return;
    const copy = [...scenes];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    const reordered = copy.map((s, idx) => ({ ...s, sort_order: idx + 1 }));
    setScenes(reordered);
    const headers = { ...(await authHeaders()), 'Content-Type': 'application/json' };
    await fetch('/api/marketing/scenes', {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        reorder: reordered.map((s) => ({ id: s.id, sort_order: s.sort_order })),
      }),
    });
  };

  const uploadToTelegram = async (
    file: File,
    opts: {
      assetRole: string;
      campaignId?: string;
      projectId?: string;
      sceneId?: string;
      identityAssetId?: string;
      caption?: string;
    }
  ) => {
    setBusyKey(`upload-${opts.assetRole}`);
    try {
      const headers = await authHeaders();
      const fd = new FormData();
      fd.append('file', file);
      fd.append('assetRole', opts.assetRole);
      if (opts.campaignId) fd.append('campaignId', opts.campaignId);
      if (opts.projectId) fd.append('projectId', opts.projectId);
      if (opts.sceneId) fd.append('sceneId', opts.sceneId);
      if (opts.identityAssetId) fd.append('identityAssetId', opts.identityAssetId);
      if (opts.caption) fd.append('caption', opts.caption);

      const res = await fetch('/api/marketing/media/upload', {
        method: 'POST',
        headers,
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'فشل الرفع لستوريدج تيليجرام');
      notify('ok', 'تم رفع الملف وحفظه في ستوريدج تيليجرام بنجاح');
      return json as { mediaId: string; url: string };
    } catch (err: any) {
      notify('err', err.message);
      return null;
    } finally {
      setBusyKey('');
    }
  };

  const handleSceneMediaUpload = async (
    file: File | undefined,
    field: 'base_image_url' | 'start_keyframe_url' | 'end_keyframe_url' | 'end_guide_url' | 'video_clip_url' | 'voiceover_url'
  ) => {
    if (!file || !selectedScene || !selectedProject) return;
    const uploaded = await uploadToTelegram(file, {
      assetRole: field,
      campaignId: selectedProject.campaign_id,
      projectId: selectedProject.id,
      sceneId: selectedScene.id,
      caption: `${selectedProject.title} · ${selectedScene.scene_code} · ${field}`,
    });
    if (!uploaded) return;
    const nextStatus =
      field === 'video_clip_url'
        ? 'video_ready'
        : field === 'end_keyframe_url'
        ? 'end_ready'
        : field === 'start_keyframe_url'
        ? 'start_ready'
        : field === 'base_image_url' && selectedScene.status === 'draft'
        ? 'base_ready'
        : selectedScene.status;
    await saveScene({ ...selectedScene, [field]: uploaded.url, status: nextStatus });
  };

  const runAiScriptBreakdown = async () => {
    if (!selectedProject) return;
    setBusyKey('ai-script');
    try {
      const headers = { ...(await authHeaders()), 'Content-Type': 'application/json' };
      const res = await fetch('/api/marketing/ai/generate', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          mode: 'script_breakdown',
          projectId: selectedProject.id,
          brief: selectedProject.goal || selectedProject.title,
          scenesCount: Math.max(3, Math.min(8, Math.round((selectedProject.duration_sec || 30) / 6))),
          clearExisting: scenes.length === 0,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setProjects((prev) =>
        prev.map((p) =>
          p.id === selectedProject.id
            ? {
                ...p,
                script_text: json.script_text,
                voiceover_text: json.voiceover_text,
                ...(json.episode_log ? { episode_log: json.episode_log } : {}),
                status: 'scripting',
              }
            : p
        )
      );
      await loadScenes(selectedProject.id);
      notify('ok', `تم توليد الاسكربت وتقطيع ${json.scenes?.length || 0} مشاهد بالذكاء الاصطناعي`);
    } catch (err: any) {
      notify('err', err.message);
    } finally {
      setBusyKey('');
    }
  };

  const runAiScenePrompts = async () => {
    if (!selectedScene || !selectedProject) return;
    setBusyKey('ai-prompts');
    try {
      const headers = { ...(await authHeaders()), 'Content-Type': 'application/json' };
      const res = await fetch('/api/marketing/ai/generate', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          mode: 'prompts',
          projectId: selectedProject.id,
          sceneId: selectedScene.id,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setScenes((prev) => prev.map((s) => (s.id === selectedScene.id ? json.scene : s)));
      notify('ok', 'تم توليد وتحديث برومبتات T03 وT04 وT05 للمشهد');
    } catch (err: any) {
      notify('err', err.message);
    } finally {
      setBusyKey('');
    }
  };

  const runAiImage = async (
    slot: 'base_image_url' | 'start_keyframe_url' | 'end_keyframe_url',
    overridePlatform?: string
  ) => {
    if (!selectedScene || !selectedProject) return;
    setBusyKey(`ai-img-${slot}`);
    try {
      const headers = { ...(await authHeaders()), 'Content-Type': 'application/json' };
      const res = await fetch('/api/marketing/ai/generate', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          mode: 'image',
          projectId: selectedProject.id,
          sceneId: selectedScene.id,
          slot,
          imagePlatform: overridePlatform || selectedScene.image_platform || selectedProject.image_platform,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setScenes((prev) => prev.map((s) => (s.id === selectedScene.id ? json.scene : s)));
      notify(
        'ok',
        `تم توليد الصورة (${json.provider === 'replicate' ? 'Replicate' : 'Gemini'}) وحفظها تلقائياً في ستوريدج تيليجرام`
      );
    } catch (err: any) {
      notify('err', err.message);
    } finally {
      setBusyKey('');
    }
  };

  const runReplicateVideo = async () => {
    if (!selectedScene || !selectedProject) return;
    setBusyKey('rep-video');
    try {
      const headers = { ...(await authHeaders()), 'Content-Type': 'application/json' };
      const res = await fetch('/api/marketing/ai/generate', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          mode: 'replicate_video',
          projectId: selectedProject.id,
          sceneId: selectedScene.id,
          prompt: selectedScene.prompt_motion,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      if (json.scene) {
        setScenes((prev) => prev.map((s) => (s.id === selectedScene.id ? json.scene : s)));
      }
      notify(
        'ok',
        json.savedToTelegram
          ? 'تم توليد الفيديو بدقة 1080p عبر Replicate Kling v2.1 وحفظه في ستوريدج تيليجرام'
          : 'تم توليد الفيديو عبر Replicate Kling v2.1 وحفظ رابطه'
      );
    } catch (err: any) {
      notify('err', err.message);
    } finally {
      setBusyKey('');
    }
  };

  const [repInfo, setRepInfo] = useState<{
    loaded: boolean;
    configured: boolean;
    account: { username: string; type: string } | null;
    trainings: Array<{
      id: string;
      status: string;
      destination: string;
      triggerWord: string;
      outputVersion: string;
      createdAt: string;
      error: string | null;
    }>;
  }>({ loaded: false, configured: false, account: null, trainings: [] });

  const [repTrainForm, setRepTrainForm] = useState({
    identityAssetId: '',
    modelName: 'phiman-avatar',
    triggerWord: 'PHIMAN_AVATAR',
    steps: 1000,
    loraRank: 32,
  });
  const [repTrainFiles, setRepTrainFiles] = useState<File[]>([]);
  const [repLinkForm, setRepLinkForm] = useState({
    identityAssetId: '',
    modelSlug: '',
    triggerWord: '',
    loraScale: 0.95,
  });

  const loadReplicateStatus = useCallback(async () => {
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/marketing/replicate', { headers });
      const json = await res.json();
      if (res.ok) {
        setRepInfo({
          loaded: true,
          configured: Boolean(json.configured),
          account: json.account || null,
          trainings: Array.isArray(json.trainings) ? json.trainings : [],
        });
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (draft.ready && section === 'identity' && !repInfo.loaded) {
      void loadReplicateStatus();
    }
  }, [draft.ready, section, repInfo.loaded, loadReplicateStatus]);

  const startReplicateTraining = async () => {
    if (!repTrainFiles.length) {
      return notify('err', 'اختر صور الأفاتار (10–25 صورة متنوعة الزوايا) أو ملف ZIP أولاً');
    }
    if (!repTrainForm.modelName.trim()) {
      return notify('err', 'اكتب اسم الموديل بالإنجليزية (مثل phiman-avatar)');
    }
    setBusyKey('rep-train');
    try {
      const headers = await authHeaders();
      const fd = new FormData();
      fd.append('modelName', repTrainForm.modelName.trim());
      fd.append('triggerWord', repTrainForm.triggerWord.trim() || 'PHIMAN_AVATAR');
      fd.append('steps', String(repTrainForm.steps || 1000));
      fd.append('loraRank', String(repTrainForm.loraRank || 32));
      if (repTrainForm.identityAssetId) fd.append('identityAssetId', repTrainForm.identityAssetId);
      for (const f of repTrainFiles) fd.append('files', f);

      const res = await fetch('/api/marketing/replicate', {
        method: 'POST',
        headers,
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      if (json.asset) {
        setIdentityAssets((prev) => {
          const exists = prev.some((a) => a.id === json.asset.id);
          return exists ? prev.map((a) => (a.id === json.asset.id ? json.asset : a)) : [...prev, json.asset];
        });
      }
      setRepTrainFiles([]);
      await loadReplicateStatus();
      notify('ok', `تم بدء تدريب الأفاتار على Replicate (${json.training?.id || ''}) بنجاح`);
    } catch (err: any) {
      notify('err', err.message);
    } finally {
      setBusyKey('');
    }
  };

  const syncReplicateTraining = async (trainingId: string, identityAssetId?: string) => {
    setBusyKey(`rep-sync-${trainingId}`);
    try {
      const headers = { ...(await authHeaders()), 'Content-Type': 'application/json' };
      const res = await fetch('/api/marketing/replicate', {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'sync_training', trainingId, identityAssetId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      if (json.asset) {
        setIdentityAssets((prev) => prev.map((a) => (a.id === json.asset.id ? json.asset : a)));
      }
      await loadReplicateStatus();
      notify('ok', `حالة التدريب الآن: ${json.training?.status || 'تم التحديث'}`);
    } catch (err: any) {
      notify('err', err.message);
    } finally {
      setBusyKey('');
    }
  };

  const linkExistingReplicateModel = async () => {
    const targetAssetId = repLinkForm.identityAssetId || identityAssets[0]?.id || '';
    if (!targetAssetId || !repLinkForm.modelSlug.trim()) {
      return notify('err', 'اختر الشخصية واكتب اسم الموديل (owner/model) من Replicate');
    }
    setBusyKey('rep-link');
    try {
      const headers = { ...(await authHeaders()), 'Content-Type': 'application/json' };
      const res = await fetch('/api/marketing/replicate', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'link_model',
          identityAssetId: targetAssetId,
          modelSlug: repLinkForm.modelSlug.trim(),
          triggerWord: repLinkForm.triggerWord.trim(),
          loraScale: repLinkForm.loraScale,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      if (json.asset) {
        setIdentityAssets((prev) => prev.map((a) => (a.id === json.asset.id ? json.asset : a)));
      }
      notify('ok', 'تم ربط موديل Replicate بمرجع الشخصية بنجاح');
    } catch (err: any) {
      notify('err', err.message);
    } finally {
      setBusyKey('');
    }
  };

  const runAiVoiceover = async () => {
    if (!selectedScene || !selectedProject) return;
    const txt = selectedScene.audio_notes || selectedProject.voiceover_text;
    if (!txt?.trim()) return notify('err', 'اكتب نص التعليق الصوتي في المشهد أو المشروع أولاً');
    setBusyKey('ai-voice');
    try {
      const headers = { ...(await authHeaders()), 'Content-Type': 'application/json' };
      const res = await fetch('/api/marketing/ai/generate', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          mode: 'voiceover',
          projectId: selectedProject.id,
          sceneId: selectedScene.id,
          text: txt,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      if (json.scene) {
        setScenes((prev) => prev.map((s) => (s.id === selectedScene.id ? json.scene : s)));
      }
      notify('ok', 'تم توليد التعليق الصوتي عبر ElevenLabs وحفظه في ستوريدج تيليجرام');
    } catch (err: any) {
      notify('err', err.message);
    } finally {
      setBusyKey('');
    }
  };

  const runVideoAdapterCheck = async () => {
    if (!selectedScene || !selectedProject) return;
    setBusyKey('ai-video');
    try {
      const headers = { ...(await authHeaders()), 'Content-Type': 'application/json' };
      const res = await fetch('/api/marketing/ai/generate', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          mode: 'video_adapter',
          projectId: selectedProject.id,
          sceneId: selectedScene.id,
          videoPlatform: selectedScene.video_platform || selectedProject.video_platform,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      if (json.warnings?.length) {
        notify('err', json.warnings.join(' | '));
      } else {
        await copyText(json.motionPrompt, 'برومبت الحركة T05');
      }
      await loadScenes(selectedProject.id);
    } catch (err: any) {
      notify('err', err.message);
    } finally {
      setBusyKey('');
    }
  };

  const createIdentityAsset = async () => {
    if (!newAsset.name.trim()) return notify('err', 'اكتب اسم المرجع (مثل: فاي مان)');
    setBusyKey('create-asset');
    try {
      const headers = { ...(await authHeaders()), 'Content-Type': 'application/json' };
      const res = await fetch('/api/marketing/identity', {
        method: 'POST',
        headers,
        body: JSON.stringify(newAsset),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setIdentityAssets((prev) => [...prev, json.asset]);
      setNewAsset((prev) => ({ ...prev, name: '', description: '', fixed_traits: '', allowed_changes: '' }));
      notify('ok', `تم حفظ المرجع ${json.asset.asset_code} في مكتبة الهوية`);
    } catch (err: any) {
      notify('err', err.message);
    } finally {
      setBusyKey('');
    }
  };

  const uploadIdentityImage = async (asset: IdentityAssetRow, file: File | undefined) => {
    if (!file) return;
    const uploaded = await uploadToTelegram(file, {
      assetRole: `identity_${asset.kind}`,
      identityAssetId: asset.id,
      caption: `PHI Identity ${asset.asset_code} · ${asset.name} v${asset.version}`,
    });
    if (!uploaded) return;
    const headers = { ...(await authHeaders()), 'Content-Type': 'application/json' };
    const res = await fetch('/api/marketing/identity', {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ id: asset.id, media_id: uploaded.mediaId, media_url: uploaded.url }),
    });
    const json = await res.json();
    if (res.ok) {
      setIdentityAssets((prev) => prev.map((a) => (a.id === asset.id ? json.asset : a)));
    }
  };

  const runAiAgentPack = async () => {
    if (!selectedProject) return;
    setBusyKey('ai-agent-pack');
    try {
      const headers = { ...(await authHeaders()), 'Content-Type': 'application/json' };
      const res = await fetch('/api/marketing/ai/generate', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          mode: 'agent_pack',
          projectId: selectedProject.id,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'تعذّر توليد حزمة البرومبتات');
      if (json.project) {
        setProjects((prev) => prev.map((p) => (p.id === selectedProject.id ? { ...p, ...json.project } : p)));
      }
      if (Array.isArray(json.scenes)) {
        setScenes(json.scenes);
      } else {
        await loadScenes(selectedProject.id);
      }
      notify('ok', `تم توليد حزمة برومبتات الإيجنت الشاملة والألوان (${json.model || 'AI'})`);
    } catch (err: any) {
      notify('err', err.message);
    } finally {
      setBusyKey('');
    }
  };

  const exportProductionPack = () => {
    if (!selectedProject) return;
    const md = buildProductionPackMarkdown({
      campaignName: selectedCampaign?.name || 'حملة فاي تك',
      campaign: selectedCampaign,
      project: {
        ...selectedProject,
        active_skills: (selectedProject.active_skills || []) as any,
      },
      scenes,
      identityAssets,
    });
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selectedProject.code || 'PHI_PACK'}_agent_pack.md`;
    a.click();
    URL.revokeObjectURL(url);
    notify('ok', 'تم تحميل ملف الإيجنت الشامل (.MD) بالمشاهد والألوان والبرومبتات');
  };

  const exportProductionPackDocx = async () => {
    if (!selectedProject) return;
    setBusyKey('export-docx');
    try {
      const { buildProductionPackDocx, resolveBrowserImageAsPng } = await import('@/lib/marketing/docx-exporter');
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const bytes = await buildProductionPackDocx({
        campaignName: selectedCampaign?.name || 'حملة فاي تك',
        origin,
        campaign: selectedCampaign,
        project: {
          ...selectedProject,
          active_skills: (selectedProject.active_skills || []) as any,
        },
        scenes,
        identityAssets,
        resolveImage: (u) => resolveBrowserImageAsPng(u, origin),
      });
      const blob = new Blob([bytes.buffer as ArrayBuffer], {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${selectedProject.code || 'PHI_PACK'}_agent_pack.docx`;
      a.click();
      URL.revokeObjectURL(url);
      notify('ok', 'تم تحميل ملف الوورد (.DOCX) شاملاً الصور المدمجة والألوان والبرومبتات');
    } catch (err: any) {
      notify('err', err?.message || 'تعذّر تصدير ملف الوورد');
    } finally {
      setBusyKey('');
    }
  };

  const activeCampaignsCount = campaigns.filter((c) => c.status === 'active').length;
  const totalBudget = campaigns.reduce((s, c) => s + Number(c.planned_budget || 0), 0);

  if (!draft.ready) return <div className="mkt-root phi-marketing" role="status">جاري استعادة مساحة العمل…</div>;

  return (
    <div dir="rtl" className="mkt-root phi-marketing marketing-workspace">
      <style>{SCOPED_CSS}</style>
      {(Object.keys(draft.value.projectEdits).length > 0 || Object.keys(draft.value.sceneEdits).length > 0 || newProj.title || newCamp.name || newAsset.name) && !draft.storageError && <p role="status" className="mkt-pill mkt-pill-warn">توجد مسودة محفوظة مؤقتًا في هذا التبويب. اضغط حفظ لتأكيد التغييرات في النظام.</p>}
      {draft.storageError && <p role="alert" className="mkt-pill mkt-pill-warn">الحفظ المؤقت على هذا الجهاز غير متاح. احفظ التغييرات على الخادم قبل مغادرة الصفحة.</p>}
      {saveError && <p role="alert" className="mkt-pill mkt-pill-bad">{saveError}</p>}

      {/* Header Bar */}
      <div className="mkt-card">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl"
              style={{
                background: 'var(--accent-soft-bg, rgba(249,115,22,0.13))',
                color: 'var(--accent-ink, #9a3412)',
              }}
            >
              <Megaphone className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-xl font-extrabold tracking-tight">
                قسم التسويق واستوديو الإنتاج التفاعلي{' '}
                <span lang="en" dir="ltr" className="inline-block whitespace-nowrap">(PHI Media OS)</span>
              </h2>
              <p className="mkt-muted text-xs">
                إدارة الحملات • معالج A01–A04 وB01–B11 • Start/End Keyframes • توليد AI • تخزين عبر ستوريدج تيليجرام
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => void loadAll()} className="mkt-btn-ghost" disabled={loading}>
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              تحديث
            </button>
            {!isFullPage && (
              <Link href="/website-admin/marketing" className="mkt-btn-primary">
                <ExternalLink className="h-4 w-4" />
                فتح الاستوديو بملء الشاشة
              </Link>
            )}
            {isFullPage && (
              <Link href="/website-admin?tab=marketing" className="mkt-btn-ghost">
                العودة لإدارة الموقع
              </Link>
            )}
          </div>
        </div>

        {/* KPI Strip */}
        <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="mkt-subcard">
            <div className="mkt-muted text-xs font-bold">إجمالي الحملات</div>
            <div className="mkt-tnum mkt-accent-text mt-1 text-2xl font-black">{campaigns.length}</div>
            <div className="mkt-pos-text text-xs font-bold">نشطة الآن: {activeCampaignsCount}</div>
          </div>
          <div className="mkt-subcard">
            <div className="mkt-muted text-xs font-bold">مشاريع الفيديو</div>
            <div className="mkt-tnum mkt-info-text mt-1 text-2xl font-black">{projects.length}</div>
            <div className="mkt-muted text-xs">مشاهد المشروع الحالي: {scenes.length}</div>
          </div>
          <div className="mkt-subcard">
            <div className="mkt-muted text-xs font-bold">مكتبة الهوية (C/P/E/V)</div>
            <div className="mkt-tnum mt-1 text-2xl font-black">{identityAssets.length}</div>
            <div className="mkt-muted text-xs">مراجع محفوظة في تيليجرام</div>
          </div>
          <div className="mkt-subcard">
            <div className="mkt-muted text-xs font-bold">إجمالي الميزانيات المخططة</div>
            <div className="mkt-tnum mkt-pos-text mt-1 text-2xl font-black">
              {totalBudget.toLocaleString('en-US')} ر.س
            </div>
            <div className="mkt-muted text-xs">تخزين الوسائط: Telegram Storage</div>
          </div>
        </div>

        {/* Main Section Navigation */}
        <div className="mt-5 flex flex-wrap gap-2">
          {[
            { id: 'campaigns' as const, label: 'الحملات التسويقية وروابط UTM', icon: Megaphone },
            { id: 'studio' as const, label: 'استوديو الفيديو والمشاهد التفاعلي', icon: Clapperboard },
            { id: 'identity' as const, label: 'مكتبة الهوية والمراجع (C/P/E/V)', icon: UserCheck },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => setSection(t.id)}
                className={section === t.id ? 'mkt-btn-primary' : 'mkt-btn-ghost'}
              >
                <Icon className="h-4 w-4" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Toast */}
      {toastMsg && (
        <div
          className="mkt-card py-3 text-sm font-bold"
          style={{
            background:
              toastMsg.type === 'ok'
                ? 'var(--status-positive-soft, rgba(16,185,129,0.16))'
                : 'var(--status-negative-soft, rgba(244,63,94,0.16))',
            color:
              toastMsg.type === 'ok'
                ? 'var(--status-positive, #065f46)'
                : 'var(--status-negative, #9f1239)',
          }}
        >
          {toastMsg.text}
        </div>
      )}

      {/* Migration Warning */}
      {migrationMissing && (
        <div
          className="mkt-card text-sm"
          style={{
            background: 'var(--status-warning-soft, rgba(245,158,11,0.14))',
            color: 'var(--status-warning, #854d0e)',
          }}
        >
          <div className="flex items-center gap-2 font-extrabold">
            <AlertTriangle className="h-5 w-5" />
            جداول قسم التسويق غير مفعّلة في قاعدة البيانات بعد
          </div>
          <p className="mt-1 text-xs font-semibold leading-relaxed">
            شغّل ملف الهجرة <code>supabase/migrations/20261201000000_marketing_studio.sql</code> في Supabase SQL Editor، ثم اضغط «تحديث» لتبدأ الحفظ الفوري في الباك إند.
          </p>
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 1: CAMPAIGNS HUB                                               */}
      {/* ================================================================== */}
      {section === 'campaigns' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-lg font-extrabold">الحملات التسويقية المحفوظة</h3>
            <button onClick={() => setShowNewCampaign((v) => !v)} className="mkt-btn-primary">
              <Plus className="h-4 w-4" />
              حملة تسويقية جديدة
            </button>
          </div>

          {showNewCampaign && (
            <div className="mkt-card">
              <h4 className="mkt-accent-text mb-4 text-base font-extrabold">إنشاء حملة جديدة</h4>
              <div className="grid gap-3 md:grid-cols-3">
                <div>
                  <label className="mkt-label">اسم الحملة *</label>
                  <input
                    className="mkt-well"
                    placeholder="مثال: حملة إطلاق تشطيبات الرياض Q4"
                    value={newCamp.name}
                    onChange={(e) => setNewCamp({ ...newCamp, name: e.target.value })}
                  />
                </div>
                <div>
                  <label className="mkt-label">الهدف التسويقي</label>
                  <input
                    className="mkt-well"
                    placeholder="زيادة طلبات التشطيب / تعريف بالعلامة"
                    value={newCamp.objective}
                    onChange={(e) => setNewCamp({ ...newCamp, objective: e.target.value })}
                  />
                </div>
                <div>
                  <label className="mkt-label">الجمهور المستهدف</label>
                  <input
                    className="mkt-well"
                    placeholder="ملاك الفلل بالرياض والمنصورة"
                    value={newCamp.target_audience}
                    onChange={(e) => setNewCamp({ ...newCamp, target_audience: e.target.value })}
                  />
                </div>
                <div>
                  <label className="mkt-label">utm_source</label>
                  <input
                    className="mkt-well"
                    value={newCamp.utm_source}
                    onChange={(e) => setNewCamp({ ...newCamp, utm_source: e.target.value })}
                  />
                </div>
                <div>
                  <label className="mkt-label">utm_campaign</label>
                  <input
                    className="mkt-well"
                    placeholder="riyadh_finishing_q4"
                    value={newCamp.utm_campaign}
                    onChange={(e) => setNewCamp({ ...newCamp, utm_campaign: e.target.value })}
                  />
                </div>
                <div>
                  <label className="mkt-label">الميزانية المخططة (ر.س)</label>
                  <input
                    type="number"
                    className="mkt-well mkt-tnum"
                    value={newCamp.planned_budget}
                    onChange={(e) => setNewCamp({ ...newCamp, planned_budget: Number(e.target.value) })}
                  />
                </div>
              </div>

              <div className="mt-4">
                <label className="mkt-label">منصات النشر المستهدفة</label>
                <div className="flex flex-wrap gap-2">
                  {SOCIAL_PLATFORMS.map((pl) => {
                    const active = newCamp.platforms.includes(pl);
                    return (
                      <button
                        key={pl}
                        type="button"
                        onClick={() =>
                          setNewCamp({
                            ...newCamp,
                            platforms: active
                              ? newCamp.platforms.filter((x) => x !== pl)
                              : [...newCamp.platforms, pl],
                          })
                        }
                        className={`mkt-chip ${active ? 'is-on' : ''}`}
                      >
                        {pl}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-bold">
                  <input
                    type="checkbox"
                    checked={newCamp.claims_verified}
                    onChange={(e) => setNewCamp({ ...newCamp, claims_verified: e.target.checked })}
                  />
                  تمت مطابقة الأسعار والادعاءات الفنية مع بيانات فاي تك المعتمدة (عقد الربط #6)
                </label>
                <div className="flex gap-2">
                  <button onClick={() => setShowNewCampaign(false)} className="mkt-btn-ghost">
                    إلغاء
                  </button>
                  <button
                    onClick={() => void createCampaign()}
                    disabled={busyKey === 'create-campaign'}
                    className="mkt-btn-primary"
                  >
                    <Save className="h-4 w-4" />
                    حفظ الحملة
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            {campaigns.map((camp) => {
              const utmLink = buildUtmUrl(camp.landing_url, camp);
              return (
                <div key={camp.id} className="mkt-card">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="mkt-pill mkt-tnum">{camp.code}</span>
                        <span className="mkt-pill mkt-pill-muted">
                          {CAMPAIGN_STATUS_LABELS[camp.status] || camp.status}
                        </span>
                        {camp.claims_verified && (
                          <span className="mkt-pill mkt-pill-ok">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            ادعاءات موثقة
                          </span>
                        )}
                      </div>
                      <h4 className="mt-2 text-base font-extrabold">{camp.name}</h4>
                      <p className="mkt-muted mt-0.5 text-xs">{camp.objective || 'بدون وصف هدف'}</p>
                    </div>
                    <button
                      onClick={() => void deleteCampaign(camp.id)}
                      className="mkt-icon-btn mkt-bad-text"
                      title="حذف الحملة"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {(camp.platforms || []).map((pl) => (
                      <span key={pl} className="mkt-pill mkt-pill-info">
                        {pl}
                      </span>
                    ))}
                  </div>

                  <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                    <div className="mkt-subcard">
                      <div className="mkt-muted text-xs font-bold">الفيديوهات</div>
                      <div className="mkt-tnum text-lg font-black">{camp.projects_count || 0}</div>
                    </div>
                    <div className="mkt-subcard">
                      <div className="mkt-muted text-xs font-bold">الوسائط</div>
                      <div className="mkt-tnum text-lg font-black">{camp.media_count || 0}</div>
                    </div>
                    <div className="mkt-subcard">
                      <div className="mkt-muted text-xs font-bold">الميزانية</div>
                      <div className="mkt-tnum mkt-pos-text text-sm font-black">
                        {Number(camp.planned_budget || 0).toLocaleString('en-US')} {camp.currency}
                      </div>
                    </div>
                  </div>

                  <div className="mkt-well mt-3 flex items-center justify-between gap-2 text-xs">
                    <span className="truncate" dir="ltr">
                      {utmLink}
                    </span>
                    <button
                      onClick={() => void copyText(utmLink, 'رابط UTM')}
                      className="mkt-icon-btn mkt-accent-text shrink-0"
                      title="نسخ رابط UTM"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                    <select
                      className="mkt-well max-w-[160px]"
                      value={camp.status}
                      onChange={(e) => void updateCampaign(camp.id, { status: e.target.value as CampaignRow['status'] })}
                    >
                      {Object.entries(CAMPAIGN_STATUS_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={() => {
                        setSelectedCampaignId(camp.id);
                        const firstProj = projects.find((p) => p.campaign_id === camp.id);
                        if (firstProj) setSelectedProjectId(firstProj.id);
                        setSection('studio');
                      }}
                      className="mkt-btn-primary"
                    >
                      <Clapperboard className="h-4 w-4" />
                      فتح مشاريع الفيديو ({camp.projects_count || 0})
                    </button>
                  </div>
                </div>
              );
            })}
            {!loading && campaigns.length === 0 && (
              <div className="mkt-card md:col-span-2 text-center text-sm font-semibold mkt-muted">
                لا توجد حملات مسجلة بعد — اضغط «حملة تسويقية جديدة» للبدء.
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 2: INTERACTIVE VIDEO & SCENE PRODUCTION STUDIO                 */}
      {/* ================================================================== */}
      {section === 'studio' && (
        <div className="space-y-4">
          <div className="mkt-card">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="grid flex-1 gap-3 md:grid-cols-2">
                <div>
                  <label className="mkt-label">الحملة النشطة</label>
                  <select
                    className="mkt-well"
                    value={selectedCampaign?.id || ''}
                    onChange={(e) => {
                      const cid = e.target.value;
                      setSelectedCampaignId(cid);
                      const fp = projects.find((p) => p.campaign_id === cid);
                      setSelectedProjectId(fp?.id || '');
                    }}
                  >
                    {campaigns.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mkt-label">مشروع الفيديو / الحلقة</label>
                  <select
                    className="mkt-well"
                    value={selectedProject?.id || ''}
                    onChange={(e) => setSelectedProjectId(e.target.value)}
                  >
                    {campaignProjects.length === 0 && <option value="">لا توجد مشاريع في هذه الحملة بعد</option>}
                    {campaignProjects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} — {p.title} ({p.source_path} · {(p.output_types || []).join('+')})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <button onClick={() => setShowNewProject((v) => !v)} className="mkt-btn-primary">
                <Plus className="h-4 w-4" />
                مشروع فيديو جديد (معالج A+B)
              </button>
            </div>
          </div>

          {showNewProject && (
            <fieldset className="mkt-card" aria-label="مشروع فيديو جديد" disabled={busyKey === 'create-project'} style={{ border: 0, margin: 0, minWidth: 0 }}>
              <h4 className="mkt-accent-text mb-4 flex items-center gap-2 text-base font-extrabold">
                <Wand2 className="h-5 w-5" />
                معالج إنشاء مشروع فيديو (MEDIA PRODUCTION MASTER — AR)
              </h4>

              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <label className="mkt-label">عنوان الفيديو / الحلقة *</label>
                  <input
                    className="mkt-well"
                    placeholder="مثال: ريل تعليمي — فرد المعجون بفاي مان"
                    value={newProj.title}
                    onChange={(e) => setNewProj({ ...newProj, title: e.target.value })}
                  />
                </div>
                <div>
                  <label className="mkt-label">الهدف والموجز السريع</label>
                  <input
                    className="mkt-well"
                    placeholder="شرح خطوات تأسيس الدهان بـ 3 سكاكين معجون وإبراز جودة فاي تك"
                    value={newProj.goal}
                    onChange={(e) => setNewProj({ ...newProj, goal: e.target.value })}
                  />
                </div>
              </div>

              <div className="mt-3 grid gap-3 md:grid-cols-4">
                <div>
                  <label className="mkt-label">ملف المنشأة (القسم 00)</label>
                  <select
                    className="mkt-well"
                    value={newProj.brand_profile_id || 'BP-PHI01'}
                    onChange={(e) =>
                      setNewProj({ ...newProj, brand_profile_id: e.target.value as BrandProfileId })
                    }
                  >
                    {Object.values(BRAND_PROFILES).map((bp) => (
                      <option key={bp.id} value={bp.id}>
                        {bp.id} — {bp.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mkt-label">الشريحة المستهدفة (تخطيط تحريري)</label>
                  <select
                    className="mkt-well"
                    value={newProj.audience_segment || 'AUD-01'}
                    onChange={(e) =>
                      setNewProj({ ...newProj, audience_segment: e.target.value as AudienceSegmentId })
                    }
                  >
                    {AUDIENCE_SEGMENTS.map((aud) => (
                      <option key={aud.id} value={aud.id}>
                        {aud.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mkt-label">الهدف الإعلامي (GOAL)</label>
                  <select
                    className="mkt-well"
                    value={newProj.primary_goal || 'GOAL-02'}
                    onChange={(e) =>
                      setNewProj({ ...newProj, primary_goal: e.target.value as ContentGoalId })
                    }
                  >
                    {CONTENT_GOALS.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mkt-label">السوق / المدينة</label>
                  <input
                    className="mkt-well"
                    placeholder="الرياض / المنصورة / القاهرة"
                    value={newProj.target_market || 'الرياض'}
                    onChange={(e) => setNewProj({ ...newProj, target_market: e.target.value })}
                  />
                </div>
              </div>

              <div className="mt-4">
                <label className="mkt-label">1) اختر مصدر المادة (A01–A04)</label>
                <div className="grid gap-2.5 md:grid-cols-2">
                  {SOURCE_PATHS.map((sp) => {
                    const active = newProj.source_path === sp.id;
                    return (
                      <button
                        key={sp.id}
                        type="button"
                        onClick={() => setNewProj({ ...newProj, source_path: sp.id })}
                        className={`mkt-wizard-opt ${active ? 'is-active' : ''}`}
                      >
                        <div className="text-sm font-extrabold">{sp.title}</div>
                        <div className="mkt-muted mt-1 text-xs">{sp.description}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-4">
                <label className="mkt-label">2) اختر نوع أو أكثر للناتج (B01–B11)</label>
                <div className="flex flex-wrap gap-2">
                  {OUTPUT_TYPES.map((ot) => {
                    const active = newProj.output_types.includes(ot.id);
                    return (
                      <button
                        key={ot.id}
                        type="button"
                        onClick={() => {
                          const next = active
                            ? newProj.output_types.filter((x) => x !== ot.id)
                            : [...newProj.output_types, ot.id];
                          setNewProj({
                            ...newProj,
                            output_types: next.length ? next : [ot.id],
                            aspect_ratio: ot.defaultAspectRatio,
                          });
                        }}
                        className={`mkt-chip ${active ? 'is-on' : ''}`}
                        title={ot.description}
                      >
                        {ot.id} · {ot.shortTitle}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-4 grid gap-3 md:grid-cols-4">
                <div>
                  <label className="mkt-label">منصة توليد الصور</label>
                  <select
                    className="mkt-well"
                    value={newProj.image_platform}
                    onChange={(e) => setNewProj({ ...newProj, image_platform: e.target.value })}
                  >
                    {allImagePlatforms.map((pl) => (
                      <option key={pl.id} value={pl.id}>
                        {pl.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mkt-label">منصة توليد الفيديو</label>
                  <select
                    className="mkt-well"
                    value={newProj.video_platform}
                    onChange={(e) => setNewProj({ ...newProj, video_platform: e.target.value })}
                  >
                    {allVideoPlatforms.map((pl) => (
                      <option key={pl.id} value={pl.id}>
                        {pl.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mkt-label">نسبة الكادر</label>
                  <select
                    className="mkt-well"
                    value={newProj.aspect_ratio}
                    onChange={(e) => setNewProj({ ...newProj, aspect_ratio: e.target.value })}
                  >
                    <option value="9:16">9:16 رأسي (Reels / TikTok / Shorts)</option>
                    <option value="16:9">16:9 أفقي (YouTube / عرض شاشة)</option>
                    <option value="1:1">1:1 مربع</option>
                    <option value="4:5">4:5 منشور</option>
                  </select>
                </div>
                <div>
                  <label className="mkt-label">المدة المستهدفة (ثانية)</label>
                  <input
                    type="number"
                    className="mkt-well mkt-tnum"
                    value={newProj.duration_sec}
                    onChange={(e) => setNewProj({ ...newProj, duration_sec: Number(e.target.value) })}
                  />
                </div>
              </div>

              <div className="mkt-subcard mt-4">
                <div className="mkt-pos-text flex flex-wrap items-center justify-between gap-2 text-xs font-extrabold">
                  <span>المهارات المفعّلة تلقائياً ({wizardPlan.skills.length}):</span>
                  <span>
                    {wizardPlan.requiresStartEnd
                      ? '⚡ زوج الفريمات START → END إلزامي قبل التحريك'
                      : '✓ مسار مرن بدون فرض START/END إلا عند الحاجة'}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {wizardPlan.skills.map((sk) => (
                    <span
                      key={sk}
                      className="mkt-pill mkt-pill-ok"
                      title={SKILLS_CATALOG[sk]?.summary}
                    >
                      {sk}: {SKILLS_CATALOG[sk]?.title}
                    </span>
                  ))}
                </div>
              </div>

              <div className="mt-4 flex justify-end gap-2">
                <button onClick={() => setShowNewProject(false)} className="mkt-btn-ghost">
                  إلغاء
                </button>
                <button
                  onClick={() => void createProject()}
                  disabled={busyKey === 'create-project'}
                  className="mkt-btn-primary"
                >
                  <Save className="h-4 w-4" />
                  {busyKey === 'create-project' ? 'جاري إنشاء المشروع…' : 'إنشاء المشروع وفتح الاستوديو'}
                </button>
              </div>
            </fieldset>
          )}

          {selectedProject && (
            <div className="space-y-4">
              <div className="mkt-card">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="mkt-pill">{selectedProject.source_path}</span>
                      {(selectedProject.output_types || []).map((b) => (
                        <span key={b} className="mkt-pill mkt-pill-info">
                          {b}
                        </span>
                      ))}
                      <span className="mkt-pill mkt-pill-muted mkt-tnum">
                        {selectedProject.aspect_ratio} · {selectedProject.fps}fps · {selectedProject.duration_sec}ث
                      </span>
                    </div>
                    <h3 className="mt-1.5 text-lg font-extrabold">{selectedProject.title}</h3>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => void updateProject(selectedProject.id, draft.value.projectEdits[selectedProject.id] as Partial<ProjectRow>)}
                      disabled={busyKey === `save-project-${selectedProject.id}` || !Object.keys(draft.value.projectEdits[selectedProject.id] || {}).length}
                      className="mkt-btn-primary"
                    >
                      <Save className="h-4 w-4" />
                      {busyKey === `save-project-${selectedProject.id}` ? 'جاري الحفظ…' : 'حفظ تعديلات المشروع'}
                    </button>
                    <button
                      onClick={() => void runAiScriptBreakdown()}
                      disabled={busyKey === 'ai-script'}
                      className="mkt-btn-primary"
                    >
                      <Sparkles className="h-4 w-4" />
                      {busyKey === 'ai-script'
                        ? 'جاري توليد الاسكربت والمشاهد...'
                        : 'توليد الاسكربت والمشاهد بالـ AI'}
                    </button>
                    <button
                      onClick={() => void runAiAgentPack()}
                      disabled={busyKey === 'ai-agent-pack'}
                      className="mkt-btn-ghost"
                    >
                      <Wand2 className="mkt-accent-text h-4 w-4" />
                      {busyKey === 'ai-agent-pack'
                        ? 'جاري صياغة برومبتات الإيجنت...'
                        : 'توليد حزمة برومبتات الإيجنت الشاملة (AI)'}
                    </button>
                    <button onClick={exportProductionPack} className="mkt-btn-ghost">
                      <Download className="h-4 w-4" />
                      تحميل ملف الإيجنت (.MD)
                    </button>
                    <button
                      onClick={() => void exportProductionPackDocx()}
                      disabled={busyKey === 'export-docx'}
                      className="mkt-btn-ghost"
                    >
                      <Download className="mkt-info-text h-4 w-4" />
                      {busyKey === 'export-docx'
                        ? 'جاري تضمين الصور وبناء الوورد...'
                        : 'تحميل ملف وورد بالصور (.DOCX)'}
                    </button>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  {[
                    { id: 'storyboard' as const, label: `المشاهد والفريمات (${scenes.length})`, icon: Film },
                    { id: 'script' as const, label: 'الاسكربت والهوية وبرومبت الإيجنت', icon: Layers },
                    { id: 'standards' as const, label: 'التحديثات والمنصات المستحدثة', icon: Wand2 },
                    { id: 'qc' as const, label: 'بوابات G00–G07 وقائمة القبول (16)', icon: CheckCircle2 },
                  ].map((st) => {
                    const Icon = st.icon;
                    return (
                      <button
                        key={st.id}
                        onClick={() => setStudioSubTab(st.id)}
                        className={studioSubTab === st.id ? 'mkt-btn-primary' : 'mkt-btn-ghost'}
                      >
                        <Icon className="h-4 w-4" />
                        {st.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* SUB-TAB A: INTERACTIVE STORYBOARD */}
              {studioSubTab === 'storyboard' && (
                <div className="grid gap-4 lg:grid-cols-12">
                  <div className="mkt-card lg:col-span-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-extrabold">قائمة المشاهد (Storyboard)</h4>
                      <button
                        onClick={() => void addScene()}
                        disabled={busyKey === 'add-scene'}
                        className="mkt-btn-ghost"
                      >
                        <Plus className="h-4 w-4" />
                        مشهد
                      </button>
                    </div>

                    <div className="space-y-2.5">
                      {scenes.map((sc, idx) => {
                        const active = selectedScene?.id === sc.id;
                        const staleEnd = isEndKeyframeStale(sc);
                        return (
                          <div
                            key={sc.id}
                            onClick={() => setSelectedSceneId(sc.id)}
                            className={`mkt-scene-item ${active ? 'is-active' : ''}`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="mkt-pill mkt-tnum">#{idx + 1}</span>
                                <span className="truncate text-xs font-extrabold">{sc.title}</span>
                              </div>
                              <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                                <button onClick={() => void moveScene(idx, -1)} className="mkt-icon-btn" title="أعلى">
                                  <ArrowUp className="h-3.5 w-3.5" />
                                </button>
                                <button onClick={() => void moveScene(idx, 1)} className="mkt-icon-btn" title="أسفل">
                                  <ArrowDown className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  onClick={() => void deleteScene(sc.id)}
                                  className="mkt-icon-btn mkt-bad-text"
                                  title="حذف"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>

                            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                              <span className="mkt-pill mkt-pill-muted">
                                {SCENE_STATUS_LABELS[sc.status] || sc.status}
                              </span>
                              <span className="mkt-pill mkt-pill-muted mkt-tnum">{sc.duration_sec}ث</span>
                              {sc.start_keyframe_url && (
                                <span className="mkt-pill mkt-pill-ok mkt-tnum">START v{sc.start_version || 1}</span>
                              )}
                              {sc.end_keyframe_url && (
                                <span className={`mkt-pill ${staleEnd ? 'mkt-pill-bad' : 'mkt-pill-info'}`}>
                                  {staleEnd ? '⚠️ END يحتاج تحديث' : 'END ✓'}
                                </span>
                              )}
                              {sc.video_clip_url && <span className="mkt-pill mkt-pill-ok">🎬 فيديو</span>}
                            </div>
                          </div>
                        );
                      })}
                      {scenes.length === 0 && (
                        <div className="mkt-subcard text-center text-xs font-semibold mkt-muted">
                          اضغط «توليد الاسكربت والمشاهد بالـ AI» أو أضف مشهداً يدوياً للبدء.
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="mkt-card lg:col-span-8">
                    {!selectedScene ? (
                      <div className="mkt-muted py-12 text-center text-sm font-semibold">
                        اختر مشهداً من القائمة أو أضف مشهداً جديداً لتجهيزه.
                      </div>
                    ) : (
                      <div className="space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="mkt-accent-text text-xs font-extrabold">{selectedScene.scene_code}</span>
                            <h4 className="text-base font-extrabold">{selectedScene.title}</h4>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              onClick={() => void runAiScenePrompts()}
                              disabled={busyKey === 'ai-prompts'}
                              className="mkt-btn-ghost"
                            >
                              <Sparkles className="mkt-accent-text h-4 w-4" />
                              {busyKey === 'ai-prompts' ? 'جاري الصياغة...' : 'توليد برومبتات T03/T04/T05'}
                            </button>
                            <button
                              onClick={() => void saveScene(selectedScene)}
                              disabled={busyKey === `save-scene-${selectedScene.id}`}
                              className="mkt-btn-primary"
                            >
                              <Save className="h-4 w-4" />
                              حفظ المشهد
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          {[
                            { id: 'script' as const, label: 'السيناريو والصنعة (T02)', icon: Layers },
                            { id: 'keyframes' as const, label: 'الصور والفريمات (START→END)', icon: ImageIcon },
                            { id: 'video' as const, label: 'تحريك الفيديو (S08)', icon: Video },
                            { id: 'audio' as const, label: 'التعليق الصوتي (S12)', icon: Mic },
                          ].map((tb) => {
                            const Icon = tb.icon;
                            return (
                              <button
                                key={tb.id}
                                onClick={() => setSceneTab(tb.id)}
                                className={sceneTab === tb.id ? 'mkt-btn-primary' : 'mkt-btn-ghost'}
                              >
                                <Icon className="h-4 w-4" />
                                {tb.label}
                              </button>
                            );
                          })}
                        </div>

                        {sceneTab === 'script' && (
                          <div className="space-y-3">
                            <div className="grid gap-3 md:grid-cols-3">
                              <div>
                                <label className="mkt-label">عنوان المشهد</label>
                                <input
                                  className="mkt-well"
                                  value={selectedScene.title}
                                  onChange={(e) =>
                                    editScene(selectedScene.id, { title: e.target.value })
                                  }
                                />
                              </div>
                              <div>
                                <label className="mkt-label">المدة (ثانية)</label>
                                <input
                                  type="number"
                                  className="mkt-well mkt-tnum"
                                  value={selectedScene.duration_sec}
                                  onChange={(e) =>
                                    editScene(selectedScene.id, { duration_sec: Number(e.target.value) })
                                  }
                                />
                              </div>
                              <div>
                                <label className="mkt-label">حالة المشهد</label>
                                <select
                                  className="mkt-well"
                                  value={selectedScene.status}
                                  onChange={(e) =>
                                    editScene(selectedScene.id, { status: e.target.value })
                                  }
                                >
                                  {Object.entries(SCENE_STATUS_LABELS).map(([k, v]) => (
                                    <option key={k} value={k}>
                                      {v}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </div>

                            <div>
                              <label className="mkt-label">مراجع الهوية المربوطة بالمشهد (C/P/E/V)</label>
                              <div className="flex flex-wrap gap-1.5">
                                {identityAssets.map((a) => {
                                  const active = (selectedScene.identity_refs || []).includes(a.asset_code);
                                  return (
                                    <button
                                      key={a.id}
                                      type="button"
                                      onClick={() => {
                                        const cur = selectedScene.identity_refs || [];
                                        const next = active
                                          ? cur.filter((x) => x !== a.asset_code)
                                          : [...cur, a.asset_code];
                                        editScene(selectedScene.id, { identity_refs: next });
                                      }}
                                      className={`mkt-chip ${active ? 'is-on' : ''}`}
                                    >
                                      {a.asset_code} · {a.name}
                                    </button>
                                  );
                                })}
                                {identityAssets.length === 0 && (
                                  <span className="mkt-muted text-xs">
                                    أضف مراجعك (مثل C01 فاي مان) في تبويب «مكتبة الهوية» لربطها هنا.
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="grid gap-3 md:grid-cols-2">
                              <div>
                                <label className="mkt-label">حالة البداية (START)</label>
                                <textarea
                                  rows={2}
                                  className="mkt-well"
                                  value={selectedScene.start_state}
                                  onChange={(e) =>
                                    editScene(selectedScene.id, { start_state: e.target.value })
                                  }
                                />
                              </div>
                              <div>
                                <label className="mkt-label">حالة النهاية (END)</label>
                                <textarea
                                  rows={2}
                                  className="mkt-well"
                                  value={selectedScene.end_state}
                                  onChange={(e) =>
                                    editScene(selectedScene.id, { end_state: e.target.value })
                                  }
                                />
                              </div>
                              <div>
                                <label className="mkt-label">فعل الشخصية / حركة الصنعة (القبضة، التلامس — S21)</label>
                                <textarea
                                  rows={2}
                                  className="mkt-well"
                                  value={selectedScene.action_craft}
                                  onChange={(e) =>
                                    editScene(selectedScene.id, { action_craft: e.target.value })
                                  }
                                />
                              </div>
                              <div>
                                <label className="mkt-label">حركة الكاميرا والإضاءة (S11)</label>
                                <textarea
                                  rows={2}
                                  className="mkt-well"
                                  value={selectedScene.camera_motion}
                                  onChange={(e) =>
                                    editScene(selectedScene.id, { camera_motion: e.target.value })
                                  }
                                />
                              </div>
                              <div>
                                <label className="mkt-label">المؤثرات والنص العربي (S10)</label>
                                <textarea
                                  rows={2}
                                  className="mkt-well"
                                  value={selectedScene.vfx_arabic_text}
                                  onChange={(e) =>
                                    editScene(selectedScene.id, { vfx_arabic_text: e.target.value })
                                  }
                                />
                              </div>
                              <div>
                                <label className="mkt-label">الثوابت وشروط القبول</label>
                                <textarea
                                  rows={2}
                                  className="mkt-well"
                                  value={selectedScene.keep_constants}
                                  onChange={(e) =>
                                    editScene(selectedScene.id, { keep_constants: e.target.value })
                                  }
                                />
                              </div>
                              <div>
                                <label className="mkt-label">الألوان والإضاءة للمشهد (S11)</label>
                                <input
                                  className="mkt-well"
                                  placeholder="مثال: برتقالي #FF6800، إضاءة موقع نهارية متزنة"
                                  value={selectedSceneMeta.color_lighting || activeProjectMeta.color_palette}
                                  onChange={(e) =>
                                    editSceneMeta(selectedScene, { color_lighting: e.target.value })
                                  }
                                />
                              </div>
                              <div>
                                <label className="mkt-label">الانتقال للمشهد التالي</label>
                                <select
                                  className="mkt-well"
                                  value={selectedSceneMeta.transition_note}
                                  onChange={(e) =>
                                    editSceneMeta(selectedScene, { transition_note: e.target.value })
                                  }
                                >
                                  {SCENE_TRANSITIONS.map((tr) => (
                                    <option key={tr} value={tr}>
                                      {tr}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </div>
                          </div>
                        )}

                        {sceneTab === 'keyframes' && (
                          <div className="space-y-4">
                            {isEndKeyframeStale(selectedScene) && (
                              <div
                                className="mkt-subcard text-xs font-bold"
                                style={{
                                  background: 'var(--status-negative-soft, rgba(244,63,94,0.14))',
                                  color: 'var(--status-negative, #9f1239)',
                                }}
                              >
                                ⚠️ تنبيه قاعدة التبعية (A01): تم تعديل Start Keyframe إلى النسخة v{selectedScene.start_version} بعد إنشاء End Keyframe (المبني على v{selectedScene.end_based_on_start_version}). يلزم إعادة فحص أو تحديث فريم النهاية.
                              </div>
                            )}

                            <div className="grid gap-3 md:grid-cols-2">
                              <div>
                                <label className="mkt-label">منصة توليد الصور لهذا المشهد</label>
                                <select
                                  className="mkt-well"
                                  value={selectedScene.image_platform || selectedProject.image_platform}
                                  onChange={(e) =>
                                    editScene(selectedScene.id, { image_platform: e.target.value })
                                  }
                                >
                                  {allImagePlatforms.map((pl) => (
                                    <option key={pl.id} value={pl.id}>
                                      {pl.name}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div className="flex items-end">
                                <div className="mkt-muted text-xs font-semibold">
                                  كل الصور والفريمات المولّدة أو المرفوعة تُحفظ تلقائياً في <b>ستوريدج تيليجرام</b> وتُعرض مباشرة هنا.
                                </div>
                              </div>
                            </div>

                            <div className="grid gap-3 md:grid-cols-2">
                              <div>
                                <div className="mb-1 flex items-center justify-between text-xs font-bold">
                                  <span>برومبت صورة الأساس (T03)</span>
                                  <button
                                    onClick={() => void copyText(selectedScene.prompt_base_image, 'برومبت T03')}
                                    className="mkt-accent-text cursor-pointer"
                                  >
                                    نسخ
                                  </button>
                                </div>
                                <textarea
                                  rows={3}
                                  className="mkt-well"
                                  value={selectedScene.prompt_base_image}
                                  onChange={(e) =>
                                    editScene(selectedScene.id, { prompt_base_image: e.target.value })
                                  }
                                />
                              </div>
                              <div>
                                <div className="mb-1 flex items-center justify-between text-xs font-bold">
                                  <span>برومبت START → END (T04)</span>
                                  <button
                                    onClick={() => void copyText(selectedScene.prompt_start_end, 'برومبت T04')}
                                    className="mkt-accent-text cursor-pointer"
                                  >
                                    نسخ
                                  </button>
                                </div>
                                <textarea
                                  rows={3}
                                  className="mkt-well"
                                  value={selectedScene.prompt_start_end}
                                  onChange={(e) =>
                                    editScene(selectedScene.id, { prompt_start_end: e.target.value })
                                  }
                                />
                              </div>
                            </div>

                            <div className="grid gap-3 md:grid-cols-3">
                              {(
                                [
                                  { key: 'base_image_url', label: '1) صورة الأساس (S04)' },
                                  { key: 'start_keyframe_url', label: `2) Start Keyframe (S05 · v${selectedScene.start_version || 0})` },
                                  { key: 'end_keyframe_url', label: '3) End Keyframe (S06)' },
                                ] as const
                              ).map((slot) => {
                                const imgUrl = selectedScene[slot.key];
                                return (
                                  <div key={slot.key} className="mkt-subcard flex flex-col justify-between gap-2.5">
                                    <div className="mkt-accent-text text-xs font-extrabold">{slot.label}</div>
                                    <div className="mkt-media-frame flex aspect-[9/12] items-center justify-center">
                                      {imgUrl ? (
                                        <img src={imgUrl} alt={slot.label} className="h-full w-full object-cover" />
                                      ) : (
                                        <span className="mkt-muted text-xs font-semibold">لا توجد صورة بعد</span>
                                      )}
                                    </div>
                                    <div className="flex flex-col gap-1.5">
                                      <button
                                        onClick={() => void runAiImage(slot.key)}
                                        disabled={busyKey === `ai-img-${slot.key}`}
                                        className="mkt-btn-primary w-full"
                                      >
                                        <Sparkles className="h-3.5 w-3.5" />
                                        {busyKey === `ai-img-${slot.key}`
                                          ? 'جاري التوليد...'
                                          : (selectedScene.image_platform || selectedProject.image_platform || '').startsWith('replicate_')
                                          ? 'توليد بـ Replicate → تيليجرام'
                                          : 'توليد AI → تيليجرام'}
                                      </button>
                                      {slot.key === 'end_keyframe_url' && selectedScene.start_keyframe_url && (
                                        <button
                                          onClick={() => void runAiImage('end_keyframe_url', 'replicate_flux_kontext')}
                                          disabled={busyKey === 'ai-img-end_keyframe_url'}
                                          className="mkt-btn-ghost w-full"
                                        >
                                          <Wand2 className="mkt-accent-text h-3.5 w-3.5" />
                                          تثبيت END من START بـ Flux Kontext
                                        </button>
                                      )}
                                      <label className="mkt-btn-ghost w-full">
                                        <Upload className="h-3.5 w-3.5" />
                                        رفع لستوريدج تيليجرام
                                        <input
                                          type="file"
                                          accept="image/*"
                                          className="hidden"
                                          onChange={(e) => void handleSceneMediaUpload(e.target.files?.[0], slot.key)}
                                        />
                                      </label>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {sceneTab === 'video' && (
                          <div className="space-y-4">
                            <div className="grid gap-3 md:grid-cols-2">
                              <div>
                                <label className="mkt-label">منصة تحريك/توليد الفيديو (S20)</label>
                                <select
                                  className="mkt-well"
                                  value={selectedScene.video_platform || selectedProject.video_platform}
                                  onChange={(e) =>
                                    editScene(selectedScene.id, { video_platform: e.target.value })
                                  }
                                >
                                  {allVideoPlatforms.map((pl) => (
                                    <option key={pl.id} value={pl.id}>
                                      {pl.name}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              {(() => {
                                const cap = getPlatformCapability(
                                  'video',
                                  selectedScene.video_platform || selectedProject.video_platform,
                                  combinedCustomPlatforms
                                );
                                return cap ? (
                                  <div className="mkt-subcard text-xs">
                                    <div className="mkt-info-text font-extrabold">
                                      قدرات المنصة: {cap.supportsStartEnd ? '✅ يدعم Start+End' : '⚠️ لا يدعم Start+End'} · حتى {cap.maxDurationSec}ث
                                    </div>
                                    <div className="mkt-muted mt-1 text-xs">{cap.notes}</div>
                                  </div>
                                ) : null;
                              })()}
                            </div>

                            <div>
                              <div className="mb-1 flex items-center justify-between text-xs font-bold">
                                <span>برومبت الحركة (T05 — S08)</span>
                                <button
                                  onClick={() => void runVideoAdapterCheck()}
                                  disabled={busyKey === 'ai-video'}
                                  className="mkt-accent-text cursor-pointer"
                                >
                                  فحص S20 + نسخ T05 وتسجيل محاولة T08
                                </button>
                              </div>
                              <textarea
                                rows={5}
                                className="mkt-well"
                                value={selectedScene.prompt_motion}
                                onChange={(e) =>
                                  editScene(selectedScene.id, { prompt_motion: e.target.value })
                                }
                              />
                            </div>

                            <div>
                              <div className="mb-1 flex items-center justify-between text-xs font-bold">
                                <span>برومبت المونتاج والمؤثرات العربية واللون (T06 — S09/S10/S11)</span>
                                <button
                                  onClick={() =>
                                    void copyText(
                                      selectedSceneMeta.prompt_editing_t06 ||
                                        buildEditingVfxPrompt(selectedScene, selectedProject, identityAssets),
                                      'برومبت T06'
                                    )
                                  }
                                  className="mkt-accent-text cursor-pointer"
                                >
                                  نسخ
                                </button>
                              </div>
                              <textarea
                                rows={4}
                                className="mkt-well"
                                value={
                                  selectedSceneMeta.prompt_editing_t06 ||
                                  buildEditingVfxPrompt(selectedScene, selectedProject, identityAssets)
                                }
                                onChange={(e) =>
                                  editSceneMeta(selectedScene, { prompt_editing_t06: e.target.value })
                                }
                              />
                            </div>

                            <div className="grid gap-3 md:grid-cols-2">
                              <div className="mkt-subcard space-y-2">
                                <div className="text-xs font-extrabold">
                                  التحريك المباشر (Replicate Kling v2.1) أو الرفع لستوريدج تيليجرام
                                </div>
                                <button
                                  onClick={() => void runReplicateVideo()}
                                  disabled={busyKey === 'rep-video'}
                                  className="mkt-btn-primary w-full"
                                >
                                  <Video className="h-4 w-4" />
                                  {busyKey === 'rep-video'
                                    ? 'جاري توليد الفيديو على Replicate (قد يستغرق ~90ث)...'
                                    : '🎬 توليد فيديو 1080p بـ Replicate Kling → تيليجرام'}
                                </button>
                                <label className="mkt-btn-ghost w-full">
                                  <Upload className="h-4 w-4" />
                                  {busyKey === 'upload-video_clip_url' ? 'جاري الرفع...' : 'رفع فيديو MP4 جاهز لتيليجرام (≤ 20 MB)'}
                                  <input
                                    type="file"
                                    accept="video/*"
                                    className="hidden"
                                    onChange={(e) => void handleSceneMediaUpload(e.target.files?.[0], 'video_clip_url')}
                                  />
                                </label>
                                {selectedScene.video_clip_url && (
                                  <video
                                    src={selectedScene.video_clip_url}
                                    controls
                                    className="mt-3 max-h-64 w-full rounded-xl bg-black"
                                  />
                                )}
                              </div>

                              <div className="mkt-subcard">
                                <div className="mb-2 text-xs font-extrabold">
                                  رابط أرشيف خارجي (للفيديوهات الأكبر من 20 MB)
                                </div>
                                <input
                                  className="mkt-well"
                                  placeholder="https://drive.google.com/..."
                                  value={selectedScene.external_video_url}
                                  onChange={(e) =>
                                    editScene(selectedScene.id, { external_video_url: e.target.value })
                                  }
                                />
                              </div>
                            </div>
                          </div>
                        )}

                        {sceneTab === 'audio' && (
                          <div className="space-y-3">
                            <div>
                              <label className="mkt-label">نص التعليق الصوتي أو الحوار للمشهد (S12)</label>
                              <textarea
                                rows={3}
                                className="mkt-well"
                                placeholder="اكتب جملة التعليق الصوتي لهذا المشهد باللهجة المطلوبة..."
                                value={selectedScene.audio_notes}
                                onChange={(e) =>
                                  editScene(selectedScene.id, { audio_notes: e.target.value })
                                }
                              />
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <button
                                onClick={() => void runAiVoiceover()}
                                disabled={busyKey === 'ai-voice'}
                                className="mkt-btn-primary"
                              >
                                <Mic className="h-4 w-4" />
                                {busyKey === 'ai-voice'
                                  ? 'جاري التوليد والحفظ...'
                                  : 'توليد صوت عربي بـ ElevenLabs → تيليجرام'}
                              </button>
                              <label className="mkt-btn-ghost">
                                <Upload className="h-4 w-4" />
                                رفع ملف صوتي لتيليجرام
                                <input
                                  type="file"
                                  accept="audio/*"
                                  className="hidden"
                                  onChange={(e) => void handleSceneMediaUpload(e.target.files?.[0], 'voiceover_url')}
                                />
                              </label>
                            </div>
                            {selectedScene.voiceover_url && (
                              <audio src={selectedScene.voiceover_url} controls className="w-full" />
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* SUB-TAB B: FULL PROJECT SCRIPT, V1.1 BRAND & MASTER AGENT PROMPT */}
              {studioSubTab === 'script' && (
                <div className="space-y-4">
                  <div className="mkt-card space-y-4">
                    <div className="grid gap-4 md:grid-cols-2">
                      <div>
                        <label className="mkt-label">الاسكربت الكامل للمشروع</label>
                        <textarea
                          rows={10}
                          className="mkt-well"
                          value={selectedProject.script_text}
                          onChange={(e) =>
                            editProject(selectedProject.id, { script_text: e.target.value })
                          }
                        />
                      </div>
                      <div>
                        <label className="mkt-label">نص التعليق الصوتي (Voiceover)</label>
                        <textarea
                          rows={10}
                          className="mkt-well"
                          value={selectedProject.voiceover_text}
                          onChange={(e) =>
                            editProject(selectedProject.id, { voiceover_text: e.target.value })
                          }
                        />
                      </div>
                    </div>
                    <div className="flex justify-end">
                      <button
                        onClick={() =>
                          void updateProject(selectedProject.id, {
                            script_text: selectedProject.script_text,
                            voiceover_text: selectedProject.voiceover_text,
                            episode_log: selectedProject.episode_log,
                          })
                        }
                        className="mkt-btn-primary"
                        disabled={busyKey === `save-project-${selectedProject.id}`}
                      >
                        <Save className="h-4 w-4" />
                        {busyKey === `save-project-${selectedProject.id}` ? 'جاري الحفظ…' : 'حفظ الاسكربت والتعليق'}
                      </button>
                    </div>
                  </div>

                  {/* v1.1 Brand, Audience, Color Bible & Ready-to-Execute Agent Master Prompt */}
                  <div className="mkt-card space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="mkt-accent-text text-base font-extrabold">
                          بطاقة المنشأة والألوان وبرومبت تشغيل الإيجنت الشامل (القسم 00 + القسم 15)
                        </h4>
                        <p className="mkt-muted text-xs">
                          تُدمج هذه البطاقة تلقائياً في ملف الوورد (.DOCX) وملف الماركدوان (.MD) ليسهل تسليمها مباشرة لأي إيجنت تنفيذ.
                        </p>
                      </div>
                      <button
                        onClick={() =>
                          editProjectMeta(selectedProject, {
                            agent_master_prompt: buildAgentMasterPrompt({
                              campaignName: selectedCampaign?.name || 'حملة فاي تك',
                              campaign: selectedCampaign,
                              project: {
                                ...selectedProject,
                                active_skills: (selectedProject.active_skills || []) as any,
                              },
                              scenes,
                              identityAssets,
                            }),
                          })
                        }
                        className="mkt-btn-ghost"
                      >
                        <RefreshCw className="h-4 w-4" />
                        تحديث برومبت الإيجنت من البطاقة
                      </button>
                    </div>

                    <div className="grid gap-3 md:grid-cols-3">
                      <div>
                        <label className="mkt-label">ملف المنشأة</label>
                        <select
                          className="mkt-well"
                          value={activeProjectMeta.brand_profile_id}
                          onChange={(e) =>
                            editProjectMeta(selectedProject, {
                              brand_profile_id: e.target.value as BrandProfileId,
                            })
                          }
                        >
                          {Object.values(BRAND_PROFILES).map((bp) => (
                            <option key={bp.id} value={bp.id}>
                              {bp.id} — {bp.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mkt-label">الشريحة المستهدفة (تقسيم تحريري)</label>
                        <select
                          className="mkt-well"
                          value={activeProjectMeta.audience_segment}
                          onChange={(e) =>
                            editProjectMeta(selectedProject, {
                              audience_segment: e.target.value as AudienceSegmentId,
                            })
                          }
                        >
                          {AUDIENCE_SEGMENTS.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.title}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mkt-label">الهدف الأساسي للمحتوى (GOAL)</label>
                        <select
                          className="mkt-well"
                          value={activeProjectMeta.primary_goal}
                          onChange={(e) =>
                            editProjectMeta(selectedProject, {
                              primary_goal: e.target.value as ContentGoalId,
                            })
                          }
                        >
                          {CONTENT_GOALS.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.title}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mkt-label">السوق / المدينة</label>
                        <input
                          className="mkt-well"
                          value={activeProjectMeta.target_market}
                          onChange={(e) =>
                            editProjectMeta(selectedProject, { target_market: e.target.value })
                          }
                        />
                      </div>
                      <div>
                        <label className="mkt-label">الخدمة أو المنتج المعروض</label>
                        <input
                          className="mkt-well"
                          placeholder="مثال: تشطيب شقق / قفل ذكي / توريد مواد دهان"
                          value={activeProjectMeta.service_product}
                          onChange={(e) =>
                            editProjectMeta(selectedProject, { service_product: e.target.value })
                          }
                        />
                      </div>
                      <div>
                        <label className="mkt-label">الفعل المطلوب (CTA) ورابط العرض الموثق</label>
                        <input
                          className="mkt-well"
                          placeholder="مثال: اطلب معاينة أو احجز عبر المتجر"
                          value={activeProjectMeta.cta_action}
                          onChange={(e) =>
                            editProjectMeta(selectedProject, { cta_action: e.target.value })
                          }
                        />
                      </div>
                    </div>

                    <div className="grid gap-3 md:grid-cols-2">
                      <div>
                        <label className="mkt-label">لوحة الألوان المعتمدة (Hex)</label>
                        <input
                          className="mkt-well"
                          value={activeProjectMeta.color_palette}
                          onChange={(e) =>
                            editProjectMeta(selectedProject, { color_palette: e.target.value })
                          }
                        />
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          {extractHexColors(activeProjectMeta.color_palette).map((hex) => (
                            <span
                              key={hex}
                              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-extrabold shadow-sm"
                              style={{
                                background: hex,
                                color:
                                  hex === '#FFFFFF' || hex === '#FFF8ED' ? '#1E1E1E' : '#FFFFFF',
                              }}
                              dir="ltr"
                            >
                              {hex}
                            </span>
                          ))}
                        </div>
                      </div>
                      <div>
                        <label className="mkt-label">أسلوب الإضاءة واللون (S11)</label>
                        <input
                          className="mkt-well"
                          value={activeProjectMeta.lighting_style}
                          onChange={(e) =>
                            editProjectMeta(selectedProject, { lighting_style: e.target.value })
                          }
                        />
                      </div>
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between text-xs font-extrabold">
                        <span>برومبت تشغيل الإيجنت الشامل (جاهز للنسخ والتسليم المباشر — القسم 15)</span>
                        <button
                          onClick={() =>
                            void copyText(
                              activeProjectMeta.agent_master_prompt ||
                                buildAgentMasterPrompt({
                                  campaignName: selectedCampaign?.name || 'حملة فاي تك',
                                  campaign: selectedCampaign,
                                  project: {
                                    ...selectedProject,
                                    active_skills: (selectedProject.active_skills || []) as any,
                                  },
                                  scenes,
                                  identityAssets,
                                }),
                              'برومبت تشغيل الإيجنت'
                            )
                          }
                          className="mkt-accent-text cursor-pointer"
                        >
                          نسخ البرومبت الشامل
                        </button>
                      </div>
                      <textarea
                        rows={8}
                        className="mkt-well"
                        value={
                          activeProjectMeta.agent_master_prompt ||
                          buildAgentMasterPrompt({
                            campaignName: selectedCampaign?.name || 'حملة فاي تك',
                            campaign: selectedCampaign,
                            project: {
                              ...selectedProject,
                              active_skills: (selectedProject.active_skills || []) as any,
                            },
                            scenes,
                            identityAssets,
                          })
                        }
                        onChange={(e) =>
                          editProjectMeta(selectedProject, { agent_master_prompt: e.target.value })
                        }
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* SUB-TAB B2: DYNAMIC UPDATES, NEW PLATFORMS & CUSTOM RULES */}
              {studioSubTab === 'standards' && (
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="mkt-card space-y-3">
                    <h4 className="mkt-accent-text text-sm font-extrabold">
                      إضافة منصة / موديل AI مستحدث (صور أو فيديو)
                    </h4>
                    <p className="mkt-muted text-xs">
                      أضف أي نموذج جديد يصدر (مثل Veo 4 أو Kling 3 أو Midjourney v8) ليظهر فوراً في قوائم المشروع ويُراعى في فحوصات S20 والبرومبتات.
                    </p>
                    <div className="grid gap-3 md:grid-cols-2">
                      <div>
                        <label className="mkt-label">اسم المنصة / الموديل *</label>
                        <input
                          className="mkt-well"
                          placeholder="مثال: Veo 3.5 / Kling 2.5 Pro"
                          value={newPlatformDraft.name}
                          onChange={(e) =>
                            setNewPlatformDraft({ ...newPlatformDraft, name: e.target.value })
                          }
                        />
                      </div>
                      <div>
                        <label className="mkt-label">النوع</label>
                        <select
                          className="mkt-well"
                          value={newPlatformDraft.kind}
                          onChange={(e) =>
                            setNewPlatformDraft({
                              ...newPlatformDraft,
                              kind: e.target.value as 'image' | 'video',
                            })
                          }
                        >
                          <option value="video">منصة فيديو / تحريك</option>
                          <option value="image">منصة توليد صور</option>
                        </select>
                      </div>
                      <div>
                        <label className="mkt-label">أقصى مدة لقطة (ثانية)</label>
                        <input
                          type="number"
                          className="mkt-well mkt-tnum"
                          value={newPlatformDraft.maxDurationSec}
                          onChange={(e) =>
                            setNewPlatformDraft({
                              ...newPlatformDraft,
                              maxDurationSec: Number(e.target.value) || 10,
                            })
                          }
                        />
                      </div>
                      <div className="flex items-end pb-2">
                        <label className="flex cursor-pointer items-center gap-2 text-xs font-bold">
                          <input
                            type="checkbox"
                            checked={newPlatformDraft.supportsStartEnd}
                            onChange={(e) =>
                              setNewPlatformDraft({
                                ...newPlatformDraft,
                                supportsStartEnd: e.target.checked,
                              })
                            }
                          />
                          يدعم فريم بداية + نهاية (Start + End Keyframe)
                        </label>
                      </div>
                    </div>
                    <div>
                      <label className="mkt-label">ملاحظات وإرشادات الاستخدام</label>
                      <input
                        className="mkt-well"
                        placeholder="أفضل إعدادات نسبة كادر أو ملاحظات برومبت للموديل الجديد"
                        value={newPlatformDraft.notes}
                        onChange={(e) =>
                          setNewPlatformDraft({ ...newPlatformDraft, notes: e.target.value })
                        }
                      />
                    </div>
                    <div className="flex justify-end">
                      <button
                        onClick={() => {
                          if (!newPlatformDraft.name.trim()) {
                            return notify('err', 'اكتب اسم المنصة أو الموديل أولاً');
                          }
                          const created: PlatformCapability = {
                            id: `custom_${Date.now().toString(36)}`,
                            name: newPlatformDraft.name.trim(),
                            kind: newPlatformDraft.kind,
                            supportsStartEnd: newPlatformDraft.supportsStartEnd,
                            maxDurationSec: newPlatformDraft.maxDurationSec,
                            aspectRatios: ['9:16', '16:9', '1:1'],
                            apiIntegrated: false,
                            providerKey: 'EXTERNAL',
                            notes: newPlatformDraft.notes.trim() || 'موديل مستحدث مضاف من الاستوديو',
                          };
                          const nextGlobal = [...globalStandards.custom_platforms, created];
                          saveGlobalStandards({
                            ...globalStandards,
                            custom_platforms: nextGlobal,
                          });
                          editProjectMeta(selectedProject, {
                            custom_platforms: [...activeProjectMeta.custom_platforms, created],
                          });
                          setNewPlatformDraft({
                            name: '',
                            kind: 'video',
                            supportsStartEnd: true,
                            maxDurationSec: 10,
                            notes: '',
                          });
                          notify('ok', `تمت إضافة المنصة المستحدثة "${created.name}"`);
                        }}
                        className="mkt-btn-primary"
                      >
                        <Plus className="h-4 w-4" />
                        إضافة المنصة المستحدثة
                      </button>
                    </div>

                    {combinedCustomPlatforms.length > 0 && (
                      <div className="space-y-2 pt-2">
                        <div className="text-xs font-extrabold">المنصات المستحدثة المفعّلة:</div>
                        {combinedCustomPlatforms.map((cp) => (
                          <div key={cp.id} className="mkt-subcard flex items-center justify-between gap-2">
                            <div>
                              <div className="text-xs font-extrabold">
                                {cp.name} ({cp.kind === 'image' ? 'صور' : 'فيديو'})
                              </div>
                              <div className="mkt-muted text-xs">
                                {cp.supportsStartEnd ? '✅ يدعم Start+End' : '⚠️ لا يدعم Start+End'} · {cp.notes}
                              </div>
                            </div>
                            <button
                              onClick={() => {
                                saveGlobalStandards({
                                  ...globalStandards,
                                  custom_platforms: globalStandards.custom_platforms.filter(
                                    (x) => x.id !== cp.id
                                  ),
                                });
                                editProjectMeta(selectedProject, {
                                  custom_platforms: activeProjectMeta.custom_platforms.filter(
                                    (x) => x.id !== cp.id
                                  ),
                                });
                              }}
                              className="mkt-icon-btn mkt-bad-text"
                              title="حذف"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="mkt-card space-y-3">
                    <h4 className="mkt-pos-text text-sm font-extrabold">
                      القواعد والمعايير المستحدثة للإنتاج والبرومبتات
                    </h4>
                    <p className="mkt-muted text-xs">
                      أي قاعدة تكتبها هنا تُحقن تلقائياً داخل محرك Gemini للبرومبتات وفي ملفات الإيجنت (.MD و .DOCX).
                    </p>
                    <textarea
                      rows={9}
                      className="mkt-well"
                      placeholder="مثال: 1) إبراز رقم المواصفة الهندسية أسفل اليمين بخط Cairo فقط. 2) عدم وضع شعار فاي تك فوق منطقة أزرار TikTok السفلية."
                      value={activeProjectMeta.custom_rules}
                      onChange={(e) =>
                        editProjectMeta(selectedProject, { custom_rules: e.target.value })
                      }
                    />
                    <div className="flex flex-wrap justify-end gap-2">
                      <button
                        onClick={() => {
                          saveGlobalStandards({
                            custom_platforms: combinedCustomPlatforms,
                            custom_rules: activeProjectMeta.custom_rules,
                          });
                          notify('ok', 'تم حفظ القواعد والمنصات كافتراضي لجميع المشاريع القادمة');
                        }}
                        className="mkt-btn-ghost"
                      >
                        تعميم كافتراضي للمشاريع القادمة
                      </button>
                      <button
                        onClick={() =>
                          void updateProject(selectedProject.id, {
                            episode_log: selectedProject.episode_log,
                          })
                        }
                        disabled={busyKey === `save-project-${selectedProject.id}`}
                        className="mkt-btn-primary"
                      >
                        <Save className="h-4 w-4" />
                        حفظ التحديثات في المشروع
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* SUB-TAB C: QUALITY GATES & 16-ITEM CHECKLIST */}
              {studioSubTab === 'qc' && (
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="mkt-card space-y-3">
                    <h4 className="mkt-accent-text text-sm font-extrabold">بوابات الفحص المرحلية (G00–G07)</h4>
                    {QUALITY_GATES.map((g) => {
                      const val = selectedProject.gates_state?.[g.id] || 'pending';
                      return (
                        <div key={g.id} className="mkt-subcard flex items-center justify-between gap-3">
                          <div>
                            <div className="text-xs font-extrabold">
                              {g.id} — {g.title}
                            </div>
                            <div className="mkt-muted text-xs">{g.description}</div>
                          </div>
                          <select
                            disabled={busyKey === `save-project-${selectedProject.id}`}
                            className="mkt-well max-w-[135px]"
                            value={val}
                            onChange={(e) => {
                              const next = {
                                ...(selectedProject.gates_state || {}),
                                [g.id]: e.target.value as GateStatus,
                              };
                              editProject(selectedProject.id, { gates_state: next });
                              void updateProject(selectedProject.id, { gates_state: next });
                            }}
                          >
                            <option value="pending">قيد الانتظار</option>
                            <option value="passed">ناجح ✓</option>
                            <option value="needs_fix">يحتاج إصلاح</option>
                            <option value="na">غير منطبق</option>
                          </select>
                        </div>
                      );
                    })}
                  </div>

                  <div className="mkt-card space-y-2.5">
                    <h4 className="mkt-pos-text text-sm font-extrabold">قائمة القبول النهائي (T10 — 16 بنداً)</h4>
                    <div className="max-h-[540px] space-y-2 overflow-y-auto pl-1">
                      {ACCEPTANCE_ITEMS.map((item) => {
                        const val = selectedProject.acceptance_checklist?.[item.id] || 'needs_fix';
                        return (
                          <div key={item.id} className="mkt-subcard flex items-center justify-between gap-2 py-2.5">
                            <span className="text-xs font-semibold">{item.label}</span>
                            <select
                              disabled={busyKey === `save-project-${selectedProject.id}`}
                              className="mkt-well max-w-[125px]"
                              value={val}
                              onChange={(e) => {
                                const next = {
                                  ...(selectedProject.acceptance_checklist || {}),
                                  [item.id]: e.target.value as 'passed' | 'needs_fix' | 'na',
                                };
                                editProject(selectedProject.id, { acceptance_checklist: next });
                                void updateProject(selectedProject.id, { acceptance_checklist: next });
                              }}
                            >
                              <option value="passed">ناجح ✓</option>
                              <option value="needs_fix">يحتاج إصلاح</option>
                              <option value="na">غير منطبق</option>
                            </select>
                          </div>
                        );
                      })}
                    </div>

                    {runs.length > 0 && (
                      <div className="pt-3">
                        <h5 className="mb-2 text-xs font-extrabold">آخر عمليات التوليد المسجلة (T08)</h5>
                        <div className="space-y-1.5 text-xs">
                          {runs.slice(0, 6).map((r) => (
                            <div key={r.id} className="mkt-subcard flex items-center justify-between py-2">
                              <span className="font-semibold">
                                {r.run_kind} · {r.provider} ({r.status})
                              </span>
                              <span className="mkt-tnum mkt-muted">{r.created_at.slice(0, 16).replace('T', ' ')}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 3: IDENTITY LIBRARY (C/P/E/V) + TELEGRAM STORAGE               */}
      {/* ================================================================== */}
      {section === 'identity' && (
        <div className="space-y-4">
          {/* REPLICATE AVATAR LORA STUDIO */}
          <div className="mkt-card space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="mkt-accent-text text-base font-extrabold">
                  🎭 استوديو تدريب وربط الأفاتار على Replicate (Flux Dev LoRA)
                </h3>
                <p className="mkt-muted text-xs">
                  ارفع صور الأفاتار (10–25 صورة متنوعة) أو ملف ZIP لتدريب موديل LoRA خاص تحت حساب{' '}
                  <b dir="ltr">{repInfo.account?.username || 'phitech'}</b> وربطه تلقائياً بتوليد الصور والفيديو.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {repInfo.configured ? (
                  <span className="mkt-pill mkt-pill-ok">
                    ✓ متصل بـ Replicate ({repInfo.account?.username || 'phitech'})
                  </span>
                ) : (
                  <span className="mkt-pill mkt-pill-warn">تحقق من اتصال Replicate</span>
                )}
                <button onClick={() => void loadReplicateStatus()} className="mkt-btn-ghost">
                  <RefreshCw className="h-3.5 w-3.5" />
                  تحديث التدريبات
                </button>
              </div>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              {/* Train New Avatar */}
              <div className="mkt-subcard space-y-3">
                <div className="text-xs font-extrabold">1) تدريب أفاتار جديد (ostris/flux-dev-lora-trainer)</div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="mkt-label">ربط بشخصية في المكتبة</label>
                    <select
                      className="mkt-well"
                      value={repTrainForm.identityAssetId}
                      onChange={(e) => setRepTrainForm({ ...repTrainForm, identityAssetId: e.target.value })}
                    >
                      <option value="">إنشاء مرجع شخصية جديد تلقائياً</option>
                      {identityAssets
                        .filter((a) => a.kind === 'character')
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.asset_code} — {a.name}
                          </option>
                        ))}
                    </select>
                  </div>
                  <div>
                    <label className="mkt-label">اسم الموديل على Replicate *</label>
                    <input
                      className="mkt-well"
                      dir="ltr"
                      placeholder="phiman-avatar"
                      value={repTrainForm.modelName}
                      onChange={(e) => setRepTrainForm({ ...repTrainForm, modelName: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="mkt-label">كلمة التفعيل (Trigger Word) *</label>
                    <input
                      className="mkt-well"
                      dir="ltr"
                      placeholder="PHIMAN_AVATAR"
                      value={repTrainForm.triggerWord}
                      onChange={(e) => setRepTrainForm({ ...repTrainForm, triggerWord: e.target.value })}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="mkt-label">الخطوات</label>
                      <input
                        type="number"
                        className="mkt-well mkt-tnum"
                        value={repTrainForm.steps}
                        onChange={(e) => setRepTrainForm({ ...repTrainForm, steps: Number(e.target.value) || 1000 })}
                      />
                    </div>
                    <div>
                      <label className="mkt-label">LoRA Rank</label>
                      <input
                        type="number"
                        className="mkt-well mkt-tnum"
                        value={repTrainForm.loraRank}
                        onChange={(e) => setRepTrainForm({ ...repTrainForm, loraRank: Number(e.target.value) || 32 })}
                      />
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="mkt-btn-ghost flex-1">
                    <Upload className="h-4 w-4" />
                    {repTrainFiles.length
                      ? `تم اختيار ${repTrainFiles.length} ملف`
                      : 'اختر صور الأفاتار (أو ملف .ZIP)'}
                    <input
                      type="file"
                      multiple
                      accept="image/*,.zip"
                      className="hidden"
                      onChange={(e) => setRepTrainFiles(Array.from(e.target.files || []))}
                    />
                  </label>
                  <button
                    onClick={() => void startReplicateTraining()}
                    disabled={busyKey === 'rep-train'}
                    className="mkt-btn-primary"
                  >
                    <Sparkles className="h-4 w-4" />
                    {busyKey === 'rep-train' ? 'جاري الرفع وبدء التدريب...' : 'ابدأ تدريب الأفاتار الآن'}
                  </button>
                </div>
              </div>

              {/* Link Existing Model + Active Trainings */}
              <div className="mkt-subcard space-y-3">
                <div className="text-xs font-extrabold">2) أو ربط موديل أفاتار مدرّب مسبقاً على Replicate</div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="mkt-label">الشخصية المستهدفة</label>
                    <select
                      className="mkt-well"
                      value={repLinkForm.identityAssetId || identityAssets[0]?.id || ''}
                      onChange={(e) => setRepLinkForm({ ...repLinkForm, identityAssetId: e.target.value })}
                    >
                      {identityAssets.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.asset_code} — {a.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mkt-label">اسم الموديل (owner/model)</label>
                    <input
                      className="mkt-well"
                      dir="ltr"
                      placeholder="phitech/phiman-avatar"
                      value={repLinkForm.modelSlug}
                      onChange={(e) => setRepLinkForm({ ...repLinkForm, modelSlug: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="mkt-label">كلمة التفعيل (Trigger Word)</label>
                    <input
                      className="mkt-well"
                      dir="ltr"
                      placeholder="PHIMAN_AVATAR"
                      value={repLinkForm.triggerWord}
                      onChange={(e) => setRepLinkForm({ ...repLinkForm, triggerWord: e.target.value })}
                    />
                  </div>
                  <div className="flex items-end">
                    <button
                      onClick={() => void linkExistingReplicateModel()}
                      disabled={busyKey === 'rep-link'}
                      className="mkt-btn-primary w-full"
                    >
                      ربط الموديل بالشخصية
                    </button>
                  </div>
                </div>

                {repInfo.trainings.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <div className="text-xs font-extrabold">تدريبات الأفاتار على Replicate:</div>
                    {repInfo.trainings.slice(0, 4).map((tr) => {
                      const matchedAsset = identityAssets.find(
                        (a) => parseReplicateAvatarUrl(a.external_url)?.trainingId === tr.id
                      );
                      return (
                        <div
                          key={tr.id}
                          className="mkt-well flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <span dir="ltr" className="font-bold">
                            {tr.destination || tr.id} · {tr.triggerWord || 'LoRA'} ·{' '}
                            <b>{tr.status}</b>
                          </span>
                          <button
                            onClick={() => void syncReplicateTraining(tr.id, matchedAsset?.id)}
                            disabled={busyKey === `rep-sync-${tr.id}`}
                            className="mkt-accent-text cursor-pointer font-extrabold"
                          >
                            مزامنة وتفعيل
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="mkt-card">
            <h3 className="mkt-accent-text mb-3 text-base font-extrabold">
              إضافة مرجع جديد إلى مكتبة الهوية والاستمرارية (S03 / T07)
            </h3>
            <div className="grid gap-3 md:grid-cols-4">
              <div>
                <label className="mkt-label">النوع</label>
                <select
                  className="mkt-well"
                  value={newAsset.kind}
                  onChange={(e) => {
                    const k = e.target.value as IdentityAssetRow['kind'];
                    const p = k === 'character' ? 'C01' : k === 'product' ? 'P01' : k === 'environment' ? 'E01' : 'V01';
                    setNewAsset({ ...newAsset, kind: k, asset_code: p });
                  }}
                >
                  {Object.entries(KIND_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mkt-label">الكود الثابت</label>
                <input
                  className="mkt-well"
                  value={newAsset.asset_code}
                  onChange={(e) => setNewAsset({ ...newAsset, asset_code: e.target.value })}
                />
              </div>
              <div className="md:col-span-2">
                <label className="mkt-label">الاسم *</label>
                <input
                  className="mkt-well"
                  placeholder="مثال: فاي مان (المرجع الحالي) / فاي الصغير / سكينة معجون عريضة"
                  value={newAsset.name}
                  onChange={(e) => setNewAsset({ ...newAsset, name: e.target.value })}
                />
              </div>
              <div className="md:col-span-2">
                <label className="mkt-label">الثوابت (لا تتغير بين المشاهد)</label>
                <input
                  className="mkt-well"
                  placeholder="برتقالي #FF6800، أسود فحمي #1E1E1E، خوذة فاي مان..."
                  value={newAsset.fixed_traits}
                  onChange={(e) => setNewAsset({ ...newAsset, fixed_traits: e.target.value })}
                />
              </div>
              <div className="md:col-span-2">
                <label className="mkt-label">المسموح بتغييره</label>
                <input
                  className="mkt-well"
                  placeholder="الإيماءة، الإضاءة المحيطة، زاوية الكاميرا"
                  value={newAsset.allowed_changes}
                  onChange={(e) => setNewAsset({ ...newAsset, allowed_changes: e.target.value })}
                />
              </div>
            </div>
            <div className="mt-3 flex justify-end">
              <button
                onClick={() => void createIdentityAsset()}
                disabled={busyKey === 'create-asset'}
                className="mkt-btn-primary"
              >
                <Plus className="h-4 w-4" />
                إضافة للمكتبة
              </button>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {identityAssets.map((a) => {
              const repSpec = parseReplicateAvatarUrl(a.external_url);
              return (
                <div key={a.id} className="mkt-card">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="mkt-pill">
                      {a.asset_code} · {KIND_LABELS[a.kind]}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {repSpec && (
                        <span className={`mkt-pill ${repSpec.version ? 'mkt-pill-ok' : 'mkt-pill-warn'}`}>
                          🎭 {repSpec.triggerWord || 'LoRA'} {repSpec.version ? '✓' : `(${repSpec.status})`}
                        </span>
                      )}
                      <span className="mkt-tnum mkt-muted text-xs font-bold">v{a.version}</span>
                    </div>
                  </div>
                  <h4 className="mt-2 text-base font-extrabold">{a.name}</h4>
                  {repSpec && (
                    <p className="mkt-info-text mt-1 text-xs font-bold" dir="ltr">
                      Replicate: {repSpec.slug}
                    </p>
                  )}
                  {a.fixed_traits && <p className="mt-1 text-xs font-semibold">الثوابت: {a.fixed_traits}</p>}
                {a.allowed_changes && <p className="mkt-muted mt-0.5 text-xs">المسموح: {a.allowed_changes}</p>}

                <div className="mkt-media-frame mt-3 flex aspect-video items-center justify-center">
                  {a.media_url ? (
                    <img src={a.media_url} alt={a.name} className="h-full w-full object-cover" />
                  ) : (
                    <span className="mkt-muted text-xs font-semibold">لم تُرفع صورة مرجعية بعد</span>
                  )}
                </div>

                <label className="mkt-btn-ghost mt-3 w-full">
                  <Upload className="h-4 w-4" />
                  رفع مرجع إلى ستوريدج تيليجرام
                  <input
                    type="file"
                    accept="image/*,audio/*"
                    className="hidden"
                    onChange={(e) => void uploadIdentityImage(a, e.target.files?.[0])}
                  />
                </label>
              </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
