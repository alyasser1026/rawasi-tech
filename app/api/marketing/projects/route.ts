import { NextResponse } from 'next/server';
import {
  computeProductionPlan,
  type OutputTypeId,
  type SourcePathId,
} from '@/lib/marketing/production-guide';
import {
  isMissingMarketingTableError,
  MARKETING_MIGRATION_MISSING_MSG,
  verifyMarketingAdmin,
} from '@/lib/marketing/server';

export const runtime = 'nodejs';

const VALID_SOURCES = new Set(['A01', 'A02', 'A03', 'A04']);
const VALID_STATUSES = new Set(['planning', 'scripting', 'keyframes', 'generating', 'editing', 'qc', 'ready', 'published']);

export async function GET(req: Request) {
  const auth = await verifyMarketingAdmin(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { searchParams } = new URL(req.url);
  const campaignId = searchParams.get('campaignId')?.trim();

  let query = auth.ctx.sb
    .from('marketing_projects')
    .select('*')
    .order('created_at', { ascending: false });
  if (campaignId) query = query.eq('campaign_id', campaignId);

  const { data: projects, error } = await query;
  if (error) {
    return NextResponse.json(
      {
        error: isMissingMarketingTableError(error) ? MARKETING_MIGRATION_MISSING_MSG : error.message,
        migrationMissing: isMissingMarketingTableError(error),
      },
      { status: isMissingMarketingTableError(error) ? 503 : 500 }
    );
  }

  const { data: scenes } = await auth.ctx.sb
    .from('marketing_scenes')
    .select('id,project_id,status');
  const scenesByProj = new Map<string, number>();
  for (const s of scenes || []) {
    scenesByProj.set(s.project_id, (scenesByProj.get(s.project_id) || 0) + 1);
  }

  return NextResponse.json({
    projects: (projects || []).map((p) => ({
      ...p,
      scenes_count: scenesByProj.get(p.id) || 0,
    })),
  });
}

export async function POST(req: Request) {
  const auth = await verifyMarketingAdmin(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await req.json().catch(() => null);
  const campaignId = String(body?.campaign_id || '').trim();
  const title = String(body?.title || '').trim();
  if (!campaignId || !title) {
    return NextResponse.json({ error: 'الحملة وعنوان مشروع الفيديو مطلوبان' }, { status: 400 });
  }

  const sourcePath: SourcePathId = VALID_SOURCES.has(body?.source_path) ? body.source_path : 'A01';
  const outputTypes: OutputTypeId[] =
    Array.isArray(body?.output_types) && body.output_types.length
      ? body.output_types.map(String)
      : ['B01', 'B03'];
  const hasVoiceover = body?.has_voiceover !== false;
  const hasMusic = body?.has_music !== false;
  const plan = computeProductionPlan(sourcePath, outputTypes, { hasVoiceover, hasMusic });

  const gatesState: Record<string, string> = {};
  for (const g of ['G00', 'G01', 'G02', 'G03', 'G04', 'G05', 'G06', 'G07']) {
    gatesState[g] = plan.applicableGates.includes(g as any) ? 'pending' : 'na';
  }
  gatesState.G00 = 'passed';

  const code =
    String(body?.code || '').trim() ||
    `VID-${String(Math.floor(1000 + Math.random() * 9000))}`;

  const aspectRatio = String(body?.aspect_ratio || plan.recommendedAspectRatio || '9:16').trim();
  const resolution =
    String(body?.resolution || '').trim() ||
    (aspectRatio === '16:9' ? '1920x1080' : aspectRatio === '1:1' ? '1080x1080' : '1080x1920');

  const { data, error } = await auth.ctx.sb
    .from('marketing_projects')
    .insert({
      campaign_id: campaignId,
      code,
      title,
      goal: String(body?.goal || '').trim(),
      source_path: sourcePath,
      output_types: outputTypes,
      active_skills: plan.skills,
      target_platforms: Array.isArray(body?.target_platforms) && body.target_platforms.length
        ? body.target_platforms.map(String)
        : ['Instagram Reels', 'TikTok'],
      aspect_ratio: aspectRatio,
      resolution,
      fps: Number(body?.fps || 24) || 24,
      duration_sec: Number(body?.duration_sec || 30) || 30,
      dialect: String(body?.dialect || 'عامية مصرية احترافية').trim(),
      has_voiceover: hasVoiceover,
      has_music: hasMusic,
      image_platform: String(body?.image_platform || 'gemini_image').trim(),
      video_platform: String(body?.video_platform || 'veo_3').trim(),
      script_text: String(body?.script_text || '').trim(),
      voiceover_text: String(body?.voiceover_text || '').trim(),
      gates_state: gatesState,
      acceptance_checklist: {},
      episode_log:
        body?.episode_log && typeof body.episode_log === 'object' ? body.episode_log : {},
      status: VALID_STATUSES.has(body?.status) ? body.status : 'planning',
      created_by: auth.ctx.userId,
    })
    .select('*')
    .single();

  if (error) {
    return NextResponse.json(
      { error: isMissingMarketingTableError(error) ? MARKETING_MIGRATION_MISSING_MSG : error.message },
      { status: isMissingMarketingTableError(error) ? 503 : 500 }
    );
  }
  return NextResponse.json({ project: { ...data, scenes_count: 0 } }, { status: 201 });
}

export async function PATCH(req: Request) {
  const auth = await verifyMarketingAdmin(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await req.json().catch(() => null);
  const id = String(body?.id || '').trim();
  if (!id) return NextResponse.json({ error: 'معرف المشروع مطلوب' }, { status: 400 });

  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  for (const f of [
    'code', 'title', 'goal', 'aspect_ratio', 'resolution', 'dialect',
    'image_platform', 'video_platform', 'script_text', 'voiceover_text',
    'captions_srt', 'master_video_url', 'external_archive_url',
  ]) {
    if (body[f] !== undefined) patch[f] = String(body[f] ?? '').trim();
  }
  if (body?.fps !== undefined) patch.fps = Number(body.fps || 24) || 24;
  if (body?.duration_sec !== undefined) patch.duration_sec = Number(body.duration_sec || 30) || 30;
  if (body?.has_voiceover !== undefined) patch.has_voiceover = Boolean(body.has_voiceover);
  if (body?.has_music !== undefined) patch.has_music = Boolean(body.has_music);
  if (Array.isArray(body?.target_platforms)) patch.target_platforms = body.target_platforms.map(String);
  if (body?.status && VALID_STATUSES.has(body.status)) patch.status = body.status;
  if (body?.gates_state && typeof body.gates_state === 'object') patch.gates_state = body.gates_state;
  if (body?.acceptance_checklist && typeof body.acceptance_checklist === 'object') {
    patch.acceptance_checklist = body.acceptance_checklist;
  }
  if (body?.episode_log && typeof body.episode_log === 'object') patch.episode_log = body.episode_log;

  if (body?.source_path || Array.isArray(body?.output_types)) {
    const { data: existing } = await auth.ctx.sb
      .from('marketing_projects')
      .select('source_path,output_types,has_voiceover,has_music')
      .eq('id', id)
      .single();
    const sp: SourcePathId = VALID_SOURCES.has(body?.source_path)
      ? body.source_path
      : (existing?.source_path || 'A01');
    const ot: OutputTypeId[] = Array.isArray(body?.output_types) && body.output_types.length
      ? body.output_types.map(String)
      : (existing?.output_types || ['B01']);
    const plan = computeProductionPlan(sp, ot, {
      hasVoiceover: body?.has_voiceover ?? existing?.has_voiceover ?? true,
      hasMusic: body?.has_music ?? existing?.has_music ?? true,
    });
    patch.source_path = sp;
    patch.output_types = ot;
    patch.active_skills = plan.skills;
  }

  const { data, error } = await auth.ctx.sb
    .from('marketing_projects')
    .update(patch)
    .eq('id', id)
    .select('*')
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ project: data });
}

export async function DELETE(req: Request) {
  const auth = await verifyMarketingAdmin(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { searchParams } = new URL(req.url);
  const id = String(searchParams.get('id') || '').trim();
  if (!id) return NextResponse.json({ error: 'معرف المشروع مطلوب' }, { status: 400 });

  const { error } = await auth.ctx.sb.from('marketing_projects').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
