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

  const ROW = '.recent-contact-item';
  const MEASURE = '.viewport-list__measure';
  const SELECTED = '.recent-contact-item--selected, .recent-contact-item--active, ' +
    '.recent-contact-item:is(.active, [aria-selected="true"])';
  const RADIUS = 12;
  const RESPONSE = 0.42; // 弹簧周期，秒
  const DAMPING = 0.6; // 阻尼比：0.6 约 9% 过冲，够 Q 弹又不会来回晃
  const SCROLL_SETTLE = 160; // 滚动停稳多久后重新量一次几何
  const SCROLLING = 120; // 这段时间内算「正在滚」，不量几何
  const SAMPLE = 0.008; // 弹簧曲线关键帧采样步长（秒）
  const MAX_MOTION = 0.72; // 一次弹簧最长 720ms 就必须收住
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  let enabled = false;
  let root = null; // .recent-contact
  let scroller = null; // .q-scroll-view
  let pill = null;
  let rim = null;
  let observer = null;
  let syncFrame = 0;
  let syncFrameAt = 0;
  let stepFrame = 0;
  let settleTimer = 0;
  let lastScrollAt = -1e9;
  let geom = null;
  let currentId = null;
  let paintedRow = null;
  let pillShown = false;
  let rimHandle = null;
  let rimKey = '';
  let y = 0;
  let v = 0;
  let running = false;
  // 合成器动画：曲线一次算完交给 Element.animate()，主线程被占住也不会停
  let motion = null; // { anim, curve, target }
  let geomKey = '';
  let clipKey = '';
  let transformKey = '';
  let measureRetry = 0;

  function setActive(on) {
    const body = document.body;
    if (!body) return;
    if (on) body.dataset.liuliSelGlass = '1';
    else delete body.dataset.liuliSelGlass;
  }

  function clips(value) {
    return value === 'hidden' || value === 'clip' || value === 'scroll' || value === 'auto' || value === 'overlay';
  }

  function intersection(rect, clip, axisX, axisY) {
    const visible = {
      left: axisX ? Math.max(rect.left, clip.left) : rect.left,
      right: axisX ? Math.min(rect.right, clip.right) : rect.right,
      top: axisY ? Math.max(rect.top, clip.top) : rect.top,
      bottom: axisY ? Math.min(rect.bottom, clip.bottom) : rect.bottom
    };
    return visible.right > visible.left && visible.bottom > visible.top ? visible : null;
  }

  function visibleRatio(row) {
    if (row.closest(MEASURE) || !row.checkVisibility({ visibilityProperty: true })) return 0;
    const rect = row.getBoundingClientRect();
    if (!(rect.width > 0) || !(rect.height > 0)) return 0;
    let visible = { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
    // checkVisibility() ignores overflow clipping. Virtualizers can keep selected
    // recycled copies in clipped viewports ahead of the real row in DOM order.
    // Prefer the selected row with the largest visible fraction.
    for (let node = row.parentElement; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      const axisX = clips(style.overflowX);
      const axisY = clips(style.overflowY);
      if (axisX || axisY) {
        visible = intersection(visible, node.getBoundingClientRect(), axisX, axisY);
        if (!visible) return 0;
      }
      if (node === root) break;
    }
    visible = intersection(visible, {
      left: 0, top: 0, right: document.documentElement.clientWidth, bottom: document.documentElement.clientHeight
    }, true, true);
    if (!visible) return 0;
    return ((visible.right - visible.left) * (visible.bottom - visible.top)) / (rect.width * rect.height);
  }

  function selectedRow() {
    // Native folding may leave hidden, clipped, or recycled copies in the sidebar.
    let selected = null;
    let bestRatio = 0;
    for (const row of root.querySelectorAll(SELECTED)) {
      const ratio = visibleRatio(row);
      if (ratio > bestRatio) {
        selected = row;
        bestRatio = ratio;
      }
    }
    return selected;
  }

  function markRow(row) {
    if (row === paintedRow) return;
    paintedRow?.removeAttribute('data-liuli-sel-row');
    paintedRow = row;
    paintedRow?.setAttribute('data-liuli-sel-row', '1');
  }

  function rowId(row) {
    return row.getAttribute('data-contact-id') || row;
  }

  function scrolling() {
    return performance.now() - lastScrollAt < SCROLLING;
  }

  function targetY() {
    if (!geom) return 0;
    const delta = (scroller ? scroller.scrollTop : 0) - geom.scroll;
    return geom.top - delta;
  }

  function measure(row) {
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
      pill?.remove();
      pill = document.createElement('div');
      pill.className = 'liuli-sel-glass';
      pill.setAttribute('aria-hidden', 'true');
      pill.style.display = 'none';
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

  // 几何 / 裁剪 / transform 三块各自去重：没变就不碰 style。
  // 只有 transform 会每帧变，而且它由合成器动画推进（见 startMotion）。
  function transformFor(value, velocity) {
    const speed = Math.abs(velocity);
    const sy = 1 + Math.min(0.42, speed / 2600);
    const sx = 1 - Math.min(0.05, speed / 9000);
    return (
      'translate3d(0,' +
      value.toFixed(2) +
      'px,0) scale(' +
      sx.toFixed(4) +
      ',' +
      sy.toFixed(4) +
      ')'
    );
  }

  function paintGeometry() {
    if (!pill || !geom) return;
    const key = geom.left + '|' + geom.width + '|' + geom.height;
    if (key === geomKey) return;
    geomKey = key;
    pill.style.left = geom.left.toFixed(2) + 'px';
    pill.style.top = '0px';
    pill.style.width = geom.width.toFixed(2) + 'px';
    pill.style.height = geom.height.toFixed(2) + 'px';
  }

  function paintClip(value) {
    if (!pill || !geom) return;
    const clipTop = Math.max(0, geom.vpTop - value);
    const clipBottom = Math.max(0, value + geom.height - geom.vpBottom);
    const shown = clipTop < geom.height && clipBottom < geom.height;
    const key = Math.round(clipTop * 100) + '|' + Math.round(clipBottom * 100) + '|' + (shown ? 1 : 0);
    if (key === clipKey) return;
    clipKey = key;
    pill.style.clipPath =
      'inset(' + clipTop.toFixed(2) + 'px 0 ' + clipBottom.toFixed(2) + 'px 0)';
    pill.style.visibility = shown ? 'visible' : 'hidden';
  }

  function paintTransform(value, velocity, force) {
    if (!pill) return;
    const css = transformFor(value, velocity);
    if (!force && css === transformKey) return;
    transformKey = css;
    pill.style.transform = css;
  }

  // 静态刷新：几何 + 裁剪 + 当前位置（切行前的瞬移、滚动跟随都走这里）
  function paint() {
    paintGeometry();
    paintClip(y);
    paintTransform(y, v && motion ? v : 0);
  }

  // ── 弹簧曲线：与旧版同一组 RESPONSE/DAMPING、同样四子步积分，只是先算完整条 ──
  //    8ms 采样，240Hz 下每段约 3.4 帧，折线看不出来。
  function springCurve(y0, v0, target) {
    const w = (2 * Math.PI) / RESPONSE;
    const h = SAMPLE / 4;
    const points = [{ t: 0, y: y0, v: v0 }];
    let cy = y0;
    let cv = v0;
    let t = 0;
    while (t < MAX_MOTION) {
      for (let i = 0; i < 4; i++) {
        const a = -w * w * (cy - target) - 2 * DAMPING * w * cv;
        cv += a * h;
        cy += cv * h;
      }
      t += SAMPLE;
      if (!Number.isFinite(cy) || !Number.isFinite(cv)) break;
      points.push({ t, y: cy, v: cv });
      if (Math.abs(cy - target) < 0.4 && Math.abs(cv) < 6) break;
    }
    points.push({ t: t + SAMPLE, y: target, v: 0 });
    return points;
  }

  function sampleCurve(points, ms) {
    const t = Math.max(0, ms) / 1000;
    const last = points[points.length - 1];
    if (t >= last.t) return last;
    let lo = 0;
    let hi = points.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (points[mid].t <= t) lo = mid;
      else hi = mid;
    }
    const a = points[lo];
    const b = points[hi];
    const k = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0;
    return { t, y: a.y + (b.y - a.y) * k, v: a.v + (b.v - a.v) * k };
  }

  function currentY() {
    if (!motion) return y;
    return sampleCurve(motion.curve, motion.anim.currentTime || 0).y;
  }

  function currentV() {
    if (!motion) return 0;
    return sampleCurve(motion.curve, motion.anim.currentTime || 0).v;
  }

  // commit=true：把当前位置留下来；false：外部已安排好位置，直接按掉动画。
  function stopMotion(commit) {
    if (!motion) return;
    const { anim, curve } = motion;
    const snapshot = sampleCurve(curve, anim.currentTime || 0);
    anim.onfinish = null;
    motion = null;
    running = false;
    if (commit) {
      y = snapshot.y;
      v = snapshot.v;
    } else {
      v = 0;
    }
    try {
      anim.cancel();
    } catch (error) {}
  }

  function finishMotion() {
    if (!motion) return;
    const { anim, target } = motion;
    anim.onfinish = null;
    motion = null;
    running = false;
    y = target;
    v = 0;
    // 先把落点写进 inline style，再撤动画：不会有一帧回到旧位置
    paintTransform(target, 0, true);
    paintClip(target);
    try {
      anim.cancel();
    } catch (error) {}
  }

  // 只动 transform 的关键帧动画：元素本来就有 will-change:transform，
  // 这条动画由合成器推进，主线程被 QQ 重建聊天区卡住时也能继续滑。
  function startMotion(target) {
    if (!pill || typeof pill.animate !== 'function' || reducedMotion.matches) return false;
    const curve = springCurve(currentY(), currentV(), target);
    const total = curve[curve.length - 1].t * 1000;
    if (!(total > 16)) return false;
    const frames = curve.map(point => ({ transform: transformFor(point.y, point.v) }));
    stopMotion(false);
    let anim;
    try {
      anim = pill.animate(frames, { duration: total, easing: 'linear', fill: 'forwards' });
    } catch (error) {
      return false;
    }
    // 曲线已经整条算完，峰值顺手记下来：测试读它，不必逐帧采样碰运气。
    const peak = curve.reduce((acc, point) => (point.y > acc ? point.y : acc), -Infinity);
    motion = { anim, curve, target, peak };
    running = true;
    anim.onfinish = finishMotion;
    return true;
  }

  function hide() {
    markRow(null);
    setActive(false);
    stopMotion(false);
    geom = null;
    currentId = null;
    pillShown = false;
    running = false;
    y = 0;
    v = 0;
    geomKey = '';
    clipKey = '';
    transformKey = '';
    if (pill) pill.style.display = 'none';
    if (rimHandle) {
      rimHandle.release();
      rimHandle = null;
      rimKey = '';
    }
    rim?.style.removeProperty('background-image');
  }

  // 动画在合成器上跑，这里每帧只做两件不写 DOM 的事：采样给 state() 用、
  // 看 clip 数值变没变（药丸跨到顶部搜索栏/视口外时才写一次 style）。
  function step() {
    stepFrame = 0;
    if (!enabled || !motion) return;
    const snapshot = sampleCurve(motion.curve, motion.anim.currentTime || 0);
    y = snapshot.y;
    v = snapshot.v;
    paintClip(y);
    if (motion) scheduleStep();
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
    // 滚动时弹簧让位：直接按 scrollTop 差值跟手，避免动效和滚动手感打架
    stopMotion(true);
    y = targetY();
    v = 0;
    paintGeometry();
    paintClip(y);
    paintTransform(y, 0);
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

  function bind() {
    if (!root || observer) return;
    observer = new MutationObserver(records => {
      if (!enabled) return;
      const ownNode = node => node.nodeType === 1 &&
        node.matches('.liuli-sel-glass, .liuli-glass-highlight, .liuli-glass-depth');
      for (const { type, target, attributeName, addedNodes, removedNodes } of records) {
        if (type === 'childList') {
          if (![...addedNodes, ...removedNodes].some(node => !ownNode(node))) continue;
        } else {
          // Native filtering can hide an entire group or just the selected row.
          // Ignore paint, avatar, and message-preview changes below a row.
          if (ownNode(target) || target.closest('.liuli-sel-glass, .liuli-pin-surface')) continue;
          if (attributeName === 'aria-selected' || attributeName === 'data-contact-id') {
            if (!target.matches(ROW)) continue;
          } else if (target.closest(ROW) && !target.matches(ROW)) continue;
          else if (!target.matches(ROW) && target !== root &&
            !target.contains(scroller) && !target.contains(paintedRow) && !target.querySelector(ROW) &&
            !target.matches('.viewport-list, .viewport-list__inner, .viewport-list__placeholder')) continue;
        }
        scheduleSync();
        return;
      }
    });
    observer.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'aria-selected', 'data-contact-id']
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
  }

  function resolve() {
    const nextRoot = document.querySelector('.recent-contact');
    if (nextRoot !== root) {
      hide();
      pill?.remove();
      pill = rim = null;
      unbind();
      root = nextRoot;
      if (root) bind();
    }
  }

  function bindScroller(row) {
    const next = row?.closest('.q-scroll-view') || (row && root);
    if (next === scroller) return;
    scroller?.removeEventListener('scroll', onScroll);
    if (settleTimer) clearTimeout(settleTimer);
    settleTimer = 0;
    lastScrollAt = -1e9;
    scroller = next;
    scroller?.addEventListener('scroll', onScroll, { passive: true });
  }

  function sync() {
    if (!enabled) return;
    resolve();
    if (!root) return;
    const row = selectedRow();
    bindScroller(row);
    if (!row) {
      hide();
      return;
    }
    const id = rowId(row);
    const changed = id !== currentId;
    // 滚动中不量几何：位置靠 scrollTop 差值跟着走，停稳后再校一次
    if (row === paintedRow && !changed && scrolling()) return;
    const hadGeom = !!geom;
    const prevTop = geom ? geom.top : null;
    if (!measure(row)) {
      // 虚拟列表可能正把这一行回收/换掉：先等下一帧再量，别立刻把药丸摘掉
      if (measureRetry < 3) {
        measureRetry++;
        scheduleSync();
        return;
      }
      measureRetry = 0;
      hide();
      return;
    }
    measureRetry = 0;
    ensurePill();
    markRow(row);
    setActive(true);
    // 选中项没变、但这一行在列表里换了位置（收到新消息被顶到最上面、整行元素被虚拟列表
    // 换掉、窗口缩放）：行是瞬移的，药丸也直接跟过去，不再弹一次。
    const moved = prevTop !== null && Math.abs(geom.top - prevTop) > 0.5;
    if (!changed && !moved && motion) {
      // 已经在弹了，位置也没变：别因为一次无关的 mutation 把它按成瞬移
      pillShown = true;
      paintGeometry();
      paintClip(currentY());
      return;
    }
    currentId = id;
    syncRim();
    const ty = targetY();
    const wasShown = pillShown;
    pillShown = true;
    if (pill) pill.style.display = '';
    paintGeometry();
    if (changed && hadGeom && wasShown && !reducedMotion.matches && startMotion(ty)) {
      scheduleStep();
      return;
    }
    stopMotion(false);
    y = ty;
    v = 0;
    paint();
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
    markRow(null);
    stopMotion(false);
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
    geomKey = '';
    clipKey = '';
    transformKey = '';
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
      return {
        enabled,
        hasPill: !!pill,
        y: currentY(),
        v: currentV(),
        running: !!motion,
        peak: motion ? motion.peak : null,
        geom
      };
    }
  };
})();
