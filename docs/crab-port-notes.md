# 蟹蟹你（packageCrab）小程序移植说明

## 架构一句话

网页版 three.js 游戏（`xiexieni` 仓）不改动主玩法代码，通过 `mp/` 下的浏览器环境垫片 + `G.UI` 视图桥，在小程序页面 `<canvas type="webgl">` 上原生跑 WebGL（微信画布上下文为 WebGL1），界面文字与按钮用 WXML 原生渲染（`hidden` 切换），两端只靠 `MpUI` 的 JSON patch 通信。

- 游戏侧仓库：`xiexieni`（`mp/dom-shim.js`、`mp/mp-ui.js`、`mp/entry.js`、`tools/build-miniprogram.mjs`）。
- 小程序侧产物：`packageCrab/engine/bundle.js`、`packageCrab/fonts/`（本仓只接收产物，不手改 bundle）。
- 页面壳：`packageCrab/pages/play/play.js|wxml|wxss|json`。

## WebGL 上下文（微信画布用 WebGL1）

微信 `<canvas type="webgl">` 与离屏画布只开放 WebGL 1.0 上下文（调用 `getContext('webgl2')` 会报 `Invalid context type [webgl2]` 并返回 `null`）。游戏渲染器 three.js r160 原生支持 WebGL1 回退，`js/sea.js` 的 `transpose` 已改为兼容 GLSL 1.00 的 `xxTranspose`，含 `fwidth` 的材质补 `extensions: { derivatives: true }`；章鱼触手 `SkinnedMesh` 的骨骼贴图采样在 three r160 默认用 GLSL 3.00 的 `texelFetch`/`textureSize`，已在 `tools/build-miniprogram.mjs` 对 WebGL1 环境替换 `ShaderChunk.skinning_pars_vertex` 为 `texture2D` 版本并用共享 uniform `xxBoneTexSize` 传骨骼贴图尺寸。`dom-shim` 固定 `deviceMemory=2` 与 `pointer: coarse` 使游戏走 `low` 轻量模式（关闭后制与阴影，规避 WebGL1 半浮点缓冲差异）。`play.js` 先取 `canvas.getContext('webgl', GL_ATTRS)`，失败再尝试 `webgl2`；两者都拿不到时显示简体失败页与「重新加载」按钮。

## 视图桥 MpUI 与页面约束

1. `MpUI.emit(patch)` 调 `globalThis.__xxUiSink(patch)`，`play.js` 注册该回调做 `this.setData(patch)`；卸载后 `_unloaded` 直接丢弃。
2. 遮罩根节点（`.ov` 等）只用 `hidden="{{screen !== '...'}}"`，**禁止 `wx:if`**，避免每次切页销毁重建 `<canvas>` 丢 GL 上下文；WXSS 有 `.xx-root [hidden]{display:none!important}` 覆盖类选择器 `display:flex`。
3. HUD 由 `MpUI` 限频 10Hz + 关键字段脏检查；`purse`/`gain` 浮字合并进下一次 HUD patch 的 `purseAdd`/`gainText`。
4. 地图默认落到第 11 章（`mapCh = 10`），`pickInitial` 优先存档 `next` 对应的海岸关；`xx` 关（`11-1..11-5`）不受原作 `open` 进度锁，`go()` 对 `xx` 直接 `call('play', id)`。
5. 按钮与浮层根节点用 `catchtap` / `catchtouchmove="noop"`，事件不会冒泡到 `<canvas>` 触发游戏滑动；canvas 手势只在 `screen === 'run'` 转发给 `bridge.pointer`。

## RAF 看门狗与生命周期

- 微信 `<canvas type="webgl">` 部分场景 `requestAnimationFrame` 会停发。`play.js` 同时跟踪 pending RAF，1.5s 一次的看门狗发现 2.5s 内 `_rafCount` 未增加且处于 `run`/`load` 状态，就把后续帧切到 `setTimeout(...,16)` 驱动。
- `onHide` → `bridge.setHidden(true)`；`onShow` → `bridge.setHidden(false)` 并刷新 `game.last` 防跳帧大步长。
- `onUnload` → 停 canvas 轮询、清看门狗、取消所有 pending 帧任务、调 `bridge.dispose()` 一次。

## 字体、音频与性能档位

- 字体通过 `wx.loadFontFace({ family:'Game', source:'/packageCrab/fonts/game-900.woff2', global:true })` 加载（Chiron GoRound TC 简体子集，SIL OFL 1.1，许可文本 `packageCrab/fonts/OFL.txt`），不打包进 JS。
- 音频走 `wx.createWebAudioContext()` 封装；首次触摸时恢复 `AudioContext`。
- 手机端 `dom-shim` 把 `navigator.deviceMemory` 置为 2，使 `main.js` 自动进入手机低负载模式（跳过半浮点后处理与阴影），在中低端真机上更稳、更省电。

## 小程序全局环境垫片（`window` / `requestAnimationFrame` / `URLSearchParams`）

- 微信小程序逻辑层预置了一批值为 `undefined` 且不可写的全局属性（如 `window`、`requestAnimationFrame`、`document`），`dom-shim` 里普通赋值 `globalThis.x = v` 会静默失败。
- 因此采用双保险：
  1. `setGlobal` 赋值后校验 `G[k] === v`，失败再 `Object.defineProperty`，同时镜像到 `env.window` 等 shim 对象；
  2. `tools/build-miniprogram.mjs` 把 three 与全部游戏脚本包进同一个内层 IIFE，通过形参 `window, document, ..., requestAnimationFrame, cancelAnimationFrame, AudioContext, AudioBuffer, URLSearchParams` 从 `bootOriginals(env)` 传入 shim 值，词法形参直接屏蔽只读全局绑定。
- 小程序 JS 引擎没有内置 `URLSearchParams`，`dom-shim` 提供了最小实现（支持 `get`/`has`/`append`/`toString`），使 `?stage=11-4` 分享参数逻辑正常工作。
- 重新构建 bundle 后，`reLaunch` 不会清除小程序 CommonJS `require` 缓存，需重启模拟器（或开发者工具重新编译）才能加载新 bundle。

## 开发者工具模拟器 WebGL 覆盖层说明

- 在 Windows 微信开发者工具模拟器中，`<canvas type="webgl">` 被基础库放在悬浮层显示，普通 `<view>`（含加载层、HUD、弹窗）在模拟器截图里会被画布盖住（同项目「一路向晚」同样如此）；真机原生组件均支持同层渲染，`z-index` 正常生效。
- 本页 WXML 覆盖层已按显式层级写好（`.xx-canvas` `z-index:0`、`.ov` `z-index:10`、`.modal-mask` `z-index:20`），并绑定 `bindrendererror` 记录真机同层渲染失败信息。
- 2026-12-30 模拟器实测：首页入口位置正确（位于「一路向晚」正下方、swiper 正上方），点击可进入分包；加载进度 5→100%，进入 `title`；`11-4` 实跑分数 `236→287`、里程 `61 m→87 m` 持续增长；暂停面板正常打开。标题页、壳铺、关卡地图、任务强化、HUD、暂停弹窗 6 类 WXML 界面在模拟器中移开悬浮画布后逐一截图核验，排版正常且全部为简体中文。

## 重新构建与同步

```bash
# 在 xiexieni 仓库根目录（Node 22）
node tools/build-miniprogram.mjs --out D:/00-Workspace/Projects/_live/answer
```

然后在 `answer` 下跑守卫测试：

```bash
node tests/crab-play.test.js
node tests/profile-guard.test.js
node tests/dusk-canvas-query.test.js
```

再按 `docs/modules/couple/release.md` 的 CLI 上传流程上传开发版。注意：

- `packageCrab` 不在 `preloadRule` 中，主包不会预下载它。
- `bundle.js` 使用 `legalComments: 'inline'` 保留 three.js MIT 许可头；字体随包附带 SIL OFL 1.1 全文 `packageCrab/fonts/OFL.txt`。许可细节见 `xiexieni/docs/attribution.md`。

## 无尽跑酷与里程榜（1.65.0）

- **主打无尽跑酷**：标题页主按钮直接开启无尽模式（`btnEndless` → `ui.call('endless')`），HUD 左侧信息卡展示大字里程、个人最远里程、当前景观与下一片景观进度条；沿途 12 区循环换景（海岸新景 10–14 与海底海域交错，`CFG.ZONE_LEN = 480`）。集字改为「蟹蟹有你」。
- **客户端接口封装 `utils/crab-rank.js`**：后端复用 `https://hhxpoint.me/couple-api/crab`（独立 `crab_best`/`crab_runs` 表，按个人历史最远里程排名，同里程先达成者靠前）。导出 `submitScore` / `fetchRank` / `fetchPublic` / `ensureIdentity` / `saveLocalRun` / `getLocalRuns`。
- **页面侧集成（`play.js`）**：
  - 进入无尽对局时 `_runSeq++`，结算收到 `over.isEndless` 时按 `_runSeq` 去重触发 `_handleEndlessOver`（防重复提交），同时刷新本地纪录与全服榜缓存。
  - 提交结果实时写回 `over.rankText`（`全服第 X 名 · 前进 Y 名（共 Z 人）`；失败降级为「暂未连上全服榜 · 已存本地纪录，点开查看」）。
  - 排行榜弹层 `.ov.rank-mask` 同样只用 `hidden` 切换（不销毁 canvas），支持 `全服榜` / `本地纪录` 双 tab、右上角手动刷新与「去跑一局」快捷开跑。
  - 无尽对局中每 45s 节流预拉一次榜单缓存，用于 HUD 上「再跑 X 米可超越第 N 名」实时提示。

完整踩坑与验收清单见 [wechat-webgl-best-practices.md](wechat-webgl-best-practices.md)。
