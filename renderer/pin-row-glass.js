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

    const labelEl = labels[0].node;
    const row = rowFromLabel(labelEl, rootBox, labels[0].collapsed === true);
    const rowBox = visibleBox(row);
    if (!rowBox) {
      dropRow();
      state.last = { rows: 1, reason: 'row-hidden' };
      return state.last;
    }
    const arrow = arrowOf(row, normalizeLabel(labelEl.textContent));
    const collapsed = labels[0].collapsed === true;
    const chosen = chooseRow([
      {
        rect: rowBox,
        textRect: labels[0].box,
        arrowRect: arrow ? arrow.rect : null,
        // 折叠后的汇总行按会话行渲染，不能因此被「会话行」这一条排除。
        session: !!row.closest('.recent-contact-item') && !collapsed
      }
    ]);
    if (!chosen) {
      dropRow();
      state.last = { rows: 1, reason: arrow ? 'row-rejected' : 'no-arrow' };
      return state.last;
    }

    if (state.row !== row) {
      dropRow();
      state.row = row;
      state.label = labelEl;
      state.arrow = arrow.node;
      row.setAttribute(ROW_ATTR, '1');
      // 只在行本身撑不出定位上下文时才接管；sticky/fixed 属于 QQ 的官方定位，
      // 顶掉它就会改掉这一行停在哪、怎么跟手。
      row.removeAttribute(ANCHOR_ATTR);
      if (getComputedStyle(row).position === 'static') row.setAttribute(ANCHOR_ATTR, '1');
      labelEl.setAttribute(LABEL_ATTR, '1');
      arrow.node.classList.add(ARROW_CLASS);
    }
    ensureSurface(row);
    if (typeof window.__llSyncFoldRowInk === 'function') {
      try {
        window.__llSyncFoldRowInk();
      } catch (e) {}
    }
    state.last = {
      rows: 1,
      kind: collapsed ? 'collapsed' : 'fold',
      label: LABELS.includes(normalizeLabel(labelEl.textContent)) ? normalizeLabel(labelEl.textContent) : '',
      height: Math.round(rowBox.height),
      width: Math.round(rowBox.width),
      arrowTag: String(arrow.node.tagName).toLowerCase()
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
      isCollapsedLabel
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
    isCollapsedLabel
  };
  const previous = window.__liuliFoldRow;
  previous?.dispose?.();
  window.__liuliFoldRow = api;

  // 主题其它模块（index.js 的取色同步）用这两个钩子读状态，不直接触碰 DOM。
  window.__llFoldRowState = () => state.last;

  schedule();
  // 会话列表在 QQ 路由切换后才出现，这里只在启动阶段补几次，之后靠 MutationObserver。
  for (const delay of [60, 240, 800, 1600, 3200]) setTimeout(schedule, delay);
})();
