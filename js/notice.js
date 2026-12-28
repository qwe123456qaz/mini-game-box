/* mini游戏盒 · 站内公告交互：公告条打开弹窗，首次访问自动展示，关闭后记住已读 */
(function () {
  var mask = document.getElementById('notice-mask');
  if (!mask) return;

  var KEY = 'xd_notice_seen_v1';
  var id = mask.getAttribute('data-notice-id') || 'default';
  var openBtn = document.getElementById('notice-open');
  var closeBtn = document.getElementById('notice-close');
  var okBtn = document.getElementById('notice-ok');
  var lastFocus = null;

  function rememberSeen() {
    try { localStorage.setItem(KEY, id); } catch (e) {}
  }

  function openNotice() {
    if (!mask.hidden) return;
    lastFocus = document.activeElement;
    mask.hidden = false;
    document.body.classList.add('notice-open');
    if (okBtn) {
      try { okBtn.focus({ preventScroll: true }); } catch (e) { okBtn.focus(); }
    }
  }

  function closeNotice(markSeen) {
    if (mask.hidden) return;
    mask.hidden = true;
    document.body.classList.remove('notice-open');
    if (markSeen) rememberSeen();
    if (lastFocus && lastFocus.focus && lastFocus !== document.body) {
      try { lastFocus.focus({ preventScroll: true }); } catch (e) {}
    }
  }

  if (openBtn) openBtn.addEventListener('click', openNotice);
  if (closeBtn) closeBtn.addEventListener('click', function () { closeNotice(true); });
  if (okBtn) okBtn.addEventListener('click', function () { closeNotice(true); });
  mask.addEventListener('click', function (e) {
    if (e.target === mask) closeNotice(true);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !mask.hidden) closeNotice(true);
  });

  var seen = false;
  try { seen = localStorage.getItem(KEY) === id; } catch (e) {}
  if (!seen) {
    window.setTimeout(function () {
      if (mask.hidden) openNotice();
    }, 650);
  }
})();