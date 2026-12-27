# 携战之境组牌与对战平台 · 交接

本次交付对应 `sci-unionarena/annual-card-summary` 的独立分支 `ua-deck-studio`。与年度卡牌总结站点共用仓库，源码历史独立。日常开发、拉取和提交都要指定该分支。`main` 用于既有网站，请保留原样。

| 目的 | 文件或入口 |
| --- | --- |
| 直接对局 | [下载离线版](outputs/ua-battle/UA-Studio.zip)，解压后在浏览器中打开 `UA-Studio.html` |
| 已有源码目录 | 在浏览器中打开 `dist/arena.html` 进入对局，或 `dist/lab.html` 进入组牌 |
| 迁移到另一台电脑 | [当前完整交接包](outputs/ua-battle/UA-Handoff.zip)，含源码、完整数据、离线版、样本与复现说明 |
| 阅读本轮工程说明 | [开发交接](outputs/ua-battle/HANDOFF.md) 和 [当前卡效实测](outputs/ua-battle/卡效实测.txt) |
| 逐卡核验 | [全部覆盖与结算](outputs/ua-battle/卡效覆盖与实测.csv)、[落空原因](outputs/ua-battle/卡效落空核对.csv)、[专项复测](outputs/ua-battle/卡效专项复测.csv) |
| 查找对局 | [原配样本压缩包](outputs/ua-battle/UA-Replays.zip)、[互换先手索引](outputs/ua-battle/交换先手比分.csv)、[同种子差异](outputs/ua-battle/同种子卡效对照.csv) |

在 GitHub 文件页下载原文件后打开。主页和 GitHub Pages 不参与运行。使用离线版不需要 OpenAI 账号。换电脑前，从原页面「我的卡组」导出完整备份，再在新页面导入。不要把自己的模型密钥、个人牌表、备份、浏览器数据或实战笔记提交到公开分支。

## 1. 用一局验证环境

1. 在空白存档下保持默认卡组、先手和标准均衡策略，选人机练习，填固定种子 `8`，开启「指导 AI」。
2. 点击「AI 建议 → 采纳建议」。首手 `ARK-1-061` 查看 4 张，取入 1 张，3 张沉底。展开「查看匹配和去向」核对卡号。第二手可把 AI 落点从右路改到左路并执行纠正。
3. 要核对完整脚本，导入 [人机指导演示](outputs/ua-battle/人机指导演示.json)。该示例 6 轮 24 步，14∶6，示例纠正不会写进个人指导。自由操作的结果会随选择变化。
4. 在「对局记录 → 对局分析 → 卡效实测」按动作和卡号查看实际生效、落空和目标数量，点次数跳转回放。回放里可查看双方卡效，比较另一种出牌后继续实操。
5. 自对弈可选单局或成对批量。另附 [20 局标准与深思对照](outputs/ua-battle/体验战绩.json) 与 [专项首个命中配对](outputs/ua-battle/卡效专项回放.json)。导入样本会计入本机统计，建议与私人记录分开。

## 2. 实现与边界

程序基线 `669c1d9e66b4893aba040a764abc1bbde1e6e48b`，保留从初版开始的 10 个源码提交。数据快照为 `2026-12-26`，本轮沿用已有快照。全卡表可导入 XLSX、CSV、TSV 或 JSON。解析、分体系、自动组牌、逐卡改量、组合概率和对局都可在本地完成。组牌咨询可复制问题，或由用户自选兼容接口。对局 AI 在本地评估动作，文字备注用于复盘。

- 61 部作品、7,454 种非 AP 主卡。59 部有合法 50 张自动方案，共 342 套。7,428 种有正文或触发文本。**1,838 种至少有一个可执行片段或关系**，其中 1,054 种有正文动作，784 种只有按精确底座关系设计的衔接。504 种只部署基础战力，5,112 种沿用基础练习技能。
- 「棱镜战线」采用原创六轮三路练习。练习起手 5 张，组牌概率默认 7 张。涉及指定时点、复合支付、生命区触发和跨轮持续的效果只以映射明确显示的部分为准。衔接、AP 激活回能及 BP 换算为练习规则，成绩仅适用于该平台。
- 342 套原配跑完 10,944 局，共 262,656 步。每步核对牌张守恒，回放重算比分。1,227 种动作卡实际参与判定，1,211 种至少一次产生非零数值。10,396 次检索中 8,132 次取得卡牌。双方同时切回基础技能，保持先手、牌表、起手种子和 AI 风格，3,575 局胜平负发生变化。该对照不衡量胜率提升。
- 33 项原组零命中的检索或衔接按构筑拆分。32 项各测 128 对，合计 8,192 局，30 项用独立实验牌表，另 2 项保持原配，32 项均有正例。`ARK-2-044` 在当前作品卡池中没有更低费用的匹配底座。专项回放按首次生效筛选，共 64 局，具体替换、费用、颜色与其他目标数量的代价见专项复测表。
- 发布前记录为 TypeScript 构建通过、Node 181 项和 Python 85 项测试通过。组牌与人机流程由内存 DOM 驱动打包页面验证，真机桌面与手机布局没有在本轮复测。模型接口测试用模拟响应。

## 3. 开发入口

| 目录或文件 | 职责 |
| --- | --- |
| `src/evidence.ts`、`model.ts`、`semantics.ts` | 卡文、证据及动作拆解。保留原始 Card 对象以维持关联 |
| `src/lookup.ts`、`lookupQuota.ts`、`exact.ts` | 合格目标、分组名额、同名限制和精确概率 |
| `src/engines.ts`、`DeckTuner.tsx`、`adviser.ts` | 自动组牌、张数与自选模型接口 |
| `src/compileFx.ts`、`plainFx.ts`、`battleFx.ts` | 动作编译、目标索引、按序结算及可见信息 |
| `src/battle.ts`、`policy.ts`、`tactical.ts`、`coach.ts` | 共用状态转移、两种 AI、指导与出牌记录 |
| `src/Arena.tsx`、`BattleEffects.tsx`、`ArenaReport.tsx` | 对局界面、逐步结算与可点击的命中统计 |
| `src/backup.ts`、`arenaReport.ts`、`unitReport.ts` | 导入、快照兼容、统计与原配还原 |
| `scripts/verify-effects.mjs`、`retest-effects.mjs` | 基础技能对照与按卡号专项复测 |

继续扩展卡效时，先按覆盖表筛选高出场的基础技能或仅部署卡。为新动作建立命中、落空、空牌库和不可见信息用例，在人机、自动决策、复盘和分支续走中共用结算函数。旧记录按原快照回放，新对局从当前牌表重新编译。

## 4. 从分支目录构建

用 Node.js 24.6 以上版本，在源码根目录执行。完整卡文输入已在分支中。为避免覆盖交付原件，构建和复测建议在独立工作副本完成。

```sh
npm ci
npm test
npm run build
UA_CARD_TEXT=outputs/ua-battle/final-data/UA-card-text/card-text.jsonl node scripts/build.mjs --studio
node scripts/check-ui.mjs
node scripts/check-ui.mjs --arena
```

PowerShell 环境设置如下。

```powershell
$env:UA_CARD_TEXT = (Resolve-Path "./outputs/ua-battle/final-data/UA-card-text/card-text.jsonl").Path
node scripts/build.mjs --studio
```

重新生成对照时使用空的 `dist/verification` 目录。`--records` 生成合成回放。已有交付原件位于 `outputs`。

```sh
node scripts/verify-studio.mjs dist/verification 4 --records
node scripts/search-variants.mjs dist/verification
node scripts/check-ui.mjs --arena --example dist/verification
node scripts/verify-effects.mjs dist/verification
python3 -B scripts/verify-lookups.py dist/verification --cards outputs/ua-battle/final-data/UA-card-text
python3 -B scripts/verify-fields.py outputs/ua-battle/final-data/UA-card-text dist/verification
```

## 5. 全量文件清单

下表按文件实际字节统计，包含历次归档与解压内容，版本间有重复文件。`outputs/ua-battle` 是本次使用版本。旧交接文档保留各自发布时的快照描述和相对路径。历史样本不应混入当前基准。

| 目录 | 文件数 | MiB | 内容 |
| --- | ---: | ---: | --- |
| [dist](dist/) | 12 | 36.9 | 组牌与对战页面、分析工具和校验输入 |
| [outputs/ua-deck](outputs/ua-deck/) | 6 | 9.4 | 初版、表格模板、早期 Git 包 |
| [outputs/ua-analysis](outputs/ua-analysis/) | 4 | 18.7 | 分析工具、研究源码与数据库 |
| [outputs/ua-text](outputs/ua-text/) | 81 | 114.0 | 首批卡文与离线阅读包 |
| [outputs/ua-studio](outputs/ua-studio/) | 9 | 30.0 | 组牌工作台和对局整合版 |
| [outputs/ua-next](outputs/ua-next/) | 1,548 | 389.9 | 卡效复核排序和配对样本 |
| [outputs/ua-audit](outputs/ua-audit/) | 1,548 | 391.9 | 字段校验与能量复核 |
| [outputs/ua-search](outputs/ua-search/) | 1,471 | 279.1 | 检索概率与补强对照 |
| [outputs/ua-plus](outputs/ua-plus/) | 1,473 | 280.0 | 分组与异名检索、指导追踪 |
| [outputs/ua-battle](outputs/ua-battle/) | 1,481 | 294.7 | **当前版本**。源码、卡库、离线程序、回放、报告及补丁 |

共 7,633 个构建及交付文件，1,934,098,258 字节。分支根目录的代码和项目文件另外保留。重新构建之前，可在全量检出目录中运行 `sha256sum -c --quiet ARTIFACTS.sha256`。本次离线交接包的 SHA-256 为 `4a37974233b5dad51db42cf40bfb8b0b03de7dd69fdaad8573b8bfeae85eb3cb`。独立程序 HTML 的 SHA-256 为 `222d8e5ab2f50855a3b682423c0535c84679964906120e965840c041520bec49`。
