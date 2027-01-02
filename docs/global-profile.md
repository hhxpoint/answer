# 全局个人资料同步（个人中心 ↔ 一路向晚 ↔ 蟹蟹你）

> **1.66.0 起**：小火苗已在提审包下线（服务端 `/login`、`/me`、`/profile` 和头像文件接口仍共用 `couple.service`，它们不属于社交页面，继续正常服务）。现在这份资料由 **个人中心、首页、一路向晚、蟹蟹你和两个里程榜** 共用。

> 目标：只填一次微信头像 + 昵称，个人中心和小火苗共用同一份资料；任何一边更新，另一边自动同步；不重复建号。

## 0. 统一组件与非阻断契约（1.66.0 起必读）

- **共用组件**：`components/profile-sheet/`（放主包，分包页面 `usingComponents` 直接引用同一路径；样式隔离 `isolated`）。
  - 属性：`open`（显隐）、`theme`（`warm` 暮色 / `ocean` 海蓝 / `light` 浅色）、`eyebrow`、`title`、`subtitle`、`saveText`、`skipText`、`autoCloseServer`。
  - 事件：`openchange`（`{ open }`，游戏页据此挂起/恢复 WebGL 帧循环）、`saved`（本地已保存并关闭后触发）、`skip`、`close`（`{ reason: 'save'|'skip'|'cancel'|'auto' }`）。
  - 原生能力：`<button open-type="chooseAvatar">` + `<input type="nickname">` + `bindnicknamereview` + `bindkeyboardheightchange`；输入框 `adjust-position="{{false}}"`，用卡片 `margin-bottom` 让位键盘，防止键盘收起后 WebGL canvas 留在偏移位置导致点击落空。
  - 隐私预检：打开时调 `wx.getPrivacySetting` → `needAuthorization` 时 `wx.requirePrivacyAuthorize`；拒绝只提示不锁流程；老基础库无此 API 直接跳过。
  - 跳过头像兜底：点头像 1.6s 无回调计一次失败，连续 2 次提示「头像选不了也可以只用昵称或默认头像保存」。
- **绝不锁人三条铁律**：
  1. 弹层永远带明确跳过文案和右上角 `×`。
  2. `onSave` 同步调用 `gp.saveProfile(...)` 写本地并广播，**立即** `_doClose('save')` 并触发 `saved`；服务端 `pushLocalProfile` 在后台跑，不阻塞关窗。
  3. 游戏页 `onHide` 自动关闭弹层并解除帧循环挂起，杜绝切后台回来卡死。
- **跨页立即同步**：`gp.subscribe(fn)` 发布订阅。`saveLocalProfile` / `saveProfile` / `acceptServerUser` / `clearSession` 都会触发广播并同步写 `getApp().globalData.userProfile`。已接入订阅的页面：个人中心、首页、一路向晚、蟹蟹你。
- **服务端头像与昵称同步细节**：
  - 微信 `chooseAvatar` 返回的 `http://tmp/...` / `wxfile://...` 是本地临时文件，现在通过 `readFile` 读成 base64 `data:image/...` 再 POST 到 `/profile`（修复了旧版把 `http://` 一律当远程 URL 丢弃、导致只传昵称不传头像的 bug）。
  - 头像读取失败降级为空，不传 `avatar` 字段（服务端保留原头像），昵称照样 POST。
  - `pushLocalProfile` 改为串行队列（新修改在排队执行时读取最新 `getLocalProfile()`），并加 `editSeq` 本地编辑代数保护：在途请求发出后若本地又改了资料，旧服务端响应不会覆盖本地新值、也不会清掉 `DIRTY` 标记。调用方有 8 秒封顶超时兜底，绝不吊死页面。

## 0+. 新用户入口级资料门禁（1.67.3 起）

- **判定口径**：`guard.ready()` 即本地 `userProfile` 同时具备 `nickName` 与 `avatarUrl`（冷启动 / 热启动进入分享场景会后台 `gp.syncFromServer()` 拉一次服务端资料补齐本地）。
- **入口分流规则**（`utils/profile-guard.js`，挂载在 `App` 根属性 `profileGuard` 供全站 `getApp().profileGuard.guard()` 调用）：
  1. 资料已完整 → 所有页面直接放行。
  2. **首页 `pages/index/index`**：冷启动自动弹出一次 `<profile-sheet>`（`canAutoPromptHome` / `markHomePromptShown`），保存或跳过都调用 `passThrough()`，切 tab 回来不重复弹，也绝不 `reLaunch` 跳走。
  3. **游戏自有门禁页**：`packageCrab/pages/play/play`（蟹蟹你）、`packageDusk/pages/play/play`（一路向晚）在 `EXEMPT_ROUTES` 白名单内——从分享卡片直达仍留在游戏原页，用各自页面里的 `<profile-sheet>` 询问，填完写全局 `userProfile` 并全站同步。
  4. **自身可填资料或登录页**：`pages/welcome/welcome`、`pages/user/user`、`pages/loginscan/loginscan` 永不拦截跳走（`packageCouple/` 与 `chess/` 自 1.67.5 起均不在提审包注册，也不再保留前缀特判）。
  5. **其余所有非豁免页面**：新用户 `onShow` 里 `getApp().profileGuard.guard()` 返回 `true`（页面据此 `return` 中断 `onShow` 后续加载），`reLaunch` 到主包 `pages/welcome/welcome?from=<encodeURIComponent(完整url)>` 先填资料；保存或点「先跳过，直接进去看看」后 `passThrough()` 并 `reLaunch` 回原始来源页（带全部 query 参数）。
- **热启动再次点分享卡片**：`App.onShow` 命中 `HOT_ASK_SCENES`（`1007/1008/1044/1036/1011/1012/1047/1048` 等）且资料仍不完整时重置 `_sessionPass = false`，保证「本次会话跳过过」的用户点新分享链接仍会再问一次，但同一趟浏览不反复弹。
- **绝不卡死 / 防死循环设计**：
  - `_sessionPass`：welcome 保存或跳过离开前无条件先置 `true`（防循环总开关），回到目标页 `guard()` 直接放行；仅冷启动、热启动新分享场景或新跳去 welcome 才重置。
  - `_redirecting` 去重：并发 `onShow` 只发一次 `reLaunch`；4s 定时器自动复位；`welcome.onLoad` 调 `noteWelcomeShown()` 立即复位。
  - **异常一律 fail-open**：`guard()` 外层 `try/catch` 出错返回 `false` 放行；跳 welcome 的 `wx.reLaunch` `fail` 置 `_sessionPass = true` 原地放行。
  - **回程兜底链**：`from` 经 `sanitizeTarget` 校验（禁止外部 URL、`//`、`\\`、自指 welcome、超长串），非法时回退 `onboard:from` 存储值或首页；`leave()` 先 `reLaunch(from)`，失败退 `switchTab(纯路径)`，再失败或 2s 超时兜底回 `/pages/index/index`；`_left` 标记防重复跳转。

## 1. 单一身份

- 服务端：`https://hhxpoint.me/couple-api`
- 身份：`wx.login` 的 code → 服务端 `users.openid`（唯一）
- 本地缓存键：
  - `userProfile` / `userFirstRegisterAt`：个人中心展示
  - `couple_token` / `couple_user`：服务端登录态（与题库进度同步、里程榜、二手估价鉴权共用，故保留键名以兼容现有登录态）
  - 自 `1.67.5` 起不再写入也不再读取 `couple_space_id` / `couple_spaces_cache`（登录响应中的 `active_space_id` / `spaces` 直接忽略，不再落本地缓存）
- 同步模块：`utils/global-profile.js`

## 2. 流程

### A. 个人中心先注册
1. `pages/user` 选择微信头像、微信昵称
2. 本地立即保存 `userProfile`
3. `globalProfile.pushLocalProfile()`：
   - `wx.login` → `POST /couple-api/login`
   - `GET /me` 判断服务端是否已有资料
   - 头像转 base64 → `POST /couple-api/profile`
4. 服务端返回 `user.id / nickname / avatar`，回写本地 `userProfile`
5. 进入小火苗：`packageCouple/pages/profile` 检测服务端已有完整资料 → 直接 `goNext()`，不重复要求

### B. 小火苗先填写
1. `packageCouple/pages/profile` 保存 → 服务端 `/profile`
2. `globalProfile.acceptServerUser(res.user)` 同步写本地 `userProfile`
3. 回到个人中心 `onShow` 读取同一份 `userProfile`，显示相同头像/昵称

### C. 个人中心已有本地资料，但服务端没有
- 小火苗 profile 页检测到本地 `userProfile` 完整
- 自动调用 `pushLocalProfile()` 把本机资料带到服务端，成功则直接进入 home
- 失败才显示表单，并用本地昵称/头像预填

### D. 游戏页（packageDusk/pages/play）首次进入补资料（硬门禁）
- 画面画好、加载层收起后（`_finish()` 里）判断一次：本地 `userProfile` 不完整就弹「留个名字」浮层，**必须留下昵称才能过去**
- 浮层是纯 WXML 覆盖层（`hidden` 切换）：既盖住画布，也挡住「轻触出发」，游戏不会被误开；**没有「稍后再说」之类的跳过入口**（与欢迎页一致）
- 头像走 `<button open-type="chooseAvatar">`，昵称走 `<input type="nickname">`；昵称必填，头像不选则用 `/assets/default-avatar.png`
- 保存链路与其他页面完全一致：`saveLocalProfile` → `markLoggedIn` → `markDirty` → `pushLocalProfile` → `ensureIdentity`；成功后把本地的临时头像（`http://tmp/...` / `wxfile://...` / 默认图）回填为服务端 `https://` 正式地址（判定只看 `https://`，不能看 `indexOf('http')`，临时路径也以 `http://` 开头）
- 本地没有 ≠ 服务端没有：浮层出现的同时后台 `syncFromServer()` 问一次，服务端若已有完整资料就悄悄收起浮层（换机 / 重装自动带回）；用户一旦动过浮层（选头像 / 输昵称）就不再收
- 兜底：上传最多等 **6 秒**，超时或失败都提示「已保存到本机」并照常放人进游戏——弱网 / 断网不会把人困在浮层里
- 不打扰的情况：只有带 `start/autoplay` 的调试 / 演示参数不拦，以及画面加载失败（只有重试）；**主动退出登录过的人进游戏前同样要留名**。每次进入页面最多问一次（`retry()` 后重新计）

## 3. 防重复与可靠性

- **openid 唯一**：不会重复创建用户
- **in-flight 去重**：`syncPromise`，并发 `onShow`/提交只发一个同步请求
- **先比较后写**：服务端 nickname/avatar 与本地一致时不重复 `POST /profile`
- **头像统一**：本地临时路径读成 base64 上传；服务端返回 `/couple-api/files/avatars/...` 后本地改存绝对 URL
- **失败不丢本地**：网络失败保留本地 `userProfile`，并置 `globalProfileDirty`；下次 `onShow` 先重试上传，避免被服务端旧资料覆盖
- **成功后清脏**：`acceptServerUser` / `pushLocalProfile` 成功后清除 dirty
- **token 失效**：401 清 token → 重新 `wx.login` → 重试请求
- **退出登录**：`clearSession()` 清本地资料 + token + 空间缓存，并设置 `globalProfileLoggedOut`，避免个人中心立刻被自动回填
- **重新登录**：小火苗 `couple-api` 登录成功或已有 token 时清除该标记

## 4. 验证

- 服务端集成测试：`answer-couple-server/tests/profile_sync.test.js`
  - A 保存资料 → `/me` 读同一份
  - B 保存自己的资料 → A 不被覆盖、不新增用户
  - A 只改昵称 → 头像保留、用户 ID 不变
  - 结果：**6 passed / 0 failed**
- 客户端 helper Node mock：`GLOBAL_PROFILE_SMOKE_OK`
- 微信开发者工具预览编译通过

## 5. 边界与限制

- 个人信息以服务端为准；个人中心在编辑状态下不会被远端静默覆盖
- 头像必须通过 `<button open-type="chooseAvatar">` 选择，昵称通过 `<input type="nickname">`
- 服务端可能对昵称做微信内容安全校验；失败时保留本地并提示
- 目前同步发生在页面 `onShow` / 注册保存 / 小火苗首次资料页；不做跨设备实时推送
