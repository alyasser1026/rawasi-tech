import { NextResponse } from 'next/server';
import {
  isMissingMarketingTableError,
  MARKETING_MIGRATION_MISSING_MSG,
  verifyMarketingAdmin,
} from '@/lib/marketing/server';

export const runtime = 'nodejs';

const VALID_SCENE_STATUSES = new Set([
  'draft', 'prompts_ready', 'base_ready', 'start_ready', 'end_ready', 'video_ready', 'approved',
]);

export async function GET(req: Request) {
  const auth = await verifyMarketingAdmin(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { searchParams } = new URL(req.url);
  const projectId = searchParams.get('projectId')?.trim();
  if (!projectId) return NextResponse.json({ error: 'projectId مطلوب' }, { status: 400 });

  const [{ data: scenes, error }, { data: runs }] = await Promise.all([
    auth.ctx.sb
      .from('marketing_scenes')
      .select('*')
      .eq('project_id', projectId)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true }),
    auth.ctx.sb
      .from('marketing_generation_runs')
      .select('*')
      .eq('project_id', projectId)
      .order('created_at', { ascending: false })
      .limit(40),
  ]);

  if (error) {
    return NextResponse.json(
      { error: isMissingMarketingTableError(error) ? MARKETING_MIGRATION_MISSING_MSG : error.message },
      { status: isMissingMarketingTableError(error) ? 503 : 500 }
    );
  }

  return NextResponse.json({ scenes: scenes || [], runs: runs || [] });
}

export async function POST(req: Request) {
  const auth = await verifyMarketingAdmin(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await req.json().catch(() => null);
  const projectId = String(body?.project_id || '').trim();
  if (!projectId) return NextResponse.json({ error: 'project_id مطلوب' }, { status: 400 });

  const { data: existing } = await auth.ctx.sb
    .from('marketing_scenes')
    .select('sort_order')
    .eq('project_id', projectId)
    .order('sort_order', { ascending: false })
    .limit(1);
  let nextOrder = Number(existing?.[0]?.sort_order || 0) + 1;

  const items = Array.isArray(body?.scenes) ? body.scenes : [body];
  const rows = items.map((item: any) => {
    const order = nextOrder++;
    return {
      project_id: projectId,
      sort_order: order,
      scene_code: String(item?.scene_code || `SC${String(order).padStart(2, '0')}_SH01`).trim(),
      title: String(item?.title || `مشهد ${order}`).trim(),
      goal: String(item?.goal || '').trim(),
      duration_sec: Number(item?.duration_sec || 6) || 6,
      identity_refs: Array.isArray(item?.identity_refs) ? item.identity_refs.map(String) : [],
      start_state: String(item?.start_state || '').trim(),
      end_state: String(item?.end_state || '').trim(),
      action_craft: String(item?.action_craft || '').trim(),
      camera_motion: String(item?.camera_motion || '').trim(),
      timing_splits:
        item?.timing_splits && typeof item.timing_splits === 'object' ? item.timing_splits : [],
      vfx_arabic_text: String(item?.vfx_arabic_text || '').trim(),
      audio_notes: String(item?.audio_notes || '').trim(),
      keep_constants: String(item?.keep_constants || '').trim(),
      acceptance_criteria: String(item?.acceptance_criteria || '').trim(),
      image_platform: String(item?.image_platform || '').trim(),
      video_platform: String(item?.video_platform || '').trim(),
      prompt_base_image: String(item?.prompt_base_image || '').trim(),
      prompt_start_end: String(item?.prompt_start_end || '').trim(),
      prompt_motion: String(item?.prompt_motion || '').trim(),
      status: VALID_SCENE_STATUSES.has(item?.status) ? item.status : 'draft',
    };
  });

  const { data, error } = await auth.ctx.sb
    .from('marketing_scenes')
    .insert(rows)
    .select('*');

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ scenes: data || [], scene: data?.[0] || null }, { status: 201 });
}

export async function PATCH(req: Request) {
  const auth = await verifyMarketingAdmin(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await req.json().catch(() => null);

  // Batch reorder support: { reorder: [{ id, sort_order }, ...] }
  if (Array.isArray(body?.reorder) && body.reorder.length > 0) {
    for (const item of body.reorder) {
      if (!item?.id) continue;
      await auth.ctx.sb
        .from('marketing_scenes')
        .update({ sort_order: Number(item.sort_order || 1), updated_at: new Date().toISOString() })
        .eq('id', String(item.id));
    }
    return NextResponse.json({ ok: true });
  }

  const id = String(body?.id || '').trim();
  if (!id) return NextResponse.json({ error: 'معرف المشهد مطلوب' }, { status: 400 });

  const { data: current } = await auth.ctx.sb
    .from('marketing_scenes')
    .select('start_keyframe_url,start_version')
    .eq('id', id)
    .single();

  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  const textFields = [
    'scene_code', 'title', 'goal', 'start_state', 'end_state', 'action_craft',
    'camera_motion', 'vfx_arabic_text', 'audio_notes', 'keep_constants',
    'acceptance_criteria', 'image_platform', 'video_platform',
    'prompt_base_image', 'prompt_start_end', 'prompt_motion',
    'base_image_url', 'start_keyframe_url', 'end_keyframe_url',
    'end_guide_url', 'video_clip_url', 'voiceover_url', 'external_video_url',
  ];
  for (const f of textFields) {
    if (body[f] !== undefined) patch[f] = String(body[f] ?? '').trim();
  }
  if (body?.duration_sec !== undefined) patch.duration_sec = Number(body.duration_sec || 6) || 6;
  if (body?.sort_order !== undefined) patch.sort_order = Number(body.sort_order || 1) || 1;
  if (Array.isArray(body?.identity_refs)) patch.identity_refs = body.identity_refs.map(String);
  if (body?.timing_splits && typeof body.timing_splits === 'object') {
    patch.timing_splits = body.timing_splits;
  }
  if (body?.status && VALID_SCENE_STATUSES.has(body.status)) patch.status = body.status;

  // Enforce A01 Start -> End version dependency tracking
  if (
    body?.start_keyframe_url !== undefined &&
    String(body.start_keyframe_url).trim() &&
    String(body.start_keyframe_url).trim() !== String(current?.start_keyframe_url || '')
  ) {
    patch.start_version = Number(current?.start_version || 0) + 1;
  }
  if (body?.end_keyframe_url !== undefined && String(body.end_keyframe_url).trim()) {
    const effectiveStartVer = Number(patch.start_version ?? current?.start_version ?? 0);
    patch.end_based_on_start_version = effectiveStartVer;
  }

  const { data, error } = await auth.ctx.sb
    .from('marketing_scenes')
    .update(patch)
    .eq('id', id)
    .select('*')
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ scene: data });
}

export async function DELETE(req: Request) {
  const auth = await verifyMarketingAdmin(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { searchParams } = new URL(req.url);
  const id = String(searchParams.get('id') || '').trim();
  if (!id) return NextResponse.json({ error: 'معرف المشهد مطلوب' }, { status: 400 });

  const { error } = await auth.ctx.sb.from('marketing_scenes').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
