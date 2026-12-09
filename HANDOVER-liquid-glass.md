# 交接：液态玻璃工作线（2026-12-08）

> 这份文档只覆盖「液态玻璃 / 选中会话玻璃药丸」这条线，写给新会话直接接手。
> 主题整体架构、部署、设置面板见 `HANDOVER.md`；上游同步与历史差异见 `PORTING-NOTES.md`。
> **所有改动都还没提交**（7 个已改文件 + 4 个新增文件），版本已升到 `1.3.5+snowlora.20` 并部署、QQ 已重启验证。

## 0. 一句话现状

折射光学模型（位移贴图 / depthEffect）早已和参考库一致；上轮补齐了**高光分布、滤镜顺序、内外阴影**三处语义并新增**选中会话的弹簧玻璃药丸**；本轮解决了**掉帧**（根因是色散的 3 通道滤镜链，真机滚动 76.5 → 138.2fps）并把药丸从「有色遮罩」改成**有色玻璃（tinted glass）**。剩下的是连续曲率圆角、自适应亮度等，以及一个硬限制：面板内的子元素拿不到壁纸做折射。
**2026-12-09 补测**：点击切会话那一刻的卡顿**与药丸无关**——药丸空闲时就是满帧
（4.21ms / 0.2% 掉帧），长帧来自 QQ 重建聊天区 + 主题重跑整段消息的样式/布局
（单帧 100–260ms）；一版把弹簧挪到合成器的改法量过没有改善，已回退，见 §2.7。

## 1. 环境与路径

| 项 | 值 |
| --- | --- |
| 仓库 | `C:\Users\czy233\Documents\qqnt-liuli-theme`（fork of `LilycleHeart/qqnt-liuli-theme`，只 fetch 不 push） |
| 部署目录 | `C:\Users\czy233\AppData\Local\SnowLora\assets\qqnt-liuli-theme` |
| 加载器 | `C:\Users\czy233\AppData\Local\SnowLora\snowlora.exe`（规则 `snowlora.json` → `./assets/qqnt-liuli-theme/load.js`） |
| QQ | `C:\Program Files\Tencent\QQNT\QQ.exe`，版本目录 `versions\9.9.36-53644` |
| Playwright | `C:\Users\czy233\AppData\Roaming\npm\node_modules\playwright` |
| Chrome | `C:\Program Files\Google\Chrome\Application\chrome.exe` |
| Python(PIL) | `C:\Users\czy233\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe` |
| 置前 QQ | 仓库 `.probe\raise.ps1`（不最大化） |
| 整屏截图 | `C:\Users\czy233\Documents\liquid-glass-lab\real\screen-cap.ps1 <输出路径>` |
| 点击 | 仓库 `.probe\click.ps1 X Y`（**慎用**，见 §5） |

## 2. 本轮已完成（未提交）

### 2.1 第 1 轮：高光按轮廓法线重算 + 内外阴影对齐参考库

- 旧实现用 `conic-gradient` 按「绕中心的角度」分布，竖长侧栏上退化成「只有左上角一道光」。
- 新实现（`renderer/liquid-glass.js` 的 `buildHighlightMap` / `obtainHighlightMap`）逐像素复刻 `DefaultHighlightShaderString`：`intensity = pow(|dot(gradSd, (cos angle, sin angle))|, falloff)`，只画轮廓内侧 `ringWidth`（1px）环带并烘进贴图 alpha；CSS 里 `opacity: 0.5` + `plus-lighter`。
- 结果与参考库一致：四条直边 ≈0.707、左上与右下角 1.0、右上与左下角 0。`dev/liquid-glass-browser.cjs` 实测 180 / 251 / 29；`falloff=2` 时 127 / 249 / 5。
- 新增设置项 `glassFalloff`（默认 1，0.1–8，滑条「高光集中度」），经 `llApplyGlass()` 传 `highlightFalloff`。
- 阴影：`.liuli-glass-depth` = `InnerShadow.Default`（`inset 0 24px 48px rgba(0,0,0,0.15)`，顶部内侧暗带）；`.liuli-glass-lens` = `Shadow.Default`（`0 4px 48px rgba(0,0,0,0.1)`）。旧的「顶部亮线 + 底部暗线 + 均匀压暗」和偏重外投影（α0.38/0.22）已去掉。
- 自创的表面柔光层 `.liuli-glass-sheen` 已按参考库移除（参考库的玻璃面是干净的）。

### 2.2 第 2 轮：滤镜顺序改成 色滤镜 ⇒ 模糊 ⇒ 折射

- 参考库文档写死 `color filter ⇒ blur ⇒ lens`；我们原来把 `url(#lens)` 放最前。
- 现在 `index.js` 把 `--ll-glass-blur` / `--ll-glass-popup-blur` 写成 `saturate(...) blur(...)`，`applyElement()` 把 `url(#lens)` 拼在最后（`composed = base + ' url(#' + f.id + ')'`）。实测串：`saturate(1.6) blur(4.7px) url("#liuli-glass-1")`。
- 早年的「必须先折射后模糊」结论来自 18px 材质模糊（lab2/run5）；玻璃实际只吃 `max(2, blur×0.26)` ≈ 4.7px，前提不成立。注释与文档已同步改。

### 2.3 选中会话的液态玻璃药丸（新增）

- 文件：`renderer/selection-glass.js`（新）、`assets/selection-glass.css`（新）；`resources.cjs` 的 `SCRIPTS` 已注册，`index.js` 的 `FILES` 已加样式，`llApplySelectionGlass()` 在 `llApplyGlass()` 之后和会话列表重建处调用。
- 挂在 `.recent-contact` 上（和置顶底板同层 `z-index: 0`，在会话行下面），**不往 `.viewport-list__inner` 里塞节点**（虚拟列表的 Vue 子节点不能碰）；药丸必须排在 `.liuli-pin-surface` 之后，否则会被底板盖住。
- 弹簧：`RESPONSE = 0.42`、`DAMPING = 0.6`（约 9% 过冲）；移动中 `scaleY = 1 + min(0.42, |v|/2600)`、`scaleX = 1 - min(0.05, |v|/9000)`。实测跨 3 行（192px）过冲 17.9px 后收敛。
- 材质：半透明品牌色渐变填充 + 顶部内阴影（`inset 0 12px 24px rgba(0,0,0,0.1)`）+ 外投影（`0 4px 24px rgba(0,0,0,0.14)`）+ 法线高光边（`LiuliGlass.highlightFor(w, h, radii)`，用完 `release()`）。
- `body[data-liuli-sel-glass='1']` 时关掉行自身的选中底色 / 3px 左指示条 / 卡片投影；文字颜色仍走 layout.css 的 `--ll-on-primary-container`。
- 滚动时**零** `getBoundingClientRect`：位置 = 测量时的行位置 − `scrollTop` 差值；只有选中变化或滚动停稳（`SCROLL_SETTLE = 160ms`）才重量。测试实测纯滚动帧 0 次、停稳后 3 次。
- 置顶组收起（`data-liuli-pin-collapsed='1'` 且行带 `data-liuli-pin`）或定位中（`data-liuli-pin-seeking`）时药丸隐藏；折叠/展开后 320ms 补量一次几何。
- 开关：跟着 `liquidGlass` 总开关走，没有单独设置项。

### 2.4 第 3 轮：掉帧根因 + 药丸改有色玻璃

**掉帧根因（真机实测，240Hz 屏）**：会话列表面板 `.recent-contact`（248×682）的
`backdrop-filter` 里挂着 SVG 滤镜 url(#…)，而面板内部就是滚动容器——每一帧滚动都会让
整条滤镜链在 372×1023 设备像素上重跑一遍。**色散（chromaticAberration）把这条链从 2 个
图元（feImage + feDisplacementMap）变成 9 个**（feImage + 3×feColorMatrix +
3×feDisplacementMap + 2×feBlend，等于三张全尺寸中间面），这一项就吃掉一半帧率。

同一会话交替测量（每次 25 档滚轮 × 上下各 2 趟，各 3 轮，合并 1178 / 2119 个滚动帧）：

| 配置 | 平均帧间隔 | fps | p50 | p95 | 按时帧(≤1 vsync) | >4 vsync |
| --- | --- | --- | --- | --- | --- | --- |
| 色散 0.4（旧默认+旧存档） | 13.07ms | 76.5 | 12.4 | 25.0 | 2.5% | 18.3% |
| 色散 0（新默认） | 7.23ms | 138.2 | 4.2 | 16.7 | 56.6% | 2.9% |
| 玻璃整个关掉（天花板） | 5.99ms | 166.8 | 4.2 | 12.5 | 68.9% | 1.2% |

改法：`DEFAULT_SETTINGS.glassDispersion` 0.55 → 0，并加一次性迁移
`llGlassDispersionOff`（照 `llFullNamesMigrated` 的写法，只做一次，之后用户自己拉的值保留）。
色散代码路径、滑条、按通道近似都留着，用户想开随时能开（滑条 hint 已写明「很吃性能」）。

**药丸改有色玻璃**：`assets/selection-glass.css` 不再用 34%→20% 的品牌色渐变遮罩，改成
Apple Liquid Glass 的四层——tint（品牌色 16% 加进材料）+ vibrancy（`saturate(1.5)`，即参考库
`ColorFilter` 的 vibrancy ×1.5）+ 面层柔光（只提亮的 12% 白）+ 法线高光边 + 内外阴影。
透镜（lensing）这一项仍然拿不到，原因见 §5 的 backdrop root 限制。

同一块细节壁纸 + 同一块亚克力面板上量（无药丸基线 vs 旧遮罩 vs 新玻璃）：

| 材质 | 亮度偏移 dL | 背板局部对比保留 | 色彩推力 dS |
| --- | --- | --- | --- |
| 旧：品牌色渐变遮罩 | +0.013 | 0.709 | +0.291 |
| 新：tint 16% + saturate(1.5) | −0.000 | 0.732 | +0.181 |

也就是：不再把背板整体提亮（dL 归零），背板细节多留 3%，色彩只花六成，剩下的靠
vibrancy 把透上来的颜色拉鲜。药丸那层 `saturate` 的滚动开销量不出来（有无药丸交替各 3 轮：
7.15ms vs 6.59ms，在 ±10% 的噪声里）。

### 2.5 第 4 轮：点击会话切换的卡顿（未完成，卡在验证方式）

用户补充：卡顿主要发生在**点击会话切换对话的那一刻**，不是滚动。本轮按点击重新测。

**真机点击测量**（窗口内注入探针，点击已读会话，mousedown 打点，按累计帧时间切窗）：

| 场景 | 点击前 400ms | 0–100ms | 100–300ms | 300–600ms | 600–1200ms |
| --- | --- | --- | --- | --- | --- |
| 首次（切到同组另一个群） | 4.2ms | 均 9.5 / 峰 29.2 | 4.2 | 4.2 | 4.2 |
| 重测 S1b（切到 1:1） | 4.3ms | 均 23.9 / 峰 71 | 均 110 / 峰 125 | 5.6 | 4.2 |
| 关掉药丸（S2） | 4.3ms | 均 112 / 峰 221 | 均 175 | 均 127 | 31.6 |
| 关掉玻璃引擎（S3） | 5.1ms | 均 92 / 峰 171 | 均 121 | 均 92 | 4.7 |

- 掉帧确实集中在点击后毫秒级的一小段（30–75ms 到 100–200ms 不等），之后立刻回到 4.2ms。
- **但关掉玻璃引擎后卡顿并没有消失**（S3 仍然 92/121/92ms），关掉药丸也没变好（S2 更差）。
  三次测量的差异主要跟「点开了哪个会话」相关（群聊/单聊、历史长度、图片），
  即 **QQ 自己的聊天区切换占了主要部分**，主题的玻璃/药丸不是主导项。
- 结论：点击切换这一项的归因**证据不足**，需要「固定同一对会话来回切 + 各 5 次取中位数」
  才能把 QQ 自身开销和主题开销分开。本轮时间不够，没做完。

**玻璃滤镜重建的真实成本（独立 Chromium 沙箱，dpr 1.5，三块面板 248×682 / 180×622 / 52×682）**：

| 操作 | 耗时 |
| --- | --- |
| 冷启动 apply（建 3 张位移贴图 + 3 张高光贴图 + 3 个 SVG filter） | 1055–1298ms |
| 同参数再 apply（no-op） | 7ms |
| 改一个参数（strength 40→41，触发三块全部重建） | 501ms |
| 位移贴图：只遍历环带条带 vs 全量遍历（输出 sha256 完全一致） | 501 → 433ms（-13%） |

也就是：**重建的瓶颈不在那个逐像素 JS 循环**（把它优化成只算环带、输出逐像素一致，
只快 13%），而在样式/布局重算与三块玻璃面的光栅化。所以「把重建挪到 idle」比
「把循环写快」有意义得多；但那一改需要重启 QQ 才能验证，本轮没做。

### 2.6 第 5 轮：选中态实色底 + 药丸停错行（用户报的两个 bug）

**实色块不是 QQ 原生高亮，是主题自己画的**：`lists.css` 把选中底画在行的 `::before` 上
（primaryContainer 底板 + 3px 左指示条，另有一条 `:hover` 渐变底板），而
`assets/selection-glass.css` 只清行自身的 `background / background-image / box-shadow`
—— 伪元素没碰，所以「药丸接管选中底」从第一版起只清了一半。

更隐蔽的一层：`pin-groups.css` 给置顶行另写了一条
`[data-liuli-pin].recent-contact-item--selected:not(#ll):not(#ll):not(#ll)::before`
把伪元素重新打开（`content:""` + `display:block`，都带 `!important`），权重 (3,4,1)，
**比只写两个 `:not(#ll)` 的清场规则高**，所以置顶行永远清不掉——用户截图里那块实色底
就在置顶分组里。
现在 `selection-glass.css` 用四个 `:not(#ll)`（(4,4,1)）压过它，并且 `content:none` +
`display:none` + `background:none`，选中态只剩药丸。

**药丸停错行不是量错，是调度被卡死**：`scheduleSync()` 里 `if (syncFrame) return` 靠 rAF
回调把 `syncFrame` 清 0；窗口隐藏/被遮挡时那次 rAF 可能永远不来，`syncFrame` 就一直非零，
之后所有同步都被挡掉 → 药丸冻结在上一次量的行上。真机证据：选中行在 root 内 y=336、
药丸 `geom.top=144`（差 3 行）；手动调一次 `apply()` 后 `geom.top` 立刻变成真实行。
修法：`document.visibilityState === 'hidden'` 时直接同步跑并取消挂着的帧，另外给
400ms 看门狗——排出去的帧没回来就重排一帧，`syncFrame` 不会永久卡住。

**验收（真机，240Hz 屏）**：

| 分组 | 选中行 `::before` | 行自身 background | 药丸 rect vs 行 rect |
| --- | --- | --- | --- |
| 置顶（`data-liuli-pin`） | content:none / display:none / 透明 | transparent / shadow none | 228×64，same:true |
| 普通 | content:none / display:none / 透明 | transparent / shadow none | 228×64，same:true |

普通行那组：该列表里当前可见的普通行**全是未读**，为避免把用户消息标记已读，用「临时给
普通行加选中类名、走同一渲染路径」验证，验完已移除（这也是最早发现伪元素底板的办法）。

### 2.7 第 6 轮：点击切换那一刻的掉帧归因（结论：不是药丸；一版合成器改法已量过并回退）

**测量方法**（真机 240Hz、用户自己的 QQ 窗口、真实指针点击，两种配置交替）：

- 页内隔离：只在页内把 `.recent-contact-item--selected` 从一行挪到另一行（**不切会话**），
  量 600ms 内的 rAF 帧间隔——这一组只含药丸自己的开销；
- 真实点击：交替点两个**已读**会话（不产生新的已读），每次点击前重新定位目标行
  （QQ 在选中后会自己滚会话列表，固定坐标会漂）；
- 交替相位：行每次点一换、配置每两次一换，保证每种配置都点到同一对会话。
  第一版把两者用同一周期交替，等于「旧实现永远点 A、新实现永远点 B」，两个聊天的
  差异会混进对比（实测能把 8.9ms 差成 11.6ms），已废弃重测。

**数据 A：药丸自身运动（页内隔离，不切会话，各 12 次，1723 / 1716 帧）**

| 实现 | 帧数 | 平均帧间隔 | p50 | p95 | 超过 1 vsync(8.4ms) |
| --- | --- | --- | --- | --- | --- |
| 旧：rAF 弹簧 + 每帧整串 `cssText` | 1723 | 4.21ms | 4.2 | 4.3 | 0.2% |
| 新：WAAPI 关键帧（合成器） | 1716 | 4.22ms | 4.2 | 4.3 | 0.3% |

也就是说：240Hz 一帧预算 4.17ms，药丸在空闲时两种实现都是满帧，**运动本身不产生可测开销**。

**数据 B：真实点击切换会话（46 次，旧 24 / 新 22，交替；统计窗口=药丸真正在动的那一段）**

| 配置 | 帧数 | 平均 | p50 | p95 | p99 | 最大 | >8.4ms | >16.7ms | >33.4ms | 每次均值 中位数(P25–P75) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 旧（rAF 弹簧） | 2470 | 6.70ms | 4.2 | 12.6 | 87.5 | 220.8 | 5.95% | 3.97% | 2.31% | 7.72 (4.61–9.12) |
| 新（合成器关键帧） | 1876 | 8.05ms | 4.2 | 20.9 | 108.2 | 166.7 | 8.10% | 5.54% | 3.73% | 8.87 (8.08–9.25) |

**新实现没有改善，平均帧间隔和掉帧占比都略差**，所以按「没改善就回退」处理：
`renderer/selection-glass.js` 已还原到改动前（`git hash-object` = `7ab5e20f…`，与交接时逐字节一致），
部署目录与真机运行态也已回到旧实现。

**掉帧真正落在哪一层（证据）**

1. 长帧是**主线程长帧**，不是合成器丢帧：点击后的 LoAF 记录到 143ms（script 109ms）、
   119ms（script 91ms，其中 **forced style+layout 63ms**）、以及 71 / 109 / 60 / 54ms；
2. 点击后 1.5s 内的读布局调用栈采样（653 次）：主题自己的 `pin-groups` `recompute`
   （34+15+9+7 次 `getBoundingClientRect`）、`rectOf > syncSurface`（28 次）、
   `placeholderHeight > atListTop`（7 次）、`liquid-glass` 的 `applyElement > scan`（18 次
   `getComputedStyle`），以及 `colors` 的 `flush > batch`（264 次 `getComputedStyle`，占绝大多数）；
3. 上一轮「关掉玻璃引擎」卡顿照旧（92/121/92ms），本轮「药丸隐藏」页内对照 4.22ms / 0.3%，
   与药丸显示（4.21ms / 0.2%）没有差别。

→ 卡顿来自**切会话时 QQ 重建聊天区 + 主题随之把整段消息的样式/布局重跑一遍**，
药丸只是被这段长帧饿死：旧实现每帧只在 rAF 里推进弹簧，长帧期间整段停住，看起来就是
「药丸卡了一下再跳过去」。药丸自身在空闲时是满帧的，改药丸改变不了这段。

**另测（供下一轮参考）**：往主线程塞 160ms busy-wait，旧实现在这段时间里药丸位置只动
0–2px，WAAPI 版能动约 60px（动画时钟在前推）。但真实点击窗口里这条优势没有转化成
掉帧占比的改善，所以没有保留这个改法。

**下一轮若要继续削这段**（目标不是药丸）：`index.js` 的 `flush()` 里切会话会跑的
`colors.batch(...)`、`prepareMessageLayout`、`liuliMessagePass`、`syncBubbleWidth` /
`mountInputBar`。测量脚本已留在 `.probe/`：`pm.cjs`（命令往返）、`pm-run.cjs`（逐次重新
定位的真实点击驱动）、`pm-take6.js`（按运动窗口聚合）、`pm-isolate.js`（页内隔离对照）、
`pm-block.js`（主线程阻塞对照）。

### 2.8 第 7 轮：削「切会话时每条消息的样式 pass」——查完发现没有可削的部分（本轮不落代码）

按 §2.7 的入口继续：目标是把切会话时主题对消息列表的样式/布局 pass 收窄到「只处理新出现或
真正变化的行」。结论是**这条路径本来就是按新行处理的**，剩下的是与消息量无关的固定开销
（约 17ms）；即使全部去掉也只能把 150–260ms 的单帧卡顿削掉约 9%，用户感知不到，所以本轮
没有改动任何代码（`git diff` 与开工时完全一致）。

**证据 1：消息行 100% 是新建的，不存在「整段消息重算」**
给当时 17 个 `.ml-item` 打上 `data-probe-id`，切一次会话后再查：DOM 里 15 行，**标记存活 0 个**
（复用率 0%）。所以主题对 15 个新行做 340 次 `getComputedStyle`，对应的是真新行；没有「把旧行
又算一遍」的重复可删。QQ 每次切会话都会销毁重建整段消息 DOM，这是它的实现，不是主题的选择。

**证据 2：一次真实切换的读布局开销，按调用点分账**（1.5s 窗口，真机 240Hz）

| 调用点 | 次数 | 合计 |
| --- | --- | --- |
| `flush > Object.batch`（颜色修复，读 `color`） | 340 | 15ms |
| `surfaceScrollScale > syncSurface`（置顶底板） | 110 | 2ms |
| `applyElement > scan`（玻璃扫描） | 54 | 1ms |
| `readRadii > applyElement` | 27 | 1ms |
| `mountInputBar > flush`（gbcr） | 12 | 6ms |
| `swCheckMessages > swTick`（gbcr） | 22 | 5ms |
| QQ 自己：`n>ye` / `checkCurrentMessageVisibility` / `oe` / `getRenderRange`（gbcr） | 34 | 81ms |

主题侧合计 ≈35–40ms，同一窗口 QQ 自己 ≈81ms（其中 `n>ye` 一项 57ms）。也就是说这条卡顿的
大头在 QQ 重建聊天区本身：样式、布局、绘制都发生在它的代码里。

**证据 3：把相同的 `backdrop-filter` 再写一遍几乎不花钱**
原本怀疑玻璃 `scan()` 每轮重写 `backdrop-filter` 会逼三块大面板重新光栅化，实测：把
`.recent-contact` 上的同值 `backdrop-filter` 再写一遍，`setProperty` 用时 0.1ms，之后 12 帧的
p50 与基线、与「写一个自定义属性」的对照组完全相同（3.9 / 3.9 / 3.9ms）。Chromium 对同值写入
直接短路，没有额外光栅化。所以「删掉重复写滤镜」这条路也换不来时间。

**上限估算**：固定开销（scan 4ms + 置顶底板 2ms + 输入条 6ms + 开关守卫 5ms ≈ 17ms）全削掉，
也只是把单帧 150–260ms 变成约 133–243ms（≈9%）；那 15ms 的颜色重算属于「新行必须做的样式
重算」，削它就得改视觉。按「没改善就不动代码」处理，本轮不落改动。

**下一步的两个方向**（都需要新指标把关）：

1. **把消息 pass 挪出首帧**：`colors.batch` / `prepareMessageLayout` 推到 QQ 首帧之后
   （`requestIdleCallback` 或延后 1–2 帧）。用户看到聊天出现的时间会变短，但本套「帧间隔」
   指标会变差，必须另立「首帧可见时间」指标来评判，否则会误判成退步。
2. **减少消息入屏时的属性写入总量**（340 次 inline color + `data-*`）：改成容器级 CSS 变量 +
   类名，牵涉视觉回归，要单独一轮的截图比对。

### 2.9 第 8 轮：让药丸的滑动不依赖主线程（合成器动画）

方向改为：不再试图削掉 QQ 重建聊天区的长帧，而是让「点击后药丸滑向新选中行」这段动画不被那段长帧饿死。

**改前的实现问题**：`selection-glass.js` 的 `paint()` 每帧把整串 inline style 重写一遍——
`left/top/width/height/transform/clip-path/visibility` 全在 `cssText` 里，位置由主线程 rAF 的弹簧算出。
主线程被 QQ 占住时 rAF 不跑，弹簧整段停住，药丸就冻在原地再跳过去。

**改法（只动 transform，交给合成器）**：

- 绘制拆成三块并各自去重：几何（`left/top/width/height`）只在变化时写一次，裁剪/可见性只在数值变化时写，
  `transform` 单独写；不再有整串 `cssText` 重写；
- 弹簧曲线在切换那一刻一次算完（8ms 采样，`RESPONSE=0.42` / `DAMPING=0.6` 与旧版同一组、同样四子步积分），
  用 `Element.animate()` 跑**只含 transform 的关键帧**，由合成器推进；主线程被占住它也继续滑；
- 滚动时弹簧让位：直接按 `scrollTop` 差值跟手（仍是零 DOMRect）；动画中断时保留当前位移再重算；
- `state()` 的 `y/v/running` 改为从动画时钟采样，接口不变（测试依赖它）。

**证据 A：隔离 Chromium，用产品代码跑同一场景**（`assets/selection-glass.css` + `liquid-glass.js` + `selection-glass.js`，
切行后阻塞主线程 450ms，CDP screencast 采画面）：

| 指标 | 结果 |
| --- | --- |
| 阻塞窗口内合成器出帧 | **18 帧 / 跨度 438ms** |
| 帧间差异框（x 26–294，正好是药丸） | 高度 68–70px，逐帧顶边 330→328→327→326→325→323→322 |

也就是那 450ms 里药丸在画面上逐帧移动，不是定住。

**证据 B：同一脚本换成「每帧 JS 写 cssText」的旧写法**（另加洋红标线便于像素定位）：

| 写法 | 阻塞 500ms 内出帧 | 阻塞内不同位置数 |
| --- | --- | --- |
| 旧：rAF + 每帧整串 cssText | 0–2 帧 | 2 |
| 新：WAAPI 关键帧（带 backdrop-filter） | 48–49 帧 | 12 |
| 新：WAAPI 关键帧（不带 backdrop-filter） | 48–49 帧 | 8 |

→ 带 `backdrop-filter` 的元素照样能跑合成器 transform 动画，出帧数与不带滤镜一样（48 vs 48），
没有出现「滤镜让渲染线程掉帧」的情况。这也否掉了「必须去掉 vibrancy 才能上合成器」的担心。

**回归**：`dev/selection-glass-browser.cjs`（过冲 313.6 / 目标 296、收敛贴齐 316、滚动 0 次 DOMRect 读取）、
`liquid-glass`、`pin-scroll-no-layout`、`pin-group-motion`、`settings-page` 全部通过。

**第 2 项（把主题自己 35–40ms 挪出首帧）没做**：那 15ms 的颜色修复会把 QQ 原生色映射成主题色；
把它推到首帧之后，第一帧就会露出 QQ 原生色，第二帧再变成主题色——就是用户明确禁止的
「先无色后上色」闪烁。按「无法避免宁可不做」处理，没有改。

**待办（2026-12-09 17:2x 用户取消）**：真实 QQ 的点击 A/B（每种配置 ≥20 次、交替）不再做——用户已在真机自行确认不卡；——探针随用户 10:08 的 QQ 重启一起丢了，
而新代码要靠一次页面加载才会进到运行中的窗口。已把新 `selection-glass.js` 部署到 SnowLora 目录，
临时把 `renderer/perf-probe.js` 加进部署目录的 `resources.cjs`（备份在 `.probe/deploy-*.bak`），
**需要一次 QQ 重启**才能同时把新代码和探针装进去；重启后按 §2.7/§2.8 的测法跑 20/20 交替点击，
测完把探针与 `resources.cjs` 还原。

### 2.10 第 9 轮：选中行被排序顶走时药丸不跟（已修）

**症状**：当前选中的会话收到新消息，QQ 把它刷到列表最上面，药丸留在原来的位置。

**原因**：`sync()` 里有一条早退——`if (!changed && motion && geom) return;`（「选中项没变就别打断动画」）。
排序变化时选中项确实没变，于是这次同步既不重新量几何、也不更新目标：弹簧还在飞就继续飞向**旧位置**，
飞完就停在那里；空闲时虽然会走量几何的分支，但虚拟列表把行元素整体换掉时会先量到一次 0 高度，
旧代码直接 `hide()`，之后没有新的同步，药丸就一直不回来。

**修法**（`renderer/selection-glass.js`）：

- 先量几何，再用「选中行的 top 是否变化 > 0.5px」判定是不是被排序/被整行替换；是就**取消弹簧、直接跟到新位置**
  （行是瞬移的，药丸也瞬移，不再补一次弹动）；只有位置没变时才保留正在跑的动画；
- 量几何失败（虚拟列表正在回收/换行）时先重排 3 帧再重试，不立刻摘掉药丸；
- 纯滚动路径不变（仍然零 `getBoundingClientRect`）。

**验证**：新增 `dev/selection-glass-reorder-browser.cjs`，用产品代码在隔离 Chromium 跑 4 个用例——

| 用例 | 断言 |
| --- | --- |
| 空闲时排序瞬移（元素挪到末尾） | 药丸与选中行差值 < 1px，且不触发新弹簧 |
| 整行元素被替换（同 id 新元素插到别处） | 差值 < 1px，不触发弹簧 |
| 滑动途中换位（弹簧在飞时把行挪到第一位） | **3 帧内**跟上、之后不再回弹、动画被取消 |
| 纯滚动 | 滚动帧 0 次 DOMRect 读取（原行为不变） |

既有 5 项检查（`selection-glass` / `liquid-glass` / `pin-scroll-no-layout` / `pin-group-motion` / `settings-page`）全绿。

**真机**：需要用户本人重启 QQ 才会加载；本轮按用户要求不再在他的窗口里做点击测量，由他自己确认。

### 2.11 浅色模式浮层颜色（返工中，未提交）

这条线试过两版（主题色 10% / 32% 混白 + 给 `.sidebar__menu` 上材质），均被用户否决：
混白得到的是「另一块颜色」，与侧栏/面板的青色玻璃割裂；`.sidebar__menu` 是侧栏那排图标的容器，
给它上材质等于在按钮上加一层遮罩。正确做法是让浮层直接复用面板材质
（`var(--ll-noise), rgba(var(--ll-acrylic), var(--ll-glass-fill))` + 同一档模糊），正文墨色按实际绘制底色决定。
该线在用户确认前不提交，代码留在工作树。

## 3. 验证现状

| 测试 | 状态 |
| --- | --- |
| `dev/liquid-glass-browser.cjs`（本轮新增） | passed |
| `dev/selection-glass-browser.cjs`（本轮新增） | passed |
| `dev/pin-scroll-no-layout-browser.cjs` | passed |
| `dev/pin-group-motion-browser.cjs` | passed |
| `dev/settings-page-browser.cjs` | passed |
| `dev/index-observer-browser.cjs` | **本来就红**（HEAD 干净副本同样失败）：期望 `var(--ll-material-blur)`，源码写的是 `var(--ll-glass-blur, var(--ll-material-blur))` |
| `node --test dev/color-source-and-message-options.test.cjs` 等 4 个单测 | **本来就红**（HEAD 同样 10 条断言失败，`syncForwardBars` / `syncShellMarkers` 那类静态断言） |

判断「是不是自己改坏的」的方法：`git archive HEAD -o .probe/head.tar` → `tar -xf` 到 `.probe/head-check` → 在副本里跑同一测试。

## 4. 未完成 / 下一步候选

1. **色散的角落加权 + 多采样**（已证明性能不可接受）：参考库 `dispersionIntensity = chromaticAberration * (cx*cy)/(hx*hy)`（只在转角最强、中线为 0）+ 7 次光谱采样；我们仍是 R/G/B 三通道、全周均匀（`delta = amount * dispersion * 0.62`）。**§2.4 已量过：三通道全尺寸滤镜链让滚动帧率减半（138 → 76fps）**，所以默认关掉。要继续做方向只能是「只在浮层/小面积元素上开色散」（滤镜 key 里本来就带尺寸，浮层和面板天然是两张不同过滤器），不要动面板那条链。
2. **连续曲率圆角**：参考库用 `io.github.kyant0:shapes` 1.2.1（[Kyant0/Shapes](https://github.com/Kyant0/Shapes)，`ContinuousCurvatureRoundedRectangleCornerBuilder.kt`）的 G2 圆角；我们还是 CSS 圆弧 + 圆弧 SDF。改动面最大（牵涉 `clip-path` / mask 与 QQ 自身圆角元素）。
3. **AdaptiveLuminance / InteractiveHighlight / progressive blur**：参考库 catalog 里有现成 destination——`AdaptiveLuminanceGlassContent.kt` 把背板缩到 5×5 读平均亮度再 `colorControls(brightness/contrast)`；`InteractiveHighlight.kt` 是按压时跟随指针的径向光斑，spring(0.5, 300)。
4. **药丸的真折射**：需要把侧栏玻璃挪到伪元素上，让药丸不在 backdrop root 里——改动面很大，先别动。
5. **药丸的 hover 态 / 其它列表**（群成员列表等）。
7. **切会话那一刻的主线程长帧**（§2.7 + §2.8 已把这条查到底）：主题侧只剩约 17ms 固定开销，全削掉也只改善约 9%；真要再往前，只能把消息 pass 挪出首帧（需要「首帧可见时间」新指标）或改属性的施加方式（需要视觉回归比对）。
6. **浮层填充 0.75**：参考库的玻璃填充只有 0.05–0.4，但 0.75 是用户之前要求「再实一点」定下来的（试过 0.85），**要调必须先问**。

## 5. 关键约束与坑（先读这段）

- **不要删文件**（用户明确要求；本机 `rm` 走 mavis-trash，可恢复）。临时产物留在 `.probe/`，交付前问用户。
- **递归部署被本地安全策略拦**（`robocopy /E` 被拒），只能按文件 `Copy-Item` 显式路径。
- **PowerShell 5.1**：读无 BOM 的 UTF-8 会按 GBK 解码；JSON 用 Node `fs.readFileSync` + `JSON.parse`；给 PowerShell 的 `.ps1` 保持纯 ASCII。
- **重启 SnowLora 不会重新注入已存在的窗口**，必须重启 QQ 才用上新文件（`load.js` 的 `attach()` 遇到 `existing.managed` 直接 return）。
- **backdrop root 限制（本轮最重要的发现）**：`.recent-contact` / `.container-sidebar` 自己带 `backdrop-filter`，是子树的 backdrop root。子元素的 `backdrop-filter` 只能采到面板自己绘制的背景，采不到壁纸——试验页证据：`blur(0)` 的子框只是把面板的底再叠一层，`invert(1)` 的子框变成一层暗纱。所以面板内的玻璃药丸**没有折射**。
- **虚拟列表**：等高 64px 步长，窗口按 `scrollTop` 算、占位按步长算；行会被回收，回收的那一帧量不到行（置顶底板为此加了「连续 3 次量不到才摘」）。别用 `display:none` / 压成 0 高隐藏行（会出骨架屏），别加滚动守卫夹 `scrollTop`（和 QQ 滚动打架）。
- **骨架行问题仍未解决**（上一轮）：滚动时 QQ 逐行渲染（头像 → 名称 → 摘要/时间），主题每帧开销决定可见时长；实测全开 259ms / 关液态玻璃 115ms / 关置顶分组 55ms。两次「滚动降级」尝试（玻璃降级 `backdrop-filter`、推迟 `recompute()`）都实测更卡，已撤回。测量噪声大，要继续优化 `recompute()` 得先做稳测量。
- **两个调度路径要分开**：弹簧步进（`step`，只按已有几何推，零 DOMRect）与重新测量（`sync`）。第一版把两者混了，导致切换选中后几何不更新。
- **无头页的 rAF 约 217Hz**：`dev/*.cjs` 里等动画要按墙钟时间等，不能按帧数等（按帧数等会误判「弹簧没收敛」）。
- **真机帧率测量探针（本轮新建，只部署到 SnowLora 目录，不进仓库）**：`.probe/perf2-server.cjs`（127.0.0.1:8933）+ `.probe/perf2-run.cjs`（begin → 置前 → wheel3 往下/往上 → end，用 `scrollRaw` 的原始帧分布判断）+ `.probe/p2-cmd.cjs`（往页面里塞片段、读结果）。要点：
  - QQ 里有**多个 webContents**（主窗口 `#/main/message`、隐藏的 chat pool `#/chat`、设置窗）都在跑同一份主题，命令会**串页**；探针给每页算一个 `P.key`，命令带 `target` 只让目标页执行，驱动脚本从 hello 里自动挑 `sidebar:true` 那页。
  - `document.hasFocus()` 为 false 时滚轮事件根本不会到页面（WM_MOUSEWHEEL 走焦点窗口），此时测出来的是「没滚动」。测之前先 `.probe/raise.ps1`，再用探针确认 `focus:true`。
  - `wheel2.ps1` 传不了负档位（PowerShell 把 `-10` 当参数名），要往下滚用 **`.probe/wheel3.ps1 X Y N D -Down`**。
  - 屏幕是 **2560×1600 @240Hz**：一帧预算 4.17ms，`p50=8.4ms` 等于「每隔一帧掉一次」，别拿 60Hz 的直觉读这些数。
  - 探针片段会改运行态（例如 `LiuliGlass.apply({enabled:false})` 会真的关掉玻璃，且不会自己回来）。一轮验证完 **重启 QQ** 再测「部署后真实状态」，否则会量到自己制造的假基线（本轮踩过一次）。
- **别盲点 QQ 窗口**：这轮点了一次侧栏，当时 QQ 已不在前台，点击落在 Steam 的空白区。要点先确认前台窗口是 QQ。
- **既有失败测试**（§3）不要当成自己改坏的。

## 6. 常用命令

```powershell
# 按文件部署（递归 robocopy 被策略拦）
$src='C:\Users\czy233\Documents\qqnt-liuli-theme'
$dst='C:\Users\czy233\AppData\Local\SnowLora\assets\qqnt-liuli-theme'
foreach ($f in @('renderer\selection-glass.js','renderer\liquid-glass.js','renderer\index.js','assets\selection-glass.css','resources.cjs','snowlora-plugin.json')) {
  Copy-Item (Join-Path $src $f) (Join-Path $dst $f) -Force
}

# 重启 QQ（真正让新文件生效）
Get-Process QQ -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Seconds 5
Start-Process 'C:\Program Files\Tencent\QQNT\QQ.exe'

# 置前 + 整屏截图
powershell -NoProfile -ExecutionPolicy Bypass -File "$src\.probe\raise.ps1"
powershell -NoProfile -ExecutionPolicy Bypass -File 'C:\Users\czy233\Documents\liquid-glass-lab\real\screen-cap.ps1' "$src\.probe\shot.png"

# 回归
$pw='C:\Users\czy233\AppData\Roaming\npm\node_modules\playwright'
$chrome='C:\Program Files\Google\Chrome\Application\chrome.exe'
node "$src\dev\liquid-glass-browser.cjs" $pw $chrome
node "$src\dev\selection-glass-browser.cjs" $pw $chrome
node "$src\dev\pin-scroll-no-layout-browser.cjs" $pw $chrome
node "$src\dev\pin-group-motion-browser.cjs" $pw $chrome
node "$src\dev\settings-page-browser.cjs" $pw $chrome
```

```powershell
# 真机帧率对比（先 node .probe/perf2-server.cjs 常驻，探针要重启 QQ 才会注入）
node .probe/perf2-run.cjs <label> <variants/xxx.js|-> 25 40 2 auto   # 25 档 × 40ms × 上下 2 趟
# label 命名规则见 .probe/agg.cjs：a*=色散开 b*=色散关 c*=玻璃全关 q*/np*=无药丸 r*/wp*=有药丸
```

## 7. 参考资料怎么读

- 参考库：[Kyant0/AndroidLiquidGlass](https://github.com/Kyant0/AndroidLiquidGlass)，**默认分支是 `kmp`（不是 `main`）**，直接拉 `main` 会 404。
- 关键源码（`backdrop/src/commonMain/kotlin/com/kyant/backdrop/`）：
  - `internal/Shaders.kt`：`RoundedRectRefractionShaderString`（折射）、`RoundedRectRefractionWithDispersionShaderString`（7 采样色散）、`DefaultHighlightShaderString` / `AmbientHighlightShaderString`（高光）。
  - `effects/Lens.kt` / `Blur.kt` / `ColorFilter.kt`：参数语义（`lens(refractionHeight, refractionAmount, depthEffect, chromaticAberration)`、`vibrancy()` = 饱和 ×1.5）。
  - `highlight/HighlightStyle.kt`：Default（White α0.5、Plus、angle 45°、falloff 1）、Ambient（α0.38、只亮右下）、Plain。
  - `shadow/Shadow.kt` / `InnerShadow.kt`：默认值（radius 24dp、offset (0, 4dp) α0.1 / offset (0, 24dp) α0.15）。
  - `DrawBackdropModifier.kt`：合成顺序 `onDrawBehind → backdrop → onDrawSurface → content → onDrawFront`。
- 文档：<https://kyant.gitbook.io/backdrop>（`api/backdrop-effects.md` 写死顺序 color filter ⇒ blur ⇒ lens；`tutorials/smoother-rounded-corners.md` 讲 G2 圆角）。
- 典型参数档位（示例组件）：按钮 `vibrancy + blur(2dp) + lens(12,24)`；面板 `blur(4dp) + lens(16,32)`；底栏 `blur(8dp) + lens(24,24)`；控制中心 `vibrancy + lens(24,48) + depthEffect`、不加模糊、高光 `falloff=2`。

## 8. 未跟踪文件

- 新增（本轮，应提交）：`renderer/selection-glass.js`、`assets/selection-glass.css`、`dev/liquid-glass-browser.cjs`、`dev/selection-glass-browser.cjs`
- 临时产物（`.probe/` 下，别提交）：`ref/`（参考图）、`head-check/` + `head.tar` + `index-head.js`（HEAD 对照）、`cmp*.py` / `edges*.py` / `selcrop*.py` / `flight.py` / `nested.cjs` / `seldiag.cjs`、`shot-*.png` / `cmp-*.png`
- 本轮新增的临时产物（同样别提交）：`perf2-probe.js` / `perf2-server.cjs` / `perf2-run.cjs` / `p2-cmd.cjs` / `wheel3.ps1`（真机测量）、`q-*.js`（页面查询片段）、`variants/`（测量变体）、`pill-material.cjs` / `pill-compare.cjs` / `pill-sweep.cjs` + `pillmat.py` / `pillsweep.py` + `wp-detail.png` + `pillmat/` / `pillsweep/`（药丸材质像素对比）、`perf2.jsonl` / `cmd2.json`
- 仓库里还有更早留下的 `.tmp-crop/`、`.tmp-upstream-13-16.patch`、`output/`
