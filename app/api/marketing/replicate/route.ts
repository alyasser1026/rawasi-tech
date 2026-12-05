import { NextResponse } from 'next/server';
import { formatReplicateAvatarUrl, parseReplicateAvatarUrl } from '@/lib/marketing/production-guide';
import {
  getReplicateAccount,
  getReplicateModelLatestVersion,
  getReplicateToken,
  getReplicateTraining,
  listReplicateTrainings,
  startFluxLoraAvatarTraining,
} from '@/lib/marketing/replicate';
import { verifyMarketingAdmin } from '@/lib/marketing/server';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  const auth = await verifyMarketingAdmin(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const token = getReplicateToken();
  if (!token) {
    return NextResponse.json({
      configured: false,
      account: null,
      trainings: [],
    });
  }

  try {
    const [account, trainings] = await Promise.all([
      getReplicateAccount(token),
      listReplicateTrainings(token, 15).catch(() => []),
    ]);
    return NextResponse.json({
      configured: true,
      account,
      trainings,
    });
  } catch (err: any) {
    return NextResponse.json({
      configured: true,
      account: null,
      trainings: [],
      error: err?.message || 'تعذّر الاتصال بـ Replicate',
    });
  }
}

export async function POST(req: Request) {
  const auth = await verifyMarketingAdmin(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const token = getReplicateToken();
  if (!token) {
    return NextResponse.json(
      { error: 'مفتاح REPLICATE_API_TOKEN غير مهيأ في .env.local' },
      { status: 503 }
    );
  }

  const contentType = req.headers.get('content-type') || '';

  // 1) MULTIPART: START AVATAR LORA TRAINING FROM UPLOADED PHOTOS OR ZIP
  if (contentType.includes('multipart/form-data')) {
    const fd = await req.formData().catch(() => null);
    if (!fd) return NextResponse.json({ error: 'بيانات الرفع غير صالحة' }, { status: 400 });

    const modelName = String(fd.get('modelName') || '').trim();
    const triggerWord = String(fd.get('triggerWord') || 'PHIMAN').trim();
    const identityAssetId = String(fd.get('identityAssetId') || '').trim() || null;
    const steps = Number(fd.get('steps') || 1000) || 1000;
    const loraRank = Number(fd.get('loraRank') || 32) || 32;
    const assetName = String(fd.get('assetName') || modelName || triggerWord).trim();
    const fixedTraits = String(fd.get('fixedTraits') || '').trim();

    if (!modelName) {
      return NextResponse.json({ error: 'اكتب اسم موديل الأفاتار بالإنجليزية (مثل: phiman-avatar)' }, { status: 400 });
    }

    const uploadedFiles = fd.getAll('files').filter((f): f is File => f instanceof File && f.size > 0);
    if (!uploadedFiles.length) {
      return NextResponse.json({ error: 'ارفع صور تدريب الأفاتار (10–25 صورة) أو ملف ZIP' }, { status: 400 });
    }

    try {
      const filesBuffers = await Promise.all(
        uploadedFiles.map(async (file) => ({
          name: file.name || 'image.png',
          buffer: Buffer.from(await file.arrayBuffer()),
          mimeType: file.type || 'image/png',
        }))
      );

      const result = await startFluxLoraAvatarTraining({
        token,
        modelName,
        triggerWord,
        steps,
        loraRank,
        zipOrImages: filesBuffers,
      });

      const externalUrl = formatReplicateAvatarUrl({
        owner: result.owner,
        model: result.modelName,
        triggerWord,
        loraScale: 0.95,
        trainingId: result.training.id,
        status: result.training.status,
      });

      let savedAsset: any = null;
      if (identityAssetId) {
        const { data } = await auth.ctx.sb
          .from('marketing_identity_assets')
          .update({
            external_url: externalUrl,
            updated_at: new Date().toISOString(),
          })
          .eq('id', identityAssetId)
          .select('*')
          .single();
        savedAsset = data;
      } else {
        const { data } = await auth.ctx.sb
          .from('marketing_identity_assets')
          .insert({
            asset_code: `C${String(Math.floor(10 + Math.random() * 89))}`,
            kind: 'character',
            name: assetName,
            version: 1,
            fixed_traits:
              fixedTraits || `أفاتار Replicate LoRA (${triggerWord})`,
            allowed_changes: 'الوضعية، الإيماءة، الإضاءة المحيطة، وزاوية الكاميرا',
            external_url: externalUrl,
            is_active: true,
            created_by: auth.ctx.userId,
          })
          .select('*')
          .single();
        savedAsset = data;
      }

      return NextResponse.json({
        ok: true,
        training: result.training,
        externalUrl,
        asset: savedAsset,
      });
    } catch (err: any) {
      return NextResponse.json(
        { error: `تعذّر بدء تدريب الأفاتار: ${err?.message}` },
        { status: 500 }
      );
    }
  }

  // 2) JSON ACTIONS: SYNC TRAINING OR LINK EXISTING REPLICATE MODEL
  const body = await req.json().catch(() => null);
  const action = String(body?.action || '').trim();

  if (action === 'sync_training') {
    const trainingId = String(body?.trainingId || '').trim();
    const identityAssetId = String(body?.identityAssetId || '').trim() || null;
    if (!trainingId) return NextResponse.json({ error: 'trainingId مطلوب' }, { status: 400 });

    try {
      const training = await getReplicateTraining(token, trainingId);
      let updatedAsset: any = null;

      if (identityAssetId) {
        const { data: existing } = await auth.ctx.sb
          .from('marketing_identity_assets')
          .select('*')
          .eq('id', identityAssetId)
          .maybeSingle();

        const parsed = parseReplicateAvatarUrl(existing?.external_url);
        const destParts = (training.destination || parsed?.slug || 'phitech/avatar').split('/');
        const owner = destParts[0] || 'phitech';
        const model = destParts[1] || 'avatar';

        let resolvedVersion = training.outputVersion || parsed?.version || '';
        if (!resolvedVersion && training.status === 'succeeded') {
          const info = await getReplicateModelLatestVersion(token, owner, model).catch(() => null);
          if (info?.version) resolvedVersion = info.version;
        }

        const externalUrl = formatReplicateAvatarUrl({
          owner,
          model,
          version: resolvedVersion,
          triggerWord: training.triggerWord || parsed?.triggerWord || 'PHIMAN',
          loraScale: parsed?.loraScale || 0.95,
          trainingId: training.id,
          status: training.status,
        });

        const { data } = await auth.ctx.sb
          .from('marketing_identity_assets')
          .update({
            external_url: externalUrl,
            updated_at: new Date().toISOString(),
          })
          .eq('id', identityAssetId)
          .select('*')
          .single();
        updatedAsset = data;
      }

      return NextResponse.json({ ok: true, training, asset: updatedAsset });
    } catch (err: any) {
      return NextResponse.json({ error: `فشل مزامنة التدريب: ${err?.message}` }, { status: 500 });
    }
  }

  if (action === 'link_model') {
    const identityAssetId = String(body?.identityAssetId || '').trim();
    const rawSlug = String(body?.modelSlug || '').trim();
    const triggerWord = String(body?.triggerWord || '').trim();
    const loraScale = Math.max(0.1, Math.min(1.5, Number(body?.loraScale || 0.95) || 0.95));

    if (!identityAssetId || !rawSlug) {
      return NextResponse.json({ error: 'اختر مرجع الشخصية واكتب اسم موديل Replicate' }, { status: 400 });
    }

    try {
      const [slugPart, explicitVersion] = rawSlug.split(':');
      const cleaned = slugPart.replace(/^https?:\/\/replicate\.com\//i, '').replace(/^\/+|\/+$/g, '');
      const parts = cleaned.split('/');
      if (parts.length < 2) {
        return NextResponse.json({ error: 'اكتب اسم الموديل بصيغة owner/model' }, { status: 400 });
      }
      const [owner, model] = parts;
      let version = (explicitVersion || '').trim();
      if (!version) {
        const info = await getReplicateModelLatestVersion(token, owner, model);
        version = info.version;
      }

      const externalUrl = formatReplicateAvatarUrl({
        owner,
        model,
        version,
        triggerWord,
        loraScale,
        status: version ? 'succeeded' : 'pending',
      });

      const { data, error } = await auth.ctx.sb
        .from('marketing_identity_assets')
        .update({
          external_url: externalUrl,
          updated_at: new Date().toISOString(),
        })
        .eq('id', identityAssetId)
        .select('*')
        .single();

      if (error) throw new Error(error.message);
      return NextResponse.json({ ok: true, asset: data, externalUrl });
    } catch (err: any) {
      return NextResponse.json({ error: `فشل ربط موديل Replicate: ${err?.message}` }, { status: 500 });
    }
  }

  return NextResponse.json({ error: 'عملية Replicate غير معروفة' }, { status: 400 });
}
