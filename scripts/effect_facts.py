"""Conservative bilingual clues for one UA effect OR one trigger.

Offsets index the original Python string, including punctuation. Labels identify
mentions, not effects to resolve. Use the local evidence for ownership and
optionality. Absence of a label does not establish absence of a mechanic.
"""
from __future__ import annotations

import re


_FIELDS = ("timings", "actions", "costs", "conditions", "zones", "limitations", "keywords")
# Single-codepoint substitutions only. Normalizing the entire string with NFKC
# could change its length, in particular for numbers, units and kana.
_FOLD = str.maketrans("０１２３４５６７８９＋－−ＬＡＰＢ：，；（）［］",
                      "0123456789+--LAPB:,;()[]")
_BADGE = re.compile(r"[【\[]([^】\]\n]{1,65})[】\]]")
_NAME = re.compile(r"〈[^〉\n]*〉|《[^》\n]*》|[【\[](?:特徴|特徵|特征|卡名):[^】\]\n]*[】\]]")
_RAID_REMINDER = re.compile(
    r"\s*(?:[/／]\s*)*(?:アクティブにし、?フロントLに移動できる|アクティブにする|"
    r"置為活動,?(?:並)?可移動至前線|恢復活動,?可移動至前線)[。\s]*"
)
_PART = re.compile(r"[^/\n]+")
_SENTENCE = re.compile(r"[^。;\n]+")
_CLAUSE = re.compile(r"[^、,]+")
_TIMING = {
    "登場技能": "登场时",
    "登場時": "登场时", "退場時": "退场时", "アタック時": "攻击时", "攻擊時": "攻击时",
    "ブロック時": "防御时", "防禦時": "防御时", "防守時": "防御时",
    "起動メイン": "启动主要", "啟動主要": "启动主要",
    "起動アタック": "启动攻击", "啟動攻擊": "启动攻击",
    "自分のターン中": "己方回合中", "我方回合中": "己方回合中",
    "相手のターン中": "对方回合中", "對方回合中": "对方回合中",
    "相手のターン": "对方回合中", "自分のターン": "己方回合中",
}
_TRIGGER = {
    "ドロー": "抽牌触发", "抽卡": "抽牌触发", "ゲット": "获得触发", "獲得": "获得触发",
    "アクティブ": "激活触发", "活動": "激活触发", "カラー": "颜色触发",
    "顏色": "颜色触发", "顔色": "颜色触发",
    "スペシャル": "特殊触发", "特別": "特殊触发", "特殊": "特殊触发",
    "ファイナル": "最终触发", "最終": "最终触发",
}
_KEYWORD = {
    "インパクト無効": "冲击无效", "衝擊無效": "冲击无效",
    "インパクト": "冲击", "衝擊": "冲击", "ダメージ": "伤害", "傷害": "伤害",
    "ステップ": "阶梯", "階梯": "阶梯", "2回ブロック": "双重防御", "雙重防禦": "双重防御",
    "2回アタック": "双重攻击", "雙重攻擊": "双重攻击", "狙い撃ち": "狙击", "狙擊": "狙击",
}
_LOCATION = {
    "フロントLにある場合": "位于前线", "若在前線時": "位于前线",
    "エナジーLにある場合": "位于能源线", "若在能源線時": "位于能源线",
    "場外にある場合": "位于场外", "若在場外時": "位于场外",
}
_COST = {
    r"レストにする|轉為休息": "转为休息",
    r"APを\d+支払う|支付\d+AP": "支付AP",
    r"手札を\d+枚場外に置く|將\d+張手牌放置在場外": "弃牌",
    r"この(?:カード|キャラ)を退場させる|使這張(?:角色卡|卡片)退場": "退场",
}
_ZONE = {
    "前线": r"フロントL|前線", "能源线": r"エナジーL|能源線",
    "场外": r"場外", "手牌": r"手札|手牌", "牌库": r"山札|卡組|牌庫",
    "生命区": r"ライフ(?:エリア)?|生命(?:區|卡|值)", "移除区": r"リムーブエリア|移除區",
    "场上": r"場上|の場(?!外)", "卡下": r"(?:キャラ|カード)(?:\d+枚)?の下|(?:角色卡|卡片)的?下(?:面|方)",
}
_PHASE = {
    "主要阶段开始时": r"メインフェイズ開始時|主要階段開始時",
    "主要阶段结束时": r"メインフェイズ終了時|主要階段結束時",
    "攻击结束时": r"アタック終了時|攻擊結束時",
    "攻击阶段结束时": r"アタックフェイズ終了時|攻擊階段結束時",
    "结束阶段开始时": r"エンドフェイズ開始時|結束階段開始時",
    "回合结束时": r"ターン終了時|回合結束時",
}
# Each action needs a predicate, rather than a card state ("レストのキャラ"),
# target threshold, or keyword. Marker text never enters this scanner.
_ACTION = {
    "抽牌": r"(?:カードを)?(?:『?\d+枚』?(?:まで)?|枚数分)引(?:く|き|いて(?:もよい)?|ける)|カードを引(?:く|き|いて)|抽(?:取)?(?:最多)?『?\d+張』?(?:卡片|牌)?|抽(?:牌|卡片)",
    "加入手牌": r"手札に加え(?:る|て(?:もよい)?)|加入(?:自己(?:的)?)?手牌",
    "返回手牌": r"手札に戻(?:す|し|して(?:もよい)?)|放回(?:自己(?:的)?|持有者的)?手牌",
    "查看牌库顶": r"山札の上から(?:カードを|\d+枚(?:まで)?(?:を)?)見(?:る|て)|查看[^,。]{0,18}(?:卡組|牌庫)(?:上面|頂)",
    "公开": r"公開(?:する|し(?!た|ている)|其中|最多|\d+張|這張|其|並)",
    "置于牌库底": r"山札の下に置(?:く|き|いて)|(?:放置[在到至]|放回)(?:(?:自己|對手)的?)?(?:卡組|牌庫)的?(?:下面|底)",
    "置于牌库顶": r"山札の上に置(?:く|き|いて)|(?:放置[在到至]|放回)(?:(?:自己|對手)的?)?(?:卡組|牌庫)的?(?:上面|頂)(?!或)",
    "置于牌库顶或底": r"山札の上か下(?:の『(?:相手|自分)が選んだ方』)?に置(?:く|き|いて)|(?:放置[在到至]|放回)(?:(?:自己|對手)的?)?(?:卡組|牌庫)的?(?:上面或下面|頂或底)",
    "置于卡下": r"(?:キャラ|カード)(?:\d+枚)?の下に置(?:く|き|いて(?:もよい)?)|裏向きで\s+の下に置(?:く|き|いて(?:もよい)?)|(?:以?背面朝上)?放置[在到至](?:這張|該|所選的?|選擇的?)\s*(?:角色卡|卡片)?的?下(?:面|方)",
    "查看卡下": r"查看(?:這張|該)(?:角色卡|卡片)的?下(?:面|方)(?:的背面朝上卡片)?",
    "洗牌": r"シャッフル(?:する|し)|洗切|重新洗牌",
    "放至场外": r"場外に置(?:く|き|いて(?:もよい)?)|放(?:置)?(?:在|到|至)場外",
    "移至移除区": r"リムーブエリアに置(?:く|き|いて(?:もよい)?)|放(?:置)?(?:在|到|至)移除區",
    "放入生命区": r"ライフエリアに置(?:く|き|いて)|放置[在到至](?:(?:自己|對手)的?|自分の)?生命區",
    "转为休息": r"レストに(?:する|し(?!た)(?:て(?:もよい)?)?)|(?:轉|置)為休息",
    "激活": r"アクティブに(?:する|し(?!た)(?:て(?:もよい)?)?)|(?:置|轉)為活動",
    "退场": r"退場させ(?:る|て(?:もよい)?)|使(?:其|之|這張(?:卡片|角色卡)|該角色卡)?退場|(?<=[卡片])退場(?=$|」|』)",
    "登场": r"登場させ(?:る|て(?:もよい)?)|登場できる|(?<=[線上卡片其])登場(?=$|」|』)",
    "发动突袭": r"レイドさせ(?:る|てもよい)|發動突襲",
    "BP上升": r"BP\s*\+\s*\d+", "BP下降": r"BP\s*-\s*\d+",
    "增加产能": r"発生エナジー\+|產生的?(?:能源|能量)\+",
    "产生能源": r"エナジーを発生させる|也能產生能源",
    "降低能源需求": r"必要エナジーを\s*減らす|能源需求減少",
    "提高能源需求": r"必要エナジーを\s*増やす|能源需求增加",
    "扩大BP选择范围": r"BPの範囲\+\d+|BP範圍\+\d+",
    "减少AP消耗": r"消費APを?-\d+|消耗AP-\d+",
    "失去原有效果": r"元々の効果を全て失わせる|失去所有原本的效果",
    "支付AP": r"APを\d+支払(?:う|い|って(?:もよい)?)|支付\d+AP",
    "移动": r"移動(?:させ(?:る|てもよい)|できる|する|至(?:前線|能源線|另一條?線))",
    "交换": r"入れ替え(?:る|て(?:もよい)?)|交換其?位置",
    "造成伤害": r"(?:プレイヤーに)?\d+ダメージを与え(?:る|て)|造成(?:對手玩家)?\d+傷害",
    "发动登场效果": r"發動(?:這張角色卡的)?\s*登場效果|登場時効果を発動する",
    "扩展突袭对象": r"このキャラにレイドできる|可突襲至這張角色卡",
    "追加视作卡名": r"このカードは(?:\s+としても)+扱う|這張卡片也視為$",
    "变更卡名": r"カード名が\s+になる|卡片名稱變為",
    "视作事件卡": r"イベントカードとしても扱う|也視為事件卡",
    "选择效果": r"以下から『?\d+つ』?(?:まで)?選ぶ|(?:從以下選擇|選擇以下(?:其中)?)(?:最多)?『?\d+(?:項|個)",
    "获得多项效果": r"以下の効果を全て得る|獲得以下(?:全數|所有)效果",
    "视作全色": r"全ての色として扱う|視為所有顏色",
    "特殊胜利": r"ゲームに勝利する|獲得遊戲勝利",
}
_PROHIBITION = {
    "激活受限": r"アクティブに(?:なら|でき)(?:ない|ず)|(?:無法|不可|不能|不會)(?:置|轉)為活動",
    "休息受限": r"レストに(?:なら|でき)(?:ない|ず)|(?:無法|不可|不能|不會)(?:置|轉)為休息",
    "退场受限": r"退場(?:し|させられ|させることができ)(?:ない|ず)|(?:無法|不可|不能|不會)(?:被|使其)?退場",
    "攻击受限": r"アタック(?:もブロックも)?でき(?:ない|ず)|(?:無法|不可|不能)(?:進行)?攻擊",
    "防御受限": r"ブロック(?:され|も?でき)(?:ない|ず)|(?:無法|不可|不能)(?:進行)?防禦|不會被[^,]{0,24}防禦",
    "必须尽可能攻击": r"可能ならアタックしなければならない|必須盡可能攻擊",
    "必须尽可能防御": r"可能ならブロックしなければならない|必須盡可能防禦",
    "前线容量减少": r"フロントLに置けるカードの枚数が\d+枚減る|前線可放置的卡片張數減少\d+張|可放置在前線的卡片張數減少\d+張",
    "每回合限用一张": r"1ターンに1枚のみ使用できる|每回合僅(?:限|可)使用1張",
    "移动受限": r"移動でき(?:ない|ず)|(?:無法|不可|不能)移動",
    "登场受限": r"登場でき(?:ない|ず)|(?:無法|不可|不能)(?:在.{1,4})?登場",
    "选择受限": r"(?:選ばれ|選べ)(?:ない|ず)|(?:無法|不可|不能)選擇|不會被[^,]{0,20}選擇",
    "发动受限": r"発動(?:し|でき)(?:ない|ず)|(?:無法|不可|不能|不會)發動",
    "抽牌受限": r"引(?:け|か)(?:ない|ず)|(?:無法|不可|不能|不得|不會)抽",
    "BP下降受限": r"BPをマイナスする効果を受けない|BP不會被減少|不會受到BP減少的效果影響",
    "每回合限一次": r"1ターンに1回のみ|每回合(?:僅限|只能|僅能|僅可)(?:發動)?1次",
}


_DECK_LIMIT = re.compile(r"このカードはデッキに(\d+)枚まで入れられる$")
_REQUIREMENT = re.compile(r"場合のみ(使用|発動|登場)できる|時才(?:可|能)(使用|發動|登場)")
_REQUIREMENT_LABEL = {
    "使用": "使用受限", "発動": "发动受限", "發動": "发动受限", "登場": "登场受限",
}
_OPTION = re.compile(r"てもよい|でもよい|(?:枚|つ)まで|できる|最多|可(?:以)?(?=發動|將|使|選擇|支付|抽|移動|轉為|置為|從|查看)")
_NEG = re.compile(r"無法|不能|不會|不得|不可|禁止|請勿|失去|改為不|不(?:抽|將|使|可|置|轉|發動)")
_NEG_END = re.compile(r"(?:こと(?:が|は|も))?(?:でき(?:ない|ず|ません)|はならない|てはならない|を禁止|い?な(?:い|く)|ず|ません|しない|ことはない|わけではない)")
_EMBEDDED = re.compile(r"以下から|1つ選ぶ|以下選擇|選擇以下|入れ替わ|代わり|替換|改為|或若是|加えるか|「|『|・")
_PAY_THEN = re.compile(r"\s*(?:そうした場合|そうしたなら|若有?執行此動作時?|若有執行時|若如此做)")
_COST_CANDIDATES = {"弃牌", "支付AP", "转为休息", "退场", "移至移除区", "BP下降", "放至场外", "返回手牌", "置于牌库顶"}
_SIDE = re.compile(r"このキャラ|このカード|このフィールド|自分|自己|我方|這張|此角色|相手|對手|對方|お互い|雙方")
_TURN = re.compile(r"(?:自分|相手)のターン|(?:自己|對方|我方|對手)(?:的)?回合")
_CONDITION_END = re.compile(r"場合|した時|された時|がある時|なった時|戻った時|ない時|(?:若|當|僅限|如果|倘若).+?時|(?:角色卡|卡片|此角色).{1,25}時$")
_PATTERNS = {label: re.compile(p) for table in (_ACTION, _PROHIBITION, _ZONE, _PHASE)
             for label, p in table.items()}


def _hide(text: str) -> tuple[str, bool]:
    """Keep spans stable, including nested keyword explanations."""
    text = re.sub(r"(?<=〉)(\s*)[/／](?=\s*〈)", r"\1 ", text.translate(_FOLD))
    text = _NAME.sub(lambda m: " " * len(m[0]), text)
    chars = list(text)
    depth = 0
    malformed = False
    for i, ch in enumerate(chars):
        if ch == "(":
            depth += 1
        if depth:
            chars[i] = " "
        if ch == ")":
            if depth:
                depth -= 1
            else:
                malformed = True
    return "".join(chars), malformed or depth > 0


def _side(text: str, fallback: str = "") -> str:
    sides = _SIDE.findall(_TURN.sub("", text))
    if not sides:
        return fallback
    if sides[-1] in ("相手", "對手", "對方"):
        return "对方"
    if sides[-1] in ("お互い", "雙方"):
        return "双方"
    return "己方"


def _condition(text: str) -> str:
    if _PAY_THEN.match(text):
        return "执行前项后"
    for label, pattern in (
        ("活动状态条件", r"為活動狀態時"), ("生命条件", r"ライフ|生命"), ("BP条件", "BP"),
        ("能源条件", r"必要エナジー|能源需求"), ("手牌条件", r"手札|手牌"),
        ("场外条件", "場外"), ("场面条件", r"の場|場上|前線|能源線|フロントL|エナジーL"),
    ):
        if re.search(pattern, text):
            return label
    return "附带条件"


def extract_facts(text: str) -> dict:
    """Return deduplicated Chinese clues with per-occurrence source spans.

    The review flag indicates unsupported, ambiguous or conditional language.
    It never certifies a complete reading. Offsets are Python [start:end].
    """
    facts = {field: [] for field in _FIELDS}
    facts.update(evidence=[], review=False)
    if not text or text.strip() in ("", "-", "—", "－", "―", "無", "なし"):
        return facts
    source, facts["review"] = _hide(text)

    def add(field, label, start, end, **context):
        if label not in facts[field]:
            facts[field].append(label)
        if field in ("actions", "costs", "timings", "limitations"):
            if source.rfind("「", 0, start) > source.rfind("」", 0, start):
                context["scope"] = "引述效果"
                facts["review"] = True
        record = dict(field=field, label=label, start=start, end=end, **context)
        facts["evidence"].append(record)

    def scan_ability(part):
        base = part.start()
        body = part[0]
        initial_count = len(facts["evidence"])
        if _EMBEDDED.search(body):
            facts["review"] = True
        # Only a header can confer a keyword or define the ability's timing.
        # Inside the body, the same icons commonly mean target filters.
        prefix_end = 0
        for badge in _BADGE.finditer(body):
            key = badge[1].strip()
            start, end = base + badge.start(), base + badge.end()
            before, after = body[:badge.start()], body[badge.end():]
            if body[prefix_end:badge.start()].strip():
                if (_NEG.search(re.split(r"[,。]", before)[-1]) or
                        re.match(r"\s*(?:を発動できない|を得ない|を失う|を与えない)", after)):
                    facts["review"] = True
                elif key == "登場時" and (re.match(r"を発動", after) or re.search(r"發動[^,。]*$", before)):
                    add("actions", "发动登场效果", start, end)
                elif key in _KEYWORD and (re.match(r"\s*を(?:得る|与える)", after) or
                                          re.search(r"(?:獲得|給予|賦予)[^,。]*$", before)):
                    add("actions", "赋予关键词", start, end)
                    facts["review"] = True
                elif not re.fullmatch(r"[赤紅青藍緑綠紫黄黃](?:×\d+)?", key):
                    facts["review"] = True
                continue
            prefix_end = badge.end()
            if re.match(r"\s*(?:を持|を失|を無効|を得|を与|を発動|の効果|的效果|無效|失去)", after):
                facts["review"] = True
                continue
            if key in _TIMING:
                add("timings", _TIMING[key], start, end)
            elif key in _TRIGGER:
                add("timings", _TRIGGER[key], start, end)
            elif key in ("レイド", "突襲"):
                if re.match(r"\s*(?:このカードを手札|將這張卡片加入手牌)", after):
                    add("timings", "突袭触发", start, end)
                else:
                    add("keywords", "突袭", start, end)
                    # The stock raid reminder describes a rule, not two actions.
                    if _RAID_REMINDER.fullmatch(after):
                        return
            elif key in _KEYWORD:
                add("keywords", _KEYWORD[key], start, end)
            elif key in _LOCATION:
                add("conditions", _LOCATION[key], start, end)
            elif re.fullmatch(r"(?:ターン|每回合)1(?:次)?", key):
                add("limitations", "每回合限一次", start, end)
            else:
                cost = next((name for pattern, name in _COST.items() if re.fullmatch(pattern, key)), None)
                if cost:
                    add("costs", cost, start, end, owner="己方")
                else:
                    facts["review"] = True
        clean = _BADGE.sub(lambda m: " " * len(m[0]), body)
        for label in _ZONE:
            for match in _PATTERNS[label].finditer(clean):
                add("zones", label, base + match.start(), base + match.end())
        previous = ""
        for sentence in _SENTENCE.finditer(clean):
            side = previous if re.match(r"\s*(?:それ|そのキャラ|選んだ|其|該|下一次)", sentence[0]) else ""
            optional = bool(re.search(r"手札に加えるか|或若是滿足能源需求", sentence[0]))
            pay_then = bool(_PAY_THEN.match(clean[sentence.end()+1:]))
            sentence_count = len(facts["evidence"])
            for clause in _CLAUSE.finditer(sentence[0]):
                line = clause[0].strip()
                if not line:
                    continue
                offset = base + sentence.start() + clause.start() + clause[0].index(line)
                cap = _DECK_LIMIT.search(line)
                if cap and line[:cap.start()].strip() in ("", "※"):
                    add("limitations", f"此卡最多放入{cap[1]}张", offset + cap.start(), offset + cap.end())
                    continue
                requirement = _REQUIREMENT.search(line)
                if requirement and not _NEG_END.match(line[requirement.end():]):
                    label = _REQUIREMENT_LABEL[requirement[1] or requirement[2]]
                    add("limitations", label, offset, offset + requirement.end())
                condition = _CONDITION_END.search(line) or _PAY_THEN.match(line)
                if condition and not re.search(r"加えるか|以下から", line[:condition.start()]):
                    add("conditions", _condition(line), offset, offset + condition.end())
                    facts["review"] = True
                    # A condition mentions an event, without causing it.
                    if condition.end() == len(line) or re.search(r"のみ|才可", line[condition.end():]):
                        continue
                    line = line[condition.end():]
                    offset += condition.end()
                for label in (*_PHASE, *_PROHIBITION):
                    for match in _PATTERNS[label].finditer(line):
                        if label in _PHASE and (re.search(r"直到|直至", line) or re.match(r"まで|為止", line[match.end():])):
                            continue
                        field = "timings" if label in _PHASE else "limitations"
                        add(field, label, offset + match.start(), offset + match.end())
                optional |= bool(_OPTION.search(line))
                negated = bool(_NEG.search(line))
                if negated:
                    facts["review"] = True
                for label in _ACTION:
                    for match in _PATTERNS[label].finditer(line):
                        before = line[:match.start()]
                        after = line[match.end():]
                        if negated or _NEG_END.match(after) or re.match(r"た(?:時|場合)|ている|という|の?代わり|代替|的效果", after):
                            facts["review"] = True
                            continue
                        action = label
                        if label == "放至场外":
                            source_zone = re.findall(r"手札|手牌|山札|卡組|牌庫|場上|ライフ|生命|場外", before)
                            if source_zone and source_zone[-1] in ("手札", "手牌"):
                                action = "弃牌"
                            elif source_zone and source_zone[-1] in ("山札", "卡組", "牌庫"):
                                action = "牌库送场外"
                        fallback = "己方" if action in ("抽牌", "支付AP", "发动突袭") else side
                        # A player choosing top/bottom need not own that deck.
                        owner = _side(before + match[0].split("の『", 1)[0], fallback)
                        if not owner and action in ("加入手牌", "弃牌", "查看牌库顶", "公开", "登场", "选择效果"):
                            owner = "己方"
                        if not owner:
                            facts["review"] = True
                        is_cost = action == "支付AP" or (pay_then and action in _COST_CANDIDATES and owner != "对方")
                        start = offset + match.start()
                        end = offset + match.end()
                        if action in ("弃牌", "牌库送场外"):
                            start = offset + before.rindex(source_zone[-1])
                        add("costs" if is_cost else "actions", action, start, end,
                            owner=owner or "未明", optional=optional)
                side = _side(line, side)
            previous = side
            if sentence[0].strip() and len(facts["evidence"]) == sentence_count:
                facts["review"] = True
        if len(facts["evidence"]) == initial_count:
            facts["review"] = True

    for ability in _PART.finditer(source):
        if ability[0].strip():
            scan_ability(ability)
    facts["evidence"].sort(key=lambda entry: entry["start"])
    if not facts["evidence"]:
        facts["review"] = True
    return facts
