// mini游戏盒 · 游玩次数（Supabase game_plays 表：所有人可读；+1 只能通过 rpc increment_play）
// 没配 Supabase（或断网）时静默降级：首页不显示次数，不影响任何游戏。
(function () {
  var cfg = window.XD_AUTH || {};
  var CACHE_KEY = 'xd_plays_cache_v1';
  var cache = {};        // slug -> plays
  var loaded = false;
  var subs = [];

  // 先把上次拿到的次数同步读出来：复访时首屏直接按游玩量排好序，不用等跨洋请求回来再跳一下
  try {
    var cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    if (cached && typeof cached === 'object') {
      Object.keys(cached).forEach(function (k) {
        var n = Number(cached[k]);
        if (typeof k === 'string' && isFinite(n) && n >= 0) cache[k] = n;
      });
      if (Object.keys(cache).length) loaded = true;
    }
  } catch (e) { /* ignore */ }
  function persist() { try { localStorage.setItem(CACHE_KEY, JSON.stringify(cache)); } catch (e) { /* ignore */ } }

  function configured() { return !!(cfg.url && cfg.anonKey); }
  function base() { return String(cfg.url || '').replace(/\/+$/, ''); }
  function headers() { return { apikey: cfg.anonKey, 'Content-Type': 'application/json' }; }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  function fmt(n) {
    n = Number(n) || 0;
    if (n >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, '') + ' 万';
    return String(n);
  }
  function emit() { subs.forEach(function (f) { try { f(cache); } catch (e) { /* ignore */ } }); }

  // 拉全站次数表
  function fetchAll() {
    if (!configured()) return Promise.resolve(null);
    return fetch(base() + '/rest/v1/game_plays?select=slug,plays', { headers: headers() })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (rows) {
        var m = {};
        (rows || []).forEach(function (x) { if (x && typeof x.slug === 'string') m[x.slug] = Number(x.plays) || 0; });
        cache = m; loaded = true; persist(); emit();
        return m;
      })
      .catch(function (e) { console.warn('[plays] 读取游玩次数失败：', e && e.message || e); return null; });
  }

  // 给某款游戏 +1，返回最新次数（失败返回 null）
  function count(slug) {
    if (!configured() || !slug) return Promise.resolve(null);
    return fetch(base() + '/rest/v1/rpc/increment_play', { method: 'POST', headers: headers(), body: JSON.stringify({ p_slug: slug }) })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (n) { n = Number(n); if (!isFinite(n) || n <= 0) return null; cache[slug] = n; persist(); emit(); return n; })
      .catch(function (e) { console.warn('[plays] 游玩次数 +1 失败：', e && e.message || e); return null; });
  }

  window.XD = window.XD || {};
  window.XD.Plays = {
    configured: configured,
    fetchAll: fetchAll,
    count: count,
    fmt: fmt,
    get: function (slug) { return has(cache, slug) ? cache[slug] : null; },
    all: function () { return cache; },
    isLoaded: function () { return loaded; },
    onChange: function (f) { if (typeof f === 'function') subs.push(f); }
  };
})();