# 一路向晚 · 迁入小程序：踩坑与调试笔记

> 适用对象：把 **three.js / WebGL 小游戏** 嵌进**微信小程序页面**（不是小游戏）的场景。
> 这份文档同时是「可以直接抽成 skill」的操作底稿：每一坑都给了 **现象 → 根因 → 修法 → 怎么验证**。

---

## 0. 一句话结论

小程序页面里跑 three.js 的关键不是"渲染能力"，而是**四个环境差异**：canvas 节点没有 DOM、没有 window/document、没有 requestAnimationFrame 保底、没有"能无限画 2D 的 canvas"。任何一处没兜住，表现都是**一片黑 + 几乎没有报错**——所以必须先把**进度层 + 诊断层**做出来，再谈画面。

---

## 1. 架构（为什么这样迁）

```
首页 pages/index/index  ──goDusk()──▶  packageDusk/pages/play/play（小程序页面）
                                          │  ① SelectorQuery 拿 <canvas type="webgl"> 节点
                                          │  ② canvas.getContext('webgl', attrs)
                                          │  ③ require 分包内 bundle.js（esbuild 单文件，自包含）
                                          └─▶ game core（src/core, src/render, src/ui, src/audio 一行没改）
                                                 ↑ 只通过 platform 适配层与宿主交互
```

- **游戏核心零改动**：所有平台差异收敛在 `toward-dusk/miniprogram/platform.js`（约 150 行）。
- **打包**：`node tools/build-miniprogram.mjs` → `release/miniprogram/bundle.js`（约 1.06MB，含 three.js，零外部 require）。
- **分包**：`packageDusk` 普通分包（**不要**做 independent，会绕过主包 app.js 的资料守卫等全局逻辑），约 1.2MB。
- **入口**：首页 `exam-entry`（公考题库）之后插入 `dusk-entry`，风格与既有四个大入口一致。

---

## 2. 踩坑清单

### 坑 1｜上传报 `80058`：预下载超过 2MB
- **现象**：`preloadRule [pages/index/index] source size 2459KB exceed max limit 2MB`，上传直接失败。
- **根因**：首页原本已预下载 `ai` + `detect`，再把 1MB+ 的游戏分包塞进 `preloadRule` → 预下载总量超上限。
- **修法**：**不要**把游戏分包写进 `preloadRule`，点击入口时按需加载（体验差异极小）。
- **验证**：`verify_migration.py` 里有一条断言 `preload does NOT include packageDusk`。

### 坑 2｜`removeTextView:fail:remove view failed` 刷屏
- **现象**：进入 canvas 页面，日志里一串 `[worker] Uncaught (in promise) errno: 4 removeTextView:fail`。
- **根因**：页面里用 `wx:if` 反复增删节点，与 `canvas` 原生视图的增删时序打架（小程序渲染层的老问题）。
- **修法**：**加载层/诊断层一律用 `hidden` 切换，不用 `wx:if`**；`wx:if` 只留给"一次性出现、不再消失"的兜底卡片。
- **验证**：`play.wxml` 里 `hidden="{{!loading}}"`；`verify_migration.py` 有对应断言。

### 坑 3｜黑屏但没有任何报错——先分清"没跑帧"还是"跑了但画错"
- **判据（很关键）**：
  - 引擎在 boot 阶段每帧都会 `setClearColor(0x33302e)` + `clear`。**只要跑过一帧，画面就不可能是纯黑**。
  - 所以：**纯黑/页面底色 = 一帧都没跑**；`0x33302e` 灰褐 = 跑了帧但世界没画出来。
- **定位**：诊断面板里 `帧数`、`帧驱动 已跑 N/M`、`状态 boot/title` 三项一对照就出来了：
  - `已跑 0/0` → 帧循环压根没启动（见坑 4、5）
  - `已跑 0/N` → rAF 派发了但回调没回来（见坑 5）
  - `帧数在涨、状态停在 boot` → boot 循环里某步抛错（看"异常"那几行）
- **修法**：把这三项做进**页面常驻诊断面板**，别再靠猜。

### 坑 4｜`canvas.requestAnimationFrame` 可能不回调
- **现象**：`start()` 正常返回，画面不动，无报错。
- **根因**：不同基础库/机型对 webgl canvas 的 rAF 支持有差异（有的只对 `type="2d"` 稳）。
- **修法**：**看门狗**——2.5s 内 `app.stats.frames === 0` 就自动把驱动从 `canvas.requestAnimationFrame` 换成 `setTimeout(16)`，并用 `loopGen` 代号作废旧回调，避免双循环。
- **验证**：诊断面板 `帧驱动 timer` 且 `已跑` 持续增长，说明看门狗救回来了。

### 坑 5｜three.js 需要 `canvas.addEventListener`
- **现象**：`canvas.addEventListener is not a function`（构造 `WebGLRenderer` 时）。
- **根因**：three 会给 canvas 绑 `webglcontextlost/restored`，小程序节点没有 DOM 监听器。
- **修法**：拿到节点后立刻补 `addEventListener/removeEventListener` 空实现（**只防报错，不参与逻辑**）。

### 坑 6｜GL 属性没传，画面透明/发黑
- **现象**：能跑帧，但画面像蒙了一层。
- **根因**：`canvas.getContext('webgl')` 默认 `alpha: true`，与引擎 tier C（forward、不透明、抗锯齿）的假设不一致。
- **修法**：显式 `getContext('webgl', { alpha:false, depth:true, stencil:false, antialias:true, premultipliedAlpha:false, preserveDrawingBuffer:false })`，失败再退到无属性。
- **注意**：属性只能在**第一次** `getContext` 时定，之后再传无效——所以必须在建 renderer 之前定好。

### 坑 7｜离屏 2D 画布不存在 → UI 文字/路牌全无，且可能整帧抛错
- **背景**：`ui.js`（HUD/标题）、`props/signs.js`（路牌图集）、`vegetation/paint.js`（笔触贴图）都要 2D canvas 画。小程序里对应 `wx.createOffscreenCanvas({type:'2d'})`。
- **根因**：个别环境 `createOffscreenCanvas` 不可用，或返回的对象 `getContext('2d')` 为 null → `g.fillText` 之类在**每帧**抛错 → 帧循环在 `ui.update()` 处中断，**永远走不到 renderOverlay** → 纯黑。
- **修法（三道）**：
  1. 平台层 `makeOffscreen` 先试 `type:'2d'`，再试普通参数，**必须验证 `getContext('2d')` 非空**才认；结果缓存成 `canvas2dMode`。
  2. 拿不到就**返回 null**（让调用方显式失败），不要返回"假 canvas"——假 canvas 会在 `gl.texImage2D` 处炸，更难查。
  3. 页面在 `start()` 之前做同样的 `_probe2d()` 自检（连 `getImageData` 一起验）。**自检失败不阻断启动**：平台层 `createCanvas` 返回 null 时游戏内部本就会降级（植被走 JS 光栅化），拦死只会让用户看到错误页而不是画面。改为把降级写进诊断 + 加载层 warn。
- **验证**：诊断面板 `离屏2D OK/不可用`。

### 坑 8｜esbuild 打出来的 bundle 导出丢了
- **现象**：`require('bundle.js')` 拿到空对象，`start` 是 undefined。
- **根因**：入口文件里混用 `require` 和 `export`，esbuild 按 CJS 处理整个文件，`export` 被 tree-shake 掉。
- **修法**：**不依赖 CJS 导出**——bundle 执行时把 `start` 挂到 `GameGlobal`（小程序全局）上，页面从全局取 `__duskStart`，并用 `verify_migration.py` 断言 bundle 里零外部 require。

### 坑 9｜旧版开发者工具的 preview 卡死（不是代码问题）
- **现象**：`cli preview` 停在 `Fetching AppID permissions` 或编译阶段不动，IDE 日志有 `GPU process exited unexpectedly: exit_code=5`。
- **根因**：本机工具版本（v1.06，2024-07）远低于官方最低兼容线（2.02.2607152）。
- **修法**：preview 拿不到就算了，**以 `upload` 为准**（上传路径可用）；画面问题用页面内诊断面板定位，别跟 GUI 死磕。

### 坑 10｜`Fetching AppID permissions` 卡死 / 上传超时
- **根因**：系统代理（`127.0.0.1:xxxxx`）让旧版工具的权限校验与上传请求失败。
- **修法（亲测有效，稳定复现）**：
  1. 完全退出开发者工具（所有进程）；
  2. `env -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy -u ALL_PROXY -u all_proxy <cli> upload ...`；
  3. IDE 由 CLI 拉起会继承干净环境，权限校验与上传一次过（本机 4 分钟走完 8.5MB 工程）。

### 坑 11｜`SelectorQuery.in(this)` 让 `exec` 静默不回调 → 永远停在 0%「读取画布」
- **现象**（真机 1.64.0 体验版）：进度条停在 **0% · 读取画布** 完全不动，诊断面板显示
  `画布 未获取 / WebGL 未初始化 / 帧驱动 canvas · 已跑 0/0 / 游戏实例 未创建`，
  且**没有**出现「山谷没能画出来」兜底页。
- **判读**（这一步是分离故障的关键）：
  - 兜底页没出现 ⇒ 回调连「拿不到节点」分支都没走到，不是返回 null，而是**回调根本没执行**；
  - `帧驱动 0/0` + 无实例 ⇒ `startGame()` 一行都没跑（`this._canvas` 是 startGame 第一行）；
  - `stage` 已是"读取画布" ⇒ `boot()` 确实执行过，`onReady` 正常。
  三条合起来只剩一个结论：卡在 `exec`，且是**静默挂住**，不是抛错。
- **根因**：`wx.createSelectorQuery()` 返回的是 Page 作用域查询，`in(this)` 期望的是 **Component 实例**。
  普通 Page 把 `this`（Page 实例）传给 `in()` 后，部分真机基础库不报错也不回调，`exec` 永久 pending。
  旧实现没有超时保护，于是页面无限干等。
- **修法（三层，缺一不可）**：
  1. **第一轮用最"裸"的 `wx.createSelectorQuery()`**（普通 Page 的标准写法，不带任何作用域）；
     第二轮才试 `this.createSelectorQuery()`；每 5 轮试一次 `in(this)` 兜自定义组件场景。
  2. **单轮超时看门狗**：每轮 320ms 没回调就判定这轮失败，立刻换下一种策略
     （`timer` + `settled` 双重保护，防止旧轮的迟到回调污染新轮）。
  3. **上限 18 轮（约 5.8s）后明确失败**：进入兜底页并显示最后一条查询日志，不再无限等。
     每轮的 `mode / 返回内容 / 超时` 全部写进 `_qLog`，诊断面板可直接看到。
- **验证**：
  - 仿真测试 `tests/dusk-canvas-query.test.js`（node 直跑，不需要真机）：
    第 1 轮挂住 → **322ms** 自动换策略拿到节点；全部挂住 → **6.8s** 明确失败，18 轮；
    正常设备 → **75ms** 首轮成功、只查 1 次（证明没引入额外延迟）。
  - 真机：进度条应在 1s 内从 0% 跳到 16%；若失败，兜底页会写明 `拿不到 canvas 节点（timeout）`。
- **通用教训**：**任何跨线程/跨渲染层的异步查询都必须自带超时**。
  小程序里 `SelectorQuery.exec`、`createSelectorQuery` 的 `in()`、`canvas.getContext`、
  `wx.getSetting` 都可能"不回来"。没有超时的等待 = 用户看到一个永远不动的 0%。

### 坑 12｜CLI 上传的登录态与端口陷阱（`code 10` / `wait IDE port timeout` / Upload 僵死）
- **现象**：用户在 IDE 图形界面里已登录（右上角有头像、模拟器正常运行），CLI 上传仍报
  `Error: 需要重新登录 (code 10)`。
- **根因**：CLI 为了上传会**另外拉起一个 IDE 实例**，它与用户手动打开的窗口**不共享登录 session**。
  虽然登录凭据写在本地 userData，但 CLI 实例在用户登录**之前**就已启动，内存里的 session 仍是未登录，
  重启后才能读到。
- **附带陷阱（会把人带偏）**：CLI 启动时会先探测一个**残留端口**并报
  `IDE may already started at port 45623, trying to connect` → `wait IDE port timeout`。
  此时即使显式传 `--port 39460` 指向用户已开服务端口的窗口，它仍固执去连残留端口而超时。
  清理残留端口记录比重试更有效，最干脆的做法是**全关再拉**。
- **修法（本次实测可复现，按顺序）**：
  1. `taskkill /IM wechatdevtools.exe /F`，确认 `tasklist` 里的剩余进程数为 **0**；
  2. 用 CLI 重新 `upload`（它会拉起新实例，端口不再被残留记录带偏）；
  3. 若仍 `code 10`，用 `cli login -f image -o <png> -r <json>` 出二维码，
     用户扫码后输出会从 `waiting for scan and login` 变成 `√ login`（本次 23 秒完成）；
  4. 立刻再跑同一条 `upload` —— 登录态此时在新实例内存里有效，可直接上传成功。
- **另一个必须认识的故障：Upload 阶段僵死**。表现为 `- Upload` 之后**20 分钟零输出**。
  判据：主进程 **CPU 3 秒内增量 0**，且只剩一条到腾讯服务器的 `443` 连接（`Established`）。
  这说明 TCP 连接没断但服务端不回应，**不是包太大**（同工程正常上传 3～4 分钟）。
  修法：终止任务 → 全关 IDE → 重新 upload（本次重试 **3 分钟**成功）。
- **验证**：`√ upload` + 包体积表；本次 `1.64.1` 总包 8.5MB / 主包 856.1KB / `packageDusk` 1.2MB。
- **可选的长期解法**：IDE 设置 → 安全设置 → 开启「服务端口」（记下端口号），
  CLI 加 `--port <端口>` 即可连 GUI 已登录窗口，日常不用再扫码。
  但遇到残留端口记录时仍需按上面的"全关再拉"处理。

---

### 坑 13｜排行榜的两个"静默失败"：字段断层、延后执行的游离异常

做里程榜（1.64.2）时踩到两个不报错但结果错的坑，都很隐蔽。

**13a. 契约字段断层**
- **现象**：页面显示「第 12 名」正确，但「名次前进」永远不显示。
- **根因**：服务端返回了 `rankDelta`，客户端包装层 `utils/dusk-rank.js` 却没把它映射出去，
  `res.rankDelta` 恒为 `undefined` → 页面判定 `> 0` 永远不成立。**不报错，只是功能静默失效。**
- **修法**：包装层逐字段白名单映射（`dist/best/prevBest/improved/isNewBest/rank/prevRank/rankDelta/total/runs`），
  测试里断言 `typeof rankDelta === 'number'`。
- **教训**：**服务端 → 包装层 → 页面** 是三段独立契约。中间那层最容易漏字段，
  而且漏了不会报错。跨层功能必须有一层"字段存在性"断言，只测两端的值对不对是不够的。

**13b. 延后执行把异常甩成了游离异常**
- **现象**：测试里模拟提交层同步抛错，进程直接崩（`Error: boom`），而不是被页面捕获。
- **根因**：`over` 事件在 `game.update()` 的帧循环里**同步 emit**，为了不阻塞帧，处理逻辑被推迟到
  `setTimeout(0)`。原实现写成 `try { setTimeout(() => this._onRunOver(r), 0) } catch {}` —— 
  外层 `try` 只能接住"安排定时器"这一步，接不住**定时器回调里**抛的错。定时器里的异常没有调用栈可回，
  直接成为未捕获异常。
- **修法**：把 `try/catch` 挪进定时器回调内部：
  ```js
  setTimeout(() => {
    try { this._onRunOver(r); } catch (e) { this._pushErr('rank over', briefErr(e)); }
  }, 0);
  ```
- **为什么必须延后**：如果就地同步处理，异常会被 `createApp` 的 frame 捕获器收进去，
  界面上直接弹「画面异常」——**排行榜的小毛病会升级成游戏的显性故障**。
  延后 + 自兜，才能保证"榜单坏了，游戏照玩"。
- **通用教训**：**任何 `setTimeout` / `setInterval` / 事件回调，`try/catch` 必须写在回调内部**。
  写在注册处等于没写。

---

### 坑 14｜WXML 属性里的 `<=` / `===` 让编译器静默崩溃；IDE 端口记录残留

做里程榜（1.64.2）发布时连续卡了两道，都不给有用信息。

**14a. `native child process exit: code(5)` —— 模板表达式**
- **现象**：`cli upload` 在 `compile_start` 阶段立刻失败（8 秒内），报
  `code: 10` + `native child process exit: code(5), signal(null)`，**没有任何行号或文件名**；
  换成 `cli preview` 更糟——直接挂死 7 分多钟无输出。
- **定位**：`git show` 回退 `play.wxml` 到上一版后编译立刻通过（upload 越过 `compile_start` 继续上传），
  说明问题就在 WXML。把候选写法逐个收敛后重传通过。
- **根因**：`class="... {{item.rank <= 3 ? 'is-top' : ''}} {{rankMe && item.id === rankMe.id ? 'is-me' : ''}}"`。
  属性值里的 `<`（XML 规范禁止属性值出现 `<`）加上 `===`，命中编译器解析缺陷，**子进程直接崩**，
  错误被吞成 `code(5)`。
- **修法**：判断一律在 JS 里算好，模板只做「取字段」：
  ```js
  // _decorate() 里
  top: rank > 0 && rank < 4,
  mine: !!(meId && r.id === meId),
  ```
  ```xml
  <view wx:for="{{rankList}}" wx:key="id" class="dusk-rank-item {{item.top ? 'is-top' : ''}} {{item.mine ? 'is-me' : ''}}">
  ```
- **判据**：换个页面/换个写法就过 ⇒ 是模板表达式问题，不是包体、不是网络、不是登录。
- **注意**：项目里别的页面确实有 `{{a < b}}` 的先例（`listen.wxml`），所以这条不是"绝对不能写"，
  而是"**在遇到 `code(5)` 时优先怀疑它**"。稳妥做法就是**模板里只留取字段，不做比较**。

**14b. `IDE may already started at port N` → `wait IDE port timeout`**
- **现象**：`taskkill` 杀光 IDE 后，CLI 仍坚持连一个已经不存在的端口，`--port` 参数被忽略，
  每次都以 `wait IDE port timeout` 失败。`坑 12` 里"全关再拉"这次失效了。
- **根因**：IDE 把**上次的服务端口**记在本地存储里，CLI 读到就认定"IDE 还活着"，于是只连不启。
  位置：
  `%LOCALAPPDATA%\微信开发者工具\User Data\<hash>\WeappLocalData\ls_*.json` 与
  `localstorage_*.json` 里的 `security.port`。
- **修法**：这两个文件里删掉 `security.port` 键（先备份），CLI 就会重新拉起 IDE 并自选端口。
  本次删掉后立刻恢复，且**登录态没丢**（`islogin` 仍 `true`，不用重新扫码）。
- **顺带**：`cli preview` 走到 `- Preview` 后挂死，属于网络（servicewechat.com）侧的问题，
  **不能用来判断编译是否通过**；要快速判断编译，用 `cli upload`——编译失败会在 10 秒内返回。

### 坑 15｜工具装了两份、缓存吃掉 4GB；CLI 要「先开 IDE、再清代理」（2026-12-13 环境清理）

本机同时存在两份开发者工具，`launch.log` 显示只有一份真在用：

| 安装目录 | 实际版本 | 大小 | 使用情况 |
|---|---|---|---|
| `D:\develop_tool\微信web开发者工具` | 启动器 1.03.0 / NW 包 **2.01.2510** | 1.35GB | 12/12 仍在使用（`Install Path` + `fork nw process success ... 2.01.2510290`） |
| `D:\develop_tool\1\微信web开发者工具` | **2.02.2603**（Electron 结构） | 868MB | 安装器注册了开始菜单/卸载项，但启动记录为 0 |

**清理动作（合计释放 4.19GB）**

| 对象 | 处理 | 释放 |
|---|---|---|
| `D:\develop_tool\1` | 整目录删除 | 867.9MB |
| `D:\TEMP\微信开发者工具` | User Data 残留删除 | 507.6MB |
| `%APPDATA%\微信开发者工具` | Cache/Crashpad/Dawn*/GPUCache/Partitions 等纯缓存 | 286MB |
| 当前 profile `e7a9b06…` | Crashpad、Default\Cache、WeappCache/Vendor/Plugin/ForeignPkgs 等可重下组件 | 450MB |
| 3 个 11/25 批量拷贝的旧 profile | 整目录删除 | 2.14GB |

- **保留**：当前 profile 的 `Default\Storage`、`WeappLocalData` → 项目列表与登录态没丢。
- **入口修正**：开始菜单两个 `.lnk`、注册表 `UninstallString`/`DisplayIcon` 全部重指向保留的安装。
  HKLM 写入需要管理员；旧值先导出到 `%TEMP%\qoder-cleanup\wechat_uninstall_backup.reg`。
- **代价**：删掉 `WeappVendor/WeappPlugin/WeappForeignPkgs` 后首次启动会重下（本次 vendor 3.18.2 约 20s）；
  首次 `preview` 可能超过 5 分钟，别误判成坑 9 的卡死，看日志里 `vendor ... downloaded` 即可确认在推进。

**CLI 验证顺序（2026-12-13 实测）**

1. `cli open --project <path>` 先拉起 IDE（本次端口 55471）；
2. `env -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy -u ALL_PROXY -u all_proxy cli.bat islogin`
   → `{"login":true}`。**不清代理时连 `127.0.0.1` 也会 `wait IDE port timeout`**（坑 10 的本地版）；
3. `cli preview --project <path> --qr-format terminal` → 退出码 0 并输出二维码，编译链路正常。

**上传验证（2026-12-13，1.64.3）**：`islogin` 拉起的实例退出后端口记录残留，upload 会对着死端口
`wait IDE port timeout`；按顺序 `taskkill /IM wechatdevtools.exe /F` → 清代理 `cli open --project`（新端口 16443）
→ 立即 `cli upload -v 1.64.3`，一次通过：总包 9,013,704 B / 主包 878,273 B / packageDusk 1,301,452 B。

**边界**：本次没有重复 `upload`（避免多出版本）；upload 仍需版本号 + 描述，体验版在公众平台人工设置。
保留的 2.01.2510 仍低于官方最低 `2.02.2607152`（坑 9），后续升级时替换这一份即可。

---

### 坑 16｜没有开发者工具也能验「页面设计」：WXSS 静态预览（2026-12-13，1.64.3）

**问题**：首次进入的补资料浮层只存在于小程序里，本地无法直接跑；设计好不好看，光读 CSS 判断不了
（第一版蒙层 0.52→0.78，压在金色画面上时 HUD 文字全透出来，卡片不够「压得住」）。

**做法**（一套 60 行的 Playwright 脚本，`tmp/pf/preview.mjs`）：

1. 读真实 `packageDusk/pages/play/play.wxss`，把 `Nrpx` 按 `1rpx = 0.5px` 全部换算（750 设计宽 → 375pt 视口）；
2. 用真实游戏截图做背景（`tmp/warp.mjs --hour 17.3 --size 750x1334`），页面 `viewport 375×667 + dpr 2`；
3. 把浮层的 WXML 结构手写成同 class 的 div（按钮换成 div/button，文本换成 span），一屏出图；
4. 出「空态 / 已填态」两张核对：虚线圆 / 输入框 / 主按钮 / 「稍后再说」的层级与呼吸感。

**结论与坑**：

- 换算后照常渲染，**rpx 的视觉与真机一致**（微信 rpx 就是按 750 设计宽等比缩放）；
- 预览页里的 `<style>` 千万不要「顺手用正则删注释」——`/* ===== 首次进入 =====` 到下一个
  `/* ===== 失败兜底 ===== */` 会被一条贪婪规则整段吃掉，表现为「样式全没生效」，浪费一轮排查；
- `.dusk-wrap` 自带的 `background:#2e2a33` 会盖掉背景图（同权重、后定义的胜），要么提高优先级，要么在预览里用行内样式；
- 设计定稿：蒙层 `radial-gradient(120% 90% at 50% 42%, rgba(18,13,22,.62), rgba(8,6,11,.87) 72%)`。

**踩坑（运行时）**：

- `<input type="nickname">` 的 `bindinput` 里**不要 trim 后再 setData**——值一变光标就跳；输入时原样存，保存时再收口。
- `chooseAvatar` 的临时路径（`http://tmp/...`）本地 `<image>` 能直接显示；上传时 `global-profile.readFileDataUrl`
  会读成 base64。开发者工具里返回 http 临时地址，`avatarInput` 会拒绝上传（只收 https/data/相对路径），与欢迎页同一行为，属预期。
- 浮层要拦住触摸：整层 `catchtouchstart/move/end/cancel` 并铺满全屏，否则「轻触出发」能被点穿。
- 「本地头像是临时路径还是正式地址」不能看 `indexOf('http')`：`chooseAvatar` 给的临时路径本身就是 `http://tmp/...`，
  这样判断会把临时头像当成已同步、永远不回填服务端地址。只看是否以 `https://` 开头（1.64.5 修复）。
- 保存要能放行：上传最多等 6 秒，超时 / 断网都提示「已保存到本机」并收起浮层——浮层是硬门禁（没有跳过），
  如果还无限等网络，弱网下玩家就被困在「正在点灯…」里进不了游戏。
- 服务端已有资料（换机/重装）时不要让人白填：浮层出现时后台 `syncFromServer()`，成功且用户还没动过浮层就自动收起；
  用 `_pfTouched` 标记避免「用户正在输入时浮层突然消失」。

---

### 坑 17｜小程序里分享只能发生在页面层，画布里的明信片按钮「按了没反应」（2026-12-13，1.64.4）

**问题**：游戏本来是「网页 + 小游戏」两端共用一份 `src/ui/ui.js`，结算时画布上会画一张「寄一张明信片」的卡片按钮，
按下调用 `platform.share(...)`（小游戏走 `wx.shareAppMessage`）。搬到**小程序页面**后，`wx.shareAppMessage`
根本不存在，可按钮照旧被画出来——用户点了，触摸被 ui.js 吞掉、什么都不发生，比没有按钮更糟。

**做法（三段收口，改一处不够）**：

1. **适配层不撒谎**：`miniprogram/platform.js` 干脆不提供 `share` 方法——`src/ui/ui.js` 的
   `if (platform.share)` 分支自然跳过，画布上不会出现死按钮；`platform.test.mjs` 断言 `'share' in p === false`，
   防止谁哪天「顺手补上」。
2. **页面接管分享**：明信片做成真正的 `<button open-type="share">`（微信要求分享必须由带 `open-type` 的按钮触发），
   `onShareAppMessage` / `onShareTimeline` 由页面按当前局况动态拼文案与参数。
3. **别把上一局的数字带到这一程**：分享标题里带「X 米 / L 盏灯」只在 `game.state === 'over'` 且这一局里程 > 20 米时出；
   跑动中、标题页一律走通用的「一路向晚」文案，避免「刚开局就分享出上一局的 980 米」。

**顺带两个时序踩坑**：

- 结算明信片**不要**在 `over` 的那一刻弹：倒下瞬间画面还在收尾，一下糊一张纸上去很生硬。延 420ms 再出，
  并且出之前**再查一次** `game.state === 'over'`——玩家手快点了「再走一程」，迟到的定时器不能把明信片又翻上来。
- 自绘滑条驱动 `scroll-view` 时，`scroll-top` 是**数据驱动**的：设成和当前值一样的数字不会滚动。
  重开榜单用 `0 ↔ 1px` 抖一下强制归顶；拖动滑条时像素换算出的目标值若和上次相同，就 +1px 去重，
  否则滑条会「拖到某个位置卡住不动」。

---

## 3. 加载进度条契约（可复用）

**原则**：进度必须由**真实阶段**驱动，不能是假动画；否则"卡住"和"在加载"分不清。

| 进度 | 阶段文案 | 数据来源 |
|---|---|---|
| 0% | 读取画布 | `boot()` 开始，SelectorQuery 轮询中（每轮 320ms，最多 18 轮）|
| 16% | 初始化 WebGL | 拿到 canvas 节点，已设 width/height |
| 30% | 加载游戏引擎 | 开始 `require(bundle)`（首次 200～600ms） |
| 44% | 准备渲染环境 | require 完成 + 离屏 2D 自检（失败标"降级"但不阻断） |
| 52% | 画出山谷 | `start()` 返回，进入 boot |
| 52→74% | 画出山谷 | `app.world.streamer.stats.built`（已铺地形块数）|
| 80% | 编译着色器 | `streamer.settled(110)` 为真 |
| 94% | 渲染首帧 | 已离开 boot，帧数尚未到 3 |
| 100% | 就绪 | `state !== 'boot' && frames >= 3` → 380ms 后隐藏 |

**四道看门狗**（缺一不可，按触发先后排）：
0. **canvas 查询**：单轮 320ms 无回调 → 换策略；18 轮（约 5.8s）全败 → 明确报错（坑 11）
1. 2.5s 零帧 → 换 rAF 驱动（坑 4）
2. 6s 零帧 → 加载层直接提示"点诊断看原因"
3. 25s 未就绪 → 强制放行隐藏加载层（让用户先看到画面，别死等）
   另有 12s 进度停滞提示（区分"慢"和"坏"）。

**进度只增不减**：`pct = Math.max(上次, 新值)`，视觉上不倒退。

---

## 4. 诊断面板契约（可复用）

一行一条，纯文本，抄进任何 WebGL 页面都能用：

```
进度 62% · 画出山谷
画布 390×844 css / 487×1055 px @2
WebGL WebGL 1.0 (OpenGL ES 2.0) / Adreno (TM) 640
层级 C · 画质 low · maxTex 16384
扩展 实例化✓ 导数✓ 半浮点✗
帧驱动 canvas · 已跑 128/129
帧数 128 · fps 58
状态 boot
地形 已建 96 · 队列 12
离屏2D OK · 引擎耗时 380ms
— 异常 1 条 —
· frame: xxx is not a function
```

取数位置：`app.engine.tier / .quality.name / .caps`、`app.stats.frames/.fps`、`app.game.state`、`app.world.streamer.stats`、`app.errors`（createApp 内部把每帧异常都收进去了），页面自己再叠 `wx.onError` / `wx.onUnhandledRejection`。

---

## 5. 回归验证清单

```bash
# 游戏核心（33 项）+ 平台适配层（9 项）
cd toward-dusk && node --test tests/*.test.js && node --test tests/miniprogram-platform.test.mjs

# bundle 冒烟（mock canvas/GL，跑真实 bundle 的 boot/帧/触摸/卸载）
node tests/miniprogram-integration.mjs <bundle 绝对路径>

# 里程榜：页面逻辑（33 项，桩）
cd answer && node tests/dusk-rank-ui.test.js

# 里程榜：真实链路（19 项，需要一个临时 token，由服务器签发）
DUSK_TEST_TOKEN=xxx node tests/dusk-rank-live.test.js

# 结构一致性（66 项：分包、入口位置、进度层、诊断、bundle 自包含、体积、里程榜接线）
python verify_migration.py

# canvas 查询故障仿真（3 场景：首轮成功 / 某轮挂住 / 全挂住）——不需要真机，node 直跑
node tests/dusk-canvas-query.test.js

# 页面资料门禁（含 packageDusk/pages/play 豁免断言）
node tests/profile-guard.test.js
```

---

## 6. 版本与回滚

| 版本 | 内容 | 回滚基线 |
|---|---|---|
| `v1.63.0-toward-dusk` | 首次接入：分包 + 首页入口 | `90e1db992011d4769996760a3b4571f15fa9e4b9` |
| `v1.64.0-dusk-loading` | 加载进度层 + 自诊断 + rAF 看门狗 + 离屏 2D 加固 | 上一版 tag |
| `v1.64.1-dusk-canvas-query` | **修 0% 卡死**：canvas 查询多策略轮询 + 单轮 320ms 超时看门狗 + 5.8s 明确失败；离屏 2D 探测失败改为降级不阻断 | `v1.64.0-dusk-loading` |
| `v1.64.2-dusk-rank` | **里程榜**：结算条 + 半屏榜单；服务端 `dusk_best/dusk_runs` + `/dusk/score|rank|me`；复用统一身份，失败一律降级 | `v1.64.1-dusk-canvas-query` |
| `v1.64.3-dusk-profile` | **首次进入留个名字**：渲染完成、出发之前补微信头像+昵称，全局同步；画面打磨（果子 / 石脚灰泥 / 林下 / 路拱） | `v1.64.2-dusk-rank` |
| `v1.64.4-dusk-settle` | **结算明信片 + 固定窗口里程榜**：纸卡式结算（地名·时辰·心境句·三项数字·新纪录徽章）＋原生分享按钮（带本局里程/灯数）；榜单改 7 行定窗 + 右侧自绘滑条（拖动/滚动/闲置淡出），一次拉 100 人 | `v1.64.3-dusk-profile` |
| `v1.64.5-dusk-gate` | **首次留名改硬门禁**：去掉「稍后再说」、退出登录也拦；保存 6 秒超时兜底；修复 `http://tmp` 临时头像不回填服务端地址 | `v1.64.4-dusk-settle` |

回滚：`git checkout <tag> && git reset --hard <tag>`（或按 tag 重新上传体验版）。

---

### 坑 17｜留名浮层「点头像/昵称没反应」：canvas 游戏页上的原生弹层失灵（2026-12-20，1.64.6）

- **现象**（真机用户反馈，1.64.5 体验版）：浮层弹出正常，但点微信头像按钮、点昵称输入框，
  都不出现「推荐微信头像/昵称」的原生面板——个人中心、欢迎页（同样的 `chooseAvatar` + `type="nickname"` 写法）却一直正常。
- **与正常页面的唯一结构差异**：游戏页下面有一块**全屏 WebGL canvas 且渲染循环全速跑**；其它页面都是纯 view。
- **根因（四条叠加，按嫌疑排序）**：
  1. **渲染循环不停**：浮层只是 view 覆盖层，底下 canvas 每帧重绘。头像面板/键盘/隐私弹窗是**原生弹层**，
     同层渲染下持续 GPU 循环会让原生面板弹出失败或点击无效。→ 修法：浮层打开即 `game.pause()`（仅 run/intro）
     + **帧循环门闩**（`_schedule` 里直接不派发回调，恢复时用 `_lastFn` 重新点火），画布静止后原生层才能稳定接管。
  2. **隐私授权链路缺失**：全工程此前没有任何隐私 API 处理；未授权时 `chooseAvatar` **静默失败**
     （只有控制台报 `chooseAvatar:fail api scope is not declared in the privacy agreement`）。
     → 修法：浮层弹出时 `getPrivacySetting` 预检，需要时 `requirePrivacyAuthorize` 拉官方弹窗；
     拒绝给浮层内提示、不拦流程（还能手写昵称）；老基础库无 API 照旧。
     **平台侧配合**：mp 后台「用户隐私保护指引」需声明「收集你的昵称、头像」，没声明的先去声明（社区同类案例的高频根因）。
  3. **全拦触摸干扰原生组件**：浮层根节点原来 `catchtouchstart/move/end/cancel` 全拦；
     catch 会阻断原生组件的事件链，在部分机型上是点击失灵的常见嫌疑。
     → 修法：收敛为只 `catchtouchmove`（防滚动穿透必需）；触摸漏进画布也无副作用——
     游戏已被暂停 + 停帧，且四个 `onTouch*` 处理器加了 `pfOpen` 门禁，浮层开着绝不喂给游戏。
  4. **键盘推页**：默认 `adjust-position` 会把整页（含 canvas）上推，收起后可能不复位，后续点击全部落空。
     → 修法：`adjust-position="{{false}}"` + `bindkeyboardheightchange` 自行给卡片让位（`pfPadBottom`），收起复位。
- **兜底（就算还失灵，用户也有路走）**：
  - 头像按钮 `bindtap` 后 1.6s 没拿到 `chooseavatar` 回调 → 判定原生面板没出，**两次后**浮层内提示
    「选不了微信头像也没关系，直接写昵称出发」（头像可选，昵称才是必填）；
  - 卡片底部常驻一行淡色提示，第一次点击就看得见退路；
  - `type="nickname"` 的 `bindnicknamereview` 接住审核不过的情形，提示换一个而不是静默。
- **验证**：`tests/dusk-profile-gate.test.js` 42 → 76 项（N/O/P/Q/R/S/T/U 八组新契约），全部通过；
  引擎 bundle 零改动；`verify_migration.py` 67/67。
- **通用教训**：**canvas 页面上的原生组件（头像面板/键盘/隐私弹窗）与持续渲染的 WebGL 循环存在资源竞争**。
  在 canvas 页面弹任何需要原生接管的浮层前，先把画布停了；再补上隐私预检与「点了没反应」的可视化退路。
