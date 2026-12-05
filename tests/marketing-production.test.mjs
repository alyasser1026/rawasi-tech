import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {
  AUDIENCE_SEGMENTS,
  BRAND_PROFILES,
  buildAgentMasterPrompt,
  buildBaseImagePrompt,
  buildEditingVfxPrompt,
  buildMotionPrompt,
  buildProductionPackMarkdown,
  buildStartEndPrompt,
  buildUtmUrl,
  computeProductionPlan,
  CONTENT_GOALS,
  formatReplicateAvatarUrl,
  getPlatformCapability,
  isEndKeyframeStale,
  mergeProjectMeta,
  mergeSceneMeta,
  parseReplicateAvatarUrl,
} from '../lib/marketing/production-guide.ts';
import { buildProductionPackDocx } from '../lib/marketing/docx-exporter.ts';

test('computeProductionPlan computes exact A+B skills and Start/End requirements', () => {
  // 1) A01 + B06 (Young Phi series) -> requiresStartEnd = true, includes S05, S06, S18
  const seriesPlan = computeProductionPlan('A01', ['B06'], { hasVoiceover: true, hasMusic: true });
  assert.equal(seriesPlan.requiresStartEnd, true);
  assert.ok(seriesPlan.skills.includes('S05'));
  assert.ok(seriesPlan.skills.includes('S06'));
  assert.ok(seriesPlan.skills.includes('S18'));
  assert.ok(seriesPlan.skills.includes('S12'));
  assert.ok(seriesPlan.skills.includes('S13'));
  assert.ok(seriesPlan.applicableGates.includes('G02'));
  assert.ok(seriesPlan.applicableGates.includes('G03'));

  // 2) A02 + B01 + B03 + B08 (real site photos + educational marketing reel)
  const reelPlan = computeProductionPlan('A02', ['B01', 'B03', 'B08']);
  assert.equal(reelPlan.requiresStartEnd, false);
  assert.ok(reelPlan.skills.includes('S07'));
  assert.ok(reelPlan.skills.includes('S14'));
  assert.ok(reelPlan.skills.includes('S16'));
  assert.ok(reelPlan.skills.includes('S21'));

  // 3) A03 (existing video editing + arrows only) -> does NOT force G02/G03
  const editPlan = computeProductionPlan('A03', ['B11']);
  assert.equal(editPlan.requiresStartEnd, false);
  assert.ok(!editPlan.applicableGates.includes('G02'));
  assert.ok(!editPlan.applicableGates.includes('G03'));
  assert.ok(editPlan.applicableGates.includes('G05'));
  assert.ok(editPlan.applicableGates.includes('G07'));
});

test('isEndKeyframeStale enforces A01 Start -> End dependency rule', () => {
  assert.equal(isEndKeyframeStale({ start_keyframe_url: '/a', end_keyframe_url: '', start_version: 1, end_based_on_start_version: 0 }), false);
  assert.equal(isEndKeyframeStale({ start_keyframe_url: '/a', end_keyframe_url: '/b', start_version: 1, end_based_on_start_version: 1 }), false);
  assert.equal(isEndKeyframeStale({ start_keyframe_url: '/a2', end_keyframe_url: '/b', start_version: 2, end_based_on_start_version: 1 }), true);
});

test('T03/T04/T05 prompt builders, UTM builder, S20 capabilities, and Markdown export work cleanly', () => {
  const identity = [{ asset_code: 'C01', name: 'فاي مان', kind: 'character', fixed_traits: 'برتقالي #FF6800' }];
  const project = {
    title: 'ريل فرد المعجون',
    source_path: 'A01',
    output_types: ['B01', 'B08'],
    active_skills: ['S01', 'S02', 'S05', 'S06', 'S21'],
    aspect_ratio: '9:16',
    duration_sec: 18,
  };
  const scene = {
    scene_code: 'SC01_SH01',
    title: 'فرد المعجون بالسكينة العريضة',
    goal: 'إظهار زاوية الفرد الصحيحة',
    duration_sec: 6,
    identity_refs: ['C01'],
    start_state: 'العامل يمسك السكينة باليدين',
    action_craft: 'سحب ناعم بزاوية 30 درجة',
    end_state: 'طبقة معجون مستوية بدون خطوط',
    camera_motion: 'حركة جانبية بطيئة',
    start_version: 1,
  };

  const t03 = buildBaseImagePrompt(scene, project, identity);
  const t04 = buildStartEndPrompt(scene, project, identity);
  const t05 = buildMotionPrompt(scene, project, identity);
  assert.match(t03, /C01 \(فاي مان/);
  assert.match(t04, /START \(v1\)/);
  assert.match(t05, /\[0–2ث\].*\[2–4ث\].*\[4–6ث\]/s);

  const pack = buildProductionPackMarkdown({ campaignName: 'حملة الرياض', project, scenes: [scene], identityAssets: identity });
  assert.match(pack, /حزمة الإنتاج الكاملة — ريل فرد المعجون/);
  assert.match(pack, /SC01_SH01/);

  const utm = buildUtmUrl('https://www.phi-tech.org/store', { utm_source: 'meta', utm_medium: 'reels', utm_campaign: 'q4_test' });
  assert.equal(utm, 'https://www.phi-tech.org/store?utm_source=meta&utm_medium=reels&utm_campaign=q4_test');

  assert.equal(getPlatformCapability('image', 'gemini_image')?.apiIntegrated, true);
  assert.equal(getPlatformCapability('video', 'kling_2')?.supportsStartEnd, true);
});

test('v1.1 BP-PHI01, AUD/GOAL metadata, T06, Master Agent Prompt, and DOCX with embedded images work end-to-end', async () => {
  assert.equal(BRAND_PROFILES['BP-PHI01'].palette.primary, '#FF6800');
  assert.equal(AUDIENCE_SEGMENTS.length, 4);
  assert.equal(CONTENT_GOALS.length, 5);

  const customPlatform = {
    id: 'veo_4_test',
    name: 'Veo 4 Custom',
    kind: 'video',
    supportsStartEnd: true,
    maxDurationSec: 12,
    aspectRatios: ['9:16'],
    apiIntegrated: false,
    providerKey: 'EXTERNAL',
    notes: 'موديل مستحدث للاختبار',
  };

  assert.equal(getPlatformCapability('video', 'veo_4_test', [customPlatform])?.name, 'Veo 4 Custom');

  const episodeLog = mergeProjectMeta(null, {
    brand_profile_id: 'BP-PHI01',
    audience_segment: 'AUD-01',
    target_market: 'الرياض',
    primary_goal: 'GOAL-03',
    customer_need: 'فهم مراحل المعجون والتأسيس بدون هدر',
    service_product: 'خدمة التشطيبات المتكاملة',
    cta_action: 'اطلب معاينة فنية',
    custom_rules: 'احفظ منطقة الأمان السفلية في Reels',
    custom_platforms: [customPlatform],
  });

  const timingSplits = mergeSceneMeta(null, {
    color_lighting: 'برتقالي #FF6800 مع إضاءة نهارية طبيعية',
    transition_note: 'ربط حركة (Match Cut)',
  });

  const identity = [
    {
      asset_code: 'C01',
      name: 'فاي مان',
      kind: 'character',
      fixed_traits: 'خوذة برتقالية #FF6800 وبدلة فحمية #1E1E1E',
      media_url: '/api/marketing/media/mock-c01',
    },
  ];
  const project = {
    code: 'VID-PHI-101',
    title: 'ريل تشطيب المعجون الهندسي',
    goal: 'شرح فرد المعجون بزاوية 30 درجة',
    source_path: 'A01',
    output_types: ['B01', 'B08'],
    active_skills: ['S01', 'S02', 'S03', 'S05', 'S06', 'S08', 'S11', 'S21'],
    aspect_ratio: '9:16',
    resolution: '1080x1920',
    fps: 24,
    duration_sec: 18,
    image_platform: 'gemini_image',
    video_platform: 'veo_4_test',
    script_text: 'اسكربت تجريبي لشرح الصنعة',
    voiceover_text: 'تعليق صوتي احترافي باللهجة المصرية',
    episode_log: episodeLog,
  };
  const scene = {
    scene_code: 'SC01_SH01',
    title: 'فرد الطبقة الأولى',
    goal: 'إبراز زاوية السكينة وتلامس المادة',
    duration_sec: 6,
    identity_refs: ['C01'],
    start_state: 'فاي مان يمسك السكينة بكلتا اليدين',
    action_craft: 'سحب متزن بزاوية 30 درجة على الحائط',
    end_state: 'سطح أملس مستوٍ بالكامل',
    camera_motion: 'حركة تتبع جانبية ناعمة',
    vfx_arabic_text: 'زاوية الفرد الصحيحة 30°',
    start_version: 1,
    timing_splits: timingSplits,
    base_image_url: '/api/marketing/media/mock-base',
    start_keyframe_url: '/api/marketing/media/mock-start',
    end_keyframe_url: '/api/marketing/media/mock-end',
  };

  const t06 = buildEditingVfxPrompt(scene, project, identity);
  assert.match(t06, /\[T06/);
  assert.match(t06, /Match Cut/);

  const master = buildAgentMasterPrompt({
    campaignName: 'حملة الرياض للتشطيبات',
    project,
    scenes: [scene],
    identityAssets: identity,
  });
  assert.match(master, /BP-PHI01/);
  assert.match(master, /AUD-01/);
  assert.match(master, /GOAL-03/);
  assert.match(master, /Veo 4 Custom/);
  assert.match(master, /احفظ منطقة الأمان السفلية في Reels/);

  const md = buildProductionPackMarkdown({
    campaignName: 'حملة الرياض للتشطيبات',
    project,
    scenes: [scene],
    identityAssets: identity,
  });
  assert.match(md, /MEDIA PRODUCTION MASTER — AR v1\.1/);
  assert.match(md, /T06/);
  assert.match(md, /!\[SC01_SH01 Base\]/);

  // 1x1 transparent PNG bytes
  const fakePng = new Uint8Array([
    137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1,
    0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 11, 73, 68, 65, 84,
    8, 215, 99, 96, 0, 2, 0, 0, 5, 0, 1, 226, 38, 5, 155, 0, 0, 0, 0, 73, 69,
    78, 68, 174, 66, 96, 130,
  ]);

  const docxBytes = await buildProductionPackDocx({
    campaignName: 'حملة الرياض للتشطيبات',
    origin: 'https://www.phi-tech.org',
    project,
    scenes: [scene],
    identityAssets: identity,
    resolveImage: async () => ({
      bytes: fakePng,
      ext: 'png',
      contentType: 'image/png',
      widthPx: 720,
      heightPx: 1280,
    }),
  });

  const zip = await JSZip.loadAsync(docxBytes);
  assert.ok(zip.file('[Content_Types].xml'));
  assert.ok(zip.file('word/document.xml'));
  assert.ok(zip.file('word/media/image1.png'));
  const docEntry = zip.file('word/document.xml');
  assert.ok(docEntry);
  const docXml = await docEntry.async('string');
  assert.match(docXml, /<w:drawing>/);
  assert.match(docXml, /FF6800/);
  assert.match(docXml, /ريل تشطيب المعجون الهندسي/);
  assert.match(docXml, /T06/);
});

test('Replicate avatar spec helpers and trigger word injection work cleanly across prompts', () => {
  assert.equal(getPlatformCapability('image', 'replicate_avatar_lora')?.apiIntegrated, true);
  assert.equal(getPlatformCapability('image', 'replicate_flux_kontext')?.supportsStartEnd, true);
  assert.equal(getPlatformCapability('video', 'replicate_kling_2_1')?.apiIntegrated, true);

  const repUrl = formatReplicateAvatarUrl({
    owner: 'phitech',
    model: 'phiman-avatar',
    version: 'ver123456',
    triggerWord: 'PHIMAN_AVATAR',
    loraScale: 0.95,
    trainingId: 'tr_999',
    status: 'succeeded',
  });
  const parsed = parseReplicateAvatarUrl(repUrl);
  assert.ok(parsed);
  assert.equal(parsed.slug, 'phitech/phiman-avatar');
  assert.equal(parsed.version, 'ver123456');
  assert.equal(parsed.triggerWord, 'PHIMAN_AVATAR');
  assert.equal(parsed.status, 'succeeded');

  const identityWithAvatar = [
    {
      asset_code: 'C01',
      name: 'فاي مان أفاتار',
      kind: 'character',
      fixed_traits: 'خوذة فاي تك',
      external_url: repUrl,
    },
  ];
  const p = { title: 'تست أفاتار', aspect_ratio: '9:16', source_path: 'A01', active_skills: ['S01'] };
  const sc = { scene_code: 'SC01', title: 'اختبار', identity_refs: ['C01'], start_state: 'واقف في الموقع' };
  const t03 = buildBaseImagePrompt(sc, p, identityWithAvatar);
  const t04 = buildStartEndPrompt(sc, p, identityWithAvatar);
  const master = buildAgentMasterPrompt({ campaignName: 'حملة', project: p, scenes: [sc], identityAssets: identityWithAvatar });

  assert.match(t03, /Trigger: PHIMAN_AVATAR/);
  assert.match(t04, /Trigger: PHIMAN_AVATAR/);
  assert.match(master, /PHIMAN_AVATAR/);
});
