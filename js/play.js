// mini游戏盒 v2 · 播放页逻辑：按 ?g=<slug> 打开对应游戏，记录最近在玩，处理全屏
(function () {
  var GAMES = window.GAMES || [];
  var RECENT_KEY = 'xd_recent_v1';
  // 从首页内嵌打开时（srcdoc iframe）没有自己的地址栏，用 <base> 解析所有相对路径
  var EMBED = !!window.__MGB_EMBED__;
  var BASE_URL = document.baseURI || location.href;

  // 每个游戏 index.html 的实际大小（字节，线上 LF 格式）；加载进度只按真实接收字节计算
  var HTML_BYTES = { chifeng: 19388119, drawguess: 538184, drawonline: 1071, gomoku: 182700, herofighter: 28013, kof: 125150, liars: 9320445, luhuoling: 105263, mahjong: 1651002, moying: 2590769, nightshift: 107714, race: 1099475, shenzhou: 14072483, siji: 433676, ski: 90276, slingshot: 856601, sqgta: 10396406, trap: 437858, watermelon: 1117, wuyiba: 78511, game2048: 23594, rubberband: 819059, sudoku: 79062, pvz: 7702083 };
  // 按屏幕方向提供独立页面的游戏：横屏/竖屏各自一份 HTML，进度按实际下载的那份精确计算
  var HTML_BYTES_VARIANT = { watermelon: { desktop: 1048872, mobile: 1047703 } };
  // 带独立资源文件的游戏：每个资源的精确字节数（用于真实总进度，不估算）
  var ASSET_BYTES = {"moying":{"assets/azure.webp":611086,"assets/dao.webp":711556,"assets/fan.webp":594884,"assets/guardian.webp":611234,"assets/heroes.webp":501818,"assets/ink.webp":1373716,"assets/inkwyrm.webp":602440,"assets/intro.webp":264204,"assets/introsa.webp":310764,"assets/introsb.webp":290492,"assets/introsc.webp":194528,"assets/jian.webp":538704,"assets/lake.webp":153234,"assets/logo.webp":118158,"assets/peaks.webp":255308,"assets/pen.webp":653842,"assets/phoenix.webp":665244,"assets/pine.webp":264042,"assets/qin.webp":554844,"assets/scales.webp":345106,"assets/score_v2.mp3":1223133,"assets/spear.webp":779634,"assets/talent_j0.webp":34472,"assets/talent_j1.webp":27888,"assets/talent_j2.webp":38234,"assets/talent_j3.webp":31854,"assets/talent_j4.webp":29792,"assets/talent_j5.webp":25760,"assets/talent_j6.webp":29210,"assets/talent_j7.webp":28684,"assets/title.webp":266984},"nightshift":{"assets/blood3_s.png":521639,"assets/blood4_s.png":591176,"assets/face1_d.jpg":139270,"assets/face2_d.jpg":178318,"assets/face3_d.jpg":106100,"assets/face4_d.jpg":185115,"assets/face5_d.jpg":83472,"assets/paper_core.jpg":446168,"assets/torn2_s.png":791211}};
  var SRCDOC_SAFE = { moying: 1, slingshot: 1, mahjong: 1, ski: 1, luhuoling: 1, kof: 1, wuyiba: 1, nightshift: 1, gomoku: 1, siji: 1, drawguess: 1, liars: 1, sqgta: 1, shenzhou: 1, race: 1, trap: 1, watermelon: 1, chifeng: 1, game2048: 1, sudoku: 1 };
  var HTML_VER = 'v1';
  // 单个游戏更新时只提升该游戏自己的本地缓存版本，避免把其它游戏的本地缓存全部作废
  var HTML_VER_OVERRIDE = { wuyiba: 'v2', moying: 'v6', mahjong: 'v2', watermelon: 'v4', chifeng: 'v10', trap: 'v2', pvz: 'v2' };
  // 新版游戏 HTML 内嵌的版本记号：旧壳/旧 SW 缓存里的旧 HTML 没有这个记号，不能写进新版缓存
  var HTML_MARK = { moying: 'moying-site-ver:site-v48', chifeng: 'chifeng-ver:sortie-v17', game2048: 'game2048-site-ver:site-v68', rubberband: 'rubberband-site-ver:site-v69', watermelon: 'qdan-fruit-best-v1', trap: 'trap50_nxw_save_v1', sudoku: 'sudoku-site-ver:site-v72', pvz: 'pvz-site-ver:site-v74' };
  // 游戏资源未变时资产版本保持 v1，只按 HTML 版本换页面，避免把墨影 20 张没变的图重下一遍
  var ASSET_VER_OVERRIDE = {};
  var LEGACY_MEDIA_CACHE = 'mgb-media-v1';
  // 镜像线路固定到本次发布标签，避免 jsDelivr 分支缓存滞后拿到旧版页面；每次发版同步提升 CDN_REF 并推送同名 tag
  var CDN_REF = 'site-v74';
  var CDN_ROOT = 'https://gcore.jsdelivr.net/gh/qwe123456qaz/mini-game-box@' + CDN_REF + '/';
  // 资源镜像池：10 个 jsDelivr 边缘/加速域名分流并发下载（每个独立连接），每个资源从不同域名起步，失败时顺延切换；raw 只做最后兜底
  var MIRROR_HOSTS = [
    CDN_ROOT,
    'https://testingcf.jsdelivr.net/gh/qwe123456qaz/mini-game-box@' + CDN_REF + '/',
    'https://cdn.jsdelivr.net/gh/qwe123456qaz/mini-game-box@' + CDN_REF + '/',
    'https://fastly.jsdelivr.net/gh/qwe123456qaz/mini-game-box@' + CDN_REF + '/',
    'https://originfastly.jsdelivr.net/gh/qwe123456qaz/mini-game-box@' + CDN_REF + '/',
    'https://jsdelivr.b-cdn.net/gh/qwe123456qaz/mini-game-box@' + CDN_REF + '/',
    'https://quantil.jsdelivr.net/gh/qwe123456qaz/mini-game-box@' + CDN_REF + '/',
    'https://cdn.jsdmirror.com/gh/qwe123456qaz/mini-game-box@' + CDN_REF + '/',
    'https://cdn.jsdmirror.cn/gh/qwe123456qaz/mini-game-box@' + CDN_REF + '/',
    'https://jsd.onmicrosoft.cn/gh/qwe123456qaz/mini-game-box@' + CDN_REF + '/'
  ];
  var MIRROR_FALLBACK = 'https://raw.githubusercontent.com/qwe123456qaz/mini-game-box/' + CDN_REF + '/';

  var $frame = document.getElementById('frame');
  var $title = document.getElementById('p-title');
  var $duelBanner = document.getElementById('duel-banner');
  var $missing = document.getElementById('missing');
  var $open = document.getElementById('btn-open');
  var $full = document.getElementById('btn-full');
  var $unfocus = document.getElementById('btn-unfocus');
  var $shell = document.getElementById('shell');
  var $loader = document.getElementById('loader');
  var $loaderFill = document.getElementById('loader-fill');
  var $loaderTitle = document.getElementById('loader-title');
  var $loaderStatus = document.getElementById('loader-status');
  var $loaderPct = document.getElementById('loader-pct');
  var $loaderTip = document.getElementById('loader-tip');

  // —— 加载遮罩：只显示真实字节进度（真实已接收字节 / 真实总字节），不按时间猜、不做假进度 ——
  var loadDone = false, loadPct = 0, bytesTotal = 0, htmlTotal = 0, assetsTotal = 0;
  var htmlLoaded = 0, assetsLoaded = 0, loadMode = 'connect', progPending = false;
  var assetEntries = [], assetUrls = {}, blobUrls = [];
  var booted = false;
  function fmtBytes(b) {
    b = Math.max(0, b || 0);
    if (b <= 0) return '0 KB';
    if (b < 1048576) return (b / 1024).toFixed(b < 10240 ? 1 : 0) + ' KB';
    return (b / 1048576).toFixed(2) + ' MB';
  }
  function loadedBytes() { return Math.min(bytesTotal, htmlLoaded + assetsLoaded); }
  function setPct(p) {
    p = Math.max(0, Math.min(100, p));
    loadPct = p;
    if ($loaderFill) $loaderFill.style.width = p.toFixed(1) + '%';
    if ($loaderPct) $loaderPct.textContent = (p >= 100 ? 100 : Math.floor(p)) + '%';
  }
  function setLoaderText(status, pctText) {
    if ($loaderStatus && status != null) $loaderStatus.textContent = status;
    if ($loaderPct && pctText !== undefined) $loaderPct.textContent = pctText;
  }
  function renderProgress() {
    if (loadDone) return;
    var got = loadedBytes();
    var rawPct = bytesTotal > 0 ? (got >= bytesTotal ? 100 : got * 100 / bytesTotal) : 0;
    var pctText = (rawPct >= 100 ? 100 : Math.floor(rawPct)) + '%';
    setPct(rawPct);
    var sizeText = fmtBytes(got) + ' / ' + fmtBytes(bytesTotal);
    if (loadMode === 'connect') {
      setLoaderText('正在连接服务器… 已下载 ' + sizeText, pctText);
    } else if (loadMode === 'download') {
      setLoaderText('正在下载 ' + sizeText, pctText);
    } else if (loadMode === 'render') {
      setLoaderText('已下载 ' + sizeText + '，正在进入游戏…', pctText);
    } else if (loadMode === 'direct') {
      if (got >= bytesTotal && bytesTotal > 0) setLoaderText('已下载 ' + sizeText + '，正在进入游戏…', pctText);
      else setLoaderText('正在加载游戏画面… 已下载 ' + sizeText, pctText);
    }
  }
  function scheduleProgress() {
    if (progPending) return;
    progPending = true;
    setTimeout(function () { progPending = false; renderProgress(); }, 60);
  }
  function finishLoad() {
    if (loadDone) return;
    loadDone = true;
    var got = loadedBytes();
    if (got >= bytesTotal && bytesTotal > 0) {
      setPct(100);
      if ($loaderStatus) $loaderStatus.textContent = '已下载 ' + fmtBytes(got) + ' / ' + fmtBytes(bytesTotal) + '，加载完成';
    } else if ($loaderStatus) {
      $loaderStatus.textContent = '游戏已就绪，已下载 ' + fmtBytes(got) + ' / ' + fmtBytes(bytesTotal);
    }
    postSW({ type: 'warm-shell' });
    setTimeout(function () {
      document.body.classList.add('game-ready');
      if ($loader) $loader.classList.add('is-done');
      setTimeout(function () { if ($loader) $loader.hidden = true; }, 480);
    }, 150);
  }
  function abortLoad() {
    loadDone = true;
    if ($loader) $loader.hidden = true;
    document.body.classList.add('game-ready');
  }
  $frame.addEventListener('load', function () { if ($frame.getAttribute('src')) finishLoad(); });

  var params = new URLSearchParams(location.search);
  var slug = (window.__MGB_SLUG__ || params.get('g') || '').trim();
  var game = GAMES.filter(function (g) { return g.slug === slug; })[0];

  if (!game) {
    abortLoad();
    $frame.hidden = true;
    $missing.hidden = false;
    $title.textContent = '没有找到游戏';
    $full.hidden = true;
    $open.hidden = true;
    return;
  }

  if ($duelBanner) $duelBanner.hidden = game.slug !== 'pvz';
  var gameHtmlVer = HTML_VER_OVERRIDE[game.slug] || HTML_VER;
  if (window.XD && window.XD.Rank) window.XD.Rank.setGame(game.slug);
  // 合成大西瓜：电脑横屏与手机竖屏是两套专属布局，按当前窗口方向选对应页面，各自独立缓存
  var htmlVariant = game.slug === 'watermelon' ? (window.innerHeight >= window.innerWidth ? 'mobile' : 'desktop') : '';
  var gameAssetVer = ASSET_VER_OVERRIDE[game.slug] || HTML_VER;
  // 微信等没有 Service Worker 的环境：把多文件游戏的图片/音频也存进 IndexedDB，下次打开不用重新下载
  var useIdbAssets = !('serviceWorker' in navigator);

  var url = 'games/' + game.slug + '/' + (htmlVariant ? htmlVariant + '.html' : 'index.html');
  // 真实总字节 = 游戏页面 HTML + 该游戏所有资源文件；进度只按实际收到的字节数计算
  htmlTotal = (htmlVariant && HTML_BYTES_VARIANT[game.slug] && HTML_BYTES_VARIANT[game.slug][htmlVariant]) || HTML_BYTES[game.slug] || 0;
  var assetsDef = ASSET_BYTES[game.slug] || {};
  var assetKeys = Object.keys(assetsDef);
  assetsTotal = 0;
  for (var ai = 0; ai < assetKeys.length; ai++) assetsTotal += assetsDef[assetKeys[ai]] || 0;
  bytesTotal = htmlTotal + assetsTotal;
  // 墨影：开场所需的几张图同步抢带宽预热，但不阻塞进场；开场渐隐/轻触启幕是纯文字画面，页面一解析完就能显示
  var CRITICAL_PRELOAD = {
    moying: ['assets/intro.webp', 'assets/logo.webp', 'assets/title.webp', 'assets/introsa.webp', 'assets/introsb.webp', 'assets/introsc.webp']
  };
  var critAssets = CRITICAL_PRELOAD[game.slug] || [];
  var heavy = critAssets.length > 0;
  var safeSrc = !!SRCDOC_SAFE[game.slug];
  assetEntries = assetKeys.map(function (rel) { return { rel: rel, size: assetsDef[rel] || 0, got: 0 }; });
  assetEntries.sort(function (a, b) {
    var ca = critAssets.indexOf(a.rel) >= 0 ? 0 : 1;
    var cb = critAssets.indexOf(b.rel) >= 0 ? 0 : 1;
    if (ca !== cb) return ca - cb;
    return (b.size || 0) - (a.size || 0);
  });
  for (var ami = 0; ami < assetEntries.length; ami++) assetEntries[ami].mi = ami;
  var MEDIA_CACHE = window.MGB_MEDIA_CACHE || 'mgb-media-v2';
  function postSW(msg) {
    try { if (navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.controller.postMessage(msg); } catch (e) { }
  }
  // 离开播放页时停掉本游戏还没下完的后台缓存任务，避免它们占着连接把下一次打开或别的游戏堵慢
  window.addEventListener('pagehide', function (e) {
    if (e && e.persisted) return;
    postSW({ type: 'cancel-game', slug: game.slug });
  });

  // 尽早注册 Service Worker：有就用来缓存资源；没有（例如微信内置浏览器）也完全不影响进入游戏
  var hasSW = !EMBED && !!(navigator.serviceWorker && typeof navigator.serviceWorker.register === 'function');
  var swReady = (function () {
    if (!hasSW) return Promise.resolve(false);
    return new Promise(function (resolve) {
      var done = false;
      function finish(ok) { if (done) return; done = true; resolve(ok); }
      setTimeout(function () { finish(!!(navigator.serviceWorker && navigator.serviceWorker.controller)); }, 4500);
      try {
        navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(function (reg) {
          try { reg.update(); } catch (e) { }
          return navigator.serviceWorker.ready;
        }).then(function () { if (navigator.serviceWorker.controller) finish(true); }).catch(function () { });
        if (navigator.serviceWorker.controller) finish(true);
        else if (navigator.serviceWorker.addEventListener) navigator.serviceWorker.addEventListener('controllerchange', function () { finish(true); });
        else finish(false);
      } catch (e) { finish(false); }
    });
  })();
  // 打开某款游戏时只保留这一款的后台下载，其它游戏/封面的后台预热让路
  function claimBandwidth() {
    postSW({ type: 'focus-game', slug: game.slug });
    postSW({ type: 'cancel-covers' });
  }
  if (hasSW && navigator.serviceWorker.controller) claimBandwidth();
  else if (hasSW && navigator.serviceWorker.addEventListener) navigator.serviceWorker.addEventListener('controllerchange', claimBandwidth);

  function cacheNameFor(rel) {
    try { var u = new URL(rel, BASE_URL); return u.origin + u.pathname; } catch (e) { return ''; }
  }
  var hasCaches = (typeof caches !== 'undefined' && caches && typeof caches.open === 'function');
  var cacheOpenP = hasCaches ? caches.open(MEDIA_CACHE).catch(function () { return null; }) : Promise.resolve(null);
  var legacyCacheP = (hasCaches && LEGACY_MEDIA_CACHE !== MEDIA_CACHE) ? caches.open(LEGACY_MEDIA_CACHE).catch(function () { return null; }) : Promise.resolve(null);
  function grab(rel) {
    return fetch(new URL(rel, BASE_URL).href, { priority: 'high', credentials: 'same-origin' }).then(function (res) {
      if (!res || !res.ok) return null;
      var key = cacheNameFor(rel);
      // 先同步 clone 再读原响应，否则 body 被锁后无法写缓存
      var copy = res.clone();
      var put = cacheOpenP.then(function (cache) {
        if (!cache || !key) return null;
        return cache.put(new Request(key), copy).catch(function () { });
      });
      return Promise.all([res.arrayBuffer().catch(function () { }), put]);
    }).catch(function () { return null; });
  }

  // —— 本机缓存：CacheStorage 能用就写，同时写 IndexedDB（微信里 SW/CacheStorage 可能不可用，IndexedDB 仍能持久保存） ——
  var HTML_DB = 'mgb-game-html', idbP = null;
  function openIdb() {
    if (idbP) return idbP;
    idbP = new Promise(function (resolve) {
      var done = false;
      function fin(v) { if (done) return; done = true; resolve(v); }
      setTimeout(function () { fin(null); }, 1200);
      try {
        if (!window.indexedDB) return fin(null);
        var rq = indexedDB.open(HTML_DB, 1);
        rq.onupgradeneeded = function () { try { rq.result.createObjectStore('html'); } catch (e) { } };
        rq.onsuccess = function () { fin(rq.result); };
        rq.onerror = function () { fin(null); };
        rq.onblocked = function () { fin(null); };
      } catch (e) { fin(null); }
    });
    return idbP;
  }
  function idbGetHtml(key) {
    return openIdb().then(function (db) {
      if (!db) return null;
      return new Promise(function (resolve) {
        var done = false;
        function fin(v) { if (done) return; done = true; resolve(v); }
        setTimeout(function () { fin(null); }, 700);
        try {
          var rq = db.transaction('html', 'readonly').objectStore('html').get(key);
          rq.onsuccess = function () { var v = rq.result; fin(typeof v === 'string' ? v : (v && v.v) || null); };
          rq.onerror = function () { fin(null); };
        } catch (e) { fin(null); }
      });
    }).catch(function () { return null; });
  }
  function idbPutHtml(key, html) {
    openIdb().then(function (db) {
      if (!db || !html) return;
      try { db.transaction('html', 'readwrite').objectStore('html').put({ v: html, ts: Date.now() }, key); } catch (e) { }
    }).catch(function () { });
  }
  function validHtml(html) {
    // 轻量单文件小游戏（如 2048 约 24KB）也要能写入本地缓存，不用 50KB 门槛误拒
    if (!(html && html.length > 5000 && html.indexOf('<head') >= 0 && html.indexOf('</html') >= 0)) return false;
    var mark = HTML_MARK[game.slug];
    if (mark && html.indexOf(mark) < 0) return false;
    return true;
  }
  var htmlStoreKey = gameHtmlVer + ':' + game.slug + (htmlVariant ? ':' + htmlVariant : '');
  function readLocalHtml(rel) {
    var key = cacheNameFor(rel);
    var pIdb = idbGetHtml(htmlStoreKey);
    function readCache(cachePromise) {
      return cachePromise.then(function (cache) {
        if (!cache || !key) return null;
        return cache.match(new Request(key)).then(function (hit) { return hit ? hit.text() : null; }).catch(function () { return null; });
      }).catch(function () { return null; });
    }
    var pCache = readCache(cacheOpenP);
    // 旧版媒体缓存里的其它游戏直接复用，不因为改过缓存名就重新下载；吴一把旧条目不读
    var pLegacy = game.slug === 'wuyiba' ? Promise.resolve(null) : readCache(legacyCacheP);
    var stores = Promise.all([pIdb, pCache, pLegacy]).then(function (arr) {
      if (validHtml(arr[0])) return { html: arr[0], cached: true, source: 'idb' };
      if (validHtml(arr[1])) { idbPutHtml(htmlStoreKey, arr[1]); return { html: arr[1], cached: true, source: 'cache' }; }
      if (validHtml(arr[2])) {
        idbPutHtml(htmlStoreKey, arr[2]);
        storeHtml(rel, arr[2]);
        return { html: arr[2], cached: true, source: 'legacy-cache' };
      }
      return null;
    });
    return Promise.race([stores, new Promise(function (r) { setTimeout(function () { r(null); }, 550); })]);
  }
  function storeHtml(rel, html) {
    if (!validHtml(html)) return;
    idbPutHtml(htmlStoreKey, html);
    var key = cacheNameFor(rel);
    cacheOpenP.then(function (cache) {
      if (!cache || !key || typeof Response === 'undefined') return;
      try {
        cache.put(new Request(key), new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })).catch(function () { });
      } catch (e) { }
    }).catch(function () { });
  }

  // —— 多线路赛跑下载游戏页面：GitHub Pages 主线；主线迟迟没收到数据或慢时，自动并行启动 jsDelivr 加速线路，谁先下完用谁 ——
  function fetchSource(src, sameOrigin, onBytes, ctrl) {
    // 游戏页面必须绕过 HTTP 强缓存（GitHub Pages 有 10 分钟缓存），否则发版后可能把旧 HTML 重新写回本机缓存
    var init = { priority: 'high', cache: 'no-cache' };
    if (sameOrigin) init.credentials = 'same-origin';
    else { init.credentials = 'omit'; init.mode = 'cors'; }
    if (ctrl) init.signal = ctrl.signal;
    return fetch(src, init).then(function (res) {
      if (!res || !res.ok) throw new Error('http ' + (res && res.status));
      if (res.body && typeof res.body.getReader === 'function' && typeof TextDecoder !== 'undefined') {
        var reader = res.body.getReader(), dec = new TextDecoder('utf-8'), parts = [], received = 0;
        return (function pump() {
          return reader.read().then(function (ch) {
            if (ch.done) {
              parts.push(dec.decode());
              var html = parts.join('');
              if (!validHtml(html)) throw new Error('bad html');
              if (onBytes) onBytes(received);
              return html;
            }
            if (ch.value) {
              received += ch.value.length;
              parts.push(dec.decode(ch.value, { stream: true }));
              if (onBytes) onBytes(received);
            }
            return pump();
          });
        })();
      }
      return res.text().then(function (html) {
        var n = (typeof TextEncoder !== 'undefined') ? new TextEncoder().encode(html).length : html.length;
        if (onBytes) onBytes(n);
        if (!validHtml(html)) throw new Error('bad html');
        return html;
      });
    });
  }
  function loadGameHtmlRace(rel) {
    var primary = new URL(rel, BASE_URL).href;
    // 优先用速度快的镜像顺序：testingcf / fastly / cdn / gcore / 国内加速等，全部失败或过慢时最终兜底回同源主线和 raw
    var fastOrder = [1, 3, 2, 0, 9, 8, 5, 7, 4, 6];
    var sources = [], delays, i;
    var mirrors = [];
    for (i = 0; i < fastOrder.length; i++) mirrors.push({ url: MIRROR_HOSTS[fastOrder[i]] + rel, same: false });
    // raw GitHub 兜底也带版本标签，旧 SW 缓存返回旧页时还能从带标签的地址拿到新版
    mirrors.push({ url: MIRROR_FALLBACK + rel, same: false });
    if (useIdbAssets) {
      // 微信等无 SW 环境：先错峰并行高速镜像，最坏情况仍会试完全部 10 条镜像并回退同源主线
      sources = mirrors.concat([{ url: primary, same: true }]);
      delays = [120, 300, 600, 1200, 2000, 3000, 4500, 6500, 9000, 12000, 15000];
    } else {
      sources = [{ url: primary, same: true }].concat(mirrors);
      delays = [150, 500, 900, 1500, 2200, 3000, 4000, 5500, 7500, 10000, 14000];
    }
    return new Promise(function (resolve) {
      var done = false, launched = {}, timers = [], ctrls = [], gotBySource = [], failed = 0;
      function finish(result) {
        if (done) return; done = true;
        timers.forEach(function (t) { clearTimeout(t); });
        ctrls.forEach(function (c) { try { c.abort(); } catch (e) { } });
        if (result && result.html) { htmlLoaded = htmlTotal; renderProgress(); }
        resolve(result);
      }
      function launch(idx) {
        if (done || idx >= sources.length || launched[idx]) return;
        launched[idx] = true;
        gotBySource[idx] = 0;
        var s = sources[idx];
        var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
        if (ctrl) ctrls.push(ctrl);
        fetchSource(s.url, s.same, function (n) {
          if (done) return;
          if (n > (gotBySource[idx] || 0)) gotBySource[idx] = n;
          var best = 0;
          for (var j = 0; j < gotBySource.length; j++) if ((gotBySource[j] || 0) > best) best = gotBySource[j];
          best = Math.min(htmlTotal, best);
          if (best > htmlLoaded) {
            htmlLoaded = best;
            if (loadMode === 'connect') { loadMode = 'download'; }
            scheduleProgress();
          }
        }, ctrl).then(function (html) {
          if (done) return;
          finish({ html: html, source: (idx === 0 && !useIdbAssets) ? 'github' : (s.same ? 'github' : 'mirror' + idx) });
        }).catch(function () {
          if (done) return;
          failed++;
          if (failed >= sources.length) finish(null);
          else launch(idx + 1);
        });
      }
      launch(0);
      // 主线 1.2s 内没下完就并行开第一条加速线；之后按梯度补齐其它线路
      for (var i = 1; i < sources.length; i++) {
        (function (idx) {
          timers.push(setTimeout(function () { launch(idx); }, delays[idx - 1]));
        })(i);
      }
      timers.push(setTimeout(function () { finish(null); }, 60000));
    });
  }
  function buildSrcdoc(html) {
    var base = new URL('games/' + game.slug + '/', BASE_URL).href;
    var tag = '<base href="' + base.replace(/"/g, '&quot;') + '">';
    if (/<base\b/i.test(html)) return html;
    var m = /<head[^>]*>/i.exec(html);
    if (m) { var at = m.index + m[0].length; return html.slice(0, at) + tag + html.slice(at); }
    return tag + html;
  }

  // —— 多文件游戏（墨影等）：先把资源按真实字节流下载到内存，统计真实进度，再用 blob 地址注入，避免 iframe 重复下载 ——
  function mimeOf(rel) {
    var ext = (rel.split('.').pop() || '').toLowerCase();
    if (ext === 'webp') return 'image/webp';
    if (ext === 'png') return 'image/png';
    if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
    if (ext === 'mp3') return 'audio/mpeg';
    if (ext === 'ogg') return 'audio/ogg';
    return 'application/octet-stream';
  }
  // 微信等没有 SW 的环境：资源 Blob 按游戏+资产版本存 IndexedDB；只有资源真的变了才提升该游戏 ASSET_VER_OVERRIDE
  var ASSET_DB = 'mgb-game-assets', assetDbP = null;
  function openAssetDb() {
    if (assetDbP) return assetDbP;
    assetDbP = new Promise(function (resolve) {
      var done = false;
      function fin(v) { if (done) return; done = true; resolve(v); }
      setTimeout(function () { fin(null); }, 1200);
      try {
        if (!window.indexedDB) return fin(null);
        var rq = indexedDB.open(ASSET_DB, 1);
        rq.onupgradeneeded = function () { try { rq.result.createObjectStore('assets'); } catch (e) { } };
        rq.onsuccess = function () { fin(rq.result); };
        rq.onerror = function () { fin(null); };
        rq.onblocked = function () { fin(null); };
      } catch (e) { fin(null); }
    });
    return assetDbP;
  }
  function assetKey(rel) { return 'a:' + gameAssetVer + ':' + game.slug + ':' + rel; }
  function idbGetAsset(rel) {
    if (!useIdbAssets) return Promise.resolve(null);
    return openAssetDb().then(function (db) {
      if (!db) return null;
      return new Promise(function (resolve) {
        var done = false;
        function fin(v) { if (done) return; done = true; resolve(v); }
        setTimeout(function () { fin(null); }, 700);
        try {
          var rq = db.transaction('assets', 'readonly').objectStore('assets').get(assetKey(rel));
          rq.onsuccess = function () { var v = rq.result; var b = v && v.b; fin(b && typeof b.size === 'number' ? b : null); };
          rq.onerror = function () { fin(null); };
        } catch (e) { fin(null); }
      });
    }).catch(function () { return null; });
  }
  function idbPutAsset(rel, blob) {
    if (!useIdbAssets || !blob || typeof blob.size !== 'number') return;
    openAssetDb().then(function (db) {
      if (!db) return;
      try { db.transaction('assets', 'readwrite').objectStore('assets').put({ b: blob, size: blob.size, ts: Date.now() }, assetKey(rel)); } catch (e) { }
    }).catch(function () { });
  }
  function recalcAssetsLoaded() {
    var sum = 0;
    for (var i = 0; i < assetEntries.length; i++) sum += assetEntries[i].got || 0;
    assetsLoaded = Math.min(assetsTotal, sum);
    scheduleProgress();
  }
  function preloadAssets(html) {
    if (!assetEntries.length) return Promise.resolve(html);
    var baseDir = new URL('games/' + game.slug + '/', BASE_URL).href;
    var cursor = 0;
    // 有 SW 的环境走 CacheStorage（按同源原始地址存，下次 SW 直接命中）；微信无 SW 环境存 IndexedDB
    function cacheAssetBlob(entry, blob) {
      if (useIdbAssets || !hasCaches || typeof Response === 'undefined') return;
      var key = '';
      try { var ku = new URL('games/' + game.slug + '/' + entry.rel, BASE_URL); key = ku.origin + ku.pathname; } catch (e) { }
      if (!key) return;
      cacheOpenP.then(function (cache) {
        if (!cache) return;
        try { cache.put(new Request(key), new Response(blob, { headers: { 'Content-Type': blob.type || mimeOf(entry.rel) } })).catch(function () { }); } catch (e) { }
      }).catch(function () { });
    }
    function fetchAssetSource(src, sameOrigin, entry, onBytes, ctrl) {
      var init = { priority: critAssets.indexOf(entry.rel) >= 0 ? 'high' : 'auto' };
      if (sameOrigin) init.credentials = 'same-origin';
      else { init.credentials = 'omit'; init.mode = 'cors'; }
      if (ctrl) init.signal = ctrl.signal;
      return fetch(src, init).then(function (res) {
        if (!res || !res.ok) throw new Error('http ' + (res && res.status));
        if (res.body && typeof res.body.getReader === 'function') {
          var reader = res.body.getReader(), chunks = [], got = 0;
          return (function pump() {
            return reader.read().then(function (ch) {
              if (ch.done) {
                if (onBytes) onBytes(got);
                return new Blob(chunks, { type: res.headers.get('content-type') || mimeOf(entry.rel) });
              }
              if (ch.value) {
                chunks.push(ch.value);
                got += ch.value.length;
                if (onBytes) onBytes(got);
              }
              return pump();
            });
          })();
        }
        return res.blob().then(function (blob) {
          if (onBytes) onBytes(blob.size || 0);
          return blob;
        });
      });
    }
    // 单个资源：无 SW 的微信环境直接从三条 jsDelivr 镜像分流下载（不走慢速 GitHub 主线），某条过慢再并行下一条抢速度；
    // 有 SW 的浏览器仍先走同源主线（缓存命中很快），未命中再并行镜像；raw 只在 jsDelivr 全部失败时兜底
    function fetchAssetRace(entry, attempt) {
      var primary = new URL(entry.rel, baseDir).href;
      var relPath = 'games/' + game.slug + '/' + entry.rel;
      var start = (entry.mi || 0) % MIRROR_HOSTS.length;
      var sources = [];
      if (!useIdbAssets) sources.push({ url: primary, same: true });
      for (var hi = 0; hi < MIRROR_HOSTS.length; hi++) sources.push({ url: MIRROR_HOSTS[(start + hi) % MIRROR_HOSTS.length] + relPath, same: false });
      sources.push({ url: MIRROR_FALLBACK + relPath, same: false });
      // 最后兜底回同源主线：即使全部外网镜像都不可用，仍能靠 GitHub Pages 原地址把游戏拉下来
      if (useIdbAssets) sources.push({ url: primary, same: true });
      var delays = useIdbAssets ? [3500, 7000] : [350, 2500];
      return new Promise(function (resolve) {
        var settled = false, launched = {}, failed = 0, gotBy = [];
        var ctrls = [], timers = [];
        function clearAll() {
          for (var ti = 0; ti < timers.length; ti++) clearTimeout(timers[ti]);
          for (var ci = 0; ci < ctrls.length; ci++) { try { ctrls[ci].abort(); } catch (e) { } }
        }
        function finish(blob) {
          if (settled) return;
          settled = true;
          clearAll();
          if (blob) {
            entry.got = entry.size || blob.size || 0;
            idbPutAsset(entry.rel, blob);
            cacheAssetBlob(entry, blob);
            recalcAssetsLoaded();
            resolve(blob);
          } else {
            entry.got = 0;
            recalcAssetsLoaded();
            // 多线路都失败时退避后再试两轮，避免首轮镜像冷缓存/限流偶发漏掉一张图
            if (attempt < 3) setTimeout(function () { resolve(fetchAssetRace(entry, attempt + 1)); }, 350 + attempt * 700);
            else resolve(null);
          }
        }
        function launch(idx) {
          if (settled || launched[idx] || idx >= sources.length) return;
          launched[idx] = true;
          var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
          if (ctrl) ctrls.push(ctrl);
          var idleTimer = null;
          function armIdle(ms) {
            if (!ctrl) return;
            if (idleTimer) clearTimeout(idleTimer);
            idleTimer = setTimeout(function () { try { ctrl.abort(); } catch (e) { } }, ms || 10000);
            timers.push(idleTimer);
          }
          armIdle(4000);
          var s = sources[idx];
          fetchAssetSource(s.url, s.same, entry, function (n) {
            if (settled) return;
            armIdle();
            if (n > (gotBy[idx] || 0)) gotBy[idx] = n;
            var best = 0;
            for (var j = 0; j < gotBy.length; j++) if ((gotBy[j] || 0) > best) best = gotBy[j];
            var shown = entry.size ? Math.min(entry.size, best) : best;
            if (shown > entry.got) { entry.got = shown; recalcAssetsLoaded(); }
          }, ctrl).then(function (blob) {
            if (settled) return;
            if (blob && entry.size && blob.size && Math.abs(blob.size - entry.size) > 0) throw new Error('bad size ' + blob.size);
            finish(blob || null);
          }).catch(function () {
            if (settled) return;
            failed++;
            if (failed >= sources.length) finish(null);
            else launch(idx + 1);
          });
        }
        launch(0);
        // 正常情况下一个资源只走分到的那条镜像，避免重复下载占带宽；若 3.5s 还没下完（镜像过慢/卡住）就并行下一条镜像抢速度，7s 再补一条，谁先下完用谁；raw 只在全部 jsDelivr 失败时兜底
        for (var di = 1; di <= delays.length && di < sources.length - 1; di++) {
          (function (idx) {
            timers.push(setTimeout(function () { launch(idx); }, delays[idx - 1]));
          })(di);
        }
      });
    }
    function fetchOne(entry) {
      return idbGetAsset(entry.rel).then(function (cached) {
        if (cached && cached.size === (entry.size || cached.size)) {
          entry.got = cached.size;
          recalcAssetsLoaded();
          return cached;
        }
        return fetchAssetRace(entry, 0);
      });
    }
    function worker() {
      if (cursor >= assetEntries.length) return Promise.resolve();
      var entry = assetEntries[cursor++];
      return fetchOne(entry).then(function (blob) {
        if (blob) {
          try {
            var u = URL.createObjectURL(blob);
            assetUrls[entry.rel] = u;
            blobUrls.push(u);
          } catch (e) { }
        }
        return worker();
      });
    }
    var workers = [];
    for (var w = 0; w < Math.min(20, assetEntries.length); w++) workers.push(worker());
    return Promise.all(workers).then(function () {
      var out = html;
      Object.keys(assetUrls).sort(function (a, b) { return b.length - a.length; }).forEach(function (rel) {
        out = out.split(rel).join(assetUrls[rel]);
      });
      return out;
    }).catch(function () { return html; });
  }
  window.addEventListener('pagehide', function (e) {
    if (e && e.persisted) return;
    for (var i = 0; i < blobUrls.length; i++) { try { URL.revokeObjectURL(blobUrls[i]); } catch (err) { } }
  });

  var htmlP = null, watchTimer = null;
  if (safeSrc) {
    loadMode = 'connect';
    // 游戏页面是最关键的资源：脚本一执行就先看本机缓存（IndexedDB / CacheStorage），没有再开始多线路下载
    htmlP = readLocalHtml(url).then(function (local) {
      if (local) {
        try { window.__mgbSource = local.source; } catch (e) { }
        htmlLoaded = htmlTotal;
        scheduleProgress();
        return local;
      }
      return loadGameHtmlRace(url).then(function (res) {
        if (res && res.html) {
          try { window.__mgbSource = res.source; } catch (e) { }
          storeHtml(url, res.html);
        }
        return res;
      });
    });
  }

  // 判断 iframe 里的游戏是否可以进场：墨影看主菜单按钮；其它注入的游戏 DOM 解析出内容即可，不等外链图片
  function frameReady() {
    var doc;
    try { doc = $frame.contentDocument; } catch (e) { return false; }
    if (!doc || doc.readyState === 'loading') return false;
    if (heavy) {
      if (doc.querySelectorAll('#mainMenu button').length < 1) return false;
      return true;
    }
    if (doc.readyState === 'complete') return true;
    return !!(doc.body && doc.body.children && doc.body.children.length > 0);
  }
  function watchFrame() {
    if (watchTimer) clearInterval(watchTimer);
    var tries = 0;
    watchTimer = setInterval(function () {
      if (loadDone) { clearInterval(watchTimer); return; }
      tries++;
      if (frameReady()) {
        clearInterval(watchTimer);
        setTimeout(function () { if (!loadDone) finishLoad(); }, heavy ? 260 : 160);
      } else if (tries > 1500) clearInterval(watchTimer);
    }, 60);
  }

  document.title = game.title + ' · mini游戏盒';
  $title.textContent = game.title;
  $open.href = new URL(url, BASE_URL).href;
  // 首页内嵌打开时「返回游戏盒」不跳转 iframe 里的 index.html，而是通知首页关掉播放器
  if (EMBED) {
    var $back = document.querySelector('.play-back');
    if ($back) $back.addEventListener('click', function (ev) {
      ev.preventDefault();
      try { parent.postMessage({ type: 'mgb-close-player' }, '*'); } catch (e) { }
    });
  }

  if ($loaderTitle) $loaderTitle.textContent = '正在进入「' + game.title.split(' · ')[0] + '」';
  if ($loaderTip) {
    $loaderTip.textContent = assetKeys.length
      ? ('首次打开需下载完整游戏资源 ' + fmtBytes(bytesTotal) + '；百分比按实际接收字节计算，缓存后下次更快')
      : ('首次打开约 ' + fmtBytes(bytesTotal) + '；百分比按实际接收字节计算，缓存后下次更快');
  }
  setPct(0);
  loadMode = 'connect';
  renderProgress();

  // 游玩次数 +1（同一标签页会话内同一款只计一次：刷新不重复刷次数）
  try {
    if (window.XD && window.XD.Plays && window.XD.Plays.configured()) {
      var playKey = 'xd_play_v1:' + game.slug;
      if (!sessionStorage.getItem(playKey)) { sessionStorage.setItem(playKey, '1'); window.XD.Plays.count(game.slug); }
    }
  } catch (e) { /* 隐私模式忽略 */ }

  // 账号云存档：已登录时先拉云端存档合并进本机，再启动游戏；游戏运行中持续把本机存档同步到账号
  var $chip = document.getElementById('sync-chip');
  var XDA = window.XD && window.XD.Auth;
  var XDS = window.XD && window.XD.Sync;
  var watching = false;
  function chip(text, kind) {
    if (!$chip) return;
    $chip.hidden = !text;
    $chip.textContent = text || '';
    $chip.className = 'sync-chip' + (kind ? ' ' + kind : '');
  }
  var bootPending = false;
  function launchDirect(msg) {
    bootPending = false;
    booted = true;
    loadMode = 'direct';
    if (msg) { setLoaderText(msg, Math.floor(loadPct) + '%'); } else renderProgress();
    try { $frame.removeAttribute('srcdoc'); } catch (e) { }
    $frame.src = url;
    if (!loadDone) watchFrame();
  }
  function launchFrame(html) {
    bootPending = false;
    booted = true;
    loadMode = 'render';
    renderProgress();
    try { $frame.removeAttribute('src'); } catch (e) { }
    $frame.srcdoc = buildSrcdoc(html);
    if (!loadDone) watchFrame();
  }
  function prefetchDirect() {
    loadMode = 'connect';
    renderProgress();
    var primary = new URL(url, BASE_URL).href;
    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    fetchSource(primary, true, function (cum) {
      if (loadDone) return;
      var best = Math.min(htmlTotal, cum);
      if (best > htmlLoaded) {
        htmlLoaded = best;
        if (loadMode === 'connect') loadMode = 'download';
        scheduleProgress();
      }
    }, ctrl).then(function () {
      if (loadDone) return;
      htmlLoaded = htmlTotal;
      loadMode = 'render';
      renderProgress();
      // 等浏览器把本次响应写进 HTTP 缓存（约几十毫秒），iframe 直接复用，不再重复下载
      setTimeout(function () { if (!loadDone) launchDirect(); }, 150);
    }).catch(function () {
      if (loadDone) return;
      launchDirect('线路响应较慢，正在直接加载游戏画面…');
    });
  }
  function boot() {
    if (bootPending) return;
    bootPending = true;
    if (safeSrc) {
      if (!htmlP) htmlP = readLocalHtml(url);
      htmlP.then(function (res) {
        if (res && res.html) {
          if (assetEntries.length) {
            loadMode = 'download';
            renderProgress();
            preloadAssets(res.html).then(function (finalHtml) { launchFrame(finalHtml); });
          } else {
            launchFrame(res.html);
          }
        } else {
          launchDirect('线路不太稳定，正在直接加载游戏画面…');
        }
      }).catch(function () { launchDirect('线路不太稳定，正在直接加载游戏画面…'); });
    } else {
      prefetchDirect();
    }
  }
  function onSyncStatus(st) {
    chip(st.state === 'ok' ? '☁ 存档已同步' : st.text, st.state === 'ok' ? 'ok' : st.state);
  }
  function pullThenStart(reopen) {
    chip('读取账号存档…', 'syncing');
    if ($loaderStatus) $loaderStatus.textContent = '正在读取账号存档…';
    XDS.prepare().then(function (ok) {
      if (reopen || !booted) {
        chip(ok ? '☁ 存档已同步' : '云存档未连接，本地玩不覆盖云端', ok ? 'ok' : 'err');
        boot();
      }
      if (ok && !watching) { watching = true; XDS.watch(); XDS.onStatus(onSyncStatus); }
      if (!ok) chip('云存档未连接，本地玩不覆盖云端', 'err');
    });
  }
  if (XDA && XDA.configured() && XDS) {
    XDA.ready().then(function (sess) {
      if (sess) pullThenStart(false); else boot();
    }).catch(function () { boot(); });
    XDA.onChange(function (sess) {
      if (sess) pullThenStart(true);
      else { if (XDS) XDS.stop(); watching = false; chip('', ''); }
    });
    // 必须等云端存档合并完成后再进游戏：否则新设备/慢网络会先写出默认存档，再反盖云端旧存档
  } else {
    boot();
  }

  // 记录「最近在玩」
  try {
    var arr = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    if (!Array.isArray(arr)) arr = [];
    arr = [game.slug].concat(arr.filter(function (s) { return s !== game.slug; })).slice(0, 6);
    localStorage.setItem(RECENT_KEY, JSON.stringify(arr));
  } catch (e) { /* 隐私模式忽略 */ }

  // 全屏：优先浏览器原生全屏，不支持时退回「隐藏顶栏」的沉浸模式
  var canNative = !!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen);
  function setLabel() {
    var on = !!(document.fullscreenElement || document.webkitFullscreenElement);
    $full.innerHTML = on ? '⛶ <span>退出全屏</span>' : '⛶ <span>全屏</span>';
  }
  function enter() {
    if (canNative) {
      var el = document.documentElement;
      var p = (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
      if (p && p.catch) p.catch(function () { fallback(); });
    } else fallback();
  }
  function fallback() {
    document.body.classList.add('play-focus');
    $unfocus.hidden = false;
  }
  function exit() {
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    }
    document.body.classList.remove('play-focus');
    $unfocus.hidden = true;
  }
  $full.addEventListener('click', function () {
    if (document.fullscreenElement || document.webkitFullscreenElement || document.body.classList.contains('play-focus')) exit();
    else enter();
  });
  $unfocus.addEventListener('click', exit);
  document.addEventListener('fullscreenchange', setLabel);
  document.addEventListener('webkitfullscreenchange', setLabel);
  setLabel();

  // Service Worker 已在上方提前注册（不等 window load，保证第一次打开的大游戏也能写进永久缓存）
})();