# 蟹蟹你（packageCrab）小程序移植说明

## 架构一句话

网页版 three.js 游戏（`xiexieni` 仓）不改动主玩法代码，通过 `mp/` 下的浏览器环境垫片 + `G.UI` 视图桥，在小程序页面 `<canvas type="webgl">` 上原生跑 WebGL2，界面文字与按钮用 WXML 原生渲染（`hidden` 切换），两端只靠 `MpUI` 的 JSON patch 通信。

- 游戏侧仓库：`xiexieni`（`mp/dom-shim.js`、`mp/mp-ui.js`、`mp/entry.js`、`tools/build-miniprogram.mjs`）。
- 小程序侧产物：`packageCrab/engine/bundle.js`、`packageCrab/fonts/`（本仓只接收产物，不手改 bundle）。
- 页面壳：`packageCrab/pages/play/play.js|wxml|wxss|json`。

## 为什么必须 WebGL2

自定义着色器使用 GLSL 3.0 的 `textureSize`、`transpose`；强制 `webgl`（WebGL1）会在编译着色器时报 `no matching overloaded function` 并导致渲染器创建失败。因此 `play.js` 显式 `canvas.getContext('webgl2', GL_ATTRS)`，`dom-shim` 的 `cv.getContext` 对 `'webgl2'`/`'webgl'` 均返回同一个 `gl`。设备不支持 WebGL2 时显示简体失败页与「重新加载」按钮。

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
- `bundle.js` 使用 `legalComments: 'inline'` 保留 three.js MIT 许可头；禁止移除上游作者 `fuzeliang1` 署名（上游无 LICENSE，见 `xiexieni/docs/attribution.md`）。
