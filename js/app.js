// mini游戏盒 · 首页逻辑：复古掌机主视觉 + 分类筛选 + 搜索 + 最近在玩 + 游玩次数 + 预加载提速
(function () {
  var GAMES = window.GAMES || [];
  var CATS = window.CATS || [{ id: 'all', name: '全部' }];
  var RECENT_KEY = 'xd_recent_v1';
  var WARM_KEY = 'xd_warm_v1:';

  var $grid = document.getElementById('grid');
  var $cats = document.getElementById('cats');
  var $q = document.getElementById('q');
  var $qClear = document.getElementById('q-clear');
  var $qWrap = $q ? $q.closest('.search') : null;
  var $empty = document.getElementById('empty');
  var $emptyReset = document.getElementById('empty-reset');
  var $secTitle = document.getElementById('sec-title');
  var $secCount = document.getElementById('sec-count');
  var $recentWrap = document.getElementById('recent-wrap');
  var $recentRow = document.getElementById('recent-row');
  var $recentClear = document.getElementById('recent-clear');
  var $random = document.getElementById('random-game');
  var $header = document.getElementById('site-header');
  var $navRecent = document.getElementById('nav-recent');
  var $secSort = document.getElementById('sec-sort');

  var state = { cat: 'all', q: '' };
  var lastOrderKey = '';

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function coverUrl(g) { return 'covers/' + g.slug + '.jpg'; }
  function playUrl(g) { return 'play.html?g=' + encodeURIComponent(g.slug); }

  // —— 首页内嵌播放器：不跳 play.html，直接在本页全屏 iframe 里跑同一份播放脚本，省掉微信里每次点游戏都要重新等一次页面壳 ——
  var embedTpl = '', embedOvr = null, embedOpen = false, embedSlug = '', embedPushed = false;
  function getEmbedTpl() {
    if (!embedTpl) {
      var el = document.getElementById('play-doc');
      if (el && el.textContent && el.textContent.length > 20000) embedTpl = el.textContent.split('%%MGB_ES%%').join('</script>');
    }
    return embedTpl;
  }
  function canEmbed() { return !!getEmbedTpl(); }
  function openEmbed(slug, replaceHistory) {
    var tpl = getEmbedTpl();
    if (!tpl || !slug) return false;
    if (embedOpen) closeEmbed(false);
    if (!embedOvr) {
      embedOvr = document.createElement('div');
      embedOvr.id = 'mgb-player';
      embedOvr.className = 'mgb-player';
      embedOvr.hidden = true;
      document.body.appendChild(embedOvr);
    }
    var frame = document.createElement('iframe');
    frame.className = 'mgb-player-frame';
    frame.title = '游戏画面';
    frame.setAttribute('allow', 'autoplay; fullscreen; gamepad');
    frame.setAttribute('allowfullscreen', '');
    var base = location.href.split('#')[0];
    var boot = '<base href="' + base.replace(/&/g, '&amp;').replace(/"/g, '&quot;') + '"><script>window.__MGB_EMBED__=1;window.__MGB_SLUG__=' + JSON.stringify(slug).replace(/</g, '\\u003c') + ';<\/script>';
    var doc = tpl.replace(/<head([^>]*)>/i, function (m) { return m + boot; });
    embedOvr.innerHTML = '';
    embedOvr.appendChild(frame);
    embedOvr.hidden = false;
    document.documentElement.classList.add('mgb-player-open');
    embedOpen = true; embedSlug = slug;
    frame.srcdoc = doc;
    embedPushed = !replaceHistory;
    try {
      if (replaceHistory) history.replaceState({ mgbPlayer: slug }, '', '#play/' + encodeURIComponent(slug));
      else history.pushState({ mgbPlayer: slug }, '', '#play/' + encodeURIComponent(slug));
    } catch (e) { }
    return true;
  }
  function closeEmbed(goBack) {
    if (!embedOpen) return;
    embedOpen = false;
    if (embedOvr) { embedOvr.hidden = true; embedOvr.innerHTML = ''; }
    document.documentElement.classList.remove('mgb-player-open');
    embedSlug = '';
    var pushed = embedPushed; embedPushed = false;
    if (goBack && pushed) { try { if (history.state && history.state.mgbPlayer) history.back(); } catch (e) { } }
    else { try { if (history.state && history.state.mgbPlayer) history.replaceState(null, '', location.pathname + location.search); } catch (e) { } }
  }
  window.addEventListener('message', function (ev) {
    if (ev && ev.data && ev.data.type === 'mgb-close-player') closeEmbed(true);
  });
  window.addEventListener('popstate', function () {
    if (embedOpen && !(history.state && history.state.mgbPlayer)) closeEmbed(false);
  });

  // 封面图真·懒加载：首屏只加载主视觉，卡片封面进入视口附近才下载；滚动/筛选时也复用同一观察器
  var PLACEHOLDER = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  var imgObserver = ('IntersectionObserver' in window) ? new IntersectionObserver(function (entries) {
    for (var i = 0; i < entries.length; i++) {
      var en = entries[i];
      if (!en.isIntersecting) continue;
      var img = en.target;
      var src = img.getAttribute('data-src');
      if (src) { img.src = src; img.removeAttribute('data-src'); }
      imgObserver.unobserve(img);
    }
  }, { rootMargin: '60px 0px' }) : null;
  function loadCardImages(root) {
    if (!root || !root.querySelectorAll) return;
    var imgs = root.querySelectorAll('img[data-src]');
    for (var i = 0; i < imgs.length; i++) {
      if (imgObserver) imgObserver.observe(imgs[i]);
      else { imgs[i].src = imgs[i].getAttribute('data-src'); imgs[i].removeAttribute('data-src'); }
    }
  }
  // 首屏画完后，用低优先级在后台把其余封面拉进浏览器缓存：不抢主视觉带宽，滚下去时封面已经就绪
  var coversPrefilling = false, coversStopped = false, coverAbort = null;
  function cancelPrefill() {
    coversStopped = true;
    if (coverAbort) { try { coverAbort.abort(); } catch (e) { } }
    var ctrl = navigator.serviceWorker && navigator.serviceWorker.controller;
    if (ctrl) { try { ctrl.postMessage({ type: 'cancel-covers' }); } catch (e) { } }
  }
  function prefillCovers() {
    if (coversPrefilling || coversStopped || !connOk()) return;
    coversPrefilling = true;
    coverAbort = typeof AbortController !== 'undefined' ? new AbortController() : null;
    // 首行 4 张由懒加载观察器立即加载；这里只提前预热后面的封面，让用户往下滚时不再看到空白卡面
    var urls = GAMES.slice(4).map(coverUrl), next = 0;
    function worker() {
      if (coversStopped || next >= urls.length) return;
      var u = urls[next++];
      var opt = { credentials: 'same-origin', priority: 'low' };
      if (coverAbort) opt.signal = coverAbort.signal;
      fetch(u, opt).catch(function () { }).then(function () { if (!coversStopped) worker(); });
    }
    for (var k = 0; k < 6; k++) worker();
  }
  setTimeout(prefillCovers, 700);
  // 用户点开任意游戏时立刻停掉封面预取和其它后台预热，只保留正在点的这款，把带宽让给播放页
  var pickedSlug = '';
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href*="play.html"]') : null;
    if (!a) return;
    var slug = a.getAttribute('data-slug') || '';
    if (!slug) { try { slug = new URL(a.href, location.href).searchParams.get('g') || ''; } catch (err) { } }
    pickedSlug = slug;
    cancelPrefill();
    var ctrl = navigator.serviceWorker && navigator.serviceWorker.controller;
    if (ctrl && slug) { try { ctrl.postMessage({ type: 'focus-game', slug: slug }); } catch (err) { } }
    if (ctrl) { try { ctrl.postMessage({ type: 'warm-shell' }); } catch (err) { } }
    if (slug && canEmbed()) { e.preventDefault(); openEmbed(slug); }
  }, true);

  function badgeHtml(g) {
    if (!g.badge) return '';
    var bcls = g.badge === '可联机' ? 'badge-live' : (g.badge === '主打' ? 'badge-top' : 'badge-new');
    return '<span class="badge ' + bcls + '">' + esc(g.badge) + '</span>';
  }

  function cardHtml(g, rank) {
    var meta = (g.tags || []).slice(0, 2).join(' · ');
    var no = (rank < 10 ? '0' : '') + rank;
    return '<a class="game-card" href="' + playUrl(g) + '" data-slug="' + esc(g.slug) + '">' +
      '<div class="card-media">' +
        '<img src="' + PLACEHOLDER + '" data-src="' + coverUrl(g) + '" alt="' + esc(g.title) + ' 封面" loading="lazy" decoding="async" fetchpriority="low">' +
        badgeHtml(g) +
        '<span class="card-no">NO.' + no + '</span>' +
        '<span class="card-plays" data-slug="' + esc(g.slug) + '" hidden></span>' +
        '<span class="card-play" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M8 5.2v13.6L19.5 12z"/></svg></span>' +
      '</div>' +
      '<div class="card-body">' +
        '<div class="card-title-row"><h3 title="' + esc(g.title) + '">' + esc(g.title) + '</h3></div>' +
        '<div class="card-meta-row"><span class="card-meta">' + esc(meta) + '</span></div>' +
      '</div>' +
      '<span class="card-cta"><span>点开就玩</span><b aria-hidden="true">▶</b></span>' +
    '</a>';
  }

  function inCat(g, cat) { return cat === 'all' || (g.cats || []).indexOf(cat) >= 0; }

  // 游玩量加载前先用已知热度顺序兜底，避免真实次数回来时卡片整片跳位
  var POPULAR_FALLBACK = ['moying', 'wuyiba', 'shenzhou', 'liars', 'slingshot', 'sqgta', 'drawonline', 'drawguess', 'mahjong', 'ski', 'kof', 'siji', 'luhuoling', 'gomoku', 'nightshift', 'trap', 'race', 'watermelon', 'chifeng', 'game2048', 'rubberband'];

  // 按游玩量排行：次数从高到低；没拿到数据（或次数相同）时按已知热度顺序兜底
  function orderedGames() {
    var P = (window.XD && window.XD.Plays) ? window.XD.Plays : null;
    var loaded = !!(P && P.isLoaded());
    var fallbackIdx = {};
    POPULAR_FALLBACK.forEach(function (slug, i) { fallbackIdx[slug] = i; });
    return GAMES.map(function (g, idx) {
      var n = loaded ? P.get(g.slug) : null;
      return { g: g, idx: idx, fi: fallbackIdx[g.slug] === undefined ? 999 : fallbackIdx[g.slug], n: n === null ? 0 : n };
    }).sort(function (a, b) {
      if (loaded) return (b.n - a.n) || (a.fi - b.fi) || (a.idx - b.idx);
      return (a.fi - b.fi) || (a.idx - b.idx);
    });
  }

  function renderCats() {
    var html = CATS.map(function (c) {
      var n = GAMES.filter(function (g) { return inCat(g, c.id); }).length;
      var active = state.cat === c.id ? ' active' : '';
      return '<button type="button" class="chip' + active + '" data-cat="' + c.id + '" role="tab" aria-selected="' + (active ? 'true' : 'false') + '">' +
        '<span>' + esc(c.name) + '</span><i>' + n + '</i></button>';
    }).join('');
    $cats.innerHTML = html;
  }

  // 游玩次数（数据来自 Supabase game_plays，没拿到就隐藏）
  function applyCounts() {
    if (!(window.XD && window.XD.Plays)) return;
    var P = window.XD.Plays;
    var loaded = P.isLoaded();
    var cards = $grid.querySelectorAll('.card-plays');
    for (var i = 0; i < cards.length; i++) {
      if (!loaded) { cards[i].hidden = true; continue; }
      var n = P.get(cards[i].getAttribute('data-slug'));
      cards[i].textContent = '▶ ' + P.fmt(n === null ? 0 : n) + ' 次';
      cards[i].hidden = false;
    }
  }

  // 预加载完成后不再在卡片上显示「已就绪」标记（保持界面干净），占位函数留给预热逻辑调用
  function applyReady() { }
  function paintReady() { }

  function renderList() {
    var ordered = orderedGames();
    var rankMap = {};
    ordered.forEach(function (it, idx) { rankMap[it.g.slug] = idx + 1; });
    var q = state.q.trim().toLowerCase();
    var list = ordered.filter(function (it) {
      var g = it.g;
      if (!inCat(g, state.cat)) return false;
      if (!q) return true;
      var hay = [g.title, g.desc, (g.tags || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    }).map(function (it) { return it.g; });

    var orderKey = list.map(function (g) { return g.slug; }).join(',');
    if (orderKey !== lastOrderKey) {
      $grid.innerHTML = list.map(function (g) { return cardHtml(g, rankMap[g.slug]); }).join('');
      loadCardImages($grid);
      lastOrderKey = orderKey;
    }
    var catName = (CATS.filter(function (c) { return c.id === state.cat; })[0] || {}).name || '全部';
    $secTitle.textContent = state.q.trim() ? '搜索「' + state.q.trim() + '」' : (catName === '全部' ? '全部游戏' : catName);
    $secCount.textContent = list.length + ' 款';
    if ($secSort) $secSort.hidden = !!state.q.trim() || list.length === 0;
    $empty.hidden = list.length > 0;
    $grid.hidden = list.length === 0;
    applyCounts();
  }

  function readRecent() {
    try {
      var a = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
      if (!Array.isArray(a)) return [];
      return a.filter(function (s) { return GAMES.some(function (g) { return g.slug === s; }); }).slice(0, 6);
    } catch (e) { return []; }
  }
  function renderRecent() {
    var slugs = readRecent();
    if (!slugs.length) { $recentWrap.hidden = true; if ($navRecent) $navRecent.hidden = true; return; }
    $recentWrap.hidden = false;
    if ($navRecent) $navRecent.hidden = false;
    $recentRow.innerHTML = slugs.map(function (slug) {
      var g = GAMES.filter(function (x) { return x.slug === slug; })[0];
      return '<a class="recent-card" href="' + playUrl(g) + '" data-slug="' + esc(g.slug) + '" title="' + esc(g.title) + '">' +
        '<img src="' + coverUrl(g) + '" alt="" loading="lazy">' +
        '<span class="recent-info"><b>' + esc(g.title) + '</b><small>点开继续玩</small></span>' +
        '<span class="recent-arrow" aria-hidden="true">→</span></a>';
    }).join('');
  }

  $cats.addEventListener('click', function (ev) {
    var btn = ev.target.closest('.chip');
    if (!btn) return;
    state.cat = btn.getAttribute('data-cat');
    if (state.q) { $q.value = ''; state.q = ''; syncQ(); }
    renderCats(); renderList();
    if (window.innerWidth <= 980) {
      var top = document.getElementById('browse').getBoundingClientRect().top + window.scrollY - (($header ? $header.offsetHeight : 64) + 12);
      window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    }
  });

  function syncQ() {
    $qClear.hidden = !state.q;
    if ($qWrap) $qWrap.classList.toggle('has-value', !!state.q);
  }
  $q.addEventListener('input', function () {
    state.q = $q.value || '';
    syncQ();
    if (state.q && state.cat !== 'all') state.cat = 'all';
    renderCats(); renderList();
  });
  $q.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') { $q.value = ''; state.q = ''; syncQ(); renderCats(); renderList(); $q.blur(); }
  });
  $qClear.addEventListener('click', function () { $q.value = ''; state.q = ''; syncQ(); renderCats(); renderList(); $q.focus(); });
  $emptyReset.addEventListener('click', function () { $q.value = ''; state.q = ''; state.cat = 'all'; syncQ(); renderCats(); renderList(); });
  $recentClear.addEventListener('click', function () { try { localStorage.removeItem(RECENT_KEY); } catch (e) { } renderRecent(); });

  // 按「/」快速聚焦搜索框
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== '/' || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    var tag = (ev.target && ev.target.tagName) || '';
    if (/INPUT|TEXTAREA|SELECT/.test(tag) || (ev.target && ev.target.isContentEditable)) return;
    ev.preventDefault(); $q.focus(); $q.select();
  });

  // 随机开一局
  if ($random) {
    $random.addEventListener('click', function () {
      if (!GAMES.length) return;
      var g = GAMES[Math.floor(Math.random() * GAMES.length)];
      if (!(canEmbed() && openEmbed(g.slug))) location.href = playUrl(g);
    });
  }

  // 顶栏滚动状态
  if ($header) {
    var onScroll = function () { $header.classList.toggle('scrolled', window.scrollY > 12); };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  // 小屏搜索框窄，换成短一点的占位文案，避免被截断
  function syncPlaceholder() { $q.placeholder = window.innerWidth <= 760 ? '搜索游戏…' : '搜索游戏 / 玩法…'; }
  syncPlaceholder();
  window.addEventListener('resize', syncPlaceholder, { passive: true });

  renderCats();
  renderList();
  renderRecent();

  // 游玩次数：先渲染卡片，再异步拉次数回填；拿到真实次数后按游玩量重排（顺序没变就只更新数字）
  if (window.XD && window.XD.Plays && window.XD.Plays.configured()) {
    window.XD.Plays.onChange(renderList);
    window.XD.Plays.fetchAll();
  }

  // —— 预加载提速（不改游戏文件，只提前把游戏下载好并交给 Service Worker 缓存）——
  // 1) 鼠标在卡片上停一下 / 按下 / 键盘聚焦：优先拉这款游戏，点进去几乎秒开
  // 2) 首页空闲一会儿后：按「最近在玩 → 全部游戏」顺序，一次只下一个，在后台把游戏都存到本机
  //    （用户一碰卡片就暂停后台排队，并通知 SW 停掉正在后台预热的另一款，不抢网速）
  var MULTI_ASSET = { moying: 1, nightshift: 1 }; // 这两款有外部 assets/ 图片音频，需要一起预取
  var prefetched = {};
  var activeJobs = {};   // slug -> true=用户正在点的(urgent) / false=后台空闲预热
  var activeCount = 0;
  var queue = [];
  var warmList = [];
  var warmTimer = 0;
  var pumpTimer = 0;
  var warmPausedUntil = 0;

  function connOk() {
    var c = navigator.connection || {};
    if (c.saveData) return false;
    return !/(^|-)2g$/.test(c.effectiveType || '');
  }
  function isWarm(slug) { try { return localStorage.getItem(WARM_KEY + slug) === '1'; } catch (e) { return false; } }
  function markWarm(slug) { try { localStorage.setItem(WARM_KEY + slug, '1'); } catch (e) { } paintReady(slug); }

  function fetchAsset(url) {
    return fetch(url, { credentials: 'same-origin', priority: 'low' }).then(function (r) {
      if (!r.ok) throw new Error('http ' + r.status);
      return r.arrayBuffer();
    });
  }
  function fetchPool(urls, n) {
    var i = 0, failed = false;
    function worker() {
      if (i >= urls.length) return Promise.resolve();
      var u = urls[i++];
      return fetchAsset(u).catch(function () { failed = true; }).then(worker);
    }
    var arr = [];
    for (var k = 0; k < Math.min(n, urls.length); k++) arr.push(worker());
    return Promise.all(arr).then(function () { if (failed) throw new Error('asset failed'); });
  }

  // 与播放页一致：按当前窗口方向选择游戏页面（合成大西瓜横竖屏各一份）
  function gameHtmlPath(slug) {
    if (slug === 'watermelon') return 'games/watermelon/' + (window.innerHeight >= window.innerWidth ? 'mobile' : 'desktop') + '.html';
    return 'games/' + slug + '/index.html';
  }

  // 把一款游戏完整拉进 SW 的媒体缓存：单文件游戏读完整；墨影/不夜城把 assets/ 里的图音一起拉
  function loadGame(slug) {
    var base = 'games/' + slug + '/';
    return fetch(gameHtmlPath(slug), { credentials: 'same-origin', priority: 'low' }).then(function (r) {
      if (!r.ok) throw new Error('http ' + r.status);
      if (!MULTI_ASSET[slug]) return r.arrayBuffer();
      return r.text().then(function (html) {
        var refs = html.match(/assets\/[A-Za-z0-9_.\-\/]+/g) || [];
        var seen = {}, list = [];
        for (var i = 0; i < refs.length; i++) { if (!seen[refs[i]]) { seen[refs[i]] = 1; list.push(refs[i]); } }
        return fetchPool(list.map(function (p) { return base + p; }), 4);
      });
    }).then(function () { markWarm(slug); });
  }

  function pump() {
    if (!queue.length) return;
    var idx = -1;
    for (var i = 0; i < queue.length; i++) { if (queue[i].urgent) { idx = i; break; } }
    if (idx < 0) idx = 0;
    var job = queue[idx];
    if (job.urgent ? activeCount >= 2 : activeCount >= 1) return;
    if (!job.urgent && Date.now() < warmPausedUntil) {
      clearTimeout(pumpTimer);
      pumpTimer = setTimeout(pump, Math.min(2000, warmPausedUntil - Date.now() + 100));
      return;
    }
    queue.splice(idx, 1);
    if (isWarm(job.slug) || prefetched[job.slug]) { pump(); return; }
    prefetched[job.slug] = 1;
    activeJobs[job.slug] = !!job.urgent;
    activeCount++;
    loadGame(job.slug).then(function () { }, function () { delete prefetched[job.slug]; }).then(function () {
      delete activeJobs[job.slug];
      activeCount--;
      pump();
    });
  }
  // 用户碰了某款游戏：暂停后台队列，并让 SW 停掉正在后台预热的另一款，把带宽让给用户点的这款
  function cancelIdle(exceptSlug) {
    var ctrl = navigator.serviceWorker && navigator.serviceWorker.controller;
    Object.keys(activeJobs).forEach(function (slug) {
      if (slug === exceptSlug) { activeJobs[slug] = true; return; }
      if (!activeJobs[slug]) {
        try { if (ctrl) ctrl.postMessage({ type: 'cancel-game', slug: slug }); } catch (e) { }
      }
    });
  }
  function prefetchGame(slug, urgent) {
    if (!slug || isWarm(slug) || !connOk()) return;
    // 没有 SW 的环境（例如微信内置浏览器）：首页预热只能走慢速 GitHub 主线，既写不进缓存又会在用户点开游戏时抢带宽，直接跳过
    if (!(navigator.serviceWorker && navigator.serviceWorker.controller)) return;
    if (prefetched[slug]) return;
    var found = null;
    for (var i = 0; i < queue.length; i++) if (queue[i].slug === slug) found = queue[i];
    if (found) { if (urgent) found.urgent = true; }
    else queue.push({ slug: slug, urgent: !!urgent });
    pump();
  }
  function bindHoverPrefetch(root) {
    if (!root) return;
    var timer = 0;
    var hit = function (ev) { var a = ev.target && ev.target.closest ? ev.target.closest('[data-slug]') : null; return a ? a.getAttribute('data-slug') : ''; };
    var go = function (slug) { warmPausedUntil = Date.now() + 15000; cancelIdle(slug); prefetchGame(slug, true); };
    root.addEventListener('pointerover', function (ev) { var s = hit(ev); if (!s) return; clearTimeout(timer); timer = setTimeout(function () { go(s); }, 120); });
    root.addEventListener('pointerdown', function (ev) { var s = hit(ev); if (s) { clearTimeout(timer); go(s); } });
    root.addEventListener('pointerleave', function () { clearTimeout(timer); });
    root.addEventListener('focusin', function (ev) { var s = hit(ev); if (s) go(s); });
    root.addEventListener('touchstart', function (ev) { var s = hit(ev); if (s) go(s); }, { passive: true });
  }
  bindHoverPrefetch($grid);
  bindHoverPrefetch($recentRow);

  function scheduleWarm(delay) { clearTimeout(warmTimer); warmTimer = setTimeout(warmTick, delay); }
  function warmTick() {
    if (!connOk()) return;
    if (Date.now() < warmPausedUntil) { scheduleWarm(1200); return; }
    if (activeCount > 0 || queue.length) { scheduleWarm(700); return; }
    var slug = '';
    while (warmList.length) { var s = warmList.shift(); if (!isWarm(s)) { slug = s; break; } }
    if (!slug) return;
    prefetchGame(slug, false);
    scheduleWarm(1200);
  }
  function startWarm() {
    if (!connOk()) return;
    if (window.innerWidth < 900) return; // 手机/窄屏不自动下全部；手指碰到哪款再预加载哪款
    var list = [];
    readRecent().forEach(function (s) { if (list.indexOf(s) < 0) list.push(s); });
    GAMES.forEach(function (g) { if (list.indexOf(g.slug) < 0) list.push(g.slug); });
    warmList = list;
    scheduleWarm(100);
  }
  // 等首屏图片与渲染都稳定后再开始后台预热（3.5 秒后），避免和首屏抢带宽
  if (document.readyState === 'complete') setTimeout(startWarm, 3500);
  else window.addEventListener('load', function () { setTimeout(startWarm, 3500); });

  // 离开首页去玩游戏时，停掉后台空闲预热，把带宽让给马上要打开的游戏（包括无鼠标触发的跳转）
  window.addEventListener('pagehide', function () {
    cancelPrefill();
    var ctrl = navigator.serviceWorker && navigator.serviceWorker.controller;
    if (!ctrl) return;
    Object.keys(activeJobs).forEach(function (slug) {
      if (slug === pickedSlug) return;
      if (!activeJobs[slug]) { try { ctrl.postMessage({ type: 'cancel-game', slug: slug }); } catch (e) { } }
    });
  });

  // Service Worker：把游戏资源缓存在本机，第二次打开直接秒开
  if ('serviceWorker' in navigator) {
    // 首页一打开就把门户和播放页两个小壳页面提前存进壳缓存，点游戏时不用再等网络响应
    var warmShell = function () {
      var c = navigator.serviceWorker && navigator.serviceWorker.controller;
      if (c) { try { c.postMessage({ type: 'warm-shell' }); } catch (e) { } }
    };
    var whenSWReady = function (fn) {
      if (navigator.serviceWorker.controller) { fn(); return; }
      navigator.serviceWorker.addEventListener('controllerchange', fn, { once: true });
    };
    if (navigator.serviceWorker.controller) warmShell();
    else navigator.serviceWorker.addEventListener('controllerchange', warmShell, { once: true });
    // 提前把最可能点开的游戏页面（最近玩的，默认墨影）低优先级载入永久缓存；点进去就不用再花几秒等页面
    var warmMainStarted = false;
    var warmMainGame = function () {
      if (warmMainStarted) return; warmMainStarted = true;
      if (!connOk()) return;
      var recent = readRecent();
      var slug = (recent && recent[0]) || 'moying';
      if (!slug) return;
      var rel = gameHtmlPath(slug);
      var key = location.origin + new URL(rel, location.href).pathname;
      var cp = ('caches' in window) ? caches.open(window.MGB_MEDIA_CACHE || 'mgb-media-v2').catch(function () { return null; }) : Promise.resolve(null);
      fetch(rel, { credentials: 'same-origin', priority: 'low' }).then(function (res) {
        if (!res || !res.ok) return null;
        var copy = res.clone();
        var put = cp.then(function (c) { return c ? c.put(new Request(key), copy).catch(function () { }) : null; });
        return Promise.all([res.arrayBuffer().catch(function () { }), put]);
      }).catch(function () { });
    };
    setTimeout(function () { whenSWReady(function () { setTimeout(warmMainGame, 500); }); }, 300);
    window.addEventListener('load', function () {
      try { navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(function (reg) { try { reg.update(); } catch (e) { } if (navigator.serviceWorker.controller) warmShell(); }).catch(function () { }); } catch (e) { }
    });
  }

  // 刷新/直接带 #play/<slug> 打开时，自动恢复到这个游戏的首页内嵌播放器
  function openFromHash() {
    var m = /^#play\/([^/?&]+)/.exec(location.hash || '');
    if (!m) return;
    var s = '';
    try { s = decodeURIComponent(m[1]); } catch (e) { return; }
    for (var i = 0; i < GAMES.length; i++) {
      if (GAMES[i].slug === s) { openEmbed(s, true); return; }
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', openFromHash);
  else setTimeout(openFromHash, 0);
})();