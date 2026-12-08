(function () {
  'use strict';

  var S = window.EURO_SHOP || {};
  var shop = S.shop || {};
  var hours = S.hours || {};
  var booking = S.booking || {};
  var devices = (S.devices || []).filter(function (d) { return d && d.name; });

  var SLOT = Number(booking.slotMinutes) || 30;
  var DURATIONS = (booking.durations || [1, 2, 3]).map(Number);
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
  function openMin() { return toMin(hours.open || '13:00'); }
  function closeMin() {
    var o = openMin(), c = toMin(hours.close || '03:00');
    return c <= o ? c + 1440 : c;
  }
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
    var o = openMin(), c = closeMin();
    if (c > 1440) return m >= o || m < c - 1440;
    return m >= o && m < c;
  }
  function device(id) {
    for (var i = 0; i < devices.length; i++) if (devices[i].id === id) return devices[i];
    return null;
  }
  function rate(d, play) {
    if (!d) return 0;
    var v = play === 'multi' ? d.multi : d.single;
    return Number(v) || 0;
  }
  function durLabel(h) { return h === 1 ? 'ساعة' : h === 2 ? 'ساعتين' : h + ' ساعات'; }
  function playLabel(p) { return p === 'multi' ? 'مالتي' : 'فردي'; }

  /* ---------- header ---------- */
  function paintShop() {
    var name = shop.name || 'حجز أجهزة';
    document.title = 'حجز جهاز — ' + name;
    $('shopName').textContent = name;
    $('shopArea').textContent = shop.area || '';
    $('footShop').textContent = name + (shop.area ? ' • ' + shop.area : '');
    $('hoursLabel').textContent = fmtTime(openMin()) + ' — ' + fmtTime(closeMin());

    var best = null, count = 0;
    devices.forEach(function (d) {
      if (d.available === false) return;
      count++;
      var p = rate(d, 'single');
      if (best === null || p < best) best = p;
    });
    $('fromPrice').textContent = best === null ? '—' : money(best);
    $('stickyPrice').textContent = best === null ? '—' : 'من ' + best;
    $('deviceCount').textContent = count;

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
        '<span class="dev__note">' + esc((d.type ? d.type + ' • ' : '') + (d.note || '')) + '</span>' +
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

  function slotsFor(offset) {
    var base = dayStart(offset), o = openMin(), c = closeMin(), out = [];
    var now = Date.now();
    for (var m = o; m + state.duration * 60 <= c; m += SLOT) {
      var t = new Date(base.getTime());
      t.setMinutes(t.getMinutes() + m);
      if (t.getTime() < now + LEAD * 60000) continue;
      out.push({ min: m, label: fmtTime(m) });
    }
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
    wrap.innerHTML = '';
    DURATIONS.forEach(function (h) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip' + (h === state.duration ? ' is-on' : '');
      b.innerHTML = durLabel(h) + '<small>' + (d ? money(rate(d, state.play) * h) : ' ') + '</small>';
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
    $('totalPrice').textContent = d ? money(rate(d, state.play) * state.duration) : 'اختار الجهاز';
  }

  function selectDevice(id) {
    state.deviceId = id;
    state.slot = null;
    paintDevices(); paintDeviceChips(); paintPlay(); paintDurations(); paintSlots(); paintTotal();
    $('formErr').hidden = true;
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

  function refCode() {
    return Date.now().toString(36).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(-4);
  }

  function collect() {
    var d = device(state.deviceId);
    var name = $('custName').value.trim().replace(/\s+/g, ' ');
    var phone = normalizePhone($('custPhone').value);
    return {
      device: d,
      name: name,
      phone: phone,
      day: dayLabel(state.day),
      date: dayDate(state.day),
      time: state.slot === null ? '' : fmtTime(state.slot),
      play: playLabel(state.play),
      duration: state.duration,
      total: rate(d, state.play) * state.duration,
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
      'التقدير: ' + money(b.total),
      'الاسم: ' + b.name,
      'الموبايل: ' + b.phone,
      'كود الطلب: ' + b.ref
    ].join('\n');
  }
  function waLink(text) {
    var num = String(shop.whatsapp || '').replace(/\D/g, '');
    return 'https://wa.me/' + num + '?text=' + encodeURIComponent(text);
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
      ['التقدير', money(b.total)],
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
    setTimeout(function () { window.location.href = link; }, 320);
  });

  $('againBtn').addEventListener('click', function () {
    $('success').hidden = true;
    $('book').hidden = false;
    $('devices').hidden = false;
    $('stickyBar').classList.remove('is-hidden');
    state.slot = null;
    paintSlots(); paintTotal();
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
