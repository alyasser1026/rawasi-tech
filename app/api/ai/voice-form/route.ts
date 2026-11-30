import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { checkIpRateLimit } from '@/lib/api-rate-limit';

export const runtime = 'nodejs';

const MAX_AUDIO_BYTES = 10 * 1024 * 1024;

function isAllowedVoiceProfile(profile: any): boolean {
  if (!profile || profile.is_active === false) return false;
  if (profile.is_admin === true || profile.role === 'admin' || profile.role === 'super_admin') return true;
  if (profile.linked_partner_id && profile.role !== 'client') return true;
  const perms = profile.permissions || {};
  return Object.keys(perms).some((key) => {
    if (key === 'profile' || key === 'default_page') return false;
    const entry = perms[key];
    return Array.isArray(entry)
      ? entry.includes('view')
      : Boolean(entry && typeof entry === 'object' && entry.view === true);
  });
}

const MODAL_SCHEMAS: Record<string, string> = {
  labor_log: `
    - worker_name: اسم العامل أو المهنة (مثال: عمال محارة، أحمد محمود، نجار مسلح)
    - number_of_workers: عدد العمال (افتراضي 1)
    - site_ref: اسم الموقع أو رقم الفيلا (مثال: فيلا 105، عمارة 12)
    - work_item: بند الأعمال (مثال: بياض محارة، مباني، خرسانة مسلحة، عزل)
    - daily_wage: الأجر اليومي للعامل كعدد (مثال: 150)
    - tareeha: الطريحة المستهدفة كعدد (مثال: 25)
    - productivity: الإنتاجية المحققة فعلياً كعدد (مثال: 20)
    - unit: وحدة القياس (مثال: م2، م3، متر طولي، مقطوعية)
    - notes: أي ملاحظات إضافية
  `,
  expense: `
    - amount: المبلغ الإجمالي كعدد (مثال: 450)
    - description: بيان أو وصف المصروف (مثال: شراء بنزين ونثريات موقع)
    - main_category: التصنيف الرئيسي (مثال: خامات، نقل ومشالات، بوفيه ونثريات، وقود)
    - site_ref: اسم الموقع أو رقم الفيلا (مثال: فيلا 102)
    - sub_contractor: اسم المورد أو مقاول الباطن إن وجد
    - payment_method: طريقة الدفع (آجل، نقدي، عهدة)
    - notes: ملاحظات
  `,
  violation: `
    - site_name: اسم الموقع أو الفيلا (مثال: فيلا 204)
    - emp_name: اسم الشخص أو المقاول المخالف
    - violation_type: نوع المخالفة (غرامة، إنذار سلامة، مخالفة مواصفات)
    - amount: قيمة الغرامة كعدد (مثال: 300)
    - reason: سبب وتفاصيل المخالفة (مثال: عدم نظافة الموقع وإلقاء مخلفات)
  `,
  job_order: `
    - project_name: اسم المشروع أو الفيلا
    - contractor_name: اسم مقاول الباطن
    - work_item: اسم بند الشغل
    - assigned_qty: الكمية المسندة كعدد
    - unit_price: سعر الوحدة كعدد
    - notes: شروط أو ملاحظات
  `,
  material_issue: `
    - project_name: اسم الفيلا أو المشروع
    - item_name: اسم الصنف أو الخامة (مثال: أسمنت بورتلاندي، حديد 14، رمل)
    - quantity: الكمية المصروفة كعدد
    - unit: الوحدة (شيكارة، طن، متر مكعب)
    - work_item: البند الذي صُرفت له الخامة
  `,
  purchase_order: `
    - supplier_name: اسم المورد
    - item_name: اسم الصنف
    - quantity: الكمية كعدد
    - unit_price: سعر الوحدة كعدد
    - notes: شروط التوريد
  `,
  payment_voucher: `
    - beneficiary_name: اسم المستفيد (مورد، مقاول، موظف)
    - amount: المبلغ المنصرف كعدد
    - payment_method: نقدي أو تحويل بنكي أو شيك
    - notes: بيان الصرف
  `,
  receipt_voucher: `
    - client_name: اسم العميل أو المسدد
    - amount: المبلغ المحصل كعدد
    - payment_method: نقدي أو تحويل بنكي
    - notes: بيان القبض ورقم الدفعة
  `,
};

export async function POST(req: Request) {
  try {
    const rate = await checkIpRateLimit(req, 'voice-form', 15, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { ok: false, error: 'تم تجاوز الحد المسموح من الطلبات الصوتية، انتظر دقيقة.' },
        { status: 429 }
      );
    }

    const authHeader = req.headers.get('authorization')?.trim() || '';
    const token = authHeader.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
    if (!token) {
      return NextResponse.json(
        { ok: false, error: 'يلزم تسجيل الدخول لاستخدام الإدخال الصوتي.' },
        { status: 401 }
      );
    }

    const sbUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '').trim();
    const sbAnon = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '').trim();
    if (!sbUrl || !sbAnon) {
      return NextResponse.json(
        { ok: false, error: 'خدمة التحقق من الجلسة غير مهيأة.' },
        { status: 503 }
      );
    }

    const sb = createClient(sbUrl, sbAnon, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const {
      data: { user },
      error: authErr,
    } = await sb.auth.getUser(token);
    if (authErr || !user) {
      return NextResponse.json(
        { ok: false, error: 'جلسة الدخول غير صالحة أو منتهية.' },
        { status: 401 }
      );
    }

    const { data: profile, error: profErr } = await sb
      .from('profiles')
      .select('role, is_admin, is_active, linked_partner_id, permissions')
      .eq('id', user.id)
      .maybeSingle();

    if (profErr || !isAllowedVoiceProfile(profile)) {
      return NextResponse.json(
        { ok: false, error: 'غير مصرح لك باستخدام خدمة الإدخال الصوتي.' },
        { status: 403 }
      );
    }

    const groqKey = process.env.GROQ_API_KEY?.trim();
    const geminiKey = process.env.GEMINI_API_KEY?.trim();

    if (!groqKey) {
      return NextResponse.json(
        { ok: false, error: 'مفتاح GROQ_API_KEY غير مضاف في متغيرات البيئة' },
        { status: 503 }
      );
    }

    const formData = await req.formData();
    const audioFile = formData.get('audio') as Blob | null;
    const modalType = (formData.get('modal_type') as string) || 'labor_log';

    if (!audioFile) {
      return NextResponse.json({ ok: false, error: 'لم يتم استلام أي ملف صوتي' }, { status: 400 });
    }
    if (audioFile.size > MAX_AUDIO_BYTES) {
      return NextResponse.json({ ok: false, error: 'حجم الملف الصوتي يتجاوز 10 ميجابايت.' }, { status: 413 });
    }

    // Step 1: Transcribe Audio using Groq Whisper Large V3 Turbo (Ultra Fast ~200ms)
    const whisperFormData = new FormData();
    whisperFormData.append('file', audioFile, 'recording.webm');
    whisperFormData.append('model', 'whisper-large-v3-turbo');
    whisperFormData.append('language', 'ar');

    const groqRes = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${groqKey}`,
      },
      body: whisperFormData,
    });

    const groqJson = await groqRes.json();
    if (!groqRes.ok || !groqJson?.text) {
      console.error('Groq Whisper error:', groqJson);
      return NextResponse.json(
        { ok: false, error: groqJson?.error?.message || 'فشل تحويل الصوت إلى نص عبر Whisper' },
        { status: 500 }
      );
    }

    const transcript = groqJson.text.trim();
    if (!transcript) {
      return NextResponse.json({ ok: false, error: 'لم يتم التعرف على أي كلمات في التسجيل الصوتي' }, { status: 400 });
    }

    // Step 2: Extract Structured Fields using Gemini (or ALLaM) with JSON schema
    const schemaRules = MODAL_SCHEMAS[modalType] || MODAL_SCHEMAS.labor_log;
    const extractionPrompt = `
أنت خبير إدخال بيانات متقدم لمنظومة فاي تك (PHI TECH) للمقاولات والمشاريع وإدارة المواقع.
المستخدم تحدث بالأمر الصوتي التالي من موقع العمل (بالعامية المصرية / الخليجية):
"${transcript}"

المطلوب:
استخرج البيانات بدقة من الكلام المنطوق وضعها داخل كائن JSON يطابق الحقول التالية للشاشة (${modalType}):
${schemaRules}

قواعد فهم اللهجات والأرقام ومصطلحات الموقع:
1. تحويل الأرقام المنطوقة إلى أرقام عددية بدقة:
   - "مية" / "ميه" = 100، "مية وخمسة" = 105، "ميتين" = 200، "ميتين وأربعة" = 204
   - "تلتمية" = 300، "ربعمية" = 400، "خمسمية" = 500، "ستمية" = 600، "سبعمية" = 700، "سبعمية وخمسين" = 750
   - "تمنمية" = 800، "تسعمية" = 900، "ألف" = 1000، "ألف ونص" = 1500، "ألفين" = 2000، "ألفين وسبعمية" = 2700
   - "نص يوم" / "نص يومية" = 0.5، "ربع يوم" = 0.25، "يوم كامل" = 1، "يوم ونص" = 1.5، "يومين" = 2
2. فهم مصطلحات الورش والمقاولات:
   - "شيكارة" = وحدة قياس عبوة أسمنت أو جبس 50 كجم.
   - "نقلة" = حمولة عربية نقل (متر مكعب م3).
   - "نفر" / "أنفار" = عامل / عمال.
   - "طريحة" = المستهدف اليومي للإنتاجية (tareeha).
   - "قصر / عجز في الطريحة" = الإنتاجية الفعلية أقل من الطريحة.
   - "سلفة" = سلفة نقدية على الحساب.
   - "عهدة فلان" = الدفع من عهدة المهندس المذكور.
3. استنتج اسم المشروع والفيلا والبند بذكاء من السياق (مثال: "فيلا ميه وخمسه" -> "105" أو "فيلا 105").
4. أعد كائن JSON صالح فقط دون أي شروحات خارجية أو كتل markdown.
`;

    let parsedFields: Record<string, any> = {};

    if (geminiKey) {
      const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${geminiKey}`;
      const geminiRes = await fetch(geminiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: extractionPrompt }] }],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json',
          },
        }),
      });

      const geminiJson = await geminiRes.json();
      const rawJson = geminiJson.candidates?.[0]?.content?.parts?.[0]?.text;
      if (rawJson) {
        try {
          parsedFields = JSON.parse(rawJson);
        } catch {}
      }
    }

    // Fallback parser if Gemini was not available or JSON parse failed
    if (Object.keys(parsedFields).length === 0) {
      parsedFields = { transcript, raw_speech: transcript };
    }

    return NextResponse.json({
      ok: true,
      transcript,
      modal_type: modalType,
      fields: parsedFields,
    });
  } catch (err: any) {
    console.error('Error in voice-form API:', err);
    return NextResponse.json({ ok: false, error: err?.message || 'خطأ داخلي في الخادم' }, { status: 500 });
  }
}
