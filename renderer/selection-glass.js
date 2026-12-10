/* ============================================================
 * 琉璃 · 选中会话的液态玻璃药丸（selection glass）
 * ------------------------------------------------------------
 * QQ 的会话列表是等高虚拟列表（64px 步长），选中态只是把
 * .recent-contact-item--selected 的底色换掉，切换时是「旧行底色消失 +
 * 新行底色出现」。这里改成一块独立的玻璃药丸：挂在 .recent-contact 上
 * （和置顶底板同一层，z-index 0，在会话行下面），选中变化时用弹簧从旧位置
 * 弹到新位置，移动中按速度纵向拉伸、横向收窄，像一滴被拉长的液体。
 *
 * 材质是 Apple Liquid Glass 的有色玻璃（tinted glass，见 assets/selection-glass.css）：
 * 品牌色 16% 的 tint + saturate(1.5) 的 vibrancy + 面层柔光 + 法线高光边 + 内外阴影。
 * 只有透镜（lensing）拿不到：.recent-contact 自己带 backdrop-filter，是子树的
 * backdrop root——实测子元素的 backdrop-filter 只能采到面板自己绘制的背景
 * （亚克力底），采不到面板背后的壁纸，位移贴图无从谈起。所以药丸的 backdrop 只能
 * 做色滤镜，折射交给面板本体（引擎写在 .recent-contact 的 backdrop-filter 上）。
 * 高光边复用 liquid-glass.js 的 DefaultHighlightShaderString 贴图。
 *
 * 滚动时不做任何 getBoundingClientRect：位置用「测量时的行位置 - scrollTop
 * 差值」算；只有选中变化或滚动停稳后才重新量一次。
 * ============================================================ */
(() => {
  'use strict';
  const previous = window.__liuliSelectionGlass;
  if (previous?.dispose) previous.dispose();

  const SELECTED =
    '.recent-contact-item--selected, .recent-contact-item.active, .recent-contact-item--active';
  const RADIUS = 12;
  const RESPONSE = 0.42; // 弹簧周期，秒
  const DAMPING = 0.6; // 阻尼比：0.6 约 9% 过冲，够 Q 弹又不会来回晃
  const SCROLL_SETTLE = 160; // 滚动停稳多久后重新量一次几何
  const SCROLLING = 120; // 这段时间内算「正在滚」，不量几何
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  let enabled = false;
  let root = null; // .recent-contact
  let inner = null; // .viewport-list__inner
  let scroller = null; // .q-scroll-view
  let pill = null;
  let rim = null;
  let observer = null;
  let syncFrame = 0;
  let syncFrameAt = 0;
  let stepFrame = 0;
  let settleTimer = 0;
  let pinTimer = 0;
  let lastScrollAt = -1e9;
  let lastFrameAt = 0;
  let geom = null;
  let currentId = null;
  let pillShown = false;
  let rimHandle = null;
  let rimKey = '';
  let y = 0;
  let v = 0;
  let running = false;

  function setActive(on) {
    const body = document.body;
    if (!body) return;
    if (on) body.dataset.liuliSelGlass = '1';
    else delete body.dataset.liuliSelGlass;
  }

  function selectedRow() {
    return inner ? inner.querySelector(SELECTED) : null;
  }

  function rowId(row) {
    return row ? row.getAttribute('data-contact-id') || row : null;
  }

  // 置顶组收起时置顶行是隐藏的（保留 64px 占位），定位期间列表还在跳：
  // 这两种情况下选中行本身看不见，药丸不能孤零零露在空白里。
  function rowHidden(row) {
    if (!row || !root) return false;
    if (root.hasAttribute('data-liuli-pin-seeking')) return true;
    return (
      root.getAttribute('data-liuli-pin-collapsed') === '1' &&
      !root.hasAttribute('data-liuli-pin-motion') &&
      row.hasAttribute('data-liuli-pin')
    );
  }

  function scrolling() {
    return performance.now() - lastScrollAt < SCROLLING;
  }

  function targetY() {
    if (!geom) return 0;
    const delta = (scroller ? scroller.scrollTop : 0) - geom.scroll;
    return geom.top - delta;
  }

  function measure() {
    const row = selectedRow();
    if (!row || !root || !root.isConnected) return false;
    const hostRect = root.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    const vpRect = (scroller || root).getBoundingClientRect();
    if (!(rowRect.height > 0) || !(rowRect.width > 0)) return false;
    geom = {
      top: rowRect.top - hostRect.top,
      left: rowRect.left - hostRect.left,
      width: rowRect.width,
      height: rowRect.height,
      scroll: scroller ? scroller.scrollTop : 0,
      vpTop: vpRect.top - hostRect.top,
      vpBottom: vpRect.bottom - hostRect.top
    };
    return true;
  }

  function ensurePill() {
    if (!root) return;
    if (!pill || !pill.isConnected || pill.parentElement !== root) {
      pill = document.createElement('div');
      pill.className = 'liuli-sel-glass';
      pill.setAttribute('aria-hidden', 'true');
      rim = document.createElement('div');
      rim.className = 'liuli-sel-glass__rim';
      pill.appendChild(rim);
      root.appendChild(pill);
    }
    // 置顶底板也是 root 的子节点：药丸必须排在它后面，否则会被底板盖住
    const surface = root.querySelector(':scope > .liuli-pin-surface');
    if (surface && pill.compareDocumentPosition(surface) & Node.DOCUMENT_POSITION_FOLLOWING) {
      root.appendChild(pill);
    }
  }

  function syncRim() {
    if (!pill || !rim || !geom) return;
    const cfg = (window.__liuliGlassStats && window.__liuliGlassStats.config) || {};
    const key =
      Math.round(geom.width) +
      'x' +
      Math.round(geom.height) +
      '|' +
      cfg.highlightAngle +
      '|' +
      cfg.highlightFalloff +
      '|' +
      cfg.ringWidth;
    if (key === rimKey && rimHandle) return;
    const api = window.LiuliGlass;
    if (!api || typeof api.highlightFor !== 'function') return;
    const next = api.highlightFor(geom.width, geom.height, [RADIUS, RADIUS, RADIUS, RADIUS]);
    if (!next) return;
    if (rimHandle) rimHandle.release();
    rimHandle = next;
    rimKey = key;
    rim.style.backgroundImage = 'url("' + next.url + '")';
  }

  function paint() {
    if (!pill || !geom) return;
    const clipTop = Math.max(0, geom.vpTop - y);
    const clipBottom = Math.max(0, y + geom.height - geom.vpBottom);
    const shown = clipTop < geom.height && clipBottom < geom.height;
    const speed = Math.abs(v);
    const sy = 1 + Math.min(0.42, speed / 2600);
    const sx = 1 - Math.min(0.05, speed / 9000);
    pill.style.cssText =
      'left:' +
      geom.left.toFixed(2) +
      'px;top:0;width:' +
      geom.width.toFixed(2) +
      'px;height:' +
      geom.height.toFixed(2) +
      'px;transform:translate3d(0,' +
      y.toFixed(2) +
      'px,0) scale(' +
      sx.toFixed(4) +
      ',' +
      sy.toFixed(4) +
      ');clip-path:inset(' +
      clipTop.toFixed(2) +
      'px 0 ' +
      clipBottom.toFixed(2) +
      'px 0);visibility:' +
      (shown ? 'visible' : 'hidden') +
      ';';
  }

  function hide() {
    geom = null;
    currentId = null;
    pillShown = false;
    running = false;
    y = 0;
    v = 0;
    if (pill) pill.style.cssText = 'display:none;';
    if (rimHandle) {
      rimHandle.release();
      rimHandle = null;
      rimKey = '';
    }
  }

  function step(now) {
    stepFrame = 0;
    if (!enabled || !geom) return;
    const ty = targetY();
    if (running) {
      const dt = Math.min(0.034, Math.max(0.001, (now - (lastFrameAt || now)) / 1000));
      lastFrameAt = now;
      const w = (2 * Math.PI) / RESPONSE;
      const h = dt / 4;
      for (let i = 0; i < 4; i++) {
        const a = -w * w * (y - ty) - 2 * DAMPING * w * v;
        v += a * h;
        y += v * h;
      }
      // 视觉上已经分辨不出差别就停，别为了 0.05px 继续每帧重绘
      if (Math.abs(y - ty) < 0.4 && Math.abs(v) < 6) {
        y = ty;
        v = 0;
        running = false;
        lastFrameAt = 0;
      }
    } else {
      y = ty;
      v = 0;
    }
    paint();
    if (running) scheduleStep();
  }

  // 两条调度路径：step 只按已有几何推弹簧（滚动时用，零 DOMRect 读取），
  // sync 重新量几何（选中变化、列表重建、滚动停稳时用）。
  function scheduleStep() {
    if (!enabled || stepFrame) return;
    stepFrame = requestAnimationFrame(step);
  }

  // 窗口隐藏时 rAF 会被饿死：切走窗口期间选中变化，回调一直不跑，药丸就停在
  // 上一次的位置（下一次切回来才补上）。这里隐藏时直接同步跑，并清掉可能挂着的
  // 那一帧——否则 syncFrame 一直非零，后续所有调度都会被这一行 if 挡掉。
  function scheduleSync() {
    if (!enabled) return;
    if (document.visibilityState === 'hidden' || typeof requestAnimationFrame !== 'function') {
      if (syncFrame) {
        cancelAnimationFrame(syncFrame);
        syncFrame = 0;
      }
      sync();
      return;
    }
    // 排出去的那一帧要是没回来（窗口被遮挡、rAF 被丢），syncFrame 会一直是非零，
    // 后面所有调度都被挡死——药丸就停在上一次量的行上。超过 400ms 就重排一帧。
    if (syncFrame && performance.now() - syncFrameAt < 400) return;
    if (syncFrame) {
      cancelAnimationFrame(syncFrame);
      syncFrame = 0;
    }
    syncFrameAt = performance.now();
    syncFrame = requestAnimationFrame(() => {
      syncFrame = 0;
      sync();
    });
  }

  function onScroll() {
    lastScrollAt = performance.now();
    if (!enabled) return;
    scheduleStep();
    if (settleTimer) clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      settleTimer = 0;
      sync();
    }, SCROLL_SETTLE);
  }

  function onResize() {
    if (enabled) scheduleSync();
  }

  // 从后台切回来时补一次：隐藏期间就算 rAF 没跑过，回来这一下也会把几何补上。
  function onVisibility() {
    if (enabled) scheduleSync();
  }

  // 置顶折叠/展开的过渡结束后再量一次几何
  function schedulePinSettle() {
    if (pinTimer) clearTimeout(pinTimer);
    pinTimer = setTimeout(() => {
      pinTimer = 0;
      if (enabled) sync();
    }, 320);
  }

  function bind() {
    if (!root || observer) return;
    observer = new MutationObserver(records => {
      if (!enabled) return;
      for (const record of records) {
        if (record.type === 'childList') {
          scheduleSync();
          return;
        }
        const target = record.target;
        if (record.attributeName && record.attributeName.indexOf('data-liuli-pin') === 0) {
          scheduleSync();
          schedulePinSettle();
          return;
        }
        if (record.attributeName === 'class') {
          if (target.classList && target.classList.contains('recent-contact-item')) {
            scheduleSync();
            return;
          }
          continue;
        }
        if (record.attributeName === 'style') {
          // 虚拟列表换位时会给行写 inline style，那不是几何变化
          if (target.parentElement === inner) continue;
          if (
            target === root ||
            target === scroller ||
            (target.classList &&
              (target.classList.contains('viewport-list') ||
                target.classList.contains('viewport-list__inner') ||
                target.classList.contains('viewport-list__placeholder')))
          ) {
            scheduleSync();
            return;
          }
        }
      }
    });
    observer.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      // 置顶折叠/展开会改行高并给 root 打标记：这些属性一变就要重新量，
      // 动效结束后再补量一次（行高是 180ms 过渡完才稳定）。
      attributeFilter: [
        'class',
        'style',
        'data-liuli-pin-collapsed',
        'data-liuli-pin-motion',
        'data-liuli-pin-seeking'
      ]
    });
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVisibility);
  }

  function unbind() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (scroller) scroller.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onResize);
    document.removeEventListener('visibilitychange', onVisibility);
    scroller = null;
    inner = null;
  }

  function resolve() {
    const nextRoot = document.querySelector('.recent-contact');
    if (nextRoot !== root) {
      unbind();
      root = nextRoot;
      if (root) bind();
    }
    if (!root) return;
    const nextInner = root.querySelector('.viewport-list__inner');
    if (nextInner !== inner) inner = nextInner;
    const nextScroller = root.querySelector('.q-scroll-view') || root;
    if (nextScroller !== scroller) {
      if (scroller) scroller.removeEventListener('scroll', onScroll);
      scroller = nextScroller;
      if (scroller) scroller.addEventListener('scroll', onScroll, { passive: true });
    }
  }

  function sync() {
    if (!enabled) return;
    resolve();
    if (!root || !inner) {
      hide();
      return;
    }
    setActive(true);
    ensurePill();
    const row = selectedRow();
    if (!row || rowHidden(row)) {
      hide();
      return;
    }
    const id = rowId(row);
    const changed = id !== currentId;
    // 滚动中不量几何：位置靠 scrollTop 差值跟着走，停稳后再校一次
    if (!changed && scrolling()) return;
    const hadGeom = !!geom;
    if (!measure()) {
      hide();
      return;
    }
    currentId = id;
    syncRim();
    const ty = targetY();
    if (changed && hadGeom && pillShown && !reducedMotion.matches) {
      running = true;
      lastFrameAt = performance.now();
    } else {
      y = ty;
      v = 0;
      running = false;
    }
    pillShown = true;
    paint();
    if (running) scheduleStep();
  }

  function teardown() {
    if (syncFrame) {
      cancelAnimationFrame(syncFrame);
      syncFrame = 0;
    }
    if (stepFrame) {
      cancelAnimationFrame(stepFrame);
      stepFrame = 0;
    }
    if (settleTimer) {
      clearTimeout(settleTimer);
      settleTimer = 0;
    }
    if (pinTimer) {
      clearTimeout(pinTimer);
      pinTimer = 0;
    }
    unbind();
    if (rimHandle) {
      rimHandle.release();
      rimHandle = null;
    }
    rimKey = '';
    if (pill) {
      pill.remove();
      pill = null;
      rim = null;
    }
    root = null;
    geom = null;
    currentId = null;
    pillShown = false;
    running = false;
    y = 0;
    v = 0;
    setActive(false);
  }

  function apply(cfg) {
    cfg = cfg || {};
    const next = cfg.enabled !== false;
    if (next === enabled) {
      if (enabled) sync();
      return;
    }
    enabled = next;
    if (!enabled) {
      teardown();
      return;
    }
    resolve();
    sync();
  }

  function dispose() {
    enabled = false;
    teardown();
  }

  window.__liuliSelectionGlass = {
    apply,
    dispose,
    state() {
      return { enabled, hasPill: !!pill, y, v, running, geom };
    }
  };
})();
