# 携战之境主卡卡文库

## 直接查看

解压后打开「分作品卡文」中对应的文本文件。可以用卡号、卡名、动作或关键词查找。每条记录末尾附官网详情地址。正文和触发至少一栏有文字的卡才会列入阅读版。两栏均为无效果标记的卡号另存于「无效果卡号.txt」。

「卡文核验表.txt」按作品统计核对进度。「作品索引.txt」列出代码和有文字的卡数。主卡只包括角色、事件和场地。行动点卡不参与卡文采集。旧卡库仍保留行动点卡的基本编号。

## 阅读边界

- 各作品使用日本官网主卡编号集合，保留印刷清单。同卡号不同画面或再印合并统计，逐号选择一份详情。另核对筛选字段不一致的部分印刷版本。
- 优先读取首选印刷的繁体中文详情，没有该语言版本时读取日文。不同卡种在繁中站有相同长正文、日版原文又存在差异时，两版都留存，分析时采用日版。中文卡名用于检索。繁中和日文的译名、卡池与发布时间可能有差异。
- 原文栏保留官网文字及图标的替代文字，统一空白，换行用斜线表示。横线代表官网明确标注该栏没有文字。空标签、缺页或错号不能作为无效果依据。
- 中文标签提示卡文里出现的动作、条件和数值，可能涉及对方、代价、例外或被引用的效果。完整结算需结合原句、局面与裁定。阅读版的「待核」标志只指出已识别的疑点。
- 卡名和特征引用支持反查。目标可能被排除、属于对方、仅用于计数或改名。突袭底座单独判断，完整匹配只表示解析到静态选择条件。可用性仍取决于实际局面。主卡同号的其他副本单独标识。
- 旧索引按官网筛选项生成。若产能数量与可读的详情图标不符，随包分析程序按详情图标的基础数计算。对已核实的两种语言产能差异，构筑采用同号日版的基础产能数量，保留两版原始图标。特征筛选漏记时，仅在详情逐字命中现有特征词表或明确写有 1-E 这样的字母数字代号时补入。原索引值与分歧记录均可查。其他冲突需复核。
- 明日方舟原有中文简析继续单列，原始卡文可在对应卡号下查阅。早期缓存没有保存抓取时间和类别字段，类别通过独立官网卡种列表核对。

## 产能核对

独立的「【+】」表示基础产能为零。颜色图标后带加号时只计固定的颜色个数，实际增量和适用对象要查正文。繁中版与日版图标不同时，本地组牌采用同号日版基础产能，两种标记都在模型拆解中保留。这是本地计算口径，不代表任何地区的勘误。表格明确指定的产能优先。

在源码目录运行 `python -B scripts/verify-fields.py ../UA-card-text dist/verification`，第二个参数是配套的验证报告目录，须包含「单卡对局样本.csv」。脚本核对 JSONL 与 SQLite 中每个主卡号，独立解析产能图标，对照同一印刷的原文、模型和入组记录，并写出「卡牌字段核对.csv」和说明。复核清单中的语境标记仍需按卡文和实际条件逐一核实。

## 无需联网的查询

阅读文本不需要安装程序。要查询 SQLite 库，请在解压目录使用 Node.js 24.6 或更新版。无需登录，无需连接模型服务。

```sh
node library.cjs coverage cards.sqlite
node library.cjs text cards.sqlite AOT-1-002
node library.cjs text cards.sqlite UA23BT/AOT-1-002
node library.cjs body cards.sqlite 抽牌 AOT
node library.cjs trigger cards.sqlite 抽牌 AOT
node library.cjs number cards.sqlite "BP<=3000" BLC
node library.cjs refs cards.sqlite ARK-1-042
node library.cjs base cards.sqlite ARK-1-042
node library.cjs trace cards.sqlite ARK-1-042
```

- `coverage` 按作品列出卡文覆盖情况。`text` 支持主卡号、完整印刷编号或确切卡名。`find` 可跨字段模糊查找，最多返回 100 项。
- `body` 和 `trigger` 分别搜索正文和触发。支持原文片段或精确中文标签。省略末尾的作品代码即可全库查询。
- `number` 按原句写出的比较符与数值检索，如 `BP<=3000` 查找明确写有上限 3000 的位置。`BP` 单独使用可查全部 BP 数值引用。
- `refs` 反查哪些卡引用了目标的卡名或特征。`base` 反查哪些突袭声明与目标静态匹配。`trace` 合并原文、解读、构筑记录与分析结果。
- `node analyze.cjs @AOT` 在新目录生成该作品分析。直接传入用户卡表文件也可重新分析。用户提供的效果文本优先于内置文本。完整卡文同旧版中文摘要和练习动作有不同的用途。建议与结构分不代表对局胜率。

## 存储结构

`card-text.jsonl` 每行一个卡号。`index` 是原始筛选参数，`detail` 是详情记录，`body` 和 `life` 分别是正文与触发，`review` 是复核提示，`conflicts` 是数据差异。`references` 保留明确引用的词与语境，`raid` 保留突袭声明的静态候选。若使用同印刷编号的日版校对底座，`raidComparison` 保存本地原始判断和日文来源。

每个标签或数值的 `start` 从 0 起算，`end` 不包含该位置，单位为 Unicode 码点。Python 用 `s[start:end]`，JavaScript 用 `Array.from(s).slice(start,end).join('')`。SQL 表 `mentions` 和 `numeric_mentions` 已保存对应片段。

`cards.sqlite` 的 `card_text` 视图可查原始两栏，`text_coverage` 汇总卡号，`referenced_by` 索引提及，`raid_bases` 记录突袭声明。`audit.json` 保存核验统计和卡文文件的 SHA-256。`review.json` 列出需复核的卡号。更改卡文文件后，校验将拦截不一致的版本。

## 从源码复核

运行项目原有的测试与编译需要 Node.js 24.6 或更新版以及 `npm ci`。采集和核验可用 Python 3.11 以上版本，依赖 `httpx` 与 `lxml`。重新构建基础索引另需 `opencc-python-reimplemented`。请遵守官网要求并低频访问，保留本地缓存，遇繁忙响应等待后重试。

```sh
python3 scripts/verify_registry.py --fetch --output ../scratch/registry
python3 scripts/collect_details.py
python3 scripts/check_details.py --require-complete --out ../scratch/audit.json
python3 scripts/build_evidence.py --out ../scratch/new-pack
python3 -B -m unittest discover -s tests -p 'test_*.py'
npm test
npm run bundle:analysis
```

采集可重复运行，成功的详情不会重复请求。`check_details.py` 有字段差异时退出码为 1，详见报告。`build_evidence.py` 会拒绝缺页的正式输出。排查期间可加 `--partial`，仅生成单独命名的中间文件。完整目录中须同时保留 `card-text.jsonl` 和 `audit.json`。将这两个文件与打包的两个 cjs 程序放在一起后可运行 `node library.cjs build new.sqlite` 重建离线库，文件名必须尚不存在。

如有全套原始索引查询缓存，可运行 `python3 scripts/compare_prints.py --fetch --out ../scratch/print-check.json` 复核印刷差异，再在构建时加 `--cross ../scratch/print-check.json`。这些缓存可从 `scripts/fetch_catalog.py` 的 core、bp、keys 和 extras 步骤生成。


## KMY-1-011 的本地推断

原详情中的「襧」与日文卡名索引中的「禰」存在字形差异。对照 KMY-3-021 的突袭条件、对应编号、名称和印刷记录后，为该特定印刷补入 11 个其他卡号，其中 9 个费用更低。原文未改，未将两个字全局替换。805 条声明由静态条件直接匹配，另 1 条使用本地推断，仍待官方确认。分析时检查 `raid.nameResolution` 和复核提示。字面引用索引保留原字形。

新包中的 `kmy-diff.json` 记录处理前后的字段与文件校验值。有原始未补正批次时，可在源码目录执行 `python scripts/release-text.py --derived-from ../原始批次目录 --out ../新目录` 复建。这个命令要求输出目录为空。已经包含补正的批次可以直接用于构建网页，无需重复处理。

