#!/usr/bin/env node
/**
 * scripts/replicate-cli.mjs
 * أداة Antigravity للتعامل المباشر مع Replicate API لتدريب الأفاتار (Flux LoRA) وتوليد الصور والفيديو.
 * يقرأ REPLICATE_API_TOKEN تلقائياً من .env.local أو متغيرات البيئة دون طباعة أي أسرار.
 */

import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';

const API = 'https://api.replicate.com/v1';
const FLUX_TRAINER = 'ostris/flux-dev-lora-trainer';
const FLUX_TRAINER_FALLBACK = '26dce37af90b9d997eeb970d92e47de3064d46c300504ae376c75bef6a9022d2';

function loadEnvLocalToken() {
  if (process.env.REPLICATE_API_TOKEN?.trim()) return process.env.REPLICATE_API_TOKEN.trim();
  const envPath = path.resolve(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) return '';
  const text = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    if (key === 'REPLICATE_API_TOKEN') {
      return line.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
    }
  }
  return '';
}

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) args[k] = true;
      else {
        args[k] = next;
        i++;
      }
    } else {
      args._.push(a);
    }
  }
  return args;
}

async function repFetch(token, url, init = {}) {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.headers || {}),
    },
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(json?.detail || `HTTP ${res.status}`);
  }
  return json;
}

async function uploadLocalOrUrl(token, sourcePathOrUrl) {
  if (!sourcePathOrUrl) return '';
  if (/^https?:\/\//i.test(sourcePathOrUrl)) return sourcePathOrUrl;
  const abs = path.resolve(sourcePathOrUrl);
  if (!fs.existsSync(abs)) throw new Error(`File not found: ${abs}`);
  const buf = fs.readFileSync(abs);
  const ext = path.extname(abs).toLowerCase();
  const mime =
    ext === '.zip'
      ? 'application/zip'
      : ext === '.jpg' || ext === '.jpeg'
      ? 'image/jpeg'
      : ext === '.webp'
      ? 'image/webp'
      : 'image/png';
  const fd = new FormData();
  fd.append('content', new Blob([buf], { type: mime }), path.basename(abs));
  const res = await fetch(`${API}/files`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: fd,
  });
  const json = await res.json().catch(() => null);
  const url = json?.urls?.get;
  if (!res.ok || !url) throw new Error(json?.detail || `Upload failed HTTP ${res.status}`);
  return url;
}

async function runPredictionAndDownload(token, endpointUrl, body, outFile) {
  const created = await repFetch(token, endpointUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Prefer: 'wait=60' },
    body: JSON.stringify(body),
  });
  let pred = created;
  const started = Date.now();
  while (pred?.status && !['succeeded', 'failed', 'canceled'].includes(pred.status)) {
    if (Date.now() - started > 240000) throw new Error(`Timeout waiting for ${pred.id}`);
    await new Promise((r) => setTimeout(r, 2500));
    pred = await repFetch(token, `${API}/predictions/${encodeURIComponent(pred.id)}`);
  }
  if (pred?.status !== 'succeeded') throw new Error(pred?.error || `Failed: ${pred?.status}`);

  const outUrl =
    typeof pred.output === 'string'
      ? pred.output
      : Array.isArray(pred.output)
      ? pred.output.find((x) => typeof x === 'string')
      : pred.output?.url || '';
  if (!outUrl) throw new Error('No output URL returned by Replicate');

  if (outFile) {
    const absOut = path.resolve(outFile);
    fs.mkdirSync(path.dirname(absOut), { recursive: true });
    const dl = await fetch(outUrl);
    fs.writeFileSync(absOut, Buffer.from(await dl.arrayBuffer()));
    console.log(JSON.stringify({ ok: true, id: pred.id, savedTo: absOut, remoteUrl: outUrl }, null, 2));
  } else {
    console.log(JSON.stringify({ ok: true, id: pred.id, remoteUrl: outUrl }, null, 2));
  }
}

async function main() {
  const token = loadEnvLocalToken();
  if (!token) {
    console.error('REPLICATE_API_TOKEN is missing from .env.local or environment.');
    process.exit(1);
  }

  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0] || 'status';

  if (cmd === 'status') {
    const [acc, tr] = await Promise.all([
      repFetch(token, `${API}/account`),
      repFetch(token, `${API}/trainings`),
    ]);
    console.log(
      JSON.stringify(
        {
          ok: true,
          account: { username: acc.username, type: acc.type },
          trainings: (tr.results || []).slice(0, 10).map((t) => ({
            id: t.id,
            status: t.status,
            destination: t.destination,
            triggerWord: t.input?.trigger_word,
            outputVersion: t.output?.version || null,
            createdAt: t.created_at,
          })),
        },
        null,
        2
      )
    );
    return;
  }

  if (cmd === 'link-info') {
    const slug = String(args.model || '').trim();
    if (!slug.includes('/')) throw new Error('--model owner/name is required');
    const [owner, name] = slug.split('/');
    const m = await repFetch(token, `${API}/models/${owner}/${name}`);
    console.log(
      JSON.stringify(
        {
          ok: true,
          slug: `${m.owner}/${m.name}`,
          latestVersion: m.latest_version?.id || null,
          visibility: m.visibility,
          description: m.description,
        },
        null,
        2
      )
    );
    return;
  }

  if (cmd === 'train') {
    const inputPath = String(args.input || '').trim();
    const modelSlugName = String(args.name || 'phiman-avatar').trim().toLowerCase();
    const triggerWord = String(args.trigger || 'PHIMAN_AVATAR').trim();
    const steps = Number(args.steps || 1000) || 1000;
    const rank = Number(args.rank || 32) || 32;
    if (!inputPath) throw new Error('--input <folder_or_zip> is required');

    const acc = await repFetch(token, `${API}/account`);
    const owner = String(args.owner || acc.username || 'phitech');

    let zipPath = path.resolve(inputPath);
    let tempZip = '';
    if (fs.statSync(zipPath).isDirectory()) {
      const zip = new JSZip();
      const files = fs.readdirSync(zipPath).filter((f) => /\.(png|jpe?g|webp)$/i.test(f));
      if (!files.length) throw new Error(`No images found in folder: ${zipPath}`);
      files.forEach((f) => zip.file(f, fs.readFileSync(path.join(zipPath, f))));
      tempZip = path.resolve(process.cwd(), 'scratch', `${modelSlugName}-dataset.zip`);
      fs.mkdirSync(path.dirname(tempZip), { recursive: true });
      fs.writeFileSync(tempZip, Buffer.from(await zip.generateAsync({ type: 'uint8array' })));
      zipPath = tempZip;
    }

    const datasetUrl = await uploadLocalOrUrl(token, zipPath);
    if (tempZip && fs.existsSync(tempZip)) fs.unlinkSync(tempZip);

    // Ensure private model exists
    const modelCheck = await fetch(`${API}/models/${owner}/${modelSlugName}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (modelCheck.status === 404) {
      await repFetch(token, `${API}/models`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          owner,
          name: modelSlugName,
          visibility: 'private',
          hardware: 'gpu-l40s',
          description: `PHI TECH Avatar LoRA (${triggerWord})`,
        }),
      });
    }

    const trainer = await repFetch(token, `${API}/models/${FLUX_TRAINER}`).catch(() => null);
    const trainerVer = trainer?.latest_version?.id || FLUX_TRAINER_FALLBACK;

    const training = await repFetch(
      token,
      `${API}/models/${FLUX_TRAINER}/versions/${trainerVer}/trainings`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          destination: `${owner}/${modelSlugName}`,
          input: {
            input_images: datasetUrl,
            trigger_word: triggerWord,
            steps,
            lora_rank: rank,
            autocaption: true,
            autocaption_prefix: `a photo of ${triggerWord}, `,
            resolution: '512,768,1024',
          },
        }),
      }
    );

    console.log(
      JSON.stringify(
        {
          ok: true,
          trainingId: training.id,
          status: training.status,
          destination: `${owner}/${modelSlugName}`,
          triggerWord,
        },
        null,
        2
      )
    );
    return;
  }

  if (cmd === 'generate') {
    const promptRaw = String(args.prompt || '').trim();
    if (!promptRaw) throw new Error('--prompt is required');
    const trigger = String(args.trigger || '').trim();
    const prompt = trigger && !promptRaw.includes(trigger) ? `${trigger}, ${promptRaw}` : promptRaw;
    const aspect = String(args.aspect || '9:16');
    const model = String(args.model || 'black-forest-labs/flux-1.1-pro').trim();
    const outFile = String(args.out || `output/replicate_${Date.now()}.png`);
    const refUrl = args.image ? await uploadLocalOrUrl(token, String(args.image)) : '';

    if (model.includes(':')) {
      const version = model.split(':').pop();
      await runPredictionAndDownload(
        token,
        `${API}/predictions`,
        {
          version,
          input: {
            prompt,
            lora_scale: Number(args.scale || 0.95) || 0.95,
            num_inference_steps: 32,
            guidance_scale: 3.2,
            aspect_ratio: aspect,
            output_format: 'png',
            output_quality: 100,
          },
        },
        outFile
      );
    } else if (model === 'black-forest-labs/flux-schnell') {
      await runPredictionAndDownload(
        token,
        `${API}/models/black-forest-labs/flux-schnell/predictions`,
        {
          input: {
            prompt,
            aspect_ratio: aspect,
            go_fast: true,
            megapixels: '1',
            num_outputs: 1,
            num_inference_steps: Number(args.steps || 4) || 4,
            output_format: 'png',
            output_quality: 95,
          },
        },
        outFile
      );
    } else if (model === 'google/imagen-4-fast') {
      await runPredictionAndDownload(
        token,
        `${API}/models/google/imagen-4-fast/predictions`,
        {
          input: {
            prompt,
            aspect_ratio: ['1:1', '9:16', '16:9', '3:4', '4:3'].includes(aspect) ? aspect : '9:16',
            output_format: 'png',
            safety_filter_level: 'block_only_high',
          },
        },
        outFile
      );
    } else {
      await runPredictionAndDownload(
        token,
        `${API}/models/${model}/predictions`,
        {
          input: {
            prompt,
            aspect_ratio: aspect,
            ...(refUrl ? { image_prompt: refUrl } : {}),
            output_format: 'png',
            output_quality: 100,
            safety_tolerance: 2,
            prompt_upsampling: true,
          },
        },
        outFile
      );
    }
    return;
  }

  if (cmd === 'kontext') {
    const prompt = String(args.prompt || '').trim();
    const image = String(args.image || '').trim();
    if (!prompt || !image) throw new Error('--image and --prompt are required');
    const imgUrl = await uploadLocalOrUrl(token, image);
    const outFile = String(args.out || `output/kontext_${Date.now()}.png`);
    await runPredictionAndDownload(
      token,
      `${API}/models/black-forest-labs/flux-kontext-pro/predictions`,
      {
        input: {
          prompt,
          input_image: imgUrl,
          aspect_ratio: String(args.aspect || '9:16'),
          output_format: 'png',
          safety_tolerance: 2,
        },
      },
      outFile
    );
    return;
  }

  if (cmd === 'video') {
    const prompt = String(args.prompt || '').trim();
    const start = String(args.start || '').trim();
    if (!prompt || !start) throw new Error('--start and --prompt are required');
    const startUrl = await uploadLocalOrUrl(token, start);
    const endUrl = args.end ? await uploadLocalOrUrl(token, String(args.end)) : '';
    const outFile = String(args.out || `output/kling_${Date.now()}.mp4`);
    await runPredictionAndDownload(
      token,
      `${API}/models/kwaivgi/kling-v2.1/predictions`,
      {
        input: {
          prompt,
          start_image: startUrl,
          ...(endUrl ? { end_image: endUrl } : {}),
          mode: 'pro',
          duration: Number(args.duration || 5) >= 8 ? 10 : 5,
          negative_prompt:
            'blurry, distorted face, extra fingers, morphing helmet, distorted tools, watermark',
        },
      },
      outFile
    );
    return;
  }

  throw new Error(`Unknown command: ${cmd}`);
}

main().catch((err) => {
  console.error('Replicate CLI Error:', err?.message || err);
  process.exit(1);
});
