// mini游戏盒 · Service Worker（v9c 雾霾蓝 · 性能优化版 · v76《植物大战僵尸 · 双阵营》新版本：墓碑产阳光、自动收阳光、画面与攻击细节升级）
// 规则：
// 1) games/、covers/ 放进固定不变的 mgb-media-v2：本机有就直接返回，更新网站不删除
// 2) 门户/播放页放进固定 mgb-shell-main：先用缓存秒开，同时后台更新，不再因版本升级清空缓存
// 3) 旧的 mgb-media-v1 保留，不批量复制、不删除：用到哪一条就按条搬进 mgb-media-v2
// 4) 只有某个游戏更新时，才单独删那一个游戏在缓存里的条目

var SHELL = 'mgb-shell-main';         // 固定名称，永远不要按版本改名
var MEDIA = 'mgb-media-v2';           // 固定名称，永远不要随版本改名
var LEGACY_MEDIA = ['mgb-media-v1']; // 旧版媒体缓存：懒迁移，不整体删除
var META = 'mgb-meta';               // 只记录哪些更新已经处理过，避免重复删同一个条目
var BASE = new URL('./', self.location.href).pathname;
// 每次真正更新的游戏单独列在这里（只删更新游戏的旧 HTML，不删其它游戏、不删没变的资源）
var MEDIA_INVALIDATIONS = {
  'games-20261226-v39': ['games/moying/index.html', 'games/mahjong/index.html'],
  'games-20261226-v40': ['games/moying/index.html'],
  'games-20261227-v45': ['games/moying/index.html', 'games/moying/assets/score.mp3'],
  'games-20261227-v46': ['games/moying/index.html'],
  'games-20261228-v47': ['games/moying/index.html'],
  'games-20261228-v48': ['games/moying/index.html'],
    'games-20261228-v51': ['games/watermelon/index.html'],
  'games-20261228-v53': ['games/chifeng/index.html'],
  'games-20261228-v54': ['games/chifeng/index.html'],
  'games-20261228-v56': ['games/chifeng/index.html'],
  'games-20261228-v57': ['games/chifeng/index.html'],
  'games-20261228-v58': ['games/chifeng/index.html'],
  'games-20261228-v59': ['games/chifeng/index.html'],
  'games-20261229-v60': ['games/chifeng/index.html'],
  'games-20261229-v64': ['games/watermelon/index.html', 'games/watermelon/desktop.html', 'games/watermelon/mobile.html'],
  'games-20270101-v66': ['games/chifeng/index.html'],
  'games-20270102-v67': ['games/chifeng/index.html'],
  'games-20270102-v68': ['games/game2048/index.html'],
  'games-20270102-v69': ['games/rubberband/index.html'],
  'games-20270102-v70': ['games/watermelon/mobile.html', 'games/watermelon/desktop.html', 'games/trap/index.html'],
  'games-20270102-v72': ['games/sudoku/index.html'],
  'games-20270102-v73': ['games/pvz/index.html'],
  'games-20270102-v74': ['games/pvz/index.html'],
  'games-20270102-v75': ['games/pvz/index.html'],
  'games-20270102-v76': ['games/pvz/index.html']
};

// 记录本次安装是否为全新安装：全新安装没有历史缓存需要失效，避免激活时机晚于首次加载时把刚写入的新 HTML 误删
var SKIP_MEDIA_INVALIDATIONS = false;
self.addEventListener('install', function (e) {
  try { SKIP_MEDIA_INVALIDATIONS = !self.registration.active; } catch (err) { SKIP_MEDIA_INVALIDATIONS = false; }
  e.waitUntil(self.skipWaiting());
});

function mediaCache() { return caches.open(MEDIA); }
function shellCache() { return caches.open(SHELL); }
function isMedia(url) {
  return url.pathname.indexOf(BASE + 'games/') === 0 || url.pathname.indexOf(BASE + 'covers/') === 0;
}
function keyOf(url) {
  return new Request(url.origin + url.pathname);
}

self.addEventListener('activate', function (e) {
  e.waitUntil((async function () {
    var shell = await shellCache();
    var keys = await caches.keys();
    // 旧壳缓存只装 index/play 两个小页面：先原样复制到固定壳缓存，再删旧壳
    // 游戏/封面所在的媒体缓存一律保留，用户手机上的缓存不会因为站点更新被清空
    for (var k1 of keys) {
      if (k1.indexOf('mgb-shell-') !== 0 || k1 === SHELL) continue;
      try {
        var old = await caches.open(k1);
        var reqs = await old.keys();
        for (var r of reqs) {
          var u = new URL(r.url);
          if (u.origin !== self.location.origin || isMedia(u)) continue;
          var ck = keyOf(u);
          if (await shell.match(ck)) continue;
          var res = await old.match(r);
          if (res && res.ok && res.status === 200) await shell.put(ck, res.clone());
        }
      } catch (err) { /* 单个旧缓存损坏不影响整体 */ }
    }
    for (var k2 of keys) {
      if (k2.indexOf('mgb-shell-') === 0 && k2 !== SHELL) {
        try { await caches.delete(k2); } catch (err) { }
      }
    }
    // 吴一把更新过：只删旧版媒体缓存里这一条，不删整个旧缓存，其它游戏和其他人的缓存都不动
    for (var ln of LEGACY_MEDIA) {
      try {
        if (await caches.has(ln)) {
          var lc = await caches.open(ln);
          await lc.delete(keyOf(new URL(BASE + 'games/wuyiba/index.html', self.location.origin)));
        }
      } catch (err) { }
    }
    // 本次更新的墨影/麻将：只删这两个游戏的旧 HTML 条目，资源缓存全部保留；处理一次后写标记，以后不再重复删
    try {
      var meta = await caches.open(META);
      for (var tag of Object.keys(MEDIA_INVALIDATIONS)) {
        var markKey = keyOf(new URL(BASE + '__sw-invalidated/' + tag, self.location.origin));
        if (await meta.match(markKey)) continue;
        if (SKIP_MEDIA_INVALIDATIONS) {
          try { await meta.put(markKey, new Response('1')); } catch (err) { }
          continue;
        }
        for (var rel of MEDIA_INVALIDATIONS[tag]) {
          var rk = keyOf(new URL(BASE + rel, self.location.origin));
          for (var cn of [MEDIA].concat(LEGACY_MEDIA)) {
            try {
              var cc = await caches.open(cn);
              await cc.delete(rk);
            } catch (err) { }
          }
        }
        try { await meta.put(markKey, new Response('1')); } catch (err) { }
      }
    } catch (err) { }
    await self.clients.claim();
    // 老用户升级到新 SW 时，立刻把两个页面壳刷成线上当前版本，避免下一次打开仍拿到旧页头/旧 favicon
    if (!SKIP_MEDIA_INVALIDATIONS) {
      try {
        var sh = await shellCache();
        await Promise.all(['index.html', 'play.html'].map(async function (page) {
          var pu = new URL(page, self.location.href);
          try {
            var pr = await fetch(pu.href, { credentials: 'same-origin', cache: 'no-cache' });
            if (pr && pr.ok && pr.status === 200) await sh.put(keyOf(pu), pr.clone());
          } catch (err) { }
        }));
      } catch (err) { }
      // 老用户刚打开时页面还是旧首页壳：壳已刷新完，自动重载首页一次，无需手动再刷（带 #play/ 的游戏内页面不动）
      try {
        var wins = await self.clients.matchAll({ type: 'window' });
        for (var wi = 0; wi < wins.length; wi++) {
          try {
            var w = wins[wi];
            var wu = new URL(w.url);
            var isHome = wu.origin === self.location.origin && (wu.pathname === BASE || wu.pathname === BASE + 'index.html');
            var isPlay = wu.origin === self.location.origin && wu.pathname === BASE + 'play.html';
            if (((isHome && !wu.hash) || isPlay) && typeof w.navigate === 'function') {
              // 不 await：激活流程若等重载会互相卡住；发起后让 activate 正常结束
              try { Promise.resolve(w.navigate(wu.href)).catch(function () { }); } catch (err) { }
            }
          } catch (err) { }
        }
      } catch (err) { }
    }
  })());
});

// 同一个 URL 同时被多处请求（首页预加载 + 播放页 iframe 一起要）只下载一次；
// 网络请求与发起页解耦：就算预加载页面关了，已经开始下载的游戏也会继续下完并写入缓存
var inflight = {};
var ctrls = {};
// 墨影开场先要用的几张图走最高优先级，其它大图不跟它们抢带宽
function mediaPriority(url) {
  if (url.pathname.indexOf(BASE + 'games/moying/assets/') < 0) return 'auto';
  var f = url.pathname.split('/').pop();
  if (f === 'intro.webp' || f === 'logo.webp' || f === 'title.webp' || f.indexOf('intros') === 0) return 'high';
  return 'auto';
}
function download(url, key) {
  if (inflight[key]) return inflight[key];
  var ctrl = new AbortController();
  ctrls[key] = ctrl;
  // 只清理自己这一轮任务：被取消后立刻重新发起的同 URL 下载不能被旧任务误删
  function cleanup() {
    if (ctrls[key] !== ctrl) return;
    delete inflight[key]; delete ctrls[key];
  }
  var u = new URL(url);
  var media = isMedia(u);
  var opts = { credentials: 'same-origin', signal: ctrl.signal };
  if (media) {
    var pr = mediaPriority(u);
    if (pr !== 'auto') opts.priority = pr;
    // 游戏 HTML（含横竖屏分页面）必须回源校验，避免 GitHub Pages 10 分钟 HTTP 缓存把旧版页面重新写回本机缓存
    if (u.pathname.indexOf(BASE + 'games/') === 0 && u.pathname.slice(-5) === '.html') opts.cache = 'no-cache';
  } else {
    // 页面壳更新必须绕过浏览器 HTTP 缓存（GitHub Pages 有 10 分钟强缓存），否则发新版后仍会拿到旧播放页
    opts.cache = 'no-cache';
    opts.priority = 'high';
  }
  var p = fetch(url, opts).then(function (res) {
    if (!res || !res.ok || res.status !== 200) {
      cleanup();
      return { res: res, done: Promise.resolve() };
    }
    var copy = res.clone();
    var cacheName = media ? MEDIA : SHELL;
    var done = caches.open(cacheName).then(function (c) { return c.put(keyOf(new URL(url)), copy); }).catch(function () { });
    done.then(cleanup, cleanup);
    return { res: res, done: done };
  }, function (err) {
    cleanup();
    throw err;
  });
  inflight[key] = p;
  return p;
}
function abortKey(k) {
  var c = ctrls[k];
  if (!c) return;
  // 先摘掉 in-flight 登记再 abort：同一帧内到达的新请求会重新走网络，而不是拿到正在取消的旧 Promise
  delete ctrls[k]; delete inflight[k];
  try { c.abort(); } catch (err) { }
}
function abortPrefix(prefix, keepPrefix) {
  Object.keys(ctrls).forEach(function (k) {
    if (k.indexOf(prefix) === 0 && !(keepPrefix && k.indexOf(keepPrefix) === 0)) abortKey(k);
  });
}

// 旧媒体缓存按条懒搬：命中一条就复制到固定媒体缓存并删掉旧缓存里的这一条，避免占两份空间
function legacyHit(keyReq) {
  return (async function () {
    for (var name of LEGACY_MEDIA) {
      try {
        if (!(await caches.has(name))) continue;
        var c = await caches.open(name);
        var hit = await c.match(keyReq);
        if (!hit) continue;
        try {
          var mc = await mediaCache();
          await mc.put(keyReq, hit.clone());
          await c.delete(keyReq);
        } catch (err) { }
        return hit;
      } catch (err) { }
    }
    return null;
  })();
}

// 首页正在点的游戏优先：停掉后台空闲预热的那一款，把带宽让出来
self.addEventListener('message', function (e) {
  var d = e.data || {};
  if (d.type === 'cancel-game' && d.slug) {
    abortPrefix(self.location.origin + BASE + 'games/' + d.slug + '/');
  }
  // 用户点了某款游戏：其它后台预热的游戏全停，只保留正在点的这款（和播放页共用同一个下载）
  if (d.type === 'focus-game') {
    var keep = d.slug ? self.location.origin + BASE + 'games/' + d.slug + '/' : '';
    abortPrefix(self.location.origin + BASE + 'games/', keep);
  }
  // 首页封面后台预取在用户点开游戏/离开首页时全部停掉，避免和播放页抢带宽
  if (d.type === 'cancel-covers') {
    abortPrefix(self.location.origin + BASE + 'covers/');
  }
  // 首次访问时顺手把门户/播放页两个小壳页面存进壳缓存，下次返回或重开直接本机秒开，不用再等网络
  if (d.type === 'warm-shell') {
    e.waitUntil((async function () {
      var cache = await shellCache();
      var list = ['play.html', 'index.html'];
      await Promise.all(list.map(async function (p) {
        var u = new URL(p, self.location.href);
        var k = keyOf(u);
        if (await cache.match(k)) return;
        try {
          var item = await download(u.href, u.origin + u.pathname);
          if (item) await item.done;
        } catch (err) { }
      }));
    })());
  }
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;   // Supabase 等跨域请求不拦截
  if (req.headers.has('range')) return;             // 音视频分段请求走网络

  var clean = url.origin + url.pathname;
  var keyReq = new Request(clean);

  if (isMedia(url)) {
    // 游戏/封面：固定媒体缓存优先；没有再看旧版 mgb-media-v1，并按条搬过来；都没有才走网络
    var mediaWork = mediaCache().then(function (cache) { return cache.match(keyReq); }).then(function (hit) {
      if (hit) return { hit: hit };
      return legacyHit(keyReq).then(function (lhit) {
        if (lhit) return { hit: lhit };
        return download(clean, clean).then(function (item) { return { item: item }; });
      });
    });
    e.waitUntil(mediaWork.then(function (w) { return w.item ? w.item.done : undefined; }).catch(function () { }));
    e.respondWith(mediaWork.then(function (w) {
      if (w.hit) return w.hit;
      if (!w.item || !w.item.res) return Response.error();
      if (!w.item.res.ok) return w.item.res;
      return w.item.res.clone();
    }).catch(function () { return Response.error(); }));
    return;
  }

  // 门户/播放页：固定壳缓存先用缓存立即返回，同时后台悄悄拉新版写回，下次打开就是新壳
  var shellWork = shellCache().then(function (cache) { return cache.match(keyReq); });
  var net = download(clean, clean).catch(function () { return null; });
  e.waitUntil(net.then(function (item) { return item ? item.done : undefined; }).catch(function () { }));
  e.respondWith(shellWork.then(function (hit) {
    if (hit) return hit;
    return net.then(function (item) {
      if (!item || !item.res) return Response.error();
      if (!item.res.ok) return item.res;
      return item.res.clone();
    });
  }).catch(function () { return Response.error(); }));
});