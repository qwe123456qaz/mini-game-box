// mini游戏盒 · 账号云存档同步（把 localStorage 里的游戏存档按「键」同步到账号）
// 约定：xd_ 开头的键是站内自用（登录态、最近在玩、同步指纹），不同步；其余键全部视为游戏存档。
// 《赤锋行动》的 redline/sortie-v1 是当前浏览器临时对局暂存（开发说明也明确只在当前浏览器保留），不上传云端，避免跨设备续战串档或频繁写入。
// 《2048游戏》的 game2048-best-v1 只保留更高分，避免旧设备较低的最高分覆盖云端更高成绩。
// 《套皮筋爆西瓜》的 xigua-bandi-v2 合并已爆开水果并取更短用时，避免旧进度覆盖云端记录。
// 流程：进游戏前 prepare() 拉云端并做合并（本机没动过的键以云端为准，本机新改的键上传）→ 游戏运行中每 1.4 秒对比一次，有变化就上传/删除。
(function () {
  var PREFIX = 'xd_';
  var EPHEMERAL = { 'redline/sortie-v1': 1 };
  var POLL_MS = 1400;
  var cfg = window.XD_AUTH || {};
  var auth = window.XD.Auth;

  var meta = {};      // slot -> 上次同步成功时的值指纹（按账号分，存在 xd_sync_meta_v1:<uid>）
  var last = {};      // slot -> 上次同步时的值
  var timer = null, busy = false;
  var status = { state: 'idle', text: '' };
  var statusSubs = [];
  var bound = false;
  var active = false;

  function base() { return String(cfg.url || '').replace(/\/+$/, ''); }
  function hasOwn(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function fnv(s) {
    s = String(s);
    var h1 = 0x811c9dc5, h2 = 0x9e3779b1;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
      h2 = Math.imul(h2 + c * (i + 1), 0x85ebca6b) >>> 0;
    }
    return h1.toString(16) + '.' + h2.toString(16) + '.' + s.length;
  }
  function snapshot() {
    var o = {};
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf(PREFIX) === 0 || EPHEMERAL[k]) continue;
        o[k] = localStorage.getItem(k);
      }
    } catch (e) { /* ignore */ }
    return o;
  }
  function metaKey(uid) { return 'xd_sync_meta_v1:' + uid; }
  function loadMeta(uid) { try { var m = JSON.parse(localStorage.getItem(metaKey(uid)) || '{}'); return (m && typeof m === 'object') ? m : {}; } catch (e) { return {}; } }
  function saveMeta(uid) { try { localStorage.setItem(metaKey(uid), JSON.stringify(meta)); } catch (e) { /* ignore */ } }
  // 《赤锋行动》存档保护：同一账号里本地与云端进度不同时，保留进度更高的一份，避免新设备/慢加载写出的初始存档反盖旧存档
  function redlineProgress(val) {
    try {
      var o = JSON.parse(val);
      if (!o || typeof o !== 'object') return null;
      return {
        best: Number(o.best || o.high || 0) || 0,
        stage: Number(o.stage || 0) || 0,
        wins: Number(o.wins || 0) || 0
      };
    } catch (e) { return null; }
  }
  function pickRedline(lval, rval) {
    var l = redlineProgress(lval), r = redlineProgress(rval);
    if (!l || !r) return null;
    if (l.best !== r.best) return l.best > r.best ? 'local' : 'remote';
    if (l.stage !== r.stage) return l.stage > r.stage ? 'local' : 'remote';
    if (l.wins !== r.wins) return l.wins > r.wins ? 'local' : 'remote';
    return null;
  }
  function pickNumberMax(lval, rval) {
    var l = Number(lval), r = Number(rval);
    if (!isFinite(l) || !isFinite(r) || l === r) return null;
    return l > r ? 'local' : 'remote';
  }
  // 《套皮筋爆西瓜》存档归一化：保留已爆开水果、每种水果最快用时与全局最快用时
  function xiguaNorm(val) {
    var o;
    try { o = JSON.parse(val); } catch (e) { return null; }
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
    var done = {}, times = {};
    if (o.done && typeof o.done === 'object' && !Array.isArray(o.done)) {
      Object.keys(o.done).forEach(function (k) { if (o.done[k]) done[k] = true; });
    }
    if (!Object.keys(done).length && typeof o.bestCleared === 'number' && isFinite(o.bestCleared)) {
      var n = Math.max(0, Math.min(4, Math.floor(o.bestCleared)));
      ['orange', 'apple', 'watermelon', 'pumpkin'].slice(0, n).forEach(function (id) { done[id] = true; });
    }
    if (o.bestTimes && typeof o.bestTimes === 'object' && !Array.isArray(o.bestTimes)) {
      Object.keys(o.bestTimes).forEach(function (k) {
        var t = Number(o.bestTimes[k]);
        if (isFinite(t) && t > 0) times[k] = Math.round(t * 100) / 100;
      });
    }
    var out = { done: {}, bestTimes: {} };
    Object.keys(done).sort().forEach(function (k) { out.done[k] = true; });
    Object.keys(times).sort().forEach(function (k) { out.bestTimes[k] = times[k]; });
    var bt = Number(o.bestTime);
    if (o.bestTime !== null && isFinite(bt) && bt > 0) out.bestTime = Math.round(bt * 100) / 100;
    return out;
  }
  function mergeXigua(lval, rval) {
    var l = xiguaNorm(lval), r = xiguaNorm(rval);
    if (!l || !r) return null;
    var done = {}, times = {}, bt = null;
    [l, r].forEach(function (o) {
      Object.keys(o.done).forEach(function (k) { done[k] = true; });
      Object.keys(o.bestTimes).forEach(function (k) {
        if (times[k] === undefined || o.bestTimes[k] < times[k]) times[k] = o.bestTimes[k];
      });
      if (typeof o.bestTime === 'number' && (bt === null || o.bestTime < bt)) bt = o.bestTime;
    });
    var out = { done: {}, bestTimes: {} };
    Object.keys(done).sort().forEach(function (k) { out.done[k] = true; });
    Object.keys(times).sort().forEach(function (k) { out.bestTimes[k] = times[k]; });
    if (bt !== null) out.bestTime = bt;
    return JSON.stringify(out);
  }
  function setStatus(st, text) {
    status = { state: st, text: text };
    statusSubs.slice().forEach(function (f) { try { f(status); } catch (e) { /* ignore */ } });
  }

  // 调 Supabase PostgREST；401 时刷新一次 token 再重试
  function api(method, path, body, prefer, retried) {
    return auth.ready().then(function (sess) {
      if (!sess || !sess.access_token) throw new Error('未登录');
      var h = { 'apikey': cfg.anonKey, 'Authorization': 'Bearer ' + sess.access_token, 'Content-Type': 'application/json' };
      if (prefer) h['Prefer'] = prefer;
      var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      var timer = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (e) { } }, 12000) : null;
      var init = { method: method, headers: h, body: body != null ? JSON.stringify(body) : undefined };
      if (ctrl) init.signal = ctrl.signal;
      return fetch(base() + '/rest/v1/' + path, init).then(function (r) {
        if (timer) clearTimeout(timer);
        if (r.status === 401 && !retried) {
          return auth.refresh().then(function (s) { if (!s) throw new Error('登录已过期，请重新登录'); return api(method, path, body, prefer, true); });
        }
        if (!r.ok) return r.text().then(function (t) { throw new Error('REST ' + r.status + ' ' + String(t).slice(0, 160)); });
        return r;
      }, function (err) {
        if (timer) clearTimeout(timer);
        throw err;
      });
    });
  }

  function pushChunks(uid, changes) {
    var slots = Object.keys(changes);
    if (!slots.length) return Promise.resolve();
    var now = new Date().toISOString();
    var groups = [];
    for (var i = 0; i < slots.length; i += 40) groups.push(slots.slice(i, i + 40));
    return groups.reduce(function (p, g) {
      return p.then(function () {
        var rows = g.map(function (slot) { return { user_id: uid, slot: slot, data: changes[slot], updated_at: now }; });
        return api('POST', 'saves?on_conflict=user_id,slot', rows, 'resolution=merge-duplicates,return=minimal');
      });
    }, Promise.resolve());
  }

  // 进游戏前：拉云端 + 合并（本机存档优先保留本机改过的，没改过的跟随云端）
  function prepare() {
    return auth.ready().then(function (sess) {
      if (!sess || !auth.configured()) return false;
      var uid = sess.user.id;
      meta = loadMeta(uid);
      return api('GET', 'saves?select=slot,data,updated_at').then(function (r) { return r.json(); }).then(function (rows) {
        if (!Array.isArray(rows)) throw new Error('返回格式不对');
        var remote = {};
        rows.forEach(function (row) {
          if (row && typeof row.slot === 'string' && !EPHEMERAL[row.slot]) remote[row.slot] = (typeof row.data === 'string') ? row.data : JSON.stringify(row.data);
        });
        var local = snapshot();
        var pushObj = {}, pushCount = 0, metaDirty = false;

        Object.keys(remote).forEach(function (slot) {
          var rval = remote[slot], lval = local[slot];
          if (lval === rval) { if (meta[slot] !== fnv(rval)) { meta[slot] = fnv(rval); metaDirty = true; } return; }
          if (lval === undefined) { // 本机没有 → 用云端的
            try { localStorage.setItem(slot, rval); } catch (e) { /* ignore */ }
            meta[slot] = fnv(rval); metaDirty = true; return;
          }
          var winner = slot === 'redline/operation-v1' ? pickRedline(lval, rval) : (slot === 'game2048-best-v1' ? pickNumberMax(lval, rval) : null);
          var mergedVal = null;
          if (slot === 'xigua-bandi-v2') {
            var mx = mergeXigua(lval, rval);
            if (mx === null) winner = null;
            else if (mx === rval) winner = 'remote';
            else if (mx === lval) winner = 'local';
            else { winner = 'merged'; mergedVal = mx; }
          }
          if (winner === 'remote' || (winner === null && meta[slot] !== undefined && meta[slot] === fnv(lval))) { // 云端进度更高或本机没动过 → 采用云端
            try { localStorage.setItem(slot, rval); } catch (e) { /* ignore */ }
            meta[slot] = fnv(rval); metaDirty = true;
          } else if (winner === 'merged') { // 两边各有进度 → 合并后同时更新本机与云端
            try { localStorage.setItem(slot, mergedVal); } catch (e) { /* ignore */ }
            pushObj[slot] = mergedVal; pushCount++; meta[slot] = fnv(mergedVal); metaDirty = true;
          } else { // 本机进度更高，或本机改过/首次同步 → 上传本机
            pushObj[slot] = lval; pushCount++; meta[slot] = fnv(lval); metaDirty = true;
          }
        });

        Object.keys(local).forEach(function (slot) {
          if (hasOwn(remote, slot)) return;
          if (hasOwn(meta, slot)) { // 以前同步过、现在云端没了 → 另一台设备删掉了 → 本机也删
            try { localStorage.removeItem(slot); } catch (e) { /* ignore */ }
            delete meta[slot]; metaDirty = true;
          } else { pushObj[slot] = local[slot]; pushCount++; meta[slot] = fnv(local[slot]); metaDirty = true; }
        });

        if (metaDirty) saveMeta(uid);
        active = true;
        if (!pushCount) { last = snapshot(); setStatus('ok', '存档已同步'); return true; }
        setStatus('syncing', '上传本机存档…');
        return pushChunks(uid, pushObj).then(function () { last = snapshot(); saveMeta(uid); setStatus('ok', '存档已同步'); return true; });
      });
    }).catch(function (e) {
      active = false;
      console.warn('[save-sync] prepare 失败：', e);
      setStatus('err', '存档没同步上（先用本机存档）');
      return false;
    });
  }

  function tick() {
    if (!active) return;
    var sess = auth.session();
    if (!sess || busy) return;
    var cur = snapshot();
    var changes = {}, dels = [];
    Object.keys(cur).forEach(function (k) { if (cur[k] !== last[k]) changes[k] = cur[k]; });
    Object.keys(last).forEach(function (k) { if (!hasOwn(cur, k)) dels.push(k); });
    if (!Object.keys(changes).length && !dels.length) return;
    var uid = sess.user.id;
    busy = true;
    setStatus('syncing', '存档同步中…');
    pushChunks(uid, changes).then(function () {
      return dels.reduce(function (p, slot) {
        return p.then(function () { return api('DELETE', 'saves?user_id=eq.' + uid + '&slot=eq.' + encodeURIComponent(slot), null, 'return=minimal'); });
      }, Promise.resolve());
    }).then(function () {
      Object.keys(changes).forEach(function (k) { meta[k] = fnv(changes[k]); last[k] = changes[k]; });
      dels.forEach(function (k) { delete meta[k]; delete last[k]; });
      saveMeta(uid);
      busy = false; setStatus('ok', '存档已同步');
    }).catch(function (e) {
      busy = false; console.warn('[save-sync] 上传失败：', e);
      setStatus('err', '同步失败，稍后重试…');
    });
  }

  function watch() {
    stop();
    active = true; // prepare() 已成功，重新开始轮询上传（stop() 会清掉 active，这里要恢复）
    last = snapshot();
    timer = setInterval(tick, POLL_MS);
    if (!bound) {
      bound = true;
      window.addEventListener('pagehide', function () { try { tick(); } catch (e) { /* ignore */ } });
      document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') { try { tick(); } catch (e) { /* ignore */ } } });
    }
  }
  function stop() { active = false; if (timer) { clearInterval(timer); timer = null; } }

  window.XD = window.XD || {};
  window.XD.Sync = {
    prepare: prepare,
    watch: watch,
    stop: stop,
    flush: tick,
    status: function () { return status; },
    onStatus: function (cb) { if (typeof cb === 'function') statusSubs.push(cb); }
  };
})();