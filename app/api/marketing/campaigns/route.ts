import { NextResponse } from 'next/server';
import {
  isMissingMarketingTableError,
  MARKETING_MIGRATION_MISSING_MSG,
  verifyMarketingAdmin,
} from '@/lib/marketing/server';

export const runtime = 'nodejs';

const VALID_STATUSES = new Set(['draft', 'active', 'paused', 'completed', 'archived']);

export async function GET(req: Request) {
  const auth = await verifyMarketingAdmin(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { sb } = auth.ctx;
  const { data: campaigns, error } = await sb
    .from('marketing_campaigns')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    return NextResponse.json(
      {
        error: isMissingMarketingTableError(error) ? MARKETING_MIGRATION_MISSING_MSG : error.message,
        migrationMissing: isMissingMarketingTableError(error),
      },
      { status: isMissingMarketingTableError(error) ? 503 : 500 }
    );
  }

  const [{ data: projects }, { data: media }] = await Promise.all([
    sb.from('marketing_projects').select('id,campaign_id,status'),
    sb.from('marketing_media_files').select('id,campaign_id'),
  ]);

  const projByCamp = new Map<string, number>();
  for (const p of projects || []) {
    projByCamp.set(p.campaign_id, (projByCamp.get(p.campaign_id) || 0) + 1);
  }
  const mediaByCamp = new Map<string, number>();
  for (const m of media || []) {
    if (m.campaign_id) mediaByCamp.set(m.campaign_id, (mediaByCamp.get(m.campaign_id) || 0) + 1);
  }

  const enriched = (campaigns || []).map((c) => ({
    ...c,
    projects_count: projByCamp.get(c.id) || 0,
    media_count: mediaByCamp.get(c.id) || 0,
  }));

  return NextResponse.json({ campaigns: enriched });
}

export async function POST(req: Request) {
  const auth = await verifyMarketingAdmin(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await req.json().catch(() => null);
  const name = String(body?.name || '').trim();
  if (!name) return NextResponse.json({ error: 'اسم الحملة مطلوب' }, { status: 400 });

  const status = VALID_STATUSES.has(body?.status) ? body.status : 'draft';
  const code =
    String(body?.code || '').trim() ||
    `CMP-${new Date().getFullYear()}-${String(Math.floor(100 + Math.random() * 900))}`;
  const utmCampaign =
    String(body?.utm_campaign || '').trim() ||
    code.toLowerCase().replace(/[^a-z0-9_-]/g, '_');

  const { data, error } = await auth.ctx.sb
    .from('marketing_campaigns')
    .insert({
      code,
      name,
      objective: String(body?.objective || '').trim(),
      target_audience: String(body?.target_audience || '').trim(),
      platforms: Array.isArray(body?.platforms) && body.platforms.length ? body.platforms.map(String) : ['Instagram Reels', 'TikTok'],
      utm_source: String(body?.utm_source || 'meta').trim(),
      utm_medium: String(body?.utm_medium || 'paid_social').trim(),
      utm_campaign: utmCampaign,
      landing_url: String(body?.landing_url || 'https://www.phi-tech.org/store').trim(),
      planned_budget: Number(body?.planned_budget || 0) || 0,
      actual_spend: Number(body?.actual_spend || 0) || 0,
      currency: String(body?.currency || 'SAR').trim(),
      start_date: body?.start_date || null,
      end_date: body?.end_date || null,
      status,
      claims_verified: Boolean(body?.claims_verified),
      claims_notes: String(body?.claims_notes || '').trim(),
      notes: String(body?.notes || '').trim(),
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
  return NextResponse.json({ campaign: { ...data, projects_count: 0, media_count: 0 } }, { status: 201 });
}

export async function PATCH(req: Request) {
  const auth = await verifyMarketingAdmin(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await req.json().catch(() => null);
  const id = String(body?.id || '').trim();
  if (!id) return NextResponse.json({ error: 'معرف الحملة مطلوب' }, { status: 400 });

  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  const textFields = [
    'code', 'name', 'objective', 'target_audience', 'utm_source', 'utm_medium',
    'utm_campaign', 'landing_url', 'currency', 'claims_notes', 'notes',
  ];
  for (const f of textFields) {
    if (body[f] !== undefined) patch[f] = String(body[f] ?? '').trim();
  }
  if (Array.isArray(body?.platforms)) patch.platforms = body.platforms.map(String);
  if (body?.planned_budget !== undefined) patch.planned_budget = Number(body.planned_budget || 0) || 0;
  if (body?.actual_spend !== undefined) patch.actual_spend = Number(body.actual_spend || 0) || 0;
  if (body?.start_date !== undefined) patch.start_date = body.start_date || null;
  if (body?.end_date !== undefined) patch.end_date = body.end_date || null;
  if (body?.status && VALID_STATUSES.has(body.status)) patch.status = body.status;
  if (body?.claims_verified !== undefined) patch.claims_verified = Boolean(body.claims_verified);

  const { data, error } = await auth.ctx.sb
    .from('marketing_campaigns')
    .update(patch)
    .eq('id', id)
    .select('*')
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ campaign: data });
}

export async function DELETE(req: Request) {
  const auth = await verifyMarketingAdmin(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { searchParams } = new URL(req.url);
  const id = String(searchParams.get('id') || '').trim();
  if (!id) return NextResponse.json({ error: 'معرف الحملة مطلوب' }, { status: 400 });

  const { error } = await auth.ctx.sb.from('marketing_campaigns').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
