# 我们的小火苗（`packageCouple`）提审包下线记录 · 2026-12-30（v1.66.0）

## 一句话结论

因为「小火苗」涉及社交/UGC 笔记类目审核风险（此前个人主体「社交-笔记」曾被拒，见 `docs/compliance/REVIEW-NOTE.md`），**自 `1.66.0` 起仅在提交审核/发布的微信小程序包中下线小火苗**：

- 代码不删：`packageCouple/` 全部源码原样留在仓库和本地。
- 后端不停：`couple.service`（`127.0.0.1:5011`，`/home/point/couple/`）继续以 `active` 运行。
- 数据库不动：线上 `/home/point/couple/data/app.db` 与 `uploads/` 原封不动，用户数据持续保留且可继续写入。
- 数据做了三副本备份，并做了真实的「从公开仓加密包解密 → 校验哈希 → 解 SQLite → 逐表行数与逐文件 SHA-256 核对」恢复演练（结果 PASS）。

---

## 1. 下线范围（只动提审包的前端入口和分包注册）

| 改动点 | 具体做法 | 文件 |
|---|---|---|
| 分包从提审配置移除 | 从 `app.json` 的 `subPackages` 移除 `packageCouple`（15 个页面），所以提审包里根本没有小火苗页面路由，直接 `navigateTo` 也打不开 | `app.json` |
| 上传忽略目录 | `packOptions.ignore` 增加 `{ "type": "folder", "value": "packageCouple" }`（双保险，防止目录被当主包资源塞进去） | `project.config.json` |
| 备份目录不进包 | `packOptions.ignore` 同时增加 `{ "type": "folder", "value": "backups" }`，避免 1.9MB 加密备份包被打进小程序主包导致超包/体积膨胀 | `project.config.json` |
| 首页入口隐藏 | 首页顶部「我们的小火苗」卡片加 `wx:if="{{coupleEnabled}}"`，`coupleEnabled` 绑定 `COUPLE_SOCIAL_ENABLED`（当前 `false`）；`goCouple()` 加了软拦截和 toast 兜底 | `pages/index/index.wxml` / `.js` |
| 前端开关 | `COUPLE_SOCIAL_ENABLED: false` | `utils/feature-flags.js` |
| 个人中心去社交字样 | 个人中心资料说明改为「已同步到一路向晚、蟹蟹你和里程榜」，不再展示「小火苗」字样；旧的「个人中心 / 小火苗通用」表单面板替换为统一资料弹层 | `pages/user/user.wxml` / `.js` |

### 为什么**绝不停掉** `couple.service` / 改服务端接口

`couple.service` 是共享后端，除了小火苗自己的 `/me`、`/spaces`、`/chat` 等接口外，还同时承载：

1. 全局头像昵称登录：`POST /couple-api/login`、`GET /me`、`POST /profile`（一路向晚、蟹蟹你、个人中心、题库都在用）。
2. 头像静态文件：`/couple-api/files/avatars/*`（排行榜上的头像 URL 指向这里）。
3. 蟹蟹你里程榜：`/couple-api/crab/*`。
4. 一路向晚里程榜：`/couple-api/dusk/*`。
5. 二手市场 / 题库等其他 `/trade-api`、`/exam` 相关服务。

下线后实测：`https://hhxpoint.me/couple-api/crab/public` 返回 **HTTP 200**，数据库 `users=58` 条记录正常可读，`systemctl is-active couple` 为 `active`。

### 下线时移除的 15 个小火苗页面（`packageCouple`）

`spaces/spaces`、`create/create`、`join/join`、`home/home`、`bind/bind`、`chat/chat`、`profile/profile`、`timeline/timeline`、`timeline-edit/timeline-edit`、`anniversary/anniversary`、`anniversary-edit/anniversary-edit`、`listen/listen`、`draw-guess/draw-guess`、`gomoku/gomoku`、`intro/intro`。

页面清单另存于 `tools/couple-offline-pages.json`，供一键恢复脚本原样加回（位置在 `packagepdf` 分包之前，与原先一致）。

---

## 2. 一键开关（幂等）

在仓库根目录执行：

```bash
node tools/couple-offline.js status   # 查看当前状态（JSON）
node tools/couple-offline.js on       # 恢复小火苗分包注册 + 去掉上传忽略 + 前端开关置 true
node tools/couple-offline.js off      # 再次下线（只在提审包层面）
```

`off` / `on` 只修改 `app.json`、`project.config.json` 的 `packOptions.ignore` 和 `utils/feature-flags.js` 里的布尔值，**绝不删除或修改 `packageCouple/` 里的任何源码文件**。

恢复（`on`）之后如果要提交含小火苗的包，注意它又回到社交类目审核范围（这正是本次下线的原因）；恢复纯本地/非提审调试时也可以用微信开发者工具的「本地设置 → 预览时包含未打包文件」或临时本地 `on` 来调试，上传前再 `off`。

---

## 3. 数据备份详情（稳健三副本）

- 备份时间：`2026-12-30 21:36:45 +0800`
- 快照方式：远端 Python `sqlite3` **在线 backup API**（`src.backup(dst)`），避免 WAL 模式只拷主库文件丢事务；备份后立即跑 `PRAGMA integrity_check`（结果 `ok`）。
- 备份内容：
  - SQLite 一致性快照 `app.db`（全库 19 张表完整保留）
  - 小火苗 10 张表全量 JSON 导出 `couple-tables.json`（`users 58`、`couples 31`、`couple_members 35`、`pets 31`、`interactions 113`、`checkins 19`、`messages 89`、`diaries 3`、`anniversaries 4`、`voice_messages 8`）
  - 媒体目录 `avatars`、`diaries`、`voices` 共 **34 个文件 / 1,968,639 字节**，每个文件都算了 SHA-256
  - 小火苗 10 张表的建表 SQL `schema-couple.sql`

### 三处留存位置

1. **公开 git 仓（加密）**：`backups/couple-offline-20261230-213645/couple-offline-20261230-213645.tar.gz.enc`（AES-256-CBC + PBKDF2 200,000 轮；SHA-256 `6ab418feac564bd4aac27fe44203c8856379c22d23d3f52c1f959e0794f76d8a`）。
2. **服务器（明文，0600）**：`/home/point/couple/backups/offline-20261230-213645/payload.tar.gz`（旁边还有展开后的 `payload/` 和 `schema-couple.sql`）。
3. **本地非 git 目录（明文）**：`D:/00-Workspace/Projects/_live/backups/couple-offline-20261230-213645/couple-offline-payload.tar.gz`。

### 密码存放与隐私红线

- 密码只放在 `D:/00-Workspace/Projects/_live/.secrets/couple-offline-20261230-213645-pass.txt`（0600），**绝不写进仓库、文档或 commit message**。本仓是公开仓，聊天/语音/照片/openid 属于双人私密内容，明文进 git 等于公开泄露，这一点是硬红线。
- 完整解密命令、哈希值、安全解包校验脚本和线上恢复步骤，见备份目录内的 [`README.md`](../../backups/couple-offline-20261230-213645/README.md)（仓库内文件路径：`backups/couple-offline-20261230-213645/README.md`，仅本机查看，上传包忽略）。

### 恢复演练结果（不是只写了备份就算数）

备份完成后，立刻从准备提交进 git 的那个 `.enc` 文件本身出发做了完整恢复演练：

| 步骤 | 结果 |
|---|---|
| 解密 `.enc` | 成功，解密出的 tar.gz SHA-256 与服务器原始打包值逐字节一致 |
| 解开 tar.gz 并检查 `app.db` | `PRAGMA integrity_check = ok` |
| 全库 19 张表逐表比对行数 | 19/19 全部与备份时一致（含里程榜 `crab_runs=6`、`dusk_runs=51` 等） |
| `couple-tables.json` 10 张表行数比对 | 10/10 一致 |
| 34 个媒体文件逐个比对 SHA-256 | 34/34 一致 |

结果写入 `backups/couple-offline-20261230-213645/manifest.json` 的 `restoreDrill.status = "PASS"`。

---

## 4. 本次一并落地的统一微信头像昵称（配套变更）

配合小火苗下线，头像昵称改为面向个人中心 + 两个跑酷游戏的**统一非阻断名片**：

- 共用组件：`components/profile-sheet/`（主包组件，分包直接引用，`theme` 支持 `warm` / `ocean` / `light`）。
- 入口与提示：
  - **一路向晚（`packageDusk`）**：首次进入若本地/服务端都没有完整资料，弹暮色主题软提示；提供「先逛逛，稍后再填」和右上角 `×` 随时跳过；标题/结算态左下角有头像昵称小胶囊，榜单弹层右上角有「名片」入口，随时可改。
  - **蟹蟹你（`packageCrab`）**：首次进入若本地无完整资料，弹海蓝主题软提示，提供「先直接玩，不填」；标题栏新增名片胶囊（有头像昵称后直接显示头像和昵称），里程榜内「我的名片」一栏可直接修改。已在一路向晚/个人页填过的，进来绝不重复弹，静默调用 `crab-rank.ensureIdentity()` 复用身份。
  - **个人中心（`pages/user`）与首页（`pages/index`）**：订阅 `global-profile` 广播，任何一处改资料本页立即刷新；按钮均打开同一个 `<profile-sheet>`。
- 绝不锁死卡住的技术保障：
  - 保存时同步写本地 `userProfile` 并通过 `subscribe` 立即广播给所有打开的页面，随后**立刻关闭浮层并恢复 WebGL 帧循环**；上传服务端完全在后台异步进行。
  - 浮层打开期间挂起 WebGL 帧循环（Dusk `_pfPaused` 门闩、Crab `_profileLoopPaused` 门闩），避免 `chooseAvatar` 选择器/键盘/隐私授权弹窗在部分机型上被原生画布挡住而点不动；关闭、`onHide`、页面卸载时全部强制恢复。
  - `utils/profile-guard.js` 改为**软守卫**（`guard()` 恒返回 `false`，绝不 `reLaunch` 去 `welcome`），所有页面的旧调用保留兼容，不再强制弹资料页。`/pages/welcome/welcome` 本身保留并改为嵌入统一组件，带多重导航兜底，供需要独立资料页的入口（如题库）继续使用。

测试覆盖：`tests/profile-guard.test.js`、`tests/dusk-profile-gate.test.js`、`tests/global-profile-sync.test.js`。
