# 一路向晚 · 里程榜（Dusk Leaderboard）

> 这份文档的目标是**可复用**：换个游戏、换个榜单，照这里的口径与清单走一遍就能落地，不用重新踩坑。
> 记录时间：2026-12-12 · 版本 1.64.2

---

## 1. 为什么先确认身份，再做榜单

榜单的本质是「**一个稳定的人** + **一个可比的数**」。人认不准，榜单就是假的。所以动手前先回答三个问题：

| 问题 | 本项目答案 | 位置 |
|---|---|---|
| 有没有统一入口，让用户先补齐头像昵称？ | 有。缺任一就 `reLaunch` 到完善资料页，填完**原路返回并保留 query** | `utils/profile-guard.js`（注入 84 页） |
| 有没有唯一标识，保证一个人只算一条？ | 有。`wx.login → /couple-api/login → jscode2session → openid → users.id` | `utils/global-profile.js` + 服务端 `users` 表 |
| 从分享链接直达的页面会不会绕过门禁？ | **会**。全屏游戏页是门禁豁免页，必须自己补一次身份 | `packageDusk/pages/play` |

**结论**：前两条已成立，第三条必须由游戏页自己兜。做法是进游戏时静默调一次 `ensureIdentity()`
（本地资料完整就推到服务端，不完整就什么都不做），**失败不阻断游戏**。

> 通用教训：门禁只能保证「用户填过」，不能保证「服务端有」。凡是跨页、跨端、可被分享直达的场景，
> 都要在真正用到身份的地方再确认一次，而不是相信上游一定做过。

---

## 2. 数据模型

两张表，都在 `src/db.js` 里以**加法式迁移**加入（`CREATE TABLE IF NOT EXISTS` + `schema_migrations` 版本 `009_dusk_rank`）。

```sql
CREATE TABLE dusk_best (            -- 每人一条，榜单只查这张
  user_id      INTEGER PRIMARY KEY,
  best_dist    INTEGER NOT NULL DEFAULT 0,
  runs         INTEGER NOT NULL DEFAULT 0,
  first_at     INTEGER NOT NULL DEFAULT 0,
  updated_at   INTEGER NOT NULL DEFAULT 0,  -- 最佳成绩「达成时间」，并列时的先后依据
  last_at      INTEGER NOT NULL DEFAULT 0   -- 最近一次游玩时间
);
CREATE INDEX idx_dusk_best_rank ON dusk_best(best_dist DESC, updated_at ASC, user_id ASC);

CREATE TABLE dusk_runs (            -- 每局明细，用于局数与后续「本周榜」
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL,
  dist       INTEGER NOT NULL,
  lit        INTEGER NOT NULL DEFAULT 0,
  cause      TEXT    NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_dusk_runs_user ON dusk_runs(user_id, id);
CREATE INDEX idx_dusk_runs_time ON dusk_runs(created_at);
```

**为什么要拆两张表**：榜单是最高频的读操作。如果每次都 `GROUP BY user_id` 扫明细，
随着局数增长会越来越慢。`dusk_best` 一人一行，榜单查询的成本只跟**上榜人数**有关，与总局数无关。

**为什么 `updated_at` 只在破纪录时才更新**：它是并列时的排序依据。如果每局都刷新，
同分玩家的先后会随「谁最近玩过」不断跳动，名次看起来像在乱跳。只在破纪录时写，名次才稳定。

---

## 3. 名次算法

```sql
rank = 1 + COUNT(*) FROM dusk_best
       WHERE best_dist > :mine
          OR (best_dist = :mine AND (updated_at < :my_at OR (updated_at = :my_at AND user_id < :me)))
```

三层排序键，**完全确定**：里程降序 → 先达成者靠前 → `user_id` 兜底。

没有用 `RANK()` 之类的窗口函数，因为 better-sqlite3 带的 SQLite 版本不保证支持，
而这个写法在任何版本上都能跑，且在有索引时就是一次范围计数。

**`rankDelta = prevRank - rank`**：正数表示这一局之后名次前进了几位，0 表示没动。
这是「进步了榜单就跟着变」在界面上的具体呈现。

---

## 4. API 契约

全部挂在 `/couple-api` 鉴权中间件**之后**（`req.user` 已注入），路径 `/couple-api/dusk/*`。

### POST `/couple-api/dusk/score`

请求：`{ "dist": 1240, "lit": 7, "cause": "night" }`

| 字段 | 规则 |
|---|---|
| `dist` | 必填，正整数，`1 ~ 30000`；超出直接 400 |
| `lit` | 可选，`0 ~ 9999` |
| `cause` | 可选，去控制字符、去 `<>`、截断 24 字 |

响应 `200`：

```json
{ "ok": true, "dist": 1240, "best": 1240, "prevBest": 900, "improved": 340,
  "isNewBest": true, "rank": 12, "prevRank": 15, "rankDelta": 3, "total": 88, "runs": 7 }
```

错误：

| 码 | HTTP | 含义 |
|---|---|---|
| `UNAUTHORIZED` | 401 | token 无效/过期（客户端会自动重登一次） |
| `BAD_REQUEST` | 400 | 里程为空 / ≤0 / 超上限 / 非数字 |
| `TOO_MANY` | 429 | 同一用户一小时超过 120 次提交 |

### GET `/couple-api/dusk/rank?limit=100`

`limit` 默认 50、上限 100。响应：

```json
{ "ok": true, "total": 88,
  "list": [{ "rank": 1, "id": 3, "nickname": "夜行", "avatar": "/couple-api/files/avatars/u3_ab.jpg", "dist": 1500, "at": 1797000000000 }],
  "me": { "rank": 12, "id": 9, "nickname": "我自己", "avatar": "", "dist": 1240, "at": 1797000000000 } }
```

`me` 独立返回，**即使不在前 100 名也能显示自己的名次**。页面一次拉 100 条，窗口里翻得完。

### GET `/couple-api/dusk/me`

返回个人最好成绩、名次、局数、最近游玩时间；没跑过时 `me: null`。

### 三条硬约束

1. **`openid` 永不出现在任何响应里**（有测试断言守着）；
2. **`avatar` 只放行本站相对路径与 `https://`**，避免把任意协议塞进客户端；
3. **昵称为空时服务端兜底为「旅行者」**，客户端再兜一层「旅人」+ 首字占位——
   两层都要有，因为历史数据可能为空，而榜单上出现空白行比显示兜底名字更糟。

---

## 5. 前端交互契约

小程序**不能**从画布里调起转发（`wx.shareAppMessage` 是小游戏 API），转发只能由页面上的
`<button open-type="share">` + `onShareAppMessage` 完成。所以游戏页的结算与分享都在 WXML 里：

```
跑完 → 等 420ms（把画布上的结算字整个盖住）
     → 一张「写给暮色的明信片」         村落 · 日落 19:20
        把半座山谷，走成了灯
        屋顶上有猫，烟囱里有晚饭
        842 米 / 拾光 63 / 点灯 14
        今夜第 12 名 · 共 184 位旅人
        [寄一张明信片]  ← 原生转发，标题与路径带 d/l
        [看里程榜] [再走一程]
     → 半屏榜单（固定窗口 7 行，右侧滑条，最多 100 人）
        我的最好 842 米 · 第 6 名
        [6 林间有风 1005 米]  ← 自己在榜内时描边高亮
```

关键设计：

- **结算文案按里程分档**（`moodLine`），地名小句取自 `zones.js` 的同一句；页面只镜像展示字符串；
- **先出里程、后补名次**：`over` 一到先把数字备好，提交回来再补「第 N 名 · 共 M 位」。
  断网的人也能看到自己跑了多少，而不是「什么都没有」；拿不到名次就不编数字；
- **明信片分享**：`onShareAppMessage` 只在**结算态**且里程 > 20 米时带 `from=share&d=…&l=…`；
  跑动中从右上角菜单分享，只给通用文案，不夹带上一局数字；
- **再走一程**：直接调 `game.again(seed)` + `world.snap()`（与画布「轻触再走一程」同一条路），
  并等满画布要求的 0.9 秒；`state → intro` 仍会自动收起明信片；
- **榜单固定窗口**：窗口恒为 7 行（7 × 104rpx = 728rpx），列表在内部滚动，版式不随人数变化；
- **右侧滑条**：`bindscroll` 用 `scrollTop / (content - viewport)` 求比例，换算成 rpx 的
  `top / height`；静止 1 秒淡到 35% 透明度，不抢名单；可按住拖动（`catchtouchmove`），
  手指纵坐标按窗口高度反算 `scrollTop`；
- **滑条 / scroll-top 都是数据驱动**：拖动时若算出的值与当前值相同，会 +1px 再写一次，
  否则 `scroll-top` 属性不变、列表不跟手；重开榜单时在 0/1px 之间微调，保证回到顶部；
- **`state → run/intro` 自动收起**结算与榜单（`again()` 走 `title → intro`，会发 `state` 事件）；
- **全部用 `hidden` 切换，不用 `wx:if`**：canvas 页面反复增删节点容易触发 `removeTextView:fail`；
- **`over` 的处理必须延后到 `setTimeout(0)` 且内部自带 `try/catch`**。
  因为 `over` 是在 `game.update()` 的帧循环里同步 `emit` 的，万一处理函数抛错，
  会被 app 的 frame 捕获器记成「画面异常」——**排行榜的小毛病会变成游戏的显性故障**。
  而一旦延后，外层 `try` 就接不住了，所以回调内部必须自己兜；
- **`autoplay`（演示模式）不弹结算、不提交成绩**：机器人跑出来的里程不该出现在人的榜单上。

---

## 6. 部署清单（照做即可）

```bash
# 0) 备份（务必先做；app.db 有 WAL，用 .backup 而不是直接 cp）
ssh point@<host> 'cd ~/couple && TS=$(date +%Y%m%d%H%M%S) && mkdir -p backups/dusk-$TS && \
  cp -p src/app.js src/db.js backups/dusk-$TS/ && \
  sqlite3 data/app.db ".backup \"backups/dusk-$TS/app.db\""'

# 1) 传文件：src/dusk.js（新增）、src/db.js、src/app.js
scp src/dusk.js src/db.js src/app.js point@<host>:~/couple/src/

# 2) 重启（迁移在建表时自动执行，幂等）
ssh point@<host> 'sudo systemctl restart couple && systemctl is-active couple'

# 3) 自测（用临时账号，跑完自删，不污染真实榜单）
ssh point@<host> 'cd ~/couple && set -a && . ./.env && set +a && node /tmp/selftest_dusk.js'
```

**改 `app.js` / `db.js` 这类大文件时，务必用字节级插入**（在锚点处插字符串），不要整文件重写：
这两个文件行尾是 **混合的 CRLF / LF**，整文件重写会把整个文件标成改动，diff 无法审阅，
日后再看历史也查不出真正改了什么。

挂载位置很关键：

```js
// 鉴权中间件之后（req.user 就绪）
app.use('/couple-api/dusk', require('./dusk').router);
// 但在 resolveSpace 之前 —— 里程榜与「关系空间」无关，不该受空间解析影响
```

---

## 7. 排错表

| 现象 | 判读 | 处理 |
|---|---|---|
| 结算条只显示米数、没有名次 | 提交失败（断网/401/429） | 看 `barPending` 是否已回落；401 会自动重登一次重试 |
| 榜单一直「正在点灯」 | `fetchRank` 未返回 | 检查 `https://hhxpoint.me/couple-api/health`；再看 Nginx 是否把 `/couple-api` 指到 5011 |
| 名次突然整体跳动 | 并列排序被破坏 | 确认 `updated_at` 只在**破纪录**时更新 |
| 榜单里出现空白名字 | `users.nickname` 为空 | 服务端兜底「旅行者」，客户端再兜「旅人」；两处都要保留 |
| 榜单出现 `openid` | 隐私泄漏 | 立即回滚，只用 `dto()` 组装响应 |
| 提交 400 | 里程超范围或非法 | 看 `MAX_DIST=30000`；服务端只信合理区间，这是最低成本的防作弊 |
| 提交 429 | 频率限制 | 同一用户 120 次/小时；正常一局 30~60s，不会误伤 |
| 游戏出现「画面异常」且与榜单同时 | `over` 处理抛错进了帧循环 | 确认处理逻辑仍在 `setTimeout(0)` 内且自带 `try/catch` |

---

## 8. 平滑扩展

- **本周榜**：`dusk_runs` 已有 `created_at` 与索引，直接
  `SELECT user_id, MAX(dist) FROM dusk_runs WHERE created_at >= :monday GROUP BY user_id`
  再与 `dusk_best` 同构排序即可，主榜不受影响；
- **好友榜 / 空间榜**：`users` 与 `couple_members` 已有关系，加一个 `WHERE user_id IN (...)` 即可；
- **反作弊升级**：目前只做范围与频率。若要更严，可要求客户端带 `seed` 并由服务端重放校验，
  但那需要引擎可复现（`seed` 已在 `result` 里），属于下一阶段。

---

## 9. 回归清单

```bash
node tests/dusk-rank-ui.test.js                 # 48 项：页面逻辑（桩，含滑条/分享/重开）
DUSK_TEST_TOKEN=… node tests/dusk-rank-live.test.js  # 19 项：真实链路
node tests/dusk-canvas-query.test.js           # canvas 查询（防止改坏加载）
node tests/profile-guard.test.js               # 门禁豁免
python verify_migration.py                     # 结构一致性
```
