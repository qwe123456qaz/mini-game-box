// mini游戏盒 · 游戏高分榜（每款游戏各自排名 · 登录后自动上榜）
// 说明：
//   1) 不改任何游戏文件，成绩全部在站点外层读取：优先读游戏自己的 localStorage 存档，
//      没有持久分的游戏由外层观察结算界面，并把最好成绩记在本机 xd_lb_local_v1 里；
//   2) 未登录也能看榜、也能正常玩；登录后把本机最好成绩自动提交到 Supabase；
//   3) 后端写入统一走 submit_score(p_slug, p_score)，只保留每个账号每款游戏的最好成绩。
(function () {
  'use strict';

  window.XD = window.XD || {};

  var CFG = window.XD_AUTH || {};
  var BASE_URL = String(CFG.url || '').replace(/\/+$/, '');
  var ANON = CFG.anonKey || '';
  var TABLE = 'game_scores';
  var RPC = 'submit_score';
  var STATE_KEY = 'xd_lb_local_v1';
  var SUB_KEY = 'xd_lb_submitted_v1';
  var LAST_KEY = 'xd_lb_last_game_v1';

  var GAMES = window.GAMES || [];
  var TICK_MS = 700;

  function numOrNull(v) {
    if (v === null || v === undefined || v === '') return null;
    var n = typeof v === 'number' ? v : Number(String(v).replace(/[^\d.-]/g, ''));
    return isFinite(n) ? n : null;
  }
  function clean(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); }
  function enc(v) { return encodeURIComponent(String(v)); }
  function readJSON(key) {
    try {
      var t = window.localStorage.getItem(key);
      return t ? JSON.parse(t) : null;
    } catch (e) { return null; }
  }
  function readLS(key) {
    try { return window.localStorage.getItem(key); } catch (e) { return null; }
  }
  function saveJSON(key, val) {
    try { window.localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* 隐私模式忽略 */ }
  }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function clear(n) { while (n && n.firstChild) n.removeChild(n.firstChild); return n; }
  function sessUid(sess) {
    if (!sess) return null;
    var v = (sess.user && sess.user.id) || sess.user_id || null;
    return v ? String(v) : null;
  }
  function sessNick(sess) {
    if (!sess) return '';
    return String((sess.user && sess.user.nickname) || sess.nickname || '');
  }

  function isVisible(node) {
    if (!node) return false;
    try {
      if (node.hidden) return false;
      var doc = node.ownerDocument || document;
      var win = doc.defaultView || window;
      var cs = win.getComputedStyle(node);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
      var r = node.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    } catch (e) { return false; }
  }

  function parseClockMs(text) {
    var m = clean(text).match(/(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?/);
    if (!m) return null;
    var frac = m[3] ? Math.round(parseFloat('0.' + m[3]) * 1000) : 0;
    return (parseInt(m[1], 10) * 60000) + (parseInt(m[2], 10) * 1000) + frac;
  }

  function fmtNumber(n) {
    var v = numOrNull(n);
    if (v === null) return '—';
    return Math.round(v).toLocaleString('zh-CN');
  }
  function fmtValue(slug, score) {
    var sp = SPECS[slug];
    var v = numOrNull(score);
    if (!sp || v === null) return '—';
    if (typeof sp.format === 'function') return sp.format(v);
    if (sp.better === 'low') {
      if (sp.time === 'lap') {
        var total = v / 1000;
        var m = Math.floor(total / 60);
        var s = total - m * 60;
        return m + ':' + (s < 10 ? '0' : '') + s.toFixed(2);
      }
      return (v / 1000).toFixed(1) + ' 秒';
    }
    var txt = fmtNumber(v);
    return sp.unit ? txt + ' ' + sp.unit : txt;
  }
  function avatarChar(name) {
    var s = clean(name) || '玩';
    var ch;
    try { ch = Array.from(s)[0] || '玩'; } catch (e) { ch = s.charAt(0) || '玩'; }
    return /[a-z]/i.test(ch) ? ch.toUpperCase() : ch;
  }
  function gameOf(slug) {
    for (var i = 0; i < GAMES.length; i++) if (GAMES[i].slug === slug) return GAMES[i];
    return null;
  }

  // ============================================================
  // 各游戏榜单指标
  //   kind: stored = 直接读游戏自己的 localStorage 存档
  //         watch  = 外层观察结算界面（成绩记在本机状态里）
  //         unsupported = 外部跨域应用，读不到分数
  //   better: high 越高越好；low 用时越短越好（单位毫秒）
  // ============================================================
  var SPECS = {
    moying: {
      label: '最高分', unit: '分', better: 'high', kind: 'stored', min: 1, max: 99999999,
      read: function () {
        var r = readJSON('ink.records.v1');
        return r ? numOrNull(r.bestScore) : null;
      }
    },
    sqgta: {
      label: '最快单圈', unit: '', better: 'low', kind: 'watch', time: 'lap', min: 5000, max: 3600000,
      watch: function (ctx, st) {
        var node = ctx.doc.getElementById('best');
        if (!node || !isVisible(node)) return false;
        var ms = parseClockMs(node.textContent);
        if (ms === null || ms < 5000) return false;
        if (st.value === null || st.value === undefined || ms < st.value) { st.value = ms; return true; }
        return false;
      }
    },
    drawonline: {
      label: '单人最高分', unit: '分', better: 'high', kind: 'unsupported'
    },
    herofighter: {
      label: '最高得分', unit: '分', better: 'high', kind: 'unsupported'
    },
    drawguess: {
      label: '最高得分', unit: '分', better: 'high', kind: 'watch', min: 1, max: 9999999, debounce: 1000,
      watch: function (ctx, st) {
        var node = ctx.doc.getElementById('score');
        if (!node || !isVisible(node)) return false;
        var txt = clean(node.textContent);
        var digits = txt.replace(/[^\d]/g, '');
        var n = digits ? parseInt(digits, 10) : 0;
        if (n > 0 && (st.value === null || st.value === undefined || n > st.value)) { st.value = n; return true; }
        return false;
      }
    },
    shenzhou: {
      label: '主线通关', unit: '关', better: 'high', kind: 'stored', min: 1, max: 100,
      read: function () {
        var best = null;
        try {
          var ls = window.localStorage;
          for (var i = 0; i < ls.length; i++) {
            var k = ls.key(i);
            if (!k || k.indexOf('sz_save_v2:') !== 0 || k.indexOf(':bak') >= 0) continue;
            var o = null;
            try { o = JSON.parse(ls.getItem(k) || 'null'); } catch (e) { o = null; }
            var c = o ? numOrNull(o.cleared) : null;
            if (c !== null && (best === null || c > best)) best = c;
          }
        } catch (e) { /* ignore */ }
        return best;
      }
    },
    liars: {
      label: '胜场', unit: '场', better: 'high', kind: 'watch', combine: 'sum', min: 1, max: 99999,
      watch: function (ctx, st) {
        var ov = ctx.doc.getElementById('overlay-end');
        if (!ov || !isVisible(ov)) { st.flag = false; return false; }
        var title = ctx.doc.getElementById('end-title');
        var win = !!(title && (title.classList.contains('win') || clean(title.textContent).indexOf('你赢了') >= 0));
        if (!win) { st.flag = false; return false; }
        if (!st.flag) {
          st.flag = true;
          st.value = (numOrNull(st.value) || 0) + 1;
          return true;
        }
        return false;
      }
    },
    mahjong: {
      label: '最高积分', unit: '分', better: 'high', kind: 'watch', min: 1, max: 99999999, debounce: 500,
      watch: function (ctx, st) {
        var ov = ctx.doc.getElementById('overlay');
        if (!ov || !isVisible(ov)) return false;
        var rows = ctx.doc.querySelectorAll('.score-row');
        for (var i = 0; i < rows.length; i++) {
          var row = rows[i];
          if (clean(row.textContent).indexOf('（你）') < 0) continue;
          var b = row.querySelector('b');
          var m = clean(b ? b.textContent : row.textContent).match(/-?\d[\d,]*/);
          if (!m) return false;
          var v = parseInt(m[0].replace(/,/g, ''), 10);
          if (v > 0 && (st.value === null || st.value === undefined || v > st.value)) { st.value = v; return true; }
          return false;
        }
        return false;
      }
    },
    slingshot: {
      label: '累计最高分', unit: '分', better: 'high', kind: 'stored', min: 1, max: 999999999,
      read: function () {
        var o = readJSON('furiousFeathers.v2');
        if (!o || !o.best || typeof o.best !== 'object') return null;
        var sum = 0, any = false;
        Object.keys(o.best).forEach(function (k) {
          var v = numOrNull(o.best[k]);
          if (v !== null && v > 0) { sum += v; any = true; }
        });
        return any ? sum : null;
      }
    },
    ski: {
      label: '最高分', unit: '分', better: 'high', kind: 'stored', min: 1, max: 99999999,
      read: function () { return numOrNull(readLS('skifree.bestScore')); }
    },
    kof: {
      label: '单挑胜场', unit: '场', better: 'high', kind: 'watch', combine: 'sum', min: 1, max: 99999,
      watch: function (ctx, st) {
        var ov = ctx.doc.getElementById('ovResult');
        if (!ov || !isVisible(ov)) { st.flag = false; return false; }
        var title = ctx.doc.getElementById('resTitle');
        var win = !!(title && /1\s*P\s*WIN/i.test(clean(title.textContent)));
        if (!win) { st.flag = false; return false; }
        if (!st.flag) {
          st.flag = true;
          st.value = (numOrNull(st.value) || 0) + 1;
          return true;
        }
        return false;
      }
    },
    siji: {
      label: '通关进度', unit: '关', better: 'high', kind: 'stored', min: 1, max: 104,
      read: function () {
        var o = readJSON('trap50_save_v1');
        var c = o ? numOrNull(o.cleared) : null;
        if (c === null) return null;
        return Math.max(0, Math.floor(c) + 1);
      }
    },
    luhuoling: {
      label: '最高剑值', unit: '', better: 'high', kind: 'stored', min: 1, max: 999999999,
      read: function () {
        var o = readJSON('lhr_meta_v2');
        return o ? numOrNull(o.bestPeak) : null;
      }
    },
    gomoku: {
      label: '胜场', unit: '场', better: 'high', kind: 'watch', combine: 'sum', min: 1, max: 99999,
      watch: function (ctx, st) {
        var end = ctx.doc.getElementById('end');
        if (!end || !isVisible(end)) { st.flag = false; return false; }
        var title = ctx.doc.getElementById('endTitle');
        var win = !!(title && clean(title.textContent).replace(/\s+/g, '') === '你赢了');
        if (!win) { st.flag = false; return false; }
        if (!st.flag) {
          st.flag = true;
          st.value = (numOrNull(st.value) || 0) + 1;
          return true;
        }
        return false;
      }
    },
    nightshift: {
      label: '通关次数', unit: '次', better: 'high', kind: 'watch', combine: 'sum', min: 1, max: 99999,
      watch: function (ctx, st) {
        var end = ctx.doc.getElementById('endView');
        if (!end || !isVisible(end)) { st.flag = false; return false; }
        var title = ctx.doc.getElementById('endTitle');
        var alive = !!(title && clean(title.textContent).indexOf('天亮了') === 0);
        if (!alive) { st.flag = false; return false; }
        if (!st.flag) {
          st.flag = true;
          st.value = (numOrNull(st.value) || 0) + 1;
          return true;
        }
        return false;
      }
    },
    wuyiba: {
      label: '最快获胜', unit: '', better: 'low', kind: 'watch', time: 'sec', min: 500, max: 600000,
      watch: function (ctx, st) {
        var hint = ctx.doc.getElementById('hint');
        if (!hint || !isVisible(hint)) return false;
        var t = clean(hint.textContent);
        if (t.indexOf('失败') >= 0 || t.indexOf('惜败') >= 0) return false;
        if (t.indexOf('胜利') < 0 && t.indexOf('险胜') < 0) return false;
        var m = t.match(/([\d.]+)\s*秒/);
        if (!m) return false;
        var ms = Math.round(parseFloat(m[1]) * 1000);
        if (!(ms >= 500)) return false;
        if (st.value === null || st.value === undefined || ms < st.value) { st.value = ms; return true; }
        return false;
      }
    },
    trap: {
      label: '通关进度', unit: '关', better: 'high', kind: 'stored', min: 1, max: 104,
      read: function () {
        var o = readJSON('trap50_nxw_save_v1');
        var c = o ? numOrNull(o.cleared) : null;
        if (c === null) return null;
        return Math.max(0, Math.floor(c) + 1);
      }
    },
    race: {
      label: '最快单圈', unit: '', better: 'low', kind: 'watch', time: 'lap', min: 5000, max: 3600000,
      watch: function (ctx, st) {
        var node = ctx.doc.getElementById('tBest');
        if (!node || !isVisible(node)) return false;
        var ms = parseClockMs(node.textContent);
        if (ms === null || ms < 5000) return false;
        if (st.value === null || st.value === undefined || ms < st.value) { st.value = ms; return true; }
        return false;
      }
    },
    watermelon: {
      label: '最高分', unit: '分', better: 'high', kind: 'stored', min: 1, max: 99999999,
      read: function () { return numOrNull(readLS('qdan-fruit-best-v1')); }
    },
    chifeng: {
      label: '最高得分', unit: '分', better: 'high', kind: 'stored', min: 1, max: 99999999,
      read: function () {
        var o = readJSON('redline/operation-v1');
        if (!o) return null;
        var a = numOrNull(o.best), b = numOrNull(o.high);
        if (a === null && b === null) return null;
        return Math.max(a === null ? 0 : a, b === null ? 0 : b);
      }
    },
    game2048: {
      label: '最高分', unit: '分', better: 'high', kind: 'stored', min: 1, max: 99999999,
      read: function () { return numOrNull(readLS('game2048-best-v1')); }
    },
    rubberband: {
      label: '最快爆开', unit: '', better: 'low', kind: 'stored', time: 'sec', min: 200, max: 12000,
      read: function () {
        var o = readJSON('xigua-bandi-v2');
        var t = o ? numOrNull(o.bestTime) : null;
        if (t === null || t <= 0) return null;
        return Math.round(t * 1000);
      }
    },
    sudoku: {
      label: '最佳通关', unit: '', better: 'high', kind: 'stored', min: 10000001, max: 50000000,
      read: function () {
        var o = readJSON('sudoku_v1_best');
        if (!o) return null;
        var order = ['easy', 'medium', 'hard', 'expert'];
        for (var i = order.length - 1; i >= 0; i--) {
          var secs = numOrNull(o[order[i]]);
          if (secs !== null && secs > 0) {
            secs = Math.min(Math.round(secs), 9999999);
            return (i + 1) * 10000000 + (10000000 - Math.max(1, secs));
          }
        }
        return null;
      },
      format: function (v) {
        var rank = Math.floor(v / 10000000);
        var names = ['简单', '中等', '困难', '专家'];
        var name = names[rank - 1] || '';
        var secs = 10000000 - (v % 10000000);
        var h = Math.floor(secs / 3600), m = Math.floor((secs % 3600) / 60), s = secs % 60;
        var clock = (h > 0 ? h + ':' + (m < 10 ? '0' : '') + m : m) + ':' + (s < 10 ? '0' : '') + s;
        return name + ' · ' + clock;
      }
    },
    pvz: {
      label: '无尽最高波数', unit: '波', better: 'high', kind: 'stored', min: 1, max: 99999,
      read: function () {
        var best = null;
        try {
          for (var m = 0; m < 5; m++) {
            for (var l = 0; l < 3; l++) {
              var w = numOrNull(readLS('gardenDual-best-' + m + '-' + l));
              if (w !== null && w > 0 && (best === null || w > best)) best = Math.floor(w);
            }
          }
        } catch (e) { /* ignore */ }
        return best;
      }
    }
  };

  var SLUG_ORDER = [];
  GAMES.forEach(function (g) { if (g && SPECS[g.slug]) SLUG_ORDER.push(g.slug); });
  Object.keys(SPECS).forEach(function (slug) { if (SLUG_ORDER.indexOf(slug) < 0) SLUG_ORDER.push(slug); });

  function sanitizeScore(sp, raw) {
    if (!sp || sp.kind === 'unsupported') return null;
    var v = numOrNull(raw);
    if (v === null) return null;
    v = Math.round(v);
    if (v < sp.min || v > sp.max) return null;
    return v;
  }
  function isBetter(sp, candidate, current) {
    if (candidate === null || candidate === undefined) return false;
    var c = numOrNull(candidate);
    if (c === null) return false;
    if (current === null || current === undefined) return true;
    var cur = numOrNull(current);
    if (cur === null) return true;
    return sp.better === 'low' ? c < cur : c > cur;
  }
  function pickBetter(sp, a, b) {
    var av = numOrNull(a), bv = numOrNull(b);
    if (av === null) return bv;
    if (bv === null) return av;
    return sp.better === 'low' ? Math.min(av, bv) : Math.max(av, bv);
  }

  // ============================================================
  // 本地状态（观察到的胜场/最快用时等）与已提交缓存
  // ============================================================
  function loadDb() {
    var raw = readJSON(STATE_KEY);
    if (!raw || typeof raw !== 'object' || !raw.owners || typeof raw.owners !== 'object') raw = { v: 1, owners: {} };
    raw.v = 1;
    return raw;
  }
  function loadSub() {
    var raw = readJSON(SUB_KEY);
    if (!raw || typeof raw !== 'object' || !raw.users || typeof raw.users !== 'object') raw = { v: 1, users: {} };
    raw.v = 1;
    return raw;
  }
  var DB = loadDb();
  var SUB = loadSub();
  var UID = null;
  var primedUid = null;
  var serviceDownUntil = 0;
  var inflight = {};
  var queued = {};
  var queuedToast = {};
  var pendingTimers = {};
  var obsTimer = null;
  var modalReloadTimer = null;

  var state = {
    gameSlug: null,
    modalSlug: null,
    open: false,
    loading: false,
    error: '',
    currentList: [],
    my: null,
    myRank: null,
    reqId: 0,
    nickname: '',
    lastTrigger: null
  };

  function saveDb() { saveJSON(STATE_KEY, DB); }
  function saveSub() { saveJSON(SUB_KEY, SUB); }
  function currentUid() { return UID; }
  function ownerKey() { return UID || 'guest'; }
  function getBucketFor(slug, owner, create) {
    var owners = DB.owners;
    var key = owner || 'guest';
    if (!owners[key]) { if (!create) return null; owners[key] = {}; }
    var bucket = owners[key][slug];
    if (!bucket) {
      if (!create) return null;
      bucket = owners[key][slug] = { value: null, flag: false };
    }
    if (bucket.value === undefined) bucket.value = null;
    if (bucket.flag === undefined) bucket.flag = false;
    return bucket;
  }
  function submittedValue(uid, slug) {
    var u = SUB.users[uid];
    if (!u) return null;
    return numOrNull(u[slug]);
  }
  function setSubmitted(uid, slug, val) {
    if (!SUB.users[uid]) SUB.users[uid] = {};
    SUB.users[uid][slug] = val;
    saveSub();
  }

  function getFrameCtx() {
    var f = null;
    try { f = document.getElementById('frame'); } catch (e) { return null; }
    if (!f) return null;
    try {
      var doc = f.contentDocument;
      if (!doc || !doc.documentElement) return null;
      return { doc: doc, win: f.contentWindow };
    } catch (e) { return null; }
  }

  function localScoreFor(slug, observe) {
    var sp = SPECS[slug];
    if (!sp || sp.kind === 'unsupported') return null;
    try {
      if (sp.kind === 'stored') return sanitizeScore(sp, sp.read());
      if (observe) {
        var ctx = getFrameCtx();
        if (ctx && state.gameSlug === slug) {
          var b = getBucketFor(slug, ownerKey(), true);
          var changed = false;
          try { changed = sp.watch(ctx, b) === true; } catch (e) { changed = false; }
          if (changed) saveDb();
          return sanitizeScore(sp, b.value);
        }
      }
      var bb = getBucketFor(slug, ownerKey(), false);
      return sanitizeScore(sp, bb && bb.value);
    } catch (e) { return null; }
  }

  function mergeGuestInto(uid) {
    var guest = DB.owners.guest;
    if (!guest) return;
    var target = DB.owners[uid] || (DB.owners[uid] = {});
    Object.keys(guest).forEach(function (slug) {
      var sp = SPECS[slug];
      if (!sp) return;
      var g = guest[slug] || {};
      var t = target[slug];
      if (!t) {
        target[slug] = { value: sanitizeScore(sp, numOrNull(g.value)), flag: false };
        return;
      }
      var av = numOrNull(t.value), bv = numOrNull(g.value), v = null;
      if (av !== null && bv !== null) {
        if (sp.combine === 'sum') v = av + bv;
        else if (sp.better === 'low') v = Math.min(av, bv);
        else v = Math.max(av, bv);
      } else {
        v = av !== null ? av : bv;
      }
      t.value = sanitizeScore(sp, v);
      t.flag = false;
    });
    delete DB.owners.guest;
    saveDb();
  }

  // ============================================================
  // 网络：读榜 & 自动上榜
  // ============================================================
  function mkErr(msg, status, code) {
    var e = new Error(msg);
    e.status = status || 0;
    e.code = code || '';
    return e;
  }
  function fetchTimeout(url, opts, ms) {
    opts = opts || {};
    ms = ms || 12000;
    if (typeof AbortController === 'undefined') return fetch(url, opts);
    var ctrl = new AbortController();
    var timer = setTimeout(function () { try { ctrl.abort(); } catch (e) { } }, ms);
    opts.signal = ctrl.signal;
    return fetch(url, opts).then(function (r) { clearTimeout(timer); return r; }, function (e) {
      clearTimeout(timer);
      throw e;
    });
  }
  function apiGet(query) {
    if (!BASE_URL || !ANON) return Promise.reject(mkErr('排行榜服务还没配置', 0));
    var url = BASE_URL + '/rest/v1/' + query;
    return fetchTimeout(url, {
      headers: { apikey: ANON, Authorization: 'Bearer ' + ANON, Accept: 'application/json' }
    }).then(function (r) {
      return r.text().then(function (t) {
        var data = null;
        try { data = t ? JSON.parse(t) : null; } catch (e) { data = null; }
        if (!r.ok) {
          var msg = (data && (data.message || data.hint || data.msg)) || ('HTTP ' + r.status);
          throw mkErr(msg, r.status, data && data.code);
        }
        return data;
      });
    });
  }

  function rpcCall(token, slug, score, retried) {
    var url = BASE_URL + '/rest/v1/rpc/' + RPC;
    var body = JSON.stringify({ p_slug: slug, p_score: Math.round(score) });
    return fetchTimeout(url, {
      method: 'POST',
      headers: {
        apikey: ANON,
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: body
    }).then(function (r) {
      return r.text().then(function (t) {
        var data = null;
        try { data = t ? JSON.parse(t) : null; } catch (e) { data = null; }
        if (r.status === 401 && !retried) {
          return refreshSession().then(function (s) {
            if (s && s.access_token) return rpcCall(s.access_token, slug, score, true);
            throw mkErr('登录已过期，请重新登录', 401);
          });
        }
        if (!r.ok) {
          var msg = (data && (data.message || data.hint || data.msg)) || ('HTTP ' + r.status);
          throw mkErr(msg, r.status, data && data.code);
        }
        return data;
      });
    });
  }

  function refreshSession() {
    if (!window.XD || !window.XD.Auth || typeof window.XD.Auth.refresh !== 'function') {
      return Promise.reject(mkErr('登录已过期', 401));
    }
    return window.XD.Auth.refresh().then(function (s) {
      if (!s) throw mkErr('登录已过期，请重新登录', 401);
      return s;
    });
  }

  function primeSubmitted(uid) {
    if (!BASE_URL || !ANON || primedUid === uid) return Promise.resolve();
    return apiGet(TABLE + '?select=slug,score&user_id=eq.' + enc(uid)).then(function (rows) {
      if (Array.isArray(rows)) {
        if (!SUB.users[uid]) SUB.users[uid] = {};
        rows.forEach(function (row) {
          var sp = SPECS[row.slug];
          if (!sp) return;
          var v = sanitizeScore(sp, row.score);
          if (v === null) return;
          var cur = submittedValue(uid, row.slug);
          SUB.users[uid][row.slug] = pickBetter(sp, cur, v);
        });
        saveSub();
      }
      primedUid = uid;
    }).catch(function () {
      // 读不到个人旧成绩时也不挡自动上榜：submit_score 在服务端同样只保留更好成绩
      primedUid = uid;
    });
  }

  function postScore(uid, slug, score, opts) {
    opts = opts || {};
    var sp = SPECS[slug];
    if (!sp || sp.kind === 'unsupported') return Promise.reject(mkErr('该游戏暂不支持自动上榜'));
    if (!UID || UID !== uid) return Promise.reject(mkErr('未登录'));
    if (!BASE_URL || !ANON) return Promise.reject(mkErr('排行榜服务还没配置'));
    if (Date.now() < serviceDownUntil) return Promise.reject(mkErr('排行榜暂时不可用'));

    if (inflight[slug]) {
      var prev = numOrNull(queued[slug]);
      queued[slug] = pickBetter(sp, prev, score);
      queuedToast[slug] = queuedToast[slug] || !!opts.toast;
      return Promise.resolve(null);
    }

    var sess = null;
    try { sess = window.XD.Auth.session(); } catch (e) { sess = null; }
    if (!sess || sessUid(sess) !== uid || !sess.access_token) return Promise.reject(mkErr('未登录'));

    var old = submittedValue(uid, slug);
    inflight[slug] = true;
    var p = rpcCall(sess.access_token, slug, score, false).then(function (data) {
      serviceDownUntil = 0;
      var row = Array.isArray(data) ? data[0] : data;
      var actual = row ? sanitizeScore(sp, row.score) : null;
      if (actual === null) actual = score;
      setSubmitted(uid, slug, actual);
      if (opts.toast && slug === state.gameSlug && (old === null || isBetter(sp, actual, old))) {
        showToast('已自动上榜 · ' + sp.label + ' ' + fmtValue(slug, actual));
      }
      if (state.open && state.modalSlug === slug) scheduleModalReload(slug);
      return row || { slug: slug, score: actual };
    }).catch(function (err) {
      if (err && err.code === '22023') serviceDownUntil = Date.now() + 60000;
      else serviceDownUntil = Date.now() + 15000;
      try { console.warn('[排行榜] 上榜失败', slug, err && (err.message || err)); } catch (e) { }
      throw err;
    });

    function cleanup() {
      delete inflight[slug];
      var next = numOrNull(queued[slug]);
      var nt = !!queuedToast[slug];
      delete queued[slug];
      delete queuedToast[slug];
      if (next !== null && UID === uid && Date.now() >= serviceDownUntil && isBetter(sp, next, submittedValue(uid, slug))) {
        postScore(uid, slug, next, { silent: true, toast: nt }).catch(function () { });
      }
    }
    p.then(cleanup, cleanup);
    return p;
  }

  function maybeSubmitCurrent(slug, score, toast) {
    var uid = UID;
    if (!uid) return;
    var sp = SPECS[slug];
    if (!sp || sp.kind === 'unsupported') return;
    if (Date.now() < serviceDownUntil) return;
    if (!isBetter(sp, score, submittedValue(uid, slug))) return;
    if (pendingTimers[slug]) clearTimeout(pendingTimers[slug]);
    var delay = sp.debounce || 350;
    pendingTimers[slug] = setTimeout(function () {
      delete pendingTimers[slug];
      if (UID !== uid || state.gameSlug !== slug) return;
      var latest = localScoreFor(slug, sp.kind === 'watch');
      if (latest === null) latest = score;
      if (!isBetter(sp, latest, submittedValue(uid, slug))) return;
      postScore(uid, slug, latest, { silent: false, toast: toast !== false }).catch(function () { });
    }, delay);
  }

  function ensureSyncedFor(slug) {
    var uid = UID;
    var sp = SPECS[slug];
    if (!uid || !sp || sp.kind === 'unsupported') return Promise.resolve(null);
    var val = localScoreFor(slug, sp.kind === 'watch');
    if (val === null || !isBetter(sp, val, submittedValue(uid, slug))) return Promise.resolve(null);
    return postScore(uid, slug, val, { silent: true, toast: false }).catch(function () { return null; });
  }

  var syncRunning = false, syncQueued = false, syncQueuedSilent = true;
  function requestSync(silent) {
    if (!UID) return;
    if (syncRunning) { syncQueued = true; syncQueuedSilent = syncQueuedSilent && silent; return; }
    syncRunning = true;
    syncQueuedSilent = silent !== false;
    var uid = UID;
    primeSubmitted(uid).then(function () {
      if (UID !== uid) return;
      var order = [];
      if (state.gameSlug) order.push(state.gameSlug);
      SLUG_ORDER.forEach(function (s) { if (order.indexOf(s) < 0) order.push(s); });
      var items = [];
      order.forEach(function (slug) {
        var sp = SPECS[slug];
        if (!sp || sp.kind === 'unsupported') return;
        var val = null;
        if (sp.kind === 'stored') {
          val = localScoreFor(slug, false);
        } else if (slug === state.gameSlug && getFrameCtx()) {
          val = localScoreFor(slug, true);
        } else {
          var b = getBucketFor(slug, uid, false);
          val = sanitizeScore(sp, b && b.value);
        }
        if (val !== null && isBetter(sp, val, submittedValue(uid, slug))) items.push({ slug: slug, score: val });
      });
      var i = 0;
      function next() {
        if (UID !== uid || i >= items.length) return Promise.resolve();
        var it = items[i++];
        var sp = SPECS[it.slug];
        if (!isBetter(sp, it.score, submittedValue(uid, it.slug))) return next();
        return postScore(uid, it.slug, it.score, { silent: true, toast: false }).then(function () {
          return next();
        }, function () { return null; });
      }
      return next();
    }).then(finish, finish);

    function finish() {
      syncRunning = false;
      if (syncQueued) {
        var silentNext = syncQueuedSilent;
        syncQueued = false;
        syncQueuedSilent = true;
        setTimeout(function () { requestSync(silentNext); }, 50);
      }
    }
  }

  // ============================================================
  // 登录状态变化
  // ============================================================
  function handleAuth(sess) {
    var uid = sessUid(sess);
    if (uid === UID) {
      if (sessNick(sess)) state.nickname = sessNick(sess);
      return;
    }
    var prev = UID;
    UID = uid;
    primedUid = null;
    if (uid) {
      if (!prev) mergeGuestInto(uid);
      state.nickname = sessNick(sess);
      requestSync(false);
    } else {
      state.nickname = '';
      // 清掉还在排队的本账号定时提交，避免退出后误提交
      Object.keys(pendingTimers).forEach(function (k) { clearTimeout(pendingTimers[k]); delete pendingTimers[k]; });
    }
    if (state.open) {
      state.my = null;
      state.myRank = null;
      renderFooter();
      renderMyBox();
      renderBoard();
      if (state.modalSlug) {
        var s = state.modalSlug;
        ensureSyncedFor(s).then(function () { if (state.open && state.modalSlug === s) loadBoard(s); });
      }
    }
  }

  // ============================================================
  // 播放页自动观察
  // ============================================================
  function tick() {
    var slug = state.gameSlug;
    if (!slug) return;
    if (document.hidden) return;
    var sp = SPECS[slug];
    if (!sp || sp.kind === 'unsupported') return;
    var val = null;
    if (sp.kind === 'stored') {
      val = localScoreFor(slug, false);
    } else {
      val = localScoreFor(slug, true);
    }
    if (val === null) return;
    if (UID) maybeSubmitCurrent(slug, val, true);
  }

  function setGame(slug) {
    slug = slug || null;
    if (!slug || !SPECS[slug]) { state.gameSlug = null; return; }
    state.gameSlug = slug;
    if (UID) {
      ensureSyncedFor(slug).catch(function () { });
    }
    setTimeout(tick, 80);
  }

  // ============================================================
  // 榜单弹窗
  // ============================================================
  var maskEl = null, $board = null, $game = null, $cover = null, $metric = null, $me = null, $foot = null;

  function buildModal() {
    if (maskEl) return;
    maskEl = el('div', 'rank-mask');
    maskEl.id = 'rank-mask';
    maskEl.hidden = true;
    var dialog = el('div', 'rank-dialog');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'rank-title');
    dialog.innerHTML =
      '<button class="acct-close rank-close" id="rank-close" type="button" aria-label="关闭排行榜">×</button>' +
      '<div class="rank-head">' +
        '<span class="rank-logo" aria-hidden="true">榜</span>' +
        '<div class="rank-head-text">' +
          '<p class="rank-eyebrow">MINI LEADERBOARD</p>' +
          '<h3 id="rank-title">游戏高分榜</h3>' +
          '<p class="rank-sub">每款游戏各算各的 · 登录后自动上榜</p>' +
        '</div>' +
      '</div>' +
      '<div class="rank-gamebar">' +
        '<label class="rank-game-pick">' +
          '<span class="rank-cover"><img id="rank-cover" alt="" decoding="async"></span>' +
          '<select id="rank-game" aria-label="选择游戏"></select>' +
        '</label>' +
        '<span class="rank-metric" id="rank-metric"></span>' +
      '</div>' +
      '<div class="rank-board" id="rank-board" aria-live="polite"></div>' +
      '<div class="rank-me" id="rank-me" hidden></div>' +
      '<div class="rank-foot" id="rank-foot"></div>';
    maskEl.appendChild(dialog);
    document.body.appendChild(maskEl);
    $board = dialog.querySelector('#rank-board');
    $game = dialog.querySelector('#rank-game');
    $cover = dialog.querySelector('#rank-cover');
    $metric = dialog.querySelector('#rank-metric');
    $me = dialog.querySelector('#rank-me');
    $foot = dialog.querySelector('#rank-foot');

    fillGameOptions();
    maskEl.addEventListener('click', function (ev) { if (ev.target === maskEl) closeModal(); });
    dialog.querySelector('#rank-close').addEventListener('click', closeModal);
    $game.addEventListener('change', function () {
      var slug = $game.value;
      try { window.localStorage.setItem(LAST_KEY, slug); } catch (e) { }
      state.modalSlug = slug;
      renderMeta();
      ensureSyncedFor(slug).then(function () {
        if (state.open && state.modalSlug === slug) loadBoard(slug);
      });
    });
    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Escape' || !state.open) return;
      if (document.body.classList.contains('acct-open')) return;
      var acctMask = document.querySelector('.acct-mask');
      if (acctMask && !acctMask.hidden) return;
      closeModal();
    });
  }

  function fillGameOptions() {
    if (!$game) return;
    clear($game);
    var list = GAMES.length ? GAMES : SLUG_ORDER.map(function (s) { return { slug: s, title: s }; });
    list.forEach(function (g) {
      if (!SPECS[g.slug]) return;
      var sp = SPECS[g.slug];
      var opt = document.createElement('option');
      opt.value = g.slug;
      opt.textContent = g.title + (sp.kind === 'unsupported' ? ' · 暂未接入' : '');
      $game.appendChild(opt);
    });
  }

  function ensureModal() {
    if (!maskEl) buildModal();
  }

  function defaultModalSlug() {
    if (state.gameSlug && SPECS[state.gameSlug]) return state.gameSlug;
    var last = readLS(LAST_KEY);
    if (last && SPECS[last]) return last;
    return SLUG_ORDER[0] || 'moying';
  }

  function openModal(slug) {
    ensureModal();
    if (state.open && state.modalSlug && !slug) return;
    state.open = true;
    var active = document.activeElement;
    state.lastTrigger = active && typeof active.focus === 'function' ? active : null;
    var target = slug && SPECS[slug] ? slug : defaultModalSlug();
    state.modalSlug = target;
    maskEl.hidden = false;
    document.body.classList.add('rank-open');
    if ($game) $game.value = target;
    try { window.localStorage.setItem(LAST_KEY, target); } catch (e) { }
    renderMeta();
    renderFooter();
    renderMyBox();
    // 先把本机最新成绩补交一次，再拉榜
    ensureSyncedFor(target).then(function () {
      if (state.open && state.modalSlug === target) loadBoard(target);
    });
    var cb = maskEl.querySelector('#rank-close');
    if (cb) { try { cb.focus(); } catch (e) { } }
  }

  function closeModal() {
    if (!state.open) return;
    state.open = false;
    state.reqId++;
    if (maskEl) maskEl.hidden = true;
    document.body.classList.remove('rank-open');
    if (state.lastTrigger && typeof state.lastTrigger.focus === 'function') {
      try { state.lastTrigger.focus(); } catch (e) { }
    }
    state.lastTrigger = null;
  }

  function renderMeta() {
    if (!$game) return;
    var slug = state.modalSlug || $game.value;
    var sp = SPECS[slug];
    var g = gameOf(slug);
    if ($cover && g) {
      $cover.src = 'covers/' + slug + '.jpg';
      $cover.alt = g.title + ' 封面';
    }
    if ($metric && sp) {
      $metric.textContent = sp.kind === 'unsupported'
        ? '暂未接入自动上榜'
        : sp.label + (sp.better === 'low' ? ' · 越短越靠前' : ' · 越高越靠前');
    }
  }

  function renderFooter() {
    if (!$foot) return;
    clear($foot);
    $foot.appendChild(el('span', 'rank-foot-note', '每人每款只记最好成绩 · 登录后自动上榜'));
    var box = el('div', 'rank-foot-btns');
    if (!UID) {
      var login = el('button', 'rank-login-btn', '登录 / 注册');
      login.type = 'button';
      login.addEventListener('click', function () {
        if (window.XD && window.XD.Auth && typeof window.XD.Auth.open === 'function') window.XD.Auth.open();
      });
      box.appendChild(login);
    } else {
      var refresh = el('button', 'rank-refresh', '刷新榜单');
      refresh.type = 'button';
      refresh.addEventListener('click', function () {
        var s = state.modalSlug;
        if (!s) return;
        ensureSyncedFor(s).then(function () { if (state.open && state.modalSlug === s) loadBoard(s); });
      });
      box.appendChild(refresh);
    }
    $foot.appendChild(box);
  }

  function renderMyBox() {
    if (!$me) return;
    clear($me);
    var slug = state.modalSlug;
    var sp = SPECS[slug];
    if (!UID || !slug || !sp || sp.kind === 'unsupported') { $me.hidden = true; return; }
    $me.hidden = false;
    var sess = null;
    try { sess = window.XD.Auth.session(); } catch (e) { sess = null; }
    var name = (state.my && state.my.nickname) || sessNick(sess) || state.nickname || '玩家';
    var av = el('span', 'rank-av', avatarChar(name));
    var text = el('div', 'rank-me-text');
    var b = el('b', '', name);
    var sub = el('small', '');
    var localBest = localScoreFor(slug, sp.kind === 'watch');
    if (state.my) {
      var txt = '我的最好成绩：' + fmtValue(slug, state.my.score);
      if (state.myRank) txt += ' · 第 ' + state.myRank + ' 名';
      sub.textContent = txt;
      if (localBest !== null && isBetter(sp, localBest, state.my.score)) {
        sub.textContent = '本机更好成绩：' + fmtValue(slug, localBest) + ' · 正在自动上榜…';
      }
    } else if (localBest !== null) {
      sub.textContent = '本机成绩：' + fmtValue(slug, localBest) + ' · 待自动上榜';
    } else {
      sub.textContent = '还没上榜——玩一局，成绩会自动记录';
    }
    text.appendChild(b);
    text.appendChild(sub);
    var badge = el('span', 'rank-me-badge', state.my ? '已上榜' : '待上榜');
    if (state.my) badge.classList.add('on');
    $me.appendChild(av);
    $me.appendChild(text);
    $me.appendChild(badge);
  }

  function stateBox(icon, title, desc, actionText, onClick) {
    var box = el('div', 'rank-state');
    box.appendChild(el('div', 'rank-state-icon', icon));
    box.appendChild(el('b', '', title));
    if (desc) box.appendChild(el('p', '', desc));
    if (actionText && onClick) {
      var btn = el('button', 'rank-state-btn', actionText);
      btn.type = 'button';
      btn.addEventListener('click', onClick);
      box.appendChild(btn);
    }
    return box;
  }

  function renderSkeleton() {
    clear($board);
    var wrap = el('div', 'rank-skeleton');
    for (var i = 0; i < 4; i++) {
      var row = el('div', 'rank-skel-row');
      row.appendChild(el('i', 'rank-skel-no'));
      row.appendChild(el('i', 'rank-skel-av'));
      row.appendChild(el('i', 'rank-skel-name'));
      row.appendChild(el('i', 'rank-skel-score'));
      wrap.appendChild(row);
    }
    $board.appendChild(wrap);
  }

  function renderBoard() {
    if (!$board) return;
    clear($board);
    var slug = state.modalSlug;
    var sp = SPECS[slug];
    if (!sp) return;
    if (sp.kind === 'unsupported') {
      var note = stateBox('🔗', '这款游戏的成绩暂时读不到',
        '成绩保存在游戏自己的页面里，网站暂时读不到，所以没法自动上榜。其余游戏都已支持自动上榜。');
      $board.appendChild(note);
      return;
    }
    if (state.loading) { renderSkeleton(); return; }
    if (state.error) {
      $board.appendChild(stateBox('📡', '榜单没加载出来', state.error, '重试', function () {
        var s = state.modalSlug;
        ensureSyncedFor(s).then(function () { if (state.open && state.modalSlug === s) loadBoard(s); });
      }));
      return;
    }
    var list = state.currentList || [];
    if (!list.length) {
      var desc = UID ? '还没有人上榜，玩一局拿到成绩就会自动排进来。' : '登录后玩一局，第一个名字就是你。';
      $board.appendChild(stateBox('🏁', '榜单还是空的', desc));
      return;
    }
    var frag = document.createDocumentFragment();
    list.forEach(function (row, idx) {
      var rank = idx + 1;
      var item = el('div', 'rank-row' + (row.user_id === UID ? ' me' : ''));
      var no = el('span', 'rank-no' + (rank <= 3 ? ' rank-' + rank : ''), String(rank));
      var name = row.nickname || '玩家';
      var av = el('span', 'rank-av' + (rank <= 3 ? ' av-' + rank : ''), avatarChar(name));
      var nm = el('span', 'rank-name');
      nm.appendChild(document.createTextNode(name));
      if (row.user_id === UID) nm.appendChild(el('em', 'rank-self-tag', '我'));
      var sc = el('span', 'rank-score', fmtValue(slug, row.score));
      item.appendChild(no);
      item.appendChild(av);
      item.appendChild(nm);
      item.appendChild(sc);
      frag.appendChild(item);
    });
    $board.appendChild(frag);
  }

  function countBetter(slug, score, sp) {
    if (score === null || score === undefined) return Promise.resolve(null);
    var url = BASE_URL + '/rest/v1/' + TABLE + '?slug=eq.' + enc(slug) + '&score=' +
      (sp.better === 'low' ? 'lt' : 'gt') + '.' + enc(score) + '&select=user_id&limit=1';
    return fetchTimeout(url, {
      method: 'HEAD',
      headers: {
        apikey: ANON,
        Authorization: 'Bearer ' + ANON,
        Prefer: 'count=exact',
        Range: '0-0'
      }
    }).then(function (r) {
      if (!r.ok) return null;
      var cr = r.headers.get('content-range') || '';
      var m = cr.match(/\/(\d+)$/);
      if (!m) return null;
      return parseInt(m[1], 10) + 1;
    }).catch(function () { return null; });
  }

  function friendlyError(err) {
    try { console.warn('[排行榜] 读取失败', err && (err.code || ''), err && (err.message || err)); } catch (e) { }
    if (!err || err.status === 0) return '网络有点慢，稍后再试一次。';
    if (err.status === 404 || err.code === '42P01' || err.code === 'PGRST205' || err.code === 'PGRST202') {
      return '排行榜暂时不可用，请稍后再试。';
    }
    return '排行榜暂时不可用，稍后再试。';
  }

  function loadBoard(slug) {
    var req = ++state.reqId;
    state.modalSlug = slug;
    state.loading = true;
    state.error = '';
    state.currentList = [];
    state.my = null;
    state.myRank = null;
    renderMeta();
    renderMyBox();
    renderBoard();

    var sp = SPECS[slug];
    if (!sp || sp.kind === 'unsupported') { state.loading = false; renderBoard(); return Promise.resolve(); }
    if (!BASE_URL || !ANON) {
      state.loading = false;
      state.error = '排行榜服务还没配置。';
      renderBoard();
      return Promise.resolve();
    }
    var low = sp.better === 'low';
    var order = 'score.' + (low ? 'asc' : 'desc') + ',updated_at.asc';
    var pList = apiGet(TABLE + '?select=user_id,nickname,score,updated_at&slug=eq.' + enc(slug) + '&order=' + order + '&limit=20');
    var uid = UID;
    var pMy = uid
      ? apiGet(TABLE + '?select=user_id,nickname,score,updated_at&slug=eq.' + enc(slug) + '&user_id=eq.' + enc(uid) + '&limit=1')
      : Promise.resolve(null);

    return Promise.all([pList, pMy]).then(function (res) {
      if (req !== state.reqId) return;
      var list = Array.isArray(res[0]) ? res[0] : [];
      var my = (res[1] && res[1][0]) || null;
      state.currentList = list;
      state.my = my;
      state.myRank = null;
      if (my) {
        for (var i = 0; i < list.length; i++) {
          if (list[i].user_id === my.user_id) { state.myRank = i + 1; break; }
        }
      }
      state.loading = false;
      state.error = '';
      renderBoard();
      renderMyBox();
      if (my && state.myRank === null) {
        var myScore = numOrNull(my.score);
        countBetter(slug, myScore, sp).then(function (rank) {
          if (req !== state.reqId) return;
          state.myRank = rank;
          renderMyBox();
        });
      }
    }).catch(function (err) {
      if (req !== state.reqId) return;
      state.loading = false;
      state.error = friendlyError(err);
      renderBoard();
      renderMyBox();
    });
  }

  function scheduleModalReload(slug) {
    if (modalReloadTimer) clearTimeout(modalReloadTimer);
    modalReloadTimer = setTimeout(function () {
      modalReloadTimer = null;
      if (state.open && state.modalSlug === slug) loadBoard(slug);
    }, 250);
  }

  var toastEl = null, toastTimer = null;
  function showToast(text) {
    if (!toastEl) {
      toastEl = el('div', 'rank-toast');
      toastEl.setAttribute('role', 'status');
      toastEl.setAttribute('aria-live', 'polite');
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = text;
    toastEl.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      if (toastEl) toastEl.classList.remove('show');
    }, 2400);
  }

  // ============================================================
  // 初始化
  // ============================================================
  function bindTriggers() {
    var btns = document.querySelectorAll('#btn-rank, .rank-trigger');
    for (var i = 0; i < btns.length; i++) {
      if (btns[i].__rankBound) continue;
      btns[i].__rankBound = true;
      (function (btn) {
        btn.addEventListener('click', function (ev) {
          ev.preventDefault();
          openModal(state.gameSlug || null);
        });
      })(btns[i]);
    }
  }

  function init() {
    buildModal();
    bindTriggers();
    if (window.XD && window.XD.Auth && window.XD.Auth.configured()) {
      window.XD.Auth.onChange(function (sess) { handleAuth(sess); });
      var s0 = null;
      try { s0 = window.XD.Auth.session(); } catch (e) { s0 = null; }
      handleAuth(s0);
      window.XD.Auth.ready().then(function (sess) {
        handleAuth(sess);
      }).catch(function () { });
    } else {
      handleAuth(null);
    }
    obsTimer = setInterval(tick, TICK_MS);
  }

  window.XD.Rank = {
    setGame: setGame,
    open: function (slug) { openModal(slug || null); },
    close: closeModal,
    syncAll: function () { if (UID) requestSync(true); },
    _localScore: localScoreFor,
    _specs: SPECS,
    _state: state,
    _db: function () { return DB; }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();