/* 琉璃 · 置顶会话底板与行样式
 * QQ 的等高虚拟列表有独立测量行和上下占位，折叠由 QQ 管理。
 * 主题只标记实际渲染的置顶行，使用占位判断组首和组尾。
 */
(() => {
  'use strict';
  const previous = window.__liuliPinGroups;
  if (previous?.dispose) previous.dispose();
  else previous?.clear();

  const PIN = 'data-liuli-pin';
  let root = null; // .recent-contact
  let inner = null; // .viewport-list__inner
  let scroller = null; // .q-scroll-view（滚动事件源）
  let observer = null; // 挂在 root 上，inner 被替换时也能自己重挂
  let frame = 0; // requestAnimationFrame 节流句柄
  let resizeObserver = null;
  const resizeTargets = new Set();
  let fullRefresh = false;
  let markedRows = new Set();
  let surfaceAnchor = null;
  const surfaceStyles = new WeakMap();

  function isPinRow(node) {
    return (
      !!node &&
      node.nodeType === 1 &&
      node.classList.contains('recent-contact-item') &&
      node.classList.contains('recent-contact-item--top')
    );
  }

  function setAttr(node, name, value) {
    if (node.getAttribute(name) !== value) node.setAttribute(name, value);
  }

  function dropAttr(node, name) {
    if (node.hasAttribute(name)) node.removeAttribute(name);
  }

  /* 上占位高度 < 1px 才说明这一屏是从列表最顶上开始的。
   * 没有占位节点（结构变了）就按「不是第一行」处理，宁可不画圆角，
   * 也不要在滚动中途把小组头像切掉一半。 */
  function placeholderHeight(node, measurements) {
    if (measurements.has(node)) return measurements.get(node);
    const height = node.getBoundingClientRect().height;
    measurements.set(node, height);
    return height;
  }

  function atListTop(cur, measurements) {
    const prev = cur.previousElementSibling;
    if (!prev || !prev.classList.contains('viewport-list__placeholder')) return false;
    return placeholderHeight(prev, measurements) < 1;
  }

  function clearRows(scope) {
    for (const row of scope?.querySelectorAll('[data-liuli-pin]') || []) dropAttr(row, PIN);
  }

  function clearRoot(scope) {
    if (!scope) return;
    dropAttr(scope, 'data-liuli-pin-color');
    clearRows(scope);
    scope.querySelector(':scope > .liuli-pin-surface')?.remove();
    for (const row of markedRows) dropAttr(row, PIN);
    markedRows.clear();
    surfaceAnchor = null;
  }

  function recompute() {
    const measurements = new Map();
    if (!root || !root.isConnected) {
      unbind();
      clearRoot(root);
      root = null;
      inner = null;
      return;
    }
    const nextInner = root.querySelector('.viewport-list__inner');
    if (nextInner !== inner) {
      clearRows(inner);
      inner = nextInner;
    }
    bindScroll();
    const rows = Array.from(inner?.children || []);
    const run = [];
    for (const row of rows) {
      if (!isPinRow(row)) break;
      run.push(row);
    }
    // QQ may keep hidden pins in the DOM, detach them for reuse, or recycle
    // them as ordinary contacts. Only visible rows in the current prefix own PIN.
    const visible = run.filter(row => !row.hidden && row.checkVisibility({ visibilityProperty: true }));
    const rects = new Map();
    const rectOf = node => {
      if (!rects.has(node)) rects.set(node, node.getBoundingClientRect());
      return rects.get(node);
    };
    while (visible.length && rectOf(visible[0]).height <= 0) visible.shift();
    while (visible.length && rectOf(visible.at(-1)).height <= 0) visible.pop();
    const first = visible[0], last = visible.at(-1);
    const realFirst = !!first && atListTop(inner, measurements);
    const after = rows[run.length];
    const bottomSpace = inner?.nextElementSibling;
    const completeRun = !!last && (after?.matches('.recent-contact-item, button, [role="button"]') ||
      (!after && bottomSpace?.classList.contains('viewport-list__placeholder') &&
        placeholderHeight(bottomSpace, measurements) < 1));
    const pins = new Set(visible);
    for (const row of markedRows) if (!pins.has(row)) dropAttr(row, PIN);
    for (const row of rows) {
      if (!pins.has(row)) dropAttr(row, PIN);
      else if (realFirst && row === first) setAttr(row, PIN, completeRun && row === last ? 'single' : 'first');
      else setAttr(row, PIN, completeRun && row === last ? 'last' : 'mid');
    }
    markedRows = pins;
    syncResize(run);
    let surface = root.querySelector(':scope > .liuli-pin-surface');
    surfaceAnchor = null;
    if (!first) {
      surface?.remove();
      return;
    }
    const host = rectOf(root);
    const viewport = scroller ? rectOf(scroller) : host;
    // A pure scroll translates the row edges within the host. The viewport
    // edges stay fixed and still clip the surface below the search bar.
    const { scrollScale, hostScaleX, hostScaleY } = surfaceScales();
    const geometry = {
      scrollTop: scroller.scrollTop,
      scrollScale, hostScaleX, hostScaleY,
      firstTop: rectOf(first).top - host.top,
      lastBottom: rectOf(last).bottom - host.top,
      viewTop: viewport.top - host.top,
      viewBottom: viewport.bottom - host.top,
      left: rectOf(first).left - host.left,
      width: rectOf(first).width,
      realFirst,
      roundEnd: completeRun
    };
    // Finish all geometry reads before adding/styling our absolute paint nodes.
    if (!surface) {
      surface = document.createElement('div');
      surface.className = 'liuli-pin-surface';
      surface.setAttribute('aria-hidden', 'true');
      root.insertBefore(surface, root.querySelector(':scope > .liuli-sel-glass'));
    }
    geometry.surface = surface;
    surfaceAnchor = geometry;
    paintSurface(geometry, 0);
  }

  // DOMRects are measured in viewport pixels. Scroll offsets and the surface's
  // inline CSS use local pixels, including under QQ's CSS zoom or axis scaling.
  function surfaceScales() {
    let scrollScale = scroller.currentCSSZoom || 1;
    let hostScaleX = root.currentCSSZoom || 1, hostScaleY = hostScaleX;
    let atHost = false;
    for (let node = scroller; node; node = node.parentElement) {
      if (node === root) atHost = true;
      const style = getComputedStyle(node);
      const matrix = style.transform === 'none' ? null : new DOMMatrixReadOnly(style.transform);
      const [sx, sy = sx] = style.scale === 'none' ? [1] : style.scale.split(' ').map(Number);
      const x = (matrix?.a ?? 1) * sx, y = (matrix?.d ?? 1) * sy;
      scrollScale *= y;
      if (atHost) { hostScaleX *= x; hostScaleY *= y; }
    }
    return { scrollScale, hostScaleX: hostScaleX || 1, hostScaleY: hostScaleY || 1 };
  }

  function paintSurface(geometry, shift) {
    const { surface, viewTop, viewBottom } = geometry;
    const firstTop = geometry.firstTop - shift;
    const lastBottom = geometry.lastBottom - shift;
    // 底板是滚动容器外的兄弟节点，必须主动裁到可视区，不能滚到搜索框后面。
    const top = Math.max(firstTop, viewTop);
    const bottom = Math.min(lastBottom, viewBottom);
    if (bottom <= top) {
      if (surface.style.display !== 'none') surface.style.display = 'none';
      surfaceStyles.delete(surface);
      return;
    }
    const roundTop = geometry.realFirst && firstTop >= viewTop;
    const roundBottom = geometry.roundEnd && lastBottom <= viewBottom;
    const radius = (roundTop ? '12px 12px ' : '0 0 ') + (roundBottom ? '12px 12px' : '0 0');
    const css = 'display:block;left:' + geometry.left / geometry.hostScaleX + 'px;top:' + top / geometry.hostScaleY +
      'px;width:' + geometry.width / geometry.hostScaleX + 'px;height:' + (bottom - top) / geometry.hostScaleY + 'px;border-radius:' + radius + ';';
    // cssText serializes with different whitespace than the source string.
    // Comparing those forms wrote an identical style on every scroll/refresh.
    if (surfaceStyles.get(surface) !== css) {
      surface.style.cssText = css;
      surfaceStyles.set(surface, css);
    }
  }

  function schedule() {
    fullRefresh = true;
    surfaceAnchor = null;
    scheduleSurface();
  }

  function scheduleSurface() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      try {
        const refresh = fullRefresh;
        fullRefresh = false;
        if (refresh || !root?.isConnected || (surfaceAnchor && surfaceAnchor.surface.parentElement !== root)) {
          recompute();
        } else if (surfaceAnchor) {
          const shift = (scroller.scrollTop - surfaceAnchor.scrollTop) * surfaceAnchor.scrollScale;
          paintSurface(surfaceAnchor, shift);
        }
      } catch (e) {}
    });
  }

  function bindScroll() {
    const next = root.querySelector('.q-scroll-view') || root;
    if (scroller === next) return;
    if (scroller) scroller.removeEventListener('scroll', scheduleSurface);
    scroller = next;
    surfaceAnchor = null;
    if (scroller) scroller.addEventListener('scroll', scheduleSurface, { passive: true });
  }

  function syncResize(run = []) {
    if (!resizeObserver) resizeObserver = new ResizeObserver(schedule);
    // 列宽拖动不触发 window.resize；也观察滚动视口和置顶行的实际尺寸。
    // 不观察自绘底板，避免写回其宽高后再次触发自身。
    const next = new Set([root, scroller, root.querySelector(':scope > .contact-top-bar'),
      inner?.previousElementSibling, inner?.nextElementSibling, ...run].filter(Boolean));
    for (const node of resizeTargets) {
      if (!next.has(node)) {
        resizeObserver.unobserve(node);
        resizeTargets.delete(node);
      }
    }
    for (const node of next) {
      if (resizeTargets.has(node)) continue;
      resizeObserver.observe(node, { box: 'border-box' });
      resizeTargets.add(node);
    }
  }

  function bindRoot() {
    if (!root) return;
    window.addEventListener('resize', schedule);
    if (!observer) {
      // 同时盯 childList 和 class：行被复用、置顶/取消置顶、inner 被整体
      // 换掉（切换账号、列表重建）都会走到这里；我们只写 data-* 属性，
      // 不在 class 过滤范围内，不会自己触发自己。
      observer = new MutationObserver(records => {
        const ownNode = node => node.nodeType === 1 &&
          node.matches('.liuli-pin-surface, .liuli-sel-glass');
        if (records.some(record => {
          const { target, attributeName } = record;
          if (ownNode(target)) return false;
          if (record.type === 'childList') return [...record.addedNodes, ...record.removedNodes].some(node => !ownNode(node));
          if (attributeName === 'hidden') return true;
          if (attributeName !== 'style') return true;
          // Virtualizer placeholder height and transforms can change without
          // replacing a row. Ignore inline writes inside avatar/content nodes.
          if (target.parentElement === inner) return true;
          return target === root || target === scroller || target.matches(
            '.contact-top-bar, .list-toggler, .viewport-list, .viewport-list__inner, .viewport-list__placeholder');
        })) schedule();
      });
      observer.observe(root, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'style', 'hidden']
      });
    }
  }

  function unbind() {
    window.removeEventListener('resize', schedule);
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    resizeTargets.clear();
    if (scroller) {
      scroller.removeEventListener('scroll', scheduleSurface);
      scroller = null;
    }
    if (frame) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
    fullRefresh = false;
    surfaceAnchor = null;
  }

  function mount() {
    const next = document.querySelector('.recent-contact');
    if (next !== root || !root || !root.isConnected) {
      unbind();
      // QQ 可能保留旧列表节点供稍后复用，移出文档后也必须恢复其原状。
      clearRoot(root);
      root = next;
      inner = null;
    }
    if (!root) return false;
    bindScroll();
    bindRoot();
    return true;
  }

  function apply({ group = true, color = false } = {}) {
    if (!group) {
      clear();
      return;
    }
    if (!mount()) return;
    if (color) setAttr(root, 'data-liuli-pin-color', '1');
    else dropAttr(root, 'data-liuli-pin-color');
    recompute();
  }

  function clear() {
    unbind();
    clearRoot(root);
    root = null;
    inner = null;
  }

  window.__liuliPinGroups = { apply, clear, dispose: clear };
})();
