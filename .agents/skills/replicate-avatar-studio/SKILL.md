---
name: replicate-avatar-studio
description: تدريب وتشغيل أفاتار فاي تك على Replicate (Flux Dev LoRA + Flux Kontext Pro + Flux 1.1 Pro + Kling v2.1) لإنتاج صور وفريمات START/END وفيديوهات 1080p متماسكة الهوية ومطابقة لدليل MEDIA PRODUCTION MASTER — AR v1.1.
---

# Replicate Avatar & High-Craft Media Skill (PHI TECH)

تُستخدم هذه المهارة عندما يطلب المستخدم:
- تدريب أفاتار مخصص على حساب **`phitech`** في Replicate (`ostris/flux-dev-lora-trainer`).
- توليد صور احترافية للأفاتار في مشاهد المقاولات والتشطيبات والسمارت هوم أو مسلسل فاي الصغير مع تثبيت الهوية.
- إنشاء فريم النهاية **`END`** مطابق 100% لفريم البداية **`START`** عبر `black-forest-labs/flux-kontext-pro`.
- تحويل زوج الفريمات `START → END` إلى فيديو **`1080p 24fps`** عبر `kwaivgi/kling-v2.1`.

## قواعد الأمان والتكلفة الإلزامية
1. المفتاح محفوظ حصراً في `.env.local` باسم `REPLICATE_API_TOKEN` — يقرأه `scripts/replicate-cli.mjs` تلقائياً.
2. **ممنوع** طباعة أو قراءة أو نسخ التوكن (`r8_...`) في أي أمر أو رد أو كود.
3. **قاعدة التكلفة الملزمة:** ممنوع تشغيل أي أمر Replicate مدفوع قبل إبلاغ المستخدم بالتكلفة التقديرية الدقيقة والحصول على موافقته الصريحة أولاً.

## أوامر التشغيل المباشرة عبر `scripts/replicate-cli.mjs`

1. **فحص حالة الحساب والتدريبات الحية:**
   ```bash
   node scripts/replicate-cli.mjs status
   ```

2. **تدريب أفاتار جديد من مجلد صور (10–25 صورة) أو ملف `.zip`:**
   ```bash
   node scripts/replicate-cli.mjs train --input output/avatar-photos --name phiman-avatar --trigger PHIMAN_AVATAR --steps 1000 --rank 32
   ```
   - أفضل إعدادات لتفاصيل الوجه والخوذة والملابس: `steps=1000–1400`, `lora_rank=32`, تباين في الزوايا (Close-up, Half-body, Full-body) وفي الإضاءة بدون فلاتر ثقيلة أو نصوص فوق الوجه.

3. **جلب أحدث `version` لموديل مدرّب لربطه في المكتبة:**
   ```bash
   node scripts/replicate-cli.mjs link-info --model phitech/phiman-avatar
   ```

4. **توليد صورة أساس أو `START Keyframe` بجودة سينمائية:**
   ```bash
   node scripts/replicate-cli.mjs generate --model phitech/phiman-avatar:<VERSION_ID> --trigger PHIMAN_AVATAR --aspect 9:16 --out output/sc01_start.png --prompt "PHIMAN_AVATAR standing inside a sunlit Riyadh villa interior under finishing, wearing charcoal #1E1E1E jacket with subtle #FF6800 orange accents, holding a wide steel putty knife cleanly with both hands, 35mm documentary photography, natural window daylight, sharp concrete plaster texture, zero glossy plastic skin"
   ```

5. **توليد `END Keyframe` من `START` مع الحفاظ على الوجه والمكان والأداة 100%:**
   ```bash
   node scripts/replicate-cli.mjs kontext --image output/sc01_start.png --aspect 9:16 --out output/sc01_end.png --prompt "Keep the exact same character, helmet, clothing, lighting, and room geometry from the input image. Show the same wide steel putty knife smoothly completing a clean downward plaster stroke across the wall at a steady angle, leaving an even smooth putty layer with slight fresh sheen."
   ```

6. **تحويل زوج الفريمات إلى فيديو 1080p 24fps:**
   ```bash
   node scripts/replicate-cli.mjs video --start output/sc01_start.png --end output/sc01_end.png --duration 5 --out output/sc01_clip.mp4 --prompt "Smooth steady camera, realistic natural hand movement gliding the putty knife evenly across the wall from start frame to end frame without warping tools or changing face geometry."
   ```

## المرجع الرسمي المعتمد لشخصية فاي مان (`C01 v3` — Phi Man)
- **الأوضاع الأربعة المعتمدة (`4 Modes`):**
  1. **وضع التقديم (`M1_PRESENTATION`):** وش واضح، إضاءة هادية، وحركات إيد طبيعية لشرح خدمات الشركة *(بانتظار شيتاته المخصصة)*.
  2. **وضع الموقع (`M2_SITE`):** أدوات فحص، مخططات، وتجهيزات تتغير حسب المهمة *(بانتظار شيتاته المخصصة)*.
  3. **وضع البطل (`M3_HERO`):** إضاءة أقوى ودرع حماية مستوحى من شعار فاي تك، للقطات الإعلانية *(بانتظار شيتاته المخصصة)*.
  4. **وضع الهياج (`M4_RAGE` — مكتمل بالكامل):** المجلد الكامل `docs/characters/super-phi/` (**اللوحات الـ 8 كلها من `01` إلى `08`**) يمثّل وضع الهياج بالكامل!
- **ملفات وضع الهياج (`M4_RAGE`) المحفوظة في `docs/characters/super-phi/`:**
  - `01-hero-front.jpg` — البورتريه الأمامي (وضع الهياج — المرجع الأساسي المرفوع لـ Supabase/Telegram).
  - `02-hero-front-equipped.jpg` — البورتريه الأمامي بالمطرقة ودرع الطاقة.
  - `03-turnaround-0-45-90-135.jpg` — دوران 4 زوايا (`0° / 45° / 90° / 135°`).
  - `04-turnaround-0-45-90-135-equipped.jpg` — دوران 4 زوايا بالمطرقة ودرع الطاقة.
  - `05-poses-engineering-01-06.jpg` — 6 وضعيات تفاعل وهندسة (`01–06`).
  - `06-poses-action-mobility-01-06.jpg` — 6 وضعيات حركة وتنقل (`01–06`).
  - `07-scooter-turnaround-phitech-logo.jpg` — دوران 4 زوايا على سكوتر فاي تك الرسمي (`0° / 45° / 90° / 135°`).
  - `08-mode4-rage-overdrive.jpg` — بوستر الذروة النارية لوضع الهياج.
- **الصفات الثابتة الإلزامية (`fixed_traits`):**
  - بطل 3D رياضي متوازن النسب بجودة Pixar، خوذة فحمية انسيابية مضلعة (`#1E1E1E`) بشريط V برتقالي متوهج (`#FF6800`) وسماعات جانبية دائرية بحلقات مضيئة.
  - **الوجه:** فحمي داكن أملس (`#141414`) بعيون عسلية دافئة معبّرة وابتسامة برتقالية خفيفة ودودة (**ممنوع** وجود بشرة بشرية).
  - **البدلة:** درع أسود فحمي مطفي (`#1E1E1E`) بأكتاف مدرّعة بحواف برتقالية وشعار **`Φ`** برتقالي متوهج على الصدر وخطوط إضاءة نظيفة على الصدر والساعدين والفخذين والساقين وواقيات ركبة وبوت سلامة أسود بلمسات برتقالية.
  - **الحزام والعباءة:** حزام تكتيكي داكن يحمل **مسطرينَي محارة فضيين بمقبض برتقالي** متماثلين على الجانبين + عباءة سوبر هيرو برتقالية صلبة (`#FF6800`).
  - **المعدات التوقيعية المسموح بها:** مطرقة `Φ` المعدنية الثقيلة ذات الأطراف المضيئة في اليد اليمنى، درع الطاقة السداسي الشفاف بعمودَي الترس الهندسيين في اليد اليسرى، تابلت هندسي، ميزان مياه، شنطة عدة فاي تك، وسكوتر فاي تك الرسمي.

## قواعد رفع الجودة والاتساق البصري
- ابدأ البرومبت دائماً بكلمة التفعيل `trigger_word` عند استخدام موديل `LoRA` مدرّب.
- استخدم لغة وصف دقيقة بالإنجليزية لثبات تفاصيل `Phi Man v3` (`Pixar-grade athletic 3D superhero mascot`, `aerodynamic ribbed dark charcoal #1E1E1E helmet with glowing orange V-chevron`, `smooth charcoal #141414 face with warm amber eyes and subtle orange smile`, `matte charcoal armor suit with glowing #FF6800 Phi chest emblem`, `two silver masonry trowels with orange handles on utility belt`, `solid vibrant orange superhero cape`).
- لا تخلط مرجع `فاي مان` (`C01 v3`) مع `فاي الصغير` (`C02`)؛ التزم برمز المرجع الواحد في اللقطة.
