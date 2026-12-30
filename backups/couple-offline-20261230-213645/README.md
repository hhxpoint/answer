# 小火苗（我们的小火苗 / `packageCouple`）下线数据备份包 · 2026-12-30

> 为什么加密放仓库：仓库 `hhxpoint/answer` 是公开仓库，而备份里有 openid、双人悄悄话、日记与语音文件，绝不能明文进 git。因此仓库内放 **AES-256 加密包 + 校验清单 + 表结构 SQL**，密码单独离线保存。线上 `couple.service` 与数据库原封不动，本次只是前端提审包下线。
>
> 完整的下线原因、影响边界与恢复方案见 [`docs/ops/couple-offline-2026-12-30.md`](../../docs/ops/couple-offline-2026-12-30.md)。

---

## 1. 本目录文件

| 文件 | 说明 |
|---|---|
| `couple-offline-20261230-213645.tar.gz.enc` | 完整明文数据包的 AES-256 加密文件（1,917,168 字节） |
| `manifest.json` | 加密包/明文包/SQLite 库三层 SHA-256、各表行数、34 个媒体文件总数与大小、恢复演练结果 |
| `schema-couple.sql` | 小火苗 10 张业务表的建表 DDL（仅结构，不含用户数据，可公开查看） |
| `README.md` | 本说明（注意：`project.config.json` 已把整个 `backups/` 目录加入 `packOptions.ignore`，上传小程序时不会打进包里） |

## 2. 加密与哈希（校验用）

- 加密参数：`openssl enc -aes-256-cbc -salt -pbkdf2 -iter 200000 -md sha256`
- 加密包 SHA-256：`6ab418feac564bd4aac27fe44203c8856379c22d23d3f52c1f959e0794f76d8a`
- 解密后 tar.gz SHA-256：`d78b44d89d340ff11e81a1e245dbc2449f67f2a1bc69b9219263415ca22ebb63`
- 内部 `app.db` SHA-256：`c43ddecef902b5f61fcb7260342b6f7411f65b7c963e2fb0a18454943aadf940`（`PRAGMA integrity_check = ok`）

## 3. 解压密码在哪里（不进 git）

密码文件保存在本地非仓库目录（0600 权限）：

```text
D:/00-Workspace/Projects/_live/.secrets/couple-offline-20261230-213645-pass.txt
```

文件内容就是一整行 48 位十六进制密码（末尾换行）。请自行妥善保管该密码文件（建议另存一份到密码管理器或离线 U 盘）；丢失密码将无法解开公开仓里的 `.enc` 文件——若密码丢失，服务器和本地的明文备份仍可兜底。

## 4. 三份明文备份位置（同一时点一致性快照）

| 位置 | 路径 | 状态 |
|---|---|---|
| 服务器明文 tar.gz | `/home/point/couple/backups/offline-20261230-213645/payload.tar.gz`（0600） | 已落盘校验 |
| 本地明文 tar.gz（非 git 目录） | `D:/00-Workspace/Projects/_live/backups/couple-offline-20261230-213645/couple-offline-payload.tar.gz` | SHA-256 与远端一致 |
| 公开 git 仓加密副本 | 本目录 `.tar.gz.enc` | 解密演练 PASS |

### 备份时点（北京时间）

`2026-12-30 21:36:45 +0800`。使用 Python `sqlite3.Connection.backup()` 在线一致性快照（WAL 模式下绝不能用直接复制 `app.db` 的方式，否则会漏掉 `app.db-wal` 里的最新事务）。

## 5. 解压包内部结构与数据规模

解压 `payload.tar.gz` 后得到：

```text
app.db                 SQLite 完整一致性快照（含小火苗全部 10 张表 + 同库的里程榜/题库/交易表，共 19 张表）
couple-tables.json     小火苗 10 张业务表的全量行 JSON 导出（便于不依赖 SQLite 工具直接查阅）
files/
  avatars/             用户头像文件
  diaries/             日记照片
  voices/              语音留言
manifest.json          每个媒体文件的字节数与 SHA-256、全库 19 张表行数、integrity_check 结果
```

小火苗 10 张表行数：`users=58`、`couples=31`、`couple_members=35`、`pets=31`、`interactions=113`、`checkins=19`、`messages=89`、`diaries=3`、`anniversaries=4`、`voice_messages=8`。媒体文件 34 个，共 1,968,639 字节。同库其他业务表（`crab_best` 1、`crab_runs` 6、`dusk_best` 10、`dusk_runs` 51、`exam_user_progress` 49 等）也在 `app.db` 快照里，行数见 `manifest.json`。

---

## 6. 解密与恢复演练（已实测 PASS）

在仓库目录下执行（`<pass_file>` 替换为上面的密码文件路径）：

```bash
cd backups/couple-offline-20261230-213645

# 1) 校验加密包完整
sha256sum couple-offline-20261230-213645.tar.gz.enc
# 应等于 6ab418feac564bd4aac27fe44203c8856379c22d23d3f52c1f959e0794f76d8a

# 2) 解密（Git Bash / Linux / macOS 均可）
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -md sha256 \
  -pass file:<pass_file> \
  -in couple-offline-20261230-213645.tar.gz.enc -out /tmp/couple-payload.tar.gz

# 3) 解开并校验数据库完整性（Windows Python 3.10 不支持 tar filter 参数，用下面安全解包方式）
python - <<'PY'
import tarfile, pathlib, sqlite3
out = '/tmp/couple-restore-check'
with tarfile.open('/tmp/couple-payload.tar.gz', 'r:gz') as tf:
    for m in tf.getmembers():
        p = pathlib.PurePosixPath(m.name)
        assert not p.is_absolute() and '..' not in p.parts, m.name
    tf.extractall(out)
con = sqlite3.connect(out + '/app.db')
print('integrity_check =', con.execute('PRAGMA integrity_check').fetchone()[0])
print('users =', con.execute('SELECT COUNT(*) FROM users').fetchone()[0])
PY
```

### 2026-12-30 实际恢复演练结果（`manifest.json` → `restoreDrill`）

- 从仓库内 `.enc` 解密：成功，解密后 tar.gz SHA-256 与加密前完全一致
- `app.db` `PRAGMA integrity_check`：`ok`
- 全库 19 张表逐表 `COUNT(*)` 与源库快照比对：全部一致
- `couple-tables.json` 10 张表行数比对：全部一致
- 34 个媒体文件逐个 SHA-256 比对：34/34 全部一致
- 演练状态：**PASS**

---

## 7. 需要真正恢复线上小火苗时怎么做（安全顺序）

注意：线上库 `app.db` 是共享库（还存着里程榜、题库进度、交易数据），而且小火苗下线期间**线上库一直在继续跑**，千万不要拿旧快照整库覆盖线上 `app.db`！正确做法：

1. **只恢复前端入口和分包**：在仓库根目录执行 `node tools/couple-offline.js on`（把 `packageCouple` 15 页加回 `app.json` 分包、去掉上传忽略、把 `feature-flags.js` 的 `COUPLE_SOCIAL_ENABLED` 改回 `true`），重新上传小程序即可。因为线上数据一直在原库里没删过，正常情况根本不需要恢复数据库。
2. **如果线上数据真的被误删/损坏**：先把线上当前 `app.db` 再备份一份，然后在本目录用上面的步骤解密，在**临时副本库**上按表恢复缺失行（例如用 `sqlite3` 的 `.mode insert` / `ATTACH DATABASE` 按主键 `INSERT OR IGNORE` 从 `couple-tables.json` 导回），只针对小火苗 10 张表操作，绝不碰 `crab_*` / `dusk_*` / `exam_*` / `trade_*`。
3. 媒体文件（头像/日记照片/语音）如需补齐，把 `files/avatars`、`files/diaries`、`files/voices` 里线上缺失的文件复制回服务器 `/home/point/couple/uploads/` 对应目录，权限保持 `www-data` 可读。
