/* 琉璃 · 会话列表底部「折叠置顶聊天 / 展开置顶聊天」那一行的玻璃底板
 * ------------------------------------------------------------------
 * 这一行是 QQ 自己的控件：文案、右侧箭头、鼠标/键盘触发以及折叠后的列表
 * 状态全部归 QQ。主题只做三件事——认出它、在它下面加一层底板、按它背后的
 * 局部明暗写墨色。不替换节点，不绑事件，不写滚动位置。
 *
 * 识别是保守的（QQ 9.9.37 的界面代码在 QQNT.dll 里压缩存放，离线读不到真实
 * 类名）：只在 .recent-contact 内按「完整文案」匹配，排除会话行与列表容器，
 * 要求文案与右侧箭头落在同一块行内，且整页只有一个候选。任一条件不满足就
 * 撤掉装饰——宁可没有底板，也不把玻璃盖到别的列表内容上。
 */
(() => {
  'use strict';
  const LABELS = ['折叠置顶聊天', '展开置顶聊天'];
  // 折叠之后，置顶区收成一行「N 个置顶聊天」（2026-12-11 实机截图里是「33个置顶聊天」）。
  // 它和折叠行是同一块控件的两种状态，材质必须一致，所以一起认。
  const COLLAPSED_LABEL = /^\d+\s*个置顶聊天$/;
  const ROW_ATTR = 'data-liuli-fold-row';
  const ANCHOR_ATTR = 'data-liuli-fold-anchor';
  const LABEL_ATTR = 'data-liuli-fold-label';
  const SURFACE_CLASS = 'liuli-fold-row-surface';
  const ARROW_CLASS = 'liuli-fold-row__arrow';
  // 行高上限：折叠行的真实高度约 30-40px，超过这个数就说明爬到了列表容器。
  const MAX_ROW_HEIGHT = 64;
  const MIN_ROW_WIDTH = 80;
  // 真实结构（2026-12-12 从本机 QQ 9.9.37-54395 的界面代码里读出，不是猜的类名）：
  //   .pin-collapse-bar            折叠条本体：tabindex / aria-label / aria-expanded，键盘走 withKeys(enter)
  //   .pin-collapse-bar__stuck-bg  粘住时垫在底下的背板（aria-hidden），属于背景层
  //   .pin-collapse-bar__icon      左图标（unordered_list）
  //   .pin-collapse-bar__text      文案：折叠置顶聊天 / 展开置顶聊天 / N 个置顶聊天
  //   .pin-collapse-bar__arrow     右侧箭头，折叠时多一个 --down
  // 两种状态是同一个元素：aria-expanded 与箭头方向变，节点不变。组件名
  // RecentContactPinFoldBar / RecentContactPinList，外层粘在列表底部的是
  // .recent-contact-list__pin-bar。
  const BAR_SELECTOR = '.pin-collapse-bar';
  const BAR_TEXT_SELECTOR = '.pin-collapse-bar__text';
  const BAR_ARROW_SELECTOR = '.pin-collapse-bar__arrow';
  const BAR_STUCK_BG_SELECTOR = '.pin-collapse-bar__stuck-bg';
  const BAR_WRAPPER_SELECTOR = '.recent-contact-list__pin-bar';
  const OWNED_CLASSES = [SURFACE_CLASS, 'liuli-fold-row__rim', 'liuli-glass-highlight', 'liuli-glass-depth'];

  const state = {
    root: null, // .recent-contact
    scroller: null, // 滚动事件源
    row: null, // 当前被装饰的行
    label: null,
    arrow: null,
    observer: null,
    resizeObserver: null,
    rim: null,
    rimElement: null,
    rimKey: '',
    frame: 0,
    last: null
  };

  function normalizeLabel(value) {
    return String(value == null ? '' : value).replace(/[\s\u00a0]+/g, '');
  }

  function isLabel(value) {
    return LABELS.includes(normalizeLabel(value)) || COLLAPSED_LABEL.test(normalizeLabel(value));
  }

  /* 折叠后的汇总行：文案是「N 个置顶聊天」。它可能就是一条 recent-contact-item，
   * 所以这类候选要单独放行，不能按「会话行里的预览文字」一并排除。 */
  function isCollapsedLabel(value) {
    return COLLAPSED_LABEL.test(normalizeLabel(value));
  }

  /* 折叠状态：优先读 QQ 写在折叠条上的 aria-expanded（两种状态同一个节点，这是唯一
   * 可靠的状态位），读不到时按文案判断。纯判定，测试直接喂 { getAttribute } 假对象。 */
  function barState(bar, text) {
    const expanded = bar && typeof bar.getAttribute === 'function' ? bar.getAttribute('aria-expanded') : null;
    if (expanded === 'true') return 'expanded';
    if (expanded === 'false') return 'collapsed';
    return isCollapsedLabel(text) ? 'collapsed' : 'expanded';
  }

  /* 按真实结构认那一条：.pin-collapse-bar 里取 __text 与 __arrow。
   * 认不全就返回 null，由调用方撤掉装饰，不做二次猜测。 */
  function fromBar(bar) {
    if (!bar || typeof bar.querySelector !== 'function') return null;
    const textEl = bar.querySelector(BAR_TEXT_SELECTOR) || (bar.childElementCount === 0 ? bar : null);
    if (!textEl) return null;
    const text = normalizeLabel(textEl.textContent);
    const arrowEl = bar.querySelector(BAR_ARROW_SELECTOR) || null;
    return {
      row: bar,
      label: textEl,
      arrow: arrowEl,
      // 箭头认不到时，行本身不算合格：宁可没有底板，也不把玻璃盖到别的控件上。
      ok: !!arrowEl,
      collapsed: barState(bar, text) === 'collapsed',
      text
    };
  }

  function visibleBox(node) {
    if (!node || typeof node.getBoundingClientRect !== 'function') return null;
    const box = node.getBoundingClientRect();
    return box && box.width > 0 && box.height > 0 ? box : null;
  }

  /* 纯判定：给一组候选（行盒子 + 箭头盒子 + 是否会话行），只留下唯一合格的那块。
   * 没有 DOM 也能跑，测试直接喂数据。 */
  function chooseRow(candidates) {
    const rows = (candidates || []).filter(
      item =>
        item &&
        item.session !== true &&
        item.rect &&
        item.rect.width >= MIN_ROW_WIDTH &&
        item.rect.height >= 12 &&
        item.rect.height <= MAX_ROW_HEIGHT
    );
    if (rows.length !== 1) return null;
    const only = rows[0];
    if (!only.arrowRect) return null;
    // 箭头在文案右侧、且不是一整块横贯行宽的容器——「文字 + 右侧箭头」这一行才成立。
    // 不要求越过整行中线：文案与箭头整体居中时箭头仍停在行的左半部。
    const text = only.textRect || only.rect;
    if (only.arrowRect.left < text.left + text.width * 0.5) return null;
    if (only.arrowRect.width > only.rect.width * 0.5) return null;
    if (only.arrowRect.height > only.rect.height) return null;
    return only;
  }

  /* 箭头挑选优先级：图形元素 > 类名像箭头的 > 最靠右的。文字容器一律排除。 */
  function chooseArrow(candidates) {
    const usable = (candidates || []).filter(item => item && item.rect && !item.text);
    if (!usable.length) return null;
    const rank = item => {
      const tag = String(item.tag || '').toLowerCase();
      // 图片不算箭头：折叠后的汇总行左边是头像，头像是 <img>，箭头在右边。
      if (tag === 'svg' || tag === 'use' || tag === 'path' || tag === 'polygon') return 3;
      if (/avatar|portrait|head/i.test(item.className || '')) return 1;
      if (/arrow|chevron|caret|expand|fold|collapse|toggle|icon/i.test(item.className || '')) return 2;
      return 1;
    };
    let best = null;
    for (const item of usable) {
      if (!best) {
        best = item;
        continue;
      }
      const delta = rank(item) - rank(best);
      if (delta > 0 || (delta === 0 && item.rect.left > best.rect.left)) best = item;
    }
    return best;
  }

  function listRoot() {
    const root = document.querySelector('.recent-contact');
    return root || null;
  }

  /* 从文案往上找行容器。
   * 普通会话行一律不进去（那是别人的行）；折叠后的汇总行本身就是一条会话行，
   * 它的行容器就是 .recent-contact-item 本身，所以在 allowSession 时停在它这里，
   * 而不是停在里面的 .item-main —— 停在 .item-main 会找不到右侧箭头，整行不装饰。 */
  function rowFromLabel(labelEl, rootRect, allowSession) {
    let best = labelEl;
    for (let node = labelEl.parentElement; node && node !== state.root; node = node.parentElement) {
      const session = node.classList.contains('recent-contact-item');
      if (session) {
        if (!allowSession) break;
        const sessionBox = visibleBox(node);
        if (!sessionBox) break;
        if (sessionBox.height > MAX_ROW_HEIGHT || sessionBox.width > rootRect.width + 1) break;
        best = node;
        break;
      }
      if (node.matches('.viewport-list__inner, .viewport-list, .q-scroll-view')) break;
      const box = visibleBox(node);
      if (!box) break;
      if (box.height > MAX_ROW_HEIGHT || box.width > rootRect.width + 1) break;
      best = node;
    }
    return best;
  }

  function arrowOf(row, labelText) {
    const rowBox = visibleBox(row);
    if (!rowBox) return null;
    const candidates = [];
    for (const node of row.querySelectorAll('svg, img, use, i, span, div, b')) {
      const text = normalizeLabel(node.textContent);
      if (text) continue; // 带文字的是文案容器，不是箭头
      if (text === labelText) continue;
      const box = visibleBox(node);
      if (!box) continue;
      if (box.height > rowBox.height) continue;
      candidates.push({
        node,
        rect: box,
        tag: node.tagName,
        className: typeof node.className === 'string' ? node.className : '',
        text: ''
      });
    }
    return chooseArrow(candidates);
  }

  function dropRow() {
    const { row, label, arrow } = state;
    dropRim();
    if (row) {
      row.removeAttribute(ROW_ATTR);
      row.removeAttribute(ANCHOR_ATTR);
      row.style.removeProperty('--ll-fold-ink-rgb');
      row.style.removeProperty('--ll-fold-arrow-ink-rgb');
      for (const surface of row.querySelectorAll(':scope > .' + SURFACE_CLASS)) safeRemove(surface);
    }
    if (label) label.removeAttribute(LABEL_ATTR);
    if (arrow) arrow.classList.remove(ARROW_CLASS);
    state.row = null;
    state.label = null;
    state.arrow = null;
  }

  function safeRemove(node) {
    try {
      node.remove();
    } catch (e) {}
  }

  function ensureSurface(row) {
    let surface = row.querySelector(':scope > .' + SURFACE_CLASS);
    if (!surface) {
      surface = document.createElement('div');
      surface.className = SURFACE_CLASS;
      surface.setAttribute('aria-hidden', 'true');
    }
    if (surface !== row.firstElementChild) row.insertBefore(surface, row.firstElementChild);
    ensureRim(surface);
    return surface;
  }

  /* 轮廓高光自己建：引擎不会给嵌套玻璃加高光，direct 用它的贴图 API
   * （与选中药丸同一条路）。尺寸/圆角/DPR 变了就换一张，旧贴图归还。
   * 这里不做折射透镜：底板在 .recent-contact 的 backdrop root 里，嵌套透镜会把
   * 背板采成近黑（本地实测 246 → 172），面板和药丸都没有走那条路。 */
  function ensureRim(surface) {
    const glass = window.LiuliGlass;
    if (!glass || typeof glass.highlightFor !== 'function') return;
    const box = surface.getBoundingClientRect();
    if (box.width < 2 || box.height < 2) return;
    const radius = parseFloat(getComputedStyle(surface).borderTopLeftRadius) || 0;
    const key = [Math.round(box.width), Math.round(box.height), radius, window.devicePixelRatio].join(':');
    if (state.rimKey === key && state.rimElement?.isConnected) return;
    const map = glass.highlightFor(Math.round(box.width), Math.round(box.height), [radius, radius, radius, radius]);
    if (!map) return;
    let rim = surface.querySelector('.liuli-fold-row__rim');
    if (!rim) {
      rim = document.createElement('div');
      rim.className = 'liuli-fold-row__rim';
      rim.setAttribute('aria-hidden', 'true');
      surface.appendChild(rim);
    }
    rim.style.backgroundImage = 'url("' + map.url + '")';
    state.rim?.release?.();
    state.rim = map;
    state.rimElement = rim;
    state.rimKey = key;
  }

  function dropRim() {
    state.rim?.release?.();
    state.rim = null;
    state.rimElement = null;
    state.rimKey = '';
  }

  /* ------------------------------------------------------------------
   * 结构探针：只在诊断导出时调用一次，给下一次判断提供真实数字。
   * 采集内容：折叠条 / 它的父链 / QQ 自己的背板 / 底板的盒子与层序 / 最近的滚动容器 /
   * 行的上下 1px 外侧命中的元素 / 一次 scrollTop+120 前后行与底板的位移（读完立刻还原）。
   * 不做装饰，不改样式，只在 scrollTest 里临时写一次 scrollTop 并在 finally 还原。
   * ------------------------------------------------------------------ */

  function rectOf(node) {
    const box = node && node.getBoundingClientRect ? node.getBoundingClientRect() : null;
    if (!box) return null;
    return {
      x: Math.round(box.left * 10) / 10,
      y: Math.round(box.top * 10) / 10,
      w: Math.round(box.width * 10) / 10,
      h: Math.round(box.height * 10) / 10
    };
  }

  function classOf(node) {
    const value = node && node.className;
    if (typeof value === 'string') return value;
    if (value && typeof value.baseVal === 'string') return value.baseVal;
    return '';
  }

  function nodeInfo(node) {
    if (!node || node.nodeType !== 1) return null;
    const css = getComputedStyle(node);
    return {
      tag: String(node.tagName || '').toLowerCase(),
      cls: classOf(node),
      rect: rectOf(node),
      position: css.position,
      top: css.top,
      bottom: css.bottom,
      display: css.display,
      overflow: css.overflow,
      transform: css.transform === 'none' ? 'none' : 'set',
      zIndex: css.zIndex,
      bg: css.backgroundColor,
      shadow: css.boxShadow === 'none' ? 'none' : css.boxShadow,
      radius: css.borderTopLeftRadius,
      backdrop: css.backdropFilter || css.webkitBackdropFilter || 'none',
      ro: typeof node.getAttribute === 'function' ? node.getAttribute('aria-expanded') : null
    };
  }

  function scrollParent(node) {
    for (let cur = node && node.parentElement; cur; cur = cur.parentElement) {
      const css = getComputedStyle(cur);
      if (/(auto|scroll|overlay)/.test(css.overflowY) && cur.scrollHeight > cur.clientHeight + 1) return cur;
    }
    return null;
  }

  function chainOf(node, root) {
    const out = [];
    for (let cur = node; cur && cur !== root && out.length < 8; cur = cur.parentElement) {
      out.push(nodeInfo(cur));
    }
    out.push(nodeInfo(root));
    return out;
  }

  function edgeHit(node, side, ratio) {
    const box = node.getBoundingClientRect();
    if (!box.width || !box.height) return null;
    const x = box.left + box.width * ratio;
    const y = side === 'top' ? box.top - 1 : box.bottom + 1;
    const stack = document.elementsFromPoint(x, y) || [];
    return stack.slice(0, 3).map(el => ({
      tag: String(el.tagName || '').toLowerCase(),
      cls: classOf(el),
      id: el.id || ''
    }));
  }

  function scrollTest(row) {
    const surface = row.querySelector(':scope > .' + SURFACE_CLASS);
    const scroller = scrollParent(row);
    const read = () =>({
      row: rectOf(row),
      surface: surface ? rectOf(surface) : null,
      scrollTop: scroller ? Math.round(scroller.scrollTop) : null
    });
    const before = read();
    let after = null;
    if (scroller) {
      const original = scroller.scrollTop;
      try {
        scroller.scrollTop = original + 120;
        after = read();
      } catch (e) {
        after = null;
      } finally {
        try {
          scroller.scrollTop = original;
        } catch (e) {}
      }
    }
    return {
      scroller: scroller
        ? { cls: classOf(scroller), rect: rectOf(scroller), scrollHeight: Math.round(scroller.scrollHeight), clientHeight: Math.round(scroller.clientHeight) }
        : null,
      before,
      after,
      rowDelta: after && before.row ? Math.round((after.row.y - before.row.y) * 10) / 10 : null,
      plateDelta: after && before.surface && after.surface ? Math.round((after.surface.y - before.surface.y) * 10) / 10 : null
    };
  }

  /* 材质变量的实际解析值：下次导出可以直接核对真机上的 --ll-menu-bg / --ll-float-bg /
   * --ll-float-blur / --ll-noise，不必再从截图猜。 */
  function materialVars() {
    const body = getComputedStyle(document.body);
    const value = name => String(body.getPropertyValue(name) || '').trim();
    const noise = value('--ll-noise');
    return {
      menuBg: value('--ll-menu-bg'),
      floatBg: value('--ll-float-bg'),
      floatBlur: value('--ll-float-blur'),
      noiseLen: noise.length,
      noiseHead: noise.slice(0, 48),
      acrylic: value('--ll-acrylic'),
      glassFill: value('--ll-glass-fill')
    };
  }

  function probe() {
    const out = { at: Date.now(), state: state.last, vars: materialVars() };
    const root = listRoot();
    if (!root) {
      out.reason = 'no-root';
      return out;
    }
    const bar = root.querySelector(BAR_SELECTOR);
    out.mode = state.last && state.last.mode ? state.last.mode : null;
    out.root = nodeInfo(root);
    out.barCount = root.querySelectorAll(BAR_SELECTOR).length;
    if (!bar) {
      out.reason = 'no-bar';
      return out;
    }
    out.bar = nodeInfo(bar);
    out.chain = chainOf(bar, root);
    const stuck = bar.querySelector(BAR_STUCK_BG_SELECTOR);
    out.stuckBg = stuck ? nodeInfo(stuck) : null;
    out.text = nodeInfo(bar.querySelector(BAR_TEXT_SELECTOR));
    out.arrow = nodeInfo(bar.querySelector(BAR_ARROW_SELECTOR));
    const surface = bar.querySelector(':scope > .' + SURFACE_CLASS);
    out.surface = surface ? nodeInfo(surface) : null;
    out.edges = {
      top: [0.15, 0.5, 0.85].map(r => ({ ratio: r, hits: edgeHit(bar, 'top', r) })),
      bottom: [0.15, 0.5, 0.85].map(r => ({ ratio: r, hits: edgeHit(bar, 'bottom', r) }))
    };
    try {
      out.scroll = scrollTest(bar);
    } catch (e) {
      out.scroll = { error: String((e && e.message) || e) };
    }
    return out;
  }

  function sync() {
    state.frame = 0;
    const root = listRoot();
    if (!root) {
      dropRow();
      state.root = null;
      state.last = { rows: 0, reason: 'no-root' };
      return state.last;
    }
    if (root !== state.root) attach(root);
    const rootBox = visibleBox(root);
    if (!rootBox) {
      dropRow();
      state.last = { rows: 0, reason: 'root-hidden' };
      return state.last;
    }

    // 一、真实结构优先：QQ 的折叠条是 .pin-collapse-bar，两种状态同一个节点。
    const bars = [];
    for (const node of root.querySelectorAll(BAR_SELECTOR)) {
      if (visibleBox(node)) bars.push(node);
    }
    let found = null;
    let mode = '';
    if (bars.length > 1) {
      // 真出现两条就说明结构变了，这时候不猜是哪一条。
      dropRow();
      state.last = { rows: bars.length, reason: 'ambiguous-bar' };
      return state.last;
    }
    if (bars.length === 1) {
      found = fromBar(bars[0]);
      mode = 'selector';
    } else {
      // 二、兜底：按完整文案匹配。类名将来变了，这一路仍然能认出那一行。
      const labels = [];
      for (const node of root.querySelectorAll('*')) {
        if (node.childElementCount) continue;
        const text = normalizeLabel(node.textContent);
        if (!isLabel(text)) continue;
        // 会话行里的预览文字一律排除；折叠后的汇总行本身就是一条会话行，单独放行。
        if (node.closest('.recent-contact-item') && !isCollapsedLabel(text)) continue;
        const box = visibleBox(node);
        if (!box) continue;
        labels.push({ node, box, collapsed: isCollapsedLabel(text) });
      }
      if (labels.length !== 1) {
        dropRow();
        state.last = { rows: labels.length, reason: labels.length ? 'ambiguous' : 'missing' };
        return state.last;
      }
      const fallbackLabel = labels[0].node;
      const fallbackRow = rowFromLabel(fallbackLabel, rootBox, labels[0].collapsed === true);
      const fallbackArrow = arrowOf(fallbackRow, normalizeLabel(fallbackLabel.textContent));
      found = {
        row: fallbackRow,
        label: fallbackLabel,
        arrow: fallbackArrow ? fallbackArrow.node : null,
        ok: !!fallbackArrow,
        collapsed: labels[0].collapsed === true,
        text: normalizeLabel(fallbackLabel.textContent)
      };
      mode = 'text';
    }

    if (!found || !found.ok) {
      dropRow();
      state.last = { rows: bars.length, mode: mode || 'none', reason: found ? 'no-arrow' : 'no-bar' };
      return state.last;
    }

    const { row, label: labelEl, arrow: arrowNode, collapsed } = found;
    const rowBox = visibleBox(row);
    const labelBox = visibleBox(labelEl);
    const arrowBox = visibleBox(arrowNode);
    if (!rowBox || !labelBox || !arrowBox) {
      dropRow();
      state.last = { rows: 1, mode, reason: 'row-hidden' };
      return state.last;
    }
    const chosen = chooseRow([
      {
        rect: rowBox,
        textRect: labelBox,
        arrowRect: arrowBox,
        session: false
      }
    ]);
    if (!chosen) {
      dropRow();
      state.last = { rows: 1, mode, reason: 'row-rejected' };
      return state.last;
    }

    if (state.row !== row) {
      dropRow();
      state.row = row;
      state.label = labelEl;
      state.arrow = arrowNode;
      row.setAttribute(ROW_ATTR, '1');
      // 只在行本身撑不出定位上下文时才接管；sticky/fixed 属于 QQ 的官方定位，
      // 顶掉它就会改掉这一行停在哪、怎么跟手。
      row.removeAttribute(ANCHOR_ATTR);
      if (getComputedStyle(row).position === 'static') row.setAttribute(ANCHOR_ATTR, '1');
      labelEl.setAttribute(LABEL_ATTR, '1');
      arrowNode.classList.add(ARROW_CLASS);
    }
    ensureSurface(row);
    if (typeof window.__llSyncFoldRowInk === 'function') {
      try {
        window.__llSyncFoldRowInk();
      } catch (e) {}
    }
    state.last = {
      rows: 1,
      mode,
      kind: collapsed ? 'collapsed' : 'fold',
      expanded: row.getAttribute === undefined ? null : row.getAttribute('aria-expanded'),
      label: LABELS.includes(normalizeLabel(labelEl.textContent)) ? normalizeLabel(labelEl.textContent) : '',
      height: Math.round(rowBox.height),
      width: Math.round(rowBox.width),
      arrowTag: String(arrowNode.tagName).toLowerCase(),
      stuckBg: !!(row.querySelector && row.querySelector(BAR_STUCK_BG_SELECTOR)),
      wrapper: !!(row.closest && row.closest(BAR_WRAPPER_SELECTOR))
    };
    return state.last;
  }

  function schedule() {
    if (state.frame) return;
    state.frame = requestAnimationFrame(sync);
  }

  function ownedNode(node) {
    if (!node || node.nodeType !== 1) return false;
    return OWNED_CLASSES.some(name => node.classList.contains(name));
  }

  function onMutations(records) {
    for (const record of records) {
      // 自己插的底板/高光不触发重算，避免自激循环。
      if (record.type === 'characterData') return schedule();
      const nodes = [record.target, ...record.addedNodes, ...record.removedNodes];
      if (nodes.every(ownedNode)) continue;
      if (record.target && ownedNode(record.target)) continue;
      return schedule();
    }
  }

  function attach(root) {
    detach();
    state.root = root;
    state.observer = new MutationObserver(onMutations);
    state.observer.observe(root, { childList: true, subtree: true, characterData: true });
    state.scroller = root.querySelector('.q-scroll-view') || root;
    state.scroller.addEventListener('scroll', schedule, { passive: true });
    if (typeof ResizeObserver === 'function') {
      state.resizeObserver = new ResizeObserver(schedule);
      state.resizeObserver.observe(root);
    }
  }

  function detach() {
    state.observer?.disconnect();
    state.observer = null;
    state.resizeObserver?.disconnect();
    state.resizeObserver = null;
    state.scroller?.removeEventListener('scroll', schedule);
    state.scroller = null;
  }

  function dispose() {
    detach();
    dropRow();
    state.root = null;
    if (state.frame) cancelAnimationFrame(state.frame);
    state.frame = 0;
  }

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    // 只给离线单测用：没有 DOM 时导出纯判定函数。
    if (typeof module === 'object' && module.exports) {
      module.exports = {
      LABELS,
      COLLAPSED_LABEL,
      MAX_ROW_HEIGHT,
      MIN_ROW_WIDTH,
      chooseRow,
      chooseArrow,
      normalizeLabel,
      isLabel,
      isCollapsedLabel,
      barState
    };
    }
    return;
  }

  window.addEventListener('resize', schedule, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') schedule();
  });

  const api = {
    sync,
    schedule,
    dispose,
    LABELS,
    COLLAPSED_LABEL,
    MAX_ROW_HEIGHT,
    MIN_ROW_WIDTH,
    chooseRow,
    chooseArrow,
    isCollapsedLabel,
    barState,
    probe
  };
  const previous = window.__liuliFoldRow;
  previous?.dispose?.();
  window.__liuliFoldRow = api;

  // 主题其它模块（index.js 的取色同步）用这两个钩子读状态，不直接触碰 DOM。
  window.__llFoldRowState = () => state.last;
  // 诊断导出用：一次调用返回折叠条的真实结构、层序与一次滚动前后的位移。
  window.__llFoldRowProbe = probe;

  schedule();
  // 会话列表在 QQ 路由切换后才出现，这里只在启动阶段补几次，之后靠 MutationObserver。
  for (const delay of [60, 240, 800, 1600, 3200]) setTimeout(schedule, delay);
})();
