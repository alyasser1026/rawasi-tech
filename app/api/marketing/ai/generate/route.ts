import { NextResponse } from 'next/server';
import {
  AUDIENCE_SEGMENTS,
  BRAND_PROFILES,
  buildAgentMasterPrompt,
  buildBaseImagePrompt,
  buildEditingVfxPrompt,
  buildMotionPrompt,
  buildStartEndPrompt,
  CONTENT_GOALS,
  extractProjectMeta,
  extractSceneMeta,
  getPlatformCapability,
  mergeProjectMeta,
  mergeSceneMeta,
  parseReplicateAvatarUrl,
} from '@/lib/marketing/production-guide';
import {
  getReplicateToken,
  resolveMediaUrlForReplicate,
  runReplicateAvatarOrFluxImage,
  runReplicateKlingVideo,
} from '@/lib/marketing/replicate';
import {
  MAX_TELEGRAM_MARKETING_BYTES,
  uploadBufferToTelegramStorage,
  verifyMarketingAdmin,
} from '@/lib/marketing/server';

export const runtime = 'nodejs';

const GEMINI_TEXT_MODELS = [
  ...(process.env.MARKETING_GEMINI_TEXT_MODEL ? [process.env.MARKETING_GEMINI_TEXT_MODEL.trim()] : []),
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-3.8-flash',
].filter(Boolean);

const GEMINI_IMAGE_MODELS = [
  ...(process.env.MARKETING_GEMINI_IMAGE_MODEL ? [process.env.MARKETING_GEMINI_IMAGE_MODEL.trim()] : []),
  'gemini-3.1-flash-image',
  'gemini-3.1-flash-lite-image',
  'gemini-nano-banana-2.1',
  'gemini-3-pro-image',
].filter(Boolean);

function parseLooseJson(raw: string): any {
  const cleaned = String(raw || '').replace(/^```(?:json)?\s*|\s*```$/gi, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error('لم يُرجع الذكاء الاصطناعي صيغة JSON صالحة');
  }
}

async function callGeminiText(
  apiKey: string,
  systemInstruction: string,
  userPrompt: string,
  expectJson = false
): Promise<{ text: string; model: string }> {
  let lastErr = 'تعذّر الاتصال بـ Gemini';
  for (const model of GEMINI_TEXT_MODELS) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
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
        signal: AbortSignal.timeout(25000),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        lastErr = json?.error?.message || `Gemini HTTP ${res.status}`;
        continue;
      }
      const text = (json?.candidates?.[0]?.content?.parts || [])
        .map((p: any) => p?.text || '')
        .join('')
        .trim();
      if (text) return { text, model };
      lastErr = 'لم يُرجع Gemini نصاً';
    } catch (e: any) {
      lastErr = e?.message || lastErr;
    }
  }
  throw new Error(lastErr);
}

async function callGeminiImage(apiKey: string, prompt: string): Promise<{ buffer: Buffer; mimeType: string; model: string }> {
  let lastErr = 'تعذّر توليد الصورة عبر Gemini';
  let sawQuota = false;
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
        signal: AbortSignal.timeout(25000),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        if (res.status === 429) sawQuota = true;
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
  if (sawQuota) {
    throw new Error(
      'حصة توليد الصور في مفتاح Gemini الحالي ممتلئة (429 Quota). انسخ برومبت T03/T04 وولّد الصورة خارجياً ثم ارفعها مباشرة لستوريدج تيليجرام، أو فعّل الفوترة على حساب Google AI.'
    );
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

  // 1) SCRIPT & SCENE BREAKDOWN (S02 + S14/S15/S16/S21 + BP-PHI01 v1.1)
  if (mode === 'script_breakdown') {
    if (!project) return NextResponse.json({ error: 'المشروع غير موجود' }, { status: 404 });
    if (!geminiKey) return NextResponse.json({ error: 'مفتاح GEMINI_API_KEY غير مهيأ في .env.local' }, { status: 503 });

    const projectMeta = extractProjectMeta(project.episode_log);
    const brand = BRAND_PROFILES[projectMeta.brand_profile_id] || BRAND_PROFILES['BP-PHI01'];
    const aud = AUDIENCE_SEGMENTS.find((a) => a.id === projectMeta.audience_segment);
    const goalDef = CONTENT_GOALS.find((g) => g.id === projectMeta.primary_goal);

    const brief = String(body?.brief || projectMeta.single_message || project.goal || project.title).trim();
    const scenesCount = Math.min(12, Math.max(2, Number(body?.scenesCount || 5) || 5));

    const sys = `أنت مخرج إنتاج إعلامي وهندسي محترف تعمل وفق الدليل الجامع MEDIA PRODUCTION MASTER — AR (الإصدار 1.1).
بيانات المنشأة والجمهور والهدف (القسم 00):
- المنشأة: ${projectMeta.brand_profile_id === 'CUSTOM' ? projectMeta.custom_brand_name || 'علامة مخصصة' : `${brand.id} — ${brand.name}`}
- الشريحة المستهدفة: ${aud ? aud.title : projectMeta.audience_segment} | السوق/المدينة: ${projectMeta.target_market}
- الهدف الإعلامي: ${goalDef ? goalDef.title : projectMeta.primary_goal}
- لوحة الألوان المعتمدة: ${projectMeta.color_palette}
- أسلوب الإضاءة: ${projectMeta.lighting_style}
${projectMeta.custom_rules ? `- قواعد مستحدثة ملزمة: ${projectMeta.custom_rules}` : ''}

قواعدك:
- احترم مصدر المادة (${project.source_path}) وأنواع العمل (${(project.output_types || []).join(' + ')}) واللهجة (${project.dialect}).
- لا تختلق أسعاراً أو خصومات أو ضمانات أو مدداً غير مذكورة في الموجز.
- قسّم الفيديو إلى ${scenesCount} مشاهد واضحة ومحددة الزمن تناسب إجمالي ${project.duration_sec} ثانية.
- لكل مشهد افصل بدقة: حالة البداية (start_state)، الفعل والصنعة (action_craft)، حالة النهاية (end_state)، حركة الكاميرا (camera_motion)، الألوان والإضاءة الخاصة بالمشهد (color_lighting)، نوع الانتقال للمشهد التالي (transition_note)، النص العربي والمؤثرات (vfx_arabic_text)، الصوت (audio_notes)، الثوابت (keep_constants)، وشروط القبول (acceptance_criteria).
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
      "color_lighting": "الألوان والإضاءة للمشهد (مثال: برتقالي #FF6800 مع إضاءة نهارية متزنة)",
      "transition_note": "قطع مباشر (Hard Cut)",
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
    const userMsg = `المشروع: ${project.title}\nالهدف والموجز: ${brief}\nالاحتياج: ${projectMeta.customer_need || '—'}\nالخدمة/المنتج: ${projectMeta.service_product || '—'}\nالمنصات: ${(project.target_platforms || []).join('، ')}\nالمقاس: ${project.aspect_ratio}\nمكتبة الهوية المتاحة:\n${idList || 'لا توجد مراجع مسجلة بعد'}`;

    try {
      const { text: rawJson, model: usedTextModel } = await callGeminiText(geminiKey, sys, userMsg, true);
      const parsed = parseLooseJson(rawJson);
      const scriptText = String(parsed?.script_text || '').trim();
      const voiceoverText = String(parsed?.voiceover_text || '').trim();
      const rawScenes = Array.isArray(parsed?.scenes) ? parsed.scenes : [];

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
          const timingObj = mergeSceneMeta(null, {
            color_lighting: String(sc?.color_lighting || projectMeta.color_palette).trim(),
            transition_note: String(sc?.transition_note || 'قطع مباشر (Hard Cut)').trim(),
          });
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
            timing_splits: timingObj,
            vfx_arabic_text: String(sc?.vfx_arabic_text || '').trim(),
            audio_notes: String(sc?.audio_notes || '').trim(),
            keep_constants: String(sc?.keep_constants || '').trim(),
            acceptance_criteria: String(sc?.acceptance_criteria || '').trim(),
          };
          timingObj.prompt_editing_t06 = buildEditingVfxPrompt(sObj, project, identityAssets);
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

      const masterPrompt = buildAgentMasterPrompt({
        project,
        scenes: insertedScenes,
        identityAssets,
      });
      const nextEpisodeLog = mergeProjectMeta(project.episode_log, {
        agent_master_prompt: masterPrompt,
      });

      await sb
        .from('marketing_projects')
        .update({
          script_text: scriptText || project.script_text,
          voiceover_text: voiceoverText || project.voiceover_text,
          episode_log: nextEpisodeLog,
          status: 'scripting',
          updated_at: new Date().toISOString(),
        })
        .eq('id', project.id);

      await sb.from('marketing_generation_runs').insert({
        project_id: project.id,
        run_kind: 'script',
        provider: 'gemini',
        model: usedTextModel,
        prompt_text: userMsg.slice(0, 1800),
        status: 'succeeded',
        created_by: userId,
      });

      return NextResponse.json({
        ok: true,
        script_text: scriptText,
        voiceover_text: voiceoverText,
        episode_log: nextEpisodeLog,
        scenes: insertedScenes,
      });
    } catch (err: any) {
      await sb.from('marketing_generation_runs').insert({
        project_id: project.id,
        run_kind: 'script',
        provider: 'gemini',
        model: GEMINI_TEXT_MODELS[0],
        status: 'failed',
        error_message: err?.message || 'failed',
        created_by: userId,
      });
      return NextResponse.json({ error: `تعذّر توليد الاسكربت والمشاهد: ${err?.message}` }, { status: 500 });
    }
  }

  // 2) GENERATE / REFINE SCENE PROMPTS (T03 + T04 + T05 + T06)
  if (mode === 'prompts') {
    if (!sceneId) return NextResponse.json({ error: 'sceneId مطلوب' }, { status: 400 });
    const { data: scene } = await sb.from('marketing_scenes').select('*').eq('id', sceneId).maybeSingle();
    if (!scene) return NextResponse.json({ error: 'المشهد غير موجود' }, { status: 404 });

    const pMeta = extractProjectMeta(project?.episode_log);
    const sMeta = extractSceneMeta(scene.timing_splits);
    let promptBase = buildBaseImagePrompt(scene, project || {}, identityAssets);
    let promptStartEnd = buildStartEndPrompt(scene, project || {}, identityAssets);
    let promptMotion = buildMotionPrompt(scene, project || {}, identityAssets);
    let promptT06 = buildEditingVfxPrompt(scene, project || {}, identityAssets);
    let colorLighting = sMeta.color_lighting || `${pMeta.color_palette} · ${pMeta.lighting_style}`;
    let transitionNote = sMeta.transition_note;

    let usedPromptModel = 'T03-T06';
    if (geminiKey && body?.useAi !== false) {
      try {
        const sys = `أنت مهندس برومبتات إنتاج فيديو وصور وفق MEDIA PRODUCTION MASTER — AR v1.1.
صُغ وطوّر البرومبتات الأربعة (T03 لصورة الأساس، T04 لزوج START/END، T05 للحركة المقسمة زمنياً، T06 للمونتاج والمؤثرات العربية) مع تحديد الألوان والإضاءة والانتقال، بحيث تكون جاهزة لتنفيذ إيجنت احترافي على ${scene.image_platform || project?.image_platform || 'Gemini Image'} و ${scene.video_platform || project?.video_platform || 'Veo'}.
لوحة الألوان المعتمدة: ${pMeta.color_palette} | الإضاءة: ${pMeta.lighting_style}
${pMeta.custom_rules ? `قواعد مستحدثة: ${pMeta.custom_rules}` : ''}
أعد JSON فقط: {"prompt_base_image":"...","prompt_start_end":"...","prompt_motion":"...","prompt_editing_t06":"...","color_lighting":"...","transition_note":"..."}`;
        const { text: raw, model } = await callGeminiText(
          geminiKey,
          sys,
          `T03:\n${promptBase}\n\nT04:\n${promptStartEnd}\n\nT05:\n${promptMotion}\n\nT06:\n${promptT06}`,
          true
        );
        usedPromptModel = model;
        const parsed = parseLooseJson(raw);
        if (parsed?.prompt_base_image) promptBase = String(parsed.prompt_base_image);
        if (parsed?.prompt_start_end) promptStartEnd = String(parsed.prompt_start_end);
        if (parsed?.prompt_motion) promptMotion = String(parsed.prompt_motion);
        if (parsed?.prompt_editing_t06) promptT06 = String(parsed.prompt_editing_t06);
        if (parsed?.color_lighting) colorLighting = String(parsed.color_lighting);
        if (parsed?.transition_note) transitionNote = String(parsed.transition_note);
      } catch {
        // fallback cleanly to deterministic templates
      }
    }

    const updatedTiming = mergeSceneMeta(scene.timing_splits, {
      color_lighting: colorLighting,
      transition_note: transitionNote,
      prompt_editing_t06: promptT06,
    });

    const { data: updated } = await sb
      .from('marketing_scenes')
      .update({
        prompt_base_image: promptBase,
        prompt_start_end: promptStartEnd,
        prompt_motion: promptMotion,
        timing_splits: updatedTiming,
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
      model: usedPromptModel,
      prompt_text: promptBase.slice(0, 1200),
      status: 'succeeded',
      created_by: userId,
    });

    return NextResponse.json({ ok: true, scene: updated });
  }

  // 2B) FULL META-PROMPT & AGENT PACK GENERATOR (Master Prompt + All Scenes T03/T04/T05/T06 + Colors)
  if (mode === 'agent_pack') {
    if (!project) return NextResponse.json({ error: 'المشروع غير موجود' }, { status: 404 });

    const [{ data: projectScenes }, { data: camp }] = await Promise.all([
      sb
        .from('marketing_scenes')
        .select('*')
        .eq('project_id', project.id)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true }),
      project.campaign_id
        ? sb.from('marketing_campaigns').select('*').eq('id', project.campaign_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

    const currentScenes = projectScenes || [];
    const pMeta = extractProjectMeta(project.episode_log);
    let colorPalette = pMeta.color_palette;
    let lightingStyle = pMeta.lighting_style;
    let agentMasterPrompt = buildAgentMasterPrompt({
      campaignName: camp?.name || 'حملة فاي تك',
      campaign: camp || null,
      project,
      scenes: currentScenes,
      identityAssets,
    });

    const enrichedById = new Map<string, any>();
    for (const sc of currentScenes) {
      const sMeta = extractSceneMeta(sc.timing_splits);
      enrichedById.set(sc.id, {
        prompt_base_image: sc.prompt_base_image || buildBaseImagePrompt(sc, project, identityAssets),
        prompt_start_end: sc.prompt_start_end || buildStartEndPrompt(sc, project, identityAssets),
        prompt_motion: sc.prompt_motion || buildMotionPrompt(sc, project, identityAssets),
        prompt_editing_t06: sMeta.prompt_editing_t06 || buildEditingVfxPrompt(sc, project, identityAssets),
        color_lighting: sMeta.color_lighting || `${colorPalette} | ${lightingStyle}`,
        transition_note: sMeta.transition_note,
      });
    }

    let usedModel = 'template-v1.1';
    if (geminiKey) {
      try {
        const sys = `أنت كبير مخرجي الإنتاج ومهندس برومبتات AI في فاي تك (PHI TECH) تعمل وفق MEDIA PRODUCTION MASTER — AR v1.1.
مهمتك: توليد "حزمة برومبتات متسلسلة على البرومبتات الموجودة" جاهزة لتسليمها مباشرة في ملف Word/MD إلى إيجنت تنفيذ محترف، شاملة:
1. agent_master_prompt: برومبت تشغيل الإيجنت الشامل (القسم 15 + BP-PHI01 + AUD + GOAL + قواعد اللون والحركة + خطوات التنفيذ بدون اختلاق).
2. color_palette و lighting_style المتسقة مع علامة المشروع.
3. لكل مشهد: صقل وتطوير برومبتات T03 و T04 و T05 و T06 مع الألوان والإضاءة والانتقال بشكل احترافي دقيق (عربي واضح + مصطلحات كاميرا وإضاءة وتقنية دقيقة).
أعد JSON فقط بهذا الشكل:
{
  "color_palette": "...",
  "lighting_style": "...",
  "agent_master_prompt": "...",
  "scenes": [
    {
      "id": "scene-uuid",
      "color_lighting": "...",
      "transition_note": "...",
      "prompt_base_image": "...",
      "prompt_start_end": "...",
      "prompt_motion": "...",
      "prompt_editing_t06": "..."
    }
  ]
}`;
        const inputPayload = {
          campaign: camp?.name || 'حملة فاي تك',
          project: {
            title: project.title,
            goal: project.goal,
            source_path: project.source_path,
            output_types: project.output_types,
            aspect_ratio: project.aspect_ratio,
            fps: project.fps,
            duration_sec: project.duration_sec,
            dialect: project.dialect,
            image_platform: project.image_platform,
            video_platform: project.video_platform,
            meta: pMeta,
          },
          identityAssets: identityAssets.map((a) => ({
            code: a.asset_code,
            name: a.name,
            kind: a.kind,
            fixed_traits: a.fixed_traits,
          })),
          baseMasterPrompt: agentMasterPrompt,
          scenes: currentScenes.map((sc) => ({
            id: sc.id,
            scene_code: sc.scene_code,
            title: sc.title,
            duration_sec: sc.duration_sec,
            start_state: sc.start_state,
            action_craft: sc.action_craft,
            end_state: sc.end_state,
            camera_motion: sc.camera_motion,
            vfx_arabic_text: sc.vfx_arabic_text,
            audio_notes: sc.audio_notes,
            keep_constants: sc.keep_constants,
            ...enrichedById.get(sc.id),
          })),
        };

        const { text: raw, model } = await callGeminiText(
          geminiKey,
          sys,
          JSON.stringify(inputPayload).slice(0, 28000),
          true
        );
        usedModel = model;
        const parsed = parseLooseJson(raw);
        if (parsed?.color_palette) colorPalette = String(parsed.color_palette).trim();
        if (parsed?.lighting_style) lightingStyle = String(parsed.lighting_style).trim();
        if (parsed?.agent_master_prompt) agentMasterPrompt = String(parsed.agent_master_prompt).trim();
        if (Array.isArray(parsed?.scenes)) {
          for (const item of parsed.scenes) {
            if (!item?.id || !enrichedById.has(item.id)) continue;
            const cur = enrichedById.get(item.id);
            enrichedById.set(item.id, {
              prompt_base_image: String(item.prompt_base_image || cur.prompt_base_image).trim(),
              prompt_start_end: String(item.prompt_start_end || cur.prompt_start_end).trim(),
              prompt_motion: String(item.prompt_motion || cur.prompt_motion).trim(),
              prompt_editing_t06: String(item.prompt_editing_t06 || cur.prompt_editing_t06).trim(),
              color_lighting: String(item.color_lighting || cur.color_lighting).trim(),
              transition_note: String(item.transition_note || cur.transition_note).trim(),
            });
          }
        }
      } catch {
        // graceful fallback to deterministic templates
      }
    }

    const updatedEpisodeLog = mergeProjectMeta(project.episode_log, {
      color_palette: colorPalette,
      lighting_style: lightingStyle,
      agent_master_prompt: agentMasterPrompt,
    });

    const { data: updatedProject } = await sb
      .from('marketing_projects')
      .update({
        episode_log: updatedEpisodeLog,
        updated_at: new Date().toISOString(),
      })
      .eq('id', project.id)
      .select('*')
      .single();

    const updatedScenes: any[] = [];
    for (const sc of currentScenes) {
      const enr = enrichedById.get(sc.id);
      if (!enr) continue;
      const nextTiming = mergeSceneMeta(sc.timing_splits, {
        color_lighting: enr.color_lighting,
        transition_note: enr.transition_note,
        prompt_editing_t06: enr.prompt_editing_t06,
      });
      const { data: upSc } = await sb
        .from('marketing_scenes')
        .update({
          prompt_base_image: enr.prompt_base_image,
          prompt_start_end: enr.prompt_start_end,
          prompt_motion: enr.prompt_motion,
          timing_splits: nextTiming,
          status: sc.status === 'draft' ? 'prompts_ready' : sc.status,
          updated_at: new Date().toISOString(),
        })
        .eq('id', sc.id)
        .select('*')
        .single();
      if (upSc) updatedScenes.push(upSc);
    }

    await sb.from('marketing_generation_runs').insert({
      project_id: project.id,
      run_kind: 'prompts',
      provider: geminiKey ? 'gemini' : 'template',
      model: usedModel,
      prompt_text: agentMasterPrompt.slice(0, 1800),
      status: 'succeeded',
      created_by: userId,
    });

    return NextResponse.json({
      ok: true,
      model: usedModel,
      project: updatedProject || { ...project, episode_log: updatedEpisodeLog },
      scenes: updatedScenes,
    });
  }

  // 3) GENERATE IMAGE VIA REPLICATE (AVATAR LORA / KONTEXT / FLUX PRO) OR GEMINI -> AUTO-SAVE TO TELEGRAM STORAGE
  if (mode === 'image') {
    if (!sceneId) return NextResponse.json({ error: 'sceneId مطلوب' }, { status: 400 });

    const { data: scene } = await sb.from('marketing_scenes').select('*').eq('id', sceneId).maybeSingle();
    if (!scene) return NextResponse.json({ error: 'المشهد غير موجود' }, { status: 404 });

    const repToken = getReplicateToken();
    const slot = String(body?.slot || 'base_image_url');
    const selectedImagePlatform = String(
      body?.imagePlatform || scene.image_platform || project?.image_platform || 'replicate_avatar_lora'
    ).trim();

    // Find linked Replicate avatar on any scene identity ref (or first character asset if empty)
    const sceneRefs: string[] = Array.isArray(scene.identity_refs) ? scene.identity_refs.map(String) : [];
    const matchedAssets = identityAssets.filter((a) => sceneRefs.includes(a.asset_code));
    const avatarAsset =
      matchedAssets.find((a) => parseReplicateAvatarUrl(a.external_url)) ||
      matchedAssets.find((a) => a.media_url) ||
      null;
    const avatarSpec = avatarAsset ? parseReplicateAvatarUrl(avatarAsset.external_url) : null;

    const promptText = String(
      body?.prompt ||
        (slot === 'end_keyframe_url' ? scene.prompt_start_end : scene.prompt_base_image) ||
        buildBaseImagePrompt(scene, project || {}, identityAssets)
    ).trim();

    const prefersReplicate =
      selectedImagePlatform.startsWith('replicate_') ||
      Boolean(avatarSpec?.version) ||
      (!geminiKey && Boolean(repToken));

    if (!prefersReplicate && !geminiKey) {
      return NextResponse.json(
        { error: 'لا يوجد مفتاح GEMINI_API_KEY أو REPLICATE_API_TOKEN مهيأ' },
        { status: 503 }
      );
    }

    const runReplicatePath = async (fallbackEconomy = false) => {
      if (!repToken) {
        throw new Error('مفتاح REPLICATE_API_TOKEN غير مهيأ في .env.local');
      }

      const modeKind: 'avatar_lora' | 'flux_kontext' | 'flux_pro' | 'flux_schnell' | 'imagen4_fast' =
        selectedImagePlatform === 'replicate_flux_kontext' ||
        (slot === 'end_keyframe_url' && Boolean(scene.start_keyframe_url) && !avatarSpec?.version)
          ? 'flux_kontext'
          : selectedImagePlatform === 'replicate_flux_schnell'
          ? 'flux_schnell'
          : selectedImagePlatform === 'replicate_imagen4_fast'
          ? 'imagen4_fast'
          : avatarSpec?.version && selectedImagePlatform !== 'replicate_flux_pro'
          ? 'avatar_lora'
          : fallbackEconomy
          ? 'flux_schnell'
          : 'flux_pro';

      let refUrlForRep: string | null = null;
      if (modeKind === 'flux_kontext' && scene.start_keyframe_url) {
        refUrlForRep = await resolveMediaUrlForReplicate(repToken, sb, scene.start_keyframe_url);
      } else if (avatarAsset?.media_url) {
        refUrlForRep = await resolveMediaUrlForReplicate(repToken, sb, avatarAsset.media_url);
      } else if (scene.base_image_url && slot !== 'base_image_url') {
        refUrlForRep = await resolveMediaUrlForReplicate(repToken, sb, scene.base_image_url);
      }

      const out = await runReplicateAvatarOrFluxImage({
        token: repToken,
        prompt: promptText,
        aspectRatio: project?.aspect_ratio || '9:16',
        mode: modeKind,
        avatarSpec,
        referenceImageUrl: refUrlForRep,
      });

      return {
        buffer: out.buffer,
        mimeType: out.mimeType,
        provider: 'replicate',
        model: `${modeKind}:${avatarSpec?.slug || out.model}`,
      };
    };

    try {
      let generated: { buffer: Buffer; mimeType: string; provider: string; model: string };
      if (prefersReplicate) {
        generated = await runReplicatePath(false);
      } else {
        try {
          const gem = await callGeminiImage(geminiKey, promptText);
          generated = { ...gem, provider: 'gemini_image' };
        } catch (gemErr: any) {
          if (repToken && /429|quota/i.test(String(gemErr?.message || ''))) {
            generated = await runReplicatePath(true);
          } else {
            throw gemErr;
          }
        }
      }

      const ext = generated.mimeType.includes('jpeg')
        ? 'jpg'
        : generated.mimeType.includes('webp')
        ? 'webp'
        : 'png';
      const uploaded = await uploadBufferToTelegramStorage({
        sb,
        buffer: generated.buffer,
        fileName: `${scene.scene_code || 'scene'}_${slot}.${ext}`,
        mimeType: generated.mimeType,
        caption: `PHI Marketing AI Image (${generated.provider}) · ${project?.title || ''} · ${scene.scene_code} · ${slot}`,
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
        provider: generated.provider,
        model: generated.model,
        prompt_text: promptText.slice(0, 1800),
        output_media_id: uploaded.mediaId,
        output_url: uploaded.url,
        status: 'succeeded',
        created_by: userId,
      });

      return NextResponse.json({
        ok: true,
        provider: generated.provider,
        model: generated.model,
        media: uploaded,
        scene: updatedScene,
      });
    } catch (err: any) {
      await sb.from('marketing_generation_runs').insert({
        project_id: project?.id || scene.project_id,
        scene_id: scene.id,
        run_kind: 'image',
        provider: prefersReplicate ? 'replicate' : 'gemini_image',
        model: prefersReplicate ? selectedImagePlatform : GEMINI_IMAGE_MODELS[0],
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
    const pMeta = extractProjectMeta(project?.episode_log);
    const cap = getPlatformCapability('video', platformId, pMeta.custom_platforms);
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

  // 6) GENERATE VIDEO VIA REPLICATE (KLING v2.1 PRO 1080p WITH START + END KEYFRAME) -> TELEGRAM STORAGE
  if (mode === 'replicate_video') {
    if (!sceneId) return NextResponse.json({ error: 'sceneId مطلوب' }, { status: 400 });
    const repToken = getReplicateToken();
    if (!repToken) {
      return NextResponse.json({ error: 'مفتاح REPLICATE_API_TOKEN غير مهيأ في .env.local' }, { status: 503 });
    }

    const { data: scene } = await sb.from('marketing_scenes').select('*').eq('id', sceneId).maybeSingle();
    if (!scene) return NextResponse.json({ error: 'المشهد غير موجود' }, { status: 404 });

    const startSource = scene.start_keyframe_url || scene.base_image_url;
    if (!startSource) {
      return NextResponse.json(
        { error: 'جهّز صورة الأساس أو Start Keyframe أولاً قبل توليد الفيديو على Replicate' },
        { status: 400 }
      );
    }

    const motionPrompt = String(
      body?.prompt || scene.prompt_motion || buildMotionPrompt(scene, project || {}, identityAssets)
    ).trim();

    try {
      const startUrl = await resolveMediaUrlForReplicate(repToken, sb, startSource);
      if (!startUrl) {
        throw new Error('تعذّر قراءة فريم البداية (START) لتمريره إلى Replicate');
      }
      const endUrl = scene.end_keyframe_url
        ? await resolveMediaUrlForReplicate(repToken, sb, scene.end_keyframe_url)
        : null;

      const generated = await runReplicateKlingVideo({
        token: repToken,
        prompt: motionPrompt,
        startImageUrl: startUrl,
        endImageUrl: endUrl,
        durationSec: Number(scene.duration_sec || 5),
      });

      let savedUrl = '';
      let externalUrl = generated.outputUrl;
      let mediaId: string | null = null;

      if (generated.buffer.length <= MAX_TELEGRAM_MARKETING_BYTES) {
        const uploaded = await uploadBufferToTelegramStorage({
          sb,
          buffer: generated.buffer,
          fileName: `${scene.scene_code || 'scene'}_kling21.mp4`,
          mimeType: generated.mimeType.includes('video') ? generated.mimeType : 'video/mp4',
          caption: `PHI Marketing AI Video (Replicate Kling v2.1) · ${project?.title || ''} · ${scene.scene_code}`,
          assetRole: 'video_clip_url',
          campaignId: project?.campaign_id || null,
          projectId: project?.id || scene.project_id,
          sceneId: scene.id,
          userId,
        });
        savedUrl = uploaded.url;
        mediaId = uploaded.mediaId;
        externalUrl = '';
      }

      const { data: updatedScene } = await sb
        .from('marketing_scenes')
        .update({
          ...(savedUrl ? { video_clip_url: savedUrl } : { external_video_url: externalUrl }),
          status: 'video_ready',
          updated_at: new Date().toISOString(),
        })
        .eq('id', scene.id)
        .select('*')
        .single();

      await sb.from('marketing_generation_runs').insert({
        project_id: project?.id || scene.project_id,
        scene_id: scene.id,
        run_kind: 'video',
        provider: 'replicate',
        model: 'kwaivgi/kling-v2.1',
        prompt_text: motionPrompt.slice(0, 1800),
        output_media_id: mediaId,
        output_url: savedUrl || externalUrl,
        status: 'succeeded',
        created_by: userId,
      });

      return NextResponse.json({
        ok: true,
        scene: updatedScene,
        videoUrl: savedUrl || externalUrl,
        savedToTelegram: Boolean(savedUrl),
      });
    } catch (err: any) {
      await sb.from('marketing_generation_runs').insert({
        project_id: project?.id || scene.project_id,
        scene_id: scene.id,
        run_kind: 'video',
        provider: 'replicate',
        model: 'kwaivgi/kling-v2.1',
        prompt_text: motionPrompt.slice(0, 1800),
        status: 'failed',
        error_message: err?.message || 'video generation failed',
        created_by: userId,
      });
      return NextResponse.json({ error: `تعذّر توليد الفيديو عبر Replicate: ${err?.message}` }, { status: 500 });
    }
  }

  return NextResponse.json({ error: 'نوع العملية غير مدعوم' }, { status: 400 });
}
