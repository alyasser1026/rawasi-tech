import type { AudienceSegmentId, BrandProfileId, ContentGoalId, OutputTypeId, SourcePathId } from './production-guide';

export const emptyMarketingDraft = () => ({
  section: 'campaigns' as 'campaigns' | 'studio' | 'identity',
  selectedCampaignId: '', selectedProjectId: '', selectedSceneId: '',
  sceneTab: 'script' as 'script' | 'keyframes' | 'video' | 'audio',
  studioSubTab: 'storyboard' as 'storyboard' | 'script' | 'standards' | 'qc',
  showNewCampaign: false, showNewProject: false,
  newCamp: { name: '', objective: '', target_audience: '', platforms: ['Instagram Reels', 'TikTok'], utm_source: 'meta', utm_medium: 'paid_social', utm_campaign: '', landing_url: 'https://www.phi-tech.org/store', planned_budget: 0, currency: 'SAR', claims_verified: false },
  newProj: {
    title: '',
    goal: '',
    source_path: 'A01' as SourcePathId,
    output_types: ['B01', 'B03'] as OutputTypeId[],
    target_platforms: ['Instagram Reels', 'TikTok'],
    aspect_ratio: '9:16',
    fps: 24,
    duration_sec: 30,
    dialect: 'عامية مصرية احترافية',
    has_voiceover: true,
    has_music: true,
    image_platform: 'gemini_image',
    video_platform: 'veo_3',
    brand_profile_id: 'BP-PHI01' as BrandProfileId,
    audience_segment: 'AUD-01' as AudienceSegmentId,
    target_market: 'الرياض',
    primary_goal: 'GOAL-02' as ContentGoalId,
    color_palette: 'برتقالي فاي تك #FF6800 | أسود فحمي #1E1E1E | سطح داكن #0D0D0D | أبيض نقي #FFFFFF',
  },
  newAsset: { asset_code: 'C01', kind: 'character' as 'character' | 'product' | 'environment' | 'voice', name: '', description: '', fixed_traits: '', allowed_changes: '' },
  projectEdits: {} as Record<string, Record<string, unknown>>,
  sceneEdits: {} as Record<string, Record<string, unknown>>,
});
export type MarketingDraft = ReturnType<typeof emptyMarketingDraft>;
export const marketingDraftKey = (userId?: string, companyId?: string | null) =>
  userId && companyId ? `phi_marketing_draft_v1:${userId}:${companyId}` : null;
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const projectFields = new Set(['goal', 'script_text', 'voiceover_text', 'gates_state', 'acceptance_checklist', 'episode_log']);
const sceneFields = new Set(['title', 'goal', 'duration_sec', 'identity_refs', 'start_state', 'end_state', 'action_craft', 'camera_motion', 'timing_splits', 'vfx_arabic_text', 'audio_notes', 'keep_constants', 'acceptance_criteria', 'image_platform', 'video_platform', 'prompt_base_image', 'prompt_start_end', 'prompt_motion', 'external_video_url', 'status']);
function fields<T extends Record<string, unknown>>(defaults: T, input: unknown): T {
  const out = { ...defaults };
  if (!object(input)) return out;
  for (const key of Object.keys(defaults)) {
    const v = input[key], original = defaults[key];
    if (typeof original === 'string' && typeof v === 'string' && v.length <= 100_000 || typeof original === 'number' && typeof v === 'number' && Number.isFinite(v) || typeof original === 'boolean' && typeof v === 'boolean' || Array.isArray(original) && Array.isArray(v) && v.length <= 100 && v.every(x => typeof x === 'string')) out[key as keyof T] = v as T[keyof T];
  }
  return out;
}
function edits(value: unknown, allowed: Set<string>): Record<string, Record<string, unknown>> {
  if (!object(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([id, p]) => /^[\w-]{1,100}$/.test(id) && object(p)).slice(0, 100).map(([id, p]) => [id, Object.fromEntries(Object.entries(p as Record<string, unknown>).filter(([k, v]) => allowed.has(k) && (v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' || Array.isArray(v) || object(v))))]));
}
export function restoreMarketingDraft(raw: string | null): MarketingDraft {
  const initial = emptyMarketingDraft();
  if (!raw || raw.length > 512_000) return initial;
  try {
    const saved = JSON.parse(raw);
    if (saved.version !== 1 || !object(saved.value)) return initial;
    const { newCamp, newProj, newAsset, projectEdits, sceneEdits, ...ui } = saved.value;
    const result = { ...fields(initial, ui), newCamp: fields(initial.newCamp, newCamp), newProj: fields(initial.newProj, newProj), newAsset: fields(initial.newAsset, newAsset), projectEdits: edits(projectEdits, projectFields), sceneEdits: edits(sceneEdits, sceneFields) };
    if (!['campaigns','studio','identity'].includes(result.section)) result.section = initial.section;
    if (!['script','keyframes','video','audio'].includes(result.sceneTab)) result.sceneTab = initial.sceneTab;
    if (!['storyboard','script','standards','qc'].includes(result.studioSubTab)) result.studioSubTab = initial.studioSubTab;
    if (!['A01','A02','A03','A04'].includes(result.newProj.source_path)) result.newProj.source_path = initial.newProj.source_path;
    return result;
  } catch { return initial; }
}

/** Clear only the exact values acknowledged by the server, preserving edits made during a save. */
export function acknowledgeDraft(edits: MarketingDraft['projectEdits'], id: string, submitted: Record<string, unknown>) {
  const remaining = { ...edits[id] };
  for (const [key, value] of Object.entries(submitted)) if (JSON.stringify(remaining[key]) === JSON.stringify(value)) delete remaining[key];
  const next = { ...edits };
  if (Object.keys(remaining).length) next[id] = remaining; else delete next[id];
  return next;
}
