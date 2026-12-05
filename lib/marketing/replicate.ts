/**
 * lib/marketing/replicate.ts
 * عميل الخادم الرسمي للربط مع Replicate API v1:
 * - إدارة الحساب والاتصال والتحقق من الموديلات (Private LoRA models تحت phitech)
 * - رفع الصور وملفات ZIP إلى /v1/files (لتمكين التشغيل من localhost أو الإنتاج)
 * - إطلاق ومزامنة تدريب الأفاتار (ostris/flux-dev-lora-trainer)
 * - توليد الصور (LoRA مدرّب / flux-1.1-pro / flux-kontext-pro) والفيديو (kwaivgi/kling-v2.1)
 */

import JSZip from 'jszip';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ReplicateAvatarSpec } from '@/lib/marketing/production-guide';

const REPLICATE_API_BASE = 'https://api.replicate.com/v1';
const FLUX_TRAINER_OWNER = 'ostris';
const FLUX_TRAINER_NAME = 'flux-dev-lora-trainer';
const FLUX_TRAINER_FALLBACK_VERSION =
  '26dce37af90b9d997eeb970d92e47de3064d46c300504ae376c75bef6a9022d2';

export interface ReplicateAccount {
  username: string;
  name: string;
  type: string;
}

export interface ReplicateTrainingSummary {
  id: string;
  model: string;
  version: string;
  destination: string;
  status: string;
  triggerWord: string;
  outputVersion: string;
  createdAt: string;
  completedAt: string | null;
  error: string | null;
  logsTail: string;
}

export function getReplicateToken(): string {
  return (process.env.REPLICATE_API_TOKEN || '').trim();
}

function repHeaders(token: string, extra: Record<string, string> = {}): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    ...extra,
  };
}

export async function getReplicateAccount(token: string): Promise<ReplicateAccount> {
  const res = await fetch(`${REPLICATE_API_BASE}/account`, {
    headers: repHeaders(token),
    signal: AbortSignal.timeout(15000),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(json?.detail || `Replicate Account HTTP ${res.status}`);
  }
  return {
    username: String(json?.username || ''),
    name: String(json?.name || ''),
    type: String(json?.type || ''),
  };
}

function summarizeTraining(t: any): ReplicateTrainingSummary {
  const outputVersionRaw =
    typeof t?.output?.version === 'string'
      ? t.output.version
      : typeof t?.output === 'string'
      ? t.output
      : '';
  const outputVersion = outputVersionRaw.includes(':')
    ? outputVersionRaw.split(':').pop() || outputVersionRaw
    : outputVersionRaw;
  const logs = String(t?.logs || '');
  return {
    id: String(t?.id || ''),
    model: String(t?.model || ''),
    version: String(t?.version || ''),
    destination: String(t?.destination || t?.input?.destination || ''),
    status: String(t?.status || 'unknown'),
    triggerWord: String(t?.input?.trigger_word || ''),
    outputVersion,
    createdAt: String(t?.created_at || ''),
    completedAt: t?.completed_at ? String(t.completed_at) : null,
    error: t?.error ? String(t.error) : null,
    logsTail: logs ? logs.slice(-500) : '',
  };
}

export async function listReplicateTrainings(
  token: string,
  limit = 15
): Promise<ReplicateTrainingSummary[]> {
  const res = await fetch(`${REPLICATE_API_BASE}/trainings`, {
    headers: repHeaders(token),
    signal: AbortSignal.timeout(15000),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(json?.detail || `Replicate Trainings HTTP ${res.status}`);
  }
  const results = Array.isArray(json?.results) ? json.results : [];
  return results.slice(0, limit).map(summarizeTraining);
}

export async function getReplicateTraining(
  token: string,
  trainingId: string
): Promise<ReplicateTrainingSummary> {
  const res = await fetch(`${REPLICATE_API_BASE}/trainings/${encodeURIComponent(trainingId)}`, {
    headers: repHeaders(token),
    signal: AbortSignal.timeout(15000),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(json?.detail || `Replicate Training HTTP ${res.status}`);
  }
  return summarizeTraining(json);
}

export async function getReplicateModelLatestVersion(
  token: string,
  owner: string,
  modelName: string
): Promise<{ version: string; description: string }> {
  const res = await fetch(
    `${REPLICATE_API_BASE}/models/${encodeURIComponent(owner)}/${encodeURIComponent(modelName)}`,
    {
      headers: repHeaders(token),
      signal: AbortSignal.timeout(15000),
    }
  );
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(json?.detail || `تعذّر جلب الموديل ${owner}/${modelName} (HTTP ${res.status})`);
  }
  return {
    version: String(json?.latest_version?.id || ''),
    description: String(json?.description || ''),
  };
}

export async function ensureReplicateModel(
  token: string,
  owner: string,
  modelName: string,
  description = 'PHI TECH Marketing Avatar LoRA'
): Promise<{ owner: string; name: string }> {
  const slugUrl = `${REPLICATE_API_BASE}/models/${encodeURIComponent(owner)}/${encodeURIComponent(modelName)}`;
  const check = await fetch(slugUrl, {
    headers: repHeaders(token),
    signal: AbortSignal.timeout(15000),
  });
  if (check.ok) {
    return { owner, name: modelName };
  }
  if (check.status !== 404) {
    const errJson = await check.json().catch(() => null);
    throw new Error(errJson?.detail || `خطأ التحقق من الموديل: HTTP ${check.status}`);
  }

  const createRes = await fetch(`${REPLICATE_API_BASE}/models`, {
    method: 'POST',
    headers: repHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      owner,
      name: modelName,
      visibility: 'private',
      hardware: 'gpu-l40s',
      description,
    }),
    signal: AbortSignal.timeout(15000),
  });
  const createJson = await createRes.json().catch(() => null);
  if (!createRes.ok) {
    throw new Error(createJson?.detail || `تعذّر إنشاء الموديل ${owner}/${modelName} (HTTP ${createRes.status})`);
  }
  return { owner, name: modelName };
}

export async function uploadBufferToReplicateFiles(
  token: string,
  buffer: Buffer,
  fileName: string,
  contentType: string
): Promise<string> {
  const fd = new FormData();
  fd.append(
    'content',
    new Blob([new Uint8Array(buffer)], { type: contentType || 'application/octet-stream' }),
    fileName
  );
  const res = await fetch(`${REPLICATE_API_BASE}/files`, {
    method: 'POST',
    headers: repHeaders(token),
    body: fd,
    signal: AbortSignal.timeout(60000),
  });
  const json = await res.json().catch(() => null);
  const getUrl = String(json?.urls?.get || '');
  if (!res.ok || !getUrl) {
    throw new Error(json?.detail || `فشل رفع الملف إلى Replicate Files (HTTP ${res.status})`);
  }
  return getUrl;
}

/**
 * يحوّل روابط ستوريدج تيليجرام الداخلية `/api/marketing/media/{id}`
 * إلى رابط Replicate Files مؤقت عبر جلب الملف من Telegram Bot API مباشرة.
 */
export async function resolveMediaUrlForReplicate(
  token: string,
  sb: SupabaseClient,
  mediaUrl?: string | null
): Promise<string | null> {
  const clean = String(mediaUrl || '').trim();
  if (!clean) return null;
  if (clean.startsWith('https://')) return clean;

  const match = clean.match(/\/api\/marketing\/media\/([a-zA-Z0-9_-]+)/);
  if (!match) return null;
  const mediaId = match[1];

  const { data: row } = await sb
    .from('marketing_media_files')
    .select('telegram_file_id,file_name,mime_type')
    .eq('id', mediaId)
    .maybeSingle();

  if (!row?.telegram_file_id) return null;
  const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!botToken) return null;

  const gfRes = await fetch(
    `https://api.telegram.org/bot${botToken}/getFile?file_id=${encodeURIComponent(row.telegram_file_id)}`,
    { signal: AbortSignal.timeout(15000) }
  );
  const gfJson = await gfRes.json().catch(() => null);
  const filePath = String(gfJson?.result?.file_path || '');
  if (!gfRes.ok || !gfJson?.ok || !filePath) return null;

  const dlRes = await fetch(`https://api.telegram.org/file/bot${botToken}/${filePath}`, {
    signal: AbortSignal.timeout(30000),
  });
  if (!dlRes.ok) return null;

  const buf = Buffer.from(await dlRes.arrayBuffer());
  return uploadBufferToReplicateFiles(
    token,
    buf,
    row.file_name || `${mediaId}.png`,
    row.mime_type || 'image/png'
  );
}

export async function startFluxLoraAvatarTraining(params: {
  token: string;
  owner?: string;
  modelName: string;
  triggerWord: string;
  steps?: number;
  loraRank?: number;
  zipOrImages: Array<{ name: string; buffer: Buffer; mimeType: string }>;
}): Promise<{
  training: ReplicateTrainingSummary;
  owner: string;
  modelName: string;
  datasetUrl: string;
}> {
  const { token, modelName, triggerWord, steps = 1000, loraRank = 32, zipOrImages } = params;
  if (!zipOrImages.length) {
    throw new Error('أرفق صور الأفاتار (10–25 صورة) أو ملف ZIP واحد للتدريب');
  }

  let owner = (params.owner || '').trim();
  if (!owner) {
    const acc = await getReplicateAccount(token);
    owner = acc.username || 'phitech';
  }

  const safeModelName =
    modelName
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || `avatar-${Date.now().toString(36)}`;

  let zipBuffer: Buffer;
  let zipFileName = `${safeModelName}-dataset.zip`;
  if (
    zipOrImages.length === 1 &&
    (zipOrImages[0].name.toLowerCase().endsWith('.zip') ||
      zipOrImages[0].mimeType.includes('zip'))
  ) {
    zipBuffer = zipOrImages[0].buffer;
    zipFileName = zipOrImages[0].name;
  } else {
    const zip = new JSZip();
    zipOrImages.forEach((f, idx) => {
      const ext = (f.name.split('.').pop() || 'png').replace(/[^a-zA-Z0-9]/g, '') || 'png';
      zip.file(`avatar_${String(idx + 1).padStart(2, '0')}.${ext}`, f.buffer);
    });
    const uint8 = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
    zipBuffer = Buffer.from(uint8);
  }

  const [datasetUrl, trainerInfo] = await Promise.all([
    uploadBufferToReplicateFiles(token, zipBuffer, zipFileName, 'application/zip'),
    getReplicateModelLatestVersion(token, FLUX_TRAINER_OWNER, FLUX_TRAINER_NAME).catch(() => ({
      version: FLUX_TRAINER_FALLBACK_VERSION,
      description: '',
    })),
    ensureReplicateModel(token, owner, safeModelName, `PHI TECH Avatar LoRA (${triggerWord})`),
  ]);

  const trainerVersion = trainerInfo.version || FLUX_TRAINER_FALLBACK_VERSION;
  const safeTrigger = triggerWord.trim() || 'PHIMAN';

  const trainRes = await fetch(
    `${REPLICATE_API_BASE}/models/${FLUX_TRAINER_OWNER}/${FLUX_TRAINER_NAME}/versions/${trainerVersion}/trainings`,
    {
      method: 'POST',
      headers: repHeaders(token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        destination: `${owner}/${safeModelName}`,
        input: {
          input_images: datasetUrl,
          trigger_word: safeTrigger,
          steps: Math.max(400, Math.min(4000, Number(steps || 1000) || 1000)),
          lora_rank: Math.max(8, Math.min(64, Number(loraRank || 32) || 32)),
          autocaption: true,
          autocaption_prefix: `a photo of ${safeTrigger}, `,
          resolution: '512,768,1024',
          learning_rate: 0.0004,
          batch_size: 1,
        },
      }),
      signal: AbortSignal.timeout(30000),
    }
  );
  const trainJson = await trainRes.json().catch(() => null);
  if (!trainRes.ok) {
    throw new Error(trainJson?.detail || `فشل بدء تدريب الأفاتار على Replicate (HTTP ${trainRes.status})`);
  }

  return {
    training: summarizeTraining(trainJson),
    owner,
    modelName: safeModelName,
    datasetUrl,
  };
}

function extractOutputUrl(output: any): string {
  if (typeof output === 'string') return output;
  if (Array.isArray(output)) {
    const first = output.find((x) => typeof x === 'string' && x.startsWith('http'));
    if (first) return first;
  }
  if (output && typeof output === 'object') {
    for (const k of ['url', 'video', 'image']) {
      if (typeof output[k] === 'string' && output[k].startsWith('http')) return output[k];
    }
  }
  return '';
}

export async function waitForReplicatePrediction(params: {
  token: string;
  endpointUrl: string;
  body: Record<string, unknown>;
  timeoutMs?: number;
}): Promise<{
  predictionId: string;
  model: string;
  outputUrl: string;
  buffer: Buffer;
  mimeType: string;
}> {
  const { token, endpointUrl, body, timeoutMs = 180000 } = params;
  const startedAt = Date.now();

  const createRes = await fetch(endpointUrl, {
    method: 'POST',
    headers: repHeaders(token, {
      'Content-Type': 'application/json',
      Prefer: 'wait=60',
    }),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(70000),
  });
  let pred = await createRes.json().catch(() => null);
  if (!createRes.ok) {
    throw new Error(pred?.detail || `Replicate Prediction HTTP ${createRes.status}`);
  }

  while (
    pred?.status &&
    !['succeeded', 'failed', 'canceled'].includes(String(pred.status))
  ) {
    if (Date.now() - startedAt > timeoutMs) {
      throw new Error(`انتهت مهلة انتظار المعالجة على Replicate (${pred.id})`);
    }
    await new Promise((r) => setTimeout(r, 2500));
    const pollRes = await fetch(`${REPLICATE_API_BASE}/predictions/${encodeURIComponent(pred.id)}`, {
      headers: repHeaders(token),
      signal: AbortSignal.timeout(20000),
    });
    pred = await pollRes.json().catch(() => pred);
  }

  if (pred?.status !== 'succeeded') {
    throw new Error(pred?.error || `فشل التوليد على Replicate (${pred?.status || 'unknown'})`);
  }

  const outputUrl = extractOutputUrl(pred.output);
  if (!outputUrl) {
    throw new Error('أتم Replicate التنفيذ لكن لم يُرجع رابط ملف ناتج');
  }

  const dlRes = await fetch(outputUrl, { signal: AbortSignal.timeout(60000) });
  if (!dlRes.ok) {
    throw new Error(`تعذّر تنزيل المخرج من Replicate (HTTP ${dlRes.status})`);
  }
  const buffer = Buffer.from(await dlRes.arrayBuffer());
  const mimeType =
    dlRes.headers.get('content-type') ||
    (outputUrl.includes('.mp4')
      ? 'video/mp4'
      : outputUrl.includes('.jpg') || outputUrl.includes('.jpeg')
      ? 'image/jpeg'
      : 'image/png');

  return {
    predictionId: String(pred.id || ''),
    model: String(pred.model || pred.version || 'replicate'),
    outputUrl,
    buffer,
    mimeType,
  };
}

export async function runReplicateAvatarOrFluxImage(params: {
  token: string;
  prompt: string;
  aspectRatio?: string;
  mode: 'avatar_lora' | 'flux_kontext' | 'flux_pro' | 'flux_schnell' | 'imagen4_fast';
  avatarSpec?: ReplicateAvatarSpec | null;
  referenceImageUrl?: string | null;
}) {
  const { token, prompt, aspectRatio = '9:16', mode, avatarSpec, referenceImageUrl } = params;
  const cleanRatio = ['9:16', '16:9', '1:1', '4:5', '3:4', '4:3', '2:3', '3:2'].includes(aspectRatio)
    ? aspectRatio
    : '9:16';

  if (mode === 'flux_schnell') {
    return waitForReplicatePrediction({
      token,
      endpointUrl: `${REPLICATE_API_BASE}/models/black-forest-labs/flux-schnell/predictions`,
      body: {
        input: {
          prompt,
          aspect_ratio: cleanRatio,
          go_fast: true,
          megapixels: '1',
          num_outputs: 1,
          num_inference_steps: 4,
          output_format: 'png',
          output_quality: 95,
        },
      },
    });
  }

  if (mode === 'imagen4_fast') {
    const imagenRatio = ['1:1', '9:16', '16:9', '3:4', '4:3'].includes(cleanRatio)
      ? cleanRatio
      : '9:16';
    return waitForReplicatePrediction({
      token,
      endpointUrl: `${REPLICATE_API_BASE}/models/google/imagen-4-fast/predictions`,
      body: {
        input: {
          prompt,
          aspect_ratio: imagenRatio,
          output_format: 'png',
          safety_filter_level: 'block_only_high',
        },
      },
    });
  }

  if (mode === 'flux_kontext' && referenceImageUrl) {
    return waitForReplicatePrediction({
      token,
      endpointUrl: `${REPLICATE_API_BASE}/models/black-forest-labs/flux-kontext-pro/predictions`,
      body: {
        input: {
          prompt,
          input_image: referenceImageUrl,
          aspect_ratio: cleanRatio,
          output_format: 'png',
          safety_tolerance: 2,
          prompt_upsampling: false,
        },
      },
    });
  }

  if (avatarSpec?.version) {
    const withTrigger =
      avatarSpec.triggerWord && !prompt.includes(avatarSpec.triggerWord)
        ? `${avatarSpec.triggerWord}, ${prompt}`
        : prompt;
    return waitForReplicatePrediction({
      token,
      endpointUrl: `${REPLICATE_API_BASE}/predictions`,
      body: {
        version: avatarSpec.version,
        input: {
          prompt: withTrigger,
          lora_scale: avatarSpec.loraScale || 0.95,
          num_inference_steps: 32,
          guidance_scale: 3.2,
          aspect_ratio: cleanRatio,
          output_format: 'png',
          output_quality: 100,
        },
      },
    });
  }

  return waitForReplicatePrediction({
    token,
    endpointUrl: `${REPLICATE_API_BASE}/models/black-forest-labs/flux-1.1-pro/predictions`,
    body: {
      input: {
        prompt,
        aspect_ratio: cleanRatio,
        ...(referenceImageUrl ? { image_prompt: referenceImageUrl } : {}),
        output_format: 'png',
        output_quality: 100,
        safety_tolerance: 2,
        prompt_upsampling: true,
      },
    },
  });
}

export async function runReplicateKlingVideo(params: {
  token: string;
  prompt: string;
  startImageUrl: string;
  endImageUrl?: string | null;
  durationSec?: number;
}) {
  const { token, prompt, startImageUrl, endImageUrl, durationSec = 5 } = params;
  return waitForReplicatePrediction({
    token,
    timeoutMs: 240000,
    endpointUrl: `${REPLICATE_API_BASE}/models/kwaivgi/kling-v2.1/predictions`,
    body: {
      input: {
        prompt,
        start_image: startImageUrl,
        ...(endImageUrl ? { end_image: endImageUrl } : {}),
        mode: 'pro',
        duration: Number(durationSec) >= 8 ? 10 : 5,
        negative_prompt:
          'blurry, distorted hands, extra fingers, morphing helmet, distorted face, garbled Arabic text, watermark',
      },
    },
  });
}
