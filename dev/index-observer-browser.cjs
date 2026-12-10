'use strict';
// Exact production observer/message/member functions in an isolated browser.
// Integration UI effects are stubbed; this never connects to the running QQ.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(process.argv[2] || 'playwright');
const root = path.resolve(__dirname, '..');
const output = path.resolve(process.argv[4] || path.join(root, 'out/input-qa-final/observer'));
fs.mkdirSync(output, { recursive: true });
const source = fs.readFileSync(path.join(root, 'renderer/index.js'), 'utf8');
const filesDeclaration = source.slice(source.indexOf('  const FILES = ['), source.indexOf('  const STYLE_ID'));
assert(filesDeclaration.startsWith('  const FILES = ['), 'Missing renderer stylesheet inventory');
function cut(start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a);
  assert(a >= 0 && b > a, start);
  return source.slice(a, b);
}
const snippets = [
  cut('  const GLASS = [', '  async function loadText('),
  cut('  const STABLE_BODY_ATTRS = [', '  let rawThemeCss = '),
  cut('  function syncPictureRatios(', '  function applySettings('),
  cut('  function isImageOnlyContent(', '  function groupMessages('),
  cut('  function groupMessages(', '  function scheduleStick('),
  cut('  function llRecentSpeakers() {', '  /* #32.1b'),
  cut('  var llGM = ', '  var llMsgSeen = '),
  cut('  function llMsgId(el) {', '  let llEnterPeer = '),
  cut('  function installPageObserver() {', '  function installRevealTracker() {')
].join('\n');
const message = (id, name = 'name' + id) => `<div class="ml-item" id="${id}"><div class="message"><div class="message-container"><div class="avatar-span" aria-label="${name}"></div><div class="message-content__wrapper"><div class="msg-content-container"><span class="text-ellipsis">Name ${id}</span><span class="text-element">Text ${id}</span></div></div></div></div></div>`;
const fixture = `<!doctype html><style>body{color:rgb(33,34,35);--ll-on-glass-2:#8899aa}.chat-msg-area{height:300px;width:600px;overflow:auto}.message-container{height:60px}.group-member{height:300px;overflow:auto}</style><div id="app"><div class="aio"><div class="chat-msg-area"><div class="viewport-list__inner" id="message-inner">${Array.from({ length: 60 }, (_, i) => message(i + 1)).join('')}</div><div id="placeholder"></div></div></div><div class="group-member"><div class="group-member-title">Members 100<span></span></div><div class="group-member-list">${Array.from({ length: 100 }, (_, i) => `<div class="group-user" data-index="${i}"><span class="group-user__name">name${i + 1}</span>${i < 3 ? '<span class="group-member-label">staff</span>' : ''}</div>`).join('')}</div></div><div class="recent-contact"><div id="recent-inner">${Array.from({ length: 30 }, (_, i) => `<div class="recent-contact-item"><span class="text-ellipsis">Contact ${i}</span></div>`).join('')}</div></div></div>`;
(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.argv[3] ? { executablePath: process.argv[3] } : {}) });
  const report = { scope: 'Production observer regression fixture; no QQ interaction or FPS claims', cases: [] };
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setContent(fixture);
    await page.addScriptTag({ content: `(() => {
      ${filesDeclaration}
      const c = window.counts = {};
      const count = (key, n=1) => c[key]=(c[key]||0)+n;
      const reads = window.transcriptReads = [];
      let inObserver = false;
      const gcs = window.getComputedStyle;
      window.getComputedStyle = (node, ...args) => {
        count('getComputedStyle');
        if (inObserver) count('observerStyle');
        if (node.matches('.ptt-element__bottom-area-text') && new Error().stack.includes('collectMessageTranscripts'))
          reads.push(['style', node.id]);
        return gcs(node, ...args);
      };
      const getRects = Element.prototype.getClientRects;
      Element.prototype.getClientRects = function() {
        if (inObserver) count('observerRects');
        if (this.matches('.ptt-element__bottom-area-text')) reads.push(['rect', this.id]);
        return getRects.call(this);
      };
      const toggle = Element.prototype.toggleAttribute;
      Element.prototype.toggleAttribute = function(name, ...args) {
        if (name === 'data-liuli-media-only' && this.id) reads.push(['write', this.id]);
        return toggle.call(this, name, ...args);
      };
      const active = window.activeObservers = { mutation: new Set(), resize: new Set() };
      for(const [name, type] of [['MutationObserver','mutation'],['ResizeObserver','resize']]) {
        const Native = window[name];
        window[name] = class extends Native {
          constructor(callback) {
            const owned = window.trackPageObservers;
            super((...args) => {
              if (owned && type === 'mutation') inObserver = true;
              try { callback(...args); } finally { inObserver = false; }
            });
            this.owned = owned;
          }
          observe(...args) { if(this.owned) active[type].add(this);return super.observe(...args); }
          disconnect() { active[type].delete(this); return super.disconnect(); }
        };
      }
      const motion={reduced:false,play(){}};
      const llModeCfg={chatStyle:'tg',bubbleMaxWidth:100};
      let refreshInputGeometry=()=>{};
      const LL_MD_KEY='md', LL_EASE='ease';
      const llChatKey=()=> 'fixture';
      const llMsgSeen={chat:'fixture',max:60n};
      const llNorm = value => (value||'').replace(/\\s+/g,' ').trim();
      const llGroupKey=()=> 'fixture';
      const llRiseIn=()=>{}, llVisibleIn=()=>[], llHandleAdded=()=>{}, llMembersArrived=()=>{};
      const ensureHoverEntries=()=>{}, llWatchContactList=()=>{}, llApplyPinGroups=()=>{};
      const llApplySelectionGlass=()=>{}, mountSettingsEntry=()=>{}, llLayoutPass=()=>{}, keepWindowControlsVisible=()=>{}, mountInputBar=()=>{};
      const syncBubbleWidth=()=>count('syncBubbleWidth'), scheduleStick=()=>count('scheduleStick');
      const markQuoteRoots=()=>{}, llMarkdownPass=()=>count('markdown'), llAtPass=()=>{};
      window.__liuliVoiceLayout={refresh:()=>count('voiceRefresh')};
      window.LiuliQQ={messageRecord: element=>{count('messageRecord');const row=element.closest('.ml-item');return {chatType:2,peerUid:'fixture',senderUid:row?.dataset.sender||row?.id,msgTime:1000};}};
      ${snippets}
      const pictureRatios = syncPictureRatios, moveSender = moveSenderIntoBubble;
      syncPictureRatios = root => { count('syncPictureRatios'); pictureRatios(root); };
      moveSenderIntoBubble = (root, transcripts, mediaOnlyPass) => {
        count(mediaOnlyPass ? 'mediaOnlyPass' : 'moveSenderIntoBubble');
        if (!mediaOnlyPass) window.senderRoots?.push(root.id);
        moveSender(root, transcripts, mediaOnlyPass);
      };
      window.enableVoiceClassification = () => { llModeCfg.hideImageNames = true; llModeCfg.bubbleMaxWidth = 40; };
      window.compileTestTheme = compileActiveThemeCss;
      window.applyTestOverrides = applyOverrides;
      for(const [name, original] of [['repair',fixContrast],['group',groupMessages],['members',llGroupMembersPass],['motion',llMotionPass]]) {
        const wrapped = (...args) => {count(name);return original(...args);};
        if(name==='repair') fixContrast=wrapped;
        if(name==='group') groupMessages=wrapped;
        if(name==='members') llGroupMembersPass=wrapped;
        if(name==='motion') llMotionPass=wrapped;
      }
      window.resetCounts=()=>{const out={...c};for(const key of Object.keys(c))delete c[key];return out;};
      window.installObserver=()=>{window.trackPageObservers=true;try{return installPageObserver();}finally{window.trackPageObservers=false;}};
      llGM.key='fixture';
      window.installObserver();
    })()` });
    const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))));
    const take = () => page.evaluate(() => window.resetCounts());
    const testCase = async (name, action, check) => {
      await take();
      await action();
      await settle();
      const counts = await take();
      await check(counts);
      report.cases.push({ name, counts });
    };
    await settle();
    const layoutCss = fs.readFileSync(path.join(root, 'assets/layout.css'), 'utf8');
    const forwardCss = layoutCss.slice(layoutCss.indexOf('/* ── 多选底栏'), layoutCss.indexOf('/* #61：仅隐藏'));
    assert(forwardCss.includes('data-liuli-forward-visible'));
    // Independent reference for the original inline v-show fixtures (before fe4740b).
    const floatBody = 'body:not([data-liuli-input-layout="native"])';
    const activeBar = '.forward-ops:not([style*="display: none"]):not([style*="display:none"])';
    const originalForwardCss = `
      ${floatBody} .aio .chat-input-area > .msg-input:has(~ ${activeBar}),
      ${floatBody} .aio .chat-input-area > .chat-func-bar:has(~ ${activeBar}) { display: none !important; }
      ${floatBody}:has(.aio .chat-input-area > .msg-input ~ ${activeBar}) #liuli-input-overlay { display: none !important; }
      ${floatBody} .aio .chat-input-area:has(> .msg-input ~ ${activeBar}) { justify-content: center !important; padding: 10px 0 !important; }`;
    await page.addStyleTag({ content: forwardCss });
    await page.evaluate(original => {
      const reference = document.createElement('style');
      reference.id = 'forward-reference';
      reference.textContent = original;
      document.head.append(reference);
      reference.sheet.disabled = true;
      const candidate = [...document.styleSheets].find(sheet => sheet !== reference.sheet &&
        sheet.cssRules[0]?.selectorText?.includes('data-liuli-forward-visible'));
      if (!candidate) throw Error('Cannot find candidate rules');
      window.forwardParity = () => {
        const snapshot = () => [...document.querySelectorAll('.chat-input-area, .msg-input, .chat-func-bar, .forward-ops, #liuli-input-overlay, .ml-item')].map(el => {
          const css = getComputedStyle(el), r = el.getBoundingClientRect();
          return [css.display, css.justifyContent, css.padding, r.x, r.y, r.width, r.height];
        });
        const actual = snapshot();
        candidate.disabled = true;
        reference.sheet.disabled = false;
        try { return JSON.stringify(actual) === JSON.stringify(snapshot()); }
        finally { reference.sheet.disabled = true; candidate.disabled = false; }
      };
    }, originalForwardCss);
    const checkForward = async (name, setup, state) => {
      await page.evaluate(setup);
      await settle();
      assert(await page.evaluate(() => window.forwardParity()), name);
      assert.deepEqual(await page.evaluate(() => ({
        marker: document.querySelector('.chat-input-area > .forward-ops').hasAttribute('data-liuli-forward-visible'),
        editor: getComputedStyle(document.querySelector('.msg-input')).display,
        padding: getComputedStyle(document.querySelector('.chat-input-area')).padding,
      })), state, name);
      report.cases.push({ name });
    };
    await checkForward('normal input matches original rules', () => {
      document.querySelector('.aio').insertAdjacentHTML('beforeend', '<div class="chat-input-area"><div class="chat-func-bar"></div><div class="msg-input">Editor</div><div class="forward-ops" style="display:none">Actions</div></div>');
      document.body.insertAdjacentHTML('beforeend', '<div id="liuli-input-overlay">Controls</div>');
    }, { marker: false, editor: 'block', padding: '0px' });
    await checkForward('enter multi-select preserves layout', () => {
      document.querySelector('.forward-ops').style.display = '';
    }, { marker: true, editor: 'none', padding: '10px 0px' });
    await checkForward('native input ignores multi-select styling', () => {
      document.body.dataset.liuliInputLayout = 'native';
    }, { marker: true, editor: 'block', padding: '0px' });
    await checkForward('replace an active multi-select bar with a hidden bar', () => {
      delete document.body.dataset.liuliInputLayout;
      document.querySelector('.forward-ops').outerHTML = '<div class="forward-ops" style="display: none">Actions</div>';
    }, { marker: false, editor: 'block', padding: '0px' });
    await checkForward('rebuild the input area while active', () => {
      const area = document.querySelector('.chat-input-area');
      area.outerHTML = area.outerHTML.replace(' style="display: none"', '');
    }, { marker: true, editor: 'none', padding: '10px 0px' });
    await checkForward('exit multi-select restores input', () => {
      document.querySelector('.forward-ops').style.display = 'none';
    }, { marker: false, editor: 'block', padding: '0px' });
    await page.evaluate(() => {
      const native = document.querySelectorAll.bind(document);
      window.forwardQueries = 0;
      document.querySelectorAll = selector => {
        if (selector === '.aio .chat-input-area > .forward-ops') window.forwardQueries++;
        return native(selector);
      };
      document.querySelector('.chat-msg-area').insertAdjacentHTML('beforeend', '<div class="v-scrollbar-thumb"></div>');
    });
    await settle();
    await page.evaluate(() => {
      window.forwardQueries = 0;
      document.querySelector('.v-scrollbar-thumb').style.transform = 'translateY(20px)';
    });
    await settle();
    assert.equal(await page.evaluate(() => window.forwardQueries), 0, 'Scrollbar writes must not scan the input area');
    await page.evaluate(() => {
      document.querySelector('.chat-input-area').remove();
      document.getElementById('liuli-input-overlay').remove();
    });
    await settle();
    const material = await page.evaluate(() => {
      const host = document.createElement('div');
      host.className = 'group-box';
      host.innerHTML = '<div class="group-member-list"></div>';
      const query = host.querySelectorAll.bind(host);
      let queries = 0;
      host.querySelectorAll = selector => { queries++; return query(selector); };
      window.applyTestOverrides(host);
      return { queries, glass: host.style.getPropertyValue('backdrop-filter'),
        clear: host.firstElementChild.style.getPropertyValue('backdrop-filter'),
        priority: host.firstElementChild.style.getPropertyPriority('backdrop-filter') };
    });
    assert.deepEqual(material, { queries: 1, glass: 'var(--ll-glass-blur, var(--ll-material-blur))', clear: 'none', priority: 'important' });
    report.cases.push({ name: 'One material scan preserves root glass and descendant clearing', material });
    for (const selector of ['#message-inner', '#recent-inner', '.group-member-list', '#placeholder']) {
      await testCase('virtual geometry ' + selector, () => page.evaluate(selector => {
        const target=document.querySelector(selector);
        target.style.transform='translateY(20px)';target.style.height='5000px';
      }, selector), counts => assert.deepEqual(counts, {}));
    }
    await testCase('virtual presentation class', () => page.evaluate(() => document.querySelector('#message-inner').classList.add('native-scroll-active')), counts => assert.deepEqual(counts, {}));
    await testCase('actual leaf layout style stays local', () => page.evaluate(() => document.querySelector('.text-element').style.transform='translateY(2px)'), counts => {
      assert.equal(counts.repair,1);assert.equal(counts.getComputedStyle,1);assert(!counts.group&&!counts.members&&!counts.motion&&!counts.voiceRefresh);
    });
    await testCase('nongeometry color remains normalized', () => page.evaluate(() => document.querySelector('.text-element').style.color='rgb(128,128,128)'), async counts => {
      assert.equal(counts.repair,1);assert(!counts.group&&!counts.members);
      assert.equal(await page.$eval('.text-element', element => element.style.color), 'var(--ll-on-glass-2)');
    });
    await testCase('avatar scroll transform does not schedule a message/color flush', () => page.evaluate(() => {
      document.querySelector('.avatar-span').style.transform='translateY(-8px)';
    }), counts => assert.deepEqual(counts, {}));
    await testCase('message text update retains full content pass', () => page.evaluate(() => document.querySelector('.text-element').firstChild.data+=' edited'), counts => {
      assert.equal(counts.group,1);assert(counts.messageRecord<=5,'A message text update reread records outside the changed row and neighbors: '+JSON.stringify(counts));assert.equal(counts.voiceRefresh,1);assert.equal(counts.markdown,1);assert(!counts.members);assert(!counts.syncBubbleWidth);
    });
    await testCase('virtual message row identity reuse', () => page.evaluate(() => document.querySelector('.ml-item').id='1001'), counts => {
      assert.equal(counts.group,1);assert(!counts.members);
    });
    await testCase('new message grouping and sender processing before first paint', () => page.evaluate(async html => {
      const previous = document.querySelector('.ml-item:last-child');
      previous.dataset.sender='same';
      previous.querySelector('.avatar-span').setAttribute('aria-label','same');
      document.querySelector('#message-inner').insertAdjacentHTML('beforeend',html);
      document.querySelector('.ml-item:last-child').dataset.sender='same';
      await new Promise(resolve=>queueMicrotask(()=>queueMicrotask(resolve)));
      window.beforePaintCounts={...window.counts};
    }, message(61)), async counts => {
      assert.equal(counts.group,1);assert.equal(counts.moveSenderIntoBubble,2);assert(!counts.members);
      assert.equal(counts.syncPictureRatios,2);assert.equal(counts.markdown,2);
      assert(counts.messageRecord<=5,'A newly mounted row reread records outside its affected neighborhood');
      assert(!counts.syncBubbleWidth);
      const early=await page.evaluate(()=>window.beforePaintCounts);
      assert.equal(early.group,1,'Message grouping must finish before first paint');
      assert.equal(early.moveSenderIntoBubble,2,'Sender layout must finish before first paint');
      assert.equal(early.syncPictureRatios,2,'Picture sizing must finish before first paint');
      assert(!early.markdown);
      assert.deepEqual(await page.$$eval('#message-inner > .ml-item:nth-last-child(-n+2) .message-container', nodes => nodes.map(node=>node.dataset.liuliG)), ['first','last']);
    });
    await testCase('message speakers update indexed member rows', () => page.evaluate(() => document.querySelector('.ml-item:last-child .avatar-span').setAttribute('aria-label','name100')), async counts => {
      assert.equal(counts.group,1);assert(!counts.members);
      assert.equal(await page.$eval('.group-user:last-child', row=>row.dataset.liuliActive),'hot');
      assert.equal(await page.$eval('.group-user:nth-child(61)', row=>row.dataset.liuliActive||''),'');
    });
    await testCase('recent contact content avoids member scan', () => page.evaluate(() => document.querySelector('#recent-inner .text-ellipsis').firstChild.data+=' changed'), counts => assert(!counts.group&&!counts.members));
    await testCase('native message colors wait for scroll idle while layout remains immediate', () => page.evaluate(() => {
      document.querySelector('.chat-msg-area').dispatchEvent(new WheelEvent('wheel',{bubbles:true,deltaY:280}));
      const leaf=document.querySelector('.text-element');leaf.style.color='rgb(247,76,48)';leaf.firstChild.data+=' scroll edit';
    }), async counts => {
      assert.equal(counts.group,1);assert.equal(counts.getComputedStyle||0,0);
      assert.equal(await page.$eval('.text-element',node=>node.style.color),'rgb(247, 76, 48)');
      await page.waitForTimeout(230);
      assert.equal(await page.$eval('.text-element',node=>node.style.color),'var(--ll-danger)');
      await take();
    });
    await testCase('appending a message child preserves mapped siblings without rereading them', () => page.evaluate(() => {
      document.querySelector('.text-element').parentElement.insertAdjacentHTML('beforeend','<span class="new-native-leaf" style="color:rgb(128,128,128)">new sibling</span>');
    }), async counts => {
      assert.equal(await page.$eval('.text-element',node=>node.style.color),'var(--ll-danger)');
      assert.equal(await page.$eval('.new-native-leaf',node=>node.style.color),'var(--ll-on-glass-2)');
      assert((counts.getComputedStyle||0)<=2,'Existing mapped sibling colors were reread');
    });
    await testCase('removing the last child maps a newly eligible parent leaf', () => page.evaluate(async () => {
      const parent=document.createElement('span');parent.className='removed-only-parent';
      parent.style.color='rgb(247,76,48)';parent.append('remaining text',document.createElement('i'));
      document.querySelector('.text-element').parentElement.append(parent);
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      window.resetCounts();parent.lastChild.remove();
    }), async counts => {
      assert.equal(await page.$eval('.removed-only-parent',node=>node.style.color),'var(--ll-danger)');
      assert.equal(counts.getComputedStyle,1);
    });
    await testCase('removing a recent contact child flushes a newly eligible leaf without message work', () => page.evaluate(async () => {
      const parent=document.createElement('span');parent.className='contact-removed-only';
      parent.style.color='rgb(247,76,48)';parent.append('remaining contact',document.createElement('i'));
      document.querySelector('#recent-inner .recent-contact-item').append(parent);
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      window.resetCounts();parent.lastChild.remove();
    }), async counts => {
      assert.equal(await page.$eval('.contact-removed-only',node=>node.style.color),'var(--ll-danger)');
      assert.equal(counts.getComputedStyle,1);assert(!counts.group&&!counts.members);
    });
    await testCase('member row identity reuse retains full member pass', () => page.evaluate(() => document.querySelector('.group-user:last-child').setAttribute('data-index','100')), counts => {
      assert.equal(counts.members,1);assert(!counts.group);
    });
    await testCase('member text refreshes index', () => page.evaluate(() => document.querySelector('.group-user:last-child .group-user__name').firstChild.data='different'), async counts => {
      assert.equal(counts.members,1);assert.equal(await page.$eval('.group-user:last-child',row=>row.dataset.liuliActive||''),'');
    });
    await testCase('markdown storage settings retain message refresh', () => page.evaluate(() => window.dispatchEvent(new StorageEvent('storage',{key:'md',newValue:'changed'}))), counts => {
      assert.equal(counts.group,1);assert.equal(counts.markdown,1);assert(!counts.members);
    });
    await testCase('scope refresh retains colors and member rebuild', () => page.evaluate(() => window.dispatchEvent(new Event('liuli-scope'))), counts => {
      assert.equal(counts.repair,1);assert.equal(counts.group,1);assert.equal(counts.members,1);
    });
    await testCase('scroll time glyphs are excluded', () => page.evaluate(() => {
      const pill=document.createElement('div');pill.id='liuli-scroll-time';pill.innerHTML='<span>12:00</span>';
      document.body.append(pill);pill.firstChild.textContent='12:01';
    }), counts => assert.deepEqual(counts,{}));
    await testCase('dispose cancels queued work and removes observers/listeners', () => page.evaluate(() => {
      window.oldObserver=window.__liuliPageObserver;
      window.oldObserver.refresh();window.oldObserver.dispose();
      document.querySelector('.text-element').firstChild.data+=' ignored';
      window.dispatchEvent(new Event('resize'));window.dispatchEvent(new Event('liuli-scope'));
      window.dispatchEvent(new StorageEvent('storage',{key:'md',newValue:'ignored'}));
    }), async counts => {
      assert.deepEqual(counts,{});
      assert.deepEqual(await page.evaluate(()=>({mutation:activeObservers.mutation.size,resize:activeObservers.resize.size,api:!!window.__liuliPageObserver})),{mutation:0,resize:0,api:false});
    });
    await page.evaluate(() => { window.installObserver();window.installObserver();window.oldObserver.dispose(); });
    await settle();
    await testCase('reinstall has one observer and one content pass', () => page.evaluate(() => document.querySelector('.text-element').firstChild.data+=' once'), async counts => {
      assert.equal(counts.group,1);assert(!counts.members);
      assert.deepEqual(await page.evaluate(()=>({mutation:activeObservers.mutation.size,resize:activeObservers.resize.size})),{mutation:1,resize:1});
    });
    await page.addStyleTag({ content: '.test-hide-transcript { visibility: hidden; }' });
    await testCase('one frame processes only the new or re-dirtied rows in each mutation delivery', () => page.evaluate(async () => {
      window.enableVoiceClassification();
      window.senderRoots = [];
      window.transcriptReads.length = 0;
      const list = document.querySelector('#message-inner');
      const row = (id, content, classes = '') => `<div class="ml-item" id="${id}"><div class="message"><div class="message-container" id="${id}-container">
        <div class="user-name">Sender</div><div class="message-content__wrapper"><div class="msg-content-container ${classes}">
        <div class="message-content">${content}</div></div></div></div></div></div>`;
      const voice = (id, text) => `<div class="ptt-message__inner"><div class="ptt-element">
        <span class="ptt-element__bottom-area-text" id="${id}">${text}</span></div></div>`;
      window.testVoiceRow = (id, text) => row(id, voice(id + '-transcript', text), 'ptt-message__container');
      const checkpoint = () => new Promise(resolve => queueMicrotask(resolve));
      list.insertAdjacentHTML('beforeend', row('wave-text', '<span class="text-element">text</span>'));
      await checkpoint();
      list.insertAdjacentHTML('beforeend', row('wave-image', '<span class="pic-element" style="width:300px;height:200px"></span>'));
      await checkpoint();
      list.insertAdjacentHTML('beforeend', row('wave-card', '<div class="ark-view-message">card</div>') + testVoiceRow('wave-empty-voice', ' '));
      await checkpoint();
      document.querySelector('#wave-text .text-element').firstChild.data = 'edited';
      await checkpoint();
      window.waveBeforeFrame = {
        rows: [...senderRoots],
        ratio: document.querySelector('#wave-image .pic-element').style.getPropertyValue('--ll-picture-ratio'),
        sender: !!document.querySelector('#wave-text .msg-content-container > .user-name'),
        grouped: document.querySelector('#wave-text-container').dataset.liuliG,
        reads: transcriptReads.filter(([type]) => type !== 'write')
      };
    }), async counts => {
      const rows = ['wave-text', 'wave-image', 'wave-card', 'wave-empty-voice', 'wave-text'];
      assert.deepEqual(await page.evaluate(() => waveBeforeFrame), { rows, ratio: '1.5', sender: true, grouped: 'single', reads: [] });
      assert.deepEqual(await page.evaluate(() => senderRoots), rows);
      assert.equal(counts.group, 4);
      assert.equal(counts.mediaOnlyPass, undefined);
      assert.equal(counts.observerStyle, undefined);
      assert.equal(counts.observerRects, undefined);
    });
    await testCase('voice transcript visibility reads come before all frame corrections', () => page.evaluate(async () => {
      const list = document.querySelector('#message-inner');
      list.insertAdjacentHTML('beforeend', testVoiceRow('voice-one', 'Transcription one') + testVoiceRow('voice-two', 'Transcription two'));
      document.querySelector('#voice-two-transcript').parentElement.hidden = true;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      window.initialMedia = ['voice-one', 'voice-two'].map(id => document.querySelector('#' + id + '-container').hasAttribute('data-liuli-media-only'));
      transcriptReads.length = 0;
      document.querySelector('#voice-one-transcript').parentElement.classList.add('test-hide-transcript');
      await new Promise(resolve => queueMicrotask(resolve));
      document.querySelector('#voice-two-transcript').parentElement.hidden = false;
      await new Promise(resolve => queueMicrotask(resolve));
      window.voiceMicrotaskReads = [...transcriptReads];
    }), async counts => {
      assert.deepEqual(await page.evaluate(() => initialMedia), [false, true]);
      assert.deepEqual(await page.evaluate(() => voiceMicrotaskReads), []);
      assert.deepEqual(await page.evaluate(() => transcriptReads), [
        ['style', 'voice-one-transcript'], ['style', 'voice-two-transcript'], ['rect', 'voice-two-transcript'],
        ['write', 'voice-one-container'], ['write', 'voice-two-container']
      ]);
      assert.equal(counts.observerStyle, undefined);
      assert.equal(counts.observerRects, undefined);
    });
    await testCase('emptying a transcript clears its classification without measuring it', () => page.evaluate(() => {
      transcriptReads.length = 0;
      document.querySelector('#voice-two-transcript').textContent = ' ';
    }), async () => {
      assert.deepEqual(await page.evaluate(() => transcriptReads), [['write', 'voice-two-container']]);
      assert.equal(await page.locator('#voice-two-container').getAttribute('data-liuli-media-only'), '');
    });
    for (const display of ['none', '']) {
      await testCase('inline transcript ancestor display ' + (display || 'restored'), () => page.evaluate(display => {
        const text = document.querySelector('#voice-one-transcript');
        text.parentElement.classList.remove('test-hide-transcript');
        transcriptReads.length = 0;
        text.closest('.message-content__wrapper').style.display = display;
      }, display), async counts => {
        assert.equal(counts.observerStyle, undefined);
        assert.equal(counts.observerRects, undefined);
        assert.equal(await page.locator('#voice-one-container').getAttribute('data-liuli-media-only'), display ? '' : null);
        assert.deepEqual(await page.evaluate(() => transcriptReads.filter(([type]) => type !== 'write')), [
          ['style', 'voice-one-transcript'], ['rect', 'voice-one-transcript']
        ]);
      });
    }
    await page.addStyleTag({ content: layoutCss });
    await testCase('contact pane transparency stays on direct div children of the contact layout', () => page.evaluate(() => {
      document.body.insertAdjacentHTML('beforeend', '<div class="contact-layout"><div class="contact-layout__right-area"><div id="contact-pane" style="background:red"><div id="contact-detail" style="background:red"></div></div><section id="contact-section" style="background:red"></section></div></div>');
    }), async () => {
      const background = id => page.locator('#' + id).evaluate(el => getComputedStyle(el).backgroundColor);
      assert.equal(await background('contact-pane'), 'rgba(0, 0, 0, 0)');
      assert.equal(await background('contact-detail'), 'rgb(255, 0, 0)');
      assert.equal(await background('contact-section'), 'rgb(255, 0, 0)');
      await page.locator('#contact-pane').evaluate(pane => { pane.className = 'native-contact'; });
      await settle();
      assert.equal(await background('contact-pane'), 'rgba(0, 0, 0, 0)');
      await page.evaluate(() => document.querySelector('.contact-layout').classList.remove('contact-layout'));
      await settle();
      assert.equal(await page.locator('#contact-pane').getAttribute('class'), 'native-contact');
      assert.equal(await background('contact-pane'), 'rgb(255, 0, 0)');
    });
    const bubbles = fs.readFileSync(path.join(root, 'assets/bubbles.css'), 'utf8');
    const scopedModes = await page.evaluate(css => {
      const host = document.createElement('div');
      host.className = 'message-container';
      host.dataset.liuliG = 'single';
      host.innerHTML = '<div class="native-test-bubble msg-content-container container--self" data-liuli-name-only-content><div class="user-name" data-liuli-name-before>name</div><div class="message-content">text</div></div>';
      document.body.append(host);
      const bubble = host.firstElementChild;
      bubble.style.rowGap = '6px';
      const native = document.createElement('style');
      native.textContent = '.native-test-bubble::before { content: "native"; }';
      const theme = document.createElement('style');
      document.head.append(native, theme);
      const sample = () => {
        const tail = getComputedStyle(bubble, '::before');
        return { rowGap: getComputedStyle(bubble).rowGap, tail: tail.content, mask: tail.maskImage !== 'none' };
      };
      return [['tg', 'outside', 'bottom'], ['tg', 'outside', 'top'],
        ['tim', 'inside', 'bottom'], ['tim', 'outside', 'bottom'], ['classic', 'outside', 'bottom']].map(([mode, sender, avatar]) => {
        Object.assign(document.body.dataset, { liuliChatStyle: mode, liuliTimSenderPosition: sender, liuliAvatarPosition: avatar });
        theme.textContent = css;
        const raw = sample();
        const compiled = compileTestTheme(css);
        theme.textContent = compiled;
        return { raw, compiled: sample(), nameRule: compiled.split('\n').find(line => line.includes('[data-liuli-name-only-content]')),
          tgTailRules: compiled.includes('M10 0V17H1Q0'), timNativeRule: compiled.includes('.msg-content-container:not(#ll)::before { content: none !important; display: none !important; }') };
      });
    }, bubbles);
    for (const [i, mode] of scopedModes.entries()) {
      assert.deepEqual(mode.compiled, mode.raw);
      assert.equal(mode.compiled.rowGap, ['0px', '0px', '0px', '2px', '6px'][i]);
      assert.equal(mode.compiled.tail, i < 2 ? '""' : i < 4 ? 'none' : '"native"');
      assert.equal(mode.compiled.mask, i < 2);
      assert.equal(mode.tgTailRules, i < 2);
      assert.equal(mode.timNativeRule, i === 2 || i === 3);
      assert.equal(mode.nameRule, i < 3 ? '.message-container .msg-content-container[data-liuli-name-only-content] { row-gap: 0px !important; }' : undefined);
    }
    report.cases.push({ name: 'Compiled TG, TIM, and classic rules preserve row gaps and native/theme tails' });
    assert.deepEqual(errors,[]);
    const early = await browser.newPage();
    await early.setContent('<div class="chat-msg-area"><div class="pic-element" style="width:300px;height:200px"></div></div>');
    const ratioSource = cut('  function syncPictureRatios(', '\n  }') + '\n  }';
    await early.addScriptTag({ content: `(()=>{const llModeCfg = { bubbleMaxWidth: 40 };${ratioSource}
      Element.prototype.getBoundingClientRect = () => { throw Error('Unexpected geometry read'); };
      syncPictureRatios(document.querySelector('.chat-msg-area'));
    })();` });
    assert.equal(await early.locator('.pic-element').evaluate(el => el.style.getPropertyValue('--ll-picture-ratio')), '1.5');
    report.cases.push({ name: 'New picture ratio needs no geometry reads' });
    await early.close();
    // Keep one editing chat active while an unrelated host mounts a forward panel.
    await page.evaluate(() => {
      document.querySelector('.aio').insertAdjacentHTML('beforeend',
        '<div class="chat-input-area"><div class="msg-input">Editor</div><div class="forward-ops" style="display:none">Actions</div></div>');
      document.body.insertAdjacentHTML('beforeend', '<div id="liuli-input-overlay">Controls</div>');
    });
    // A mounted bar may be hidden by native CSS even without an inline display value.
    await page.addStyleTag({ content: '.input-test-hidden .forward-ops { display: none; } .forward-ops.input-test-zero { height: 0; overflow: hidden; }' });
    const editorArea = page.locator('.aio .chat-input-area').first();
    await editorArea.evaluate(area => {
      area.classList.add('input-test-hidden');
      area.querySelector('.forward-ops').style.removeProperty('display');
    });
    for (const [state, expected] of [['stylesheet-hidden', false], ['visible', true], ['zero-height', false]]) {
      if (state === 'visible') await editorArea.evaluate(area => area.classList.remove('input-test-hidden'));
      if (state === 'zero-height') await editorArea.locator('.forward-ops').evaluate(bar => bar.classList.add('input-test-zero'));
      await settle();
      const marked = await editorArea.evaluate(area => [area.querySelector('.forward-ops'), area, document.body]
        .map(node => node.hasAttribute('data-liuli-forward-visible')));
      assert.deepEqual(marked, [expected, expected, expected], state);
      report.cases.push({ name: 'Forward panel with direct editor: ' + state, marked });
    }
    const forwardStates = [];
    for (const markup of [
      '<div class="forward-ops">Actions</div>',
      '<div><div class="msg-input">Nested editor</div></div><div class="forward-ops">Actions</div>'
    ]) {
      await page.evaluate(markup => {
        document.getElementById('other-input')?.remove();
        const other = document.createElement('div');
        other.id = 'other-input';
        other.className = 'chat-input-area';
        other.innerHTML = markup;
        document.querySelector('.aio').append(other);
      }, markup);
      await settle();
      forwardStates.push(await page.evaluate(() => {
        const other = document.getElementById('other-input');
        const marked = el => el.hasAttribute('data-liuli-forward-visible');
        return { bar: marked(other.querySelector('.forward-ops')), host: marked(other), body: marked(document.body),
          editorVisible: !!document.querySelector('.msg-input').getClientRects().length,
          overlayVisible: !!document.getElementById('liuli-input-overlay').getClientRects().length };
      }));
    }
    report.cases.push({ name: 'Unrelated forward hosts with no direct editor', forwardStates });
    for (const state of forwardStates) assert.deepEqual(state,
      { bar: false, host: false, body: false, editorVisible: true, overlayVisible: true },
      'An unrelated forward host must not hide controls in the editing chat');
    report.passed=true;
  } catch(error) {report.error=error.stack;process.exitCode=1;}
  finally {await browser.close();fs.writeFileSync(path.join(output,'observer-regressions.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));}
})();
