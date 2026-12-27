"""Read a printed raid declaration and index its *static* base selectors.

Input is the in-memory row array from public/data/cards.json and an ID-keyed
mapping of detail objects. No file/network access, alias guessing or gameplay
engine. No trigger or other references to raid are parsed as a declaration.

Targets are all matching OTHER character numbers in the same work. A match
on the source number is represented separately by sameNumber. lowerTargets is
only an optional deck-building heuristic, never a restriction on eligibility.

exact       Every selector has an unambiguous static match in this catalog.
partial     Some alternatives are verified, others are missing/ambiguous.
conditional A condition, unresolved grammar, or multiple declarations prevent
            a static interpretation. No positive targets are returned.
unresolved  No verifiable declaration or no matching card numbers were found.

This describes printed names and traits, not effects that temporarily change
names, grant other cards the ability to raid, or change in-play requirements.
One documented spelling discrepancy has a card-specific, cross-checked local
interpretation. Its selector, raw label and attribution remain in the result.
"""
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
import re
from typing import Any, Iterable, Mapping, Sequence
from unicodedata import normalize

Row = Sequence[Any]
Details = Mapping[str, Mapping[str, Any]]

# Only traditional/simplified character variants used in the Chinese catalog,
# never search aliases, phonetic matches, surname stripping or free translation.
# Deliberately leave Japanese spellings (and unknown variants) alone.
_PAIRS = """
爾尔 亞亚 騎骑 絲丝 愛爱 蘭兰 戰战 鈴铃 魯鲁 紅红 羅罗 倉仓 馬马 紀纪 奧奥 雲云 態态 瀨濑 葉叶 貝贝
諾诺 蓮莲 凜凛 緋绯 優优 瑪玛 萊莱 連连 維维 麗丽 機机 霧雾 駿骏 納纳 潔洁 烏乌 無无 茲兹 華华 龍龙
歐欧 樂乐 劍剑 蘿萝 宮宫 萬万 場场 儀仪 東东 號号 島岛 儂侬 綾绫 條条 曆历 庫库 薩萨 達达 風风 澤泽
見见 賈贾 蓋盖 櫻樱 倫伦 樹树 飛飞 岡冈 傑杰 壯壮 闇暗 撫抚 澀涩 結结 齋斋 彌弥 漣涟 蘇苏 巖岩 婭娅
織织 護护 憐怜 勞劳 張张 圓圆 別别 兒儿 遙遥 陳陈 賽赛 藍蓝 衛卫 勢势 惡恶 殺杀 門门 曉晓 窮穷 鎖锁
寧宁 獸兽 湯汤 國国 戀恋 楓枫 緒绪 來来 馮冯 紗纱 鋼钢 貴贵 彥彦 將将 齊齐 麥麦 蒼苍 陸陆 週周 凱凯
夢梦 親亲 溫温 歷历 鳩鸠 燈灯 陽阳 鳳凤 雙双 魚鱼 熱热 環环 狹狭 純纯 實实 橋桥 徵征 聲声 驥骥 龜龟
約约 漢汉 極极 鬥斗 暫暂 廣广 鹽盐 鳥鸟 籬篱 吳吴 媧娲 賁贲 嚴严 閃闪 貓猫 賓宾 氣气 錢钱 習习 絢绚
黃黄 輝辉 顎颚 終终 進进 擊击 詩诗 喬乔 稱称 尋寻 繪绘 雛雏 銀银 騰腾 電电 長长 爭争 麵面 鐵铁 屬属
鶴鹤 戶户 鎧铠 車车 臨临 圖图 鏈链 鋸锯 書书 內内 鐘钟 寶宝 呂吕 晝昼 鏡镜 薊蓟 間间 彈弹 師师 紐纽
聯联 組组 級级 縫缝 聖圣 髮发 鮑鲍 頓顿 關关 錦锦 涼凉 鷹鹰 鎚锤 頌颂 懷怀 鷲鹫 繭茧 颱台 邊边 靈灵
槍枪 綠绿 設设 擬拟 傷伤 邁迈 燒烧 裡里 諸诸 淺浅 園园 蔭荫 項项 繆缪 慶庆 龐庞 驁骜 韋韦 楊杨 義义
論论 誠诚 幾几 軍军 廢废 渦涡 輪轮 員员 磚砖 裝装 獄狱 獵猎 躍跃 動动 恆恒 蟲虫 剛刚 試试 驗验 響响
捲卷 節节 劊刽 屍尸 臥卧 煙烟 蠟蜡 備备 韓韩 與与 驚惊 嚇吓 謬谬 緹缇 觀观 駒驹 榮荣 鐮镰 塚冢 帶带
嗶哔 統统 瘋疯 綯绹 舊旧 瀧泷 靜静 揚扬 團团 顏颜 驀蓦 敵敌 質质 遜逊 勝胜 獎奖
隊队 會会 術术 壓压 傳传 賊贼 夥伙 齒齿 識识 謀谋 廳厅 製制 藥药 學学 營营 鎮镇 紙纸 鳶鸢 繼继 鳴鸣 幹干
"""
_T2S = str.maketrans({a: b for a, b in _PAIRS.split()})
_IGNORABLE = re.compile("[\u200b\u200c\u200d\ufeff\ufe00-\ufe0f\U000e0100-\U000e01ef]")
_MARK = re.compile(r"【\s*(レイド|突襲|突袭|RAID)\s*】", re.I)
_ALTERNATIVE = re.compile(r"\s*(?:[/／]|または|又は|もしくは|あるいは|或者|或是|或|\bor\b)\s*", re.I)
# Finish parsing at a known end of the targeting phrase. The rule suffix is
# required to match in full, so an unparsed condition can never widen a group.
_ACTIVATE = re.compile(
    r"(?:アクティブにし、?フロント[ＬL]に移動できる|アクティブにする|"
    r"置[為为]活[動动][，,、]?(?:[並并])?可移[動动]至前[線线]|"
    r"恢[复復]活[動动][，,、]?(?:[並并])?可移[動动]至前[線线])"
    r"(?:，這張角色卡不會被對手的效果選擇)?\s*[。.]?(?=\s*(?:$|[/／]|【))"
)
_PRINTED_COST_COLOR = re.compile(r"能源需求([0-9]{1,3})以下的([紅藍綠黃紫])色角色卡")
_BOTH_WORDS = re.compile(r"カード名に「([^「」]+)」と「([^「」]+)」を含むキャラ")

_TRAIT = re.compile(r"(?:\[\s*|［\s*|【\s*)(?:特徴|特徵|特征)\s*[:：]\s*([^］\]】\n]{1,100}?)(?:\s*[\]］】])")
_NAME = re.compile(r"(?:〈([^〈〉\n]{1,100})〉|《([^《》\n]{1,100})》|<([^<>\n]{1,100})>)")
_QUOTED = r"(?:「([^「」\n]{1,100})」|〈([^〈〉\n]{1,100})〉|《([^《》\n]{1,100})》)"
_HAS = [
    re.compile(r"(?:カード名|名称)に\s*"+_QUOTED+r"\s*を含む"),
    re.compile(_QUOTED+r"\s*を(?:カード名|名称)に含む"),
    re.compile(r"(?:將|将)?(?:卡片名[稱称]|卡名|名[稱称])(?:中)?(?:包含|含有|含)\s*"+_QUOTED),
]
_TRAIT_CN = re.compile(r"(?:持有|具[備备]|[擁拥]有)?「([^「」\n]{1,100})」(?:的)?特[徵征]")
_NOUN = re.compile(r"(?:のキャラ(?:クター)?(?:カード)?|キャラ(?:クター)?(?:カード)?|的角色卡?|角色卡?)")
# Protected multiword labels are kept intact. Spaces outside the quoted name
# between a selector and the keyword explanation can be omitted in the source.
_NEXT_CLAUSE = re.compile(
    r"\s+[/／]\s+(?=(?:【(?!特[征徵徴])|[・●]))"
)


def _key(value: Any, language: str) -> str:
    s = _IGNORABLE.sub("", normalize("NFKC", str(value or "")))
    if language == "tc":
        s = s.translate(_T2S).replace("・", "·")
    # The catalogs vary in CJK word spacing. Preserve a real space between
    # ASCII words so e.g. "A B" and "AB" are not silently conflated.
    return re.sub(r"(?<![A-Za-z0-9])\s+|\s+(?![A-Za-z0-9])", "", " ".join(s.split()))


@dataclass(frozen=True)
class Selector:
    mode: str
    label: str


def _selector(text: str) -> Selector | None:
    """A full match only. In particular, 〈name〉以外 is not a name match."""
    text = text.strip()
    if _PRINTED_COST_COLOR.fullmatch(text):
        return Selector("cost_color",text)
    if _BOTH_WORDS.fullmatch(text):
        return Selector("contains_both",text)
    for mode, patterns in (
        ("contains", _HAS), ("trait", (_TRAIT, _TRAIT_CN)), ("name", (_NAME,)),
    ):
        for expr in patterns:
            found = expr.match(text)
            if found:
                tail = text[found.end():].strip()
                name = next(x for x in found.groups() if x is not None).strip()
                if name and (not tail or _NOUN.fullmatch(tail)):
                    return Selector(mode, name)
    return None


def _split_alternatives(body: str) -> list[str]:
    # Only a separator outside a quoted name can start a new alternative.
    slots = []
    cursor = start = 0
    closes = {"〈": "〉", "《": "》", "<": ">", "「": "」", "［": "］", "[": "]", "【": "】"}
    while cursor < len(body):
        if body[cursor] in closes:
            end = body.find(closes[body[cursor]], cursor + 1)
            if end == -1:
                break
            cursor = end + 1
            continue
        sep = _ALTERNATIVE.match(body, cursor)
        if sep:
            slots.append(body[start:cursor].strip())
            start = cursor = sep.end()
            continue
        cursor += 1
    slots.append(body[start:].strip())
    return slots


def _declarations(effect: str) -> list[tuple[str, str, bool]]:
    """Return language, target phrase, and whether attached context is unsafe."""
    result = []
    for m in _MARK.finditer(effect):
        before = effect[:m.start()].rstrip(" \t")
        if before.endswith(("持有","擁有","拥有")):
            continue
        after = effect[m.end():].lstrip().lstrip(":：").lstrip()
        # A reference in another effect such as 【レイド】を持つ... is not
        # a printed base. Nor is an icon in a trigger (never examined).
        if re.match(r"を持|の効果|状態|狀態|状态|元の|のカード|的|卡片(?!名)|效果", after):
            continue
        lead = re.split(r"[\n。]| / | ／ ", before)[-1].strip()
        if before.endswith(("/", "／")):
            lead = ""
        # Unsupported prefixes such as “if ... gains 【レイド】” are retained
        # for manual review. They are not treated as unconditional declarations.
        line = after.splitlines()[0] if after else ""
        head = re.split(r"。(?=【)", _NEXT_CLAUSE.split(line, 1)[0])[0]
        ending = _ACTIVATE.search(head)
        body = (head[:ending.start()] if ending else head).strip().rstrip("。").strip()
        result.append(("jp" if m[1]=="レイド" else "tc", body, bool(lead.strip("・●"))))
    return result


def _detail(row: Row, details: Details):
    d = details.get(row[0])
    if not isinstance(d, Mapping) or d.get("id", row[0]) != row[0]:
        return {}
    if d.get("printing") and len(row) > 12 and row[12]:
        if d["printing"] not in {printing[0] for printing in row[12]}:
            return {}
    return d


def _traits(row: Row, detail: Mapping[str, Any], language: str):
    # Printed attributes may be slash separated. Traditional translations
    # sometimes use spaces, but these can also occur inside one trait.
    # Only split this way when the official catalog confirms the tag count.
    tags = {_key(v, language) for v in row[10] if v}
    raw = detail.get("attribute")
    if isinstance(raw, str) and raw.strip() not in {"", "-", "－"}:
        labels = re.split(r"\s*[/／、]\s*", raw)
        if len(labels) == 1 and len(tags) > 1:
            labels = raw.split() if len(raw.split()) == len(tags) else []
        for label in labels:
            full = _TRAIT.fullmatch(label.strip())
            tags.add(_key(full[1] if full else label, language))
    return tags


def _also_named(sel: Selector, d: Mapping[str, Any], language: str):
    """Only an unconditional whole, independent name clause in the same language."""
    if sel.mode!="name":
        return False
    expr = (r"このカードは(?:〈[^〈〉。]+〉としても)+扱う。?" if language=="jp" else
            r"這張卡片也視為〈[^〈〉。]+〉。?")
    for clause in str(d.get("effect","")).split(" / "):
        if re.fullmatch(expr,clause.strip()):
            if any(_key(n,language)==_key(sel.label,language) for n in re.findall(r"〈([^〉]+)〉",clause)):
                return True
    return False


def _char_matches(sel: Selector, row: Row, detail: Mapping[str, Any], language: str):
    term = _key(sel.label, language)
    if not term:
        return False
    if sel.mode == "trait":
        return term in _traits(row, detail, language)
    if sel.mode == "cost_color":
        maximum,color=_PRINTED_COST_COLOR.fullmatch(sel.label).groups()
        return row[4]==color.translate(str.maketrans("紅藍綠黃","红蓝绿黄")) and row[5]<=int(maximum)
    if sel.mode=="contains_both" and language=="jp":
        parts=_BOTH_WORDS.fullmatch(sel.label).groups()
        return all(_key(p,"jp") in _key(row[2],"jp") for p in parts)
    # The long alias field at [13] is a search field and may contain fandom
    # nicknames. Use only the actual display names in the relevant edition.
    name = _key(row[2] if language == "jp" else row[1], language)
    if not name:
        return False
    return name == term if sel.mode == "name" else term in name


def _record(row: Row, d: Mapping[str, Any], work: list[Row], details: Details):
    out: dict[str, Any] = dict(status="unresolved", labels=[], targets=[], groups=[],
                               sameNumber=False, lowerTargets=[], url=d.get("url", ""))
    if not d.get("effect"):
        return dict(out, reason="missing_detail")
    declarations = _declarations(str(d["effect"]))
    if not declarations:
        return dict(out, reason="no_declaration")
    if len(declarations) != 1:
        return dict(out, status="conditional", reason="multiple_declarations")
    language, body, unsafe = declarations[0]
    out["language"] = language
    out["selectorText"] = body
    items = [_selector(item) for item in _split_alternatives(body)]
    valid = list(dict.fromkeys(item for item in items if item))
    out["labels"] = [v.label for v in valid]
    if not body or body in {"-", "－"}:
        return dict(out, reason="missing_selector")
    if unsafe or None in items:
        return dict(out, status="conditional", reason="context" if unsafe else "unsupported_selector")
    result: set[str] = set()
    missing = []
    for sel in valid:
        direct = [r for r in work if _char_matches(
            sel, r, _detail(r, details) if sel.mode == "trait" else {}, language
        )]
        # A localized name collision between distinct originals is not proof
        # that both cards qualify. Preserve the ambiguity, do not guess.
        variants = {_key(r[2], "jp") for r in direct if r[2]}
        ambiguous = language == "tc" and sel.mode == "name" and len(variants)>1
        ids = {r[0] for r in direct} if not ambiguous else set()
        aliases = {r[0] for r in work if sel.mode=="name" and not ambiguous and
                   _also_named(sel,_detail(r,details),language)} - ids
        ids.update(aliases)
        if not ids:
            missing.append("ambiguous_name" if ambiguous else "unmatched_selector")
        out["groups"].append(dict(mode=sel.mode,label=sel.label,
                                  targets=sorted(ids-{row[0]}),sameNumber=row[0] in ids,
                                  ambiguous=ambiguous,aliasTargets=sorted(aliases)))
        result.update(ids)
    out["sameNumber"] = row[0] in result
    result.discard(row[0])
    out["targets"] = sorted(result)
    out["lowerTargets"] = sorted(r[0] for r in work if r[0] in result and
                                 isinstance(r[5], (int,float)) and isinstance(row[5], (int,float)) and r[5]<row[5])
    if missing:
        out["status"] = "partial" if result or out["sameNumber"] else "unresolved"
        out["reason"] = ",".join(sorted(set(missing)))
    else:
        out.update(status="exact",reason="static_selectors")
    return out


def _check_kmy_name(index: dict, characters: list[Row], details: Details) -> None:
    """A local inference only for the attested KMY printing, not an erratum.

    The JP detail uses 衤 (襧 U+8967) once where the JP index has 礻 (禰
    U+79B0). These are distinct characters. A different printing number for
    the same character supplies a reciprocal, unqualified JP raid declaration.
    Never normalize this pair globally or change literal text/reference hits.
    """
    source, peer = "KMY-1-011", "KMY-3-021"
    raw, name = "竈門 襧豆子", "竈門 禰豆子"
    result, check = index.get(source), index.get(peer)
    if not result or not check:
        return
    if (result.get("reason") != "unmatched_selector" or result["status"] != "unresolved"
            or result.get("selectorText") != "〈"+raw+"〉" or result.get("language") != "jp"
            or check["status"] != "exact" or check.get("language") != "jp"
            or len(check["groups"]) != 1 or check["groups"][0]["mode"] != "name"
            or _key(check["labels"][0], "jp") != _key(name, "jp")
            or not check["sameNumber"] or source not in check["targets"]):
        return
    # Verify both archival sources, not just whichever row happens to share
    # the same Chinese title. A new edition must be inspected independently.
    by_id = {r[0]: r for r in characters}
    for card_id, printing in ((source, "UA05BT/"+source), (peer, "EX05BT/"+peer)):
        row = by_id[card_id]
        d = _detail(row, details)
        url = "https://www.unionarena-tcg.com/jp/cardlist/detail_iframe.php?card_no="+printing
        declaration = "【レイド】〈"+index[card_id]["labels"][0]+"〉アクティブにし、フロントLに移動できる"
        if (d.get("id") != card_id or d.get("printing") != printing or d.get("url") != url
                or len(row) <= 12 or not any(p[0] == printing for p in row[12])
                or d["effect"].split(" / ", 1)[0] != declaration
                or row[1] != "灶门祢豆子" or _key(row[2], "jp") != _key(name, "jp")):
            return
    exact = {r[0] for r in characters if _key(r[2], "jp") == _key(name, "jp")}
    if check["groups"][0]["aliasTargets"] or set(check["targets"]) | {peer} != exact:
        return
    targets = sorted(exact - {source})
    lower = [key for key in targets if by_id[key][5] < by_id[source][5]]
    result["groups"][0].update(targets=targets, sameNumber=True)
    result.update(status="exact", reason="same_work_name_check", targets=targets,
                  lowerTargets=lower, sameNumber=True, nameResolution={
                      "sourceLabel": raw, "catalogName": name, "peer": peer,
                      "peerLabel": check["labels"][0], "peerUrl": check["url"],
                      "officialCorrection": False,
                      "review": "突袭原文用「襧」，按同作同名角色及 KMY-3-021 突袭声明推断为「禰」，待官方确认",
                  })


def build_raid_index(rows: Iterable[Row], details: Details) -> dict[str, dict[str, Any]]:
    """Resolve each printed raid keyword, keyed by ID. See module docstring.

    Entries for a keyword flagged in rows but absent from details have the
    explicit reason missing_detail. A RAID trigger by itself is not a keyword.
    """
    by_work = defaultdict(list)
    seen = set()
    candidates = []
    for row in rows:
        if row[3]!="角色":
            continue
        card_id = row[0]
        if card_id in seen:
            raise ValueError(f"Duplicate card number {card_id}")
        seen.add(card_id)
        work = card_id.split("-",1)[0]
        by_work[work].append(row)
        d = _detail(row,details)
        effect = str(d.get("effect",""))
        if "突袭" in row[11] or "突襲" in row[11] or "レイド" in row[11] or (
            _MARK.search(effect) and any(
                not unsafe and any(_selector(part) for part in _split_alternatives(body))
                for _, body, unsafe in _declarations(effect)
            )
        ):
            candidates.append((row,d,work))
    index = {row[0]:_record(row,d,by_work[work],details) for row,d,work in candidates}
    _check_kmy_name(index, by_work.get("KMY", []), details)
    return index

