<div align="center">

# 琉璃 Liuli

**把 DSH 客户端的「琉璃」视觉语言搬到 QQNT 上的主题插件（SnowLora 版）**

[![SnowLora](https://img.shields.io/badge/SnowLora-0.3.0%2B-7c6ce6?style=flat-square)](#)
[![QQ](https://img.shields.io/badge/QQ-9.9.37%20%28Win%29-1d9bf0?style=flat-square)](https://im.qq.com/)


</div>

> 这是 [LilycleHeart/qqnt-liuli-theme](https://github.com/LilycleHeart/qqnt-liuli-theme) 的个人 SnowLora fork。`qq-9.9.37-compat` 延续 `snowlora-liquid-glass` 的液态玻璃改动，基于上游 `v1.3.5+snowlora.16`（`46561c9`）。当前候选安装包版本为 `1.3.5+snowlora.27`。

插件由 SnowLora 注入，沿用原主题的设置入口和插件 ID。上游预览与 LiteLoaderQQNT 版见[原项目](https://github.com/LilycleHeart/qqnt-liuli-theme)。

> [!IMPORTANT]
> 本候选针对 Windows QQ 9.9.37-54395 与 SnowLora 0.3.0。名片、选中会话药丸、原生置顶折叠兼容和输入浮层已通过离线夹具；会话列表底部「折叠置顶聊天 / 展开置顶聊天」那一行与折叠后「N 个置顶聊天」汇总行的玻璃底板（同一套面板材质、按各行局部明暗选字色与箭头色、密度按对比度自适应；底板只画在行内，不向行外投影）已按实机 `foldRow` 探针把两条 1px 分隔暗线定位到折叠条自身的 `box-shadow` 并移除，底板材质改为与右键菜单整叠一致（本体 `rgba(30,37,48,.14)` + `::before` `rgba(31,47,49,.62)`，同一串变量）；离线验收 8 场景通过，`.27` 的亮度仍待实机确认；群公告整窗玻璃和表情回应横条有 QQ 9.9.36 环境的实机反馈。帮助子菜单背板和聊天右键菜单逐行字色通过独立 Chromium / Electron 夹具测试，本候选尚无修复后实机反馈。清单最低加载器版本为 0.3.0，其他组合尚未验证。

## 个人分支的改动

- 液态玻璃配有折射、色散、边缘高光、内外阴影及关闭开关。侧栏、菜单、表情回应和群公告共用材质参数。
- 选中会话的玻璃指示条带弹簧位移动画，支持会话重排；置顶折叠由 QQ 原生控件管理。
- 修复 QQ 9.9.37 输入框表情与加号在部分窗口消失的问题。默认完整显示消息昵称，并提高浅色气泡上的昵称对比度。

## 功能

| 功能 | 说明 |
|---|---|
| **动态色板** | 从壁纸取色，用 Material Color Utilities 派生整套 M3 配色，亮/暗跟随 QQ；「配色」里可以指定强调色、选中项、自己和对方的气泡各用哪种角色 |
| **磨砂玻璃** | 会话列表、详情栏、弹层、右键菜单都是壁纸上的半透明材质 |
| **聊天气泡** | TG / 原版 / TIM；原版与 TIM 保留各自气泡形状，颜色角色、不透明度、模糊和阴影跟随主题；TG / TIM 连续消息合并头像，可选头像居上或居下；TIM 可选名称与标签置于气泡内或外；气泡最大宽度 40%–100%，大小独立设置，纯图片消息可隐藏昵称和头衔 |
| **消息文字** | 正文、昵称、头衔字号分别设置；昵称不超过正文大小，昵称默认完整显示，可在设置中启用省略 |
| **滚动时间提示** | 默认关闭，保留 QQ 原生时间标签；开启后原生时间标签隐藏且不占空间，滚动停止 350 ms 才更新顶部时间 |
| **置顶分组** | 为 QQ 已显示的置顶会话添加圆角底板、图钉和可选强调色。折叠由支持该功能的 QQ 版本管理 |
| **视频壁纸** | 本地 H.264 MP4 / WebM，静音循环，首帧取色；窗口隐藏时暂停，减少动态效果时显示首帧 |
| **Markdown 行内渲染** | `` `代码` ``、`**粗体**`、`*斜体*`、`~~删除线~~`、`\|\|剧透\|\|`（移植自 BetterQQNT） |
| **@ 高亮** | @我 / @全体成员 暖色淡底，@别人 品牌色 |
| **名字颜色** | 统一用 MCU 派生的第三色（tertiary），和主题同源又一眼可分 |
| **消息入场** | 打开会话时级联浮入，新消息单条浮入（遵守系统「减少动画」） |
| **自定义字体** | 设置页「文字」里填本机已安装的字体名，留空回默认 |
| **布局自定义** | 悬浮标题栏与导航栏仅效率模式生效，经典模式保留 QQ 原生布局；右键菜单可切「只显示图标」并自定义顺序；输入框可选悬浮／原版布局，原版保留 QQ 工具栏、编辑区、发送按钮和高度拖动；悬浮布局可调整按钮数量和顺序；左侧边栏可隐藏分区 |
| **卡片用浏览器打开** | 点 B 站、腾讯文档等「QQ小程序」卡片时不再走 QQ 内置的打开逻辑，改取卡片里的网页链接用默认浏览器打开；同时装了 QQ 增强时也会优先使用琉璃的处理 |
| **设置面板** | 「外观 / 壁纸 / 配色 / 布局 / 文字 / 诊断」六个分区：材质模糊、不透明度、泛光、阴影、亮色与暗色主题遮罩、壁纸与适应模式、布局及字体等 |
| **导出诊断包** | 「诊断」分区把运行环境、主题资源、日志、UI/壁纸状态打成 zip，附带「打开文件夹」和最近错误列表 |
| **折叠置顶行底板** | 官方「折叠置顶聊天 / 展开置顶聊天」那一行与折叠后「N 个置顶聊天」汇总行共用一套玻璃底板：填充、噪声、模糊、圆角、边框、轮廓高光都取面板那组变量；文字与右侧箭头分别按各自背后的局部明暗选色。底板只画在行盒子内，不给行外加投影；官方点击、键盘、折叠状态与 QQ 自己的定位方式都不动 |

## 安装

本分支适用于 Windows QQ 的 SnowLora 加载器。安装包名为 `qqnt-liuli-theme-1.3.5+snowlora.27.zip`。上游主题与本分支共用 `qqnt-liuli-theme` ID，安装前可保留旧版 ZIP 和个人设置备份。

| 你的起点 | 操作 |
|---|---|
| QQ 设置中已有 SnowLora 0.3.0 或更高版本 | 直接按下方步骤导入本分支 ZIP。 |
| 尚未安装 SnowLora | 从[上游固定的 .16 发布页](https://github.com/LilycleHeart/qqnt-liuli-theme/releases/tag/v1.3.5%2Bsnowlora.16)下载图形套件 `SnowLora-Liuli-Installer-2.0.0.exe`，按向导安装，用向导提供的方式启动 QQ，再导入本分支 ZIP。已有 LiteLoader 的用户应先备份其配置及插件，留意向导的迁移提示。 |

上游 .16 的图形与 CLI 套件均内置 SnowLora 0.3.0 和上游主题 .16。只体验上游主题时，套件一次安装即可。使用本分支的玻璃效果需要再导入一次 ZIP。旧说明指向 .2，其同名 EXE 内置的主题版本不同。

1. 保留 ZIP 原样，在 **QQ 设置 → SnowLora → 插件管理 → 从本地安装** 中选中它（与上游 Release 的路径相同）。从上游版升级时，确认卡会显示旧版到新版的替换关系。
2. 确认「琉璃主题」已启用，完全退出并重新启动 QQ，在 **QQ 设置 → 琉璃 → 外观** 检查「液态玻璃」。

> 想先核对文件时，可选：PowerShell 在下载目录运行 `(Get-FileHash -Algorithm SHA256 '.\qqnt-liuli-theme-1.3.5+snowlora.27.zip').Hash`，与随包的 `.sha256` 比对。这一步是可选项，上游的安装路径没有它。

想恢复上一版时，在插件管理中选择 **回滚**，或再次从本地安装[上游 .16 ZIP](https://github.com/LilycleHeart/qqnt-liuli-theme/releases/download/v1.3.5%2Bsnowlora.16/qqnt-liuli-theme-1.3.5%2Bsnowlora.16.zip)，然后重启 QQ。回滚备份只保留最近一次替换的插件文件。

上游默认 `main` 分支与 .16 发布页对应 SnowLora。使用 LiteLoaderQQNT 的读者可在独立分支找到其 `1.3.5` 清单和旧版专用安装器。[LiteLoader 分支](https://github.com/LilycleHeart/qqnt-liuli-theme/tree/liteloader) · [LiteLoader v1.3.5 发布页](https://github.com/LilycleHeart/qqnt-liuli-theme/releases/tag/v1.3.5)

## 设置入口

QQ 设置 → **琉璃**。

## 与 LiteLoader 版的差异

- **宿主接口**：读资源、开外部链接、导诊断包走 SnowLora 的宿主通道（`window.LiuliHost`），不再用 LiteLoader 的 preload / `contextBridge`；设置项存在 localStorage。
- **设置面板**：挂在 QQ 设置窗的「琉璃」导航页里，不再使用 LiteLoader 的设置窗口组件；标题栏也不放主题齿轮。
- **多窗口**：`load.js` 在 JS 侧接管窗口选择——主窗、独立聊天窗（`#/chat`）、聊天记录（`#/forward`）、设置（`#/setting`）、图片查看器等都会注入；`#/mini` 等迷你窗不注入。
- **日志与诊断**：SnowLora 没有 LiteLoader 的 `plugin.log` 机制，主进程日志轮转不适用；诊断包由 SnowLora 侧的 `diagnostics.cjs` 生成，格式与 LiteLoader 版 main/diag.js 不同。
- **壁纸比例**：沿用 SnowLora 适配版的 `primeImageRatio` + boot 前解码，未重复移植 LiteLoader 版的对应修复。
- **版本号**：形如 `<LiteLoader 版版本>+snowlora.N`（如 `1.3.5+snowlora.2`），前半段对应 LiteLoader 版的功能基线。

## 目录结构

```
snowlora-plugin.json  插件清单：id、版本、minSnowLora、窗口规则（script 指向 load.js）
load.js               主进程侧：窗口选择、注入时机、按 wc 串行注入、日志
diagnostics.cjs       宿主诊断：收集环境/资源/日志/UI 状态，导出 zip
window-state.cjs      记住 QQ 设置窗的位置
resources.cjs         预读 CSS 与 renderer 脚本，注入时一并交给渲染侧
zip.cjs               诊断包的 zip 打包
renderer/index.js     注入 CSS、路由作用域、动态色板、布局修补、Markdown、@ 高亮、入场、设置面板
renderer/host.js      宿主桥：selfUid / openExternal / diagExport / diagOpenPath
renderer/qq.js        QQ 内核与消息数据访问
renderer/color-roles.js  配色角色（强调色、选中项、气泡等）
renderer/layout-custom.js 布局自定义
renderer/ark-external.js  「QQ小程序」卡片改用外部浏览器打开
renderer/motion.js    消息入场动画
renderer/diag.js      渲染进程诊断：启动标记、错误环形缓冲、壁纸状态
assets/               各层 CSS、MCU（mcu.js）
```

## 诊断包

QQ 设置 → 琉璃 →「诊断」分区：可勾选是否包含聊天窗口截图（默认不勾），点「导出诊断包」，旁边的「打开文件夹」定位到 zip；「最近错误」列表可展开查看本次启动捕获的错误和警告。

分享前检查诊断 ZIP 中的窗口截图、壁纸、日志、路径和 UI 状态。它们可能含有个人信息。

## 许可与来源

主题作者为 LilycleHeart。上游 README 有 MIT 徽章，`.16` 代码树及主题 ZIP 中尚未核实到主题本身的许可和版权全文。官方套件根目录的 MIT 文本署名为 Copyright (c) 2026 SnowLuma，适用于 SnowLora。主题整体及 BetterQQNT 移植部分的公开再分发授权仍待确认。Material Color Utilities 和 AndroidLiquidGlass 的来源与 Apache 2.0 许可随包保留。[贡献者](CONTRIBUTORS.md) · [第三方声明](THIRD-PARTY-NOTICES.md)

## 致谢

感谢 [MliKiowa](https://github.com/MliKiowa) 开发的 [SnowLora](https://github.com/SnowLuma/SnowLora) 加载器，以及 [SnowLuma](https://github.com/SnowLuma) 的维护工作。SnowLora 提供了本项目运行所需的加载与窗口注入能力，是 SnowLora 版的重要基础，采用 MIT 许可。

完整贡献说明见 [贡献者](CONTRIBUTORS.md)。

## 问题反馈

报告 fork 特有问题时请提供 QQ、SnowLora 和插件版本，以及可分享的复现步骤。上游的问题反馈入口见原项目。
