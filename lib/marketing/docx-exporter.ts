/**
 * lib/marketing/docx-exporter.ts
 * مولّد ملفات Microsoft Word (.docx) القياسية (OpenXML) لحزمة الإنتاج الكاملة
 * مع دعم RTL العربية الكامل، وتضمين الصور الفعلية (Base / START / END / Identity)
 * داخل word/media/، وعرض عينات الألوان والبرومبتات وجداول الفحص.
 */

import JSZip from 'jszip';
import {
  ACCEPTANCE_ITEMS,
  AUDIENCE_SEGMENTS,
  BRAND_PROFILES,
  buildAgentMasterPrompt,
  buildBaseImagePrompt,
  buildEditingVfxPrompt,
  buildMotionPrompt,
  buildStartEndPrompt,
  buildUtmUrl,
  CONTENT_GOALS,
  extractHexColors,
  extractProjectMeta,
  extractSceneMeta,
  QUALITY_GATES,
  SCENE_TRANSITIONS,
  type GateStatus,
  type OutputTypeId,
  type PromptIdentityInput,
  type PromptSceneInput,
  type SkillId,
  type SourcePathId,
} from './production-guide.ts';

export interface DocxResolvedImage {
  bytes: Uint8Array;
  ext: 'png' | 'jpg';
  contentType: 'image/png' | 'image/jpeg';
  widthPx: number;
  heightPx: number;
}

export interface DocxExportParams {
  campaignName: string;
  origin?: string;
  campaign?: {
    objective?: string;
    target_audience?: string;
    landing_url?: string;
    utm_source?: string;
    utm_medium?: string;
    utm_campaign?: string;
    claims_verified?: boolean;
  } | null;
  project: {
    code?: string;
    title: string;
    goal?: string;
    source_path: SourcePathId;
    output_types: OutputTypeId[];
    active_skills: SkillId[];
    aspect_ratio?: string;
    resolution?: string;
    fps?: number;
    duration_sec?: number;
    dialect?: string;
    has_voiceover?: boolean;
    has_music?: boolean;
    target_platforms?: string[];
    image_platform?: string;
    video_platform?: string;
    script_text?: string;
    voiceover_text?: string;
    episode_log?: unknown;
    gates_state?: Record<string, GateStatus>;
    acceptance_checklist?: Record<string, 'passed' | 'needs_fix' | 'na'>;
  };
  scenes: Array<
    PromptSceneInput & {
      base_image_url?: string;
      start_keyframe_url?: string;
      start_version?: number;
      end_keyframe_url?: string;
      end_guide_url?: string;
      video_clip_url?: string;
      voiceover_url?: string;
      external_video_url?: string;
      prompt_base_image?: string;
      prompt_start_end?: string;
      prompt_motion?: string;
    }
  >;
  identityAssets?: PromptIdentityInput[];
  resolveImage?: (url: string) => Promise<DocxResolvedImage | null>;
}

function escapeXml(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function normalizeImageUrl(url: string, origin?: string): string {
  const clean = String(url || '').trim();
  if (!clean) return '';
  if (clean.startsWith('http://') || clean.startsWith('https://') || clean.startsWith('data:')) {
    return clean;
  }
  if (origin && clean.startsWith('/')) {
    return `${origin.replace(/\/$/, '')}${clean}`;
  }
  return clean;
}

/**
 * محوّل متصفح يحمّل الصورة من أي رابط (بما في ذلك Telegram Storage Proxy)
 * ويحوّلها إلى PNG نقي متوافق 100% مع Microsoft Word حتى لو كان الأصل WebP.
 */
export async function resolveBrowserImageAsPng(
  url: string,
  origin?: string
): Promise<DocxResolvedImage | null> {
  const target = normalizeImageUrl(url, origin);
  if (!target || typeof window === 'undefined' || typeof document === 'undefined') return null;
  try {
    const res = await fetch(target, { credentials: 'include' });
    if (!res.ok) return null;
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image decode failed'));
        el.src = objectUrl;
      });
      const widthPx = Math.max(1, img.naturalWidth || 720);
      const heightPx = Math.max(1, img.naturalHeight || 720);
      const canvas = document.createElement('canvas');
      // Resize huge images slightly so DOCX stays fast and crisp
      const maxDim = 960;
      const scale = Math.min(1, maxDim / Math.max(widthPx, heightPx));
      const outW = Math.max(1, Math.round(widthPx * scale));
      const outH = Math.max(1, Math.round(heightPx * scale));
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, outW, outH);
      const pngBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png')
      );
      if (!pngBlob) return null;
      const bytes = new Uint8Array(await pngBlob.arrayBuffer());
      return {
        bytes,
        ext: 'png',
        contentType: 'image/png',
        widthPx: outW,
        heightPx: outH,
      };
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return null;
  }
}

interface EmbeddedMediaEntry {
  rId: string;
  fileName: string;
  contentType: 'image/png' | 'image/jpeg';
  bytes: Uint8Array;
  widthPx: number;
  heightPx: number;
  docPrId: number;
}

function pRtl(
  text: string,
  opts: {
    bold?: boolean;
    sizeHalfPt?: number;
    color?: string;
    fill?: string;
    spaceBefore?: number;
    spaceAfter?: number;
    align?: 'right' | 'center' | 'left' | 'both';
    ltr?: boolean;
  } = {}
): string {
  const align = opts.align || 'right';
  const sz = opts.sizeHalfPt || 22;
  const color = opts.color || '1E1E1E';
  const shd = opts.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${opts.fill}"/>` : '';
  const bidiP = opts.ltr ? '' : '<w:bidi/>';
  const rtlRun = opts.ltr ? '' : '<w:rtl/>';
  const lines = String(text ?? '').split(/\r?\n/);

  const runsXml = lines
    .map((line, i) => {
      const br = i > 0 ? '<w:br/>' : '';
      return `<w:r><w:rPr><w:rFonts w:ascii="Cairo" w:hAnsi="Cairo" w:cs="Cairo"/>${
        opts.bold ? '<w:b/><w:bCs/>' : ''
      }${rtlRun}<w:color w:val="${color}"/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr>${br}<w:t xml:space="preserve">${escapeXml(
        line
      )}</w:t></w:r>`;
    })
    .join('');

  return `<w:p><w:pPr>${bidiP}<w:jc w:val="${align}"/><w:spacing w:before="${
    opts.spaceBefore ?? 40
  }" w:after="${opts.spaceAfter ?? 80}" w:line="300" w:lineRule="auto"/>${shd}</w:pPr>${runsXml}</w:p>`;
}

function pHeading(text: string, level: 1 | 2 | 3): string {
  if (level === 1) {
    return `<w:p><w:pPr><w:bidi/><w:jc w:val="right"/><w:spacing w:before="140" w:after="120"/><w:shd w:val="clear" w:color="auto" w:fill="1E1E1E"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Cairo" w:hAnsi="Cairo" w:cs="Cairo"/><w:b/><w:bCs/><w:rtl/><w:color w:val="FFFFFF"/><w:sz w:val="34"/><w:szCs w:val="34"/></w:rPr><w:t xml:space="preserve"> ${escapeXml(
      text
    )} </w:t></w:r></w:p>`;
  }
  if (level === 2) {
    return `<w:p><w:pPr><w:bidi/><w:jc w:val="right"/><w:spacing w:before="180" w:after="90"/><w:pBdr><w:bottom w:val="single" w:sz="12" w:space="4" w:color="FF6800"/></w:pBdr></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Cairo" w:hAnsi="Cairo" w:cs="Cairo"/><w:b/><w:bCs/><w:rtl/><w:color w:val="FF6800"/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr><w:t xml:space="preserve">${escapeXml(
      text
    )}</w:t></w:r></w:p>`;
  }
  return `<w:p><w:pPr><w:bidi/><w:jc w:val="right"/><w:spacing w:before="140" w:after="60"/><w:shd w:val="clear" w:color="auto" w:fill="FFF1E2"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Cairo" w:hAnsi="Cairo" w:cs="Cairo"/><w:b/><w:bCs/><w:rtl/><w:color w:val="1E1E1E"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr><w:t xml:space="preserve"> ${escapeXml(
    text
  )} </w:t></w:r></w:p>`;
}

function pCodeBox(title: string, body: string): string {
  return [
    `<w:tbl><w:tblPr><w:bidiVisual/><w:tblW w:w="9600" w:type="dxa"/><w:tblBorders><w:top w:val="single" w:sz="6" w:space="0" w:color="FF6800"/><w:left w:val="single" w:sz="6" w:space="0" w:color="E5D5C3"/><w:bottom w:val="single" w:sz="6" w:space="0" w:color="E5D5C3"/><w:right w:val="single" w:sz="18" w:space="0" w:color="FF6800"/></w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="9600"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="9600" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="FFF8ED"/><w:tcMar><w:top w:w="100" w:type="dxa"/><w:left w:w="140" w:type="dxa"/><w:bottom w:w="100" w:type="dxa"/><w:right w:w="140" w:type="dxa"/></w:tcMar></w:tcPr>${pRtl(
      title,
      { bold: true, sizeHalfPt: 21, color: 'C2410C', spaceBefore: 0, spaceAfter: 40 }
    )}${pRtl(body || '—', {
      sizeHalfPt: 19,
      color: '1E1E1E',
      spaceBefore: 0,
      spaceAfter: 20,
    })}</w:tc></w:tr></w:tbl>`,
    pRtl('', { sizeHalfPt: 10, spaceBefore: 0, spaceAfter: 40 }),
  ].join('');
}

function pDrawing(img: EmbeddedMediaEntry, maxWidthPx = 195, maxHeightPx = 240, label?: string): string {
  const scale = Math.min(maxWidthPx / Math.max(1, img.widthPx), maxHeightPx / Math.max(1, img.heightPx), 1);
  const cx = Math.max(9525 * 40, Math.round(img.widthPx * scale * 9525));
  const cy = Math.max(9525 * 40, Math.round(img.heightPx * scale * 9525));
  const picXml = `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="40" w:after="40"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${img.docPrId}" name="Picture ${img.docPrId}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${img.docPrId}" name="${escapeXml(
    img.fileName
  )}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${img.rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
  return label ? pRtl(label, { bold: true, sizeHalfPt: 18, color: 'C2410C', align: 'center' }) + picXml : picXml;
}

function buildTable(rows: Array<Array<{ xml: string; width: number; fill?: string }>>): string {
  if (!rows.length) return '';
  const cols = rows[0].map((c) => `<w:gridCol w:w="${c.width}"/>`).join('');
  const trs = rows
    .map(
      (row) =>
        `<w:tr>${row
          .map(
            (cell) =>
              `<w:tc><w:tcPr><w:tcW w:w="${cell.width}" w:type="dxa"/>${
                cell.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${cell.fill}"/>` : ''
              }<w:tcMar><w:top w:w="80" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tcMar></w:tcPr>${
                cell.xml
              }</w:tc>`
          )
          .join('')}</w:tr>`
    )
    .join('');

  return `<w:tbl><w:tblPr><w:bidiVisual/><w:tblW w:w="9600" w:type="dxa"/><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="D6C7B6"/><w:left w:val="single" w:sz="4" w:space="0" w:color="D6C7B6"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="D6C7B6"/><w:right w:val="single" w:sz="4" w:space="0" w:color="D6C7B6"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="E5D8C8"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="E5D8C8"/></w:tblBorders></w:tblPr><w:tblGrid>${cols}</w:tblGrid>${trs}</w:tbl>`;
}

export async function buildProductionPackDocx(params: DocxExportParams): Promise<Uint8Array> {
  const { campaignName, origin, campaign, project, scenes, identityAssets = [], resolveImage } = params;
  const meta = extractProjectMeta(project.episode_log);
  const brand = BRAND_PROFILES[meta.brand_profile_id] || BRAND_PROFILES['BP-PHI01'];
  const aud = AUDIENCE_SEGMENTS.find((a) => a.id === meta.audience_segment);
  const goalDef = CONTENT_GOALS.find((g) => g.id === meta.primary_goal);
  const masterPrompt =
    meta.agent_master_prompt?.trim() ||
    buildAgentMasterPrompt({ campaignName, campaign, project, scenes, identityAssets });
  const utmLink = campaign
    ? buildUtmUrl(campaign.landing_url || 'https://www.phi-tech.org/store', {
        utm_source: campaign.utm_source,
        utm_medium: campaign.utm_medium,
        utm_campaign: campaign.utm_campaign || project.code,
      })
    : '';

  // Gather and embed unique images
  const embeddedMap = new Map<string, EmbeddedMediaEntry>();
  let nextImgIdx = 1;
  const collectImage = async (rawUrl?: string | null) => {
    const clean = String(rawUrl || '').trim();
    if (!clean || embeddedMap.has(clean) || !resolveImage) return;
    const resolved = await resolveImage(normalizeImageUrl(clean, origin)).catch(() => null);
    if (!resolved || !resolved.bytes?.length) return;
    const idx = nextImgIdx++;
    embeddedMap.set(clean, {
      rId: `rIdImg${idx}`,
      fileName: `image${idx}.${resolved.ext}`,
      contentType: resolved.contentType,
      bytes: resolved.bytes,
      widthPx: resolved.widthPx || 720,
      heightPx: resolved.heightPx || 720,
      docPrId: idx + 10,
    });
  };

  for (const a of identityAssets) await collectImage(a.media_url);
  for (const sc of scenes) {
    await collectImage(sc.base_image_url);
    await collectImage(sc.start_keyframe_url);
    await collectImage(sc.end_keyframe_url);
  }

  const bodyParts: string[] = [];

  // Cover banner
  bodyParts.push(
    pHeading(`حزمة الإنتاج الكاملة للإيجنت — ${project.title}`, 1),
    pRtl(
      `المرجع: MEDIA PRODUCTION MASTER — AR v1.1 | الحملة: ${campaignName} | ملف المنشأة: ${meta.brand_profile_id}`,
      { bold: true, sizeHalfPt: 20, color: '524236', spaceAfter: 100 }
    )
  );

  // 1. Master Agent Execution Prompt
  bodyParts.push(
    pHeading('1. برومبت التشغيل الشامل للإيجنت (القسم 15 — جاهز للنسخ والتنفيذ الفوري)', 2),
    pCodeBox('SYSTEM / AGENT MASTER PROMPT', masterPrompt)
  );

  // 2. Project & Audience Card (BP-PHI01 + AUD + GOAL + T01)
  bodyParts.push(pHeading('2. بطاقة المنشأة والجمهور والهدف والإعدادات (T01 + القسم 00)', 2));
  const cardRows: Array<Array<{ xml: string; width: number; fill?: string }>> = [
    [
      { xml: pRtl('البند', { bold: true, color: 'FFFFFF' }), width: 2600, fill: '1E1E1E' },
      { xml: pRtl('التفاصيل المعتمدة', { bold: true, color: 'FFFFFF' }), width: 7000, fill: '1E1E1E' },
    ],
    [
      { xml: pRtl('المنشأة', { bold: true }), width: 2600, fill: 'FFF8ED' },
      {
        xml: pRtl(
          meta.brand_profile_id === 'CUSTOM'
            ? meta.custom_brand_name || 'علامة مخصصة'
            : `${brand.name} (${brand.nameEn})`
        ),
        width: 7000,
      },
    ],
    [
      { xml: pRtl('الحملة ورابط UTM', { bold: true }), width: 2600, fill: 'FFF8ED' },
      { xml: pRtl(`${campaignName}${utmLink ? `\n${utmLink}` : ''}`), width: 7000 },
    ],
    [
      { xml: pRtl('الشريحة والسوق', { bold: true }), width: 2600, fill: 'FFF8ED' },
      {
        xml: pRtl(
          `${aud ? aud.title : meta.audience_segment} (تقسيم تخطيطي تحريري) | السوق: ${meta.target_market}`
        ),
        width: 7000,
      },
    ],
    [
      { xml: pRtl('الاحتياج والخدمة/المنتج', { bold: true }), width: 2600, fill: 'FFF8ED' },
      {
        xml: pRtl(`الاحتياج: ${meta.customer_need || '—'}\nالخدمة/المنتج: ${meta.service_product || '—'}`),
        width: 7000,
      },
    ],
    [
      { xml: pRtl('الهدف والرسالة والدليل', { bold: true }), width: 2600, fill: 'FFF8ED' },
      {
        xml: pRtl(
          `${goalDef ? goalDef.title : meta.primary_goal}\nالرسالة: ${
            meta.single_message || project.goal || '—'
          }\nالدليل: ${meta.evidence_source || '—'} | CTA: ${meta.cta_action || '—'} | KPI: ${
            meta.kpi_metric || '—'
          }`
        ),
        width: 7000,
      },
    ],
    [
      { xml: pRtl('المسار والمهارات', { bold: true }), width: 2600, fill: 'FFF8ED' },
      {
        xml: pRtl(
          `المصدر: ${project.source_path} | الأنواع: ${(project.output_types || []).join(' + ')}\nالمهارات: ${(
            project.active_skills || []
          ).join(', ')}`
        ),
        width: 7000,
      },
    ],
    [
      { xml: pRtl('المواصفات والأدوات', { bold: true }), width: 2600, fill: 'FFF8ED' },
      {
        xml: pRtl(
          `${project.aspect_ratio || '9:16'} | ${project.resolution || '1080x1920'} | ${
            project.fps || 24
          }fps | ${project.duration_sec || 30}ث | اللهجة: ${project.dialect || '—'}\nالصور: ${
            project.image_platform || '—'
          } | الفيديو: ${project.video_platform || '—'} | المنصات: ${
            (project.target_platforms || []).join('، ') || '—'
          }`
        ),
        width: 7000,
      },
    ],
  ];
  bodyParts.push(buildTable(cardRows));

  // 3. Colors, Lighting & Visual Identity + Embedded Reference Images
  bodyParts.push(pHeading('3. لوحة الألوان والإضاءة ومكتبة مراجع الهوية (C / P / E / V)', 2));
  const hexColors = extractHexColors(meta.color_palette);
  const swatchWidth = Math.floor(9600 / hexColors.length);
  const swatchRow = hexColors.map((hex) => {
    const cleanHex = hex.replace('#', '');
    const isDark =
      cleanHex === '1E1E1E' || cleanHex === '0D0D0D' || cleanHex === '000000' || cleanHex === '0F172A';
    return {
      xml: pRtl(hex, {
        bold: true,
        sizeHalfPt: 18,
        color: isDark ? 'FFFFFF' : cleanHex === 'FFFFFF' ? '1E1E1E' : 'FFFFFF',
        align: 'center',
        ltr: true,
      }),
      width: swatchWidth,
      fill: cleanHex,
    };
  });
  bodyParts.push(
    pRtl(`الألوان المعتمدة: ${meta.color_palette}`, { bold: true }),
    pRtl(`أسلوب الإضاءة واللون: ${meta.lighting_style}`),
    buildTable([swatchRow]),
    pRtl('', { sizeHalfPt: 8 })
  );

  if (identityAssets.length > 0) {
    const idRows: Array<Array<{ xml: string; width: number; fill?: string }>> = [
      [
        { xml: pRtl('الكود والنوع', { bold: true, color: 'FFFFFF' }), width: 1700, fill: '1E1E1E' },
        { xml: pRtl('الثوابت والمسموح بتغييره', { bold: true, color: 'FFFFFF' }), width: 4900, fill: '1E1E1E' },
        { xml: pRtl('الصورة المرجعية', { bold: true, color: 'FFFFFF' }), width: 3000, fill: '1E1E1E' },
      ],
    ];
    for (const a of identityAssets) {
      const emb = a.media_url ? embeddedMap.get(a.media_url) : undefined;
      idRows.push([
        { xml: pRtl(`${a.asset_code}\n${a.name}\n(${a.kind})`, { bold: true }), width: 1700, fill: 'FFF8ED' },
        {
          xml: pRtl(`الثوابت: ${a.fixed_traits || '—'}\nالمسموح: ${a.allowed_changes || '—'}\nالرابط: ${a.media_url || a.external_url || '—'}`),
          width: 4900,
        },
        {
          xml: emb
            ? pDrawing(emb, 150, 150)
            : pRtl('[لم تُرفع صورة بعد]', { sizeHalfPt: 18, color: '6B5848', align: 'center' }),
          width: 3000,
        },
      ]);
    }
    bodyParts.push(buildTable(idRows));
  }

  // 4. Dynamic Updated Rules & Platforms
  if (meta.custom_rules.trim() || meta.custom_platforms.length > 0) {
    bodyParts.push(pHeading('4. التحديثات والقواعد والمنصات المستحدثة (S20)', 2));
    if (meta.custom_rules.trim()) {
      bodyParts.push(pCodeBox('قواعد مستحدثة معتمدة', meta.custom_rules.trim()));
    }
    if (meta.custom_platforms.length > 0) {
      meta.custom_platforms.forEach((p) => {
        bodyParts.push(
          pRtl(`• ${p.name} (${p.kind}) — Start+End: ${p.supportsStartEnd ? 'نعم' : 'لا'} — ${p.notes}`)
        );
      });
    }
  }

  // 5. Full Script & Voiceover
  bodyParts.push(
    pHeading('5. الاسكربت الكامل ونص التعليق الصوتي (S02 + S12)', 2),
    pCodeBox('الاسكربت الكامل', project.script_text || 'لم يُكتب بعد'),
    pCodeBox('نص التعليق الصوتي (Voiceover)', project.voiceover_text || 'غير محدد')
  );

  // 6. Scene-by-Scene Cards + Embedded Keyframe Images + 4 Prompts
  bodyParts.push(pHeading(`6. بطاقات المشاهد التفصيلية بالصور والبرومبتات (${scenes.length})`, 2));

  scenes.forEach((sc, idx) => {
    const sMeta = extractSceneMeta(sc.timing_splits);
    bodyParts.push(
      pHeading(
        `المشهد ${idx + 1}: ${sc.scene_code || `SC0${idx + 1}`} — ${sc.title || 'مشهد'} (${
          sc.duration_sec || 6
        } ثانية)`,
        3
      )
    );

    const scTable: Array<Array<{ xml: string; width: number; fill?: string }>> = [
      [
        { xml: pRtl('الهدف ومراجع الهوية', { bold: true }), width: 2500, fill: 'FFF8ED' },
        {
          xml: pRtl(`${sc.goal || '—'}\nالمراجع: ${(sc.identity_refs || []).join('، ') || '—'}`),
          width: 7100,
        },
      ],
      [
        { xml: pRtl('البداية (START)', { bold: true }), width: 2500, fill: 'FFF8ED' },
        { xml: pRtl(sc.start_state || '—'), width: 7100 },
      ],
      [
        { xml: pRtl('الفعل / الصنعة (S21)', { bold: true }), width: 2500, fill: 'FFF8ED' },
        { xml: pRtl(sc.action_craft || '—'), width: 7100 },
      ],
      [
        { xml: pRtl('النهاية (END)', { bold: true }), width: 2500, fill: 'FFF8ED' },
        { xml: pRtl(sc.end_state || '—'), width: 7100 },
      ],
      [
        { xml: pRtl('الكاميرا والانتقال', { bold: true }), width: 2500, fill: 'FFF8ED' },
        {
          xml: pRtl(
            `الكاميرا: ${sc.camera_motion || '—'}\nالانتقال: ${sMeta.transition_note || SCENE_TRANSITIONS[0]}`
          ),
          width: 7100,
        },
      ],
      [
        { xml: pRtl('الألوان والإضاءة (S11)', { bold: true }), width: 2500, fill: 'FFF8ED' },
        { xml: pRtl(sMeta.color_lighting || meta.color_palette), width: 7100 },
      ],
      [
        { xml: pRtl('النص العربي والصوت', { bold: true }), width: 2500, fill: 'FFF8ED' },
        {
          xml: pRtl(`النص والمؤثرات: ${sc.vfx_arabic_text || '—'}\nالصوت: ${sc.audio_notes || '—'}`),
          width: 7100,
        },
      ],
      [
        { xml: pRtl('الثوابت وشروط القبول', { bold: true }), width: 2500, fill: 'FFF8ED' },
        {
          xml: pRtl(`الثوابت: ${sc.keep_constants || '—'}\nالقبول: ${sc.acceptance_criteria || '—'}`),
          width: 7100,
        },
      ],
    ];
    bodyParts.push(buildTable(scTable), pRtl('', { sizeHalfPt: 8 }));

    // Visual Frames Grid (Base | START | END)
    const baseEmb = sc.base_image_url ? embeddedMap.get(sc.base_image_url) : undefined;
    const startEmb = sc.start_keyframe_url ? embeddedMap.get(sc.start_keyframe_url) : undefined;
    const endEmb = sc.end_keyframe_url ? embeddedMap.get(sc.end_keyframe_url) : undefined;

    const framesGrid: Array<Array<{ xml: string; width: number; fill?: string }>> = [
      [
        { xml: pRtl('1) صورة الأساس (S04)', { bold: true, color: 'FFFFFF', align: 'center' }), width: 3200, fill: '1E1E1E' },
        { xml: pRtl(`2) START (S05 v${sc.start_version || 1})`, { bold: true, color: 'FFFFFF', align: 'center' }), width: 3200, fill: '1E1E1E' },
        { xml: pRtl('3) END Keyframe (S06)', { bold: true, color: 'FFFFFF', align: 'center' }), width: 3200, fill: '1E1E1E' },
      ],
      [
        {
          xml: baseEmb
            ? pDrawing(baseEmb, 165, 220)
            : pRtl(sc.base_image_url ? `الرابط: ${sc.base_image_url}` : '[لم تُرفع صورة أساس بعد]', {
                sizeHalfPt: 17,
                color: '6B5848',
                align: 'center',
              }),
          width: 3200,
        },
        {
          xml: startEmb
            ? pDrawing(startEmb, 165, 220)
            : pRtl(sc.start_keyframe_url ? `الرابط: ${sc.start_keyframe_url}` : '[لم يُرفع فريم البداية بعد]', {
                sizeHalfPt: 17,
                color: '6B5848',
                align: 'center',
              }),
          width: 3200,
        },
        {
          xml: endEmb
            ? pDrawing(endEmb, 165, 220)
            : pRtl(sc.end_keyframe_url ? `الرابط: ${sc.end_keyframe_url}` : '[لم يُرفع فريم النهاية بعد]', {
                sizeHalfPt: 17,
                color: '6B5848',
                align: 'center',
              }),
          width: 3200,
        },
      ],
    ];
    bodyParts.push(buildTable(framesGrid), pRtl('', { sizeHalfPt: 8 }));

    if (sc.video_clip_url || sc.external_video_url || sc.voiceover_url) {
      bodyParts.push(
        pRtl(
          `روابط المخرجات: Video=${sc.video_clip_url || sc.external_video_url || '—'} | Audio=${
            sc.voiceover_url || '—'
          }`,
          { sizeHalfPt: 18, color: '075985' }
        )
      );
    }

    bodyParts.push(
      pCodeBox(
        'برومبت صورة الأساس (T03)',
        sc.prompt_base_image || buildBaseImagePrompt(sc, project, identityAssets)
      ),
      pCodeBox(
        'برومبت زوج الفريمات START → END (T04)',
        sc.prompt_start_end || buildStartEndPrompt(sc, project, identityAssets)
      ),
      pCodeBox(
        'برومبت الحركة والتحريك (T05 — S08)',
        sc.prompt_motion || buildMotionPrompt(sc, project, identityAssets)
      ),
      pCodeBox(
        'برومبت المونتاج والمؤثرات العربية (T06 — S09/S10/S11)',
        sMeta.prompt_editing_t06 || buildEditingVfxPrompt(sc, project, identityAssets)
      )
    );
  });

  // 7. Gates & Acceptance Checklist
  bodyParts.push(pHeading('7. بوابات الجودة (G00–G07) وقائمة القبول النهائي (T10 — 16 بنداً)', 2));
  const gateRows: Array<Array<{ xml: string; width: number; fill?: string }>> = [
    [
      { xml: pRtl('البوابة', { bold: true, color: 'FFFFFF' }), width: 2400, fill: '1E1E1E' },
      { xml: pRtl('الحالة', { bold: true, color: 'FFFFFF' }), width: 1600, fill: '1E1E1E' },
      { xml: pRtl('الوصف', { bold: true, color: 'FFFFFF' }), width: 5600, fill: '1E1E1E' },
    ],
    ...QUALITY_GATES.map((g) => {
      const st = project.gates_state?.[g.id] || 'pending';
      return [
        { xml: pRtl(`${g.id} — ${g.title}`, { bold: true }), width: 2400, fill: 'FFF8ED' },
        { xml: pRtl(st, { bold: true, align: 'center', ltr: true }), width: 1600 },
        { xml: pRtl(g.description), width: 5600 },
      ];
    }),
  ];
  bodyParts.push(buildTable(gateRows), pRtl('', { sizeHalfPt: 8 }));

  ACCEPTANCE_ITEMS.forEach((it) => {
    const st = project.acceptance_checklist?.[it.id] || 'needs_fix';
    const mark = st === 'passed' ? '[✓]' : st === 'na' ? '[N/A]' : '[ ]';
    bodyParts.push(pRtl(`${mark} ${it.label} (${st})`, { sizeHalfPt: 20, spaceAfter: 30 }));
  });

  // Package OpenXML parts via JSZip
  const zip = new JSZip();

  const mediaTypes = [
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>',
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>',
  ];

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Default Extension="jpg" ContentType="image/jpeg"/>
  <Default Extension="jpeg" ContentType="image/jpeg"/>
  ${mediaTypes.join('\n  ')}
</Types>`
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  );

  const relsEntries = [
    `<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
    ...Array.from(embeddedMap.values()).map(
      (img) =>
        `<Relationship Id="${img.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${img.fileName}"/>`
    ),
  ];

  zip.file(
    'word/_rels/document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${relsEntries.join('\n  ')}
</Relationships>`
  );

  zip.file(
    'word/styles.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="Cairo" w:hAnsi="Cairo" w:cs="Cairo"/>
        <w:sz w:val="22"/>
        <w:szCs w:val="22"/>
        <w:lang w:val="ar-SA" w:bidi="ar-SA"/>
      </w:rPr>
    </w:rPrDefault>
    <w:pPrDefault>
      <w:pPr>
        <w:bidi/>
      </w:pPr>
    </w:pPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:pPr><w:bidi/></w:pPr>
  </w:style>
</w:styles>`
  );

  for (const img of embeddedMap.values()) {
    zip.file(`word/media/${img.fileName}`, img.bytes);
  }

  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
  xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
  xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
  xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
  <w:body>
    ${bodyParts.join('\n    ')}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="850" w:right="850" w:bottom="850" w:left="850" w:header="450" w:footer="450" w:gutter="0"/>
      <w:bidi/>
    </w:sectPr>
  </w:body>
</w:document>`
  );

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
