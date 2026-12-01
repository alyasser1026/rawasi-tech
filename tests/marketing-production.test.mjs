import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBaseImagePrompt,
  buildMotionPrompt,
  buildProductionPackMarkdown,
  buildStartEndPrompt,
  buildUtmUrl,
  computeProductionPlan,
  getPlatformCapability,
  isEndKeyframeStale,
} from '../lib/marketing/production-guide.ts';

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
