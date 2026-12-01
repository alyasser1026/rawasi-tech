import { NextResponse } from 'next/server';
import {
  buildBaseImagePrompt,
  buildMotionPrompt,
  buildStartEndPrompt,
  getPlatformCapability,
} from '@/lib/marketing/production-guide';
import {
  uploadBufferToTelegramStorage,
  verifyMarketingAdmin,
} from '@/lib/marketing/server';

export const runtime = 'nodejs';

const GEMINI_TEXT_MODEL = 'gemini-2.5-flash';
const GEMINI_IMAGE_MODELS = ['gemini-2.5-flash-image', 'gemini-2.0-flash-exp-image-generation'];

async function callGeminiText(apiKey: string, systemInstruction: string, userPrompt: string, expectJson = false) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_TEXT_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: {
        temperature: 0.35,
        maxOutputTokens: 3200,
        ...(expectJson ? { responseMimeType: 'application/json' } : {}),
      },
    }),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(json?.error?.message || `Gemini HTTP ${res.status}`);
  }
  const text = (json?.candidates?.[0]?.content?.parts || [])
    .map((p: any) => p?.text || '')
    .join('')
    .trim();
  if (!text) throw new Error('لم يُرجع Gemini نصاً');
  return text;
}

async function callGeminiImage(apiKey: string, prompt: string): Promise<{ buffer: Buffer; mimeType: string; model: string }> {
  let lastErr = 'تعذّر توليد الصورة عبر Gemini';
  for (const model of GEMINI_IMAGE_MODELS) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            responseModalities: ['IMAGE', 'TEXT'],
          },
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        lastErr = json?.error?.message || `HTTP ${res.status}`;
        continue;
      }
      const parts = json?.candidates?.[0]?.content?.parts || [];
      const imgPart = parts.find((p: any) => p?.inlineData?.data);
      if (imgPart?.inlineData?.data) {
        return {
          buffer: Buffer.from(imgPart.inlineData.data, 'base64'),
          mimeType: imgPart.inlineData.mimeType || 'image/png',
          model,
        };
      }
      lastErr = 'النموذج لم يُرجع بيانات صورة';
    } catch (e: any) {
      lastErr = e?.message || lastErr;
    }
  }
  throw new Error(lastErr);
}

export async function POST(req: Request) {
  const auth = await verifyMarketingAdmin(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await req.json().catch(() => null);
  const mode = String(body?.mode || '').trim();
  const projectId = String(body?.projectId || '').trim() || null;
  const sceneId = String(body?.sceneId || '').trim() || null;
  const { sb, userId } = auth.ctx;

  const geminiKey = process.env.GEMINI_API_KEY?.trim() || '';
  const elevenKey = process.env.ELEVENLABS_API_KEY?.trim() || '';

  // Load project + identity assets if projectId provided
  let project: any = null;
  let identityAssets: any[] = [];
  if (projectId) {
    const [{ data: proj }, { data: idAssets }] = await Promise.all([
      sb.from('marketing_projects').select('*').eq('id', projectId).maybeSingle(),
      sb.from('marketing_identity_assets').select('*').eq('is_active', true),
    ]);
    project = proj;
    identityAssets = idAssets || [];
  }

  // 1) SCRIPT & SCENE BREAKDOWN (S02 + S14/S15/S16/S21)
  if (mode === 'script_breakdown') {
    if (!project) return NextResponse.json({ error: 'المشروع غير موجود' }, { status: 404 });
    if (!geminiKey) return NextResponse.json({ error: 'مفتاح GEMINI_API_KEY غير مهيأ في .env.local' }, { status: 503 });

    const brief = String(body?.brief || project.goal || project.title).trim();
    const scenesCount = Math.min(12, Math.max(2, Number(body?.scenesCount || 5) || 5));

    const sys = `أنت مخرج إنتاج إعلامي وتسويقي محترف لنظام فاي تك (PHI TECH) تعمل بدقة وفق دليل MEDIA PRODUCTION MASTER — AR.
قواعدك:
- احترم مصدر المادة (${project.source_path}) وأنواع العمل (${(project.output_types || []).join(' + ')}) واللهجة (${project.dialect}).
- لا تختلق أسعاراً أو خصومات أو ضمانات غير مذكورة في الموجز.
- قسّم الفيديو إلى ${scenesCount} مشاهد واضحة ومحددة الزمن تناسب إجمالي ${project.duration_sec} ثانية.
- في كل مشهد افصل: حالة البداية (start_state)، الفعل والصنعة (action_craft)، حالة النهاية (end_state)، حركة الكاميرا (camera_motion)، النص العربي والمؤثرات (vfx_arabic_text)، الصوت (audio_notes)، الثوابت (keep_constants)، وشروط القبول (acceptance_criteria).
أعد JSON صالح فقط بهذا الشكل:
{
  "script_text": "الاسكربت الكامل باللهجة المطلوبة",
  "voiceover_text": "نص التعليق الصوتي الجاهز للتسجيل",
  "scenes": [
    {
      "scene_code": "SC01_SH01",
      "title": "عنوان المشهد",
      "goal": "هدف المشهد",
      "duration_sec": 6,
      "start_state": "وصف البداية",
      "action_craft": "وصف الفعل والقبضة والتلامس",
      "end_state": "وصف النهاية",
      "camera_motion": "حركة الكاميرا",
      "vfx_arabic_text": "النص العربي والمؤثرات",
      "audio_notes": "ملاحظات الصوت والموسيقى",
      "keep_constants": "الثوابت الواجب حفظها",
      "acceptance_criteria": "شروط قبول اللقطة"
    }
  ]
}`;

    const idList = identityAssets
      .map((a) => `${a.asset_code}: ${a.name} (${a.kind}) — ${a.fixed_traits || a.description}`)
      .join('\n');
    const userMsg = `المشروع: ${project.title}\nالهدف والموجز: ${brief}\nالمنصات: ${(project.target_platforms || []).join('، ')}\nالمقاس: ${project.aspect_ratio}\nمكتبة الهوية المتاحة:\n${idList || 'لا توجد مراجع مسجلة بعد'}`;

    try {
      const rawJson = await callGeminiText(geminiKey, sys, userMsg, true);
      const parsed = JSON.parse(rawJson.replace(/^```json\s*|\s*```$/g, ''));
      const scriptText = String(parsed?.script_text || '').trim();
      const voiceoverText = String(parsed?.voiceover_text || '').trim();
      const rawScenes = Array.isArray(parsed?.scenes) ? parsed.scenes : [];

      await sb
        .from('marketing_projects')
        .update({
          script_text: scriptText || project.script_text,
          voiceover_text: voiceoverText || project.voiceover_text,
          status: 'scripting',
          updated_at: new Date().toISOString(),
        })
        .eq('id', project.id);

      let insertedScenes: any[] = [];
      if (rawScenes.length > 0 && body?.replaceScenes !== false) {
        if (body?.clearExisting) {
          await sb.from('marketing_scenes').delete().eq('project_id', project.id);
        }
        const { data: existingMax } = await sb
          .from('marketing_scenes')
          .select('sort_order')
          .eq('project_id', project.id)
          .order('sort_order', { ascending: false })
          .limit(1);
        let order = Number(existingMax?.[0]?.sort_order || 0) + 1;

        const rows = rawScenes.map((sc: any, idx: number) => {
          const sObj = {
            scene_code: String(sc?.scene_code || `SC${String(idx + 1).padStart(2, '0')}_SH01`).trim(),
            title: String(sc?.title || `مشهد ${idx + 1}`).trim(),
            goal: String(sc?.goal || '').trim(),
            duration_sec: Number(sc?.duration_sec || 6) || 6,
            identity_refs: Array.isArray(sc?.identity_refs) ? sc.identity_refs.map(String) : [],
            start_state: String(sc?.start_state || '').trim(),
            action_craft: String(sc?.action_craft || '').trim(),
            end_state: String(sc?.end_state || '').trim(),
            camera_motion: String(sc?.camera_motion || '').trim(),
            vfx_arabic_text: String(sc?.vfx_arabic_text || '').trim(),
            audio_notes: String(sc?.audio_notes || '').trim(),
            keep_constants: String(sc?.keep_constants || '').trim(),
            acceptance_criteria: String(sc?.acceptance_criteria || '').trim(),
          };
          return {
            project_id: project.id,
            sort_order: order++,
            ...sObj,
            image_platform: project.image_platform || 'gemini_image',
            video_platform: project.video_platform || 'veo_3',
            prompt_base_image: buildBaseImagePrompt(sObj, project, identityAssets),
            prompt_start_end: buildStartEndPrompt(sObj, project, identityAssets),
            prompt_motion: buildMotionPrompt(sObj, project, identityAssets),
            status: 'prompts_ready',
          };
        });

        const { data: created } = await sb.from('marketing_scenes').insert(rows).select('*');
        insertedScenes = created || [];
      }

      await sb.from('marketing_generation_runs').insert({
        project_id: project.id,
        run_kind: 'script',
        provider: 'gemini',
        model: GEMINI_TEXT_MODEL,
        prompt_text: userMsg.slice(0, 1800),
        status: 'succeeded',
        created_by: userId,
      });

      return NextResponse.json({
        ok: true,
        script_text: scriptText,
        voiceover_text: voiceoverText,
        scenes: insertedScenes,
      });
    } catch (err: any) {
      await sb.from('marketing_generation_runs').insert({
        project_id: project.id,
        run_kind: 'script',
        provider: 'gemini',
        model: GEMINI_TEXT_MODEL,
        status: 'failed',
        error_message: err?.message || 'failed',
        created_by: userId,
      });
      return NextResponse.json({ error: `تعذّر توليد الاسكربت والمشاهد: ${err?.message}` }, { status: 500 });
    }
  }

  // 2) GENERATE / REFINE SCENE PROMPTS (T03 + T04 + T05)
  if (mode === 'prompts') {
    if (!sceneId) return NextResponse.json({ error: 'sceneId مطلوب' }, { status: 400 });
    const { data: scene } = await sb.from('marketing_scenes').select('*').eq('id', sceneId).maybeSingle();
    if (!scene) return NextResponse.json({ error: 'المشهد غير موجود' }, { status: 404 });

    let promptBase = buildBaseImagePrompt(scene, project || {}, identityAssets);
    let promptStartEnd = buildStartEndPrompt(scene, project || {}, identityAssets);
    let promptMotion = buildMotionPrompt(scene, project || {}, identityAssets);

    if (geminiKey && body?.useAi !== false) {
      try {
        const sys = `أنت مهندس برومبتات إنتاج فيديو وصور وفق MEDIA PRODUCTION MASTER — AR.
حسّن البرومبتات الثلاثة (T03 لصورة الأساس، T04 لزوج START/END، T05 للحركة) بحيث تكون إنجليزية/عربية واضحة ودقيقة تقنياً لـ ${scene.image_platform || project?.image_platform || 'Gemini Image'} و ${scene.video_platform || project?.video_platform || 'Veo'}.
أعد JSON فقط: {"prompt_base_image":"...","prompt_start_end":"...","prompt_motion":"..."}`;
        const raw = await callGeminiText(
          geminiKey,
          sys,
          `T03:\n${promptBase}\n\nT04:\n${promptStartEnd}\n\nT05:\n${promptMotion}`,
          true
        );
        const parsed = JSON.parse(raw.replace(/^```json\s*|\s*```$/g, ''));
        if (parsed?.prompt_base_image) promptBase = String(parsed.prompt_base_image);
        if (parsed?.prompt_start_end) promptStartEnd = String(parsed.prompt_start_end);
        if (parsed?.prompt_motion) promptMotion = String(parsed.prompt_motion);
      } catch {
        // fallback cleanly to deterministic templates
      }
    }

    const { data: updated } = await sb
      .from('marketing_scenes')
      .update({
        prompt_base_image: promptBase,
        prompt_start_end: promptStartEnd,
        prompt_motion: promptMotion,
        status: scene.status === 'draft' ? 'prompts_ready' : scene.status,
        updated_at: new Date().toISOString(),
      })
      .eq('id', scene.id)
      .select('*')
      .single();

    await sb.from('marketing_generation_runs').insert({
      project_id: project?.id || scene.project_id,
      scene_id: scene.id,
      run_kind: 'prompts',
      provider: geminiKey ? 'gemini' : 'template',
      model: geminiKey ? GEMINI_TEXT_MODEL : 'T03-T05',
      prompt_text: promptBase.slice(0, 1200),
      status: 'succeeded',
      created_by: userId,
    });

    return NextResponse.json({ ok: true, scene: updated });
  }

  // 3) GENERATE IMAGE VIA GEMINI -> AUTO-SAVE TO TELEGRAM STORAGE
  if (mode === 'image') {
    if (!sceneId) return NextResponse.json({ error: 'sceneId مطلوب' }, { status: 400 });
    if (!geminiKey) return NextResponse.json({ error: 'مفتاح GEMINI_API_KEY غير مهيأ' }, { status: 503 });

    const { data: scene } = await sb.from('marketing_scenes').select('*').eq('id', sceneId).maybeSingle();
    if (!scene) return NextResponse.json({ error: 'المشهد غير موجود' }, { status: 404 });

    const slot = String(body?.slot || 'base_image_url');
    const promptText = String(
      body?.prompt ||
        (slot === 'end_keyframe_url' ? scene.prompt_start_end : scene.prompt_base_image) ||
        buildBaseImagePrompt(scene, project || {}, identityAssets)
    ).trim();

    try {
      const generated = await callGeminiImage(geminiKey, promptText);
      const ext = generated.mimeType.includes('jpeg') ? 'jpg' : generated.mimeType.includes('webp') ? 'webp' : 'png';
      const uploaded = await uploadBufferToTelegramStorage({
        sb,
        buffer: generated.buffer,
        fileName: `${scene.scene_code || 'scene'}_${slot}.${ext}`,
        mimeType: generated.mimeType,
        caption: `PHI Marketing AI Image · ${project?.title || ''} · ${scene.scene_code} · ${slot}`,
        assetRole: slot,
        campaignId: project?.campaign_id || null,
        projectId: project?.id || scene.project_id,
        sceneId: scene.id,
        userId,
      });

      const scenePatch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (slot === 'start_keyframe_url') {
        scenePatch.start_keyframe_url = uploaded.url;
        scenePatch.start_version = Number(scene.start_version || 0) + 1;
        scenePatch.status = 'start_ready';
      } else if (slot === 'end_keyframe_url') {
        scenePatch.end_keyframe_url = uploaded.url;
        scenePatch.end_based_on_start_version = Number(scene.start_version || 0);
        scenePatch.status = 'end_ready';
      } else if (slot === 'end_guide_url') {
        scenePatch.end_guide_url = uploaded.url;
      } else {
        scenePatch.base_image_url = uploaded.url;
        if (scene.status === 'draft' || scene.status === 'prompts_ready') scenePatch.status = 'base_ready';
      }

      const { data: updatedScene } = await sb
        .from('marketing_scenes')
        .update(scenePatch)
        .eq('id', scene.id)
        .select('*')
        .single();

      await sb.from('marketing_generation_runs').insert({
        project_id: project?.id || scene.project_id,
        scene_id: scene.id,
        run_kind: 'image',
        provider: 'gemini_image',
        model: generated.model,
        prompt_text: promptText.slice(0, 1800),
        output_media_id: uploaded.mediaId,
        output_url: uploaded.url,
        status: 'succeeded',
        created_by: userId,
      });

      return NextResponse.json({ ok: true, media: uploaded, scene: updatedScene });
    } catch (err: any) {
      await sb.from('marketing_generation_runs').insert({
        project_id: project?.id || scene.project_id,
        scene_id: scene.id,
        run_kind: 'image',
        provider: 'gemini_image',
        model: GEMINI_IMAGE_MODELS[0],
        prompt_text: promptText.slice(0, 1800),
        status: 'failed',
        error_message: err?.message || 'image generation failed',
        created_by: userId,
      });
      return NextResponse.json({ error: `تعذّر توليد الصورة وحفظها: ${err?.message}` }, { status: 500 });
    }
  }

  // 4) GENERATE ARABIC VOICEOVER VIA ELEVENLABS -> AUTO-SAVE TO TELEGRAM STORAGE
  if (mode === 'voiceover') {
    if (!elevenKey) return NextResponse.json({ error: 'مفتاح ELEVENLABS_API_KEY غير مهيأ في .env.local' }, { status: 503 });
    const text = String(body?.text || '').trim();
    if (!text) return NextResponse.json({ error: 'نص التعليق الصوتي مطلوب' }, { status: 400 });

    const voiceId = String(body?.voiceId || process.env.ELEVENLABS_VOICE_ID || 'pNInz6obpgDQGcFmaJgB').trim();
    try {
      const ttsRes = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`, {
        method: 'POST',
        headers: {
          'xi-api-key': elevenKey,
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
        },
        body: JSON.stringify({
          text: text.slice(0, 2500),
          model_id: 'eleven_multilingual_v2',
        }),
      });
      if (!ttsRes.ok) {
        const errTxt = await ttsRes.text().catch(() => '');
        throw new Error(`ElevenLabs HTTP ${ttsRes.status}: ${errTxt.slice(0, 180)}`);
      }
      const buffer = Buffer.from(await ttsRes.arrayBuffer());
      const uploaded = await uploadBufferToTelegramStorage({
        sb,
        buffer,
        fileName: `${project?.code || 'voice'}_${sceneId ? sceneId.slice(0, 6) : 'full'}.mp3`,
        mimeType: 'audio/mpeg',
        caption: `PHI Marketing Voiceover · ${project?.title || ''}`,
        assetRole: 'voiceover',
        campaignId: project?.campaign_id || null,
        projectId: project?.id || null,
        sceneId,
        userId,
      });

      let updatedScene = null;
      if (sceneId) {
        const { data: sc } = await sb
          .from('marketing_scenes')
          .update({ voiceover_url: uploaded.url, updated_at: new Date().toISOString() })
          .eq('id', sceneId)
          .select('*')
          .single();
        updatedScene = sc;
      }

      await sb.from('marketing_generation_runs').insert({
        project_id: project?.id || null,
        scene_id: sceneId,
        run_kind: 'voiceover',
        provider: 'elevenlabs',
        model: 'eleven_multilingual_v2',
        prompt_text: text.slice(0, 1500),
        output_media_id: uploaded.mediaId,
        output_url: uploaded.url,
        status: 'succeeded',
        created_by: userId,
      });

      return NextResponse.json({ ok: true, media: uploaded, scene: updatedScene });
    } catch (err: any) {
      return NextResponse.json({ error: `تعذّر توليد التعليق الصوتي: ${err?.message}` }, { status: 500 });
    }
  }

  // 5) VIDEO ADAPTER CHECK (S20 — capability validation + T05 package logging)
  if (mode === 'video_adapter') {
    if (!sceneId) return NextResponse.json({ error: 'sceneId مطلوب' }, { status: 400 });
    const { data: scene } = await sb.from('marketing_scenes').select('*').eq('id', sceneId).maybeSingle();
    if (!scene) return NextResponse.json({ error: 'المشهد غير موجود' }, { status: 404 });

    const platformId = String(body?.videoPlatform || scene.video_platform || project?.video_platform || 'veo_3');
    const cap = getPlatformCapability('video', platformId);
    const motionPrompt = scene.prompt_motion || buildMotionPrompt(scene, project || {}, identityAssets);

    const warnings: string[] = [];
    if (project?.source_path === 'A01') {
      if (!scene.start_keyframe_url) warnings.push('مسار A01 يتطلب وجود Start Keyframe فعلي قبل التحريك (بوابة G02).');
      if (!scene.end_keyframe_url) warnings.push('مسار A01 يتطلب وجود End Keyframe فعلي قبل التحريك (بوابة G03).');
      if (cap && !cap.supportsStartEnd) {
        warnings.push(`المنصة المختارة (${cap.name}) لا تدعم Start+End Keyframe — اختر Veo أو Kling أو Runway.`);
      }
    }

    await sb.from('marketing_generation_runs').insert({
      project_id: project?.id || scene.project_id,
      scene_id: scene.id,
      run_kind: 'video',
      provider: platformId,
      model: cap?.name || platformId,
      prompt_text: motionPrompt.slice(0, 1800),
      input_refs: {
        start_keyframe_url: scene.start_keyframe_url || null,
        end_keyframe_url: scene.end_keyframe_url || null,
      },
      status: 'manual_prompt',
      created_by: userId,
    });

    return NextResponse.json({
      ok: true,
      mode: 'manual_prompt',
      platform: cap,
      warnings,
      motionPrompt,
      message:
        'حزمة التحريك T05 جاهزة للنسخ والتنفيذ على منصة الفيديو المختارة، ثم ارفع المقطع الناتج مباشرة إلى ستوريدج تيليجرام داخل المشهد.',
    });
  }

  return NextResponse.json({ error: 'نوع العملية غير مدعوم' }, { status: 400 });
}
