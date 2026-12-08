/* ============================================================
   بيانات المحل — عدّل من هنا وبس
   أي تغيير هنا بيظهر على الصفحة على طول. مفيش حاجة تانية تتعدل.
   ============================================================ */
window.EURO_SHOP = {

  /* سوبابيز — بيانات الاتصال بس. المفتاح ده public ومش سر. */
  supabase: {
    url: "https://myvniguaxrqefbgyugeo.supabase.co",
    anonKey: "sb_publishable_BMWXiQczvB8O2nm62vYW5w_ONAXHces"
  },

  /* مصدر حالة الأجهزة: البرنامج بيكتب صفوف لكل مصدر (المحل أو البيت).
     أول مصدر في الترتيب عنده بيانات حديثة هو اللي بيتعرض. */
  sources: ["shop", "home"],
  sourceFreshMinutes: 10,
  /* بعد كام دقيقة من غير تحديث من المحل نقفل الحجز ونحوّله على واتساب */
  staleBlockMinutes: 3,

  shop: {
    name: "EURO",                          // اسم المحل
    area: "أول جمال عبد الناصر، القاهرة",        // المنطقة اللي بتظهر تحت الاسم
    whatsapp: "201147215181",              // رقم واتساب المحل — أرقام بس، بكود الدولة، من غير + ومن غير 0 في الأول
    phone: "01147215181",                  // نفس الرقم بالشكل اللي بيتعرض للعميل
    currency: "ج.م",
    mapsUrl: ""                            // اختياري: لينك لوكيشن المحل على جوجل ماب
  },

  /* المحل فاتح 24 ساعة: open 00:00 و close 24:00.
     لو حبيت تقفل جزء من اليوم، غيّر الاتنين (مثلاً open 13:00 و close 07:00). */
  hours: {
    open: "00:00",                         // وقت الفتح
    close: "24:00",                        // 24:00 = لحد آخر اليوم — يعني فاتح 24 ساعة
    closedDays: []                         // أيام القفل: 0 = الأحد، 1 = الاتنين ... 6 = السبت
  },

  /* نسخة احتياطية — بتتستخدم لو السيرفر مش راد.
     سعر الساعة لكل جهاز: فردي = دراع واحد، مالتي = أكتر من دراع.
     الأسعار هنا لازم تطابق «أسعار الساعة» في البرنامج، لأن الصفحة بتقرا من
     جدول devices طول ما البرنامج شغال، وبترجع للملف ده بس لما السيرفر يقع. */
  devices: [
    { id: "1", name: "جهاز 1", type: "PS5", note: "شاشة 55 • دراعين", single: 70, multi: 80, available: true },
    { id: "2", name: "جهاز 2", type: "PS5", note: "شاشة 55 • دراعين", single: 70, multi: 80, available: true },
    { id: "3", name: "جهاز 3", type: "PS5", note: "شاشة 55 • دراعين", single: 70, multi: 80, available: true },
    { id: "4", name: "جهاز 4", type: "PS5", note: "شاشة 55 • دراعين", single: 70, multi: 80, available: true },
    { id: "5", name: "جهاز 5", type: "PS5", note: "شاشة 43 • دراعين", single: 70, multi: 80, available: true },
    { id: "6", name: "جهاز 6", type: "PS5", note: "شاشة 43 • دراعين", single: 70, multi: 80, available: true },
    { id: "7", name: "جهاز 7", type: "PS5", note: "شاشة 43 • دراعين", single: 70, multi: 80, available: true },
    { id: "8", name: "جهاز 8", type: "PS5", note: "شاشة 43 • دراعين", single: 70, multi: 80, available: true },
    { id: "9", name: "جهاز 9", type: "PS4", note: "", single: 50, multi: 60, available: true },
    { id: "10", name: "جهاز 10", type: "PS4", note: "", single: 50, multi: 60, available: true },
    { id: "11", name: "جهاز 11", type: "PS4", note: "", single: 50, multi: 60, available: true },
    { id: "12", name: "جهاز 12", type: "PS4", note: "", single: 50, multi: 60, available: true },
    { id: "13", name: "جهاز 13", type: "PS4", note: "", single: 50, multi: 60, available: true },
    { id: "14", name: "جهاز 14", type: "PS4", note: "", single: 50, multi: 60, available: true },
    { id: "15", name: "جهاز 15", type: "PS4", note: "", single: 50, multi: 60, available: true },
    { id: "16", name: "جهاز 16", type: "PS4", note: "", single: 50, multi: 60, available: true }
  ],

  booking: {
    slotMinutes: 60,        // كل قد إيه بيبدأ موعد جديد (بالدقايق) — 60 يعني مواعيد كل ساعة
    durations: [1, 2, 3],   // المدد المتاحة بالساعات
    openEnded: true,        // يظهر اختيار «مفتوح» — العميل مش محدد مدة، بيتحسب عند الإغلاق
    daysAhead: 3,           // كام يوم قدام العميل يقدر يحجز فيهم
    minLeadMinutes: 30      // أقل وقت بين دلوقتي وأول موعد متاح
  }
};
