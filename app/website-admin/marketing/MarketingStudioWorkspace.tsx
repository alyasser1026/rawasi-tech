"use client";

import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
  buildProductionPackMarkdown,
  buildUtmUrl,
  computeProductionPlan,
  getPlatformCapability,
  IMAGE_PLATFORMS,
  isEndKeyframeStale,
  OUTPUT_TYPES,
  QUALITY_GATES,
  SKILLS_CATALOG,
  SOCIAL_PLATFORMS,
  SOURCE_PATHS,
  VIDEO_PLATFORMS,
  type GateStatus,
  type OutputTypeId,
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

export default function MarketingStudioWorkspace({
  isFullPage = false,
}: {
  isFullPage?: boolean;
}) {
  const [section, setSection] = useState<'campaigns' | 'studio' | 'identity'>('campaigns');
  const [loading, setLoading] = useState(true);
  const [migrationMissing, setMigrationMissing] = useState(false);
  const [toastMsg, setToastMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [identityAssets, setIdentityAssets] = useState<IdentityAssetRow[]>([]);
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>('');
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [scenes, setScenes] = useState<SceneRow[]>([]);
  const [runs, setRuns] = useState<GenerationRunRow[]>([]);
  const [selectedSceneId, setSelectedSceneId] = useState<string>('');
  const [sceneTab, setSceneTab] = useState<'script' | 'keyframes' | 'video' | 'audio'>('script');
  const [studioSubTab, setStudioSubTab] = useState<'storyboard' | 'script' | 'qc'>('storyboard');
  const [busyKey, setBusyKey] = useState<string>('');

  // Create campaign form
  const [showNewCampaign, setShowNewCampaign] = useState(false);
  const [newCamp, setNewCamp] = useState({
    name: '',
    objective: '',
    target_audience: '',
    platforms: ['Instagram Reels', 'TikTok'] as string[],
    utm_source: 'meta',
    utm_medium: 'paid_social',
    utm_campaign: '',
    landing_url: 'https://www.phi-tech.org/store',
    planned_budget: 0,
    currency: 'SAR',
    claims_verified: false,
  });

  // Create project wizard
  const [showNewProject, setShowNewProject] = useState(false);
  const [newProj, setNewProj] = useState({
    title: '',
    goal: '',
    source_path: 'A01' as SourcePathId,
    output_types: ['B01', 'B03'] as OutputTypeId[],
    target_platforms: ['Instagram Reels', 'TikTok'] as string[],
    aspect_ratio: '9:16',
    fps: 24,
    duration_sec: 30,
    dialect: 'عامية مصرية احترافية',
    has_voiceover: true,
    has_music: true,
    image_platform: 'gemini_image',
    video_platform: 'veo_3',
  });

  // Create identity asset form
  const [newAsset, setNewAsset] = useState({
    asset_code: 'C01',
    kind: 'character' as 'character' | 'product' | 'environment' | 'voice',
    name: '',
    description: '',
    fixed_traits: '',
    allowed_changes: '',
  });

  const notify = useCallback((type: 'ok' | 'err', text: string) => {
    setToastMsg({ type, text });
    setTimeout(() => setToastMsg((cur) => (cur?.text === text ? null : cur)), 5000);
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const headers = await authHeaders();
      const [cRes, iRes, pRes] = await Promise.all([
        fetch('/api/marketing/campaigns', { headers }),
        fetch('/api/marketing/identity', { headers }),
        fetch('/api/marketing/projects', { headers }),
      ]);
      const [cJson, iJson, pJson] = await Promise.all([cRes.json(), iRes.json(), pRes.json()]);

      if (cJson?.migrationMissing || iJson?.migrationMissing || pJson?.migrationMissing) {
        setMigrationMissing(true);
      } else {
        setMigrationMissing(false);
      }
      if (cRes.ok) {
        const list: CampaignRow[] = cJson.campaigns || [];
        setCampaigns(list);
        if (!selectedCampaignId && list[0]?.id) setSelectedCampaignId(list[0].id);
      }
      if (iRes.ok) setIdentityAssets(iJson.assets || []);
      if (pRes.ok) {
        const plist: ProjectRow[] = pJson.projects || [];
        setProjects(plist);
        if (!selectedProjectId && plist[0]?.id) setSelectedProjectId(plist[0].id);
      }
    } catch (err: any) {
      notify('err', err?.message || 'تعذّر تحميل بيانات قسم التسويق');
    } finally {
      setLoading(false);
    }
  }, [notify, selectedCampaignId, selectedProjectId]);

  const loadScenes = useCallback(async (projectId: string) => {
    if (!projectId) {
      setScenes([]);
      setRuns([]);
      return;
    }
    try {
      const headers = await authHeaders();
      const res = await fetch(`/api/marketing/scenes?projectId=${encodeURIComponent(projectId)}`, { headers });
      const json = await res.json();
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
    if (selectedProjectId) void loadScenes(selectedProjectId);
  }, [selectedProjectId, loadScenes]);

  const selectedCampaign = useMemo(
    () => campaigns.find((c) => c.id === selectedCampaignId) || campaigns[0] || null,
    [campaigns, selectedCampaignId]
  );

  const campaignProjects = useMemo(
    () =>
      selectedCampaign
        ? projects.filter((p) => p.campaign_id === selectedCampaign.id)
        : projects,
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

  // --- Campaign CRUD ---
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

  // --- Project CRUD ---
  const createProject = async () => {
    if (!selectedCampaign) return notify('err', 'أنشئ حملة أولاً ثم أضف مشروع فيديو بداخلها');
    if (!newProj.title.trim()) return notify('err', 'اكتب عنوان مشروع الفيديو');
    setBusyKey('create-project');
    try {
      const headers = { ...(await authHeaders()), 'Content-Type': 'application/json' };
      const res = await fetch('/api/marketing/projects', {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...newProj, campaign_id: selectedCampaign.id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'فشل إنشاء مشروع الفيديو');
      setProjects((prev) => [json.project, ...prev]);
      setSelectedProjectId(json.project.id);
      setShowNewProject(false);
      setSection('studio');
      setNewProj((prev) => ({ ...prev, title: '', goal: '' }));
      notify('ok', 'تم إنشاء مشروع الفيديو وحساب المهارات والبوابات تلقائياً');
    } catch (err: any) {
      notify('err', err.message);
    } finally {
      setBusyKey('');
    }
  };

  const updateProject = async (id: string, patch: Partial<ProjectRow>) => {
    setBusyKey(`save-project-${id}`);
    try {
      const headers = { ...(await authHeaders()), 'Content-Type': 'application/json' };
      const res = await fetch('/api/marketing/projects', {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ id, ...patch }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setProjects((prev) => prev.map((p) => (p.id === id ? { ...p, ...json.project } : p)));
      notify('ok', 'تم حفظ المشروع');
    } catch (err: any) {
      notify('err', err.message);
    } finally {
      setBusyKey('');
    }
  };

  // --- Scenes CRUD & Reorder ---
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
    setBusyKey(`save-scene-${scene.id}`);
    try {
      const headers = { ...(await authHeaders()), 'Content-Type': 'application/json' };
      const res = await fetch('/api/marketing/scenes', {
        method: 'PATCH',
        headers,
        body: JSON.stringify(scene),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setScenes((prev) => prev.map((s) => (s.id === scene.id ? json.scene : s)));
      notify('ok', `تم حفظ ${scene.scene_code}`);
    } catch (err: any) {
      notify('err', err.message);
    } finally {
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

  // --- Telegram Storage Upload ---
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

  // --- AI Generation Actions ---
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
            ? { ...p, script_text: json.script_text, voiceover_text: json.voiceover_text, status: 'scripting' }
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

  const runAiImage = async (slot: 'base_image_url' | 'start_keyframe_url' | 'end_keyframe_url') => {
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
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setScenes((prev) => prev.map((s) => (s.id === selectedScene.id ? json.scene : s)));
      notify('ok', 'تم توليد الصورة عبر Gemini وحفظها تلقائياً في ستوريدج تيليجرام');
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

  // --- Identity Asset CRUD ---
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

  const exportProductionPack = () => {
    if (!selectedProject) return;
    const md = buildProductionPackMarkdown({
      campaignName: selectedCampaign?.name || 'حملة فاي تك',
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
    a.download = `${selectedProject.code || 'PHI_PACK'}_production_pack.md`;
    a.click();
    URL.revokeObjectURL(url);
    notify('ok', 'تم تصدير حزمة الإنتاج الكاملة (T01 + T02 + T03/T05)');
  };

  // Shared Borderless Glossy surfaces (Zero 1px solid borders)
  const cardCls =
    'rounded-[22px] p-5 specular-top transition-all bg-[var(--surface-card,rgba(255,255,255,0.04))] shadow-[var(--shadow-ambient,0_12px_36px_rgba(0,0,0,0.28))]';
  const subCardCls =
    'rounded-[16px] p-4 bg-[var(--surface-subcard,rgba(255,255,255,0.03))]';
  const inputCls =
    'w-full rounded-[14px] px-3.5 py-2.5 text-sm min-h-[44px] sunken-well bg-black/20 text-[var(--text-primary,#f8fafc)] placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-amber-400/50';
  const btnPrimary =
    'inline-flex items-center justify-center gap-2 rounded-[14px] px-4 py-2.5 min-h-[44px] text-sm font-bold text-slate-950 bg-gradient-to-l from-amber-400 to-orange-500 shadow-[0_8px_24px_rgba(245,158,11,0.28)] hover:brightness-105 active:scale-[0.98] transition cursor-pointer disabled:opacity-50';
  const btnGhost =
    'inline-flex items-center justify-center gap-2 rounded-[14px] px-3.5 py-2 min-h-[44px] text-xs font-semibold bg-white/6 hover:bg-white/12 text-[var(--text-primary,#f8fafc)] transition cursor-pointer disabled:opacity-50';

  const activeCampaignsCount = campaigns.filter((c) => c.status === 'active').length;
  const totalBudget = campaigns.reduce((s, c) => s + Number(c.planned_budget || 0), 0);

  return (
    <div dir="rtl" className="space-y-6 font-[Cairo,sans-serif] text-[var(--text-primary,#f8fafc)]">
      {/* Header Bar */}
      <div className={cardCls}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400/25 to-orange-500/25 text-amber-400">
                <Megaphone className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-xl font-extrabold tracking-tight">
                  قسم التسويق واستوديو الإنتاج التفاعلي (PHI Media OS)
                </h2>
                <p className="text-xs text-slate-400">
                  إدارة الحملات • معالج A01–A04 وB01–B11 • Start/End Keyframes • توليد AI • تخزين عبر ستوريدج تيليجرام
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => void loadAll()} className={btnGhost} disabled={loading}>
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              تحديث
            </button>
            {!isFullPage && (
              <Link href="/website-admin/marketing" className={btnPrimary}>
                <ExternalLink className="h-4 w-4" />
                فتح الاستوديو بملء الشاشة
              </Link>
            )}
            {isFullPage && (
              <Link href="/website-admin" className={btnGhost}>
                العودة لإدارة الموقع
              </Link>
            )}
          </div>
        </div>

        {/* KPI Strip */}
        <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className={subCardCls}>
            <div className="text-xs text-slate-400">إجمالي الحملات</div>
            <div className="mt-1 text-2xl font-black tabular-nums text-amber-400">{campaigns.length}</div>
            <div className="text-[11px] text-emerald-400">نشطة الآن: {activeCampaignsCount}</div>
          </div>
          <div className={subCardCls}>
            <div className="text-xs text-slate-400">مشاريع الفيديو</div>
            <div className="mt-1 text-2xl font-black tabular-nums text-cyan-400">{projects.length}</div>
            <div className="text-[11px] text-slate-400">مشاهد المشروع الحالي: {scenes.length}</div>
          </div>
          <div className={subCardCls}>
            <div className="text-xs text-slate-400">مكتبة الهوية (C/P/E/V)</div>
            <div className="mt-1 text-2xl font-black tabular-nums text-violet-400">{identityAssets.length}</div>
            <div className="text-[11px] text-slate-400">مراجع محفوظة في تيليجرام</div>
          </div>
          <div className={subCardCls}>
            <div className="text-xs text-slate-400">إجمالي الميزانيات المخططة</div>
            <div className="mt-1 text-2xl font-black tabular-nums text-emerald-400">
              {totalBudget.toLocaleString('en-US')} ر.س
            </div>
            <div className="text-[11px] text-slate-400">تخزين الوسائط: Telegram Storage</div>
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
            const active = section === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setSection(t.id)}
                className={
                  active
                    ? btnPrimary
                    : btnGhost
                }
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
          className={`rounded-2xl px-4 py-3 text-sm font-semibold shadow-lg ${
            toastMsg.type === 'ok'
              ? 'bg-emerald-500/20 text-emerald-200'
              : 'bg-rose-500/20 text-rose-200'
          }`}
        >
          {toastMsg.text}
        </div>
      )}

      {/* Migration Warning */}
      {migrationMissing && (
        <div className="rounded-[20px] bg-amber-500/15 p-4 text-sm text-amber-200">
          <div className="flex items-center gap-2 font-bold">
            <AlertTriangle className="h-5 w-5 text-amber-400" />
            جداول قسم التسويق غير مفعّلة في قاعدة البيانات بعد
          </div>
          <p className="mt-1 text-xs leading-relaxed text-amber-100/90">
            شغّل ملف الهجرة <code>supabase/migrations/20261201000000_marketing_studio.sql</code> في Supabase SQL Editor، ثم اضغط «تحديث» لتبدأ الحفظ الفوري في الباك إند.
          </p>
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 1: CAMPAIGNS HUB                                               */}
      {/* ================================================================== */}
      {section === 'campaigns' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-lg font-bold">الحملات التسويقية المحفوظة</h3>
            <button onClick={() => setShowNewCampaign((v) => !v)} className={btnPrimary}>
              <Plus className="h-4 w-4" />
              حملة تسويقية جديدة
            </button>
          </div>

          {showNewCampaign && (
            <div className={cardCls}>
              <h4 className="mb-4 text-base font-bold text-amber-400">إنشاء حملة جديدة</h4>
              <div className="grid gap-3 md:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs text-slate-300">اسم الحملة *</label>
                  <input
                    className={inputCls}
                    placeholder="مثال: حملة إطلاق تشطيبات الرياض Q4"
                    value={newCamp.name}
                    onChange={(e) => setNewCamp({ ...newCamp, name: e.target.value })}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-300">الهدف التسويقي</label>
                  <input
                    className={inputCls}
                    placeholder="زيادة طلبات التشطيب / تعريف بالعلامة"
                    value={newCamp.objective}
                    onChange={(e) => setNewCamp({ ...newCamp, objective: e.target.value })}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-300">الجمهور المستهدف</label>
                  <input
                    className={inputCls}
                    placeholder="ملاك الفلل بالرياض والمنصورة"
                    value={newCamp.target_audience}
                    onChange={(e) => setNewCamp({ ...newCamp, target_audience: e.target.value })}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-300">utm_source</label>
                  <input
                    className={inputCls}
                    value={newCamp.utm_source}
                    onChange={(e) => setNewCamp({ ...newCamp, utm_source: e.target.value })}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-300">utm_campaign</label>
                  <input
                    className={inputCls}
                    placeholder="riyadh_finishing_q4"
                    value={newCamp.utm_campaign}
                    onChange={(e) => setNewCamp({ ...newCamp, utm_campaign: e.target.value })}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-300">الميزانية المخططة (ر.س)</label>
                  <input
                    type="number"
                    className={`${inputCls} tabular-nums`}
                    value={newCamp.planned_budget}
                    onChange={(e) => setNewCamp({ ...newCamp, planned_budget: Number(e.target.value) })}
                  />
                </div>
              </div>

              <div className="mt-4">
                <label className="mb-2 block text-xs text-slate-300">منصات النشر المستهدفة</label>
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
                        className={`rounded-full px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                          active ? 'bg-amber-400 text-slate-950' : 'bg-white/8 text-slate-300 hover:bg-white/14'
                        }`}
                      >
                        {pl}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newCamp.claims_verified}
                    onChange={(e) => setNewCamp({ ...newCamp, claims_verified: e.target.checked })}
                  />
                  تمت مطابقة الأسعار والادعاءات الفنية مع بيانات فاي تك المعتمدة (عقد الربط #6)
                </label>
                <div className="flex gap-2">
                  <button onClick={() => setShowNewCampaign(false)} className={btnGhost}>
                    إلغاء
                  </button>
                  <button
                    onClick={() => void createCampaign()}
                    disabled={busyKey === 'create-campaign'}
                    className={btnPrimary}
                  >
                    <Save className="h-4 w-4" />
                    حفظ الحملة
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Campaigns Grid */}
          <div className="grid gap-4 md:grid-cols-2">
            {campaigns.map((camp) => {
              const utmLink = buildUtmUrl(camp.landing_url, camp);
              return (
                <div key={camp.id} className={cardCls}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-amber-400/20 px-2.5 py-0.5 text-[11px] font-bold text-amber-300 tabular-nums">
                          {camp.code}
                        </span>
                        <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] text-slate-200">
                          {CAMPAIGN_STATUS_LABELS[camp.status] || camp.status}
                        </span>
                        {camp.claims_verified && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[11px] text-emerald-300">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            ادعاءات موثقة
                          </span>
                        )}
                      </div>
                      <h4 className="mt-2 text-base font-extrabold">{camp.name}</h4>
                      <p className="mt-0.5 text-xs text-slate-400">{camp.objective || 'بدون وصف هدف'}</p>
                    </div>
                    <button
                      onClick={() => void deleteCampaign(camp.id)}
                      className="rounded-xl p-2 text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                      title="حذف الحملة"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {(camp.platforms || []).map((pl) => (
                      <span key={pl} className="rounded-full bg-cyan-500/15 px-2.5 py-0.5 text-[11px] text-cyan-200">
                        {pl}
                      </span>
                    ))}
                  </div>

                  <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                    <div className={subCardCls}>
                      <div className="text-[11px] text-slate-400">الفيديوهات</div>
                      <div className="text-lg font-black tabular-nums">{camp.projects_count || 0}</div>
                    </div>
                    <div className={subCardCls}>
                      <div className="text-[11px] text-slate-400">الوسائط</div>
                      <div className="text-lg font-black tabular-nums">{camp.media_count || 0}</div>
                    </div>
                    <div className={subCardCls}>
                      <div className="text-[11px] text-slate-400">الميزانية</div>
                      <div className="text-sm font-black tabular-nums text-emerald-300">
                        {Number(camp.planned_budget || 0).toLocaleString('en-US')} {camp.currency}
                      </div>
                    </div>
                  </div>

                  {/* UTM Preview */}
                  <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-black/25 px-3 py-2 text-[11px] text-slate-300">
                    <span className="truncate" dir="ltr">
                      {utmLink}
                    </span>
                    <button
                      onClick={() => void copyText(utmLink, 'رابط UTM')}
                      className="shrink-0 rounded-lg bg-white/10 px-2 py-1 text-amber-300 hover:bg-white/20 cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                    <select
                      className="rounded-xl bg-black/30 px-3 py-2 text-xs text-slate-200 outline-none"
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
                      className={btnPrimary}
                    >
                      <Clapperboard className="h-4 w-4" />
                      فتح مشاريع الفيديو ({camp.projects_count || 0})
                    </button>
                  </div>
                </div>
              );
            })}
            {!loading && campaigns.length === 0 && (
              <div className={`${cardCls} md:col-span-2 text-center text-sm text-slate-400`}>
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
        <div className="space-y-5">
          {/* Campaign & Project Selector Bar */}
          <div className={cardCls}>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="grid flex-1 gap-3 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-slate-400">الحملة النشطة</label>
                  <select
                    className={inputCls}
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
                  <label className="mb-1 block text-xs text-slate-400">مشروع الفيديو / الحلقة</label>
                  <select
                    className={inputCls}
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
              <button onClick={() => setShowNewProject((v) => !v)} className={btnPrimary}>
                <Plus className="h-4 w-4" />
                مشروع فيديو جديد (معالج A+B)
              </button>
            </div>
          </div>

          {/* Interactive A+B Production Wizard */}
          {showNewProject && (
            <div className={cardCls}>
              <h4 className="mb-4 flex items-center gap-2 text-base font-bold text-amber-400">
                <Wand2 className="h-5 w-5" />
                معالج إنشاء مشروع فيديو (MEDIA PRODUCTION MASTER — AR)
              </h4>

              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-slate-300">عنوان الفيديو / الحلقة *</label>
                  <input
                    className={inputCls}
                    placeholder="مثال: ريل تعليمي — فرد المعجون بفاي مان"
                    value={newProj.title}
                    onChange={(e) => setNewProj({ ...newProj, title: e.target.value })}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-300">الهدف والموجز السريع</label>
                  <input
                    className={inputCls}
                    placeholder="شرح خطوات تأسيس الدهان بـ 3 سكاكين معجون وإبراز جودة فاي تك"
                    value={newProj.goal}
                    onChange={(e) => setNewProj({ ...newProj, goal: e.target.value })}
                  />
                </div>
              </div>

              {/* Step A: Source Path */}
              <div className="mt-4">
                <label className="mb-2 block text-xs font-bold text-amber-300">1) اختر مصدر المادة (A01–A04)</label>
                <div className="grid gap-2.5 md:grid-cols-2">
                  {SOURCE_PATHS.map((sp) => {
                    const active = newProj.source_path === sp.id;
                    return (
                      <button
                        key={sp.id}
                        type="button"
                        onClick={() => setNewProj({ ...newProj, source_path: sp.id })}
                        className={`rounded-2xl p-3.5 text-right transition cursor-pointer ${
                          active
                            ? 'bg-amber-400/20 ring-2 ring-amber-400 text-white'
                            : 'bg-white/5 hover:bg-white/10 text-slate-300'
                        }`}
                      >
                        <div className="text-sm font-bold">{sp.title}</div>
                        <div className="mt-1 text-[11px] text-slate-300/90">{sp.description}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step B: Output Types (Multi-select) */}
              <div className="mt-4">
                <label className="mb-2 block text-xs font-bold text-cyan-300">
                  2) اختر نوع أو أكثر للناتج (B01–B11)
                </label>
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
                        className={`rounded-xl px-3 py-2 text-xs font-semibold transition cursor-pointer ${
                          active ? 'bg-cyan-400 text-slate-950' : 'bg-white/7 text-slate-300 hover:bg-white/14'
                        }`}
                        title={ot.description}
                      >
                        {ot.id} · {ot.shortTitle}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step C: Image & Video Generation Platforms + Technical Settings */}
              <div className="mt-4 grid gap-3 md:grid-cols-4">
                <div>
                  <label className="mb-1 block text-xs text-slate-300">منصة توليد الصور</label>
                  <select
                    className={inputCls}
                    value={newProj.image_platform}
                    onChange={(e) => setNewProj({ ...newProj, image_platform: e.target.value })}
                  >
                    {IMAGE_PLATFORMS.map((pl) => (
                      <option key={pl.id} value={pl.id}>
                        {pl.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-300">منصة توليد الفيديو</label>
                  <select
                    className={inputCls}
                    value={newProj.video_platform}
                    onChange={(e) => setNewProj({ ...newProj, video_platform: e.target.value })}
                  >
                    {VIDEO_PLATFORMS.map((pl) => (
                      <option key={pl.id} value={pl.id}>
                        {pl.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-300">نسبة الكادر</label>
                  <select
                    className={inputCls}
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
                  <label className="mb-1 block text-xs text-slate-300">المدة المستهدفة (ثانية)</label>
                  <input
                    type="number"
                    className={`${inputCls} tabular-nums`}
                    value={newProj.duration_sec}
                    onChange={(e) => setNewProj({ ...newProj, duration_sec: Number(e.target.value) })}
                  />
                </div>
              </div>

              {/* Live Auto-Computed Plan Preview */}
              <div className={`mt-4 ${subCardCls}`}>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-emerald-300">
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
                      className="rounded-lg bg-emerald-500/15 px-2 py-1 text-[11px] text-emerald-200"
                      title={SKILLS_CATALOG[sk]?.summary}
                    >
                      {sk}: {SKILLS_CATALOG[sk]?.title}
                    </span>
                  ))}
                </div>
              </div>

              <div className="mt-4 flex justify-end gap-2">
                <button onClick={() => setShowNewProject(false)} className={btnGhost}>
                  إلغاء
                </button>
                <button
                  onClick={() => void createProject()}
                  disabled={busyKey === 'create-project'}
                  className={btnPrimary}
                >
                  <Save className="h-4 w-4" />
                  إنشاء المشروع وفتح الاستوديو
                </button>
              </div>
            </div>
          )}

          {/* Active Project Workspace */}
          {selectedProject && (
            <div className="space-y-4">
              {/* Project Action Strip */}
              <div className={cardCls}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-amber-400/20 px-2.5 py-0.5 text-xs font-bold text-amber-300">
                        {selectedProject.source_path}
                      </span>
                      {(selectedProject.output_types || []).map((b) => (
                        <span key={b} className="rounded-full bg-cyan-400/20 px-2.5 py-0.5 text-xs font-bold text-cyan-200">
                          {b}
                        </span>
                      ))}
                      <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-xs tabular-nums">
                        {selectedProject.aspect_ratio} · {selectedProject.fps}fps · {selectedProject.duration_sec}ث
                      </span>
                    </div>
                    <h3 className="mt-1.5 text-lg font-extrabold">{selectedProject.title}</h3>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => void runAiScriptBreakdown()}
                      disabled={busyKey === 'ai-script'}
                      className={btnPrimary}
                    >
                      <Sparkles className="h-4 w-4" />
                      {busyKey === 'ai-script'
                        ? 'جاري توليد الاسكربت والمشاهد...'
                        : 'توليد الاسكربت والمشاهد بالـ AI'}
                    </button>
                    <button onClick={exportProductionPack} className={btnGhost}>
                      <Download className="h-4 w-4" />
                      تصدير حزمة الإنتاج (MD)
                    </button>
                  </div>
                </div>

                {/* Sub-tabs inside Project */}
                <div className="mt-4 flex flex-wrap gap-2">
                  {[
                    { id: 'storyboard' as const, label: `المشاهد والفريمات (${scenes.length})`, icon: Film },
                    { id: 'script' as const, label: 'الاسكربت والتعليق وإعدادات المنصات', icon: Layers },
                    { id: 'qc' as const, label: 'بوابات G00–G07 وقائمة القبول (16)', icon: CheckCircle2 },
                  ].map((st) => {
                    const Icon = st.icon;
                    return (
                      <button
                        key={st.id}
                        onClick={() => setStudioSubTab(st.id)}
                        className={studioSubTab === st.id ? btnPrimary : btnGhost}
                      >
                        <Icon className="h-4 w-4" />
                        {st.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* SUB-TAB A: INTERACTIVE STORYBOARD & SCENE EDITOR */}
              {studioSubTab === 'storyboard' && (
                <div className="grid gap-4 lg:grid-cols-12">
                  {/* Scenes Rail */}
                  <div className={`${cardCls} lg:col-span-4 space-y-3`}>
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-bold">قائمة المشاهد (Storyboard)</h4>
                      <button
                        onClick={() => void addScene()}
                        disabled={busyKey === 'add-scene'}
                        className={btnGhost}
                      >
                        <Plus className="h-4 w-4" />
                        مشهد
                      </button>
                    </div>

                    <div className="space-y-2">
                      {scenes.map((sc, idx) => {
                        const active = selectedScene?.id === sc.id;
                        const staleEnd = isEndKeyframeStale(sc);
                        return (
                          <div
                            key={sc.id}
                            onClick={() => setSelectedSceneId(sc.id)}
                            className={`rounded-2xl p-3 transition cursor-pointer ${
                              active
                                ? 'bg-amber-400/18 ring-2 ring-amber-400/70'
                                : 'bg-white/4 hover:bg-white/8'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="rounded-lg bg-black/30 px-2 py-0.5 text-[11px] font-bold tabular-nums text-amber-300">
                                  #{idx + 1}
                                </span>
                                <span className="truncate text-xs font-bold">{sc.title}</span>
                              </div>
                              <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                                <button
                                  onClick={() => void moveScene(idx, -1)}
                                  className="rounded-lg p-1 hover:bg-white/10 cursor-pointer"
                                  title="أعلى"
                                >
                                  <ArrowUp className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  onClick={() => void moveScene(idx, 1)}
                                  className="rounded-lg p-1 hover:bg-white/10 cursor-pointer"
                                  title="أسفل"
                                >
                                  <ArrowDown className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  onClick={() => void deleteScene(sc.id)}
                                  className="rounded-lg p-1 text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                                  title="حذف"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>

                            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
                              <span className="rounded-full bg-white/10 px-2 py-0.5">
                                {SCENE_STATUS_LABELS[sc.status] || sc.status}
                              </span>
                              <span className="rounded-full bg-black/25 px-2 py-0.5 tabular-nums">
                                {sc.duration_sec}ث
                              </span>
                              {sc.start_keyframe_url && (
                                <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-emerald-300">
                                  START v{sc.start_version || 1}
                                </span>
                              )}
                              {sc.end_keyframe_url && (
                                <span
                                  className={`rounded-full px-2 py-0.5 ${
                                    staleEnd
                                      ? 'bg-rose-500/25 text-rose-200'
                                      : 'bg-cyan-500/20 text-cyan-200'
                                  }`}
                                >
                                  {staleEnd ? '⚠️ END يحتاج تحديث' : 'END ✓'}
                                </span>
                              )}
                              {sc.video_clip_url && (
                                <span className="rounded-full bg-violet-500/25 px-2 py-0.5 text-violet-200">
                                  🎬 فيديو
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                      {scenes.length === 0 && (
                        <div className="rounded-2xl bg-black/20 p-4 text-center text-xs text-slate-400">
                          اضغط «توليد الاسكربت والمشاهد بالـ AI» أو أضف مشهداً يدوياً للبدء.
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Selected Scene Editor */}
                  <div className={`${cardCls} lg:col-span-8`}>
                    {!selectedScene ? (
                      <div className="py-12 text-center text-sm text-slate-400">
                        اختر مشهداً من القائمة أو أضف مشهداً جديداً لتجهيزه.
                      </div>
                    ) : (
                      <div className="space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="text-xs font-bold text-amber-300">{selectedScene.scene_code}</span>
                            <h4 className="text-base font-extrabold">{selectedScene.title}</h4>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              onClick={() => void runAiScenePrompts()}
                              disabled={busyKey === 'ai-prompts'}
                              className={btnGhost}
                            >
                              <Sparkles className="h-4 w-4 text-amber-400" />
                              {busyKey === 'ai-prompts' ? 'جاري الصياغة...' : 'توليد برومبتات T03/T04/T05'}
                            </button>
                            <button
                              onClick={() => void saveScene(selectedScene)}
                              disabled={busyKey === `save-scene-${selectedScene.id}`}
                              className={btnPrimary}
                            >
                              <Save className="h-4 w-4" />
                              حفظ المشهد
                            </button>
                          </div>
                        </div>

                        {/* Scene 4 inner tabs */}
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
                                className={sceneTab === tb.id ? btnPrimary : btnGhost}
                              >
                                <Icon className="h-4 w-4" />
                                {tb.label}
                              </button>
                            );
                          })}
                        </div>

                        {/* Scene Tab 1: Script & Craft */}
                        {sceneTab === 'script' && (
                          <div className="space-y-3">
                            <div className="grid gap-3 md:grid-cols-3">
                              <div>
                                <label className="mb-1 block text-xs text-slate-400">عنوان المشهد</label>
                                <input
                                  className={inputCls}
                                  value={selectedScene.title}
                                  onChange={(e) =>
                                    setScenes((prev) =>
                                      prev.map((s) => (s.id === selectedScene.id ? { ...s, title: e.target.value } : s))
                                    )
                                  }
                                />
                              </div>
                              <div>
                                <label className="mb-1 block text-xs text-slate-400">المدة (ثانية)</label>
                                <input
                                  type="number"
                                  className={`${inputCls} tabular-nums`}
                                  value={selectedScene.duration_sec}
                                  onChange={(e) =>
                                    setScenes((prev) =>
                                      prev.map((s) =>
                                        s.id === selectedScene.id
                                          ? { ...s, duration_sec: Number(e.target.value) }
                                          : s
                                      )
                                    )
                                  }
                                />
                              </div>
                              <div>
                                <label className="mb-1 block text-xs text-slate-400">حالة المشهد</label>
                                <select
                                  className={inputCls}
                                  value={selectedScene.status}
                                  onChange={(e) =>
                                    setScenes((prev) =>
                                      prev.map((s) => (s.id === selectedScene.id ? { ...s, status: e.target.value } : s))
                                    )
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

                            {/* Identity Refs Picker */}
                            <div>
                              <label className="mb-1.5 block text-xs text-slate-400">
                                مراجع الهوية المربوطة بالمشهد (C/P/E/V)
                              </label>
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
                                        setScenes((prev) =>
                                          prev.map((s) =>
                                            s.id === selectedScene.id ? { ...s, identity_refs: next } : s
                                          )
                                        );
                                      }}
                                      className={`rounded-full px-3 py-1 text-xs font-semibold cursor-pointer ${
                                        active ? 'bg-violet-400 text-slate-950' : 'bg-white/8 text-slate-300'
                                      }`}
                                    >
                                      {a.asset_code} · {a.name}
                                    </button>
                                  );
                                })}
                                {identityAssets.length === 0 && (
                                  <span className="text-xs text-slate-500">
                                    أضف مراجعك (مثل C01 فاي مان) في تبويب «مكتبة الهوية» لربطها هنا.
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="grid gap-3 md:grid-cols-2">
                              <div>
                                <label className="mb-1 block text-xs text-slate-400">حالة البداية (START)</label>
                                <textarea
                                  rows={2}
                                  className={inputCls}
                                  value={selectedScene.start_state}
                                  onChange={(e) =>
                                    setScenes((prev) =>
                                      prev.map((s) =>
                                        s.id === selectedScene.id ? { ...s, start_state: e.target.value } : s
                                      )
                                    )
                                  }
                                />
                              </div>
                              <div>
                                <label className="mb-1 block text-xs text-slate-400">حالة النهاية (END)</label>
                                <textarea
                                  rows={2}
                                  className={inputCls}
                                  value={selectedScene.end_state}
                                  onChange={(e) =>
                                    setScenes((prev) =>
                                      prev.map((s) =>
                                        s.id === selectedScene.id ? { ...s, end_state: e.target.value } : s
                                      )
                                    )
                                  }
                                />
                              </div>
                              <div>
                                <label className="mb-1 block text-xs text-slate-400">
                                  فعل الشخصية / حركة الصنعة (القبضة، التلامس، المادة — S21)
                                </label>
                                <textarea
                                  rows={2}
                                  className={inputCls}
                                  value={selectedScene.action_craft}
                                  onChange={(e) =>
                                    setScenes((prev) =>
                                      prev.map((s) =>
                                        s.id === selectedScene.id ? { ...s, action_craft: e.target.value } : s
                                      )
                                    )
                                  }
                                />
                              </div>
                              <div>
                                <label className="mb-1 block text-xs text-slate-400">حركة الكاميرا والإضاءة (S11)</label>
                                <textarea
                                  rows={2}
                                  className={inputCls}
                                  value={selectedScene.camera_motion}
                                  onChange={(e) =>
                                    setScenes((prev) =>
                                      prev.map((s) =>
                                        s.id === selectedScene.id ? { ...s, camera_motion: e.target.value } : s
                                      )
                                    )
                                  }
                                />
                              </div>
                              <div>
                                <label className="mb-1 block text-xs text-slate-400">المؤثرات والنص العربي (S10)</label>
                                <textarea
                                  rows={2}
                                  className={inputCls}
                                  value={selectedScene.vfx_arabic_text}
                                  onChange={(e) =>
                                    setScenes((prev) =>
                                      prev.map((s) =>
                                        s.id === selectedScene.id ? { ...s, vfx_arabic_text: e.target.value } : s
                                      )
                                    )
                                  }
                                />
                              </div>
                              <div>
                                <label className="mb-1 block text-xs text-slate-400">الثوابت وشروط القبول</label>
                                <textarea
                                  rows={2}
                                  className={inputCls}
                                  value={selectedScene.keep_constants}
                                  onChange={(e) =>
                                    setScenes((prev) =>
                                      prev.map((s) =>
                                        s.id === selectedScene.id ? { ...s, keep_constants: e.target.value } : s
                                      )
                                    )
                                  }
                                />
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Scene Tab 2: Images & Start/End Keyframes (Telegram Storage) */}
                        {sceneTab === 'keyframes' && (
                          <div className="space-y-4">
                            {isEndKeyframeStale(selectedScene) && (
                              <div className="rounded-2xl bg-rose-500/20 p-3 text-xs font-semibold text-rose-200">
                                ⚠️ تنبيه قاعدة التبعية (A01): تم تعديل Start Keyframe إلى النسخة v{selectedScene.start_version} بعد إنشاء End Keyframe (المبني على v{selectedScene.end_based_on_start_version}). يلزم إعادة فحص أو تحديث فريم النهاية.
                              </div>
                            )}

                            <div className="grid gap-3 md:grid-cols-2">
                              <div>
                                <label className="mb-1 block text-xs text-slate-400">منصة توليد الصور لهذا المشهد</label>
                                <select
                                  className={inputCls}
                                  value={selectedScene.image_platform || selectedProject.image_platform}
                                  onChange={(e) =>
                                    setScenes((prev) =>
                                      prev.map((s) =>
                                        s.id === selectedScene.id ? { ...s, image_platform: e.target.value } : s
                                      )
                                    )
                                  }
                                >
                                  {IMAGE_PLATFORMS.map((pl) => (
                                    <option key={pl.id} value={pl.id}>
                                      {pl.name}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div className="flex items-end">
                                <div className="text-[11px] text-slate-400">
                                  كل الصور والفريمات المولّدة أو المرفوعة تُحفظ تلقائياً في <b>ستوريدج تيليجرام</b> وتُعرض مباشرة هنا.
                                </div>
                              </div>
                            </div>

                            {/* Prompt T03 & T04 */}
                            <div className="grid gap-3 md:grid-cols-2">
                              <div>
                                <div className="mb-1 flex items-center justify-between text-xs text-slate-300">
                                  <span>برومبت صورة الأساس (T03)</span>
                                  <button
                                    onClick={() => void copyText(selectedScene.prompt_base_image, 'برومبت T03')}
                                    className="text-amber-300 hover:underline cursor-pointer"
                                  >
                                    نسخ
                                  </button>
                                </div>
                                <textarea
                                  rows={3}
                                  className={inputCls}
                                  value={selectedScene.prompt_base_image}
                                  onChange={(e) =>
                                    setScenes((prev) =>
                                      prev.map((s) =>
                                        s.id === selectedScene.id ? { ...s, prompt_base_image: e.target.value } : s
                                      )
                                    )
                                  }
                                />
                              </div>
                              <div>
                                <div className="mb-1 flex items-center justify-between text-xs text-slate-300">
                                  <span>برومبت START → END (T04)</span>
                                  <button
                                    onClick={() => void copyText(selectedScene.prompt_start_end, 'برومبت T04')}
                                    className="text-amber-300 hover:underline cursor-pointer"
                                  >
                                    نسخ
                                  </button>
                                </div>
                                <textarea
                                  rows={3}
                                  className={inputCls}
                                  value={selectedScene.prompt_start_end}
                                  onChange={(e) =>
                                    setScenes((prev) =>
                                      prev.map((s) =>
                                        s.id === selectedScene.id ? { ...s, prompt_start_end: e.target.value } : s
                                      )
                                    )
                                  }
                                />
                              </div>
                            </div>

                            {/* 3 Keyframe Slots: Base, START, END */}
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
                                  <div key={slot.key} className={`${subCardCls} flex flex-col justify-between gap-2.5`}>
                                    <div className="text-xs font-bold text-amber-300">{slot.label}</div>
                                    <div className="flex aspect-[9/12] items-center justify-center overflow-hidden rounded-xl bg-black/35">
                                      {imgUrl ? (
                                        <img
                                          src={imgUrl}
                                          alt={slot.label}
                                          className="h-full w-full object-cover"
                                        />
                                      ) : (
                                        <span className="text-[11px] text-slate-500">لا توجد صورة بعد</span>
                                      )}
                                    </div>
                                    <div className="flex flex-col gap-1.5">
                                      <button
                                        onClick={() => void runAiImage(slot.key)}
                                        disabled={busyKey === `ai-img-${slot.key}`}
                                        className={btnPrimary}
                                      >
                                        <Sparkles className="h-3.5 w-3.5" />
                                        {busyKey === `ai-img-${slot.key}` ? 'جاري التوليد...' : 'توليد بـ Gemini'}
                                      </button>
                                      <label className={`${btnGhost} w-full`}>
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

                        {/* Scene Tab 3: Video Motion & Platform Adapter */}
                        {sceneTab === 'video' && (
                          <div className="space-y-4">
                            <div className="grid gap-3 md:grid-cols-2">
                              <div>
                                <label className="mb-1 block text-xs text-slate-400">منصة تحريك/توليد الفيديو (S20)</label>
                                <select
                                  className={inputCls}
                                  value={selectedScene.video_platform || selectedProject.video_platform}
                                  onChange={(e) =>
                                    setScenes((prev) =>
                                      prev.map((s) =>
                                        s.id === selectedScene.id ? { ...s, video_platform: e.target.value } : s
                                      )
                                    )
                                  }
                                >
                                  {VIDEO_PLATFORMS.map((pl) => (
                                    <option key={pl.id} value={pl.id}>
                                      {pl.name}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              {(() => {
                                const cap = getPlatformCapability(
                                  'video',
                                  selectedScene.video_platform || selectedProject.video_platform
                                );
                                return cap ? (
                                  <div className={`${subCardCls} text-xs`}>
                                    <div className="font-bold text-cyan-300">
                                      قدرات المنصة: {cap.supportsStartEnd ? '✅ يدعم Start+End' : '⚠️ لا يدعم Start+End'} · حتى {cap.maxDurationSec}ث
                                    </div>
                                    <div className="mt-1 text-[11px] text-slate-400">{cap.notes}</div>
                                  </div>
                                ) : null;
                              })()}
                            </div>

                            <div>
                              <div className="mb-1 flex items-center justify-between text-xs text-slate-300">
                                <span>برومبت الحركة (T05 — S08)</span>
                                <button
                                  onClick={() => void runVideoAdapterCheck()}
                                  disabled={busyKey === 'ai-video'}
                                  className="text-amber-300 hover:underline cursor-pointer"
                                >
                                  فحص S20 + نسخ T05 وتسجيل محاولة T08
                                </button>
                              </div>
                              <textarea
                                rows={5}
                                className={inputCls}
                                value={selectedScene.prompt_motion}
                                onChange={(e) =>
                                  setScenes((prev) =>
                                    prev.map((s) =>
                                      s.id === selectedScene.id ? { ...s, prompt_motion: e.target.value } : s
                                    )
                                  )
                                }
                              />
                            </div>

                            <div className="grid gap-3 md:grid-cols-2">
                              <div className={subCardCls}>
                                <div className="mb-2 text-xs font-bold text-violet-300">
                                  رفع مقطع الفيديو إلى ستوريدج تيليجرام (≤ 20 MB)
                                </div>
                                <label className={`${btnPrimary} w-full`}>
                                  <Upload className="h-4 w-4" />
                                  {busyKey === 'upload-video_clip_url' ? 'جاري الرفع...' : 'رفع فيديو MP4 لتيليجرام'}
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

                              <div className={subCardCls}>
                                <div className="mb-2 text-xs font-bold text-slate-300">
                                  رابط أرشيف خارجي (للفيديوهات الأكبر من 20 MB)
                                </div>
                                <input
                                  className={inputCls}
                                  placeholder="https://drive.google.com/..."
                                  value={selectedScene.external_video_url}
                                  onChange={(e) =>
                                    setScenes((prev) =>
                                      prev.map((s) =>
                                        s.id === selectedScene.id ? { ...s, external_video_url: e.target.value } : s
                                      )
                                    )
                                  }
                                />
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Scene Tab 4: Voiceover (ElevenLabs + Telegram Storage) */}
                        {sceneTab === 'audio' && (
                          <div className="space-y-3">
                            <div>
                              <label className="mb-1 block text-xs text-slate-400">
                                نص التعليق الصوتي أو الحوار للمشهد (S12)
                              </label>
                              <textarea
                                rows={3}
                                className={inputCls}
                                placeholder="اكتب جملة التعليق الصوتي لهذا المشهد باللهجة المطلوبة..."
                                value={selectedScene.audio_notes}
                                onChange={(e) =>
                                  setScenes((prev) =>
                                    prev.map((s) =>
                                      s.id === selectedScene.id ? { ...s, audio_notes: e.target.value } : s
                                    )
                                  )
                                }
                              />
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <button
                                onClick={() => void runAiVoiceover()}
                                disabled={busyKey === 'ai-voice'}
                                className={btnPrimary}
                              >
                                <Mic className="h-4 w-4" />
                                {busyKey === 'ai-voice'
                                  ? 'جاري التوليد والحفظ...'
                                  : 'توليد صوت عربي بـ ElevenLabs → تيليجرام'}
                              </button>
                              <label className={btnGhost}>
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

              {/* SUB-TAB B: FULL PROJECT SCRIPT & VOICEOVER */}
              {studioSubTab === 'script' && (
                <div className={`${cardCls} space-y-4`}>
                  <div className="grid gap-4 md:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-bold text-amber-300">الاسكربت الكامل للمشروع</label>
                      <textarea
                        rows={10}
                        className={inputCls}
                        value={selectedProject.script_text}
                        onChange={(e) =>
                          setProjects((prev) =>
                            prev.map((p) => (p.id === selectedProject.id ? { ...p, script_text: e.target.value } : p))
                          )
                        }
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-bold text-cyan-300">نص التعليق الصوتي (Voiceover)</label>
                      <textarea
                        rows={10}
                        className={inputCls}
                        value={selectedProject.voiceover_text}
                        onChange={(e) =>
                          setProjects((prev) =>
                            prev.map((p) =>
                              p.id === selectedProject.id ? { ...p, voiceover_text: e.target.value } : p
                            )
                          )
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
                        })
                      }
                      className={btnPrimary}
                    >
                      <Save className="h-4 w-4" />
                      حفظ الاسكربت والتعليق
                    </button>
                  </div>
                </div>
              )}

              {/* SUB-TAB C: QUALITY GATES G00-G07 & 16-ITEM ACCEPTANCE CHECKLIST */}
              {studioSubTab === 'qc' && (
                <div className="grid gap-4 md:grid-cols-2">
                  <div className={`${cardCls} space-y-3`}>
                    <h4 className="text-sm font-bold text-amber-300">بوابات الفحص المرحلية (G00–G07)</h4>
                    {QUALITY_GATES.map((g) => {
                      const val = selectedProject.gates_state?.[g.id] || 'pending';
                      return (
                        <div key={g.id} className={`${subCardCls} flex items-center justify-between gap-3`}>
                          <div>
                            <div className="text-xs font-bold">
                              {g.id} — {g.title}
                            </div>
                            <div className="text-[11px] text-slate-400">{g.description}</div>
                          </div>
                          <select
                            className="rounded-xl bg-black/30 px-2.5 py-1.5 text-xs outline-none"
                            value={val}
                            onChange={(e) => {
                              const next = { ...(selectedProject.gates_state || {}), [g.id]: e.target.value as GateStatus };
                              setProjects((prev) =>
                                prev.map((p) => (p.id === selectedProject.id ? { ...p, gates_state: next } : p))
                              );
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

                  <div className={`${cardCls} space-y-2.5`}>
                    <h4 className="text-sm font-bold text-emerald-300">قائمة القبول النهائي (T10 — 16 بنداً)</h4>
                    <div className="max-h-[540px] space-y-2 overflow-y-auto pl-1">
                      {ACCEPTANCE_ITEMS.map((item) => {
                        const val = selectedProject.acceptance_checklist?.[item.id] || 'needs_fix';
                        return (
                          <div key={item.id} className={`${subCardCls} flex items-center justify-between gap-2 py-2.5`}>
                            <span className="text-xs">{item.label}</span>
                            <select
                              className="shrink-0 rounded-lg bg-black/30 px-2 py-1 text-[11px] outline-none"
                              value={val}
                              onChange={(e) => {
                                const next = {
                                  ...(selectedProject.acceptance_checklist || {}),
                                  [item.id]: e.target.value as 'passed' | 'needs_fix' | 'na',
                                };
                                setProjects((prev) =>
                                  prev.map((p) =>
                                    p.id === selectedProject.id ? { ...p, acceptance_checklist: next } : p
                                  )
                                );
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
                        <h5 className="mb-2 text-xs font-bold text-slate-300">آخر عمليات التوليد المسجلة (T08)</h5>
                        <div className="space-y-1 text-[11px] text-slate-400">
                          {runs.slice(0, 6).map((r) => (
                            <div key={r.id} className="flex items-center justify-between rounded-lg bg-black/20 px-2.5 py-1.5">
                              <span>
                                {r.run_kind} · {r.provider} ({r.status})
                              </span>
                              <span className="tabular-nums">{r.created_at.slice(0, 16).replace('T', ' ')}</span>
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
        <div className="space-y-5">
          <div className={cardCls}>
            <h3 className="mb-3 text-base font-bold text-violet-300">
              إضافة مرجع جديد إلى مكتبة الهوية والاستمرارية (S03 / T07)
            </h3>
            <div className="grid gap-3 md:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs text-slate-400">النوع</label>
                <select
                  className={inputCls}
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
                <label className="mb-1 block text-xs text-slate-400">الكود الثابت</label>
                <input
                  className={inputCls}
                  value={newAsset.asset_code}
                  onChange={(e) => setNewAsset({ ...newAsset, asset_code: e.target.value })}
                />
              </div>
              <div className="md:col-span-2">
                <label className="mb-1 block text-xs text-slate-400">الاسم *</label>
                <input
                  className={inputCls}
                  placeholder="مثال: فاي مان (المرجع الحالي) / فاي الصغير / سكينة معجون عريضة"
                  value={newAsset.name}
                  onChange={(e) => setNewAsset({ ...newAsset, name: e.target.value })}
                />
              </div>
              <div className="md:col-span-2">
                <label className="mb-1 block text-xs text-slate-400">الثوابت (لا تتغير بين المشاهد)</label>
                <input
                  className={inputCls}
                  placeholder="برتقالي #FF6800، أسود فحمي #1E1E1E، خوذة فاي مان..."
                  value={newAsset.fixed_traits}
                  onChange={(e) => setNewAsset({ ...newAsset, fixed_traits: e.target.value })}
                />
              </div>
              <div className="md:col-span-2">
                <label className="mb-1 block text-xs text-slate-400">المسموح بتغييره</label>
                <input
                  className={inputCls}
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
                className={btnPrimary}
              >
                <Plus className="h-4 w-4" />
                إضافة للمكتبة
              </button>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {identityAssets.map((a) => (
              <div key={a.id} className={cardCls}>
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-violet-400/20 px-2.5 py-0.5 text-xs font-bold text-violet-200">
                    {a.asset_code} · {KIND_LABELS[a.kind]}
                  </span>
                  <span className="text-[11px] tabular-nums text-slate-400">v{a.version}</span>
                </div>
                <h4 className="mt-2 text-base font-bold">{a.name}</h4>
                {a.fixed_traits && <p className="mt-1 text-xs text-slate-300">الثوابت: {a.fixed_traits}</p>}
                {a.allowed_changes && <p className="mt-0.5 text-[11px] text-slate-400">المسموح: {a.allowed_changes}</p>}

                <div className="mt-3 flex aspect-video items-center justify-center overflow-hidden rounded-xl bg-black/30">
                  {a.media_url ? (
                    <img src={a.media_url} alt={a.name} className="h-full w-full object-cover" />
                  ) : (
                    <span className="text-xs text-slate-500">لم تُرفع صورة مرجعية بعد</span>
                  )}
                </div>

                <label className={`${btnGhost} mt-3 w-full`}>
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
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
