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

  shop: {
    name: "EURO",                          // اسم المحل
    area: "مدينة نصر، القاهرة",             // المنطقة اللي بتظهر تحت الاسم
    whatsapp: "201147215181",              // رقم واتساب المحل — أرقام بس، بكود الدولة، من غير + ومن غير 0 في الأول
    phone: "01147215181",                  // نفس الرقم بالشكل اللي بيتعرض للعميل
    currency: "ج.م",
    mapsUrl: ""                            // اختياري: لينك لوكيشن المحل على جوجل ماب
  },

  hours: {
    open: "13:00",                         // وقت الفتح (24 ساعة)
    close: "03:00",                        // وقت القفل — لو بعد نص الليل سيبه زي ما هو 03:00
    closedDays: []                         // أيام القفل: 0 = الأحد، 1 = الاتنين ... 6 = السبت
  },

  /* نسخة احتياطية — بتتستخدم لو السيرفر مش راد.
     سعر الساعة لكل جهاز: فردي = دراع واحد، مالتي = أكتر من دراع */
  devices: [
    { id: "1", name: "جهاز 1", type: "PS5", note: "شاشة 55 • دراعين", single: 80, multi: 100, available: true },
    { id: "2", name: "جهاز 2", type: "PS5", note: "شاشة 55 • دراعين", single: 80, multi: 100, available: true },
    { id: "3", name: "جهاز 3", type: "PS5", note: "شاشة 55 • دراعين", single: 80, multi: 100, available: true },
    { id: "4", name: "جهاز 4", type: "PS5", note: "شاشة 55 • دراعين", single: 80, multi: 100, available: true },
    { id: "5", name: "جهاز 5", type: "PS5", note: "شاشة 43 • دراعين", single: 80, multi: 100, available: true },
    { id: "6", name: "جهاز 6", type: "PS5", note: "شاشة 43 • دراعين", single: 80, multi: 100, available: true },
    { id: "7", name: "جهاز 7", type: "PS5", note: "شاشة 43 • دراعين", single: 80, multi: 100, available: true },
    { id: "8", name: "جهاز 8", type: "PS5", note: "شاشة 43 • دراعين", single: 80, multi: 100, available: true }
  ],

  booking: {
    slotMinutes: 60,        // كل قد إيه بيبدأ موعد جديد (بالدقايق) — 60 يعني مواعيد كل ساعة
    durations: [1, 2, 3],   // المدد المتاحة بالساعات
    daysAhead: 3,           // كام يوم قدام العميل يقدر يحجز فيهم
    minLeadMinutes: 30      // أقل وقت بين دلوقتي وأول موعد متاح
  }
};
