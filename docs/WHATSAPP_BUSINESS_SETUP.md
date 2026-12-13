# إعداد واتساب بيزنس API — الخطوات الكاملة (WhatsApp Cloud API)

> هذا الدليل يربط لوحة **«واتساب بيزنس (الرسمي)»** داخل النظام بحسابك الرسمي لدى Meta.
> الإرسال والاستقبال يعتمدان عليه — وزر **واتساب ويب** يبقى احتياطياً مجانياً.

---

## قبل أن تبدأ — 3 أشياء

1. **حساب فيسبوك شخصي** لإنشاء حساب الأعمال (Meta for Business).
2. **رقم هاتف** — ⚠️ **تحذير مهم**: الرقم المرتبط بـ Cloud API **لا يمكن استخدامه مع واتساب العادي** (تطبيق الهاتف) في نفس الوقت.
   - لو عايز تحافظ على رقمك الشخصي شغّال: استخدم **رقم جديد** مخصص للشركة.
   - أو انقل رقم الشركة (اللي حالياً على واتساب العادي) — بعد النقل التطبيق القديم يفقد الرقم.
3. **رابط عام HTTPS للسيرفر** — مطلوب **لاستقبال الرسائل الواردة فقط**. الإرسال يشتغل من غيره.
   - لو النظام شغّال على جهاز محلي: استخدم نفقاً مثل `cloudflared` أو `ngrok` وخذ الرابط العام.

---

## الخطوات

### 1) حساب الأعمال (Meta Business)
1. افتح [business.facebook.com](https://business.facebook.com) → **أنشئ حساب أعمال**.
2. أدخل بيانات الشركة (الاسم، نوع النشاط، الموقع).
3. أكمل **التحقق منBusiness** (سجل تجاري أو فاتورة) — قد يستغرق أيام، وهو شرط لبعض الميزات.

### 2) تطبيق المطوّر + منتج واتساب
1. افتح [developers.facebook.com](https://developers.facebook.com) → **My Apps** → **Create App**.
2. اختر نوع **Business** → اسم التطبيق → **Create App**.
3. من لوحة التطبيق → **Add products** → أضف **WhatsApp** → **Set up**.

### 3) رقم الهاتف + البيانات الأساسية
1. من قسم **WhatsApp → API Setup**:
   - أدخل رقم الهاتف → ستصلك رسالة **رمز تحقق من 6 أرقام** → أدخله.
   - انسخ من الواجهة:
     - **Phone Number ID** ← (الحقل الأول في لوحة النظام)
     - **Temporary Access Token** (صالح 24 ساعة — نستخدمه مؤقتاً في الخطوة 4).

### 4) Token دائم (إلا انتهت صلاحيته بعد 24 ساعة)
1. من التطبيق → **Settings → Advanced → System Users** → **Add** (اسم随意، صلاحيات **Admin**).
2. **Add Assets** → نوع **App** و **WhatsApp Business Account** → صلاحيات **Manage** → **Save Changes**.
3. من حساب الـ System User → **Generate New Token** → اختر التطبيق → صلاحيات **whatsapp_business_messaging** و **whatsapp_business_management** → **Generate**.
4. انسخ التوكن وضعه في حقل **Access Token**.

### 5) Webhook (ل استقبال الرسائل الواردة)
1. من قسم **WhatsApp → Configuration → Webhook** → **Edit**:
   - **Callback URL**: `https://<دومين-السيرفر>/api/wa-business/webhook`
   - **Verify token**: اختر نصاً سرياً بسيطاً (مثل `optech-wa-2026`) وضعه **بنفسه** في حقل **Webhook Verify Token** داخل النظام.
   - **Subscribe to fields**: ضع علامة على **messages** فقط → **Save**.
2. لو الرابط محلي: اربط النفق أولاً — **عبر بروكسي الـwebhook فقط، ليس على المنفذ 3000 مباشرة**، حتى لا تُكشف صفحة دخول النظام وباقي الـAPIs للإنترنت:
   ```bash
   # 1) بروكسي لا يمرّر إلا /api/wa-business/webhook (وأي مسار آخر = 404)
   node server/webhook-proxy.js          # يستمع على 127.0.0.1:3001 → 127.0.0.1:3000
   # 2) النفق العام على البروكسي (مجاني، بدون حساب Cloudflare)
   cloudflared tunnel --url http://127.0.0.1:3001 --no-autoupdate
   ```
   خذ رابط `https://….trycloudflare.com` من مخرجات النفق وضعه في **Callback URL** بهذا الشكل: `https://….trycloudflare.com/api/wa-business/webhook`.
   - للتأكد قبل الربط: افتح `https://….trycloudflare.com/api/wa-business/webhook?hub.mode=subscribe&hub.verify_token=<نفس الـVerify token>&hub.challenge=123` — يجب أن يرجع `123`، وأي مسار آخر يرجع 404.
   - **تنبيه**: النفق السريع (quick tunnel) يغيّر الرابط مع كل إعادة تشغيل — حدّث الـCallback URL في Meta كل مرة. الرابط الثابت يحتاج Named Tunnel + حساب Cloudflare ودومين. والعمليان (البروكسي + النفق) يحتاجان إعادة تشغيل بعد إعادة إقلاع الجهاز (أو ثبّتهما كخدمتين دائمتين كما يلي).

#### التشغيل الدائم (launchd) — مثبّت على هذا الجهاز
خدمتان تبدآن مع تسجيل الدخول وتُعادان تلقائياً لو وقعتا، مثل `com.optech.erp`:
- `com.optech.wa-webhook-proxy` → `node server/webhook-proxy.js` (المنفذ 3001)
- `com.optech.wa-cloudflared` → `cloudflared tunnel --url http://127.0.0.1:3001 --no-autoupdate`

القوالب في `scripts/launchd/` وتُنسخ إلى `~/Library/LaunchAgents/` ثم:
```bash
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.optech.wa-webhook-proxy.plist
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.optech.wa-cloudflared.plist
```
- **اللوجات**: البروكسي في `logs/wa-webhook-proxy-stdout.log` و`-stderr.log` (داخل المشروع)، والنفق في `~/Library/Logs/optech/cloudflared.log` — **خارج مجلد Downloads عمداً**: macOS (TCC) يمنع binary الـ`cloudflared` من فتح ملفات في Downloads، فيفشل launchd بـ`EX_CONFIG 78` مع `Unable to open stdout path … Operation not permitted`. (الـ`node` مسموح له هناك بفضل خدمة الـERP.)
- **الرابط العام الحالي** (يتغيّر مع كل إعادة تشغيل للنفق): `scripts/wa-tunnel-url.sh` — يطبع الـCallback URL الجاهز للصق في Meta.
- إعادة التشغيل: `launchctl kickstart -k gui/$(id -u)/com.optech.wa-cloudflared` (والبروكسي بنفس الاسم) — **بعدها حدّث الـCallback URL في Meta**.
- الإيقاف: `launchctl bootout gui/$(id -u)/com.optech.wa-cloudflared`. ولو لزم إعادة تحميل بعد فشل: `bootout` ثم `bootstrap` من جديد (launchd يحتفظ بحالة الفشل للـlabel).

### 6) App Secret + Business Account ID
1. **Settings → Basic** → انسخ **App Secret** (الحقل الرابع في النظام).
2. **Business Account ID (WABA)**: يظهر في قسم WhatsApp → Overview، أو من [business.facebook.com/settings](https://business.facebook.com/settings) → حساب واتساب.

### 7) الربط داخل النظام
1. افتح قسم **WhatsApp** → في بطاقة **واتساب بيزنس (الرسمي)** ادخل الحقول الخمسة:
   - Phone Number ID · Access Token · Webhook Verify Token · App Secret · Business Account ID (WABA)
2. اضغط **حفظ وربط** → يجب أن تتغير الحالة إلى **متصل** (رقم الهاتف يظهر بجانبها).
3. اضغط **مزامنة القوالب** لجلب القوالب المعتمدة.

### 8) قوالب الرسائل (شرط الإرسال الأولي)
- **داخل نافذة الـ24 ساعة** (العميل راسلنا في آخر 24 ساعة): إرسال **نص حر** يعمل مباشرة من اللوحة.
- **خارج الـ24 ساعة** (مثل إرسال فاتورة أول مرة): Meta **ترفض النص الحر** (خطأ 131047) — لازم **قالب معتمد**:
  1. من WhatsApp → **Message Templates** → **Create Template**.
  2. الاسم مثل `invoice_notice` (أحرف صغيرة وأرقام وشرطة سفلية فقط) · اللغة **Arabic** · النوع **Utility**.
  3. النص مثل: `فاتورة {{1}} بقيمة {{2}} جاهزة. للاستفسار: {{3}}`
  4. **Submit to Meta** → الموافقة عادة من دقائق إلى 24 ساعة.
  5. بعد الموافقة: **مزامنة القوالب** داخل النظام → سيظهر القالب في قائمة الإرسال مع حقل للمتغيرات (مفصولة بفواصل).

### 9) الاختبار
1. من لوحة WhatsApp: أدخل رقمك → اكتب رسالة → **إرسال**.
2. نجاح = رسالة وصلت + تظهر في **أحدث الرسائل** بحالة `sent` ثم `delivered` بعد ثوانٍ.
3. جرّب كمان زر واتساب في الفواتير: إن كان النظام **غير متصل** سيفتح واتساب ويب كالمعتاد (احتياطي).

---

## معلومات مهمة

| الموضوع | التفصيل |
|---|---|
| التكلفة | باقة مجانية شهرياً (نحو 1000 محادثة — راجع [الأسعار](https://developers.facebook.com/docs/whatsapp/pricing) للاحتياطي) ثم حسب المحادثة ودولة المستلم |
| الرسائل الواردة | تصل عبر الويب هوك وتُخزّن في **أحدث الرسائل** — تحتاج الرابط العام |
| الإرسال من الفواتير/عروض الأسعار | يجرّب الـ API الرسمي أولاً، ويرجع لواتساب ويب تلقائياً لو غير متصل أو فشل |
| رقم الواتساب العادي | لو حبيت ترجع لواتساب ويب فقط: اترك الحقول فارغة (أو امسح الحقول) وسيعود النظام للاحتياطي |
| الأمان | التوكنات تُخزَّن في قاعدة البيانات داخل النظام فقط، ولا تظهر كاملةً في أي شاشة (آخر 4 أرقام فقط) |

---

## استكشاف الأخطاء

| الحالة | السبب المحتمل | الحل |
|---|---|---|
| `HTTP 401` عند الإرسال | التوكن منتهٍ أو غير صحيح | أعد توليد Token دائم (الخطوة 4) |
| `Error 131047` | إرسال نص حر خارج نافذة ال24 ساعة | استخدم قالباً معتمداً (الخطوة 8) |
| `Error 100` / invalid parameter | الرقم بصيغة خاطئة أو غير مفعّل | تأكد من الرقم الدولي (201…) ومن تفعيل الرقم في Meta |
| الويب هوك 403 | رمز التحقق غير مطابق | طابق **Verify token** في النظام مع إعدادات Meta |
| الويب هوك 401 | توقيع HMAC غير صالح | تأكد من **App Secret** الصحيح |
| لا تصل الرسائل الواردة | الرابط غير عام أو النفق مغلق | شغّل `node server/webhook-proxy.js` والنفق على المنفذ 3001 واستخدم الرابط العام في Callback URL |
| خطأ `App Secret is not configured` عند الـPOST | حقل App Secret فارغ | الصق App Secret من Settings → Basic واحفظ الربط |
