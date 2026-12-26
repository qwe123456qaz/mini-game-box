// mini游戏盒 · 账号模块（Supabase Auth：昵称 + 密码）
// 昵称在本地哈希成一个「内部邮箱」（n.<hash>@xd-games.app）去注册，用户全程只填昵称和密码。
// 依赖 js/config.js 里的 window.XD_AUTH = { url, anonKey }；未配置时整个模块静默不显示入口。
(function () {
  var cfg = window.XD_AUTH || {};
  var STORE = 'xd_auth_v1';
  var state = null;
  var subs = [];
  var el = null;       // 弹窗根节点
  var mode = 'login';  // 'login' | 'signup'

  function configured() { return !!(cfg.url && cfg.anonKey); }
  function base() { return String(cfg.url || '').replace(/\/+$/, ''); }
  function emit() { subs.slice().forEach(function (f) { try { f(state); } catch (e) { /* ignore */ } }); }
  function t0(s) { return String(s || '').trim(); }

  // ---------- 会话存取 ----------
  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(STORE) || 'null');
      if (s && s.access_token && s.user && s.user.id) state = s;
    } catch (e) { /* ignore */ }
    return state;
  }
  function persist(s) {
    try { if (s) localStorage.setItem(STORE, JSON.stringify(s)); else localStorage.removeItem(STORE); } catch (e) { /* ignore */ }
  }
  function save(s) { state = s || null; persist(state); renderBtn(); emit(); }
  function pick(j, fallbackNick) {
    return {
      access_token: j.access_token,
      refresh_token: j.refresh_token,
      expires_at: j.expires_at || (Math.floor(Date.now() / 1000) + (j.expires_in || 3600)),
      user: {
        id: j.user.id,
        email: j.user.email || '',
        nickname: (j.user.user_metadata && j.user.user_metadata.nickname) || fallbackNick || ''
      }
    };
  }

  // ---------- 昵称 → 内部邮箱 ----------
  function sha256hex(str) {
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(str)).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
    });
  }
  function emailOf(nick) { return sha256hex('xd:' + t0(nick).toLowerCase()).then(function (h) { return 'n.' + h.slice(0, 28) + '@xd-games.app'; }); }

  // ---------- 网络 ----------
  function authPost(path, body, token) {
    var h = { 'apikey': cfg.anonKey, 'Content-Type': 'application/json' };
    if (token) h['Authorization'] = 'Bearer ' + token;
    return fetch(base() + path, { method: 'POST', headers: h, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.text().then(function (t) { var j = {}; try { j = JSON.parse(t || '{}'); } catch (e) { /* ignore */ } return { ok: r.ok, status: r.status, j: j }; }); })
      .catch(function () { throw new Error('连不上账号服务器，检查网络后再试'); });
  }
  function errText(res) {
    var j = res.j || {};
    var m = String(j.msg || j.error_description || j.message || j.error || '');
    var low = m.toLowerCase();
    if (low.indexOf('already registered') >= 0 || low.indexOf('already been registered') >= 0 || j.error_code === 'user_already_exists') return '这个昵称已经被注册过了——直接去「登录」；密码不对就换个昵称';
    if (low.indexOf('invalid login credentials') >= 0) return '昵称或密码不对';
    if (low.indexOf('email not confirmed') >= 0) return '这个昵称注册过但还没通过邮箱验证：去 Supabase 后台 Authentication → Providers → Email 把 Confirm email 关掉，再点登录';
    if (low.indexOf('password') >= 0) return '密码不符合要求（至少 6 位）';
    if (res.status === 429 || low.indexOf('rate limit') >= 0) return '操作太频繁了，等一会儿再试';
    if (low.indexOf('invalid email') >= 0 || low.indexOf('unable to validate email') >= 0) return '昵称里有特殊字符没法转成账号，换个简单点的昵称（中文、字母、数字）';
    return '出错了（' + res.status + '）：' + (m || '未知错误').slice(0, 60);
  }

  function signUp(nick, pwd) {
    return emailOf(nick).then(function (email) {
      return authPost('/auth/v1/signup', { email: email, password: pwd, data: { nickname: t0(nick) } });
    }).then(function (res) {
      if (!res.ok) throw new Error(errText(res));
      if (res.j.access_token && res.j.user) { save(pick(res.j, t0(nick))); return state; }
      throw new Error('注册成功但项目还开着邮箱验证：去 Supabase 后台 Authentication → Providers → Email 把 Confirm email 关掉，再点「登录」即可');
    });
  }
  function signIn(nick, pwd) {
    return emailOf(nick).then(function (email) {
      return authPost('/auth/v1/token?grant_type=password', { email: email, password: pwd });
    }).then(function (res) {
      if (!res.ok || !res.j.access_token) throw new Error(errText(res));
      save(pick(res.j, t0(nick)));
      return state;
    });
  }
  function refresh() {
    if (!state || !state.refresh_token) return Promise.resolve(null);
    return authPost('/auth/v1/token?grant_type=refresh_token', { refresh_token: state.refresh_token }).then(function (res) {
      if (res.ok && res.j.access_token) {
        var oldNick = state.user && state.user.nickname;
        state = pick(res.j, oldNick); persist(state);
        return state;
      }
      return null;
    }, function () { return null; });
  }
  function ready() {
    load();
    if (!configured() || !state) return Promise.resolve(state);
    if (state.expires_at && state.expires_at - 120 < Math.floor(Date.now() / 1000)) {
      return refresh().then(function (s) { if (!s) save(null); renderBtn(); return s; }).catch(function () { return state; });
    }
    return Promise.resolve(state);
  }
  function signOut() { save(null); }

  // ---------- 顶栏按钮 ----------
  function renderBtn() {
    var btn = document.getElementById('acct');
    if (!btn) return;
    if (!configured()) { btn.hidden = true; return; }
    btn.hidden = false;
    var label = btn.querySelector('.acct-label') || btn;
    if (state) {
      var n = (state.user && state.user.nickname) || '我的账号';
      label.textContent = n;
      btn.classList.add('on');
      btn.title = '已登录：' + n + '（点开可退出）';
    } else {
      label.textContent = '登录';
      btn.classList.remove('on');
      btn.title = '登录 / 注册，存档跟着账号走';
    }
  }

  // ---------- 弹窗 ----------
  function fmtMsg(text, ok) {
    var m = el.querySelector('#acct-msg');
    m.textContent = text || '';
    m.className = 'acct-msg' + (ok ? ' ok' : '');
  }
  function setMode(next) {
    mode = next;
    Array.prototype.forEach.call(el.querySelectorAll('.acct-tab'), function (b) { b.classList.toggle('active', b.getAttribute('data-mode') === mode); });
    el.querySelector('#acct-submit').textContent = mode === 'signup' ? '注册并登录' : '登录';
    el.querySelector('#acct-pwd').setAttribute('autocomplete', mode === 'signup' ? 'new-password' : 'current-password');
    el.querySelector('#acct-title').textContent = mode === 'signup' ? '注册 mini游戏盒账号' : '登录 mini游戏盒';
    fmtMsg('');
  }
  function refreshView() {
    if (!el) return;
    var logged = !!state;
    el.querySelector('#acct-form').hidden = logged;
    el.querySelector('#acct-tabs').hidden = logged;
    el.querySelector('#acct-in').hidden = !logged;
    if (logged) {
      var n = (state.user && state.user.nickname) || '我的账号';
      el.querySelector('#acct-name').textContent = n;
      el.querySelector('#acct-ava').textContent = (n.slice(0, 1) || 'm').toUpperCase();
      el.querySelector('#acct-title').textContent = '我的账号';
    } else {
      setMode(mode);
    }
  }
  function open() {
    if (!configured()) return;
    if (!el) build();
    el.hidden = false;
    document.body.classList.add('acct-open');
    refreshView();
    if (!state) { var i = el.querySelector('#acct-nick'); if (i) setTimeout(function () { try { i.focus(); } catch (e) {} }, 30); }
  }
  function close() {
    if (!el) return;
    el.hidden = true;
    document.body.classList.remove('acct-open');
    fmtMsg('');
  }
  function build() {
    el = document.createElement('div');
    el.className = 'acct-mask';
    el.id = 'acct-mask';
    el.hidden = true;
    el.innerHTML =
      '<div class="acct-dialog" role="dialog" aria-modal="true" aria-labelledby="acct-title">' +
        '<button class="acct-close" type="button" aria-label="关闭">×</button>' +
        '<div class="acct-head">' +
          '<span class="acct-logo" aria-hidden="true">m</span>' +
          '<div><h3 id="acct-title">登录 mini游戏盒</h3><p class="acct-sub">存档跟着账号走，换手机登录也能接着玩</p></div>' +
        '</div>' +
        '<div class="acct-tabs" id="acct-tabs">' +
          '<button type="button" class="acct-tab active" data-mode="login">登录</button>' +
          '<button type="button" class="acct-tab" data-mode="signup">注册新账号</button>' +
        '</div>' +
        '<form id="acct-form" novalidate>' +
          '<label>昵称<input id="acct-nick" type="text" maxlength="16" autocomplete="username" placeholder="2–16 个字，比如：小满"></label>' +
          '<label>密码<input id="acct-pwd" type="password" maxlength="40" autocomplete="current-password" placeholder="至少 6 位"></label>' +
          '<p class="acct-msg" id="acct-msg" role="alert"></p>' +
          '<button class="btn acct-submit" id="acct-submit" type="submit">登录</button>' +
        '</form>' +
        '<div class="acct-in" id="acct-in" hidden>' +
          '<div class="acct-user"><span class="acct-ava" id="acct-ava">m</span><div><b id="acct-name"></b><small>已登录 · 存档自动同步到云端</small></div></div>' +
          '<button class="acct-out" id="acct-out" type="button">退出登录</button>' +
        '</div>' +
        '<p class="acct-tip">昵称 + 密码直接注册，不用邮箱；密码忘了找不回，记好。<br>换设备 / 换浏览器登录同一账号即可读到存档；不登录就只存在本机。</p>' +
      '</div>';
    document.body.appendChild(el);

    el.addEventListener('click', function (ev) { if (ev.target === el) close(); });
    el.querySelector('.acct-close').addEventListener('click', close);
    el.querySelector('#acct-tabs').addEventListener('click', function (ev) {
      var b = ev.target.closest('.acct-tab'); if (!b) return;
      setMode(b.getAttribute('data-mode'));
    });
    el.querySelector('#acct-out').addEventListener('click', function () { signOut(); refreshView(); close(); });
    el.querySelector('#acct-form').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var nick = t0(el.querySelector('#acct-nick').value);
      var pwd = el.querySelector('#acct-pwd').value || '';
      if (nick.length < 2) return fmtMsg('昵称至少 2 个字');
      if (pwd.length < 6) return fmtMsg('密码至少 6 位');
      var btn = el.querySelector('#acct-submit');
      btn.disabled = true; var old = btn.textContent; btn.textContent = '请稍候…'; fmtMsg('');
      var p = mode === 'signup' ? signUp(nick, pwd) : signIn(nick, pwd);
      p.then(function () {
        btn.disabled = false; btn.textContent = old;
        el.querySelector('#acct-pwd').value = '';
        refreshView();
        if (!el.querySelector('#acct-form').hidden) { /* noop */ }
        // 登录/注册成功后直接关掉弹窗，顶栏会显示昵称
        setTimeout(close, 350);
        fmtMsg(mode === 'signup' ? '注册成功，已登录' : '登录成功', true);
      }).catch(function (e) {
        btn.disabled = false; btn.textContent = old;
        fmtMsg(e && e.message ? e.message : '出错了，稍后再试');
      });
    });
    document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && el && !el.hidden) close(); });
  }

  function init() {
    if (!configured()) return;
    load();
    var btn = document.getElementById('acct');
    if (btn) btn.addEventListener('click', open);
    renderBtn();
  }

  window.XD = window.XD || {};
  window.XD.Auth = {
    configured: configured,
    ready: ready,
    signUp: signUp,
    signIn: signIn,
    signOut: signOut,
    refresh: refresh,
    open: open,
    session: function () { return state; },
    onChange: function (cb) { if (typeof cb === 'function') subs.push(cb); }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();