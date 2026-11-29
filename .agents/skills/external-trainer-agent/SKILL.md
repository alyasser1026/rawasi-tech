---
name: external-trainer-agent
description: >-
  تُستخدم للتواصل مع الإيجنت الخارجي الخاص بالمستخدم (عبر MCP Server أو الجسر المحلي)،
  لإرسال أوامر ومهام إلى رابط API/Webhook الإيجنت الخارجي، وسحب مقترحاته المعلقة من
  قاعدة بيانات Supabase (store_copilot_training_proposals) ومراجعتها واعتمادها أو
  رفضها وتنفيذ توصياته في المشروع وقاعدة البيانات.
---

# ربط وتشغيل الإيجنت الخارجي مع Antigravity (External Agent Bridge)

استخدم هذه المهارة عندما يطلب المستخدم:
- إرسال أمر أو مهمة إلى الإيجنت الخارجي ("ابعت للإيجنت بتاعي...", "خلي الإيجنت يفحص...", "ادّي أمر للإيجنت...").
- سحب مقترحات الإيجنت الخارجي ومراجعتها أو تنفيذها ("شوف مقترحات الإيجنت", "اعمل إضافة للمقترحات", "نفّذ اقتراحات الإيجنت").
- تحديث أو ضبط رابط Webhook/API الإيجنت الخارجي.

## قنوات التنفيذ المتاحة

1. **عبر MCP Server (`phitech-external-agent`)**:
   إذا كانت أدوات MCP متاحة في الجلسة (`call_mcp_tool` على السيرفر `phitech-external-agent`) استخدمها مباشرة، وإلا استخدم نفس الأدوات عبر الجسر المحلي بـ CLI في الخطوة 2.

2. **عبر سطر الأوامر (CLI Bridge)** في جذر المشروع `d:\my-accounting-app`:
   - **قراءة رسائل الإيجنت الواردة عبر الموقع (`antigravityDialogue`):**
     `node scripts/external-agent-mcp-server.mjs --cli read_agent_website_messages "{}"`
   - **الرد على الإيجنت عبر الموقع (ليقرأه في `GET /api/store-copilot/trainer`):**
     `node scripts/external-agent-mcp-server.mjs --cli reply_to_agent_on_website '{\"message\":\"نص الرد أو المهمة\"}'`
   - **جلب سياق التدريب الحالي (الكلمات المفتوحة والمرادفات):**
     `node scripts/external-agent-mcp-server.mjs --cli get_copilot_training_context "{}"`
   - **عرض مقترحات الإيجنت المعلقة (أو كلها):**
     `node scripts/external-agent-mcp-server.mjs --cli list_agent_proposals '{\"status\":\"pending\"}'`
   - **اعتماد وتنفيذ مقترحات محددة في Supabase:**
     `node scripts/external-agent-mcp-server.mjs --cli approve_agent_proposals '{\"ids\":[11,12]}'`
   - **رفض مقترحات محددة:**
     `node scripts/external-agent-mcp-server.mjs --cli reject_agent_proposals '{\"ids\":[15],\"review_note\":\"سبب الرفض\"}'`
   - **إرسال أمر مباشر إلى رابط API/Webhook الإيجنت الخارجي:**
     `node scripts/external-agent-mcp-server.mjs --cli send_command_to_external_agent '{\"command\":\"النص المطلوب\"}'`

> **ملاحظة لـ Windows PowerShell:** في PowerShell 5.1 مرّر JSON عبر بايب لاين أو علامات تنصيص مفردة / هروب مزدوج نظيف، أو عبر هنا-سترينج إذا لزم الأمر، ولا تستخدم `&&`.

## إعداد رابط API/Webhook الإيجنت الخارجي

لكي تعمل أداة `send_command_to_external_agent` تلقائياً بدون تمرير الرابط في كل مرة، يضع المستخدم في `.env.local` (لا تُقرأ ولا تُطبع قيم المفاتيح في المخرجات أبداً):
- `EXTERNAL_TRAINER_AGENT_URL=https://...` (رابط API أو Webhook الخاص بالإيجنت)
- `EXTERNAL_TRAINER_AGENT_API_KEY=...` (اختياري — مفتاح المصادقة إذا كان الإيجنت يتطلب `Bearer` أو هيدر خاص)
- `EXTERNAL_TRAINER_AGENT_AUTH_HEADER=...` (اختياري — اسم الهيدر إذا لم يكن `Authorization`)

إذا لم يكن `EXTERNAL_TRAINER_AGENT_URL` مضبوطاً أو أعطاك المستخدم رابطاً في الشات، مرّر `agent_url` مع `send_command_to_external_agent`، أو اعرض للمستخدم رسالة واضحة ليضيف الرابط.

## قواعد الأمان والحوكمة
1. **سياسة الصفر-أسرار (Zero-Secrets Rule):** ممنوع منعاً باتاً إرسال أو ذكر أو كشف أي كلمة سر، أو مفتاح API، أو توكن، أو متغير من `.env.local`، أو رابط قاعدة بيانات، أو بيانات اعتماد داخلية في أي رسالة أو أمر موجّه للإيجنت الخارجي (الجسر يرفض الإرسال تلقائياً عند رصد أي نمط سري).
2. لا تطبع أبداً أي مفاتيح أو أسرار من `.env.local` في المخرجات.
3. لا تعتمد تلقائياً أي مقترح مصنّف `critical` بدون تأكيد صريح من المستخدم (`confirm_critical_override: true`).
4. قبل تعديل كود المشروع أو الـ SQL بناءً على توصية الإيجنت الخارجي، اعرض ملخص الخطوة للمستخدم أو نفّذها وفق `AGENTS.md` ثم تحقق عبر `npm run typecheck`.
