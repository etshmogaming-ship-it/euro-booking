(function () {
  'use strict';

  var S = window.EURO_SHOP || {};
  var shop = S.shop || {};
  var SB = (S.supabase && S.supabase.url && S.supabase.anonKey) ? S.supabase : null;

  var PIN_KEY = 'euro_till_pin';
  var WAIT_KEY = 'euro_till_waiting';
  var START_KEY = 'euro_till_starts';
  var MODE_KEY = 'euro_till_modes';
  var REFRESH_MS = 20000;     /* البرنامج بيحدّث كل 30 ثانية، والصفحة بتسأل كل 20 */
  var STALE_MS = 75000;
  var DUE_STALE_MS = 180000;
  var WAIT_MAX_MS = 12 * 3600 * 1000;

  var state = {
    pin: '',
    data: null,
    lastOk: 0,
    busy: false,
    closing: false,
    blocked: false,       /* واقفين على شاشة الكود — مفيش سؤال للسيرفر */
    sheetDev: null,
    method: 'كاش',
    waiting: {},          /* sess_id -> { at, device, total, paid } */
    starts: {},           /* device_id -> { at, name, mode } */
    modes: {},            /* device_id -> { at, to, sess } — تحويل مستني الكمبيوتر */
    totals: null,         /* أرقام اليوم والوردية من البرنامج */
    totAt: 0,             /* وقت حساب الأرقام */
    modeDev: null,
    modeTo: '',
    switching: false,
    startDev: null,
    startMode: 'فردي',
    startPlan: '',
    starting: false,
    durNodes: [],
    poll: null,
    tick: null
  };

  function $(id) { return document.getElementById(id); }
  function mk(tag, cls, txt) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt != null) n.textContent = txt;
    return n;
  }
  function show(node, on) { node.hidden = !on; }

  /* ---------------- storage ---------------- */
  function readPin() { try { return localStorage.getItem(PIN_KEY) || ''; } catch (e) { return ''; } }
  function savePin(v) { try { localStorage.setItem(PIN_KEY, v); } catch (e) {} }
  function dropPin() { try { localStorage.removeItem(PIN_KEY); } catch (e) {} }
  function readWaiting() {
    try { return JSON.parse(localStorage.getItem(WAIT_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function saveWaiting() {
    try { localStorage.setItem(WAIT_KEY, JSON.stringify(state.waiting)); } catch (e) {}
  }
  function readStarts() {
    try { return JSON.parse(localStorage.getItem(START_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function saveStarts() {
    try { localStorage.setItem(START_KEY, JSON.stringify(state.starts)); } catch (e) {}
  }
  function readModes() {
    try { return JSON.parse(localStorage.getItem(MODE_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function saveModes() {
    try { localStorage.setItem(MODE_KEY, JSON.stringify(state.modes)); } catch (e) {}
  }

  /* ---------------- formatting ---------------- */
  function num(v) {
    if (v == null || v === '') return NaN;
    var s = String(v)
      .replace(/[\u0660-\u0669]/g, function (c) { return String(c.charCodeAt(0) - 0x0660); })
      .replace(/[\u06F0-\u06F9]/g, function (c) { return String(c.charCodeAt(0) - 0x06F0); })
      .replace(/[,\s]/g, '');
    return Number(s);
  }
  function plain(n) {
    var v = Number(n);
    if (!isFinite(v)) return '0';
    return String(Math.round(v * 100) / 100);
  }
  function money(n) {
    var v = Number(n);
    if (!isFinite(v)) return '—';
    return plain(v) + ' ج';
  }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function clock(d) {
    var h = d.getHours(), m = d.getMinutes(), h12 = h % 12;
    if (h12 === 0) h12 = 12;
    return h12 + ':' + pad(m) + ' ' + (h < 12 ? 'ص' : 'م');
  }
  function parseDate(v) {
    if (!v) return null;
    var d = new Date(v);
    return isNaN(d.getTime()) ? null : d;
  }
  function durText(ms) {
    if (!isFinite(ms) || ms < 0) ms = 0;
    var total = Math.floor(ms / 60000), h = Math.floor(total / 60), m = total % 60;
    if (total < 1) return 'أقل من دقيقة';
    if (h && m) return h + ' س ' + m + ' د';
    if (h) return h + ' س';
    return m + ' د';
  }
  function ago(ms) {
    var m = Math.max(0, Math.floor(ms / 60000));
    if (m < 1) return '';
    if (m === 1) return 'دقيقة';
    if (m === 2) return 'دقيقتين';
    if (m <= 10) return m + ' دقايق';
    if (m < 60) return m + ' دقيقة';
    var h = Math.floor(m / 60);
    if (h === 1) return 'ساعة';
    if (h === 2) return 'ساعتين';
    return h + ' ساعات';
  }
  function elapsed(dev) {
    var st = parseDate(dev && dev.started_at);
    if (!st) return 0;
    return Math.max(0, Date.now() - st.getTime());
  }
  function uuid() {
    try {
      if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    } catch (e) {}
    var b = new Uint8Array(16);
    try { (window.crypto || window.msCrypto).getRandomValues(b); } catch (e) {
      for (var i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
    }
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    var h = [];
    for (var j = 0; j < 16; j++) h.push(pad(b[j].toString(16)));
    var s = h.join('');
    return s.slice(0, 8) + '-' + s.slice(8, 12) + '-' + s.slice(12, 16) + '-' + s.slice(16, 20) + '-' + s.slice(20);
  }

  /* ---------------- api ---------------- */
  function rpc(name, body) {
    var url = String(SB.url).replace(/\/+$/, '') + '/rest/v1/rpc/' + name;
    return fetch(url, {
      method: 'POST',
      headers: {
        apikey: SB.anonKey,
        Authorization: 'Bearer ' + SB.anonKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.json().then(function (j) {
        return { status: r.status, ok: r.ok, data: j };
      }, function () {
        return { status: r.status, ok: r.ok, data: null };
      });
    }, function () {
      return { status: 0, ok: false, data: null, net: true };
    });
  }
  function first(d) { return Array.isArray(d) ? (d[0] || null) : d; }

  /* ---------------- gate ---------------- */
  function gateMsg(text, cls) {
    var n = $('gateMsg');
    n.textContent = text;
    n.className = 'gate__msg' + (cls ? ' ' + cls : '');
  }
  function showGate() {
    state.blocked = true;
    $('app').hidden = true;
    $('gate').hidden = false;
    stopPoll();
    try { $('pinInput').value = ''; } catch (e) {}
  }
  function showApp() {
    state.blocked = false;
    $('gate').hidden = true;
    $('app').hidden = false;
    startPoll();
  }
  function pinFailed(err) {
    dropPin();
    state.pin = '';
    state.data = null;
    if (err === 'none') {
      gateMsg('لسه مفيش كود متظبط في البرنامج. افتح البرنامج على الكمبيوتر ← الإعدادات ← شاشة الموبايل، وحط كود من 4 لـ 8 أرقام، وبعدين ادخل بيه هنا.', 'is-warn');
    } else if (err === 'locked') {
      gateMsg('محاولات كتير غلط. الشاشة مقفولة 10 دقايق — استنى شوية وجرب تاني.', 'is-warn');
    } else {
      gateMsg('الكود غلط. جرب تاني.', 'is-bad');
    }
    showGate();
  }
  function notEnabled() {
    dropPin();
    state.pin = '';
    gateMsg('الشاشة لسه مش متشغلة. محتاجة حاجة واحدة تتعمل مرة واحدة على الكمبيوتر: تشغيل ملف phone_till_1.5.17.sql في سوبابيز. بعدها حط الكود من البرنامج.', 'is-warn');
    $('gateHint').textContent = 'الملف جاي مع نسخة 1.5.17 من البرنامج. تشغيله مش بيمسح أي بيانات.';
    showGate();
  }
  function offline() {
    if (!state.data) {
      gateMsg('مش قادر يوصل للسيرفر. اتأكد من النت وجرب تاني.', 'is-bad');
      showGate();
      return;
    }
    paintFresh(true);
  }

  /* ---------------- load ---------------- */
  function load() {
    if (!SB) {
      gateMsg('الصفحة مش متظبطة: مفيش بيانات اتصال في config.js.', 'is-bad');
      showGate();
      return;
    }
    if (!state.pin || state.blocked || state.busy) return;
    state.busy = true;
    rpc('phone_state', { p_pin: state.pin }).then(function (res) {
      state.busy = false;
      if (res.status === 404) { notEnabled(); return; }
      if (res.net || !res.status) { offline(); return; }
      var d = first(res.data);
      if (!d || d.ok !== true) { pinFailed(d && d.error); return; }
      state.data = d;
      state.lastOk = Date.now();
      pruneWaiting(d);
      pruneStarts(d);
      pruneModes(d);
      showApp();
      render();
    });
  }

  function pruneWaiting(d) {
    var live = {}, list = (d && d.devices) || [];
    list.forEach(function (dev) {
      if (dev.status === 'busy') live[waitKey(dev)] = 1;
    });
    var now = Date.now(), changed = false;
    Object.keys(state.waiting).forEach(function (k) {
      var w = state.waiting[k];
      if (!live[k] || !w || now - (w.at || 0) > WAIT_MAX_MS) {
        delete state.waiting[k];
        changed = true;
      }
    });
    if (changed) saveWaiting();
  }
  function pruneStarts(d) {
    var list = (d && d.devices) || [], busy = {}, now = Date.now(), changed = false;
    list.forEach(function (dev) { if (dev.status === 'busy') busy[String(dev.id)] = 1; });
    Object.keys(state.starts).forEach(function (id) {
      var st = state.starts[id];
      if (busy[id] || !st || now - (st.at || 0) > WAIT_MAX_MS) { delete state.starts[id]; changed = true; }
    });
    if (changed) saveStarts();
  }
  function waitKey(dev) {
    return dev && dev.sess_id != null ? String(dev.sess_id) : 'dev:' + (dev && dev.id);
  }
  /* تحويل مطلوب من الموبايل ولسه مستني الكمبيوتر: بيتشال أول ما البرنامج
     ينفذه (النظام بيتغير)، أو الجلسة تقفل، أو الجهاز يتغير. */
  function pruneModes(d) {
    var list = (d && d.devices) || [], byId = {}, now = Date.now(), changed = false;
    list.forEach(function (dev) { byId[String(dev.id)] = dev; });
    Object.keys(state.modes).forEach(function (id) {
      var m = state.modes[id], dev = byId[id];
      if (!m || !dev || dev.status !== 'busy' || now - (m.at || 0) > WAIT_MAX_MS ||
          dev.mode === m.to ||
          (m.sess != null && dev.sess_id != null && String(m.sess) !== String(dev.sess_id))) {
        delete state.modes[id];
        changed = true;
      }
    });
    if (changed) saveModes();
  }

  /* ---------------- render ---------------- */
  function render() {
    var d = state.data || {};
    var list = d.devices || [];
    var busy = [], free = [];
    list.forEach(function (dev) { (dev.status === 'busy' ? busy : free).push(dev); });

    $('statBusy').textContent = busy.length;
    $('statFree').textContent = free.length;
    var localCloses = Object.keys(state.waiting).length;
    var localStarts = Object.keys(state.starts).length;
    $('statPending').textContent = Math.max(localCloses, Number(d.pending) || 0) + localStarts
      + Object.keys(state.modes).length;

    paintTotals(d);

    var wrap = $('busyList');
    wrap.innerHTML = '';
    state.durNodes = [];
    busy.forEach(function (dev) { wrap.appendChild(devCard(dev)); });
    show($('busyEmpty'), busy.length === 0);

    var fw = $('freeList');
    fw.innerHTML = '';
    free.forEach(function (dev) { fw.appendChild(freeRow(dev)); });
    $('freeHint').textContent = '';
    show($('freePanel'), free.length > 0);

    paintFresh(false);
    paintClock();
  }

  function devCard(dev) {
    var card = mk('div', 'dev');
    var top = mk('div', 'dev__top');
    top.appendChild(mk('span', 'dev__name', dev.name || ('جهاز ' + dev.id)));
    if (dev.type) top.appendChild(mk('span', 'badge ' + (/ps5/i.test(dev.type) ? 'badge--ps5' : (/ps4/i.test(dev.type) ? 'badge--ps4' : '')), dev.type));
    var w = state.waiting[waitKey(dev)];
    if (w) {
      var st = mk('span', 'state state--wait');
      st.appendChild(mk('i'));
      st.appendChild(document.createTextNode('اتقفل من هنا'));
      top.appendChild(st);
    } else {
      var st2 = mk('span', 'state');
      st2.appendChild(mk('i'));
      st2.appendChild(mk('i'));
      st2.appendChild(document.createTextNode('مشغول'));
      top.appendChild(st2);
    }
    card.appendChild(top);

    var lines = mk('div', 'dev__lines');
    var l1 = mk('div');
    l1.appendChild(document.createTextNode('النظام: '));
    l1.appendChild(mk('b', null, dev.mode || '—'));
    l1.appendChild(document.createTextNode(' — سعر الساعة: '));
    l1.appendChild(mk('b', null, money(dev.rate)));
    lines.appendChild(l1);

    var l2 = mk('div');
    l2.appendChild(document.createTextNode('بدأت: '));
    var stAt = parseDate(dev.started_at);
    l2.appendChild(mk('b', null, stAt ? clock(stAt) : '—'));
    if (dev.user) {
      l2.appendChild(document.createTextNode(' — '));
      l2.appendChild(mk('b', null, dev.user));
    }
    lines.appendChild(l2);

    var l3 = mk('div');
    l3.appendChild(document.createTextNode('المدة: '));
    var durNode = mk('b', null, durText(elapsed(dev)));
    l3.appendChild(durNode);
    lines.appendChild(l3);
    state.durNodes.push({ node: durNode, dev: dev });

    if (dev.busy_until) {
      var bu = parseDate(dev.busy_until);
      if (bu) {
        var l4 = mk('div');
        l4.appendChild(document.createTextNode('متفق لحد: '));
        l4.appendChild(mk('b', null, clock(bu)));
        lines.appendChild(l4);
      }
    }

    var due = mk('div', 'dev__due');
    due.appendChild(document.createTextNode('الحساب لحد دلوقتي: '));
    due.appendChild(mk('b', null, money(dev.due)));
    lines.appendChild(due);
    card.appendChild(lines);

    if (w) {
      card.appendChild(mk('p', 'dev__warn', 'اتسجل من الشاشة دي ومستني الكمبيوتر يطبقه. متقفلوش تاني من هنا.'));
    } else {
      var dueAt = parseDate(dev.due_at);
      if (dueAt && Date.now() - dueAt.getTime() > DUE_STALE_MS) {
        card.appendChild(mk('p', 'dev__warn', 'البرنامج مش محدّث من ' + (ago(Date.now() - dueAt.getTime()) || 'شوية') + ' — المبلغ آخر حاجة وصلت.'));
      }
      var mo = state.modes[String(dev.id)];
      if (mo) {
        card.appendChild(mk('p', 'dev__warn', 'اتحوّل من هنا لـ' + mo.to + ' — مستني الكمبيوتر.'));
      }
      var acts = mk('div', 'dev__actions');
      var btn = mk('button', 'btn btn--red', 'إنهاء ودفع');
      btn.type = 'button';
      btn.addEventListener('click', function () { openSheet(dev); });
      acts.appendChild(btn);
      if (!mo) {
        var mb = mk('button', 'btn btn--ghost', 'تحويل لـ' + (dev.mode === 'مالتي' ? 'فردي' : 'مالتي'));
        mb.type = 'button';
        mb.addEventListener('click', function () { openMode(dev); });
        acts.appendChild(mb);
      }
      card.appendChild(acts);
    }
    return card;
  }

  function freeRow(dev) {
    var row = mk('div', 'free');
    var main = mk('div', 'free__main');
    main.appendChild(mk('span', 'dot'));
    main.appendChild(mk('b', null, dev.name || ('جهاز ' + dev.id)));
    if (dev.type) main.appendChild(mk('small', null, dev.type));
    row.appendChild(main);

    if (state.starts[String(dev.id)]) {
      row.className = 'free is-wait';
      row.appendChild(mk('small', 'free__wait', 'مستني الكمبيوتر'));
      return row;
    }
    var b = mk('button', 'btn btn--blue', 'تشغيل');
    b.type = 'button';
    b.addEventListener('click', function () { openStart(dev); });
    row.appendChild(b);
    return row;
  }

  function paintFresh(isOff) {
    var line = $('freshLine');
    line.hidden = false;
    if (isOff || !state.lastOk) {
      line.className = 'fresh is-off';
      line.textContent = 'مش قادر يوصل للسيرفر — بيعرض آخر حاجة معروفة';
      $('clockSub').textContent = 'مش متصل';
      return;
    }
    var age = Date.now() - state.lastOk;
    if (age > STALE_MS) {
      line.className = 'fresh is-stale';
      line.textContent = 'آخر تحديث قبل ' + (ago(age) || 'شوية') + ' — بحاول تاني';
    } else {
      line.className = 'fresh';
      line.textContent = 'محدّث من المحل • ' + clock(new Date(state.lastOk));
    }
    $('clockSub').textContent = 'تحديث ' + clock(new Date(state.lastOk));
  }
  function paintClock() { $('clockNow').textContent = clock(new Date()); }

  /* ---------------- close sheet ---------------- */
  function openSheet(dev) {
    state.sheetDev = dev;
    state.method = 'كاش';
    var title = 'إنهاء جلسة ' + (dev.name || ('جهاز ' + dev.id));
    if (dev.type) title += ' ' + dev.type;
    if (dev.mode) title += ' (' + dev.mode + ')';
    $('sheetTitle').textContent = title;
    $('sheetMins').textContent = durText(elapsed(dev));
    $('sheetDue').textContent = money(dev.due);
    $('sheetTotal').textContent = money(dev.due);
    $('custPhone').value = '';
    $('paidInput').value = plain(dev.due);
    $('splitCheck').checked = false;
    $('splitInputs').hidden = true;
    $('splitCash').value = '';
    $('splitTransfer').value = '';
    $('sheetErr').hidden = true;
    $('confirmBtn').disabled = false;
    var dueAt = parseDate(dev.due_at);
    var stale = dueAt && Date.now() - dueAt.getTime() > DUE_STALE_MS;
    $('sheetNote').hidden = !stale;
    $('sheetNote').textContent = stale
      ? 'البرنامج مش محدّث من ' + (ago(Date.now() - dueAt.getTime()) || 'شوية') + '. المبلغ ده آخر حاجة وصلت، والبرنامج بيراجع الحساب لما يستلم القفل.'
      : '';
    paintMethods();
    show($('sheetWrap'), true);
  }
  function closeSheet() {
    state.sheetDev = null;
    show($('sheetWrap'), false);
  }
  function paintMethods() {
    var chips = $('methodChips').children;
    for (var i = 0; i < chips.length; i++) {
      var on = chips[i].getAttribute('data-method') === state.method;
      chips[i].className = 'chip' + (on ? ' is-on' : '');
    }
    var split = state.method === 'مقسوم';
    show($('splitInputs'), split);
    $('paidInput').disabled = split || state.method === 'آجل';
    $('paidLabel').textContent = state.method === 'آجل'
      ? 'المبلغ المتحصل (آجل = صفر)'
      : (split ? 'الإجمالي (من الخانتين)' : 'المبلغ المتحصل');
    if (state.method === 'آجل') $('paidInput').value = '0';
    else if (split) $('paidInput').value = plain(splitTotal());
    else if ($('paidInput').value === '0') $('paidInput').value = plain(state.sheetDev ? state.sheetDev.due : 0);
  }
  function splitTotal() {
    var c = num($('splitCash').value), t = num($('splitTransfer').value);
    return (isFinite(c) ? c : 0) + (isFinite(t) ? t : 0);
  }

  function confirmClose() {
    var dev = state.sheetDev;
    if (!dev || state.closing) return;
    var method = state.method;
    var paid;
    if (method === 'آجل') paid = 0;
    else if (method === 'مقسوم') paid = splitTotal();
    else paid = num($('paidInput').value);

    if (!isFinite(paid) || paid < 0) { sheetErr('اكتب مبلغ صح.'); return; }
    if (method === 'مقسوم' && paid <= 0) { sheetErr('اكتب الكاش والتحويل.'); return; }

    var phone = String($('custPhone').value || '').replace(/\s|-/g, '');
    var notes = [];
    if (phone) notes.push('موبايل: ' + phone);
    if (method === 'مقسوم') {
      var c = num($('splitCash').value), t = num($('splitTransfer').value);
      notes.push('كاش ' + plain(isFinite(c) ? c : 0) + ' + تحويل ' + plain(isFinite(t) ? t : 0));
    }

    state.closing = true;
    $('confirmBtn').disabled = true;
    $('sheetErr').hidden = true;

    rpc('phone_close', {
      p_pin: state.pin,
      p_client_id: uuid(),
      p_device_id: String(dev.id),
      p_sess_id: dev.sess_id == null ? null : Number(dev.sess_id),
      p_closed_at: new Date().toISOString(),
      p_total: Number(dev.due) || 0,
      p_paid: paid,
      p_method: method,
      p_note: notes.length ? notes.join(' — ') : null
    }).then(function (res) {
      state.closing = false;
      $('confirmBtn').disabled = false;
      if (res.status === 404) { closeSheet(); notEnabled(); return; }
      if (res.net || !res.status) { sheetErr('مفيش نت. القفل مش اتسجل — جرب تاني لما النت يرجع.'); return; }
      var d = first(res.data);
      if (!d || d.ok !== true) {
        var e = d && d.error;
        if (e === 'bad' || e === 'locked' || e === 'none') { closeSheet(); pinFailed(e); return; }
        sheetErr('مقدرناش نسجل القفل. جرب تاني.');
        return;
      }
      state.waiting[waitKey(dev)] = { at: Date.now(), device: dev.name || String(dev.id), total: Number(dev.due) || 0, paid: paid };
      saveWaiting();
      closeSheet();
      showDone(dev, paid, method, d.dup === true);
      load();
    });
  }
  function sheetErr(t) { var n = $('sheetErr'); n.textContent = t; n.hidden = false; }

  function showDone(dev, paid, method, dup) {
    $('doneTitle').textContent = dup ? 'كان متسجل خلاص' : 'اتسجل';
    $('doneSub').textContent = dup
      ? 'القفل ده كان اتسجل قبل كده، مش هيتحسب مرتين.'
      : 'هيوصل للكمبيوتر أول ما يرجع ويطبقه على الجلسة.';
    $('doneK1').textContent = 'الجهاز';
    $('doneK2').textContent = 'المتحصل';
    $('doneV1').textContent = (dev.name || ('جهاز ' + dev.id)) + (dev.type ? ' — ' + dev.type : '');
    $('doneV2').textContent = money(paid) + (method ? ' • ' + method : '');
    paintDonePending();
    show($('doneWrap'), true);
  }
  function showDoneStart(dev, mode, name, dup) {
    $('doneTitle').textContent = dup ? 'الجهاز كان بيتشغّل خلاص' : 'الجهاز بيتشغّل';
    $('doneSub').textContent = dup
      ? 'أمر التشغيل ده كان اتسجل قبل كده، مش هيتنفذ مرتين.'
      : 'هيوصل للكمبيوتر أول ما يرجع ويبدأ الجلسة.';
    $('doneK1').textContent = 'الجهاز';
    $('doneK2').textContent = 'الوضع';
    $('doneV1').textContent = (dev.name || ('جهاز ' + dev.id)) + (dev.type ? ' — ' + dev.type : '');
    $('doneV2').textContent = mode + (name ? ' — ' + name : '');
    paintDonePending();
    show($('doneWrap'), true);
  }
  function countTxt(n) {
    if (n === 1) return 'حاجة واحدة';
    if (n === 2) return 'حاجتين';
    if (n <= 10) return n + ' حاجات';
    return n + ' حاجة';
  }
  function paintDonePending() {
    var n = Math.max(Object.keys(state.waiting).length, state.data ? Number(state.data.pending) || 0 : 0);
    var count = n + Object.keys(state.starts).length + Object.keys(state.modes).length;
    $('donePending').textContent = count
      ? 'فيه ' + countTxt(count) + ' مستنية الكمبيوتر. لو الكمبيوتر مقفول، هتتنفذ أول ما يفتح.'
      : 'الكمبيوتر محدّث — مفيش حاجة مستنية.';
  }

  /* ---------------- start sheet ---------------- */
  function openStart(dev) {
    state.startDev = dev;
    state.startMode = 'فردي';
    state.startPlan = '';
    var title = 'تشغيل ' + (dev.name || ('جهاز ' + dev.id));
    if (dev.type) title += ' ' + dev.type;
    $('startTitle').textContent = title;
    $('startName').value = '';
    $('startErr').hidden = true;
    $('startConfirm').disabled = false;
    paintStartChips();
    show($('startWrap'), true);
    try { $('startName').focus(); } catch (e) {}
  }
  function closeStart() {
    state.startDev = null;
    show($('startWrap'), false);
  }
  function paintStartChips() {
    var m = $('startModeChips').children;
    for (var i = 0; i < m.length; i++) {
      m[i].className = 'chip' + (m[i].getAttribute('data-mode') === state.startMode ? ' is-on' : '');
    }
    var p = $('planChips').children;
    for (var j = 0; j < p.length; j++) {
      p[j].className = 'chip' + (p[j].getAttribute('data-plan') === String(state.startPlan) ? ' is-on' : '');
    }
  }
  function startErr(t) { var n = $('startErr'); n.textContent = t; n.hidden = false; }

  function confirmStart() {
    var dev = state.startDev;
    if (!dev || state.starting) return;
    var name = String($('startName').value || '').trim().replace(/\s+/g, ' ');
    if (name.length < 2) { startErr('اكتب اسم العميل.'); return; }
    var plan = state.startPlan === '' ? null : Number(state.startPlan);

    state.starting = true;
    $('startConfirm').disabled = true;
    $('startErr').hidden = true;

    rpc('phone_start', {
      p_pin: state.pin,
      p_client_id: uuid(),
      p_device_id: String(dev.id),
      p_mode: state.startMode,
      p_user_name: name,
      p_plan_min: plan,
      p_started_at: new Date().toISOString()
    }).then(function (res) {
      state.starting = false;
      $('startConfirm').disabled = false;
      if (res.status === 404) {
        startErr('التشغيل من الموبايل لسه مش متفعّل على السيرفر. محتاج ملف الـ SQL الجديد يتشغّل الأول (مرة واحدة).');
        return;
      }
      if (res.net || !res.status) { startErr('مفيش نت. مفيش حاجة اتسجلت — جرب تاني لما النت يرجع.'); return; }
      var d = first(res.data);
      if (!d || d.ok !== true) {
        var e = d && d.error;
        if (e === 'bad' || e === 'locked' || e === 'none') { closeStart(); pinFailed(e); return; }
        startErr('مقدرناش نسجل التشغيل. جرب تاني.');
        return;
      }
      state.starts[String(dev.id)] = { at: Date.now(), name: name, mode: state.startMode };
      saveStarts();
      closeStart();
      showDoneStart(dev, state.startMode, name, d.dup === true);
      load();
    });
  }

  /* ---------------- حساب اليوم (1.5.20) ---------------- */
  function fmtDay(dstr) {
    var d = parseDate(String(dstr || '') + 'T12:00:00');
    if (!d) return '';
    try { return d.toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' }); }
    catch (e) { return String(dstr || ''); }
  }
  function countSessions(n) {
    n = Number(n) || 0;
    if (n === 1) return 'جلسة واحدة';
    if (n === 2) return 'جلستين';
    if (n <= 10) return n + ' جلسات';
    return n + ' جلسة';
  }
  function paintTotals(d) {
    var t = d && d.totals;
    var today = t && t.today ? t.today : null;
    var shift = t && t.shift ? t.shift : null;
    var at = parseDate(d && d.totals_at);
    show($('totPanel'), true);
    state.totals = today ? t : null;
    state.totAt = at ? at.getTime() : 0;
    if (!today) {
      $('dayTotal').textContent = '—';
      $('dayCount').textContent = 'مش متاح';
      $('shiftTotal').textContent = '—';
      $('shiftCount').textContent = '';
      return;
    }
    $('dayTotal').textContent = money(today.total);
    $('dayCount').textContent = countSessions(today.count);
    $('shiftTotal').textContent = shift ? money(shift.total) : '—';
    $('shiftCount').textContent = shift ? countSessions(shift.count) : 'مفيش وردية مفتوحة';
  }
  function totBlock(title, sub, o) {
    var wrap = mk('div', 'totblock');
    var head = mk('div', 'totblock__head');
    head.appendChild(mk('b', null, title));
    if (sub) head.appendChild(mk('small', null, sub));
    wrap.appendChild(head);
    [['عدد الجلسات', countSessions(o.count), ''],
     ['إجمالي الدخل', money(o.total), ''],
     ['كاش', money(o.cash), ''],
     ['تحويل', money(o.tr), ''],
     ['آجل', money(o.credit), ''],
     ['الخصومات', money(o.disc), o.points ? ('منها نقاط ' + money(o.points)) : ''],
     ['الصافي', money(o.net), o.exp ? ('بعد مصروفات ' + money(o.exp)) : '']].forEach(function (r) {
      var line = mk('div', 'kv' + (r[0] === 'الصافي' ? ' kv--total' : ''));
      var k = mk('span', null, r[0]);
      if (r[2]) k.appendChild(mk('small', null, r[2]));
      line.appendChild(k);
      line.appendChild(mk('b', null, r[1]));
      wrap.appendChild(line);
    });
    return wrap;
  }
  function paintTotSheet() {
    var box = $('totBody');
    box.innerHTML = '';
    var t = state.totals;
    var note = $('totNote');
    if (!t) {
      note.hidden = false;
      note.textContent = 'الأرقام لسه مش متاحة — محتاجة نسخة البرنامج الجديدة (1.5.20) وكود السيرفر اللي جاي معاها يتشغّلوا مرة واحدة.';
      return;
    }
    box.appendChild(totBlock('النهاردة', fmtDay(t.today.date), t.today));
    if (t.shift) {
      var from = parseDate(t.shift.from);
      var sub = from ? ('من ' + clock(from)) : '';
      if (t.shift.owner) sub += (sub ? ' — ' : '') + t.shift.owner;
      box.appendChild(totBlock('الوردية الحالية', sub, t.shift));
    } else {
      var line = mk('div', 'totblock');
      var head = mk('div', 'totblock__head');
      head.appendChild(mk('b', null, 'الوردية الحالية'));
      line.appendChild(head);
      line.appendChild(mk('p', 'empty', 'مفيش وردية مفتوحة دلوقتي.'));
      box.appendChild(line);
    }
    if (state.totAt && Date.now() - state.totAt > 10 * 60000) {
      note.hidden = false;
      note.textContent = 'آخر تحديث للأرقام قبل ' + (ago(Date.now() - state.totAt) || 'شوية') + '. لو البرنامج مقفول، الأرقام بتفضل آخر حاجة وصلت.';
    } else {
      note.hidden = true;
      note.textContent = '';
    }
  }
  function openTotals() {
    paintTotSheet();
    show($('totWrap'), true);
  }
  function closeTotals() { show($('totWrap'), false); }

  /* ---------------- تحويل فردي/مالتي من الموبايل (1.5.20) ---------------- */
  function openMode(dev) {
    var to = dev.mode === 'مالتي' ? 'فردي' : 'مالتي';
    state.modeDev = dev;
    state.modeTo = to;
    $('modeTitle').textContent = 'تحويل ' + (dev.name || ('جهاز ' + dev.id)) + ' لـ' + to;
    $('modeFrom').textContent = dev.mode || '—';
    $('modeTo').textContent = to;
    var rate = to === 'مالتي' ? num(dev.rate_multi) : num(dev.rate_single);
    $('modeRate').textContent = (isFinite(rate) && rate > 0)
      ? (money(dev.rate) + ' ← ' + money(rate))
      : money(dev.rate);
    $('modeDue').textContent = money(dev.due);
    $('modeErr').hidden = true;
    $('modeConfirm').disabled = false;
    show($('modeWrap'), true);
  }
  function closeMode() {
    state.modeDev = null;
    show($('modeWrap'), false);
  }
  function modeErr(t) { var n = $('modeErr'); n.textContent = t; n.hidden = false; }
  function confirmMode() {
    var dev = state.modeDev;
    if (!dev || state.switching) return;
    var to = state.modeTo;
    state.switching = true;
    $('modeConfirm').disabled = true;
    $('modeErr').hidden = true;
    rpc('phone_mode', {
      p_pin: state.pin,
      p_client_id: uuid(),
      p_device_id: String(dev.id),
      p_sess_id: dev.sess_id == null ? null : Number(dev.sess_id),
      p_mode: to,
      p_at: new Date().toISOString()
    }).then(function (res) {
      state.switching = false;
      $('modeConfirm').disabled = false;
      if (res.status === 404) {
        modeErr('التحويل من الموبايل لسه مش متفعّل على السيرفر. محتاج ملف الـ SQL الجديد يتشغّل الأول (مرة واحدة).');
        return;
      }
      if (res.net || !res.status) { modeErr('مفيش نت. مفيش حاجة اتسجلت — جرب تاني لما النت يرجع.'); return; }
      var d = first(res.data);
      if (!d || d.ok !== true) {
        var e = d && d.error;
        if (e === 'bad' || e === 'locked' || e === 'none') { closeMode(); pinFailed(e); return; }
        modeErr('مقدرناش نسجل التحويل. جرب تاني.');
        return;
      }
      state.modes[String(dev.id)] = { at: Date.now(), to: to, sess: dev.sess_id };
      saveModes();
      closeMode();
      showDoneMode(dev, to, d.dup === true);
      load();
    });
  }
  function showDoneMode(dev, to, dup) {
    $('doneTitle').textContent = dup ? 'كان متسجل خلاص' : 'اتسجل';
    $('doneSub').textContent = dup
      ? 'التحويل ده كان اتسجل قبل كده، مش هيتنفذ مرتين.'
      : 'هيوصل للكمبيوتر أول ما يرجع ويحوّل الجهاز.';
    $('doneK1').textContent = 'الجهاز';
    $('doneK2').textContent = 'النظام الجديد';
    $('doneV1').textContent = (dev.name || ('جهاز ' + dev.id)) + (dev.type ? ' — ' + dev.type : '');
    $('doneV2').textContent = to;
    paintDonePending();
    show($('doneWrap'), true);
  }

  /* ---------------- timers ---------------- */
  function startPoll() {
    stopPoll();
    state.poll = setInterval(function () {
      if (document.hidden) return;
      load();
    }, REFRESH_MS);
  }
  function stopPoll() {
    if (state.poll) { clearInterval(state.poll); state.poll = null; }
  }
  function startTick() {
    if (state.tick) return;
    state.tick = setInterval(function () {
      if (document.hidden) return;
      paintClock();
      state.durNodes.forEach(function (it) { it.node.textContent = durText(elapsed(it.dev)); });
      if (state.lastOk) paintFresh(false);
    }, 15000);
  }

  /* ---------------- bind ---------------- */
  function bind() {
    $('pinForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var v = String($('pinInput').value || '').replace(/\D/g, '');
      if (!/^\d{4,8}$/.test(v)) {
        gateMsg('الكود من 4 لـ 8 أرقام.', 'is-bad');
        return;
      }
      state.pin = v;
      savePin(v);
      state.blocked = false;
      gateMsg('بيدخل…');
      load();
    });

    $('pinChange').addEventListener('click', function () {
      dropPin();
      state.pin = '';
      state.data = null;
      gateMsg('اكتب الكود الجديد.');
      showGate();
    });

    $('methodChips').addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-method]') : null;
      if (!b) return;
      state.method = b.getAttribute('data-method');
      paintMethods();
    });
    $('splitCheck').addEventListener('change', function () {
      var on = $('splitCheck').checked;
      state.method = on ? 'مقسوم' : 'كاش';
      paintMethods();
    });
    ['splitCash', 'splitTransfer'].forEach(function (id) {
      $(id).addEventListener('input', function () {
        if (state.method === 'مقسوم') $('paidInput').value = plain(splitTotal());
      });
    });

    $('startModeChips').addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-mode]') : null;
      if (!b) return;
      state.startMode = b.getAttribute('data-mode');
      paintStartChips();
    });
    $('planChips').addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-plan]') : null;
      if (!b) return;
      state.startPlan = b.getAttribute('data-plan') || '';
      paintStartChips();
    });
    $('startConfirm').addEventListener('click', confirmStart);
    $('startCancel').addEventListener('click', closeStart);
    $('totalsOpen').addEventListener('click', openTotals);
    $('totClose').addEventListener('click', closeTotals);
    $('totWrap').addEventListener('click', function (e) {
      if (e.target.getAttribute && e.target.getAttribute('data-cancel-tot')) closeTotals();
    });
    $('modeConfirm').addEventListener('click', confirmMode);
    $('modeCancel').addEventListener('click', closeMode);
    $('modeWrap').addEventListener('click', function (e) {
      if (e.target.getAttribute && e.target.getAttribute('data-cancel-mode')) closeMode();
    });
    $('startWrap').addEventListener('click', function (e) {
      if (e.target.getAttribute && e.target.getAttribute('data-cancel-start')) closeStart();
    });

    $('confirmBtn').addEventListener('click', confirmClose);
    $('cancelBtn').addEventListener('click', closeSheet);
    $('sheetWrap').addEventListener('click', function (e) {
      if (e.target.getAttribute && e.target.getAttribute('data-cancel')) closeSheet();
    });
    $('doneBtn').addEventListener('click', function () { show($('doneWrap'), false); });
    $('freshLine').addEventListener('click', function () { if (!state.blocked) load(); });

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && !state.blocked) load();
    });
  }

  /* ---------------- boot ---------------- */
  function boot() {
    var name = shop.name || 'EURO';
    $('shopName').textContent = name;
    $('gateShop').textContent = name;
    state.pin = readPin();
    state.waiting = readWaiting();
    state.starts = readStarts();
    state.modes = readModes();
    bind();
    startTick();
    if (state.pin) load(); else { gateMsg('الكود اللي متحط في البرنامج على الكمبيوتر.'); showGate(); }
  }

  boot();
})();
