# Arabic/English Language Switch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a language toggle (Arabic/English) with full UI translation and RTL layout.

**Architecture:** Central `i18n.js` file with `LANG.ar` dictionary + `__()` global function. Every hardcoded English UI string gets wrapped in `__(...)`. Toggle button in sidebar footer. `[dir="rtl"]` CSS selectors for RTL.

**Tech Stack:** Vanilla JS, no frameworks. Existing `__()` function pattern.

## Global Constraints
- NO refactoring, NO formatting changes, NO touching code that works
- Every string wrapped: `__('Original English')`
- If string is not in dictionary, `__()` returns the English text as fallback
- Language preference stored in `localStorage('optech_lang')`

---

## File Structure

**New files:**
- `public/js/i18n.js` — translation dictionary + `__()` + `setLanguage()`

**Modified files:**
- `public/index.html` — add toggle button in sidebar footer, add script tag
- `public/js/main.js` — wrap ~60 strings, add setLanguage call on toggle
- `public/js/modules/invoices.js` — wrap ~30 strings
- `public/js/modules/quotations.js` — wrap ~15 strings
- `public/js/modules/receipts.js` — wrap ~5 strings
- `public/js/modules/inventory.js` — wrap ~45 strings
- `public/js/modules/customers.js` — wrap ~15 strings
- `public/js/modules/suppliers.js` — wrap ~15 strings
- `public/js/modules/purchases.js` — wrap ~20 strings
- `public/js/modules/purchase_orders.js` — wrap ~15 strings
- `public/js/modules/dispatch_notes.js` — wrap ~10 strings
- `public/js/modules/reports.js` — wrap ~15 strings
- `public/js/modules/todos.js` — wrap ~10 strings
- `public/js/modules/dashboard.js` — wrap ~30 strings
- `public/js/modules/crm.js` — wrap ~30 strings
- `public/js/modules/auth.js` — wrap ~15 strings
- `public/js/modules/images.js` — wrap ~10 strings
- `public/js/modules/woocommerce.js` — wrap ~10 strings
- `public/js/modules/odoo.js` — wrap ~5 strings
- `public/js/app.js` — wrap ~15 strings
- `public/js/db-client.js` — wrap ~5 strings
- `public/login.html` — wrap ~20 strings
- `public/CRM.html` — wrap ~60 strings
- `public/css/style.css` — add RTL rules

---

### Task 1: Core i18n infrastructure + toggle UI + RTL CSS

**Files:**
- Create: `public/js/i18n.js`
- Modify: `public/index.html` (sidebar toggle + script tag)
- Modify: `public/css/style.css` (RTL rules)

- [ ] **Step 1: Create i18n.js with dictionary and __() function**

```js
(function() {
  const LANG = {
    ar: {
      "Dashboard": "لوحة التحكم",
      "Invoices": "الفواتير",
      "Cash Receipts": "إيصالات القبض",
      "Quotations": "عروض الأسعار",
      "Purchase Orders": "أوامر الشراء",
      "Purchase Costs": "المشتريات",
      "CRM": "إدارة العملاء",
      "Pipeline": "مسار المبيعات",
      "Leads": "العملاء المحتملين",
      "Activities": "النشاطات",
      "Analytics": "التحليلات",
      "Inventory": "المخزون",
      "Suppliers": "الموردين",
      "Customers": "العملاء",
      "Images": "الصور",
      "WooCommerce": "ووكومرس",
      "Odoo": "أودو",
      "Reports": "التقارير",
      "AI Agent": "المساعد الذكي",
      "Admin": "الإعدادات",
      "Notifications": "الإشعارات",
      "Dark Mode": "الوضع الليلي",
      "Logout": "تسجيل الخروج",
      "Loading...": "جارٍ التحميل...",
      "Settings": "الإعدادات",
      "Search": "بحث",
      "Add": "إضافة",
      "Edit": "تعديل",
      "Delete": "حذف",
      "Save": "حفظ",
      "Cancel": "إلغاء",
      "Print": "طباعة",
      "PDF": "PDF",
      "CSV": "CSV",
      "Export CSV": "تصدير CSV",
      "Search invoices...": "بحث في الفواتير...",
      "Search quotations...": "بحث في عروض الأسعار...",
      "Search receipts...": "بحث في الإيصالات...",
      "Search customers...": "بحث في العملاء...",
      "Search suppliers...": "بحث في الموردين...",
      "Search items...": "بحث في الأصناف...",
      "Import": "استيراد",
      "Export": "تصدير",
      "Client": "العميل",
      "Date": "التاريخ",
      "Total": "الإجمالي",
      "Status": "الحالة",
      "Phone": "الهاتف",
      "Email": "البريد",
      "Company": "الشركة",
      "Notes": "ملاحظات",
      "Description": "الوصف",
      "Qty": "الكمية",
      "Unit Price": "سعر الوحدة",
      "Amount": "المبلغ",
      "Actions": "الإجراءات",
      "Name": "الاسم",
      "City": "المدينة",
      "No customers yet": "لا يوجد عملاء بعد",
      "No suppliers yet": "لا يوجد موردين بعد",
      "No invoices yet": "لا يوجد فواتير بعد",
      "No items yet": "لا يوجد أصناف بعد",
      "No purchase orders yet": "لا يوجد أوامر شراء بعد",
      "No dispatch notes yet": "لا يوجد أذون صرف بعد",
      "Invoice Management": "إدارة الفواتير",
      "+ New Invoice": "+ فاتورة جديدة",
      "+ New Receipt": "+ إيصال جديد",
      "+ New Quotation": "+ عرض سعر جديد",
      "+ New Purchase Order": "+ أمر شراء جديد",
      "+ Add Customer": "+ إضافة عميل",
      "+ Add Supplier": "+ إضافة مورد",
      "+ Add Item": "+ إضافة صنف",
      "+ New Dispatch Note": "+ إذن صرف جديد",
      "+ New Purchase Invoice": "+ فاتورة مشتريات جديدة",
      "+ Record Movement": "+ تسجيل حركة",
      "Upload Image": "رفع صورة",
      "Uploading...": "جارٍ الرفع...",
      "Image uploaded": "تم رفع الصورة",
      "Failed to upload image": "فشل رفع الصورة",
      "Delete image?": "حذف الصورة؟",
      "Copy": "نسخ",
      "Paid": "مدفوع",
      "Unpaid": "غير مدفوع",
      "Partial": "مدفوع جزئياً",
      "pending": "معلق",
      "approved": "معتمد",
      "rejected": "مرفوض",
      "draft": "مسودة",
      "sent": "مرسل",
      "received": "مستلم",
      "cancelled": "ملغي",
      "High": "عالية",
      "Medium": "متوسطة",
      "Low": "منخفضة",
      "Won": "فوز",
      "Lost": "خسارة",
      "Done": "تم",
      "New": "جديد",
      "Contacted": "تم التواصل",
      "Proposal Sent": "أرسل العرض",
      "Negotiation": "تفاوض",
      "Search": "بحث",
      "View / Edit": "عرض / تعديل",
      "Dup": "نسخ",
      "Delete": "حذف",
      "From Inventory": "من المخزون",
      "+ Add Item": "+ إضافة صنف",
      "− Remove": "− إزالة",
      "Print & Save": "طباعة وحفظ",
      "Save Only": "حفظ فقط",
      "Cost Calc": "حساب التكلفة",
      "Saving...": "جارٍ الحفظ...",
      "Saved!": "تم الحفظ!",
      ""Invoice saved": ""تم حفظ الفاتورة",
      "Invoice not found!": "الفاتورة غير موجودة!",
      "Failed to download PDF": "فشل تحميل PDF",
      "Supplier Management": "إدارة الموردين",
      "Customer Database": "قاعدة بيانات العملاء",
      "Dispatch Notes": "أذون الصرف",
      "Purchase Costs / مشتريات": "المشتريات",
      "Inventory / المخزون": "المخزون",
      "Reports & Analytics": "التقارير والتحليلات",
      "Admin Panel": "لوحة الإدارة",
      "User Management": "إدارة المستخدمين",
      "Username": "اسم المستخدم",
      "Password": "كلمة المرور",
      "Role": "الدور",
      "admin": "مدير",
      "user": "مستخدم",
      "Add User": "إضافة مستخدم",
      "WooCommerce Integration": "ربط ووكومرس",
      "Odoo Integration": "ربط أودو",
      "Image Library": "مكتبة الصور",
      "To-Do List": "قائمة المهام",
      "Add Task": "إضافة مهمة",
      "Task": "المهمة",
      "Priority": "الأولوية",
      "Due Date": "تاريخ الاستحقاق",
      "Save Task": "حفظ المهمة",
      "No tasks yet": "لا توجد مهام بعد",
      "Delete task?": "حذف المهمة؟",
      "Total Sales": "إجمالي المبيعات",
      "Cash Collected": "المحصل نقداً",
      "Outstanding": "المستحق",
      "Quotations": "عروض الأسعار",
      "CRM Leads": "عملاء محتملين",
      "Inventory Items": "أصناف المخزون",
      "Company Expenses": "مصروفات الشركة",
      "Low Stock": "مخزون منخفض",
      "Pending Actions": "إجراءات معلقة",
      "Recent Invoices": "آخر الفواتير",
      "View All →": "عرض الكل →",
      "Restock": "إعادة تموين",
      "Item": "الصنف",
      "SKU": "كود الصنف",
      "Stock": "المخزون",
      "Min": "الحد الأدنى",
      "Action": "الإجراء",
      "OPTECH": "أوبتيك",
      "ERP System": "نظام ERP",
      "Sign In": "تسجيل الدخول",
      "Signing in...": "جارٍ تسجيل الدخول...",
      "Welcome back": "مرحباً بعودتك",
      "Sign in to your OPTECH ERP account": "سجل دخولك لحساب أوبتيك",
      "Invalid username or password": "اسم المستخدم أو كلمة المرور غير صحيحة",
      "Please enter your username and password": "الرجاء إدخال اسم المستخدم وكلمة المرور",
      "Checking server connection...": "جارٍ التحقق من اتصال الخادم...",
      "Connected to server — data shared across all devices": "متصل بالخادم — البيانات مشتركة بين جميع الأجهزة",
      "Server offline — start with: node server.js": "الخادم غير متصل — شغل باستخدام: node server.js",
      "File mode — open via http://server-ip:3000 to share data": "وضع الملف — افتح عبر http://server-ip:3000 لمشاركة البيانات",
      "No server — open via http://server-ip:3000": "لا يوجد خادم — افتح عبر http://server-ip:3000",
      "Cannot reach server: ": "لا يمكن الوصول إلى الخادم: ",
      "Connection timed out": "انتهت مهلة الاتصال",
      "Server Mode": "وضع الخادم",
      "Local Mode": "وضع محلي",
      "reload page": "إعادة تحميل الصفحة",
      "Loading failed — ": "فشل التحميل — ",
      "Loading": "جارٍ التحميل",
      "Toggle menu": "تبديل القائمة",
      "dark": "داكن",
      "light": "فاتح",
      "Today": "اليوم",
      "Tomorrow": "غداً",
      "All caught up!": "كل شيء منجز!",
      "No activities yet": "لا توجد نشاطات بعد",
      "No upcoming or recent activities": "لا توجد نشاطات قادمة أو حديثة",
      "Next Activity": "النشاط التالي",
      "Upcoming": "قادم",
      "Recent": "حديث",
      "Next / Recent": "القادم / الحديث",
      "Operations Split": "تقسيم العمليات",
      "Receipts": "الإيصالات",
      "Sales Summary": "ملخص المبيعات",
      "Revenue Overview": "نظرة عامة على الإيرادات",
      "Total Revenue": "إجمالي الإيرادات",
      "Total Invoices": "إجمالي الفواتير",
      "Total Receipts": "إجمالي الإيصالات",
      "Outstanding Balance": "الرصيد المستحق",
      "From": "من",
      "To": "إلى",
      "Apply": "تطبيق",
      "Reset": "إعادة تعيين",
      "Export Report": "تصدير التقرير",
      "Sales Over Time": "المبيعات عبر الوقت",
      "Revenue by Client": "الإيرادات حسب العميل",
      "No data available for this period": "لا توجد بيانات لهذه الفترة",
      "Profit Analysis": "تحليل الأرباح",
      "Total Profit": "إجمالي الربح",
      "Gross Margin": "هامش الربح",
      "Expired": "منتهي",
      "d left": "أيام متبقية",
      "Valid Until": "صالح حتى",
      "Invoice No": "رقم الفاتورة",
      "Invoice Date": "تاريخ الفاتورة",
      "Due Date": "تاريخ الاستحقاق",
      "Subtotal": "المجموع الفرعي",
      "Discount": "الخصم",
      "VAT (14%)": "ضريبة القيمة المضافة (14%)",
      "Shipping": "الشحن",
      "Installation": "التركيب",
      "TOTAL": "الإجمالي",
      "Balance Due": "الرصيد المتبقي",
      "Bill To": "المفوّض له",
      "Client Name": "اسم العميل",
      "Terms & Conditions": "الشروط والأحكام",
      "Authorized Signature": "التوقيع المعتمد",
      "Product description...": "وصف المنتج...",
      "+ Add Term": "+ إضافة شرط",
      "Date / Amount": "التاريخ / المبلغ",
      "Cost Calc": "حساب التكلفة",
      "Invoice Updated": "تم تحديث الفاتورة",
      "Invoice Created": "تم إنشاء الفاتورة",
      "Quotation Status Changed": "تم تغيير حالة عرض السعر",
      "New WooCommerce Order": "طلب ووكومرس جديد",
      "New Odoo Order": "طلب أودو جديد",
      "Low Stock Alert": "تنبيه مخزون منخفض",
      "Invoice Payment Due": "استحقاق دفع الفاتورة",
      "Pending Activity": "نشاط معلق",
      "Upload image to extract contact info": "ارفع صورة لاستخراج معلومات الاتصال",
      "Please enter a command": "الرجاء إدخال أمر",
      "Processing...": "جارٍ المعالجة...",
      "Command failed": "فشل الأمر",
      "Delete failed": "فشل الحذف",
      "Deleting...": "جارٍ الحذف...",
      "No AI result to apply": "لا توجد نتيجة AI للتطبيق",
      "No JSON object found": "لم يتم العثور على JSON",
      "Failed to parse AI response: ": "فشل تحليل رد AI: ",
      "Apply to Form": "تطبيق على النموذج",
      "Invoice form populated by AI": "تم تعبئة الفاتورة بواسطة AI",
      "Quotation form populated by AI": "تم تعبئة عرض السعر بواسطة AI",
      "Inventory form populated by AI": "تم تعبئة المخزون بواسطة AI",
      "Receipt form populated by AI": "تم تعبئة الإيصال بواسطة AI",
      "Customer": "العميل",
      "Supplier": "المورد",
      "Lead": "عميل محتمل",
      "Activity": "نشاط",
      "Inventory Item": "صنف مخزون",
      "N/A": "غير متاح",
      "Records": "السجلات",
      "Total Items": "إجمالي الأصناف",
      "Stock Value": "قيمة المخزون",
      "Movements": "الحركات",
      "Items": "الأصناف",
      "Stock Movements": "حركات المخزون",
      "List": "قائمة",
      "Cards": "بطاقات",
      "All": "الكل",
      "No items in this category": "لا توجد أصناف في هذه الفئة",
      "Item Name": "اسم الصنف",
      "Category": "الفئة",
      "Unit": "الوحدة",
      "Cost Price": "سعر التكلفة",
      "Sale Price": "سعر البيع",
      "Location": "الموقع",
      "View Edit": "عرض / تعديل",
      "New Item": "صنف جديد",
      "Edit Item": "تعديل الصنف",
      "Item Name *": "اسم الصنف *",
      "SKU": "كود الصنف",
      "Unit (pcs, kg, box...)": "الوحدة (قطعة، كجم، كرتونة...)",
      "Cost Price (EGP)": "سعر التكلفة (ج.م)",
      "Sale Price (EGP)": "سعر البيع (ج.م)",
      "Current Stock": "المخزون الحالي",
      "Min Stock": "الحد الأدنى للمخزون",
      "Location": "الموقع",
      "Save Item": "حفظ الصنف",
      "Update Item": "تحديث الصنف",
      "Delete this item?": "حذف هذا الصنف؟",
      "Item name is required": "اسم الصنف مطلوب",
      "Select Item": "اختيار صنف",
      "Search inventory...": "بحث في المخزون...",
      "New Customer": "عميل جديد",
      "Edit Customer": "تعديل العميل",
      "Full Name *": "الاسم كامل *",
      "Save Customer": "حفظ العميل",
      "Save Changes": "حفظ التغييرات",
      "Name is required": "الاسم مطلوب",
      "New Supplier": "مورد جديد",
      "Edit Supplier": "تعديل المورد",
      "Supplier Name *": "اسم المورد *",
      "Contact Person": "جهة الاتصال",
      "Products / Services": "المنتجات / الخدمات",
      "Save Supplier": "حفظ المورد",
      "Supplier name is required": "اسم المورد مطلوب",
      "Contact": "جهة الاتصال",
      "Payment Terms": "شروط الدفع",
      "Rating": "التقييم",
      "pcs": "قطعة",
      "OPTECH CRM": "CRM أوبتيك",
      "CRM — Sales Pipeline": "CRM — مسار المبيعات",
      "Manage leads, deals and client relationships": "إدارة العملاء المحتملين والصفقات وعلاقات العملاء",
      "Log Activity": "تسجيل نشاط",
      "Add Lead / Deal": "إضافة عميل محتمل / صفقة",
      "Export CSV": "تصدير CSV",
      "Back to ERP": "العودة إلى ERP",
      "Total Leads": "إجمالي العملاء المحتملين",
      "Open Deals": "الصفقات المفتوحة",
      "Pipeline Value": "قيمة المسار",
      "Won Deals": "الصفقات الفائزة",
      "Won Value": "قيمة الفوز",
      "Conversion": "نسبة التحويل",
      "d in stage": "يوم في المرحلة",
      "Add deal": "إضافة صفقة",
      "Search name or company...": "بحث بالاسم أو الشركة...",
      "#": "#",
      "Contact": "جهة الاتصال",
      "Company": "الشركة",
      "Phone": "الهاتف",
      "Value": "القيمة",
      "Stage": "المرحلة",
      "Priority": "الأولوية",
      "Source": "المصدر",
      "Close Date": "تاريخ الإغلاق",
      "Edit": "تعديل",
      "Del": "حذف",
      "No leads yet — click \"+ Add Lead\" to start.": "لا يوجد عملاء محتملون بعد — اضغط \"+ إضافة عميل محتمل\" للبدء.",
      "Pending ({count})": "معلق ({count})",
      "Completed ({count})": "مكتمل ({count})",
      "No completed activities yet": "لا توجد نشاطات مكتملة بعد",
      "Delete this activity?": "حذف هذا النشاط؟",
      "Pipeline by Stage": "مسار المبيعات حسب المرحلة",
      "Leads by Source": "العملاء المحتملون حسب المصدر",
      "Activity Types": "أنواع النشاطات",
      "New Lead / Deal": "عميل محتمل / صفقة جديد",
      "Edit Deal": "تعديل الصفقة",
      "Contact Name *": "اسم جهة الاتصال *",
      "Deal Value (EGP)": "قيمة الصفقة (ج.م)",
      "Expected Close Date": "تاريخ الإغلاق المتوقع",
      "Referral": "إحالة",
      "Website": "موقع إلكتروني",
      "Social Media": "تواصل اجتماعي",
      "Cold Call": "اتصال بارد",
      "Exhibition": "معرض",
      "Other": "أخرى",
      "Update": "تحديث",
      "Save Lead": "حفظ العميل المحتمل",
      "Delete this lead/deal?": "حذف هذا العميل المحتمل/الصفقة؟",
      "Contact name is required": "اسم جهة الاتصال مطلوب",
      "Activity Type": "نوع النشاط",
      "Related Lead": "العميل المحتمل المرتبط",
      "Description *": "الوصف *",
      "Next Action / Follow-up": "الإجراء التالي / متابعة",
      "What happened or needs to be done?": "ماذا حدث أو ما الذي يجب فعله؟",
      "General / No Lead": "عام / بدون عميل محتمل",
      "Follow up in 3 days...": "متابعة بعد 3 أيام...",
      "Save Activity": "حفظ النشاط",
      "Description is required": "الوصف مطلوب",
      "Phone Call": "مكالمة هاتفية",
      "Meeting": "اجتماع",
      "Maintenance": "صيانة",
      "Installation": "تركيب",
      "Supply / Delivery": "توريد / تسليم",
      "Note": "ملاحظة",
    }
  };
  window.__ = function(key) {
    if (window._lang === 'ar' && LANG.ar[key]) return LANG.ar[key];
    return key;
  };
  window._lang = localStorage.getItem('optech_lang') || 'en';
  window.setLanguage = function(lang) {
    window._lang = lang;
    localStorage.setItem('optech_lang', lang);
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = lang;
    document.body.classList.toggle('rtl', lang === 'ar');
    if (window._refreshView) window._refreshView();
    // Re-translate sidebar toggle label
    const btn = document.getElementById('lang-toggle');
    if (btn) btn.textContent = lang === 'ar' ? '🇬🇧 EN' : '🇸🇦 AR';
  };
  // Auto-apply on load
  document.documentElement.dir = window._lang === 'ar' ? 'rtl' : 'ltr';
  document.documentElement.lang = window._lang;
  document.addEventListener('DOMContentLoaded', function() {
    document.body.classList.toggle('rtl', window._lang === 'ar');
  });
})();
```

- [ ] **Step 2: Add script tag to index.html**

In `public/index.html`, add `<script src="js/i18n.js"></script>` before `<script src="js/main.js"></script>`:

```html
    <script src="js/i18n.js"></script>
    <script src="js/main.js"></script>
```

- [ ] **Step 3: Add language toggle button to sidebar footer in index.html**

After the notification button (class `sidebar-footer`), add:

```html
            <button onclick="setLanguage(window._lang === 'ar' ? 'en' : 'ar')" id="lang-toggle" class="sidebar-footer-btn" title="Language">🇸🇦 AR</button>
```

- [ ] **Step 4: Add RTL CSS rules to style.css**

Add at the end of `public/css/style.css`:

```css
/* RTL Support */
body.rtl .sidebar { direction: rtl; }
body.rtl .nav-item { padding: 10px 16px 10px 10px; }
body.rtl .nav-item svg { margin-left: 10px; margin-right: 0; }
body.rtl .sidebar-footer { direction: rtl; }
body.rtl .stats-grid { direction: rtl; }
body.rtl .stat-card { border-right: none; border-left: 4px solid; }
body.rtl #view-container { margin-left: 0; margin-right: 230px; }
body.rtl .section-header { flex-direction: row-reverse; }
body.rtl table th, body.rtl table td { text-align: right; }
body.rtl .modal-content { direction: rtl; }
body.rtl .form-row { direction: rtl; }
body.rtl input, body.rtl textarea, body.rtl select { text-align: right; }
body.rtl .inv-toolbar { flex-direction: row-reverse; }
body.rtl .toast { right: auto; left: 20px; }
body.rtl #ai-float-window { right: auto; left: 20px; }
body.rtl #ai-float-icon { right: auto; left: 20px; }
@media (max-width: 768px) {
  body.rtl #view-container { margin-right: 0; }
}
```

- [ ] **Step 5: Commit**

```bash
git add public/js/i18n.js public/index.html public/css/style.css
git commit -m "feat: add i18n core infrastructure + RTL CSS"
```

---

### Task 2: Translate main.js (SPA shell + AI Agent + notifications)

**File:** Modify: `public/js/main.js`

- [ ] **Step 1: Wrap all UI strings with __() in main.js**

For EVERY string literal that is user-visible text (section titles, table headers, button labels, placeholders, status values, notification messages, AI Agent messages, error messages), wrap it with `__()`.

Pattern:
```js
// Before:
addAgentMessage('bot', '<strong>Command failed</strong>');
// After:
addAgentMessage('bot', '<strong>' + __('Command failed') + '</strong>');
```

For simple strings:
```js
// Before:
'Search invoices...'
// After:
__('Search invoices...')
```

For strings used as function arguments or template literals:
```js
// Before:
toast('Invoice saved', 'success');
// After:
toast(__('Invoice saved'), 'success');
```

For status comparisons and display:
```js
// Before:
status === 'paid' ? 'Paid' : 'Unpaid'
// After:
status === 'paid' ? __('Paid') : __('Unpaid')
```

For section title rendering:
```js
// Before:
'<h1>Invoice Management</h1>'
// After:
'<h1>' + __('Invoice Management') + '</h1>'
```

**DO NOT wrap:** HTML tags, CSS class names, JavaScript keywords, data IDs, event handlers, or non-UI strings.

- [ ] **Step 2: No change needed — toggle is static HTML in index.html**

- [ ] **Step 3: Test**

Restart the server (or it should hot-reload). Open the app. Verify the sidebar toggle button appears. Click it to switch to Arabic. Verify some translated strings appear.

- [ ] **Step 4: Commit**

```bash
git add public/js/main.js
git commit -m "feat: translate main.js UI strings"
```

---

### Task 3: Translate invoice + quotation + receipt modules

**Files:**
- Modify: `public/js/modules/invoices.js` (~30 strings)
- Modify: `public/js/modules/quotations.js` (~15 strings)
- Modify: `public/js/modules/receipts.js` (~5 strings)

- [ ] **Step 1: Wrap strings in invoices.js**

For each user-visible string in the invoice module:
- Section title: `'Invoice Management'` → `__('Invoice Management')`
- Table headers: `'Ref No.'`, `'Client'`, `'Date'`, `'Total'`, `'Status'`, `'Actions'`
- Buttons: `'+ New Invoice'`, `'Print & Save'`, `'Save Only'`, `'Pay'`, `'Dup'`, `'Delete'`, `'From Inventory'`, `'+ Add Item'`, `'− Remove'`, `'AI'`, `'Cost Calc'`
- Modal fields: `'Client Name'`, `'Phone'`, `'Invoice No'`, `'Invoice Date'`, `'Due Date'`, `'Bill To'`
- Table headers: `'Description'`, `'Qty'`, `'Unit Price'`, `'Amount'`
- Labels: `'Subtotal'`, `'Discount'`, `'VAT (14%)'`, `'Shipping'`, `'Installation'`, `'TOTAL'`, `'Paid'`, `'Balance Due'`
- Status: `'Paid'`, `'Unpaid'`, `'Partial'`
- Messages: `'Invoice saved'`, `'Invoice not found!'`, `'Failed to download PDF'`
- Company info: `'Optech IT Solutions'`, address block
- Terms section: `'Terms & Conditions'`, `'+ Add Term'`

- [ ] **Step 2: Wrap strings in quotations.js**

Similar pattern — wrap all user-visible strings with `__()`.

- [ ] **Step 3: Wrap strings in receipts.js**

Wrap ~5 strings (section title, search placeholder, table headers, create button).

- [ ] **Step 4: Commit**

```bash
git add public/js/modules/invoices.js public/js/modules/quotations.js public/js/modules/receipts.js
git commit -m "feat: translate invoice/quotation/receipt modules"
```

---

### Task 4: Translate inventory + customer + supplier modules

**Files:**
- Modify: `public/js/modules/inventory.js` (~45 strings)
- Modify: `public/js/modules/customers.js` (~15 strings)
- Modify: `public/js/modules/suppliers.js` (~15 strings)

- [ ] **Step 1: Wrap strings in inventory.js**

All user-facing strings including:
- Section title: `'Inventory / المخزون'`
- Stat cards: `'Total Items'`, `'Stock Value'`, `'Low Stock'`, `'Movements'`
- Tabs: `'Items'`, `'Stock Movements'`, `'Low Stock ({count})'`
- Search: `'Search items...'`
- Toggle: `'List'`, `'Cards'`
- Buttons: `'Export CSV'`, `'+ Add Item'`, `'+ Record Movement'`
- Filter: `'All'`, `'No items in this category'`
- Table headers, modal fields, validation messages, movement types, empty states
- DO NOT wrap: `'out'`, `'in'` movement types that might be used as data values stored in DB — only wrap display labels

- [ ] **Step 2: Wrap strings in customers.js**
- `'Customer Database'`, `'Search customers...'`, `'+ Add Customer'`, etc.

- [ ] **Step 3: Wrap strings in suppliers.js**
- `'Supplier Management'`, `'Search suppliers...'`, `'+ Add Supplier'`, etc.

- [ ] **Step 4: Commit**

```bash
git add public/js/modules/inventory.js public/js/modules/customers.js public/js/modules/suppliers.js
git commit -m "feat: translate inventory/customer/supplier modules"
```

---

### Task 5: Translate purchase + purchase_orders + dispatch_notes modules

**Files:**
- Modify: `public/js/modules/purchases.js` (~20 strings)
- Modify: `public/js/modules/purchase_orders.js` (~15 strings)
- Modify: `public/js/modules/dispatch_notes.js` (~10 strings)

- [ ] **Step 1-3: Wrap strings in each file** following the same pattern as previous tasks.

- [ ] **Step 4: Commit**

```bash
git add public/js/modules/purchases.js public/js/modules/purchase_orders.js public/js/modules/dispatch_notes.js
git commit -m "feat: translate purchase/dispatch modules"
```

---

### Task 6: Translate reports + todos + dashboard modules

**Files:**
- Modify: `public/js/modules/reports.js` (~15 strings)
- Modify: `public/js/modules/todos.js` (~10 strings)
- Modify: `public/js/modules/dashboard.js` (~30 strings)

- [ ] **Step 1-3: Wrap strings in each file**

- [ ] **Step 4: Commit**

```bash
git add public/js/modules/reports.js public/js/modules/todos.js public/js/modules/dashboard.js
git commit -m "feat: translate reports/todos/dashboard modules"
```

---

### Task 7: Translate CRM + auth + images + WooCommerce + Odoo modules + app.js

**Files:**
- Modify: `public/js/modules/crm.js` (~30 strings)
- Modify: `public/js/modules/auth.js` (~15 strings)
- Modify: `public/js/modules/images.js` (~10 strings)
- Modify: `public/js/modules/woocommerce.js` (~10 strings)
- Modify: `public/js/modules/odoo.js` (~5 strings)
- Modify: `public/js/app.js` (~15 strings)
- Modify: `public/js/db-client.js` (~5 strings)

- [ ] **Step 1: Wrap strings in each file**

- [ ] **Step 2: Commit**

```bash
git add public/js/modules/crm.js public/js/modules/auth.js public/js/modules/images.js public/js/modules/woocommerce.js public/js/modules/odoo.js public/js/app.js public/js/db-client.js
git commit -m "feat: translate CRM/auth/images/woocommerce/odoo modules"
```

---

### Task 8: Translate HTML pages (login.html + CRM.html)

**Files:**
- Modify: `public/login.html` (~20 strings)
- Modify: `public/CRM.html` (~60 strings)

- [ ] **Step 1: Wrap strings in login.html**

In `login.html`, the text is set by JavaScript in `<script>` blocks. Find each assignment where a string is set into the DOM and wrap with `__()`:

```js
// Before:
connStatus.textContent = 'Checking server connection...';
// After:
connStatus.textContent = __('Checking server connection...');

// Before:
h1.textContent = 'Welcome back';
// After:
h1.textContent = __('Welcome back');
```

The key variables/selectors to wrap:
- `h1.textContent` -> `__('Welcome back')`
- `p.textContent` (subtitle) -> `__('Sign in to your OPTECH ERP account')`
- `connStatus.textContent` (3 connection states)
- `loginBtn.textContent` -> `__('Sign In')` (and loading state)
- Error messages: `'Please enter your username and password'`, `'Invalid credentials...'`, `'Invalid username or password'`
- Footer text: `'OPTECH IT Solutions'`, `'Mokattam, Cairo'`
- `document.title` -> `'OPTECH ERP — Login'`
- Feature list items on brand panel (find each and wrap)

- [ ] **Step 2: Wrap strings in CRM.html**

CRM.html has its own `<script>` section where strings are set into DOM. Find each assignment and wrap with `__()`:

```js
// Before:
h1.textContent = 'OPTECH CRM';
// After:
h1.textContent = __('OPTECH CRM');
```

JS assignments to wrap include:
- `document.title` / page heading text
- Stat card text: `'Total Leads'`, `'Open Deals'`, `'Pipeline Value'`, etc.
- Pipeline stage labels: `'New'`, `'Contacted'`, `'Proposal Sent'`, etc.
- Table/column headings, search placeholder
- Activity type labels: `'Phone Call'`, `'Email'`, `'Meeting'`, etc.
- Modal titles: `'New Lead / Deal'`, `'Edit Deal'`, `'Log Activity'`, etc.
- Modal field labels: `'Contact Name *'`, `'Company'`, `'Phone'`, etc.
- Button labels: `'Save Lead'`, `'Cancel'`, `'Update'`, `'Delete'`, etc.
- Validation/error messages
- Empty states

- [ ] **Step 3: Commit**

```bash
git add public/login.html public/CRM.html
git commit -m "feat: translate login and CRM HTML pages"
```

---

### Task 9: Final verification

- [ ] **Step 1: Verify server still runs**

```bash
curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/
# Expected: 200
```

- [ ] **Step 2: Verify login works and UI renders in English**

```bash
curl -s -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"1234"}'
# Expected: {"ok":true,"token":"...","user":{...}}
```

- [ ] **Step 3: Verify language toggle exists**

Fetch the index page and check the toggle button exists:
```bash
curl -s http://localhost:3000/ | grep -c 'lang-toggle'
# Expected: 1
```

- [ ] **Step 4: Open in browser and manually test**

Test these sections in both English and Arabic:
- [ ] Dashboard loads with translated stat cards
- [ ] Invoices section renders correctly
- [ ] Quotations section renders correctly
- [ ] Inventory section renders correctly
- [ ] Customers section renders correctly
- [ ] Suppliers section renders correctly
- [ ] CRM section renders correctly
- [ ] Settings/Admin renders correctly
- [ ] Login page translates correctly
- [ ] Toggle button switches language
- [ ] Language preference persists after page reload
- [ ] RTL layout works (sidebar on right, text right-aligned)
- [ ] No JS console errors when toggling

- [ ] **Step 5: Update PROJECT_MAP.md**

Add a section documenting the i18n language switch feature.

- [ ] **Step 6: Final commit**

```bash
git add PROJECT_MAP.md
git commit -m "docs: update PROJECT_MAP.md with i18n language switch"
```
