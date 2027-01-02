# 微信小程序 WebGL 游戏移植最佳实践（页面与发布侧）

本文沉淀「蟹蟹你」（`packageCrab`，版本 1.64.7 → 1.64.8 → 1.65.0）在小程序原生 `<canvas type="webgl">` 分包上从踩坑到稳定上线的验证结论。游戏源侧对应文档见 `xiexieni/docs/miniprogram-best-practices.md`，移植细节速查见 [crab-port-notes.md](crab-port-notes.md)。

## 1. 分包与首屏零侵入

- 重资源游戏放进独立分包（`packageCrab`），**不要加进 `preloadRule`**，主包首页秒开不受影响；`tests/crab-play.test.js` 有专门断言守着。
- 主包入口只做 `wx.navigateTo` 跳转，并带 `fail` 兜底 toast，分包未下载完成或弱网失败时用户有反馈。
- 纯游戏页在 `tests/profile-guard.test.js` 的豁免名单里（与 `packageDusk` 一致），不弹强制资料门禁打断开玩；需要排行昵称头像时再走 `global-profile` 引导。

## 2. `<canvas type="webgl">` 只有 WebGL 1.0

- `canvas.getContext('webgl2')` 在小程序里报 `Invalid context type [webgl2]` 并返回 `null`。页面必须首选 `canvas.getContext('webgl', GL_ATTRS)`，`webgl2` 只作兜底。
- three.js r160 跑 WebGL1 的三个前置补丁（由源仓 `tools/build-miniprogram.mjs` 自动处理）：自定义 shader 不用 GLSL 3.00 内建函数（如 `transpose` → 自定义函数）；`fwidth` 材质开 `extensions.derivatives`；`ShaderChunk.skinning_pars_vertex` 的 `texelFetch`/`textureSize` 换成 `texture2D` + 共享 uniform 尺寸。
- 移动端固定轻量画质（关阴影与半浮点后制），规避不同机型 WebGL1 FBO 差异并控温。

## 3. 运行时画布查询与 RAF 不能信一次回调

- `createSelectorQuery().select('#xxCanvas').fields({ node: true, size: true })` 在页面刚 `onReady` 时可能一直不回调或拿到 `null`：必须带超时重试（例如 320ms 一轮、最多 18 轮，明确失败给重试按钮）。`tests/dusk-canvas-query.test.js` 用故障仿真守这条链路。
- 部分机型/基础库下 canvas RAF 会停发：用「双通道 RAF 看门狗」——canvas RAF 计数超过 2.5s 未增长且页面处于 `load`/`run` 时，自动切换 `setTimeout(16)` 驱动帧循环。
- `dpr` 上限压到 `2`，既清晰又防高分屏全分辨率 shader 卡顿。
- `onHide` 通知桥接层 `setHidden(true)`，`onShow` 恢复并重置上一帧时间戳防大步长穿模；`onUnload` 清轮询、清看门狗、取消 pending RAF、调 `dispose()` 一次，并用 `_unloaded` + 页面代数 `_pageGen` 拦截一切异步回调与迟到的 `setData`。

## 4. 遮罩 UI 一律 `hidden`，禁止 `wx:if` 销毁画布祖先

- 加载、标题、HUD、暂停、过关、结算、排行榜弹层全部用 `hidden="{{...}}"` 切换；WXSS 写 `[hidden]{display:none!important}` 压过类选择器的 `display:flex`。
- 原因：`wx:if` 增删节点会重建 `<canvas>` 导致 GL 上下文与 three 场景丢失，而每次切页重初始化 WebGL 在小程序里极慢且易黑屏。
- 弹层与按钮用 `catchtap` + `catchtouchmove="noop"` 阻断冒泡，避免点按钮触发 canvas 的滑动手势；触摸手势只在 `screen === 'run'` 转发给游戏指针桥。
- 地图类长列表切章用 `scroll-into-view` 定位当前章节；亮色 3D 背景上的详情卡加暗色半透明底 + 文字阴影保证可读性。

## 5. 小程序只读 `undefined` 全局与 CommonJS 缓存

- 小程序逻辑层预置 `window`、`document`、`requestAnimationFrame` 等值为 `undefined` 的只读属性。普通赋值静默失败，需「`setGlobal` 赋值后校验 + `Object.defineProperty`」与「构建脚本内层 IIFE 形参注入」双保险。
- 引擎里没有内置 `URLSearchParams`，`?stage=11-4` 直达逻辑依赖 `dom-shim` 的最小实现。
- **改 bundle 后 `wx.reLaunch` / 返回重进不会重新执行 bundle**（CommonJS `require` 缓存仍在）。验证新包必须重启模拟器或点开发者工具「编译」；模拟器自动化验收脚本要在重启后再跑。

## 6. 模拟器悬浮画布下的 UI 验收法

Windows 微信开发者工具模拟器把 `<canvas type="webgl">` 放在原生悬浮层，普通 WXML 遮罩在截图里会被画布盖住（`packageDusk` 同理），而真机支持同层渲染、`z-index` 正常。

验收 UI 排版的标准做法：
1. 用 `miniprogram-automator` 连 `ws://127.0.0.1:9420`，通过页面 `setData` 或按钮跳转把每个界面切出来；
2. 只在验收脚本/临时验证阶段给画布容器加 `left:-2000px!important`（或在页面根临时改样式）把画布移出视口，再 `page.screenshot`；
3. 逐个检查标题页、HUD、结算、排行榜（全服空态/有数据态/本地 tab）文字是否截断、重叠、缺字，确认无旧名残留；
4. **验完必须还原临时样式并核对 `git diff` 只包含预期改动**，再重新编译做一次真实 3D 画面截图确认渲染正常。

## 7. 字体子集必须带上 WXML 与页面 JS 的文案

`tools/fonts.py` 默认只扫游戏源 `js/`、`mp/` 与 `index.html`，扫不到小程序仓的 `play.wxml` 与 `play.js` 新增文案（例如「再跑 N 米可超越第 X 名」「潮间镜沙」等）。每次改界面中文文案后执行：

```bash
cd xiexieni
python tools/fonts.py . fonts \
  D:/00-Workspace/Projects/_live/answer/packageCrab/pages/play/play.wxml \
  D:/00-Workspace/Projects/_live/answer/packageCrab/pages/play/play.js
node tools/build-miniprogram.mjs --out D:/00-Workspace/Projects/_live/answer
```

脚本输出 `字型里没有` 列表时区分两类：emoji / 图形符号（`🏆`、`🌊`、`↻` 等）交给系统字体回退属正常；**若出现中文汉字缺字必须补齐源字串再重跑**，否则繁简混排时高宽不一致。Chiron GoRound TC 的 `OFL.txt` 与 three.js MIT 许可头（`legalComments: 'inline'`）必须随包保留。

## 8. 排行榜与联网功能的设计红线

- **游戏永不依赖网络成功**：提交成绩、拉榜、补推资料全部返回 `Promise`，任何失败/超时（8s）resolve `null` 走本地兜底，绝不让一次 `wx.request` 异常卡住结算页或主循环。
- **401 重试只清 token**：`crab-rank.js` 遇 `UNAUTHORIZED` 只 `wx.removeStorageSync('couple_token')` 后重新 `gp.ensureLogin()` 重试一次。严禁调用会清用户资料缓存与登录意愿标记的 `clearSession()`（会把用户从其他模块踢下线）。
- **三层降级保证弹层永远有内容**：登录态 `GET /crab/rank`（含 `me` 名次与全服 Top100）→ 未登录或登录失败时降级免登录 `GET /crab/public`（公开 Top20）→ 两者都失败时显示本机 Top10 纪录与刷新入口。
- **本地纪录先落盘再上报**：无尽结算先把 `{dist, score, cause, at}` 存入 `wx.getStorageSync`（按里程降序保留前 20，展示前 10），再异步提交服务端；断网玩家的纪录不会丢。
- **异步回调三重失效守卫**：所有 fetch/submit 请求同时校验 `_unloaded`、`_pageGen`、单调递增的 `_rankFetchSeq` / `_rankSubmitSeq`，防止连点刷新、重开一局后旧响应覆盖新结算页的 `rankText`。
- **HUD 提示防 setData 抖动**：「再跑 X 米可超越第 N 名」只在文案变化时并入 HUD patch 推送，拉榜缓存 45s 节流一次，不额外抬升 10Hz HUD 的 `setData` 频率。
- **头像 URL 白名单**：服务端只存 `/couple-api/files/avatars/` 或 `https://` 头像；客户端对相对路径补全域名、非 https 直接不显示而回退首字母占位块，避免真机因下载域名校验拦截头像。

## 9. Windows 构建/上传与仓库同步检查单

1. Python 修改仓库文本用二进制写并统一 `\n`（`core.autocrlf=false`）；对混合 CRLF 的历史后端文件只做字节锚点插入，不全文重写。
2. 控制台打印中文/emoji 前设置 `PYTHONIOENCODING=utf-8`，避免 Windows GBK 默认编码抛 `UnicodeEncodeError` 中断构建后步骤。
3. PowerShell 上传脚本保持纯 ASCII（中文路径用 `[char]0xXXXX` 拼接），`$ErrorActionPreference='Continue'`，清掉代理环境变量后调用开发者工具 `cli.bat upload --project ... -v x.y.z -d ...`，结尾打印 `UPLOAD_EXIT=$LASTEXITCODE`。
4. 本地提交只 `git add` 明确文件，绝不提交 CI 私钥、`project.private.config.json`、服务器密码；推 GitHub 走远端最新 commit 之上新建 commit（非强推）。
5. 开发版上传后仍需到 <https://mp.weixin.qq.com> 版本管理手动「设为体验版」并提审，自动化上传不会替你发布线上版。


## 10. 排行榜弹层与模拟器验收的新坑（1.65.0 实测补充）

- **`<block>` 不支持 `hidden`**：`<block>` 是编译期包装节点，`hidden` 属性会被忽略，导致条件面板同时显示。互斥页签必须用真实 `<view class="rk-pane" hidden="...">`，并配 `.xx-root [hidden]{display:none!important}` 与 `.rk-pane[hidden]{display:none!important}`。写完用 `selectAll('.rk-pane').boundingClientRect` 断言非当前页签高度为 `0`，再人工看图。
- **`hidden` 条件极性别写反**：空态框应为 `hidden="{{list.length > 0}}"`，写成 `hidden="{{!list.length}}"` 会出现「有数据时显示空态、空数据时隐藏空态」。这类错误单测不容易看出，必须截图目视核对。
- **无尽结算与闯关结算分离**：无尽 `over.isEndless` 只展示里程大字、个人最远、全服名次、核心四项数据与里程榜入口；闯关任务列表（`过 2 关` 等）在无尽结算隐藏，否则语义突兀。
- **模拟器截 WXML 的精确条件**：画布在启动时就被 `left:-2000px` 或隐藏会阻塞 `routeDone`（报错 `routeDone with a webviewId N is not found`，页面路径变了但逻辑栈留在首页）。可靠做法是：`play.wxss` 在干净样式基础上**只**追加 `.xx-canvas { left: -2000px !important; }`（**不要**加 `.ov, .ov * { transition:none!important; animation:none!important }` 这类全通配选择器，实测会让渲染层 CPU 打满卡死路由），然后用 `cli quit` 优雅退出再 `cli auto` 冷启，再调页面 `goCrab()` 进分包。UI 截完后恢复干净 `play.wxss` 再冷启一次，截真实 3D 多景观画面。
- **路由调用桥超时不等于失败**：部分开发者工具实例里 `wx.reLaunch` / automator `mp.reLaunch` / `mp.navigateTo` 会报 `timeout` 或 `reLaunch:fail timeout`，但页面有时已经切过去。优先调页面自有方法（如 `goCrab()`，内部 `wx.navigateTo` 同步发起即返回）并轮询 `getCurrentPages().pop().route` 与 `data.screen`，不要对路由回调 Promise 死等。
- **字体子集输出目录参数是 `fonts` 不是 `.`**：`python tools/fonts.py . fonts <wxml> <js>` 第二个参数是输出目录，误传 `.` 会把 `game-*.woff2` 写到仓根目录而漏拷进分包。

