import { NextResponse } from 'next/server';
import {
  isMissingMarketingTableError,
  MARKETING_MIGRATION_MISSING_MSG,
  verifyMarketingAdmin,
} from '@/lib/marketing/server';

export const runtime = 'nodejs';

const VALID_KINDS = new Set(['character', 'product', 'environment', 'voice']);

export async function GET(req: Request) {
  const auth = await verifyMarketingAdmin(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { data, error } = await auth.ctx.sb
    .from('marketing_identity_assets')
    .select('*')
    .order('kind', { ascending: true })
    .order('asset_code', { ascending: true });

  if (error) {
    return NextResponse.json(
      {
        error: isMissingMarketingTableError(error) ? MARKETING_MIGRATION_MISSING_MSG : error.message,
        migrationMissing: isMissingMarketingTableError(error),
      },
      { status: isMissingMarketingTableError(error) ? 503 : 500 }
    );
  }
  return NextResponse.json({ assets: data || [] });
}

export async function POST(req: Request) {
  const auth = await verifyMarketingAdmin(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await req.json().catch(() => null);
  const name = String(body?.name || '').trim();
  const kind = VALID_KINDS.has(body?.kind) ? body.kind : 'character';
  if (!name) return NextResponse.json({ error: 'اسم مرجع الهوية مطلوب' }, { status: 400 });

  const prefix = kind === 'character' ? 'C' : kind === 'product' ? 'P' : kind === 'environment' ? 'E' : 'V';
  const assetCode =
    String(body?.asset_code || '').trim().toUpperCase() ||
    `${prefix}${String(Math.floor(10 + Math.random() * 89))}`;

  const { data, error } = await auth.ctx.sb
    .from('marketing_identity_assets')
    .insert({
      asset_code: assetCode,
      kind,
      name,
      version: Math.max(1, Number(body?.version || 1) || 1),
      description: String(body?.description || '').trim(),
      fixed_traits: String(body?.fixed_traits || '').trim(),
      allowed_changes: String(body?.allowed_changes || '').trim(),
      media_id: body?.media_id ? String(body.media_id) : null,
      media_url: String(body?.media_url || '').trim(),
      external_url: String(body?.external_url || '').trim(),
      is_active: body?.is_active !== false,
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
  return NextResponse.json({ asset: data }, { status: 201 });
}

export async function PATCH(req: Request) {
  const auth = await verifyMarketingAdmin(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await req.json().catch(() => null);
  const id = String(body?.id || '').trim();
  if (!id) return NextResponse.json({ error: 'معرف المرجع مطلوب' }, { status: 400 });

  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  for (const f of ['asset_code', 'name', 'description', 'fixed_traits', 'allowed_changes', 'media_url', 'external_url']) {
    if (body[f] !== undefined) patch[f] = String(body[f] ?? '').trim();
  }
  if (body?.kind && VALID_KINDS.has(body.kind)) patch.kind = body.kind;
  if (body?.version !== undefined) patch.version = Math.max(1, Number(body.version || 1) || 1);
  if (body?.media_id !== undefined) patch.media_id = body.media_id ? String(body.media_id) : null;
  if (body?.is_active !== undefined) patch.is_active = Boolean(body.is_active);

  const { data, error } = await auth.ctx.sb
    .from('marketing_identity_assets')
    .update(patch)
    .eq('id', id)
    .select('*')
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ asset: data });
}

export async function DELETE(req: Request) {
  const auth = await verifyMarketingAdmin(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { searchParams } = new URL(req.url);
  const id = String(searchParams.get('id') || '').trim();
  if (!id) return NextResponse.json({ error: 'معرف المرجع مطلوب' }, { status: 400 });

  const { error } = await auth.ctx.sb.from('marketing_identity_assets').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
