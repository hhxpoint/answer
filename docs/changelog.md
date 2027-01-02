# 变更历史（Changelog）

> 本文件用于**回溯与追溯**：每次功能上线/修复/文档更新都在这里记录。
> 格式：版本 · 日期 · 类型 · 摘要 · 关键文件 · 验收方式。
>
> 说明：小程序通过 `miniprogram-ci` 上传开发版，版本号递增；「体验版/正式版」在微信公众平台人工设置。
> 服务端与后台的变更单独记录在本文件后部。

---

## 1.67.5 · 2026-12-31 · 交友类目审核清理：下线联机象棋社交分包、清除小火苗代码残留与空间缓存

| 项目 | 内容 |
|---|---|
| 类型 | 提审合规清理与可逆备份下线（不动后端、不动数据库、本地源码不删） |
| 背景 | 提审再被拒「涉及提供交友服务，属个人主体小程序未开放类目」。复盘 `1.67.1`：只删了首页「小火苗」卡片和几处文案，`packageCouple` 分包虽已在包外，但包内仍留着 `chess` 联机对战（实时文字聊天 + LiveKit 实时语音 + 邀请好友 + 棋手身份名片），且首页以「灯神长街」卡片伪装跳转；另有 `packageCouple` 路径特判、`COUPLE_SOCIAL_ENABLED` 开关、`couple_space_id`/`couple_spaces_cache` 缓存写入 |
| 联机象棋整包下线 | `app.json` 移除 `chess` 分包（`chess`/`lobby`/`user_info` 共 3 页），`project.config.json` `packOptions.ignore` 新增 `chess` 目录忽略；首页删除「灯神长街」卡片及 `gochess` 跳转、`app.js` 移除 `chessSocket` 全局字段、`utils/page-share.js` 移除象棋 3 条路由标题。本地 `chess/` 14 个文件原样保留（与备份逐字节一致） |
| 小火苗代码残留清理 | `utils/profile-guard.js` 删除两处 `packageCouple/` 路径特判；`utils/feature-flags.js` 删除无用的 `COUPLE_SOCIAL_ENABLED`；`utils/global-profile.js` 删除 `SPACE_KEY`/`SPACES_KEY` 及登录时 `active_space_id`/`spaces` 落缓存逻辑（保留与题库/里程榜共用的 `couple_token`/`couple_user` 与后端 `/couple-api` 接口地址，后端与数据库零改动） |
| 社交联想文案去敏 | `welcome` 页「先认识一下 / 名片登记 / 留下你的名片 / 全网资料同步」改为「完善个人资料 / 个人资料设置 / 设置头像与昵称 / 保存后自动回到你刚才要打开的页面」；首页与弹层默认标题「名片」改「个人资料」；蟹蟹你、一路向晚「名片/填名片/保存名片」改「资料/填资料/保存资料」；分享标题去掉「一起云散步」「来一起练」「好友的估价单」「棋手名片」等易误解表述（`share.json` 标题改「估价单详情」） |
| 页数变化 | `app.json` 注册页从 76 个变为 73 个；全部 73 页保持「发送给朋友 + 朋友圈 + 分享菜单」全支持 |
| 备份位置与校验 | 仓库外完整备份 `D:/00-Workspace/Projects/_live/backups/social-clean-20261231-154210/`（154 个文件 + `git diff --binary` 全量补丁 + git HEAD/status + `restore.js` 一键恢复脚本 + SHA-256 `manifest.json`）；154 个备份文件读回哈希 0 差异，`packageCouple`（84 文件，`git status` 干净）与 `chess`（14 文件）修改前后逐字节比对 `diff=0`；2026-12-30 数据库与媒体双备份（本地 tar.gz 与仓内加密包）SHA-256 复验一致；线上 `couple.service` 与数据库未触碰 |
| 验收方式 | ① `tests/page-share.test.js`（73 页覆盖 + 禁注册 chess/packageCouple 红线）、`tests/profile-guard.test.js`、`tests/global-profile-sync.test.js`、`tests/dusk-profile-gate.test.js`、`exam-identity`、`exam-share`、`trade_share*` 全部通过；② `verify_page_configs.js` 真实模块 VM 执行 73/73 分享合法；③ 模拟器全量 E2E：`total=73 shareOk=72 bad=0 menuMissing=0`（唯一 `notFound` 为提审包未声明 `tfjsPlugin` 的 `packageAI/pages/loader/index`）；④ 入口拦截 E2E：象棋 3 页 + 小火苗 2 个页面路径 `navigateTo` 全部 `page is not found`，新用户分享卡片落 welcome → 跳过 → 回到原带参 URL 不二次弹回；⑤ 上传 `1.67.5` 分包表确认**无 `/chess/`、无 `/packageCouple/`**，总包 8.9 MB（9,342,952 B），主包 946.8 KB（969,542 B）；E2E 后本地真实资料（昵称「主～次」、原头像、token）已确认原样恢复 |

---

## 1.67.4 · 2026-12-31 · 全站 76 个注册页面全部支持分享给朋友与朋友圈

| 项目 | 内容 |
|---|---|
| 类型 | 分享能力补全与统一兜底 |
| 统一兜底模块 | 新增主包 `utils/page-share.js`（`withShare`）：只补缺方法、不覆盖各页已有自定义分享文案；自动清洗路径（强制 `/` 开头、拒绝 `://` 外链、过滤非法参数值与超长 query），`onShareTimeline` 自动去掉 `query` 前导 `?`、剥离多余 `path`，未单独写朋友圈时自动复用本页好友分享的路径 query / 标题 / 配图；`onShow` 以 `try/finally` 显式开启「发送给朋友 + 朋友圈」菜单 |
| 源码级显式包装（非全局补丁） | 初版曾用 `app.js` 全局替换 `Page` 方案，模拟器实测证明 WeChat 打包器为部分模块绑定内部 `Page` 引用导致漏包（象棋、AI loader），已彻底撤掉全局补丁，改为在 74 个普通分包/主包页面的 `Page(...)` 调用处源码显式包一层 `require(...).withShare(...)`（逐字节还原对比确认除包装外原代码 0 改动） |
| 独立分包特殊处理 | `packageAI`、`packageDetect` 为 `independent: true` 独立分包，禁止引用主包模块，故在页面文件内自包含写 `onShareAppMessage` + `onShareTimeline` + `showShareMenu`（`detect` 已有分享方法保留，只补 `query` 与菜单开启） |
| 默认分享规则 | 未自定义分享的页面默认标题取各页导航栏名称映射，路径带当前页面完整合法 query（房间号、商品 id、曲目 id 等参数原样保留）；名片登记页 `welcome` 与扫码登录页 `loginscan` 外发统一落首页 `/pages/index/index` 避免误导接收人 |
| 既有路径修复 | 原先 5 个 PDF/考研工具页分享 `path` 缺前导 `/`（如 `packagepdf/pages/hash/hash`）由统一清洗自动补正，无需逐处改文案 |
| 验收方式 | ① Node 契约测试 `tests/page-share.test.js` 全过（含 76 页静态覆盖红线），既有 `exam-share`、`trade_share`、`trade_share_page`、`profile-guard` 全过；② Node VM 真实执行 76 个页面模块捕获 `Page` 实参并调用其分享函数，**76/76** 返回合法朋友卡片与朋友圈对象；③ 模拟器全量遍历实测：所有加载出真实页面实例的路由朋友/朋友圈分享断言 `bad=0`、分享菜单开启缺失 `menuMissing=0`（象棋页依赖 LiveKit、AI loader 依赖提审包未声明的 `tfjsPlugin` 等页面在模拟器顶层模块加载即为 `wx://not-found`，属既有现象，其分享代码已通过 VM 实执验证） |

---

## 1.67.3 · 2026-12-31 · 新用户全局资料门禁（任意入口先填名片）+ 保留游戏自有门禁与全站同步

| 项目 | 内容 |
|---|---|
| 类型 | 新用户引导与全局资料同步强化 |
| 全局门禁模块 | 重写 `utils/profile-guard.js` 并在 `app.js` 根属性挂载 `profileGuard`（同时保留 `globalData.profileGuard`），兼容全站 68 处 `getApp().profileGuard.guard()` 既有调用；判定标准为本地 `userProfile` 同时具备昵称与头像，冷/热启动后台 `syncFromServer()` 补齐已登录老用户资料 |
| 分入口拦截策略 | ① 首页冷启动自动弹一次名片浮层（保存或跳过均放行，切 tab 不重弹）；② **蟹蟹你、一路向晚保留原页自有 `<profile-sheet>` 门禁**（加入豁免名单，分享直达不跳走，游戏内填完写全局 `userProfile`）；③ 个人中心、扫码登录、welcome 本身、`packageCouple/` 豁免；④ **其余所有页面**从分享卡片/扫码直达且资料不全时 `reLaunch` 到主包 `pages/welcome/welcome`（达芬奇纸墨风「名片登记」页）先填，保存或跳过后自动 `reLaunch` 回原目标页（完整保留 query 参数） |
| 全站同步 | 复用 `components/profile-sheet` + `utils/global-profile.js` 本地即时保存、`gp.subscribe` 广播与后台串行上送服务端；首页资料条、个人中心、蟹蟹你、一路向晚、里程榜共用同一份昵称头像，任一处填写全站生效 |
| 防卡死 / 防死循环 | 离开 welcome 前先 `passThrough()` 置会话放行标记，回来 `guard()` 直接放行；`_redirecting` 并发去重 + 4s 自复位 + `welcome` 加载即复位；`guard()` 任何异常 fail-open 放行当前页，跳 welcome 失败也直接放行；welcome 回程 `from` 严格路径清洗（拒绝外部 URL / 自指 / 非页面路径），`reLaunch` 失败退 `switchTab` 再退首页（含 2s 兜底定时器）；热启动点击新分享卡片场景对未填资料用户重新问一次 |
| 验收方式 | 契约测试 `tests/profile-guard.test.js` 35 项全过（含全部注册非豁免页源码接入静态检查、`packageCouple` 不上传红线）；模拟器真实自动化 E2E（`profile_entry_e2e.js`，全程 mock `couple-api` 不污染真实服务端账号、测后恢复原缓存）16 项断言全过：分享直达公考页跳 welcome 填完自动回原页且 2.5s 无二次弹回、已填资料直达朗读练习页放行、蟹蟹你原页弹层保存后首页与个人中心同步同一昵称、一路向晚原页弹层可关且解除暂停、首页跳过之后自由浏览不弹回；`dusk-profile-gate` 12/12、`global-profile-sync` 与语音 `node --test` 3/3 通过 |

---

## 1.67.2 · 2026-12-31 · 朗读原声/我的录音波形全动态化 + A/B 自动接力修复

| 项目 | 内容 |
|---|---|
| 类型 | 交互动效增强 + 跟读 A/B 接力缺陷修复 |
| 动态波形组件 `wave-stage` | 新增分包组件 `packageSpeech/components/wave-stage/`（达芬奇纸墨朱砂风）：由定时器直接驱动柱高与状态（规避模拟器/后台 WebView 对 CSS `scaleY` 合成的节流），替换静态波形条 |
| 五类真实联动动效 | ① **待机行波呼吸**：未播放时 48 桶真实能量包络随行进正弦波缓慢起伏（110ms 步进 + 柱高平滑过渡），非装饰性假动画；② **播放推进**：游标推进 + 游标附近高斯波峰带朱砂高亮（`wb-hot`）与阻尼波动、已过波柱染实墨（`wb-played`）、未播波柱退为浅褐（`wb-rest`），卡片激活朱砂细框、非激活侧降透明度；③ **点击定位起播**：点击波形任意位置按比例 `seek` 原声/录音并从该处播放；④ **录音纸带**：录音中波柱流以右端游标为纸带入口实时滚动（语节包络形态），停止后解码真实录音能量包络替换；⑤ **A/B 接力与整篇联动**：A 原声播完自动切 B 我的录音并同步切换标题状态胶囊与波形高亮，整篇模式 80 桶大波形同样支持 |
| A/B 接力缺陷修复 | 修复 `practice.js` 分段结束回调误写 `that.data.myAudio`（`data` 无此字段，实为 `that.myAudio`）导致 A 播完永远接不到 B、落入「已暂停」的问题；并为 A→B 切换 260ms 间隙内的异步 `onPause/onStop` 回调加阶段守卫，避免迟到事件清掉 B 阶段高亮 |
| 验收方式 | 模拟器真实自动化 E2E（`wave_anim_qa.js`）15 项断言全过：静止态 0.9s 内 42/48 根柱变化且画面 469px 像素变化；原声进度推进与朱砂热点出现；真实点击波形中部从 `69.7%` 起播；录音纸带 32/48 根实时滚动、停录解码出真实包络；我的回放高亮联动；A/B 自动接力到 `B 我的录音`；整篇 80 桶联动播放。逐张截图视觉复核状态胶囊单行不折行、2×2 按钮横纵等距保持 `10px`；`node --test` 语音三件套 3/3 通过 |

---

## 1.67.1 · 2026-12-31 · 达芬奇手账风全面改版 + 提审包交友社交残留彻底清除（小火苗模块已修改好）

| 项目 | 内容 |
|---|---|
| 类型 | 审核驳回修复（个人主体「涉及提供交友服务」类目提示）+ UI/UX 审美统一重构 |
| 小火苗彻底移除（核心修复） | 1.66.0 仅用 `wx:if="{{coupleEnabled}}"`（`false`）隐藏首页入口，但 WXML/JS 源码仍随主包编译上传，内含「我们的小火苗」「和重要的人，一起养一只」「双人空间暂未开放」及 `/packageCouple/pages/spaces/spaces` 等字符串，触发机审「涉及提供交友服务」。本次将 `pages/index/index.{wxml,js,wxss}` 中小火苗入口节点、`goCouple` 跳转、`coupleEnabled` 字段、`profileGuard` 联动及样式**整段源码物理删除**，同步清理 `utils/feature-flags.js`、`utils/global-profile.js`、`packageExam/utils/share.js` 注释中的相关字样；全量扫描 `app.json` 所有已注册主包/分包源码，`packageCouple` / `小火苗` / `交友` / `情侣` / `恋爱` / `双人空间` **命中数为 0**。`app.json` 不含 `packageCouple` 分包，`project.config.json` 上传忽略 `packageCouple` 与 `backups`；**本地源码目录、`couple.service` 与数据库保持不动** |
| 达芬奇手账审美（对标 hhxpoint.github.io Codex 页） | 色板严格限定暖纸 `#f5efe1` / 高光纸 `#fbf8f0` / 深纸 `#efe7d4` + 铁胆墨 `#2a241b` / 柔墨 `#5a4f40` / 棕褐 `#6e6250` + 朱砂 `#b73519`（仅用于 No./Fig. 编号、小方印、主录音按钮与跟读波形，占比极低）；全部实色纸面 + 外 1rpx / 内 5rpx 双线细框 + `4rpx` 直角微圆 + `4rpx` 零模糊纸影；清除全部粉蓝渐变、毛玻璃 `backdrop-filter`、彩色发光阴影与所有 `-glow` 绝对定位光晕节点（根除真机合成层重影与半透明圆角叠影）；文案体系采用衬线中文标题 + Georgia 斜体拉丁注脚 + 等宽大写眉标；原生导航栏底色同步改为 `#f5efe1` 连贯通体纸面 |
| 纯代码手绘线稿图标（零 AI 位图、零网络字体/图片） | 用 `ink-editorial-design/scripts/sketch.mjs`（`sline/scircle/gearD`）+ `sharp` 生成：首页 `assets/codex/` 手绘书卷（带朱砂书签）、天秤（Libra）、圆规与作图弧、声学名喇叭与声波弧、星象环弯月、等角螺线鹦鹉螺壳及啮合齿轮图版 `plate-gear.png`；朗读分包 `packageSpeech/assets/` 收藏星（朱砂实/墨线空心）与发声传播图版 `plate-voice.png`；全部本地 PNG 打包，无 emoji 图标与网络请求 |
| 首页与朗读三页重构 | 首页：手稿页眉 `CODEX DE OFFICINA · c. 1r` + 齿轮图版 + 六张统一 `.entry-card`（保留 `.speech-entry` 等原类名）+ 装裱 swiper 图版 + 双线 motto 印签卡 + 三列算术文本标本格（旧图标灰度化）+ 希腊字母 α–θ 旁注工具表；朗读首页：卷首声学图版、方角细线分类片（激活实墨）、标本卡 `No. 01` 编号 + 星标 PNG + 朱砂左边线英文引文 + 三枚等距按钮（逐句跟读为唯一实墨主按钮）；精听页：双线卡片、墨底 `.player-dock` 实色播放台（朱砂进度细线、方角语速片）；练习页：墨/朱方柱双波形对比、2×2 等距网格按钮、唯一朱砂实色录音 CTA（录音中转为实墨） |
| 严格等距实测（模拟器 `getBoundingClientRect`） | 六个精选入口间距 `[12,12,12,12,12]` px（`maxSpread=0.000`，`24rpx`），宽 `362px`、左 `14px` 完全一致；三列标本格横/纵间距均为 `10px`（CSS Grid 固定行列间距）；朗读首页卡片间距 `12px`；播放台三按钮左右间距 `[10.86,10.86]` px；练习页 2×2 按钮网格横/纵间距均为 `10px`（修正百分比 flex 分配导致的横 10 纵 8 差异） |
| 回归与上传验证 | 单测 `speech-api` / `speech-metrics` / `speech-store` 全部 PASS（本地 `profile-guard` 守卫断言同步验证）；模拟器真实点击验证：`.speech-entry` 点击直达朗读首页、星标收藏切换并还原、「逐句跟读」按钮进练习页、分类筛选、点句高亮/0.75x 变速/单句循环；跟读与整篇原声+我的波形均非空；`cli upload` 上传开发版 **1.67.1** 成功（总包 9.3 MB / 9,790,407 B，主包 937.6 KB / 960,128 B，`packageSpeech` 88.2 KB / 90,266 B，24 个分包列表不含 `packageCouple`） |

---

## 1.67.0 · 2026-12-30 · 英文朗读发音分包（PGC 动态下发 + 原声 AB / 波形对比 + 零模型对齐）

| 项目 | 内容 |
|---|---|
| 类型 | 新增功能分包（纯 PGC 内容下发 + 本机录音，零大模型、无社交 UGC、录音不上传） |
| 分包页面 | `packageSpeech`（`home` 列表与分类/收藏/同步状态、`player` 原声播放 + 逐句同步高亮 + 单句循环 + 0.6–1.0 变速 + 音标与发音要点、`practice` 逐句跟读/整篇朗读本地录音 + 原声 AB 连播 + 双波形节奏对比 + 自评清单 + 最近 8 次整篇历史） |
| 动态下发 | 内容全部由 `https://hhxpoint.me/couple-api/files/speech`（服务器目录 `/home/point/couple/uploads/speech`）下发：`index.json` 服务端时间戳 `version` + 客户端 `?_=<ts>` 破 CDN 缓存 + `INDEX_TTL=20s` 自动重拉；音频文件名带 mp3 sha256 前 10 位、详情 JSON 带内容哈希 `rev`，URL 即缓存键；本地 LRU 120MB 音频缓存 + 在线 URL 流式播放兜底（原声下载完成前先播在线源） |
| 一键发布（免重传小程序） | `python tools/speech_publish.py` 或 `node tools/speech-publish.js`（支持 `--dry-run` / `--only id1,id2` / `--force-align`）：服务器端零模型音节-静音谷波束 DP 对齐（`tools/speech-content/align.py`）→ 对齐缓存复用 → tar.gz SFTP 原子覆盖式解包 → 公网 HTTPS 校验 index 版本与全部详情/音频 HEAD 200。紧急上下线开关 `node tools/speech-offline.js on/off/status` |
| 上线测试篇目 | Sonnet 18（莎士比亚十四行诗）、The Road Not Taken（弗罗斯特）、The Gettysburg Address（葛底斯堡演说）、Stopping by Woods（LibriVox 经典朗读）+ 另一朗读者版本（用于验证动态新增）；每句含中文释义、发音要点、音节数；现网 `index.json` 共 5 篇 |
| 实测踩坑修复 | ① 模拟器 `USER_DATA_PATH` 为 `http://usr/...`，原声缓存本地路径被 `indexOf('http') === 0` 误判为远程地址而跳过波形解码 → 改为仅判断 `_origLocal` 非空并加失败重试；② 逐句时长缺失导致 `duration.toFixed` 报错 → `loadData` 统一由 `end-start` 归一化 `duration/wpm`；③ 录音在途切换页签/退出时回调改已卸载页 → `_unloaded` 守卫 + 退出停录音毁播放器 |
| 模拟器 E2E 经验 | 项目目录内（尤其 `tools/`）写入文件会触发开发者工具重编译并把模拟器跳回首页 → 发布脚本从仓外暂存目录 `python -B` 运行、不污染仓库 `__pycache__`；模拟器内 `writeFileSync` 写大 ArrayBuffer 超 `evaluate` 10s 内部超时 → 由 Node 直接写入宿主机模拟器 `WeappFileSystem/.../usr` 目录只传路径；E2E 异步用 `execFile` 不用 `execFileSync`（阻塞事件循环会断 automator WS） |
| 关键文件 | `packageSpeech/**`、`app.json`（仅 `packageSpeech` 分包段）、`pages/index/*`（仅 `.speech-entry` 入口与 `goSpeech`）、`utils/feature-flags.js`（`SPEECH_ENABLED`）、`tools/speech-content/*`、`tools/speech_publish.py`、`tools/speech-publish.js`、`tools/speech-offline.js`、`tests/speech-*.test.js` |
| 验证 | Node 单测 `speech-api.test.js` / `speech-metrics.test.js` / `speech-store.test.js` 全部 PASS；微信开发者工具模拟器 E2E 全通过：原声播放/变速 0.85x/单句循环/高亮索引、跟读与整篇录音解码出 48/80 桶非空波形、节奏对比与历史列表、AB 状态切换；**后端新增第 5 篇 `stopping-by-woods-alt` 后原小程序首页实例免重编译自动刷出 5 篇（`webviewId=14` 不变）**；主包首页入口点击直达 `packageSpeech/pages/home/home`；E2E 脚本归档于 `tools/speech_e2e.js`，截图存 `_live/speech-raw/e2e-shots/`；`cli upload` 上传开发版 **1.67.0** 成功（总包 9.2 MB / 9,688,476 B，`packageSpeech` 52.5 KB / 53,724 B；体验版在公众平台人工设置） |

---

## 1.66.0 · 2026-12-30 · 小火苗提审包下线 + 全局头像昵称软登录与跨页即时同步

| 项目 | 内容 |
|---|---|
| 类型 | 合规下线（仅提审包）+ 统一资料组件 + 数据备份 |
| 小火苗下线范围 | 仅从 `app.json` `subPackages` 移除 `packageCouple`（15 页）、`project.config.json` `packOptions.ignore` 忽略 `packageCouple` 与 `backups`、首页入口按 `COUPLE_SOCIAL_ENABLED`（`false`）隐藏；**源码不删、`couple.service` 不停、线上数据库不动** |
| 一键恢复 | `node tools/couple-offline.js on`（页面清单存于 `tools/couple-offline-pages.json`） |
| 数据备份 | AES-256 加密备份入公开仓 `backups/couple-offline-20261230-213645/`（10 张表全量行 JSON + SQLite 在线一致性快照 + 34 个媒体文件）；密码仅存本地 `_live/.secrets/`；服务器与本地另有明文副本；恢复演练 PASS |
| 统一资料组件 | 新增主包组件 `components/profile-sheet/`（主题 `warm`/`ocean`/`light`），接入一路向晚、蟹蟹你、个人中心、首页与欢迎页；保存即本地生效、立即关闭、后台推送；均可跳过/右上角关闭，绝不锁人 |
| 跨页同步与防丢修复 | `utils/global-profile.js` 新增 `subscribe` 广播与 `saveProfile`；修复 `http://tmp` 微信临时头像未转 base64 上传 bug；串行推送队列 + 本地编辑代数保护防在途旧响应覆盖新昵称；同域头像精确比对避免误覆盖 |
| 软守卫 | `utils/profile-guard.js` `guard()` 恒返回 `false`，不再跳 `welcome` 拦截；`/pages/welcome/welcome` 改为内嵌统一组件 + 多重返回兜底 |
| 关键文件 | `components/profile-sheet/*`、`utils/global-profile.js`、`utils/profile-guard.js`、`utils/feature-flags.js`、`tools/couple-offline.js`、`pages/{index,user,welcome}/*`、`packageDusk/pages/play/*`、`packageCrab/pages/play/*` |
| 验证 | `tests/profile-guard.test.js`、`tests/dusk-profile-gate.test.js`（重写为软门禁契约）、`tests/global-profile-sync.test.js`（新增）全部通过；`tests/crab-play.test.js` 11/11 通过 |
| 详细记录 | [ops/couple-offline-2026-12-30.md](ops/couple-offline-2026-12-30.md)、[global-profile.md](global-profile.md)、`backups/couple-offline-20261230-213645/README.md` |

---

## 开发环境维护（2026-12-13）

| 项目 | 内容 |
|---|---|
| 类型 | 本机开发环境清理（不涉及小程序代码与线上版本） |
| 背景 | 微信开发者工具重复安装 2 份；C 盘 AppData 缓存 3.9GB + Roaming 288MB + TEMP 残留 508MB |
| 保留 | `D:\develop_tool\微信web开发者工具`（NW 包 2.01.2510，12/12 仍在使用） |
| 删除 | `D:\develop_tool\1`（2.02.2603，从未启动）、`D:\TEMP\微信开发者工具`、Roaming 纯缓存、当前 profile 可重下组件、3 个 11/25 旧 profile |
| 释放 | **4.19GB**（清理后 C 剩余 91.8GB / D 剩余 235.2GB） |
| 入口修正 | 开始菜单快捷方式 + 注册表 `UninstallString`/`DisplayIcon` 重指向保留安装（需管理员） |
| 保留数据 | 当前 profile 的 `Default\Storage`、`WeappLocalData`（项目列表与登录态未丢） |
| 验收 | `cli islogin` → `{"login":true}`；`cli preview --qr-format terminal` → 退出码 0 + 二维码 |
| 未执行 | 未重复 `cli upload`（避免多出版本）；体验版仍在公众平台人工设置 |
| 备注 | 详见 [dusk-debug-notes.md](dusk-debug-notes.md) 坑 15；工具版本仍低于官方最低 2.02.2607152 |

---

## 一、当前仓库同步（2026-11-17）

### 仓库维护

| 项目 | 内容 |
|---|---|
| 新增 | `.gitignore`：忽略依赖、构建产物、大模型、密钥、本地私有配置 |
| 整理 | 根目录历史开发文档移入 `docs/dev-guides/` |
| 新增 | `README.md`、`docs/**` 全套工程文档 |
| 调整 | `project.private.config.json` 从版本控制移除（保留本地文件，已被忽略） |
| 安全 | 移除代码中硬编码的腾讯云 API 密钥（翻译模块 3 个文件），改为空占位并注明必须服务端代理；**该密钥需在腾讯云控制台轮换** |
| 同步 | 将当前**全部**已开发但此前未入库的子包/页面/资源/依赖声明提交入库 |
| 删除 | 根目录与 `packagetoken` 重复的旧页面/词库文件（`pages/exam`、`pages/word`、`pages/algorithm`、`pages/detail`、`data/ky_408.js`、`utils/dictionary/*` 等）—— 这些功能的实现已迁移到 `packagetoken/` 子包中，删除的是主包里的重复副本 |

### 本次入库的模块（此前未提交到远端）

`packageCouple`、`packageAI`、`packageAR`、`packageAssets`、`packageDetect`、`packageFinance`、
`packageGame`、`packageGithub`、`packageJwzx`、`packageSport`、`packageWeather`、`packagepdf`、
`packagetoken`、`bitcoin`、`chess`、`course`、`particle`、`resume`、
`pages/loginscan`、`pages/user`、`components/xr-scene`、`utils/jwzx-api.js`、`utils/learning-center.js`、
新增静态资源（`assets/*.png`、`assets/couple-share.png`）、`package.json`、`package-lock.json`。

### 编译验证

- `miniprogram-ci getCompiledResult`：**通过**（260 个文件，编译结果 404 项，产物约 6.39MB）
- 发布版本：**1.26.0**（上传开发版）

---

## 二、小程序版本历史

### 1.65.0 · 2026-12-30 · 蟹蟹你无尽海岸跑酷、全服里程榜与独立改版清理

- **无尽跑酷升级为主玩法**：标题页主 CTA 改为「开始无尽奔跑」（右侧直接显示个人最远里程），下方新增醒目的「🏆 里程排行榜」入口；五站海岸胶囊（11-1..11-5）与壳铺/地图/任务保留。首页 `.crab-entry` 副标题同步改为「无尽海岸跑酷 · 沿途换景 · 冲击里程榜」。
- **多变景观池**：无尽池扩为 12 区循环（5 片海岸新景 + 7 片特色海域交错），每段 480 米平滑切换天空/雾/海水色与生态并弹景观名提示；HUD 无尽模式新增 `.endless-card`（当前里程大字、最佳里程、当前景观名、下一片景观进度条、「再跑 N 米可超越第 X 名」提示），原集字改「蟹蟹有你」。
- **全服里程排行榜 + 本地纪录**：
  - 新增 `utils/crab-rank.js` 对接 `hhxpoint.me/couple-api/crab`（服务端独立 `crab_best`/`crab_runs` 表，按历史最远里程排名、同里程先达成者靠前，接口侧限流与输入清洗）。401 只清 `couple_token` 重登一次，不碰用户资料缓存；所有失败 resolve `null` 不影响游戏。
  - 新增里程榜弹层（全服榜/本地纪录双 tab、我的战绩条、前三名金银铜徽标、头像加载失败回退昵称首字、公开榜降级与空态「去跑一局」）；结算页无尽模式以 84rpx 金色大字突出奔跑距离、新纪录徽章、个人最远里程与名次条，点击名次条即可打开里程榜。
- **独立改版文案清理**：清理历史遗留的旧版标题与第三方署名/链接描述，统一品牌为「蟹蟹你」；继续保留 three.js MIT 许可头与 Chiron GoRound TC `OFL.txt` 许可文件。
- **修复与测试**：修复 `MpUI.hud` 在无尽模式下 `zonePct` 暂时性死区（TDZ）引用导致首帧报错的问题；`tests/crab-play.test.js` 扩至 11 项（新增无尽 HUD/结算字段、排行弹层切换、离线兜底与本地纪录断言）；`profile-guard` 与 `dusk-canvas-query` 全部通过。
- **文档**：新增 `docs/wechat-webgl-best-practices.md` 与源仓 `xiexieni/docs/miniprogram-best-practices.md` 双端最佳实践沉淀。

### 1.64.8 · 2026-12-30 · 修复「蟹蟹你」微信画布 WebGL1 适配与地图/结算交互打磨

- **修复**：1.64.7 在真实微信模拟器中卡在加载页（`Invalid context type [webgl2] for Canvas#getContext`），根因是微信 `<canvas type="webgl">` 只返回 WebGL1 上下文。改为优先 `canvas.getContext('webgl')`，着色器 `transpose` 改为 GLSL 1.00 兼容实现，默认走 `low` 轻量画质（关闭阴影与 HDR 后制）。
- **打磨**：字库补齐 WXML 字面汉字与 `着` 字形；地图章节条 `scroll-into-view` 自动定位当前章节；地图详情卡加暗色内衬与文字阴影保证亮色天空背景下的可读性；通关页副按钮在有本关数据时显示「关卡地图」并与主按钮去重。
- **适配修复**：章鱼触手骨骼贴图采样改为 WebGL1 `texture2D` + 共享 `xxBoneTexSize` uniform；内层 IIFE 形参注入 shim 的 `window` / `requestAnimationFrame` 等只读全局名；补 `URLSearchParams` 最小垫片（修复 `toTitle` 抛错导致主循环未启动）。
- **验证**：`tests/crab-play.test.js` 9/9 通过（画布桩改为 WebGL1）；Chrome 强制 WebGL1 上下文 E2E 通过；微信开发者工具模拟器实测加载 5→100% 进入标题页，`11-4` 实跑分数 `236→287`、里程 `61 m→87 m` 持续增长，暂停/壳铺/地图/任务面板均正常且为简体中文（模拟器内 WebGL 画布悬浮层盖住 WXML 属工具已知现象，真机同层渲染正常）。

### 1.64.7 · 2026-12-30 · 新增「蟹蟹你」竖版分包（海岸跑酷番外 · 简体 WebGL 原生跑酷）

- **类型**：新功能（游戏分包 + 首页入口）
- **需求**：首页在「一路向晚」（`dusk-entry`）正下方新增「蟹蟹你」入口卡片，点进后竖屏游玩《蟹蟹你》海岸番外（第 11 章五站：破浪上岸 / 镜沙之镜 / 椰影摇曳 / 夕港金光 / 蓝泪荧光）；游戏文案全部简体中文。
- **方案**：不用 `web-view`（个人主体限制 + 线上域名无备案），走与 `packageDusk` 一致的原生 `<canvas type="webgl">`（WebGL2）分包 + WXML 原生遮罩层。游戏运行时与 UI 桥由 `xiexieni` 仓库的 `tools/build-miniprogram.mjs`（`mp/dom-shim.js` + `mp/mp-ui.js` + `mp/entry.js`）打包产出，本仓库只接收构建产物与页面壳。

#### 客户端

| 文件 | 改动 |
|---|---|
| `app.json` | `subPackages` 新增 `{ root: "packageCrab", pages: ["pages/play/play"] }`；不加入 `preloadRule`（主包预下载体积不受影响）；非独立分包 |
| `pages/index/index.wxml` `.js` `.wxss` | `.dusk-entry` 与 `<swiper>` 之间插入 `.crab-entry` 卡片（🦀 图标 + 青蓝到暖珊瑚浅渐变，文案「海岸跑酷 · 五站海岸挑战」），`goCrab()` `wx.navigateTo` 到 `/packageCrab/pages/play/play`（失败 toast 提示） |
| `packageCrab/pages/play/play.{js,json,wxml,wxss}` | 全屏 `canvas#xxCanvas type="webgl"`；启动优先 `canvas.getContext('webgl')`（初版曾误用 webgl2，于 1.64.8 修正）；`dpr<=2` 缩放；`MpUI` 补丁通过 `__xxUiSink` 转 `setData`；遮罩层（加载 / 首页 / HUD / 暂停 / 过关 / 失败 / 壳铺 / 地图 / 任务）一律用 `hidden` 切换且 WXSS 强制 `[hidden]{display:none!important}`，不销毁 canvas；双通道 RAF 看门狗（canvas RAF 2.5s 不动时切 timer 驱动）；`onHide`/`onShow` 调 `bridge.setHidden` 并重置帧时钟；`onUnload` 清定时器、取消 RAF、调 `bridge.dispose()` 且拦截卸载后的 `setData`；支持 `?stage=11-1..11-5` 参数与分享卡片带关号 |
| `packageCrab/engine/bundle.js` `packageCrab/fonts/*` | 由 `xiexieni` `tools/build-miniprogram.mjs` 生成：`bundle.js` 约 1.17 MB（含 three.js MIT 许可头 `legalComments:'inline'`），简体子集字体 `game-900.woff2`（93.6 KB）与 `OFL.txt` 随包分发；整个分包约 1.28 MB，远低于 2 MB 上限 |
| `tests/profile-guard.test.js` | 豁免列表加 `packageCrab/pages/play/play`（与 `packageDusk` 一致，纯游戏页不强拦资料门禁） |
| `tests/crab-play.test.js` | 新增 9 项：首页入口位置与 `goCrab` 路由、`app.json` 分包注册、WXML 遮罩 `hidden` 与全部事件绑定方法存在性、参数过滤、按钮回调、手势转发、`onReady`→RAF→`onHide/onShow`→`onUnload` 完整生命周期与卸载后 `setData` 拦截，以及 `MpUI` 视图桥字段/限频/商店/地图/结算契约（兄弟仓存在时执行） |
| `docs/crab-port-notes.md` | 新增移植与构建说明（WebGL2 原因、`MpUI` 契约、`dom-shim` 要点、`hidden` 规则、字体与音频、重打包命令） |

#### 验收

- 单元测试：`node tests/crab-play.test.js` 9/9 通过；`profile-guard.test.js` `GUARD_OK`；`dusk-canvas-query`、`dusk-profile-gate`（76 项）、`dusk-rank-ui`（48 项）全过。
- 真包 E2E（Chrome 直接加载 `packageCrab/engine/bundle.js` + 桥接层，`xiexieni` 的 `work/test-crab-mp.mjs`）：首页 → 地图默认第 11 章 5 个海岸关 → 11-4 开跑与滑动 → 暂停/恢复 → 回首页 → 壳铺切签 → 任务切签 → 11-5 直达 → 过关结算「蟹蟹你！」，全程 0 `pageerror`，推送文案 0 繁体字。
- 简体重量检查：打包产物与字体随分包上传；开发者工具登录恢复后上传开发版 `1.64.7`（体验版仍需在 mp.weixin.qq.com → 版本管理手动设置）。

#### 回滚

在 `app.json` 移除 `packageCrab` 分包项、删除 `pages/index/index.wxml` 中 `.crab-entry` 块并回退到 `1.64.6` 上传即可；`packageCrab` 独立目录，不触碰 `packageDusk` 与主包逻辑。

---

### 1.64.6 · 2026-12-20 · 一路向晚：修复「留名浮层点头像/昵称没反应」

- **类型**：Bug 修复（真机反馈：浮层弹出后，点头像和昵称输入框都没有微信推荐弹层，与个人中心行为不一致）
- **现象与根因**：个人中心/欢迎页（纯 view 页面）都正常，唯独游戏页（全屏 WebGL canvas + 渲染循环全速跑）上点不开：
  1. **渲染循环不停**：浮层只是覆盖层，底下 canvas 每帧重绘。头像选择面板/昵称键盘/隐私弹窗都是**原生弹层**，
     部分机型上同层渲染的持续 GPU 循环会让原生面板弹出失败或点击无效——这是「点了没反应」的主因。
  2. **隐私授权链路缺失**：全工程此前没有任何 `getPrivacySetting/requirePrivacyAuthorize` 处理。头像昵称是隐私接口，
     未授权时 `chooseAvatar` **静默失败**（仅控制台 `chooseAvatar:fail api scope is not declared in the privacy agreement`）。
  3. **全拦触摸干扰原生组件**：浮层根节点 `catchtouchstart/move/end/cancel` 全拦，在原生组件场景是点击失灵的常见嫌疑。
  4. **键盘推页风险**：默认 `adjust-position` 会把整页（含 canvas）上推，键盘收起后可能不复位，后续点击全部落空。

#### 客户端

| 文件 | 改动 |
|---|---|
| `packageDusk/pages/play/play.js` | ① `_pauseGameForProfile()`：浮层打开→`game.pause()`（仅 run/intro）+ **帧循环门闩**（`_schedule` 挂起、恢复时重新点火 `_lastFn`）；保存完成/服务端带回自动收起时全部恢复，只 resume 自己压下的 pause。② `_ensurePrivacyAuthorized()`：浮层弹出时预检隐私授权，需要时拉官方弹窗；拒绝给浮层内提示、不拦流程；老基础库无 API 时照旧。③ `onPfAvatarTap()`：tap 后 1.6s 没拿到头像 → 判定原生面板没出，两次后给「直接写昵称出发」退路提示。④ `onPfNicknameReview()`：`type="nickname"` 安全审核回调，不过审有明确提示。⑤ `onPfKeyboard()`：`adjust-position=false` 下自行给卡片让位（`pfPadBottom`），收起复位——防止键盘把 canvas 推歪后一切点击落空。⑥ 四个 `onTouch*` 加 `pfOpen` 门禁：浮层开着绝不把触摸喂给游戏（老机型 canvas 原生层点穿保护）。⑦ `onUnload`/`retry` 复位全部浮层挂起标志。 |
| `packageDusk/pages/play/play.wxml` | 浮层根节点收敛为只 `catchtouchmove="noop"`（防滚动穿透必需；start/end/cancel 不再全拦）；头像按钮加 `bindtap="onPfAvatarTap"`；输入框加 `adjust-position="{{false}}"` + `bindkeyboardheightchange` + `bindnicknamereview`；卡片底部新增一行淡色兜底提示「点头像没反应时，先写昵称也能出发」 |
| `packageDusk/pages/play/play.wxss` | 新增 `.dusk-pf-hint` 兜底提示样式 |
| `tests/dusk-profile-gate.test.js` | 42 → **76 项**：新增 N（浮层挂起/恢复帧循环）、O（run 中压 pause、保存后 resume）、P（服务端带回同步解除挂起）、Q（隐私预检/拉起/拒绝提示/不拦死/已授权不打扰）、R（老基础库无隐私 API 照旧）、S（tap 兜底计时：两次退路提示、正常选到不误报）、T（pfOpen 时触摸不喂游戏、关闭后恢复）、U（键盘让位与复位）；F 组更新为「只拦 catchtouchmove / tap 兜底 / adjust-position / nicknamereview」断言 |

#### 验收

- `node --check` 通过；`dusk-profile-gate` **76/76**、`dusk-rank-ui` 48/48、`profile-guard` GUARD_OK、`dusk-canvas-query` 全部通过、`verify_migration.py` 67/67。
- 游戏引擎 bundle 无改动。

#### 回滚

回退到 1.64.5 上传态（`git` 内为 1.64.4 提交 + 1.64.5 工作区，本次起一并入库）。

---

### 1.64.5 · 2026-12-13 · 一路向晚：首次留名改硬门禁（无跳过）+ 头像正式地址回填修复

- **类型**：稳健性加固（首次进入留头像昵称门禁）
- **需求**：用户第一次打开游戏页，渲染完成后、进入游戏之前，**不管什么情况**都要先像欢迎页那样提供微信头像和昵称；要稳健。

#### 客户端

| 文件 | 改动 |
|---|---|
| `packageDusk/pages/play/play.wxml` | 去掉「稍后再说」跳过入口（浮层成为硬门禁，只能留昵称后放行；`chooseAvatar` + `type="nickname"` 保持不变） |
| `packageDusk/pages/play/play.wxss` | 移除 `.dusk-pf-later` 样式；卡片底部留白 28→44rpx 补回无跳过链接后的视觉平衡 |
| `packageDusk/pages/play/play.js` | `_maybeAskProfile()` 去掉 `gp.isLoggedOut()` 放行（主动退出登录过的人进游戏前同样要留名）；仅保留 `start/autoplay` 调试/演示参数与加载失败页不拦。`saveProfile()` 增加 6 秒上传超时（`Promise.race`）：弱网 / 断网到点提示「已保存到本机」并放行，不把人困在「正在点灯…」里；修复头像回填判定——`chooseAvatar` 临时路径本身就是 `http://tmp/...`，原 `indexOf('http') !== 0` 永远不回填服务端 https 地址，改为只认 `/^https:\/\//` |
| `pages/welcome/welcome.js` | 同一处头像回填判定同步修复（`http://tmp/...` 也能换成服务端 https 正式地址） |
| `tests/dusk-profile-gate.test.js` | **新增**：42 项契约测试（全新用户必弹、退出登录也拦、资料完整不弹、半残预填、调试参数/失败页不拦、无跳过入口、空昵称拦住、默认头像、全局同步链路顺序、临时头像回填正式地址、断网放行、上传挂住 6 秒放行、换机服务端带回且不覆盖用户输入、离页迟到回调不写状态） |

#### 验收

- `node --check` 通过；`tests/dusk-profile-gate.test.js` **42/42**、`tests/dusk-rank-ui.test.js` **48/48**、`tests/profile-guard.test.js`（GUARD_OK）、`tests/dusk-canvas-query.test.js`、`verify_migration.py` **67/67**。
- 游戏引擎无改动（bundle 不变）。
- **已上传开发版 1.64.5**（2026-12-13，CLI，描述「首次留名改硬门禁 + 头像回填修复」）：
  总包 9,025,905 B / 主包 878,315 B / packageDusk 1,313,611 B。体验版在公众平台人工设置。

#### 回滚

回退到 `v1.64.4-dusk-settle`（未打 tag 时为 `1.64.4` 上传态）。

### 1.64.4 · 2026-12-13 · 一路向晚：结算明信片（原生分享）+ 固定窗口里程榜

- **类型**：界面重做（结算页）+ 新功能（明信片分享）+ 榜单体验
- **需求**：① 里程榜改成**固定窗口**展示、右侧有**滑条**，能翻很多人，气质要与游戏一致；
  ② 结算页 UI 重做，包含「寄一张明信片」——把这一程走了多远分享给朋友；文案要文雅。
- **前置核查**：小程序页面**不能**从画布里拉起转发（`wx.shareAppMessage` 是小游戏 API），
  只能 `<button open-type="share">` + `onShareAppMessage`。原画布结算页上的「寄一张明信片给朋友」
  在小程序里点了没反应（`platform.share` 吞掉了点击）。

#### 客户端

| 文件 | 改动 |
|---|---|
| `packageDusk/pages/play/play.wxml` | 结算条重做为**暖纸明信片卡片**（眉题 / 地名与时辰 / 分档文案 / 地名小句 / 三栏数字 / 新纪录金标 / 名次行 / 原生转发按钮 / 看里程榜 / 再走一程）；榜单改为**固定窗口**（7 行）+ 右侧自绘滑条 + 底部提示；保留全部 `hidden` 切换 |
| `packageDusk/pages/play/play.wxss` | 结算卡片：暖纸渐变 + 内圈虚线 + 宋体大字 + 0.46s 上浮；里程榜：窗口恒 728rpx、行高恒 104rpx、顶/底雾化、滑条滑块 8rpx 暖金 + 静止淡出；移除旧贴底结算条样式 |
| `packageDusk/pages/play/play.js` | 结算数据（`settle*`）与分享（`onShareAppMessage/onShareTimeline`，结算态才带 `from=share&d=&l=`）；`again()` 直接 `game.again(seed)+world.snap()`（等满画布要求的 0.9s）；榜单一次拉 100 条，`onRankScroll`/`onRankBarTouch` 驱动滑条并支持拖动；`_params` 增加 `from/d/l`（朋友点明信片进来时标题页能说出里程与灯数）；`autoplay` 演示模式不弹结算、不提交成绩 |
| `packageDusk/engine/bundle.js` | 重建（1,130,984 B / 1104 kB）：小程序适配器移除 `share`——画布不再画一个按不动的明信片按钮，转发完全交给页面 |
| `tests/dusk-rank-ui.test.js` | 契约测试扩到 **48 项**：延迟上浮、结算文案、滑条比例（初始/中段/到底）、再走一程、分享标题与路径、跑动中不夹带旧数字 |

#### 稳健设计

- **不挡也不骗**：结算卡片整层盖住画布，触摸不会穿透；转发按钮是原生 `open-type="share"`，
  点开就是微信转发面板，分享卡片截的就是这张明信片。
- **先数字后名次**：`over` 一到先把里程/拾光/点灯写好，再等提交补「第 N 名 · 共 M 位」；断网不编名次。
- **分享不乱带**：只有「结算态且里程 > 20 米」才把 `d/l` 写进路径；跑动或标题页分享只给通用文案。
- **再走一程**：与画布同一条路（`game.again` + `world.snap`），并遵守画布 0.9s 的点击保护；
  `state → intro` 仍会自动收起明信片与榜单。
- **滑条不抖**：窗口/行高固定，比例只由 `scrollTop` 决定；`scroll-top` 数据驱动时若值未变会 +1px 再写，
  避免「拖不动」；重开榜单在 0/1px 间微调，稳定回到顶部。
- **演示不污染**：`autoplay` 机器人跑的里程不提交、不弹结算。

#### 验收方式

- `node --check` 通过；`tests/dusk-rank-ui.test.js` **48/48**、`tests/profile-guard.test.js`（GUARD_OK）、
  `tests/dusk-canvas-query.test.js`、`verify_migration.py` **67/67**。
- 游戏侧：`miniprogram/platform.test` 更新（断言画布不再暴露 `share`），`node --test` **603/603**。
- 设计验收：真实 `play.wxss` 按 `1rpx = 0.5px` 渲染 750×1334，压在真实游戏截图上出两张图
  （结算明信片 / 中段滚动的榜单）核对；滑条比例、名次高亮、按钮层级都按图调整过。
- **已上传开发版 1.64.4**（2026-12-13，CLI，描述「结算明信片 + 固定窗口里程榜」）：
  总包 9,025,905 B / 主包 878,271 B / packageDusk 1,313,657 B。体验版在公众平台人工设置。

#### 回滚

回退到 `v1.64.3-dusk-profile`。

### 1.64.3 · 2026-12-13 · 一路向晚：首次进入「留个名字」（微信头像 + 昵称，全局同步）+ 画面打磨

- **类型**：新功能（首次引导）+ 视觉打磨（游戏 bundle 重建）
- **需求**：画面渲染完成、正式开跑之前，判断用户是否已有微信头像与昵称；没有就弹一次简洁高级的补资料浮层，
  并写入全局资料（个人中心 / 小火苗 / 里程榜同一份）。只做这一件事，但要稳健。
- **前置核查**：`packageDusk/pages/play` 是资料门禁**豁免页**（分享直达不能被打断），因此不能依赖
  `profile-guard` 的 `reLaunch`；需要游戏页自己判断 + 自己引导，且任何失败都不能耽误开跑。

#### 客户端

| 文件 | 改动 |
|---|---|
| `packageDusk/pages/play/play.wxml` | 新增**首次进入浮层**：深色玻璃卡片（眉题 / 宋体标题 / 虚线圆头像位 / 昵称输入 / 暖金主按钮 / 「稍后再说」）。`<button open-type="chooseAvatar">` + `<input type="nickname">` 提供官方微信头像与昵称；整层 `catchtouch*` 并盖住画布，等于同时挡住「轻触出发」。依旧用 `hidden` 切换，不用 `wx:if`（canvas 页增删节点易触发 `removeTextView`） |
| `packageDusk/pages/play/play.wxss` | 深色玻璃卡片 + 暖金细线；`radial-gradient` 蒙层压到 0.62→0.87（实测太浅会被画布 HUD 抢戏）；入场 0.42s 位移淡入；输入框/按钮的 `::after` 边框复位 |
| `packageDusk/pages/play/play.js` | `_finish()` 隐藏加载层后调 `_maybeAskProfile()`：本地 `userProfile` 不完整才弹，每次进页面最多一次（`retry()` 重置），`start/autoplay` 自动开跑场景与主动退出登录（`gp.isLoggedOut()`）不打扰。保存走全局同一条链：`saveLocalProfile → markLoggedIn → markDirty → pushLocalProfile → ensureIdentity`，服务端回正式头像地址后回填本地。输入时不做 trim（避免光标跳动），保存时再收口；`_pageGen` 守卫所有异步回调 |
| `packageDusk/engine/bundle.js` | 重建（1105 kB）：果园挂果与落果、村舍墙基石脚与脱落灰泥、林下地被压暗、路拱天然化 |

#### 稳健设计

- **不误开游戏**：浮层是完整覆盖层，触摸不会穿透到 canvas；关闭浮层的那一次点击也不会落在标题页「轻触出发」上。
- **不误拦人**：昵称必填、头像不选就用 `/assets/default-avatar.png`；网络失败提示「已保存到本机」并照常放人；
  「稍后再说」随时可跳过；自动开跑与已退出登录两类人不弹。
- **换机 / 重装不误问**：浮层出现的同时后台 `syncFromServer()` 问一次服务端，已有完整资料就悄悄收起浮层；
  用户一旦动过浮层（选头像 / 输昵称 / 稍后再说 / 保存）就不再收。
- **先本地后服务端**：本地立即落 `userProfile`，上传失败只影响服务端一致性，不影响游戏与本地展示。

#### 验收方式

- `node --check` 通过；`tests/dusk-rank-ui.test.js`（33 项，用桩跑真实 play.js）、`tests/profile-guard.test.js`、
  `verify_migration.py`（66 项结构校验）全部通过。
- 设计验收：把 `play.wxss` 按 `1rpx = 0.5px` 转换成 750×1334 静态页，压在真实游戏截图上出图核对
  （空态 / 已填态各一张），再据此把蒙层加深——**不需要开发者工具也能先验设计**（方法见 dusk-debug-notes 坑 16）。
- 未改 `src/`，游戏单测无需重跑；bundle 重建后沿用既有 33 项通过结果。
- 微信开发者工具 CLI 上传 `1.64.3` **成功**：总包 **8.6 MB**（9,013,704 B）、主包 **857.7 KB**（878,273 B）、
  `packageDusk` **1.2 MB**（1,301,452 B），未超限；版本号 `1.64.3`，AppID `wx0c0dcd5aec680fb9`。
  （首次 upload 复现「IDE 残留端口 61495 → wait IDE port timeout」：`taskkill` 清进程 → `cli open` 拉起新实例
  （16443）→ 立即 upload，一次通过。体验版仍需在公众平台人工设置。）

#### 回滚

回退到 `v1.64.2-dusk-rank`。

### 1.64.0 · 2026-12-11 · 一路向晚：加载进度条 + 运行自诊断 + 渲染链路加固

- **类型**：稳定性修复 / 可观测性
- **现象**：1.63.0 上传成功后，入口可点、页面能进，但游戏画面没有加载出来（黑屏），日志仅有
  `removeTextView:fail:remove view failed` 之类的 worker 报错，无法判断是「慢」还是「坏」。
- **摘要**：给承载页补上**真实阶段驱动的加载进度条**与**常驻自诊断面板**，并针对小程序 WebGL 的
  四个环境差异（无 DOM、无 window/document、rAF 可能不回调、无离屏 2D 画布）逐项加固。
- **结果**：黑屏不再靠猜——进度层直接显示卡在哪一步，诊断面板给出帧数/帧驱动/状态/异常原文。

#### 关键改动

| 文件 | 改动 |
|---|---|
| `packageDusk/pages/play/play.wxml` | 新增加载层（月亮 + 进度条 + 阶段 + 百分比 + 提示）、常驻「诊断」胶囊、诊断面板；加载层与诊断面板用 `hidden` 切换（避免 `wx:if` 增删节点触发 `removeTextView` 报错） |
| `packageDusk/pages/play/play.wxss` | 新增黄昏渐变加载层、暖光进度条（`width:{{pct}}%` + 光点）、诊断面板、失败兜底样式 |
| `packageDusk/pages/play/play.js` | 重写为「阶段机 + 看门狗 + 诊断」：进度由游戏真实状态反推（地形块数 / `settled(110)` / boot→title / 帧数）；rAF 看门狗 2.5s 零帧自动切 `setTimeout` 驱动（`loopGen` 代号防双循环）；`wx.onError` / `onUnhandledRejection` 捕获；`app.errors` 直接浮到加载层；GL 属性显式传 `alpha:false, antialias:true`；离屏 2D 画布 `_probe2d()` 预检，不通过直接给明确文案 |
| `packageDusk/engine/bundle.js` | 重新构建（平台层离屏画布加固） |
| `packageDusk/engine/platform.source.js` | `createCanvas` 改为「先试 `type:'2d'`、再试普通参数、必须 `getContext('2d')` 非空才认」，结果缓存；拿不到返回 `null` 让调用方显式失败（假 canvas 会在 `texImage2D` 处炸得更难查）；新增 `platform.diag()` |
| `docs/dusk-debug-notes.md` | **新增**：10 个踩坑的现象→根因→修法→验证，含加载进度条契约、诊断面板契约、回归清单、版本回滚表（可直接抽成 skill） |

#### 三条看门狗（黑屏自愈 / 自证）

1. 启动后 2.5s 一帧都没跑 → 判定 `canvas.requestAnimationFrame` 不回调，自动切 `setTimeout(16)` 驱动继续跑；
2. 6s 仍零帧 → 加载层直接提示「点诊断看原因」，不再让用户对黑屏猜；
3. 25s 未就绪 → 强制放行隐藏加载层，先让用户看到画面；
   另有 12s 进度停滞提示，用来区分「机器慢」与「真的坏了」。

#### 验收方式

- 游戏核心 33 个单测 + 平台适配层 9 个单测全通过（后者新增「离屏画布不可用时返回 null」契约）。
- bundle 冒烟通过：`boot OK / 12 帧 / 触摸 OK / 卸载 OK`。
- 结构校验 **50/50** 通过（新增 14 条：进度层 `hidden`、进度条绑定、阶段文案、诊断面板、rAF 看门狗、驱动代号、离屏预检、错误捕获、诊断字段、`disableScroll`）。
- 微信开发者工具 CLI 上传体验版 `1.64.0`。

#### 回滚

回退到 `v1.63.0-toward-dusk`（首次接入版本）。

### 1.64.2 · 2026-12-12 · 一路向晚：里程榜（结算条 + 半屏榜单，服务端落地）

- **类型**：新功能（前端 + 服务端）
- **需求**：跑完（死亡）后显示本轮里程、名次、是否进步；榜单展示不同用户的头像 / 昵称 / 里程；
  名次随成绩变化而更新。前提是「统一身份 + 唯一标识」已经可靠。
- **前置核查结论**：
  - 资料门禁 `utils/profile-guard.js` 已注入 84 个页面，缺昵称或头像就 `reLaunch` 到 `/pages/welcome/welcome?from=`，
    填完原路返回且保留 query —— **统一入口已成立**；
  - 唯一标识由 `utils/global-profile.js` 提供：`wx.login → POST /couple-api/login → jscode2session → openid → users.id`，
    本地存 `userId` 与 `couple_token` —— **一用户一身份已成立**；
  - 但 `packageDusk/pages/play` 是门禁**豁免页**（1.64.1 为不打断游戏而加），从分享链接直接进来的人可能
    服务端没有昵称头像。故游戏页自己做一次静默补推（`ensureIdentity()`），不依赖门禁。

#### 服务端（`/home/point/couple`，与小程序仓库分离）

| 文件 | 改动 |
|---|---|
| `src/db.js` | 新增**加法式迁移 009**：`dusk_best`（每人一条最好成绩，榜单直接查它）、`dusk_runs`（每局明细）；写入 `schema_migrations` 版本 `009_dusk_rank` |
| `src/dusk.js` | **新增**：`POST /couple-api/dusk/score`、`GET /couple-api/dusk/rank`、`GET /couple-api/dusk/me` |
| `src/app.js` | **新增一行挂载**：`app.use('/couple-api/dusk', require('./dusk').router)`，位置在鉴权中间件之后、`resolveSpace` 之前（里程榜与关系空间无关） |

口径与约束：

- **上榜成绩 = 个人历史最好里程**；跑差了只累加局数，绝不下调最佳；
- **并列名次稳定**：里程相同按「先达成者靠前」（`updated_at`），再按 `user_id` 兜底，不因一次非破纪录的局而重排；
- **不泄漏隐私**：响应只有 `id / nickname / avatar / dist / rank`，`openid` 永不出现在任何响应里；
- **防脏数据**：里程必须为正整数且 ≤ 30000；同一用户每小时最多 120 次提交；`cause` 去控制字符、限 24 字；
  头像只放行本站相对路径与 `https` 外链；
- **提交返回**：`dist / best / prevBest / improved / isNewBest / rank / prevRank / rankDelta / total / runs`，
  其中 `rankDelta` 正数表示名次前进 —— 这是"进步了榜单跟着变"的判据。

#### 客户端

| 文件 | 改动 |
|---|---|
| `utils/dusk-rank.js` | **新增**：`submitScore` / `fetchRank` / `ensureIdentity`。**任何失败一律返回 `null` 而不抛错**（断网、未登录、服务端 500 都不影响游戏）；透传 `rankDelta / prevRank / improved / runs` |
| `packageDusk/pages/play/play.js` | 新增 `_hookRank()`：订阅 `game.events.on('over')` 与 `on('state')`；结算条**先出里程**、名次回来再补（断网时也看得到成绩，且不编造假名次）；`state → run/intro` 自动收起；`onUnload/retry` 解绑。**延后到 `setTimeout(0)` 处理且内部自带 try/catch** —— 事件在帧循环里同步触发，异常会被记成 `frame` 错误而显示「画面异常」 |
| `packageDusk/pages/play/play.wxml` | 新增**贴底结算条**（避开 0.66 重开 / 0.76 分享区域）与**半屏榜单**；全部用 `hidden` 切换，不用 `wx:if`（canvas 页增删节点易触发 `removeTextView:fail`）；诊断胶囊在结算条出现时上移 |
| `packageDusk/pages/play/play.wxss` | 黄昏色系：结算条底部渐隐、`新纪录 / ↑N` 徽标、榜单前三高亮、我的行描边、无头像用昵称首字占位 |

#### 验收方式

- `node tests/dusk-rank-ui.test.js`：**33 项全部通过**（正常跑完 / 断网 / 再来一局 / 拉榜装饰 / 拉榜失败 / 提交同步抛错 / 0 里程 / 离开页面迟到回调）
- `DUSK_TEST_TOKEN=… node tests/dusk-rank-live.test.js`：**19 项全部通过**，走真实链路
  `客户端模块 → https://hhxpoint.me/couple-api → Nginx → 5011 → SQLite`
- 服务端自测（服务器上直跑）：**24 项全部通过**，含迁移生效、无 token 401、并列名次稳定性、脏数据拒绝
- `python verify_migration.py`：结构校验通过（新增里程榜 8 项）
- `node tests/dusk-canvas-query.test.js`、`node tests/profile-guard.test.js`：回归通过
- 微信开发者工具 CLI 上传体验版 `1.64.2` **成功**：总包 **8.5 MB**（8,956,625 B）、主包 **857.7 KB**（878,273 B）、
  `packageDusk` **1.2 MB**（1,244,373 B），未超限。

#### 发布过程中踩的两个坑（已沉淀为坑 14）

1. **模板属性里的 `<=` / `===` 会让编译器子进程直接崩溃**：表现为上传报
   `code 10 / native child process exit: code(5)`，没有任何行号，`preview` 更是直接挂死。
   把判断移到 JS 里预计算成布尔字段（`item.top` / `item.mine`）后一次通过。
2. **IDE 本地存储的 `security.port` 残留**会让 CLI 认为 IDE 还活着、拒绝重新拉起
   （`IDE may already started at port N` → `wait IDE port timeout`），
   `--port` 参数也被忽略。清掉该记录后恢复正常。

#### 数据现状

上线时为 **0 行**（自测与联调用的临时账号已全部删除，`users` 仍是原有 39 条），首个真实玩家跑完才会出现第一条记录。

#### 回滚

- 小程序：回退到 `v1.64.1-dusk-canvas-query`；
- 服务端：`src/app.js` 删掉挂载那一行即整体下线（表可保留，无副作用）；
- 完整还原：`backups/dusk-20261211164414/`（app.js / db.js / app.db）。

### 1.64.1 · 2026-12-11 · 一路向晚：修复「卡在 0% 读取画布」不动

- **类型**：稳定性修复（阻断性）
- **现象**：1.64.0 体验版进入后，加载层停在 **0% · 读取画布** 完全不动；诊断面板显示
  `画布 未获取 / WebGL 未初始化 / 帧驱动 canvas · 已跑 0/0 / 游戏实例 未创建`，
  且**没有**出现「山谷没能画出来」兜底页。
- **根因**：`wx.createSelectorQuery().in(this)` —— 普通 Page 把 Page 实例传给 `in()`，部分真机基础库
  不报错也不回调，`exec` 永久 pending。旧实现无超时保护，页面无限干等。
  判读依据：兜底页没出现 ⇒ 不是返回 null，而是回调根本没执行；`帧驱动 0/0` ⇒ `startGame()` 未进入；
  `stage` 已是"读取画布" ⇒ `boot()` 正常执行。三条交叉唯一指向 `exec` 静默挂住。
- **摘要**：canvas 节点获取改为**多策略轮询 + 单轮超时看门狗 + 总上限明确失败**；
  同时把离屏 2D 探测失败从"直接拦死"改为"降级并警告"，不再因一个探测结果让用户看到错误页而非画面。

#### 关键改动

| 文件 | 改动 |
|---|---|
| `packageDusk/pages/play/play.js` | `_queryCanvas` 重写：第 1 轮用最裸的 `wx.createSelectorQuery()`（不带作用域），第 2 轮 `this.createSelectorQuery()`，每 5 轮试一次 `in(this)`；**每轮 320ms 超时看门狗**，超时即换策略；**18 轮（约 5.8s）全败 → 兜底页 + 最后一条日志**；`settled` 双重保护防止旧轮迟到回调污染；每轮 `mode/返回/超时` 写入 `_qLog` 并显示在诊断面板。`_probe2d()` 失败改为 `_pushErr` 降级不阻断，44% 文案标注「降级」。新增 `briefRes/briefErr` 诊断格式化（canvas 节点对象不能直接 JSON.stringify）。 |
| `tests/dusk-canvas-query.test.js` | **新增**故障仿真测试（node 直跑，无需真机）：首轮成功 / 某轮静默挂住 / 全部挂住 三场景 |
| `tests/profile-guard.test.js` | `packageDusk/pages/play/play` 加入豁免名单（全屏游戏页不该被「完善资料」门禁打断；入口在首页，首页已注入守卫） |
| `docs/dusk-debug-notes.md` | 新增**坑 11**（`in(this)` 静默挂住：现象 / 三条交叉判读 / 根因 / 三层修法 / 验证数据）；进度条契约校正（6%→0%、44% 标注降级）；看门狗由三条扩为四道；回归清单补两条测试命令；版本回滚表补 1.64.1 |

#### 验收方式

- `node tests/dusk-canvas-query.test.js`：**全部通过**
  - 场景 C（正常设备）：**75ms** 首轮成功，只查询 1 次（证明无额外延迟）；
  - 场景 A（第 1 轮静默挂住）：**322ms** 自动换策略拿到节点，日志 `第1轮 wx 回调未触发（320ms）| 第2轮 self 拿到节点`；
  - 场景 B（全部挂住）：**6813ms** 明确失败，共 18 轮，错误信息含 `timeout`。
- `python verify_migration.py`：结构校验 **50/50** 通过。
- `node tests/profile-guard.test.js`：`GUARD_OK`。
- 微信开发者工具 CLI 上传体验版 `1.64.1` **成功**：总包 **8.5 MB**（8,945,800 B）、主包 **856.1 KB**（876,601 B）、`packageDusk` **1.2 MB**（1,235,220 B），未超限。

#### 回滚

回退到 `v1.64.0-dusk-loading`。

### 1.63.0 · 2026-12-11 · 首页新增「一路向晚」休闲跑酷入口（独立分包）

- **类型**：新功能 / 休闲游戏接入
- **摘要**：把微信小游戏《一路向晚》（three.js WebGL 无尽跑酷）作为休闲入口接入小程序，
  放在首页「公考题库」卡片正下方，样式与现有四个大入口（小火苗/今天吃什么/二手估价/公考题库）一致。
- **玩法**：左右换道、上跳下滑；拾光点灯把天色推向夜晚；失败后草帽由燕子送回。
- **来源**：游戏源码 `hhxpoint/toward-dusk`（本地 `D:/00-Workspace/Projects/toward-dusk`），三端同核心。

#### 关键文件

| 文件 | 改动 |
|---|---|
| `app.json` | `subPackages` 新增 `packageDusk`（`pages/play/play`）；**未加入首页预下载**——首页已预下载 ai/detect，再加约 1MB 游戏包会使 preloadRule 超过 2MB 上限（错误码 80058），故改为点击入口时按需加载 |
| `pages/index/index.wxml` | `.exam-entry` 后新增 `.dusk-entry` 卡片（🌙 + 标题 + 副标题 + 箭头） |
| `pages/index/index.wxss` | 新增 `.dusk-entry*` 黄昏暖色系样式，与既有 entry 风格一致 |
| `pages/index/index.js` | 新增 `goDusk()` → `wx.navigateTo('/packageDusk/pages/play/play')` |
| `packageDusk/pages/play/*` | 新增承载页：`<canvas type="webgl">` 节点获取、GL 上下文预取、RAF/触摸/生命周期桥接 |
| `packageDusk/engine/bundle.js` | 新增：游戏核心 + three.js r162 + 小程序平台适配层的 esbuild 单文件产物（约 1.06 MB） |
| `packageDusk/engine/*.source.js` | 新增：`platform.js` / `bootstrap.js` 源码副本，便于审计与后续维护 |

#### 迁移原则（稳健性）

- 游戏核心 `src/core`、`src/render`、`src/ui`、`src/audio` **零改动**；所有平台差异收敛在新增的 `platform.js` 适配层。
- 新增**普通分包**（非独立分包，与其余 20 个分包一致），按需加载、不计入主包 2MB 上限。
- GL 上下文由页面预取后传入引擎，绕开小程序 canvas 对 `getContext(attrs)` 的兼容差异。
- 为 three.js 补 `canvas.addEventListener/removeEventListener` 空实现（小程序 canvas 节点无 DOM 方法）。
- 音频走 `wx.createWebAudioContext`，不可用则优雅静音，不影响玩法。
- 分享图离屏卡片在小程序端禁用（无 `toTempFilePath`），回退为微信默认截图。

#### 验收方式

- 游戏核心原有 33 个单测全部通过（`node --test tests/*.test.js`）。
- 新增 9 个平台适配层单测通过（存储降级、dpr 上限、离屏画布、RAF、触摸转发、音频降级、生命周期）。
- 集成冒烟测试通过：用 mock WebGL 加载真实 `bundle.js`，boot / 12 帧 / 触摸 / 销毁全程无引擎级异常。
- JSON 合法、JS 语法通过、WXML 标签配平（100/100）、分包体积约 1.08 MB。
- 微信开发者工具 CLI 上传体验版（AppID `wx0c0dcd5aec680fb9`，版本 `1.63.0`）。
- 上传时发现 preloadRule 预下载上限问题（80058，2MB）：移除 packageDusk 预下载后通过；游戏分包改为点击入口时按需加载，功能不受影响。

#### 回滚

- 回滚参考点：`git checkout <上一版本 tag>` 查看；如需真正回退 `git reset --hard <上一版本 SHA>`。
- 仅回退本功能也可：删除 `packageDusk/` 目录，并撤销 `app.json` 与首页三处（wxml/wxss/js）改动。

### 1.62.0 · 2026-11-29 · 详情页去掉「生成我的估价单」入口

- 机型详情页底部只保留「分享小程序卡片」，「生成我的估价单」入口注释隐藏（代码保留）
- 好友分享页去掉「我也要估一个」入口，只保留「查看全部行情」
- 估价页已无任何 UI 入口可进入（保留页面与分享能力，便于以后恢复）
- 校验：注释后全量 WXML 配平 0 异常；静态检查 86 页通过
### 1.61.0 · 2026-11-29 · 估价页只保留分享卡片

- 估价页隐藏（WXML 注释、方法保留注释）成色/电池/维修/配件/保修/屏幕、实拍照片、心理价等输入区与标题
- 页面只剩：机型信息 + 估价结果卡 + 「分享给好友」小程序卡片分享
- 分享参数仍走既有白名单编码（机型/配置/默认成色，无自由文本、无照片、无联系方式）
- 代码全部注释保留，后续要恢复输入区直接取消注释即可
- 校验：注释后全量 WXML 配平 0 异常；静态检查 86 页通过；包体 7.3MB
### 1.60.0 · 2026-11-29 · 二手估价改为直接分享，去掉「生成估价单」

- 估价页去掉「生成估价单」按钮（不再生成海报、不再本地存记录），改为**直接分享**：`open-type="share"`，分享参数走既有白名单编码（机型/配置/成色，无自由文本、无照片）
- 首页去掉「我的估价单」卡片（无生成即无记录，避免空页入口）
- 分享链路不变：好友打开 `/packageTrade/pages/share/share?d=...`，按参数本地重算估价并展示
- 校验：编码后 query 332 字符、decode 正常、本地重算区间正确；全量 WXML 配平 0 异常；静态检查 86 页通过
### 1.59.0 · 2026-11-29 · 下线二手发布 / 公开市场 / 我的发布

- 删除页面：`publish`（发布）、`market`（公开市场）、`mylist`（我的发布）、`listing`（市场详情），共 4 页
- 二手首页去掉「二手市场」入口卡片与市场角标；估价单页去掉「带实拍图发布到公开市场」按钮
- 保留：行情列表 / 机型详情 / 估价单生成 / 估价单分享 / 我的估价单（全部为本机数据或只读行情，无 UGC）
- 服务端：新增 `TRADE_MARKET` 开关（默认关），发布、公开列表、我的发布、市场详情、举报、图片上传统一返回 403 `MARKET_CLOSED`
- 相关测试清理：移除市场流程、我的发布、举报自动隐藏 3 个用例；其余 5 个用例通过
- 修复：删除 WXML 段落时残留的多余闭合标签（导致构建失败），全量 WXML 标签配平扫描 0 异常
### 1.58.0 · 2026-11-28 · 全局资料门禁：任何入口先完善头像昵称

- 新增 `utils/profile-guard.js` + `pages/welcome/welcome`：除资料页与用户中心外，**全部 88 个页面**在 onShow 检查头像/昵称，缺失则跳完善资料页，填完自动回到原页面（保留原 query）
- 分享深链同样生效：从任何分享卡片进入，没资料的先补资料，再继续原页面
- 公考题库原有独立 setup 页下线，统一到全局资料页（避免两套引导）
- 注入为防御式写法，`getApp` 不存在时也不会抛错；默认启动页仍是首页，老用户不被打扰
- 测试：新增 `tests/profile-guard.test.js` 17 项；`index-entry.test.js` 改为验证统一门禁
### 1.56.0 · 2026-11-27 · 密码非 1314 时静默进入「两个人的空间」静态页

- 输入任意非创建密码：**不提示错误、不拦截、不创建**，直接进入纯静态页 `packageCouple/pages/story/story`
- 静态页内容：三段式爱情叙事（相遇 / 日常 / 往后）+ 引语 + 收束文案，全为预置文本，无任何用户输入
- 配图 4 张：程序生成的光斑氛围图（黄昏/夜色/烛光/落日），无版权风险
- **无社交能力**：页面不注册 `onShareAppMessage` / `onShareTimeline`，`onLoad` 主动 `hideShareMenu()`，无发布/评论/关注入口
- 页面底部保留使用边界说明（仅两人私密互动工具 / 不提供公开发布等）
- 密码正确时仍走真实创建流程（列表页输入密码一次，创建页不再重复询问）
- 测试：`spaces-gate.test.js` / `create-pass.test.js` 全部改为验证「错密码→故事页、无报错文案、故事页无分享」
### 1.55.0 · 2026-11-27 · 创建密码改到「点新建」时拦（跳转前）

- 密码校验从创建页前移到**关系空间列表页**：点「＋ 新建关系空间 / 添加一个关系空间 / 创建第一个空间」时立即弹密码框，密码正确才跳创建页
- 新增 `packageCouple/utils/create-gate.js`：内存态授权（2 分钟有效、一次性消费，不写本地存储）
- 创建页不再重复要密码：从列表页带授权进入则直接创建；直接打开创建页（深链）时仍会自己弹一次
- 服务端校验保持不变（`POST /couple-api/spaces` 的 `pass`，错误 403）
- 测试：新增 `spaces-gate.test.js` 18 项（跳转前拦截、空/错密码不跳转、正确才跳、授权消费、无授权时创建页自弹、界面不含密码）；`create-pass.test.js` 继续通过
### 1.54.0 · 2026-11-27 · 新建关系空间需要创建密码

- 「小火苗 - 新建关系空间」点击创建后先弹密码框；密码错误无法创建，界面不显示密码、无任何泄露提示
- 弹窗为页面内自绘（不依赖 `showModal.editable`）：空密码提示「请输入密码」、错误提示「密码不正确」、可取消
- **服务端强校验**：`POST /couple-api/spaces` 校验 `pass`，缺失或错误一律 403 `BAD_PASS`；可用环境变量 `CREATE_PASS` 覆盖
- 加入关系（`/spaces/join`）保持凭邀请码加入，不受影响
- 测试：`packageCouple/tests/create-pass.test.js` 14 项；服务端实测 无密码 403 / 错密码 403 / 正确创建成功

### 1.53.0 · 2026-11-26 · OJ 后台公考数据页 + 删除墓碑机制

- OJ 后台新增「公考数据」：用户列表（卷/申论/统计/答题数/最后同步、搜索）+ 单用户明细（单条删除、整用户清空）
- 读只读打开 SQLite、写走 `x-admin-token` 管理接口，保持 Node 单一写者
- 新增迁移 008 `deleted_at` 墓碑：管理端删除后，客户端补传旧数据被拦（`saved:false, deleted:true`），拉取时客户端删除本地副本，删除真正生效
- 服务端自检脚本 `exam_selfcheck.py`：真实读库 + 模板渲染 + 写路径临时数据清理
### 1.52.0 · 2026-11-26 · 合规：小火苗使用边界说明（个人主体审核）

- 审核反馈「用户生成内容（文字/图片/音）的记录、分享，属社交-笔记」；本版不删功能，按实际情况补充边界说明
- 8 个页面底部统一小字：**仅限两人私密互动工具 · 内容仅你们双方可见**；**不提供公开发布 / 广场 / 推荐 / 关注 / 评论 / 内容转发**
  - 覆盖：bind（加入关系空间）、join（邀请加入）、create、spaces、home、chat、timeline、listen
- 新增共享样式 `packageCouple/styles/boundary.wxss`（19rpx、灰棕、居中、细分隔线，弱化视觉）
- 核对全模块：无「广场/推荐/关注/评论/公开/热门/社区」字样；14 个页面的分享卡片**均不携带用户内容**（只跳首页/邀请页）
- 新增 `docs/compliance/REVIEW-NOTE.md`：可直接粘贴的审核备注、建议的小程序简介与类目、备用方案
### 1.51.0 · 2026-11-26 · 本地持久化 + 云端同步的稳健性补强

- **跨设备合并不再丢答案**：套卷按题目 id、申论按题号做并集合并；进度位置/当前题只认更新的那条（旧远端不会把本地进度拽回去），统计类保持整条覆盖（避免重复计数）
- **试卷缓存上限**：最多保留 8 份（LRU），存储写满时先清理旧试卷再重试，避免撑爆小程序 10MB 配额
- 试卷缓存键带数据版本（`exam:paper:v3:*`），数据版本升级会自动失效旧缓存
- 新增服务器侧管理脚本 `ops/exam_stats.py`：按用户汇总（卷/申论/统计/答题数/最后同步）+ 单用户明细
- 实测：服务器现有 12 条同步记录、覆盖 2 个账号（uid 5/53），含 paper/essay/stats 三类；`--user 53` 可列出每卷答题数与最后同步时间
### 1.50.0 · 2026-11-25 · 全页分享 + 入口/资料页兜底

- **公考全部 11 个页面支持分享**：转发给好友 + 分享到朋友圈（`onShareAppMessage` / `onShareTimeline` / `showShareMenu`）
- 分享内容逐页定制：真题卷（卷数题数动态）、做题页（带 `paper`+`jump`，好友点开直达同一题）、专项、申论、红领巾批改；错题本/报告/资料页统一回落到公考首页，**不把个人进度带进分享链接**
- 新增 6 张 5:4 分享封面（`packageExam/assets/share/`），与页面同一套纸感/靛蓝/朱砂配色
- 首页、做题页底部、申论首页新增可见的「分享」按钮（不必依赖右上角菜单）
- **入口兜底**：`goGongkao` 与身份模块 try/catch，门禁模块异常时仍能进题库；setup 页跳转失败自动回退公考首页，入口不再可能变成死按钮
- **完善资料页兜底**：头像不选也能用默认头像开始；新增「先不设置，直接做题」；`showShareMenu` 异常不影响页面
- 测试：新增 `exam-share.test.js`（11 页 × 标题/路径/路由/封面/菜单，约 110 项断言）与 `exam-setup.test.js`（跳转失败回退、默认头像、跳过）
### 1.49.0 · 2026-11-25 · 可靠性：离线兜底 + 备份还原 + 换机手册

- **客户端离线兜底**：题库索引/试卷/题型池/申论全部改为「缓存优先」，网络失败但本地有旧缓存时**继续可用**（不再白屏报错）；无缓存时才提示失败，不假装成功
- **应急换域名**：`wx.setStorageSync('exam:base', 'https://新域名/couple-api/files/exam')` 即可切数据源，不用重新发版（默认仍为 hhxpoint.me）
- **服务端备份升级**：从「只备 app.db、只留 7 天、同盘」升级为 **tar.gz 归档**（db + manifest + 头像），保留 14 日备 + 8 周备，备份后自动 `integrity_check` 与关键表对账，失败退出码 1
- **异地副本**：`ops/pull_backups.py` 拉到本机并校验 db sha256
- **恢复演练**：`ops/restore_drill.py` 本地验归档；`ops/restore_to_host.py` 可先解到临时目录再切生产（自动留 `app.db.before-restore-*` 回滚点）
- **健康巡检**：`src/healthcheck.js` 检查接口/备份新鲜度/磁盘/题库文件数，接 `ALERT_WEBHOOK` 可告警；新增公开端点 `GET /couple-api/status`
- **运维文档**：`answer-couple-server/docs/ops/`（总览 / 备份恢复 / 换机手册 / 故障预案）
- 实测：备份 44KB（users 27 / messages 87 / integrity ok）、异地拉取校验通过、恢复演练 `RESTORE_DRILL_OK`、服务器端还原到临时目录校验通过、巡检 `ok:true`
### 1.48.0 · 2026-11-25 · 账号统一：作答数据绑定用户 + 首次完善资料

- **统一身份**：公考作答数据绑定到 `users.id`（微信 openid 唯一），与「我的」页共用同一份 `userProfile`，不另造 ID
- **首次进入门禁**：点「公考题库」时若没有头像/昵称 → 先跳「完善资料」页（微信头像选择 `chooseAvatar` + 昵称输入 `type=nickname`），保存后自动回到公考首页
- **老用户不打扰**：资料已存在直接进模块；直接打开子页面（分享/历史栈）不拦，仅在公考首页顶部提示
- **本地数据按账号隔离**：键改为 `exam:p:<uid>:<paperKey>` / `exam:s:<uid>` / `exam:d:<uid>:<essayKey>`；历史键（无 uid）与登录前的 `local` 数据在首次读写时自动迁移，内容不丢
- **云端同步**：进模块 `GET /couple-api/exam/progress` 拉取并按 `updatedAt` 合并；作答后 2.5 秒防抖 `PUT` 上传；失败进待办队列下次重试；首次登录把本地历史 `batch` 上传一次
- **服务端**：新增 `exam_user_progress` 表（迁移 007）与 4 个接口（GET / PUT / batch / DELETE），单条 256KB、批量 60 条上限，旧数据不覆盖新数据（5 分钟时钟容差）
- **测试**：`exam-identity.test.js` 21 项（身份/迁移/隔离/拉取/上传/无 token）、`index-entry.test.js` 10 项（门禁分支 + 入口不串页）；服务端接口用签名 token 实测（PUT/GET/旧值不覆盖/401/batch）
### 1.47.0 · 2026-11-25 · 修复：公考题库入口跳到了考研页

- **根因**：`pages/index/index.js` 里原有考研卡片的 `goExam` 方法，新增公考入口时也用了 `goExam`；同一对象字面量中后者覆盖前者，且考研方法读 `data-type`（公考入口没有）→ 实际跳到 `/packagetoken/pages/exam/exam?type=undefined`
- **修复**：公考入口方法改名 `goGongkao`，`index.wxml` 绑定同步；考研 `goExam` 原样保留
- **防复发**：
  - 新增 `tools/scan_dup_keys.js`：扫描全部页面 `Page({...})` 顶层重复键（已扫 87 页，0 问题；并用构造用例验证过它确实能抓到）
  - 新增 `packageExam/tests/index-entry.test.js`：断言入口方法存在、跳转 URL 正确、考研方法未被破坏、WXML 绑定为 `goGongkao`、`goExam` 只定义一次
  - 冒烟新增 `index-gongkao-entry` 端到端用例：在真实模拟器里调用入口方法，断言最终路由是 `packageExam/pages/home/home`
### 1.46.0 · 2026-11-25 · 内容质量核查：解析全覆盖 + 申论要点清洗

- **内容审计**（26 卷 3257 题）：文字解析覆盖率 **100%**（中位 346 字、最短 35 字）；答案不在选项 0、空题干 0、空选项 0、重复选项 0、图推缺图 0、资料分析缺材料 0
- 990 道题的解析内含公式图（共 5586 张），图文保序；材料区图表 201 张
- **申论参考要点提取规则改进**：去引号与首尾标点、排除对话/转述句、结论句加权、按标点边界截断；240 条要点中以标点开头的 58 条 → **0 条**
- 数据版本号 3，本地旧缓存自动失效
- 新增 `audit_content.py`（内容审计）与 `deploy_essay.py`（申论单目录部署）两个管线脚本
### 1.45.0 · 2026-11-25 · 公考题库 M4：省考 10 套 + 真题分类

- 新增**省考 10 套 / 1148 题**：2025 上海（A 类）、山东、江苏（A 类）、浙江（A 类）、广东；2024 四川、河南、湖北、深圳、天津
- 题库总量：**26 卷 / 3257 题 / 5583 张图（42MB）**，`verify_images` 校验缺失 0 / 空白 0 / 损坏 0
- 历年真题页新增**全部 / 国考 / 省考**筛选，按年份分组
- 判断题支持：源数据中「题干以括号结尾、无选项、答案为 A/B」的题目自动合成「正确 / 错误」两个选项，并标注题型为判断题
- 省考卷命名规则：`sk<年份>-<省份简称>[-<类别>]`（如 `sk2025-sh-a`），联考为 `lk<年份>-<省份>`
- 题型池扩到 **2772 题**（跨国考 + 省考）
- 测试：静态检查 10 页；四套逻辑测试全过；模拟器冒烟 22 页（新增省考判断题渲染用例）

### 1.44.0 · 2026-11-25 · 公考题库 M3+M4：申论 6 套 + 红领巾批改

- 新增**申论 6 套**国考真题：2025 副省级 / 地市级 / 行政执法卷、2024 副省级 / 地市级、2023 副省级（每套 4–5 篇材料、5 道题、约 7000 字材料）
- **材料 / 题目 / 作答** 三 Tab：材料分「资料 N」整篇阅读，题目页带分值、字数要求、引用材料序号
- **字数统计**（去空白计字，超限标红）、**草稿自动保存**（输入 5 秒后 + 退出/切后台时落盘）、**计时器**（按进入时间累计）
- **要点自评**：每题 8 条参考要点（由材料关键句按规则提取），勾选后按「分值 ÷ 要点数」折算自评分
- **红领巾批改**：确定性规则引擎，满分折算 —— 要点覆盖 60% + 结构规范 25%（分条 10% / 字数 10% / 扣材料 5%）+ 表达完整 15%；输出总分、分项得分、逐条要点命中（含命中词）、待改进项与改进建议
- 批改结果落盘，同一份作答重复批改结果完全一致；界面与代码文案均不使用「AI / 智能生成 / 大模型」表述
- 数据：`/couple-api/files/exam/essay/`（6 套 + 索引），全部 200
- 测试：`exam-essay.test.js` 24 项、`essay-grader.test.js` 22 项（含「输出无 AI 字样」断言）

### 1.43.0 · 2026-11-25 · 公考题库 M2：16 卷全量 + 专项/错题/报告

- **全量上线国考 2020–2025 行测 16 卷，共 2109 题**（副省级 / 地市级 / 行政执法）
- 图片 **3722 张 webp（8.1MB）**，上线前校验：缺失 0 / 空白 0 / 损坏 0
- 新增**专项练习**：10 个题型池（图推 160、定义 158、类比 185、逻辑 122、逻辑填空 273、片段阅读 242、语句表达 95、数学运算 186、常识 227、政治 137），共 1785 题跨卷抽题
- 新增**错题本**：按卷归类，点题号直接跳回原卷重做；答对后自动移出
- 新增**学习报告**：累计/正确率/连续天数 + 各卷完成度与正确率
- 做题页支持 `pool` 专项模式与 `jump` 定题跳转；专项进度与套卷进度分开记录
- 数据管线补齐：`enumerate`（枚举卷）→ `fetch_all` / `fetch_via_gh`（并发抓取）→ `parse`（含题型纠偏）→ `build_images` → `build_pools` → `build_index` → `verify_images`（闸门）→ `deploy_exam_tar`（打包部署）
- 数据规模：服务端 `uploads/exam/` 共 3759 文件 / 29MB
- 测试：`exam.test.js` 28 项 + `exam-pool.test.js` 9 项；静态检查 7 页；模拟器冒烟 18 页（路由+数据断言全过）

### 1.42.0 · 2026-11-25 · 公考题库（M1）

- 首页「二手估价」下方新增**公考题库**入口（靛蓝配色、96×96 图标，与既有入口同一套视觉令牌）
- 新增子包 `packageExam`（4 页）：公考首页 / 历年真题 / 做题页 / 答题卡
- 首批上线：**2025 国考行测（副省级）135 题**，其中图形推理 10 题；图片 **215 张 webp（0.44MB）**
- 做题页：图文混排保序、**图推整图展示并可点按放大**、资料分析材料可折叠、选项即时判对错、答案解析、断点续做
- 答题卡：五列网格按「答对/答错/未做」着色，点题号直接跳转
- 作答记录与统计（今日 / 正确率 / 累计）仅存本机，不上传
- 数据托管：`/couple-api/files/exam/`（索引 30 分钟缓存、试卷 24 小时缓存、图片长缓存）
- 新增 `tools/exam-pipeline/`：抓取 → 解析 → 图片转码 → 索引 → 部署 全链路脚本
- 测试：`packageExam/tests/exam.test.js` 28 项全过；模拟器冒烟 exam-home / exam-papers / exam-practice 三页通过

### 1.41.3 · 2026-11-25 · 历史接线修复与稳定性

- 举报：**不能举报自己的发布**（服务端 `SELF_REPORT` 拒绝）；举报失败时展示服务端原文，不再笼统提示
- 举报自动下架后：`navigateBack` 增加失败兜底 → 分享卡片冷启动也能回到市场页（原先会停在一个已下架的详情页）
- `packageGithub/utils/tencent-translator.js`：`miniprogram_npm/crypto-js` 从**模块顶层 require** 改为**延迟加载 + try/catch**，
  修复「未执行过『构建 npm』时翻译页与文章页直接白屏」；未配置密钥时返回可读提示，而不是发出无效签名请求
- `packageGithub/pages/translate`：移除两个指向不存在方法的 `bindtap`（点语言条会报错）；图片翻译缺依赖时提示先「构建 npm」
- `resume/pages/edit`：补齐 `noop` 占位方法（5 处 `catchtap` 之前点到会抛错）
- 新增静态检查脚本 `tools/check_pages.py`（`python tools/check_pages.py <小程序根目录>`）：全项目 **78 页 / 832 个事件处理 / 127 处跳转 / 124 个 require** 全通过
- 验收：服务端 E2E **54 项**；客户端 8 个测试文件全过；`tools/check_pages.py` 全项目通过
- 版本包体（上传实测）：总包 **6.9 MB**（7,253,278 字节）、`packageTrade` **234.5 KB**
- 已上传开发版 **1.41.3**，体验二维码 `answer-preview-1413.jpg`

### 1.41.2 · 2026-11-24 · 举报阈值自动下架 + 审核审计落表

- 举报累计达到阈值（默认 **3** 次，`TRADE_REPORT_THRESHOLD` 可配，0 = 关闭）时，**自动把已公开的发布改为已隐藏**
  并写入系统说明「系统自动隐藏：举报达到 N 次，等待人工复核」
- 举报接口返回 `auto_hidden` / `report_count`；小程序在触发自动下架时弹告知框（不再只提示「已提交举报」）
- 新增审核审计表 `trade_review_logs`（迁移 `006_trade_review_logs`）：记录 来源状态 → 目标状态、说明、操作人、来源（`admin_api` / `auto_report`）
- 新增管理接口 `GET /trade-api/admin/review-logs/:id`（`x-admin-token`）；删除发布时同步清理审计行
- OJ 后台「二手审核」的「审核记录」改为读该表，并显示「人工 / 系统自动」来源标签
- 新增页面测试 `packageTrade/tests/trade_report_autohide.test.js`（5 项）
- 验收：本地 8 个测试文件全过；服务端 E2E 扩到 **53 项**（含阈值触发、公开列表移除、审计来源、人工复核恢复）
- 版本包体（上传实测）：总包 **6.9 MB**（7,256,295 字节）、main 755.9 KB、`packageTrade` **233.9 KB**
- 已上传开发版 **1.41.2**，体验二维码 `answer-preview-1412.jpg`

### 1.41.1 · 2026-11-24 · 驳回理由回传

- 「我的发布」：未通过 / 已隐藏且后台留了说明时，卡片直接显示「审核说明：…」（待审、已通过不显示）
- 服务端：`trade_listings` 新增 `review_note` / `reviewed_at`（迁移 `005_trade_review_note`，加法式，不改旧列）；
  `POST /trade-api/admin/review` 支持 `note`；**审核意见只对发布者本人返回**，公开列表与公开详情一律为空
- OJ 后台「二手审核」详情页：可填写并回显审核意见（发布者可见），改为通过时自动清空
- 新增页面测试 `packageTrade/tests/trade_mylist_reason.test.js`（8 项：显示条件、原文保留、状态本地化）
- 服务端 E2E 扩到 **38 项**：驳回带说明 → 仅本人可见 → 公开侧不泄漏 → 重新通过后说明清空
- 验收：本地 7 个测试文件全过；服务端 38 项全过；线上数据清理后为 0 条
- 版本包体（上传实测）：总包 **6.9 MB**（7,254,269 字节）、main 755.9 KB、`packageCouple` 555.5 KB、`packageTrade` **232.0 KB**
- 已上传开发版 **1.41.1**，体验二维码 `answer-preview-1411.jpg`

### 1.41.0 · 2026-11-24 · 发布前选型器与链路修正

- 新增**发布前型号选择器**：`pages/publish/publish` 在无 `id` 时进入选择器（68 款可搜索、按品类切换、显示配置摘要与参考区间），选中后自动带出配置、成色与参考价
- 修复公开浏览页「去发布」的死胡同：原先跳转缺少 `id`，会落到「没有找到这款设备」；现在带上当前品类，`mylist` 的「去发布」进入全部品类选择器
- 首页分享文案改为全品类（`onShareAppMessage` / `onShareTimeline`，不再写死「38 款游戏本」）
- 服务端同步修复：删除发布时一并清理 `trade_reports`，避免孤儿举报记录累积（见第三节）
- 新增页面级测试 `packageTrade/tests/trade_market_flow.test.js`：选型器、公开列表、详情分享、举报、我的发布
- 新增模块文档 [modules/trade/README.md](modules/trade/README.md)，并补齐 `README.md`、`modules/overview.md`、`docs/README.md`、`packageTrade/README.md`
- 清理 `packageTrade/assets/devices/`（本地 38 张无引用占位图 326 KB；远端同目录的 jpg/png 副本共 77 个文件一并删除）：图片已全部改为服务器外链，代码包同步减重
- 版本包体（上传实测）：总包 **6.9 MB**（7,251,773 字节）、main 755.9 KB、`packageCouple` 555.5 KB、`packageTrade` **229.5 KB**（清理前 548 KB）
- 验收：6 个本地测试文件全过；服务端 E2E 28 项通过（含发布→审核→公开→举报→删除全链路）
- 已上传开发版 **1.41.0**（微信开发者工具 CLI，绕开上传密钥 IP 白名单），体验二维码 `answer-preview-1410.jpg`

### 1.40.2 · 2026-11-23 · 详情页直接分享

- 设备详情底部新增「分享小程序卡片」按钮（`open-type="share"`）
- 分享卡片携带当前型号 + 已选配置版本，好友打开直接落到同一配置
- 补齐 `onShareTimeline`，右上角可分享到朋友圈
- 分享标题带当前配置的二手参考价；卡片图使用当前设备图
- 详情页导航标题按品类显示（游戏本/手机/游戏机详情）
- 分享按钮与「生成我的估价单」并排，底部增加分享说明

### 1.40.1 · 2026-11-23 · 图片压缩与稳定加载

- 68 张实物图统一用 ffmpeg 压缩为最大 900px、JPEG，服务器总图片体积从约 12MB 降到更小
- 图片统一走 `hhxpoint.me/couple-api/files/trade-assets/final/<id>.jpg`
- 68 个最终图片 URL 全部校验为 `image/*` 且非空
- 1.40.0 的全量实物图和来源清单保持不变

### 1.40.0 · 2026-11-23 · 68 款全量真实实物图

- 68 款设备全部替换为真实产品图/实拍图，不再有占位图、统一示意图
- 图片来源：Wikimedia Commons 开放授权 + 品牌官方/媒体产品图
- 新增 `docs/TRADE_IMAGE_SOURCES.md`：逐款来源页、当前许可、采购备注
- 非 CC 图暂时标注“待购买来源版权”，便于统一采购
- 图片统一托管在 `hhxpoint.me/couple-api/files/trade-assets`，小程序不再依赖外部图片站
- 全部 68 张图片 URL 校验通过（image/*，非空）
- 1.39.0 五子棋本地/人机/聊天功能保留

### 1.39.0 · 2026-11-23 · 五子棋本地 / 人机 / 对局聊天

- 五子棋新增三种模式：本地双人、人机、在线双人
- 人机模式调用 `https://hhxpoint.me/api/gomoku-best-move` 的 Rapfi 引擎
- 思考深度三档：入门 300ms / 进阶 1.2s / 挑战 3.8s；服务端接口支持 `think_ms`（默认 6000ms 兼容旧调用）
- 人机入口不要求对方在线；入门档加入轻微随机性，避免新手被碾压
- 对局聊天复用悄悄话 `/messages` + couple-ws `message` 事件；在五子棋里发送/接收，会原样出现在悄悄话，同一个消息窗口
- 聊天抽屉支持最近 40 条、未读角标、发送中状态、撤回同步
- 服务端无新增数据库表；AI 服务仅新增可选参数，旧调用不受影响
- 测试：GOMOKU_PAGE_OK（本地交替 + 人机落子）、GOMOKU_OK、WS 6/6

### 1.38.0 · 2026-11-23 · 小火苗五子棋

- 小火苗新增五子棋对弈入口，复用 couple-api / couple-ws
- 15×15 木纹棋盘，Canvas 2D 绘制、黑先、五子连珠判定
- 双人在线实时落子；断线重连 sync_req/state 恢复棋局
- 开局握手、认输、再来一局、回到大厅
- 服务端 ws 新增 gomoku 事件中继（同一 couple 空间内广播，不落库）
- 集成测试：`tests/gomoku_ws.test.js` 6 passed / 0 failed
- 客户端 VS 面板、回合呼吸光、最后一手标记、胜利连珠高亮

### 1.37.1 · 2026-11-22 · 公开市场图与审核链路

- 服务器 trade-api 上线：上传、发布、公开列表、详情、举报、我的发布、审核
- 客户端新增：带图发布、公开浏览、公开详情、我的发布
- 图片：从 Wikimedia Commons 获取 37 张开放授权实物图（部分为同系列参考图，已标注作者/许可证）；其余保留示意图/占位图
- 服务器部署 `trade-api` 到 hhxpoint.me，Nginx 增加 `/trade-api` 路由
- 发布默认 pending，审核通过才公开；后台审核工具 `answer-couple-server/tools/trade_review.py`
- 公开列表无评论/私聊/交易

### 1.37.0 · 2026-11-22 · 公开二手市场（服务器端）

- 新增 `trade-api`（Express/SQLite）部署到 `hhxpoint.me`：
  - `/trade-api/upload`：实拍图上传到服务器（1.5MB 上限）
  - `/trade-api/listings`：发布（pending 审核）
  - `/trade-api/listings`：公开列表（仅 approved）
  - `/trade-api/listings/:id`：详情/举报
  - `/trade-api/listings/mine`：我的发布
  - `/trade-api/admin/review`：审核通过/拒绝/隐藏
- 新增客户端页面：发布、公开浏览、公开详情、我的发布
- 复用 `couple-api/login` token 做鉴权；图片存 `/couple-api/files/trade-assets`
- 公开列表不含评论、私聊、交易、联系方式
- 发布默认待审核；审核工具：`answer-couple-server/tools/trade_review.py`
- 目录仍为 68 款（38 游戏本 + 20 手机 + 10 游戏机）
- 目录实物图仍以示意图/占位图为主；用户发布图是真实上传图

### 1.36.0 · 2026-11-22 · 全品类扩展

- `packageTrade` 扩展为全品类：38 款游戏本 + 20 款手机 + 10 款游戏机，共 68 款、83 个配置
- 首页/列表新增品类切换；品牌和 GPU 筛选按品类适配
- 详情、估价、海报、小程序直分享全部支持手机/游戏机
- 估价表单沿用成色/电池/屏幕/维修/配件/保修，手机与游戏机均可使用
- 4 张游戏机实物图来自 Openverse/Wikimedia CC 授权（已记录许可证/作者）
- 其余型号暂用示意图/占位图，并在详情页明确标注，不冒充实拍
- 直接分享小程序卡片继续支持全品类

### 1.35.0 · 2026-11-22 · 小程序卡片直分享

- 新增 `pages/share/share`：好友通过小程序卡片直接打开一张估价单，不需要先保存图片
- 分享数据只包含型号/配置/成色/价格白名单字段，不放自由文本、照片、联系方式
- 海报页新增「直接分享小程序」按钮，`onShareAppMessage` 分享好友，`onShareTimeline` 支持朋友圈
- 分享页自身支持再次分享，形成传播链路
- 仍不做公开列表、评论、私聊或交易
- 38 款游戏本目录继续保留

### 1.34.1 · 2026-11-22 · 二手估价扩容与稳定性

- 游戏本目录从 24 款扩到 **38 款 / 46 个配置**，新增拯救者 Y9000X、ROG 幻16/枪神8、暗影精灵10、外星人 m18、掠夺者18、泰坦 GE78、技嘉 AORUS、神舟战神、雷神 ZERO、机械革命苍龙、七彩虹隐星、天选 Air 等
- 覆盖 14 个品牌，补齐戴尔/外星人/雷蛇/技嘉/神舟等常见品牌
- 海报导出 DPR 上限 2，避免高 DPR 设备 Canvas 内存过大
- 行情首页/列表支持朋友圈分享入口；个人估价单仍通过“保存图片→朋友圈发布”
- 价格口径继续明确为“发售价 + 折旧模型参考”，不编造成交样本

### 1.34.0 · 2026-11-22 · 游戏本二手估价（纯本地）

- 新增 `packageTrade` 子包：24 款游戏本、32 个配置、真实规格与参考区间
- 首页新增「二手估价」入口，不改变原有首页结构
- 支持型号搜索、品牌/GPU 筛选、配置选择、成色/电池/维修/屏幕/配件/保修估价
- 生成 Canvas 2D 估价单；保存相册、分享图片给好友，朋友圈保存图片后发布
- 照片与估价记录只存本机，不上传服务器；无交易、无评论、无公开列表
- 价格口径：发售价 + 折旧模型，标注“模型参考/非成交承诺”，不编造成交样本
- 设备图为自绘示意图，规避未授权品牌素材
- 单元测试：`packageTrade/tests/trade_data.test.js`、`trade_smoke.test.js`

### 1.33.1 · 2026-11-21 · 首页视觉实验回退

- 回退 1.33.0 的首页 Quiet Editorial 实验，恢复 1.32.8 首页结构与样式
- 保留你画我猜、全局资料同步等业务改动，不受影响
- 回退自定义导航与新版 tabBar 图标，恢复原 tabBar 配置
- 设计提案保留在仓库外，不再随小程序发布

### 1.33.0 · 2026-11-21 · 首页 Quiet Editorial 重塑

- 首页从“渐变 + 多色卡片墙”改为纸质编辑感：纸色、墨色、陶土、鼠尾草
- 自定义刊头 + 大标题 + 一句话定位；自定义导航避开微信胶囊
- 两个主入口（小火苗/今天吃什么）+ 01 Study / 02 Tools / 03 Labs 三段式
- 28 个功能入口全部保留（handler 对比 old=28/new=28）
- 学习区用留白列表，工具/实验室用统一 code 双列 tile
- tabBar 改为同套细线图标与纸色/陶土色
- 背景使用纯 CSS 极细纸纹，不引入网络图片/字体/UI 库
- 设计说明：`docs/design/home-redesign.md`

### 1.32.8 · 2026-11-19 · 你画我猜单页面与连接保活

- 新增单页面实例守卫：重复打开/分享不会叠加第二个游戏页、第二个 socket
- 回前台强制重建 socket，断线自动重连并 `sync_req` 恢复画布
- 游戏页显示连接状态；断线时禁止画/猜并提示正在重连
- `onHide` 标记连接失效，`onShow` 重连，避免“假在线”
- 修复上一轮迟到笔迹/输入框残留（沿用 game_id+round 过滤）

### 1.32.7 · 2026-11-19 · 交换回合画布/输入残留修复

- 所有笔迹事件增加 `game_id + round`，交换回合后自动丢弃上一回合迟到事件
- 新回合强制清空画布、`roundReveal`、输入框
- 猜词栏在画手回合加 `hidden`，修复原生 input 幽灵残留
- 旧回合 `round_end/correct/guess` 事件做回合校验，避免覆盖新回合
- Node canvas smoke 继续通过

### 1.32.6 · 2026-11-19 · 画板坐标兼容兜底

- 触摸坐标在部分基础库返回页面坐标时，自动识别并减去画布 rect
- 不影响已正确返回 canvas 内坐标的机型
- Node canvas smoke 继续通过

### 1.32.5 · 2026-11-19 · 你画我猜画板可画/双端同步修复

- 修复 2D canvas 初始化：`fields` 与 `boundingClientRect` 分开查询，节点未就绪自动重试 10 次
- 画板显示「画板准备中」；首次进入/重开一局会重建 canvas，避免复用已销毁节点
- 触摸坐标兼容画布内坐标与 pageX/pageY；画手落笔立即绘制，移动线段 45ms 节流同步
- 画手完整笔画通过 `stroke` 落库到当前画布，猜词方按 `point/stroke/strokes` 重绘；断线 `sync_state` 拉回画布
- 新增 Node 画布 smoke：`CANVAS_SMOKE_OK`

### 1.32.4 · 2026-11-19 · 资料同步失败兜底

- 小火苗资料页自动带入失败时显示可编辑表单（不再停在错误提示页），可重新选头像/昵称保存
- 同步失败保留本地 dirty，不覆盖个人中心已修改资料

### 1.32.3 · 2026-11-19 · 全局资料离线修改保护

- 新增 `globalProfileDirty` 标记：个人中心保存后若服务端同步失败，下次 `onShow` 不会被服务端旧资料覆盖
- `syncFromServer` 在 dirty 时返回本地资料；`pushLocalProfile` 成功后清除 dirty
- 头像/昵称同步继续使用服务端 `openid` 唯一身份，不重复建号
- 文档补充离线草稿语义

### 1.32.2 · 2026-11-19 · 个人中心与小火苗全局资料同步

- 新增 `utils/global-profile.js`：以服务端 couple 用户（openid 唯一）为全局身份
- 个人中心注册后自动 `wx.login` → `/couple-api/profile`，小火苗首次资料页检测到完整资料直接进入，不重复选头像/昵称
- 小火苗资料页保存后回写本地 `userProfile`，个人中心 `onShow` 展示同一份资料
- 本地已有资料、服务端为空时，小火苗资料页自动带入并保存
- 防重复：in-flight 去重、服务端资料比对后跳过重复写、openid 唯一用户
- 失败兜底：本地先保存，网络恢复后 `onShow` 自动重试；401 自动重新登录
- 退出登录清理全局 token/资料，避免个人中心被立即回填
- 文档：`docs/global-profile.md`

### 1.32.1 · 2026-11-19 · 你画我猜分享画面与等待按钮升级

- 新增高级分享卡：`assets/draw-guess-share.png`（1000×800，治愈系手绘画板/爱心/调色盘）
- 分享面板：双人头像 + 小画板预览 + `open-type="share"` 自定义按钮；分享标题/路径/封面图统一
- 「等 TA 一起」改为真正的状态按钮：奶油底 + 虚线边 + 呼吸圆点，不再是原生 disabled 灰色按钮
- 「开始画画」按钮增加渐变、内高光、轻微流光与按压缩放
- 首页大厅增加「分享这块小画板」入口；结算页也增加分享入口

### 1.32.0 · 2026-11-19 · 你画我猜迁移进双人关系空间

- 新增：`packageCouple/pages/draw-guess`，入口在首页「侧耳倾听」下方
- 交互：同一关系空间两人实时画/猜，5 轮（可选 3/5/8），画手轮换、计时、计分、提示、结算
- 通信：复用 `wss://hhxpoint.me/couple-ws`，服务端只校验 token/空间成员并广播；没有房间号/大厅/陌生人
- 移除：旧的独立 `pictionary` 子包、应许之地入口、`hhxgo.tech` 房间创建逻辑
- 画板：`canvas type="2d"`，归一化坐标、45ms 线段节流、橡皮/撤销/清空、暖色治愈画笔
- 词库：10 类 360+ 词（食物/动物/日常/自然/交通/人物/建筑/娱乐/动作/节日）
- 文档：[docs/modules/couple/draw-guess.md](modules/couple/draw-guess.md)
- 已通过微信开发者工具预览/上传开发版 **1.32.0**（6.6MB，主包 681KB，packageCouple 505KB）
- 测试记录：[docs/modules/couple/draw-guess-test.md](modules/couple/draw-guess-test.md)

### 1.31.2 · 2026-11-18 · 小火苗改名点击修复
- 修复：首页点小火苗名字无反应/无法改名
- 根因：宠物卡片的 `.pet-ambient` 装饰光晕尺寸 540×430rpx，在 330rpx 高的 `.pet` 内向上溢出约 146rpx，覆盖了上方 `.pet-name` 的点击区域，且未设置 `pointer-events: none`，导致点击被装饰层拦截
- 修复：装饰层增加 `pointer-events:none`；名字区域提升层级并扩大点击区；提示文案也绑定改名
- 同时将 `wx.showModal({editable:true})` 改为**页面内自定义改名弹窗**，不依赖系统弹窗的 editable 兼容性，样式与小火苗暖色系统一致
- 版本：**1.31.2**（已上传 DevTools 开发版）

### 1.31.1 · 2026-11-18 · 小火苗界面协调性优化
- **侧耳倾听**：深色夜间主题改为暖白纸感 + 铜色语音气泡 + 珊瑚录音按钮，与悄悄话/首页统一
- **悄悄话**：连续消息只显示一次头像（增加透明占位保持对齐）；头像 76→64rpx；气泡字号/宽度/内边距收紧；发送状态移出 flex 行，避免被挤到气泡旁；顶栏加安全区
- **纪念日**：移除遮挡卡片的悬浮「＋ 添加纪念日」，改到「全部纪念日」标题栏右侧；标题顶部增加呼吸感
- **首页/关系大厅**：英文昵称标题自动显示为「和 Chrrich. 的小火苗」，避免中英粘连
- 逐页 DevTools 截图检查；编译 293 文件 / 产物约 8.22MB
- 详细记录：[docs/modules/couple/ui-refinement.md](modules/couple/ui-refinement.md)

### 1.31.0 · 2026-11-18 · 悄悄话延迟优化
- 客户端乐观发送：点击后立即出现「发送中」气泡、清空输入，服务端返回后替换；失败可重试
- 消息幂等：`client_msg_id` + 部分唯一索引，重试/并发不重复
- 聊天本地缓存：按空间缓存最近 50 条，进入先渲染缓存；`me` 与最近消息并行、WS 预连接
- WS 在线时停止 8s 轮询，断线才恢复；消息增量渲染/滚动优化
- 服务端：微信 API keep-alive、`msgSecCheck` 2 分钟短缓存、800ms 超时预算、消息幂等、慢请求/消息时序日志
- 数据迁移：`messages.client_msg_id` + 索引（`003_chat_idempotency`）；迁移前备份
- 验证：服务端 24 项测试通过；编译 293 文件 / 产物约 8.22MB
- 已上传开发版 **1.31.0**（使用微信开发者工具 CLI 上传，避开上传密钥 IP 白名单限制；上传包约 7.8MB）
- 详细说明：[docs/modules/couple/performance.md](modules/couple/performance.md)

### 1.30.0 · 2026-11-18 · 小火苗全界面定制分享
- 新增 9 张定制分享封面（800×640，暖白纸感/铜色火苗/编辑式排版/细线颗粒）
- 12 个小火苗页面全部接入分享：大厅/创建/加入/主页/绑定/悄悄话/时光/发布时光/纪念日/编辑纪念日/侧耳倾听/资料
- 分享文案按页面定制：大厅「和重要的人，一起养一只火苗」、悄悄话「有些话，只说给懂的人听」、时光「把今天，收进我们的时光」等
- 动态文案：主页显示小火苗等级/连续守护天数；纪念日显示下一个纪念日倒计时；独身空间显示邀请文案
- 分享路径统一带 `space` / 邀请码，避免落地空页面；新增 `utils/share.js` 统一封面/路径
- 封面资产约 285KB，`packageCouple` 约 0.45MB；编译 293 文件 / 产物约 8.22MB
- 设计说明：[docs/modules/couple/share-design.md](modules/couple/share-design.md)

### 1.29.2 · 2026-11-18 · 多关系空间
- 数据模型：`couples` 新增关系类型/标题/创建者/最近活跃；`couple_members` 新增身份标签/已读游标/置顶（加法式迁移）
- 新增空间服务：大厅列表、创建、加入、详情、修改、解除（需二次确认，双方删除）
- 新增 `resolveSpace` 中间件：`X-Space-Id` / `space_id` / 默认空间；非成员 403、不存在 404
- 旧接口兼容：`/me` 保留旧字段并新增 `spaces`；`/couple/create|join|unbind` 保持旧语义
- WebSocket 支持 `space_id`，事件带空间标识
- 限制：8 空间/用户、2 人/空间；创建/加入/退出限流；标签/标题内容安全
- 新增 `POST /couple-api/messages/read` 已读游标（大厅未读数）
- 服务端集成测试：22 项通过（创建/加入/多空间/越权/旧接口/解除/上限）
- 生产已迁移并开启 `MULTI_SPACE_ENABLED=1`；迁移前备份 `pre-multispace-consistent-*.db`
- 客户端新增关系空间大厅（`packageCouple/pages/spaces`）、创建/加入页、空间上下文与请求头、首页空间切换/关系标签、聊天已读
- UI：暖色玻璃卡片、关系色徽章（家人/恋人/朋友/自定义）、火苗摘要、未读/最近消息、空状态与骨架屏
- 管理：长按/「···」可设置关系类型与我的称呼、修改空间名、解除关系（二次确认）
- 小程序编译通过（292 文件 / 产物约 7.93MB），上传开发版 **1.29.2**（1.29.0/1.29.1 为中间版本）
- 详细说明：[docs/modules/couple/multi-space.md](modules/couple/multi-space.md)

### 1.28.0 · 2026-11-18 · 菜谱真实照片全量补齐
- 40 道菜谱**全部补齐真实照片**（Pexels 免费商用图 + 少量 Wikimedia CC/PD 图）
- 逐道人工筛选：主料/菜品匹配、构图与光线优先；统一裁切 4:3、调色、压缩为 600×450（约 35KB/张）
- 图片来源与许可页更新：40 条记录（Pexels License / CC、原图页链接、作者）
- 子包约 1.5MB（40 图 1.36MB + 数据/代码），仍低于 2MB 限制
- 少量家常菜为同菜系/做法的近似实拍图，已在来源页标注；后续可继续替换
- 构建工具补充：Pexels 图源采集（r.jina.ai 读取搜索页，无需 API key）、候选拼图、压缩装配脚本

### 1.27.0 · 2026-11-18 · 「今天吃什么」纯本地菜谱模块
- 新增独立子包 `packageRecipe`（5 个页面）：首页/详情/冰箱模式/收藏/图片来源
- 40 道家常菜结构化数据：食材、步骤、小贴士、分类、口味/场景标签
- 纯本地检索（无服务端/无大模型）：查询解析（食材/时间/口味/分类）+ 多路召回 + 规则排序
- 冰箱模式：勾选现有食材 → 匹配度、缺料提示（基础调料视为默认有）
- 本地收藏/历史/最近搜索（`wx.setStorage`，不跨设备）
- 图片：Wikipedia/Wikimedia Commons 许可图片 19 张（600×450 压缩），无合格图的菜谱使用统一设计封面；新增「图片来源与许可」页
- 构建工具：`tools/recipe-build/`（数据校验/构建、图片抓取与压缩；不打包）
- 首页新增「今天吃什么」入口卡片，与小火苗入口风格协调
- 包体积：子包约 0.73MB；整体编译 282 个文件 / 打包产物约 7.12MB（≤20MB）
- 已知限制：19/40 有真实照片；菜谱更新需发版；收藏不跨设备
- 详细说明：[docs/modules/recipe/README.md](modules/recipe/README.md)

### 1.26.0 · 2026-11-17 · 音频内容安全
- 接入微信 `mediaCheckAsync`：每条语音发送后自动异步审核
- 新增消息推送回调 `/couple-api/wx/callback`：支持明文/安全模式、JSON/XML
- 审核结果落库：`trace_id / check_status / check_label / hidden / checked_at`
- 违规语音自动下架，双方显示「未通过内容审核，已隐藏」；管理员后台可审计
- 关键文件：`packageCouple/pages/listen/listen.js|wxml`、`packageCouple/utils/couple-api.js`
- 服务端：`src/wx.js`、`src/app.js`、`src/db.js`（详见 server 文档）
- 验收：回调自测 12/12；真实语音回调约 10 秒内状态 `pending → pass`

### 1.25.0 · 2026-11-17 · 侧耳倾听（语音信箱）
- 新增独立子包页面 `packageCouple/pages/listen`
- 按住说话（最长 60 秒，自动停止发送）、上滑取消、录音浮层动效
- 音频 mp3、16kHz、24kbps；服务端 ffprobe 校验真实时长
- 语音消息播放（InnerAudioContext，静音键下也播放）、进度/波形高亮
- 支持 2 分钟内撤回；实时推送 + 10 秒对账
- 首页新增「侧耳倾听」入口，显示语音条数
- 后台新增语音面板：时长、发送人、播放器、下载、审核状态
- 关键文件：`packageCouple/pages/listen/*`、`packageCouple/utils/couple-api.js`、`app.json`、`pages/home/*`

### 1.24.0 · 2026-11-17 · 纪念日日历视觉与节日
- 新增 `packageCouple/utils/chinese-calendar.js`：1900–2100 农历转换 + 节日识别
  - 支持：春节、元宵、清明、端午、中秋、除夕、七夕、重阳、腊八、元旦、劳动节、国庆、情人节、妇女节、青年节、儿童节、教师节、平安夜、圣诞、母亲节、父亲节
  - 农历闰月、除夕判定、清明寿星公式、第 N 个周日计算
- 日历日期下方以宋体小字展示节日；今天/选中态自动适配颜色
- 月份切换滑入动画、日期按压回弹、列表错峰入场、FAB 浮动
- 修复页面底部背景色带（统一 `page` 底色与渐变结束色）
- 验收：25/25 节日日期用例通过（2025–2035 春节等）

### 1.23.1 · 2026-11-17 · 纪念日稳定性
- 修复纪念日页在 me 未缓存时的加载逻辑；完善空数据/冷却重试

### 1.23.0 · 2026-11-17 · 我们的纪念日
- 新增 `packageCouple/pages/anniversary`（日历 + 列表 + 倒计时）与 `anniversary-edit`
- 支持每年重复、单次日期、下一次日期与剩余天数、增删改
- 自绘月历：今天描边、选中渐变、可滑动翻月、点日期查看当日纪念日
- 首页新增入口与倒计时副标题
- 后台「纪念日」面板增加下一次日期与倒计时

### 1.22.0 · 2026-11-17 · 我们的时光
- 新增 `packageCouple/pages/timeline` 与 `timeline-edit`
- 图文记录：文本 ≤1000 字、最多 9 图；客户端压缩后逐张上传
- 时间线分页（10 条/页）、下拉刷新、图片大图预览、九宫格排版
- 实时推送新记录、删除同步；服务端图片校验与文件清理
- 后台「时光/相册」面板：缩略图 + 灯箱查看

### 1.21.1 · 2026-11-17 · 聊天布局修复
- 修复悄悄话消息区被内容撑高、输入框被顶出屏幕的问题
- `msg-list` 使用 `flex:1 1 0; height:0; min-height:0;` 内部滚动
- 输入区固定底部、键盘弹出自动收缩、安全区适配

### 1.21.0 · 2026-11-17 · 悄悄话增强
- 支持 2 分钟内撤回（双方同步系统提示）
- 支持引用对方消息回复（气泡内引用块，引用内容撤回后显示「消息已撤回」）
- 仿微信长按菜单：复制 / 引用 / 撤回；消息时间分隔、新消息提示
- 服务端新增消息撤回与引用字段；后台展示撤回与引用状态
- 验收：服务端 13/13 用例通过

### 1.20.0 · 2026-11-17 · 小火苗形象升级
- 小火苗改为分层材质：外焰/内焰/核心高光 + 环境光晕 + 内阴影 + 地面投影
- 新增火星粒子、呼吸/闪烁/脉冲动效、表情细节（眼神光/腮红/心情表情）
- 首页入口、绑定页小火苗同步统一；纯 WXSS 实现，无额外资源

### 1.19.0 · 2026-11-17 · 资料与小火苗自定义
- 首次进入强制设置微信昵称/头像（`chooseAvatar` + `type="nickname"`）
- 头像 base64 上传、服务端校验与旧头像清理；昵称内容安全检测
- 小火苗支持自定义名字（1–12 字），双方实时同步
- 首页/聊天/绑定页展示双方头像；后台展示头像与名字
- 验收：服务端 11/11 用例通过

### 1.18.0 · 2026-11-17 · 分享与视觉
- 分享邀请卡片（`onShareAppMessage` / `onShareTimeline` + 分享图）
- 邀请链接自动绑定；绑定页/首页视觉重做（玻璃卡、柔和渐变）
- 修复分包内 utils 引用问题，模块可用

### 1.17.2 · 2026-11-16 · 小火苗首个可用版
- 新增 `packageCouple` 子包：登录、创建/加入双人空间、小火苗主页、文字悄悄话
- 服务端 `couple-api` 上线：登录、空间、宠物、消息、WebSocket
- 首页新增「我们的小火苗」入口卡

---

## 三、服务端与后台变更（独立部署，不在本仓库代码内）

| 日期 | 变更 | 说明 |
|---|---|---|
| 2026-11-16 | `couple-api` v1 上线 | Node/Express/SQLite/ws；systemd `couple.service`；nginx `/couple-api`、`/couple-ws`、`/couple-admin` |
| 2026-11-16 | 独立管理面板 | `/couple-admin/` Basic Auth，只读展示用户/空间/宠物/消息/互动/打卡/时光/纪念日 |
| 2026-11-17 | OJ 管理后台子模块 | `/admin/couple/`：`couple_admin.py` + 深色模板，侧边栏「小火苗数据」；只读读取 SQLite |
| 2026-11-17 | 资料/头像/名字 | 新增 profile 接口、头像文件存储、宠物改名接口 |
| 2026-11-17 | 悄悄话撤回/引用 | 消息表加 `recalled/recalled_at/reply_to`；撤回 2 分钟窗口；引用校验 |
| 2026-11-17 | 时光相册 | `diaries` 表 + 图片上传/静态服务 + 删除清理；后台缩略图/灯箱 |
| 2026-11-17 | 纪念日 | `anniversaries` CRUD、每年重复、2/29 收敛、下一次/倒计时计算 |
| 2026-11-17 | 侧耳倾听 | `voice_messages` 表、语音上传/ffprobe 校验/静态 Range、撤回、后台播放器 |
| 2026-11-17 | 音频内容安全 | `mediaCheckAsync` + 消息推送回调（安全模式签名、AES 解密、JSON/XML）、违规下架、后台审核状态 |
| 2026-11-17 | 服务器清理 | 释放约 9GB（journal 4.1G→225M、pip 缓存 5.6G、npm 缓存、btmp 压缩），未重启业务服务，健康检查通过 |
| 2026-11-19 | 你画我猜 WS 中继 | 双人对局事件经 `couple-ws` 中继，按空间隔离房间 |
| 2026-11-22 | **二手公开市场 `trade-api`** | 新增 `src/trade.js`：图片上传、发布（`msgSecCheck`）、公开列表、我的发布、详情、删除、举报、待审、审核；表 `trade_listings` / `trade_reports`（迁移 `004_trade_market`）；nginx 新增 `location /trade-api`（`client_max_body_size 25m`）；`.env` 增加 `TRADE_ADMIN_TOKEN` |
| 2026-11-23 | 五子棋 WS 中继 | 五子棋落子/局面同步复用 `couple-ws`，与悄悄话共享连接 |
| 2026-11-24 | `trade-api` 删除语义修正 | 删除发布时同步删除 `trade_reports`，避免孤儿举报行；已部署并跑通 28 项端到端自检 |
| 2026-11-24 | 测试数据清理 | 清理历史测试账号（`trade_local_test`）与测试发布/举报残留；线上 `trade_listings` / `trade_reports` 现为 0 条 |
| 2026-11-24 | **OJ 后台「二手审核」** | `/admin/trade/`：`trade_admin.py` + `trade.html` / `trade_detail.html`，侧栏新增「二手审核」；**读**走只读 SQLite（`mode=ro`），**写**走 `trade-api/admin/review`（保持 Node 单写者），审核动作追加审计日志 `/home/point/pro/logs/trade_review.log`；已部署并跑通端到端（待审不可见 → 通过即公开 → 隐藏/驳回下架） |
| 2026-11-24 | 审核意见 `review_note` | 迁移 `005`：`trade_listings.review_note/reviewed_at`；`admin/review` 支持 `note`，仅发布者可见；小程序「我的发布」展示 |
| 2026-11-24 | **举报阈值自动隐藏 + 审计落表** | 迁移 `006`：`trade_review_logs`（含 `source: admin_api/auto_report`）；`TRADE_REPORT_THRESHOLD`（默认 3）达到即自动隐藏并留系统说明；`GET /trade-api/admin/review-logs/:id`；删除发布同步清审计行 |
| 2026-11-24 | OJ 登录态持久化 | `app.py` 的 `SECRET_KEY` 改为从 `instance/.secret_key`（0600）持久读取，支持 `OJ_SECRET_KEY` 覆盖；**重启 myide 不再踢掉所有管理员** |

> 服务端完整配置与接口见 [modules/couple/server.md](modules/couple/server.md)，
> 部署与运维见 [ops/deployment.md](ops/deployment.md) / [ops/runbook.md](ops/runbook.md)。

---

## 四、回溯方式

```bash
# 查看所有提交
git log --oneline --decorate

# 查看某版本涉及的提交/文件
git log --oneline -- packageCouple/

# 查看某个文件的完整变更历史
git log -p -- packageCouple/pages/listen/listen.js

# 对比两个版本
git diff <old-tag-or-commit> <new-tag-or-commit> --stat
```

建议发布时打 tag（见 [modules/couple/release.md](modules/couple/release.md)），
tag 名称与小程序版本号一致，例如 `v1.26.0`。
