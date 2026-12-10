/* ============================================================
 * 琉璃 · 置顶会话独立分组（issue #55）
 * ------------------------------------------------------------
 * 为什么单独成文件：虚拟列表会反复重建、复用行节点，分组标记只能自己
 * 盯着 DOM 才能跟上；写进 index.js 会和设置面板、动效、诊断互相牵扯。
 * 对外只暴露 window.__liuliPinGroups = { apply, clear }。
 *
 * 实测到的列表结构（QQ 9.9.36）：
 *   .recent-contact
 *     .list-toggler
 *       .q-scroll-view.scroll-view--memory   ← scrollTop 在这里
 *         .viewport-list
 *           .viewport-list__measure          固定定位，里面也有一份行，忽略
 *           .viewport-list__placeholder      上占位：滚到列表顶部时高度 0
 *           .viewport-list__inner            当前渲染的行，都是它的直接子元素
 *           .viewport-list__placeholder      下占位
 *
 * 置顶行带 .recent-contact-item--top，永远排在整个列表最前面。
 * 真实的第一行必须同时满足：它是 inner 的第一个子元素，且紧挨 inner
 * 前面的上占位高度 < 1px。列表滚下去以后 inner 的第一行只是「当前窗口
 * 的第一行」，上占位会变高，这时不能标 first，否则组卡片的圆角和小标题
 * 会跟着滚动位置乱跳。
 *
 * QQ 的 uniform viewport 只测隐藏 measure 行（64px），不能在真实
 * 首行额外加 28px。标题高度由 viewport-list 的固定 padding 保留，
 * 首行卸载后也不撤掉，所以展开时每条会话位置始终是 28 + index*64。
 * 折叠仍属于非等高行投影，尚不能保证原生 range/占位完全匹配。
 * ============================================================ */
(() => {
  'use strict';
  const previous = window.__liuliPinGroups;
  if (previous?.dispose) previous.dispose();
  else previous?.clear();

  const PIN = 'data-liuli-pin';
  const COUNT = 'data-liuli-pin-count';
  const PREFIX = 'data-liuli-pin-prefix';
  const TOGGLE_MS = 180;
  const TOGGLE_EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const ROW_PROPS = ['height', 'min-height', 'max-height', 'padding-top', 'padding-bottom',
    'margin-top', 'margin-bottom', 'box-sizing', 'overflow', 'transition'];
  let toggleMotion = null;
  const HEAD_H = 28; // 小标题占的行顶部高度，和 pin-groups.css 保持一致

  // 当前配置。onToggleCollapsed 由 index.js 注入：回调里写回设置并重新 apply。
  const opts = {
    group: false,
    color: false,
    collapsed: false,
    onToggleCollapsed: null
  };

  let root = null; // .recent-contact
  let inner = null; // .viewport-list__inner
  let scroller = null; // .q-scroll-view（滚动事件源）
  let observer = null; // 挂在 root 上，inner 被替换时也能自己重挂
  let frame = 0; // requestAnimationFrame 节流句柄
  let resizeObserver = null;
  const resizeTargets = new Set();
  let fullRefresh = false;
  let surfaceRun = [], surfaceFirst = false, surfaceComplete = false, surfaceNoPins = false;
  let emptyStreak = 0; // 连续量不到置顶行的次数，用来区分「回收行的一帧」和「置顶组真没了」
  let surfaceAnchor = null;
  let lastCountText = ''; // 最近一次算出的「置顶 · N」，收起态标题用
  let collapsedInset = null; // 行相对滚动视口的左右内缩，收起态量不到行时兜底
  let seeking = false;
  let cachedFloor = null; // 上次二分出的分组边界 scrollTop，结构变化时作废
  let preparingMotion = false; // animateToggle 量自然高度的那一次 recompute，不走收起态分支
  const surfaceStyles = new WeakMap();

  function rememberStyle(node, properties) {
    return properties.map(name => [name, node.style.getPropertyValue(name), node.style.getPropertyPriority(name)]);
  }

  function restoreStyle(node, properties) {
    for (const [name, value, priority] of properties) {
      if (value) node.style.setProperty(name, value, priority);
      else node.style.removeProperty(name);
    }
  }

  function stopToggleMotion() {
    const state = toggleMotion;
    if (!state) return;
    toggleMotion = null;
    clearTimeout(state.timer);
    for (const entry of state.rows) {
      entry.node.style.setProperty('transition', 'none', 'important');
      restoreStyle(entry.node, entry.style.filter(([name]) => name !== 'transition'));
      for (const content of entry.content) {
        content.node.style.setProperty('transition', 'none', 'important');
        restoreStyle(content.node, content.style.filter(([name]) => name !== 'transition'));
      }
    }
    if (state.heading) {
      state.heading.node.style.cssText = state.heading.style;
      state.heading.parent.insertBefore(state.heading.node,
        state.heading.next?.parentNode === state.heading.parent ? state.heading.next : null);
    }
    state.root.removeAttribute('data-liuli-pin-motion');
    // Commit the final CSS geometry while transitions remain disabled. Restoring
    // their native declarations in the same style update can otherwise leave a
    // canceled height interpolation on the paint surface for one more frame.
    state.root.getBoundingClientRect();
    for (const entry of state.rows) {
      restoreStyle(entry.node, entry.style.filter(([name]) => name === 'transition'));
      for (const content of entry.content)
        restoreStyle(content.node, content.style.filter(([name]) => name === 'transition'));
    }
    // An interrupted transition can finish without another ResizeObserver
    // delivery (its content box may already be zero). Snap the paint surface
    // to the final collapsed/expanded geometry before the next refresh.
    if (root?.isConnected) syncSurface(surfaceRun, surfaceFirst, surfaceComplete);
    if (opts.group && opts.collapsed) seekCollapsedFloor();
    else schedule();
  }

  function captureToggleRows() {
    if (!inner?.isConnected || !root?.isConnected) return null;
    const rows = [...inner.children].filter(row => row.hasAttribute(PIN));
    if (!rows.some(row => ['first', 'single'].includes(row.getAttribute(PIN)))) return null;
    return rows.map(node => {
      const height = node.getBoundingClientRect().height;
      const css = getComputedStyle(node);
      return { node, height,
        top: height ? parseFloat(css.paddingTop) : 0,
        bottom: height ? parseFloat(css.paddingBottom) : 0,
        marginTop: height ? parseFloat(css.marginTop) : 0,
        // A zero-height intermediate row separates the neighboring margins.
        // Remove the header's duplicate bottom gap while hidden rows reappear.
        marginBottom: height && !(opts.collapsed && !toggleMotion) ? parseFloat(css.marginBottom) : 0,
        content: [...node.children].filter(child => !child.classList.contains('liuli-pin-heading')).map(child => ({
          node: child, opacity: height && getComputedStyle(child).display !== 'none' ? getComputedStyle(child).opacity : '0'
        })) };
    });
  }

  // 返回是否真的起了动效：没起（减少动效、页面隐藏）时调用方要自己收尾定位。
  function animateToggle(before) {
    if (!before?.length || reducedMotion.matches || document.hidden) return false;
    // Measure the real rows at their natural expanded sizes for this local
    // animation. The native uniform virtualizer does not remeasure each row.
    dropAttr(root, 'data-liuli-pin-collapsed');
    // 这一遍 recompute 是为了量自然高度：置顶行还没开始收，不能提前把标题搬走。
    preparingMotion = true;
    try { recompute(); } finally { preparingMotion = false; }
    if (before.some(entry => entry.node.parentElement !== inner)) { reflectAttrs(); return false; }
    const state = { root, rows: [], timer: 0, heading: null };
    for (const entry of before) {
      const node = entry.node;
      const css = getComputedStyle(node);
      const first = ['first', 'single'].includes(node.getAttribute(PIN));
      // 收起只把行内容淡出，几何保持自然高度：行一旦被压矮，QQ 的等高虚拟列表的
      // 窗口与占位就会跟实际内容对不上（列表乱跳、整屏只剩骨架屏）。
      const target = { height: node.getBoundingClientRect().height, top: parseFloat(css.paddingTop),
        bottom: parseFloat(css.paddingBottom), marginTop: parseFloat(css.marginTop),
        marginBottom: parseFloat(css.marginBottom) };
      state.rows.push({ ...entry, target, style: rememberStyle(node, ROW_PROPS),
        content: entry.content.map(content => ({ ...content, style: rememberStyle(content.node, ['opacity', 'transition']) })) });
    }
    // The header occupies the fixed prefix above its row. Lift only our own
    // header during row clipping; native rows and listeners stay in place.
    const headerRow = state.rows.find(entry => ['first', 'single'].includes(entry.node.getAttribute(PIN)))?.node;
    const heading = headerRow?.querySelector(':scope > .liuli-pin-heading');
    if (heading) {
      state.heading = { node: heading, parent: heading.parentNode, next: heading.nextSibling,
        row: headerRow, style: heading.style.cssText };
      root.appendChild(heading);
    }
    toggleMotion = state;
    setAttr(root, 'data-liuli-pin-motion', '');
    reflectAttrs();
    const write = (node, values) => {
      for (const [name, value] of Object.entries(values)) node.style.setProperty(name, value, 'important');
    };
    const dimensions = entry => ({ height: entry.height + 'px', 'padding-top': entry.top + 'px',
      'padding-bottom': entry.bottom + 'px', 'margin-top': entry.marginTop + 'px', 'margin-bottom': entry.marginBottom + 'px' });
    for (const entry of state.rows) {
      write(entry.node, { transition: 'none', 'box-sizing': 'border-box', 'min-height': '0', 'max-height': 'none',
        overflow: 'clip', ...dimensions(entry) });
      for (const content of entry.content) write(content.node, { transition: 'none', opacity: content.opacity });
    }
    // Establish current sizes before setting the targets. Reversing a toggle
    // starts at the current interpolation, and the browser advances each frame.
    root.getBoundingClientRect();
    syncSurface(surfaceRun, surfaceFirst, surfaceComplete);
    const transition = ['height', 'padding-top', 'padding-bottom', 'margin-top', 'margin-bottom']
      .map(name => name + ' ' + TOGGLE_MS + 'ms ' + TOGGLE_EASE).join(',');
    for (const entry of state.rows) {
      write(entry.node, { transition, ...dimensions(entry.target) });
      for (const content of entry.content) write(content.node, {
        transition: 'opacity ' + TOGGLE_MS + 'ms ' + TOGGLE_EASE, opacity: opts.collapsed ? '0' : '1'
      });
    }
    state.timer = setTimeout(stopToggleMotion, TOGGLE_MS + 34);
    return true;
  }

  function isPinRow(node) {
    return (
      !!node &&
      node.nodeType === 1 &&
      node.classList.contains('recent-contact-item') &&
      node.classList.contains('recent-contact-item--top')
    );
  }

  function rowOf(node) {
    return node && node.closest ? node.closest('.recent-contact-item') : null;
  }

  function setAttr(node, name, value) {
    if (node.getAttribute(name) !== value) node.setAttribute(name, value);
  }

  function dropAttr(node, name) {
    if (node.hasAttribute(name)) node.removeAttribute(name);
  }

  /* 同一会话可能被虚拟列表同时渲染两份（例如切换会话的过渡帧），
   * 「置顶 · N」里的 N 要按 data-contact-id 去重，不能数 DOM 行数。 */
  function countConversations(run) {
    const seen = new Set();
    for (let i = 0; i < run.length; i++) {
      const id = run[i].getAttribute('data-contact-id');
      seen.add(id || 'row-' + i);
    }
    return seen.size;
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

  function clearMarks(scope = root) {
    if (!scope) return;
    const nodes = scope.querySelectorAll('[data-liuli-pin], [data-liuli-pin-count]');
    for (const node of nodes) {
      node.removeAttribute(PIN);
      node.removeAttribute(COUNT);
    }
    scope.querySelectorAll('.liuli-pin-heading, .liuli-pin-surface').forEach(node => node.remove());
    surfaceRun = [];
    surfaceFirst = surfaceComplete = false;
    surfaceAnchor = null;
  }
  function clearRoot(scope) {
    if (!scope) return;
    scope.removeAttribute('data-liuli-pin-color');
    scope.removeAttribute('data-liuli-pin-collapsed');
    scope.removeAttribute('data-liuli-pin-motion');
    scope.removeAttribute(PREFIX);
    clearMarks(scope);
  }

  function syncHeader(row, role, countText) {
    let header = toggleMotion?.heading?.row === row ? toggleMotion.heading.node : row.querySelector(':scope > .liuli-pin-heading');
    if (role !== 'first' && role !== 'single') {
      if (header) header.remove();
      return;
    }
    // 收起态的标题由 root 上那一份承担（syncCollapsedChrome），行内不留。
    if (opts.collapsed && !toggleMotion && !preparingMotion) {
      if (header && header.parentElement === row) header.remove();
      return;
    }
    if (!header) {
      header = document.createElement('div');
      header.className = 'liuli-pin-heading';
      header.setAttribute('role', 'button');
      header.tabIndex = 0;
      row.appendChild(header);
    }
    const text = '置顶 · ' + countText;
    if (header.textContent !== text) header.textContent = text;
    setAttr(header, 'aria-expanded', opts.collapsed ? 'false' : 'true');
    setAttr(header, 'aria-label', (opts.collapsed ? '展开' : '折叠') + '置顶会话');
  }

  function recompute(measurements = new Map()) {
    if (!root || !root.isConnected) {
      unbind();
      clearRoot(root);
      root = null;
      inner = null;
      return;
    }
    const nextInner = root.querySelector('.viewport-list__inner');
    if (toggleMotion && toggleMotion.rows.some(entry => entry.node.parentElement !== nextInner || !isPinRow(entry.node))) {
      stopToggleMotion();
      measurements.clear();
    }
    if (nextInner !== inner) inner = nextInner;
    // 滚动容器可能比 inner 晚出现（或者被整体替换），每次重算顺手校一次。
    bindScroll();
    if (!inner) {
      syncResize();
      clearMarks();
      if (opts.group && opts.collapsed && !toggleMotion && !preparingMotion) syncCollapsedChrome();
      return;
    }

    const rows = Array.prototype.slice.call(inner.children);
    const run = [];
    for (let i = 0; i < rows.length; i++) {
      if (!isPinRow(rows[i])) break; // 置顶行永远是一段连续前缀，遇到普通行就停
      run.push(rows[i]);
    }

    const realFirst = run.length > 0 && rows[0] === run[0] && atListTop(inner, measurements);
    const measuredFirst = root.querySelector('.viewport-list__measure .recent-contact-item');
    // 只有「确实在列表顶部、且测量行也不是置顶行」才说明置顶组真的没了；
    // 滚动途中量不到置顶行只是虚拟列表正在回收行。
    const noPinsAtTop = !run.length && !isPinRow(measuredFirst) && atListTop(inner, measurements);
    // Keep the prefix while the top row is outside the rendered window. Only
    // an actual top-of-list with no pins may establish that it is unnecessary.
    if (run.length || isPinRow(measuredFirst)) setAttr(root, PREFIX, '1');
    else if (atListTop(inner, measurements)) dropAttr(root, PREFIX);
    const count = countConversations(run);
    const afterRun = run.length ? run[run.length - 1].nextElementSibling : null;
    const bottomSpace = inner.nextElementSibling;
    const completeRun = !!(afterRun && afterRun.classList.contains('recent-contact-item') &&
      !afterRun.classList.contains('recent-contact-item--top')) ||
      (!afterRun && bottomSpace && bottomSpace.classList.contains('viewport-list__placeholder') &&
        placeholderHeight(bottomSpace, measurements) < 1);
    // 虚拟列表没渲染出组尾时只能确认下限，不能把首屏数量当成全部置顶数量。
    const countText = String(count) + (completeRun ? '' : '+');
    // 只在列表顶部（置顶组从头开始）时更新总数：滚到分组中间时窗口里只剩组尾，
    // 那个数字不是总数，收起态标题不能拿它当总数显示。
    if (run.length && realFirst) lastCountText = countText;
    if (run.length) {
      const rect = run[0].getBoundingClientRect();
      const viewport = (scroller || root).getBoundingClientRect();
      if (rect.width > 0 && viewport.width > 0) {
        collapsedInset = { left: rect.left - viewport.left, right: viewport.right - rect.right, width: rect.width };
      }
    }

    /* 先算出每行该是什么角色：
     *   first / single  只有真正的列表第一行才配拥有（小标题 + 上圆角）
     *   mid             组中间：只有底色
     *   last            组的真实末行：下圆角 + 和普通会话之间的间隔
     * 看不到组尾（inner 被虚拟列表截断）时一律 mid，避免圆角画在半截上。 */
    const values = new Map();
    if (run.length) {
      values.set(run[0], realFirst ? (run.length === 1 && completeRun ? 'single' : 'first') : 'mid');
      for (let i = 1; i < run.length; i++) values.set(run[i], 'mid');
      const tail = run[run.length - 1];
      const endsHere = completeRun;
      if (endsHere && run.length > 1) values.set(tail, 'last');
    }

    // inner 里的每一行都要过一遍：被复用成普通会话的旧置顶行必须清干净。
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const value = values.get(row);
      if (!value) {
        dropAttr(row, PIN);
        dropAttr(row, COUNT);
        syncHeader(row, '', '');
        continue;
      }
      setAttr(row, PIN, value);
      syncHeader(row, value, countText);
      if (value === 'first' || value === 'single') setAttr(row, COUNT, countText);
      else dropAttr(row, COUNT);
    }
    syncResize(run);
    surfaceRun = run;
    surfaceFirst = realFirst;
    surfaceComplete = completeRun;
    surfaceNoPins = noPinsAtTop;
    syncSurface(run, realFirst, completeRun, noPinsAtTop);
  }

  /* ── 收起态：置顶行不可见（保留 64px 占位）+ 列表滚到分组之后 + 标题贴在分组边界 ──
   * QQ 9.9.36 的会话列表是等高虚拟列表：窗口按 scrollTop 算，占位按 64px 步长算。
   * 置顶会话多到占满窗口时，窗口里只有置顶行；收起把它们压成 0 高之后可视区一行
   * 数据都没有，QQ 会用骨架屏把空视口填满（实测整屏只剩骨架）。所以置顶行只隐藏、
   * 不压高度（几何不变，虚拟列表不会乱跳），再把 scrollTop 推到置顶分组之后，让
   * 虚拟列表把非置顶会话渲染出来；标题挂在 root 上、贴着分组边界，点了就能展开。 */
  function hasNonPinRow() {
    if (!inner) return false;
    for (const row of inner.children) if (!isPinRow(row)) return true;
    return false;
  }

  // 置顶是连续前缀：只有窗口里同时有置顶行和非置顶行，分组边界才在窗口内。
  function boundaryRow() {
    if (!inner) return null;
    let seenPin = false;
    for (const row of inner.children) {
      if (isPinRow(row)) { seenPin = true; continue; }
      return seenPin ? row : null;
    }
    return null;
  }

  function rowStride() {
    const probe = root?.querySelector('.viewport-list__measure > *');
    const height = probe ? probe.getBoundingClientRect().height : 0;
    return height > 0 ? height : 64;
  }

  // 标题顶边正好落在滚动视口顶部时的 scrollTop；边界不在窗口里时返回 null。
  function collapsedFloor() {
    const row = boundaryRow();
    if (!row || !scroller?.isConnected) return null;
    const viewport = scroller.getBoundingClientRect();
    const rect = row.getBoundingClientRect();
    if (!rect.height) return null;
    return scroller.scrollTop + (rect.top - viewport.top) - HEAD_H;
  }

  function syncCollapsedChrome() {
    if (!opts.group || !opts.collapsed || toggleMotion || preparingMotion || !root?.isConnected) return;
    const host = root.getBoundingClientRect();
    const viewport = (scroller || root).getBoundingClientRect();
    const row = boundaryRow();
    const rowRect = row ? row.getBoundingClientRect() : null;
    const anchored = !!rowRect && rowRect.height > 0;
    if (anchored) {
      collapsedInset = {
        left: rowRect.left - viewport.left,
        right: viewport.right - rowRect.right,
        width: rowRect.width
      };
    }
    const inset = collapsedInset || { left: 6, right: 14, width: Math.max(0, viewport.width - 20) };
    // 窗口里全是置顶行（整站都置顶，或边界还在下面）时把标题贴在视口顶部，
    // 用户随时能展开；窗口里已经没有任何置顶行（滚到边界下面）才隐藏。
    const show = anchored || (!!inner && !hasNonPinRow());
    const top = anchored ? rowRect.top - HEAD_H : viewport.top;
    // 收起态标题由 root 上这一份承担，行内那份必须清掉，否则 DOM 里会有两个。
    if (inner) {
      for (const stale of inner.querySelectorAll(':scope > .recent-contact-item > .liuli-pin-heading')) stale.remove();
    }
    let heading = root.querySelector(':scope > .liuli-pin-heading');
    if (!heading) {
      heading = document.createElement('div');
      heading.className = 'liuli-pin-heading';
      heading.setAttribute('role', 'button');
      heading.tabIndex = 0;
      root.appendChild(heading);
    }
    const text = '置顶 · ' + (lastCountText || '');
    if (heading.textContent !== text) heading.textContent = text;
    setAttr(heading, 'aria-expanded', 'false');
    setAttr(heading, 'aria-label', '展开置顶会话');
    const clipTop = Math.max(0, viewport.top - top);
    const clipBottom = Math.max(0, top + HEAD_H - viewport.bottom);
    const headingCss = show
      ? 'position:absolute;top:' + (top - host.top) + 'px;left:' + (viewport.left - host.left + inset.left + 12) +
        'px;right:' + (host.right - viewport.right + inset.right + 12) + 'px;height:' + HEAD_H +
        'px;display:flex;clip-path:inset(' + clipTop + 'px 0 ' + clipBottom + 'px 0);'
      : 'display:none;';
    if (heading.style.cssText !== headingCss) heading.style.cssText = headingCss;
    let surface = root.querySelector(':scope > .liuli-pin-surface');
    if (!surface) {
      surface = document.createElement('div');
      surface.className = 'liuli-pin-surface';
      surface.setAttribute('aria-hidden', 'true');
      root.appendChild(surface);
    }
    const surfaceTop = Math.max(top - host.top, viewport.top - host.top);
    const surfaceBottom = Math.min(top + HEAD_H + 8 - host.top, viewport.bottom - host.top);
    const css = show && surfaceBottom > surfaceTop
      ? 'display:block;left:' + (viewport.left - host.left + inset.left) + 'px;top:' + surfaceTop +
        'px;width:' + inset.width + 'px;height:' + (surfaceBottom - surfaceTop) + 'px;border-radius:12px;'
      : 'display:none;';
    if (surfaceStyles.get(surface) !== css) {
      surface.style.cssText = css;
      surfaceStyles.set(surface, css);
    }
  }

  // 收起后把列表滚到置顶分组之后。「窗口里出现非置顶行」对 scrollTop 单调（置顶是
  // 连续前缀），所以按行二分；收敛时窗口里正好是「一串置顶行 + 第一条非置顶行」，
  // 边界就在窗口内，可以直接算出标题贴顶的 scrollTop。
  function seekCollapsedFloor() {
    if (!opts.group || !opts.collapsed || toggleMotion || seeking || !scroller?.isConnected) return;
    seeking = true;
    setAttr(root, 'data-liuli-pin-seeking', '');
    const origin = scroller.scrollTop;
    const stride = rowStride();
    const maxOf = () => Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    let lo = 0, hi = Math.ceil(maxOf() / stride);
    const finish = () => {
      seeking = false;
      if (root) dropAttr(root, 'data-liuli-pin-seeking');
    };
    // 上次定位过就直接用缓存的边界，验证一次即可，省掉整轮二分（实测二分要 1～1.5 秒）。
    if (cachedFloor !== null) {
      scroller.scrollTop = Math.min(cachedFloor, maxOf());
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (!opts.group || !opts.collapsed || toggleMotion || !scroller?.isConnected) { finish(); return; }
        const floor = collapsedFloor();
        if (floor !== null && Math.abs(floor - cachedFloor) < 1) { finish(); syncCollapsedChrome(); return; }
        cachedFloor = null;
        finish();
        seekCollapsedFloor();
      }));
      return;
    }
    const step = () => {
      if (!opts.group || !opts.collapsed || toggleMotion || !scroller?.isConnected) { finish(); return; }
      if (lo >= hi) {
        const floor = collapsedFloor();
        finish();
        if (floor === null) {
          // 整个列表都是置顶会话：没有可滚到的边界，回到原位，只把标题贴在顶部。
          scroller.scrollTop = origin;
          requestAnimationFrame(() => requestAnimationFrame(() => {
            if (opts.group && opts.collapsed && !toggleMotion) syncCollapsedChrome();
          }));
          return;
        }
        const target = Math.max(0, Math.min(floor, maxOf()));
        cachedFloor = target;
        if (scroller.scrollTop < target - 0.5) scroller.scrollTop = target;
        requestAnimationFrame(() => requestAnimationFrame(() => {
          if (opts.group && opts.collapsed && !toggleMotion) syncCollapsedChrome();
        }));
        return;
      }
      const mid = Math.floor((lo + hi) / 2);
      scroller.scrollTop = Math.min(maxOf(), mid * stride);
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (!opts.group || !opts.collapsed || toggleMotion || !scroller?.isConnected) { finish(); return; }
        if (hasNonPinRow()) hi = mid; else lo = mid + 1;
        step();
      }));
    };
    step();
  }


  // 整组只铺一层底，不能每行向外扩 2px 再叠半透明色，否则接缝会变成横线。
  function syncSurface(run, realFirst, completeRun, dropWhenEmpty) {
    if (opts.group && opts.collapsed && !toggleMotion && !preparingMotion) {
      surfaceAnchor = null;
      syncCollapsedChrome();
      return;
    }
    if (!toggleMotion) {
      const sticky = root.querySelector(':scope > .liuli-pin-heading');
      if (sticky) sticky.remove();
    }
    let surface = root.querySelector(':scope > .liuli-pin-surface');
    const candidates = opts.collapsed && !toggleMotion ? run.slice(0, 1) : run;
    const rects = new Map();
    const rectOf = node => {
      if (!rects.has(node)) rects.set(node, node.getBoundingClientRect());
      return rects.get(node);
    };
    let first, last;
    for (const row of candidates) {
      const rect = rectOf(row);
      if (rect.height > 0) { first = rect; break; }
    }
    for (let i = candidates.length - 1; first && i >= 0; i--) {
      const rect = rectOf(candidates[i]);
      if (rect.height > 0) { last = rect; break; }
    }
    if (!first || !last) {
      // 虚拟列表正在回收行，这一帧量不到置顶行：把底板摘掉会闪一帧（真机实测往上滚
      // 71 帧里有 10 帧底板整个消失）。保留上一帧的几何与滚动锚点，等行更新完由
      // MutationObserver 触发下一次重算；只有确认列表顶部确实没有置顶行才摘掉。
      // 回收行时连「列表顶部」都会被瞬时判真（占位高度会被重置），所以要连续几次
      // 都量不到才真的摘掉。
      if (dropWhenEmpty && ++emptyStreak >= 3) {
        if (surface) surface.remove();
        surfaceAnchor = null;
        emptyStreak = 0;
      }
      return;
    }
    emptyStreak = 0;
    surfaceAnchor = null;
    const host = rectOf(root);
    const viewport = scroller ? rectOf(scroller) : host;
    let headingCss;
    if (toggleMotion?.heading) {
      const { row } = toggleMotion.heading;
      const rect = rectOf(row), top = rect.top - HEAD_H;
      const clipTop = Math.max(0, viewport.top - top), clipBottom = Math.max(0, top + HEAD_H - viewport.bottom);
      headingCss = 'position:absolute;top:' + (top - host.top) + 'px;left:' + (rect.left - host.left + 12) +
        'px;right:' + (host.right - rect.right + 12) + 'px;display:flex;clip-path:inset(' + clipTop + 'px 0 ' + clipBottom + 'px 0);';
    }
    // A pure scroll translates the row edges within the host. The viewport
    // edges stay fixed and still clip the surface below the search bar.
    const geometry = {
      scrollTop: scroller.scrollTop,
      scrollScale: toggleMotion ? 0 : surfaceScrollScale(),
      firstTop: first.top - host.top - (realFirst && root.hasAttribute(PREFIX) ? HEAD_H : 0),
      lastBottom: last.bottom - host.top,
      viewTop: viewport.top - host.top,
      viewBottom: viewport.bottom - host.top,
      left: first.left - host.left,
      width: first.width,
      realFirst,
      roundEnd: completeRun || opts.collapsed
    };
    // Finish all geometry reads before adding/styling our absolute paint nodes.
    // A one-row/collapsed group and its moving header reuse the same row rect.
    if (!surface) {
      surface = document.createElement('div');
      surface.className = 'liuli-pin-surface';
      surface.setAttribute('aria-hidden', 'true');
      root.appendChild(surface);
    }
    if (headingCss !== undefined) toggleMotion.heading.node.style.cssText = headingCss;
    geometry.surface = surface;
    if (geometry.scrollScale) surfaceAnchor = geometry;
    paintSurface(geometry, 0);
  }

  function surfaceScrollScale() {
    // DOMRects include CSS zoom, whereas scrollTop is local to the scroller.
    // A transform can move the rows along a different axis. Keep exact
    // measurements for that geometry instead of assuming vertical translation.
    for (let node = scroller; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.perspective !== 'none' || style.rotate !== 'none' || style.scale !== 'none') return 0;
      if (style.transform !== 'none') {
        const matrix = new DOMMatrixReadOnly(style.transform);
        if (!matrix.isIdentity && (!matrix.is2D || matrix.c !== 0 || matrix.d !== 1)) return 0;
      }
    }
    return scroller.currentCSSZoom || 1;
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
    const css = 'display:block;left:' + geometry.left + 'px;top:' + top +
      'px;width:' + geometry.width + 'px;height:' + (bottom - top) + 'px;border-radius:' + radius + ';';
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
    cachedFloor = null;
    scheduleSurface();
  }

  function scheduleSurface() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      try {
        const refresh = fullRefresh;
        fullRefresh = false;
        if (refresh || !root?.isConnected || !inner?.isConnected || !scroller?.isConnected) recompute();
        else if (!surfaceAnchor || (surfaceAnchor.surface && surfaceAnchor.surface.parentElement !== root)) {
          const measurements = new Map();
          if (surfaceRun.length && atListTop(inner, measurements) !== surfaceFirst) recompute(measurements);
          else syncSurface(surfaceRun, surfaceFirst, surfaceComplete, surfaceNoPins);
        } else if (surfaceAnchor.surface) {
          const shift = (scroller.scrollTop - surfaceAnchor.scrollTop) * surfaceAnchor.scrollScale;
          paintSurface(surfaceAnchor, shift);
        }
      } catch (e) {}
    });
  }

  /* 折叠小标题：点在标题带里的 mousedown / mouseup / click 全部在捕获阶段
   * 截住，QQ 的「打开会话」拿不到事件，就不会跳转。点在行的其他位置照常。 */
  function inHeadBand(event) {
    const heading = event.target.closest?.('.liuli-pin-heading');
    if (heading && root?.contains(heading)) return heading;
    const row = rowOf(event.target);
    if (!row) return null;
    const role = row.getAttribute(PIN);
    if (role !== 'first' && role !== 'single') return null;
    const rect = row.getBoundingClientRect();
    const y = event.clientY - rect.top;
    if (y < -HEAD_H || y >= 0) return null;
    return row;
  }

  function onGuard(event) {
    if (!opts.group) return;
    if (!inHeadBand(event)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.type !== 'click') return;
    if (typeof opts.onToggleCollapsed === 'function') opts.onToggleCollapsed(!opts.collapsed);
  }

  function onHeaderKey(event) {
    if (!event.target.classList.contains('liuli-pin-heading') ||
        (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    event.stopPropagation();
    if (typeof opts.onToggleCollapsed === 'function') opts.onToggleCollapsed(!opts.collapsed);
  }

  function bindScroll() {
    const next = root.querySelector('.q-scroll-view') || root;
    if (scroller === next) return;
    if (scroller) scroller.removeEventListener('scroll', scheduleSurface);
    scroller = next;
    surfaceAnchor = null;
    if (scroller) scroller.addEventListener('scroll', scheduleSurface, { passive: true });
  }

  function reflectAttrs() {
    if (!root) return;
    if (opts.color) setAttr(root, 'data-liuli-pin-color', '1');
    else dropAttr(root, 'data-liuli-pin-color');
    if (opts.collapsed) setAttr(root, 'data-liuli-pin-collapsed', '1');
    else dropAttr(root, 'data-liuli-pin-collapsed');
  }

  function syncResize(run = []) {
    if (!resizeObserver) resizeObserver = new ResizeObserver(entries => {
      if (toggleMotion && entries.every(entry => entry.target.parentElement === inner)) scheduleSurface();
      else schedule();
    });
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
    root.addEventListener('mousedown', onGuard, true);
    root.addEventListener('mouseup', onGuard, true);
    root.addEventListener('click', onGuard, true);
    root.addEventListener('keydown', onHeaderKey, true);
    window.addEventListener('resize', schedule);
    if (!observer) {
      // 同时盯 childList 和 class：行被复用、置顶/取消置顶、inner 被整体
      // 换掉（切换账号、列表重建）都会走到这里；我们只写 data-* 属性，
      // 不在 class 过滤范围内，不会自己触发自己。
      observer = new MutationObserver(records => {
        const ownNode = node => node.nodeType === 1 && node.matches('.liuli-pin-heading, .liuli-pin-surface');
        if (records.some(record => {
          const { target, attributeName } = record;
          if (ownNode(target)) return false;
          if (record.type === 'childList') return [...record.addedNodes, ...record.removedNodes].some(node => !ownNode(node));
          if (attributeName === 'data-contact-id') return target.parentElement === inner;
          if (attributeName !== 'style') return true;
          // Virtualizer placeholder height and transforms can change without
          // replacing a row. Ignore inline writes inside avatar/content nodes.
          if (target.parentElement === inner) return !toggleMotion;
          return target === root || target === scroller || target.matches(
            '.contact-top-bar, .list-toggler, .viewport-list, .viewport-list__inner, .viewport-list__placeholder');
        })) schedule();
      });
      observer.observe(root, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'style', 'data-contact-id']
      });
    }
  }

  function unbind() {
    stopToggleMotion();
    window.removeEventListener('resize', schedule);
    if (root) {
      root.removeEventListener('mousedown', onGuard, true);
      root.removeEventListener('mouseup', onGuard, true);
      root.removeEventListener('click', onGuard, true);
      root.removeEventListener('keydown', onHeaderKey, true);
    }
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
    reflectAttrs();
    bindScroll();
    bindRoot();
    return true;
  }

  function apply(options) {
    const wasCollapsed = opts.collapsed;
    const animate = options && opts.group && options.group !== false && root?.isConnected &&
      typeof options.collapsed === 'boolean' && options.collapsed !== opts.collapsed;
    const previousRoot = root;
    const before = animate ? captureToggleRows() : null;
    if (animate) stopToggleMotion();
    seeking = false;
    if (options) Object.assign(opts, options);
    // group 关掉等同于 clear：不监听、不留标记，列表恢复 QQ 原样。
    if (!opts.group) {
      clear();
      return;
    }
    // 列表还没渲染出来时不要白挂监听：index.js 的结构观察者会在
    // .recent-contact 出现后再调一次 apply。
    if (!mount()) return;
    try {
      recompute();
      if (wasCollapsed && !opts.collapsed && scroller?.isConnected) {
        // 展开：置顶行回到自然高度，列表必须回到顶部才看得见它们。
        scroller.scrollTop = 0;
        schedule();
      }
      // 起了动效就由 stopToggleMotion 收尾定位；没起（减少动效等）这里直接定位。
      const animated = !!(before && root === previousRoot && animateToggle(before));
      // 只在「刚变成收起」时定位一次。index.js 的设置同步与结构观察者会反复 apply，
      // 每次都重新二分定位的话列表会不停跳（实测表现为滚动条抽搐）。
      if (!animated && opts.group && opts.collapsed && !wasCollapsed) seekCollapsedFloor();
    } catch (e) {}
  }

  function clear() {
    opts.group = false;
    seeking = false;
    cachedFloor = null;
    unbind();
    clearRoot(root);
    root = null;
    inner = null;
  }

  const onMotionPreference = () => { if (reducedMotion.matches) stopToggleMotion(); };
  reducedMotion.addEventListener('change', onMotionPreference);
  window.__liuliPinGroups = { apply, clear, dispose() {
    clear();
    reducedMotion.removeEventListener('change', onMotionPreference);
  } };
})();
