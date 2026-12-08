(function () {
  'use strict';

  var S = window.EURO_SHOP || {};
  var shop = S.shop || {};
  var hours = S.hours || {};
  var booking = S.booking || {};
  var devices = (S.devices || []).filter(function (d) { return d && d.name; });

  /* لو supabase متظبط: الأجهزة والأسعار والمواعيد بتيجي من المحل،
     وdevices اللي فوق تفضل نسخة احتياطية. */
  var SB = (S.supabase && S.supabase.url && S.supabase.anonKey) ? S.supabase : null;

  /* المصادر: البرنامج بيكتب صفوف لكل مصدر، والصفحة بتعرض مصدر واحد بس */
  var SOURCES = (Array.isArray(S.sources) && S.sources.length) ? S.sources.map(String) : null;
  var FRESH_MS = (Number(S.sourceFreshMinutes) || 10) * 60000;

  var SLOT = Number(booking.slotMinutes) || 30;
  var DURATIONS = (booking.durations || [1, 2, 3]).map(Number);
  var OPEN_ENDED = booking.openEnded !== false;
  var DAYS = Number(booking.daysAhead) || 3;
  var LEAD = booking.minLeadMinutes == null ? 30 : Number(booking.minLeadMinutes);
  var CUR = shop.currency || 'ج.م';
  var CLOSED_DAYS = hours.closedDays || [];

  var state = { deviceId: null, day: 0, slot: null, play: 'single', duration: DURATIONS[0] || 1 };

  function $(id) { return document.getElementById(id); }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function money(n) { return n + ' ' + CUR; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function toMin(v) {
    var p = String(v || '').split(':');
    return (Number(p[0]) || 0) * 60 + (Number(p[1]) || 0);
  }
  function openMin() { return toMin(hours.open || '00:00'); }
  function closeMin() {
    var o = openMin(), c = toMin(hours.close || '03:00');
    return c <= o ? c + 1440 : c;
  }
  /* المحل فاتح 24 ساعة = من 00:00 لـ 24:00 — يعني اليوم كله */
  function fullDay() { return openMin() === 0 && closeMin() >= 1440; }
  function isOpenDur() { return state.duration === 'open'; }
  function durMinutes() { return isOpenDur() ? 0 : Number(state.duration) * 60; }
  function fmtTime(mins) {
    var m = ((mins % 1440) + 1440) % 1440;
    var h = Math.floor(m / 60), mi = m % 60;
    var h12 = h % 12; if (h12 === 0) h12 = 12;
    return h12 + (mi ? ':' + pad(mi) : '') + ' ' + (h < 12 ? 'ص' : 'م');
  }
  function dayStart(offset) {
    var d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + offset);
    return d;
  }
  function dayLabel(offset) {
    if (offset === 0) return 'النهاردة';
    if (offset === 1) return 'بكرة';
    if (offset === 2) return 'بعد بكرة';
    return dayStart(offset).toLocaleDateString('ar-EG', { weekday: 'long' });
  }
  var MONTHS = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
  function dayDate(offset) {
    var d = dayStart(offset);
    return d.getDate() + ' ' + MONTHS[d.getMonth()];
  }
  function isClosedDay(offset) { return CLOSED_DAYS.indexOf(dayStart(offset).getDay()) !== -1; }
  function isOpenNow() {
    var now = new Date();
    var m = now.getHours() * 60 + now.getMinutes();
    if (CLOSED_DAYS.indexOf(now.getDay()) !== -1) return false;
    if (fullDay()) return true;
    var o = openMin(), c = closeMin();
    if (c > 1440) return m >= o || m < c - 1440;
    return m >= o && m < c;
  }
  function device(id) {
    for (var i = 0; i < devices.length; i++) if (devices[i].id === id) return devices[i];
    return null;
  }
  /* أقل سعر في المحل لنوع اللعب ده — احتياطي لما مفيش جهاز متحدد */
  function shopRate(play) {
    var key = play === 'multi' ? 'multi' : 'single';
    var best = null;
    for (var i = 0; i < devices.length; i++) {
      var n = Number(devices[i][key]) || 0;
      if (n > 0 && (best === null || n < best)) best = n;
    }
    return best === null ? 0 : best;
  }
  function rate(d, play) {
    if (!d) return shopRate(play);
    var v = Number(play === 'multi' ? d.multi : d.single) || 0;
    return v > 0 ? v : shopRate(play);
  }
  function durLabel(h) {
    if (h === 'open') return 'مفتوح (لحد 24 ساعة)';
    return h === 1 ? 'ساعة' : h === 2 ? 'ساعتين' : h + ' ساعات';
  }
  function playLabel(p) { return p === 'multi' ? 'مالتي' : 'فردي'; }

  /* ---------- header ---------- */
  function paintShop() {
    var name = shop.name || 'حجز أجهزة';
    document.title = 'حجز جهاز — ' + name;
    $('shopName').textContent = name;
    $('shopArea').textContent = shop.area || '';
    $('footShop').textContent = name + (shop.area ? ' • ' + shop.area : '');
    $('hoursLabel').textContent = fullDay() ? '24 ساعة' : fmtTime(openMin()) + ' — ' + fmtTime(closeMin());

    var best = null, anyBest = null;
    devices.forEach(function (d) {
      var p = rate(d, 'single');
      if (anyBest === null || p < anyBest) anyBest = p;
      if (d.available === false) return;
      if (best === null || p < best) best = p;
    });
    if (best === null) best = anyBest;   /* كل الأجهزة مشغولة: نعرض سعر المحل بدل شرطة */
    $('fromPrice').textContent = best === null ? '—' : money(best);
    $('stickyPrice').textContent = best === null ? '—' : 'من ' + best;
    $('deviceCount').textContent = devices.length;

    var open = isOpenNow();
    $('openStatus').classList.toggle('is-closed', !open);
    $('openStatusText').textContent = open ? 'مفتوح دلوقتي' : 'مقفول دلوقتي';

    var call = $('callBtn');
    if (shop.phone) {
      call.href = 'tel:' + String(shop.phone).replace(/\s/g, '');
      call.textContent = 'كلم المحل — ' + shop.phone;
    } else {
      call.hidden = true;
    }
  }

  /* ---------- devices grid ---------- */
  function paintDevices() {
    var wrap = $('deviceList');
    wrap.innerHTML = '';
    devices.forEach(function (d) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'dev' + (d.available === false ? ' is-off' : '') + (d.id === state.deviceId ? ' is-picked' : '');
      b.innerHTML =
        '<span class="dev__top">' +
          '<span class="dev__name">' + esc(d.name) + '</span>' +
          '<span class="dev__state">' + (d.available === false ? 'مشغول' : 'متاح') + '</span>' +
        '</span>' +
        '<span class="dev__note">' + esc([d.type, d.note].filter(Boolean).join(' • ')) + '</span>' +
        '<span class="dev__prices">' +
          '<span><b>' + rate(d, 'single') + '</b> فردي</span>' +
          '<span><b>' + rate(d, 'multi') + '</b> مالتي</span>' +
        '</span>';
      b.addEventListener('click', function () {
        if (d.available === false) return;
        selectDevice(d.id);
        document.getElementById('book').scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      wrap.appendChild(b);
    });
  }

  /* ---------- chips ---------- */
  function paintDeviceChips() {
    var wrap = $('deviceChips');
    wrap.innerHTML = '';
    devices.forEach(function (d) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip' + (d.id === state.deviceId ? ' is-on' : '') + (d.available === false ? ' is-off' : '');
      b.textContent = d.name;
      b.addEventListener('click', function () {
        if (d.available === false) return;
        selectDevice(d.id);
      });
      wrap.appendChild(b);
    });
  }

  function paintDates() {
    var wrap = $('dateChips');
    wrap.innerHTML = '';
    for (var i = 0; i < DAYS; i++) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip' + (i === state.day ? ' is-on' : '') + (isClosedDay(i) ? ' is-off' : '');
      b.innerHTML = esc(dayLabel(i)) + '<small>' + esc(dayDate(i)) + '</small>';
      (function (offset) {
        b.addEventListener('click', function () {
          if (isClosedDay(offset)) return;
          state.day = offset; state.slot = null;
          paintDates(); paintSlots();
        });
      })(i);
      wrap.appendChild(b);
    }
  }

  /* مواعيد يوم واحد، مرتبة بالساعة، وكلها على تاريخ اليوم ده بالظبط.
     المحل فاتح 24 ساعة: اليوم كله من 00:00 لـ 24:00، وأي بداية مسموحة حتى لو المدة
     كملت بعد نص الليل (المحل مش بيقفل).
     لو المحل له مواعيد: اليوم بيتقسم لجزئين، الفجر (من نص الليل لحد وقت القفل) وباقي
     اليوم (من وقت الفتح)، والمدة لازم تخلص قبل القفل.
     «مفتوح» مالوش مدة، فمش بيأثر على المواعيد. */
  function slotsFor(offset) {
    var base = dayStart(offset), o = openMin(), c = closeMin(), out = [], seen = {};
    var now = Date.now(), dur = durMinutes();
    function push(m) {
      if (seen[m]) return;
      seen[m] = 1;
      var t = new Date(base.getTime());
      t.setMinutes(t.getMinutes() + m);
      if (t.getTime() < now + LEAD * 60000) return;
      out.push({ min: m, label: fmtTime(m) });
    }
    var i;
    if (fullDay()) {
      for (i = 0; i < 1440; i += SLOT) push(i);
    } else {
      if (c > 1440) {
        /* الفجر بتاع اليوم ده — المحل فاتح بعد نص الليل */
        for (i = 0; i + dur <= c - 1440; i += SLOT) push(i);
      }
      for (i = o; i < 1440 && i + dur <= c; i += SLOT) push(i);
    }
    out.sort(function (a, b) { return a.min - b.min; });
    return out;
  }

  function paintSlots() {
    var wrap = $('slotGrid'), note = $('slotNote');
    wrap.innerHTML = '';
    note.hidden = true;

    if (isClosedDay(state.day)) {
      note.hidden = false;
      note.textContent = 'المحل مقفول ' + dayLabel(state.day) + ' — اختار يوم تاني.';
      return;
    }
    var list = slotsFor(state.day);
    if (!list.length) {
      note.hidden = false;
      note.textContent = state.day === 0
        ? 'مفيش مواعيد فاضلة النهاردة. اختار بكرة.'
        : 'مفيش مواعيد فاضلة في اليوم ده.';
      return;
    }
    list.forEach(function (s) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'slot' + (s.min === state.slot ? ' is-on' : '');
      b.textContent = s.label;
      b.addEventListener('click', function () {
        state.slot = s.min;
        paintSlots(); paintTotal();
        $('formErr').hidden = true;
      });
      wrap.appendChild(b);
    });
  }

  function paintPlay() {
    var wrap = $('playChips');
    var d = device(state.deviceId);
    wrap.innerHTML = '';
    [['single', 'فردي'], ['multi', 'مالتي']].forEach(function (pair) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip' + (state.play === pair[0] ? ' is-on' : '');
      b.innerHTML = pair[1] + '<small>' + rate(d, pair[0]) + ' ' + CUR + ' / ساعة</small>';
      b.addEventListener('click', function () {
        state.play = pair[0];
        paintPlay(); paintDurations(); paintTotal();
      });
      wrap.appendChild(b);
    });
  }

  function paintDurations() {
    var wrap = $('durChips');
    var d = device(state.deviceId);
    var list = OPEN_ENDED ? DURATIONS.concat(['open']) : DURATIONS.slice();
    wrap.className = 'chips ' + (list.length % 2 === 0 ? 'chips--grid2' : 'chips--grid3');
    wrap.innerHTML = '';
    list.forEach(function (h) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip' + (h === state.duration ? ' is-on' : '');
      b.innerHTML = h === 'open'
        ? 'مفتوح<small>لحد 24 ساعة</small>'
        : durLabel(h) + '<small>' + money(rate(d, state.play) * h) + '</small>';
      b.addEventListener('click', function () {
        state.duration = h;
        state.slot = null;
        paintDurations(); paintSlots(); paintTotal();
      });
      wrap.appendChild(b);
    });
  }

  function paintTotal() {
    var d = device(state.deviceId);
    var tp = $('totalPrice');
    tp.classList.toggle('is-txt', !!(d && isOpenDur()));
    tp.textContent = !d
      ? 'اختار الجهاز'
      : isOpenDur() ? 'مفتوح — بيتحسب عند الإغلاق' : money(rate(d, state.play) * state.duration);
  }

  function selectDevice(id) {
    state.deviceId = id;
    state.slot = null;
    paintDevices(); paintDeviceChips(); paintPlay(); paintDurations(); paintSlots(); paintTotal();
    $('formErr').hidden = true;
  }

  /* ---------- live data from the shop ---------- */
  var live = { source: null, dataAt: null, rows: false, busy: false, timer: null, clock: null };
  var REFRESH_MS = 45000;
  var STALE_MS = 90000;   /* دقيقة ونص */
  var BLOCK_MS = (Number(S.staleBlockMinutes) || 3) * 60000;

  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function hhmm(mins) {
    var m = ((Number(mins) % 1440) + 1440) % 1440;
    return pad(Math.floor(m / 60)) + ':' + pad(m % 60);
  }
  function clockOf(ts) { var d = new Date(ts); return fmtTime(d.getHours() * 60 + d.getMinutes()); }
  function agoLabel(ms) {
    var m = Math.max(0, Math.floor(ms / 60000));
    if (m < 1) return '';
    if (m === 1) return 'دقيقة';
    if (m === 2) return 'دقيقتين';
    if (m <= 10) return m + ' دقائق';
    if (m < 60) return m + ' دقيقة';
    var h = Math.floor(m / 60);
    if (h === 1) return 'ساعة';
    if (h === 2) return 'ساعتين';
    return h <= 10 ? h + ' ساعات' : h + ' ساعة';
  }

  function parseTs(v) {
    var t = Date.parse(String(v || '').replace(/\.\d+/, ''));
    return isNaN(t) ? null : t;
  }
  function newestTs(rows) {
    var best = null;
    rows.forEach(function (r) {
      var t = parseTs(r.updated_at);
      if (t !== null && (best === null || t > best)) best = t;
    });
    return best;
  }

  /* المصدر اللي بيتعرض: أول مصدر في الترتيب عنده صفوف وحديث خلال sourceFreshMinutes،
     ولو مفيش مصدر حديث خد المصدر اللي أحدث updated_at. بيرجع {name, rows, ts} */
  function pickSource(all) {
    var bySrc = {}, names = [];
    all.forEach(function (r) {
      var s = String(r.source == null ? '' : r.source);
      if (!bySrc[s]) { bySrc[s] = []; names.push(s); }
      bySrc[s].push(r);
    });
    var order = SOURCES || names;
    var fresh = null, newest = null;
    order.forEach(function (name) {
      var list = bySrc[name];
      if (!list || !list.length) return;
      var ts = newestTs(list);
      if (ts !== null && Date.now() - ts <= FRESH_MS && !fresh) fresh = { name: name, rows: list, ts: ts };
      if (!newest || (ts !== null && (newest.ts === null || ts > newest.ts))) newest = { name: name, rows: list, ts: ts };
    });
    return fresh || newest;
  }

  function sbBase() { return String(SB.url).replace(/\/+$/, '') + '/rest/v1/'; }
  function sbHeaders() { return { apikey: SB.anonKey, Authorization: 'Bearer ' + SB.anonKey }; }
  function withTimeout(p, ms) {
    return new Promise(function (res, rej) {
      var t = setTimeout(function () { rej(new Error('timeout')); }, ms);
      p.then(function (v) { clearTimeout(t); res(v); }, function (e) { clearTimeout(t); rej(e); });
    });
  }
  function sbGet(table, query) {
    return fetch(sbBase() + table + '?' + query, { headers: sbHeaders(), cache: 'no-store' })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      });
  }

  /* "13:00" أو "13:00:00" أو "13" -> "13:00" */
  function hm(v) {
    var s = String(v == null ? '' : v).trim();
    var m = s.match(/^(\d{1,2})[:.](\d{2})/);
    if (m) return pad(Number(m[1])) + ':' + m[2];
    if (/^\d{1,2}$/.test(s)) return pad(Number(s)) + ':00';
    return '';
  }

  function applyShop(r) {
    if (!r) return;
    if (r.name) shop.name = r.name;
    if (r.area) shop.area = r.area;
    if (r.phone) shop.phone = String(r.phone);
    if (r.whatsapp) shop.whatsapp = String(r.whatsapp).replace(/\D/g, '');
    if (r.currency) CUR = r.currency;
    var o = hm(r.hours_open), c = hm(r.hours_close);
    if (o) hours.open = o;
    if (c) hours.close = c;
    if (Array.isArray(r.closed_days)) {
      CLOSED_DAYS = r.closed_days.map(Number).filter(function (n) { return n >= 0 && n <= 6; });
    }
    if (r.maps_url) shop.mapsUrl = r.maps_url;
  }

  function mapRow(r) {
    return {
      id: String(r.id),
      name: r.name || ('جهاز ' + r.id),
      type: r.type || '',
      note: r.note || '',
      single: Number(r.single) || 0,
      multi: Number(r.multi) || 0,
      available: String(r.status || '').toLowerCase() !== 'busy',
      busyUntil: r.busy_until || null
    };
  }

  function paintFresh() {
    var el = $('freshLine');
    if (!el) return;
    if (!SB) { el.hidden = true; return; }
    el.hidden = false;
    var stale = true, text;
    if (live.dataAt) {
      var age = Date.now() - live.dataAt;
      stale = age > STALE_MS;
      text = stale ? 'آخر تحديث من ' + (agoLabel(age) || 'دقيقة') : 'محدّث من المحل • ' + clockOf(live.dataAt);
    } else if (live.rows) {
      stale = false;
      text = 'محدّث من المحل';
    } else {
      text = 'مش قادر يحدّث من المحل دلوقتي';
    }
    el.classList.toggle('is-stale', stale);
    el.textContent = text;
    paintBlock();
  }

  /* لو البيانات اللي معروضة بقت أقدم من staleBlockMinutes بنقفل الحجز،
     عشان ما نحجزش جهاز مشغول. من غير supabase أو من غير أي بيانات
     وصلت من المحل خالص، الصفحة بتفضل شغالة من config زي ما هي. */
  function isStaleBlocked() {
    if (!SB || !live.rows || !live.dataAt) return false;
    /* بره مواعيد العمل، «مقفول دلوقتي» بتاخد الأولوية على تنبيه «الأجهزة مش محدثة»،
       عشان العميل ميشوفش المحل كأنه بايظ بدل ما يكون مقفول. جوه المواعيد التنبيه زي ما هو. */
    if (!isOpenNow()) return false;
    return Date.now() - live.dataAt > BLOCK_MS;
  }

  function ensureBlockCard() {
    var el = $('devBlock');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'devBlock';
    el.className = 'blocknote';
    el.hidden = true;
    document.getElementById('devices').appendChild(el);
    return el;
  }

  function paintBlock() {
    var blocked = isStaleBlocked();
    var card = ensureBlockCard();
    var bar = $('stickyBar');
    var barBtn = bar ? bar.querySelector('a.btn') : null;

    $('deviceList').hidden = blocked;
    $('book').hidden = blocked;
    card.hidden = !blocked;

    if (blocked) {
      var age = agoLabel(Date.now() - live.dataAt);
      card.innerHTML = '';
      var h = document.createElement('strong');
      h.textContent = 'حالة الأجهزة مش محدثة';
      var p = document.createElement('p');
      p.textContent = 'آخر تحديث من المحل كان قبل ' + (age || 'شوية') +
        '. عشان ما نحجزش جهاز مشغول، كلمنا على واتساب ونقولك إيه الفاضي دلوقتي.';
      var wa = document.createElement('a');
      wa.className = 'btn btn--wa';
      wa.href = waLink('عايز أحجز — إيه الأجهزة الفاضية دلوقتي؟');
      wa.target = '_blank';
      wa.rel = 'noopener';
      wa.textContent = 'واتساب المحل' + (shop.phone ? ' — ' + shop.phone : '');
      card.appendChild(h);
      card.appendChild(p);
      card.appendChild(wa);
      if (shop.phone) {
        var call = document.createElement('a');
        call.className = 'btn btn--ghost';
        call.href = 'tel:' + String(shop.phone).replace(/\s/g, '');
        call.textContent = 'كلم المحل';
        card.appendChild(call);
      }
    }

    if (barBtn) {
      if (blocked) {
        barBtn.href = waLink('عايز أحجز — إيه الأجهزة الفاضية دلوقتي؟');
        barBtn.target = '_blank';
        barBtn.rel = 'noopener';
        barBtn.textContent = 'كلم المحل';
      } else {
        barBtn.href = '#book';
        barBtn.removeAttribute('target');
        barBtn.removeAttribute('rel');
        barBtn.textContent = 'احجز دلوقتي';
      }
    }
  }

  function repaintAll() {
    paintShop(); paintDevices(); paintDeviceChips(); paintPlay(); paintDurations(); paintSlots(); paintTotal();
  }

  function reconcilePick() {
    var cur = device(state.deviceId);
    if (cur && cur.available !== false) return;
    var next = null;
    for (var i = 0; i < devices.length; i++) {
      if (devices[i].available !== false) { next = devices[i].id; break; }
    }
    state.deviceId = next;
    state.slot = null;
  }

  function refreshLive() {
    if (!SB || live.busy) return;
    live.busy = true;
    var devP = withTimeout(sbGet('devices', 'select=id,source,name,type,note,single,multi,status,busy_until,updated_at&order=sort,id'), 12000);
    var shopP = withTimeout(sbGet('shop', 'select=name,area,phone,whatsapp,hours_open,hours_close,closed_days,currency,maps_url&limit=1'), 12000)
      .catch(function () { return null; });

    Promise.all([devP, shopP]).then(function (res) {
      var pick = pickSource(Array.isArray(res[0]) ? res[0] : []);
      if (!pick) throw new Error('no rows');
      var list = pick.rows.map(mapRow).filter(function (d) { return d.name; });
      if (!list.length) throw new Error('empty');
      devices = list;
      live.source = pick.name;
      live.dataAt = pick.ts;
      live.rows = true;
      if (Array.isArray(res[1]) && res[1][0]) applyShop(res[1][0]);
      reconcilePick();
      repaintAll();
    }).catch(function () {
      /* السيرفر مش راد — نسيب آخر بيانات شغالة (أو اللي في config.js) زي ما هي */
    }).then(function () {
      live.busy = false;
      paintFresh();
    });
  }

  function startLive() {
    if (!SB) return;
    paintFresh();
    function stop() {
      if (live.timer) { clearInterval(live.timer); live.timer = null; }
      if (live.clock) { clearInterval(live.clock); live.clock = null; }
    }
    function run() {
      stop();
      live.timer = setInterval(refreshLive, REFRESH_MS);
      live.clock = setInterval(paintFresh, 15000);
      refreshLive();
    }
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') run(); else stop();
    });
    run();
  }

  /* ---------- form ---------- */
  function normalizePhone(v) {
    var s = String(v || '')
      .replace(/[\u0660-\u0669]/g, function (c) { return String(c.charCodeAt(0) - 0x0660); })
      .replace(/[\u06F0-\u06F9]/g, function (c) { return String(c.charCodeAt(0) - 0x06F0); })
      .replace(/[\s\-()]/g, '');
    if (s.indexOf('+20') === 0) s = '0' + s.slice(3);
    else if (s.indexOf('0020') === 0) s = '0' + s.slice(4);
    else if (s.indexOf('20') === 0 && s.length === 12) s = '0' + s.slice(2);
    return s;
  }
  function validPhone(p) { return /^01[0125]\d{8}$/.test(p); }

  /* كود الحجز: 6 حروف/أرقام عشوائية من أبجدية من غير الحروف والأرقام اللي بتتلخبط
     في الكلام أو الكتابة (مفيش O ولا 0 ولا I ولا 1). 32 أس 6 احتمال، يعني التصادم
     في يوم شغل عادي مستحيل عمليًا. */
  var REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  function refCode() {
    var out = '', buf = null, i, n;
    try {
      buf = new Uint8Array(6);
      (window.crypto || window.msCrypto).getRandomValues(buf);
    } catch (e) { buf = null; }
    for (i = 0; i < 6; i++) {
      n = buf ? buf[i] : Math.floor(Math.random() * 256);
      out += REF_ALPHABET.charAt(n % REF_ALPHABET.length);
    }
    return out;
  }

  /* تاريخ الموعد بيتحسب من وقت الموعد نفسه مش من وقت ما العميل دوس.
     المواعيد بعد نص الليل (زي 1 ص والمحل فاتح لـ 7 ص) بترجع اليوم اللي بعده. */
  function slotDate() {
    if (state.slot === null) return null;
    var t = dayStart(state.day);
    t.setMinutes(t.getMinutes() + state.slot);
    return t;
  }

  function collect() {
    var d = device(state.deviceId);
    var name = $('custName').value.trim().replace(/\s+/g, ' ');
    var phone = normalizePhone($('custPhone').value);
    var sd = slotDate();
    return {
      device: d,
      name: name,
      phone: phone,
      day: dayLabel(state.day),
      date: dayDate(state.day),
      time: state.slot === null ? '' : fmtTime(state.slot),
      bookDate: sd ? ymd(sd) : ymd(dayStart(state.day)),
      bookTime: state.slot === null ? '' : hhmm(state.slot),
      play: playLabel(state.play),
      duration: state.duration,
      durationH: isOpenDur() ? 0 : state.duration,
      total: isOpenDur() ? 0 : rate(d, state.play) * state.duration,
      ref: refCode()
    };
  }

  function message(b) {
    return [
      'طلب حجز — ' + (shop.name || ''),
      'الجهاز: ' + (b.device.type ? b.device.type + ' — ' : '') + b.device.name,
      'اللعب: ' + b.play,
      'اليوم: ' + b.day + (b.date ? ' ' + b.date : ''),
      'الساعة: ' + b.time,
      'المدة: ' + durLabel(b.duration),
      'التقدير: ' + (b.duration === 'open' ? 'بيتحسب عند الإغلاق' : money(b.total)),
      'الاسم: ' + b.name,
      'الموبايل: ' + b.phone,
      'كود الطلب: ' + b.ref
    ].join('\n');
  }
  function waLink(text) {
    var num = String(shop.whatsapp || '').replace(/\D/g, '');
    return 'https://wa.me/' + num + '?text=' + encodeURIComponent(text);
  }

  /* بيسجّل الحجز عند المحل. بيرجع true/false ومش بيرمي خطأ أبدًا. */
  function postBooking(b) {
    if (!SB) return Promise.resolve(false);
    var h = sbHeaders();
    h['Content-Type'] = 'application/json';
    h.Prefer = 'return=minimal';
    var row = {
      ref: b.ref,
      name: b.name,
      phone: b.phone,
      device_id: b.device.id,
      device_name: b.device.name,
      device_type: b.device.type || null,
      play: state.play,
      book_date: b.bookDate,
      book_time: b.bookTime,
      duration_h: b.durationH,
      total: b.total,
      /* الحجز بيتسجل باسم الصفحة نفسها مش باسم مصدر الأجهزة المعروضة،
         عشان البرنامج ميعتبرهوش حجز تجربة مهما كان مصدر الأجهزة */
      source: 'shop'
    };
    return withTimeout(fetch(sbBase() + 'bookings', {
      method: 'POST',
      headers: h,
      body: JSON.stringify(row),
      keepalive: true
    }).then(function (r) { return r.ok; }), 8000).catch(function () { return false; });
  }

  function showError(msg) {
    var err = $('formErr');
    err.textContent = msg;
    err.hidden = false;
    err.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function paintSuccess(b) {
    var sum = $('summary');
    sum.innerHTML = '';
    [
      ['الجهاز', (b.device.type ? b.device.type + ' — ' : '') + b.device.name],
      ['اللعب', b.play],
      ['اليوم', b.day + (b.date ? ' • ' + b.date : '')],
      ['الساعة', b.time],
      ['المدة', durLabel(b.duration)],
      ['التقدير', b.duration === 'open' ? 'بيتحسب عند الإغلاق' : money(b.total)],
      ['الاسم', b.name],
      ['الموبايل', b.phone],
      ['كود الطلب', b.ref]
    ].forEach(function (r) {
      var div = document.createElement('div');
      var dt = document.createElement('dt'); dt.textContent = r[0];
      var dd = document.createElement('dd'); dd.textContent = r[1];
      div.appendChild(dt); div.appendChild(dd);
      sum.appendChild(div);
    });
    var link = waLink(message(b));
    $('waBtn').href = link;
    $('book').hidden = true;
    $('devices').hidden = true;
    $('success').hidden = false;
    $('stickyBar').classList.add('is-hidden');
    $('success').scrollIntoView({ behavior: 'smooth', block: 'start' });
    return link;
  }

  $('bookForm').addEventListener('submit', function (e) {
    e.preventDefault();
    if (isStaleBlocked()) { showError('حالة الأجهزة مش محدثة دلوقتي — كلم المحل على واتساب.'); return; }
    if (!state.deviceId) { showError('اختار الجهاز الأول.'); return; }
    if (state.slot === null) { showError('اختار الساعة اللي تناسبك.'); return; }
    var b = collect();
    if (b.name.length < 2) { showError('اكتب اسمك.'); return; }
    if (!validPhone(b.phone)) { showError('الرقم مش مظبوط — اكتبه كده: 01012345678'); return; }

    try {
      localStorage.setItem('euro_name', b.name);
      localStorage.setItem('euro_phone', b.phone);
    } catch (err) {}

    var link = paintSuccess(b);

    /* من غير سيرفر: نفس السلوك القديم بالظبط */
    if (!SB) {
      setTimeout(function () { window.location.href = link; }, 320);
      return;
    }

    /* بنسجّل الحجز عند المحل، وفي كل الحالات (نجح أو فشل) بنروح واتساب */
    var moved = false;
    var go = function () {
      if (moved) return;
      moved = true;
      window.location.href = link;
    };
    setTimeout(go, 2500);
    postBooking(b).then(go, go);
  });

  $('againBtn').addEventListener('click', function () {
    $('success').hidden = true;
    $('book').hidden = false;
    $('devices').hidden = false;
    $('stickyBar').classList.remove('is-hidden');
    state.slot = null;
    paintSlots(); paintTotal();
    paintBlock();
    document.getElementById('book').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  if ('IntersectionObserver' in window) {
    var bar = $('stickyBar');
    new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!$('success').hidden) return;
        bar.classList.toggle('is-hidden', en.isIntersecting);
      });
    }, { threshold: 0.12 }).observe($('book'));
  }

  /* ---------- boot ---------- */
  paintShop();
  paintDevices();

  var first = null;
  for (var i = 0; i < devices.length; i++) {
    if (devices[i].available !== false) { first = devices[i].id; break; }
  }
  state.deviceId = first;
  state.day = 0;
  if (isClosedDay(0) || slotsFor(0).length === 0) {
    for (var j = 1; j < DAYS; j++) {
      if (!isClosedDay(j) && slotsFor(j).length) { state.day = j; break; }
    }
  }

  paintDeviceChips(); paintDates(); paintPlay(); paintDurations(); paintSlots(); paintTotal();

  startLive();

  try {
    var n = localStorage.getItem('euro_name');
    var p = localStorage.getItem('euro_phone');
    if (n) $('custName').value = n;
    if (p) $('custPhone').value = p;
  } catch (err) {}

  /* screenshot hook — not linked from the page */
  if (location.search.indexOf('preview=success') !== -1) {
    $('custName').value = 'أحمد سيد';
    $('custPhone').value = '01012345678';
    var list = slotsFor(state.day);
    if (list.length) state.slot = list[2] ? list[2].min : list[0].min;
    state.play = 'multi';
    state.duration = 2;
    paintPlay(); paintDurations(); paintSlots(); paintTotal();
    paintSuccess(collect());
    $('stickyBar').style.display = 'none';
  }
})();
