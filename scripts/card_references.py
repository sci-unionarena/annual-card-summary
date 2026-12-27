"""Index explicit references in each printed effect and trigger, without inferring synergy.

Source offsets are Python string indexes. For every mention, including repeated
ones, source[section][start:end] == label. targets lists other non-AP card
numbers from the same title, including events and fields. sameNumber records a
literal match to the source itself. Neither target lists nor context flags are
a statement that an effect can be legally applied to a card.
"""
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
import json
from pathlib import Path
import re
from typing import Iterable

if __package__:
    from .raid_evidence import Details, Row, _detail, _key as _base_key, _traits
else:
    from raid_evidence import Details, Row, _detail, _key as _base_key, _traits


_TC = str.maketrans("‧斬殭為換讓賢騙種體過價鍊復斷殘禮發遠記離暦罰煉眞郵轟憶", "·斩僵为换让贤骗种体过价炼复断残礼发远记离历罚炼真邮轰忆")


def _key(value: str, lang: str) -> str:
    text = _base_key(value, lang)
    return text.translate(_TC) if lang == "tc" else text


# This is the same tracked JP -> simplified trait table used to create row[10].
# It lets a JP mention resolve when a matching card's detail is TC or missing.
_TRAIT_TABLE = json.loads(Path(__file__).with_name("traits.json").read_text(encoding="utf-8"))
_TRAIT_KEYS = {_key(k, "jp"): _key(v, "tc") for k, v in _TRAIT_TABLE.items()}
# Explicit local translations for two title-specific printed traits. Do not
# strip particles or substitute similar words inside names or other works.
_TRAIT_TRANSLATIONS = {
    ("AOT", _key("無垢的巨人", "tc")): "無垢の巨人",
    ("KMR", _key("重新想像", "tc")): "リ・イマジネーション",
}
_JP = re.compile(r"[\u3041-\u309f\u30a1-\u30fa\uff66-\uff9d]|特徴")
_ZH = re.compile(r"特[徵征]|卡片|角色卡|對手|對方|对方|我方|己方|突[襲袭]")
# Keep labelled brackets separate from other icon text, and do not allow an
# arbitrary quoted effect to consume explicit selectors nested inside it.
_TOKEN = re.compile(
    r"(?P<tag>[［\[【]\s*(?P<kind>特徴|特徵|特征|カード名|卡片名[稱称]?|卡名|名[稱称])"
    r"\s*[:：]\s*(?P<tagged>[^［\[【］\]】\n]{1,240}?)[］\]】])"
    r"|〈(?P<angle>[^〈〉\n]{1,240})〉|《(?P<double>[^《》\n]{1,240})》"
    r"|<(?P<ascii>[^<>\n]{1,240})>"
    r"|「(?P<quoted>[^「」〈〉《》<>［\[【\n]{1,240})」"
)
_JOIN = re.compile(r"\s*(?:[,，、]?[\s]*(?:か|と|や|または|又は|もしくは|あるいは|および|及び|或者|或是|以及|或|和|跟|與|与|及)|[/／、])\s*")
_TC_NAME = r"(?:卡片名[稱称]?|卡名|名[稱称])"
_JP_NAME = r"(?:カード名|名称)"
_JP_IN = re.compile(_JP_NAME+r"に\s*$")
_JP_HAS = re.compile(r"^\s*を(?:含む|含ん|含ま|含み)")
_TC_IN = re.compile(_TC_NAME+r"(?:中)?(?:不|未)?(?:包含|含有|含)\s*$")
_REVERSE_HAS = re.compile(r"^\s*を"+_JP_NAME+r"に含(?:む|ん|ま|み)")
_JP_TRAIT = re.compile(r"特徴(?:に|として|が|は|の)\s*$")
_TC_TRAIT = re.compile(r"特[徵征](?:[為为是]|中(?:包含|含有))?\s*$")
_SUFFIX_TRAIT = re.compile(r"^\s*(?:以外)?(?:的|之|の)?特[徵征徴]")
_EXACT_NAME = re.compile(r"(?:"+_TC_NAME+r"[為为是]|"+_JP_NAME+r"(?:が|は))\s*$")

# Detection is intentionally local. A turn restriction is not the subject of
# a subsequent mention, and a second action after a comma may change owner.
_BREAK = re.compile(r"[。；;！!？?\n、，,]| [／/] ")
_TURN = re.compile(r"(?:相手|自分)のターン|(?:對方|對手|对方|对手|自己|我方|己方)的?回合")
_SELF = r"自分|自己|我方|己方|自己的"
_OTHER = r"相手|對手|對方|对手|对方|敵方|敌方"
_EITHER = (
    r"お互い|雙方|双方|彼此|(?:自分|相手)(?:か|と|または)(?:相手|自分)"
    r"|(?:"+_SELF+r"|"+_OTHER+r")(?:與|与|或|和|及)(?:"+_SELF+r"|"+_OTHER+r")"
)
_OWNER = re.compile(r"(?P<both>"+_EITHER+r")|(?P<opponent>"+_OTHER+r")|(?P<self>"+_SELF+r")")
_EXCLUDE_LEFT = re.compile(
    r"(?:(?<!移)除(?:了|去|開|开)?|排除|並非|并非|不是|非|不(?:具[備备]|持有|[擁拥]有|包[括含]|含有|含|為|为))\s*[〔（(「]?\s*$"
)
_EXCLUDE_RIGHT = re.compile(
    r"^\s*[〕）)」]?\s*(?:(?:的|之)?特[徵征徴])?(?:以外|之外|除外|を除[いきく]|を含ま(?:な|ず)|"
    r"を持た(?:な|ず)|ではな|でな(?:い|く)|[をが]持っていな|をカード名に含ま(?:な|ず))"
)
_NEG_LEFT = re.compile(r"沒有|没有|不存在|無法|无法|不能|不可|不得|不會|不会|不具[備备]|不[擁拥]有|不包含")
_NEG_RIGHT = re.compile(r"いな[いけ]|なければ(?!ならない)|がない|がな[くい]|でき(?:な|ず)|されな|(?:不能|不會|不会|無法|无法|不可|不得)")
_STATIC_LEFT = re.compile(
    r"(?:視[為为]|视为|作[為为]|[變变][為为成]|カード名は|(?:卡片名[稱称]?|卡名|名[稱称])(?:也|同[時时])?[為为是])\s*[〔「]?\s*$"
)
_STATIC_RIGHT = re.compile(
    r"^\s*[〕」]?\s*(?:として(?:も)?扱|として(?:も)?[み見]な|と同じカード名|に変(?:わ|更)|という(?:カード)?名|同名)"
)


@dataclass(frozen=True)
class _Token:
    start: int
    end: int
    label_start: int
    label_end: int
    mode: str


def _tokens(text: str) -> list[_Token]:
    result = []
    for m in _TOKEN.finditer(text):
        field = next(f for f in ("tagged", "angle", "double", "ascii", "quoted") if m[f])
        label = m[field].strip()
        if not label:
            continue
        start = m.start(field) + len(m[field]) - len(m[field].lstrip())
        kind = "trait" if (m["kind"] or "").startswith("特") else "name"
        # 「...」 by itself denotes regular quoted prose, not a selector.
        if field == "quoted":
            kind = ""
        result.append(_Token(m.start(), m.end(), start, start + len(label), kind))
    return result


def _groups(text: str) -> Iterable[list[_Token]]:
    # “カード名に「A」か「B」を含む” has a single qualifier applying to
    # both mentions. “〈A〉か〈B〉以外” likewise excludes both, conservatively.
    group: list[_Token] = []
    for token in _tokens(text):
        if group and not _JOIN.fullmatch(text[group[-1].end:token.start]):
            yield group
            group = []
        group.append(token)
    if group:
        yield group


def _qualifier(left: str, right: str) -> str:
    if _TC_IN.search(left) or (_JP_IN.search(left) and _JP_HAS.match(right)) or _REVERSE_HAS.match(right):
        return "contains"
    if _JP_TRAIT.search(left) or _TC_TRAIT.search(left) or _SUFFIX_TRAIT.match(right):
        return "trait"
    if _EXACT_NAME.search(left):
        return "name"
    return ""


def _side(left: str, right: str) -> str:
    owners = list(_OWNER.finditer(_TURN.sub("", left)))
    if owners:
        return owners[-1].lastgroup
    # A postposed possessive can identify the owner, e.g. 〈A〉以外の相手の
    # キャラ. Do not follow an unrelated action or condition across a comma.
    follow = re.sub(r"^\s*[〕」]?\s*(?:以外|を除く|を持たない|を持つ|を含まない|を含む)?[的の之がを]?", "", right)
    match = _OWNER.match(_TURN.sub("", follow))
    return match.lastgroup if match else "unknown"


def _context(left: str, right: str) -> tuple[str, bool, bool, bool]:
    side = _side(left, right)
    excluded = bool(_EXCLUDE_LEFT.search(left) or _EXCLUDE_RIGHT.match(right))
    static = bool(_STATIC_LEFT.search(left) or _STATIC_RIGHT.match(right))
    negative = bool(_NEG_LEFT.search(left) or _NEG_RIGHT.search(right))
    return side, excluded, static, negative


def _language(text: str, detail: dict) -> str:
    url = str(detail.get("url", ""))
    if "/jp/" in url:
        return "jp"
    if any(s in url for s in ("/tc/", "/sc/", "/cn/")):
        return "tc"
    if _ZH.search(text):
        return "tc"
    return "jp" if _JP.search(text) else ""


class _Work:
    """Preindex printed names and trait memberships, not user search aliases."""

    def __init__(self):
        self.names = {lang: defaultdict(set) for lang in ("tc", "jp")}
        self.traits = {lang: defaultdict(set) for lang in ("tc", "jp")}
        self.original = {}
        self.series = ''

    def add(self, row: Row, detail: dict):
        number = row[0]
        self.series = number.split('-', 1)[0]
        self.original[number] = _key(row[2], "jp")
        for lang, name in (("tc",row[1]), ("jp",row[2])):
            if name:
                self.names[lang][_key(name, lang)].add(number)
            for tag in _traits(row, detail, lang):
                if tag:
                    self.traits[lang][_key(tag, lang)].add(number)

    def lookup(self, label: str, mode: str, lang: str) -> tuple[set[str], bool]:
        # Without an edition or wording hint, accept only unambiguous matches.
        if not lang:
            tc, ambiguous = self.lookup(label, mode, "tc")
            jp, _ = self.lookup(label, mode, "jp")
            if ambiguous or (tc and jp and tc != jp):
                return set(), True
            return tc or jp, False
        key = _key(label, lang)
        if not key:
            return set(), False
        if mode == "trait":
            hits = set(self.traits[lang].get(key, ()))
            translation = _TRAIT_TRANSLATIONS.get((self.series, key)) if lang == "tc" else None
            if translation and not hits:
                hits.update(self.traits["jp"].get(_key(translation, "jp"), ()))
                local = _TRAIT_KEYS.get(_key(translation, "jp"))
                if local:
                    hits.update(self.traits["tc"].get(local, ()))
            if lang == "jp":
                # In the absence of a localized tag in the catalog's table,
                # accept an identical Han spelling modulo character variants.
                local = _TRAIT_KEYS.get(key, _key(label, "tc"))
                hits.update(self.traits["tc"].get(local, ()))
            return hits, False
        if mode == "contains":
            return {n for text, ids in self.names[lang].items() if key in text for n in ids}, False
        hits = self.names[lang].get(key, set())
        # A Chinese display-name collision must never generate a false reverse
        # reference to two different Japanese originals.
        if lang == "tc" and len({self.original[n] for n in hits if self.original[n]}) > 1:
            return set(), True
        return hits, False


def _mentions(number: str, work: _Work, detail: dict, section: str):
    text = detail.get(section)
    if not isinstance(text, str) or not text.strip():
        return
    lang = _language(text, detail)
    groups = list(_groups(text))
    # Do not infer a side or negation from inside the previous/next label.
    masked = list(text)
    for group in groups:
        for token in group:
            masked[token.start:token.end] = " " * (token.end-token.start)
    context = "".join(masked)
    for group in groups:
        start, end = group[0].start, group[-1].end
        left = _BREAK.split(context[:start])[-1]
        right = _BREAK.split(context[end:], 1)[0]
        qualifier = _qualifier(left, right)
        side, excluded, static, negative = _context(left, right)
        for token in group:
            mode = token.mode or qualifier
            if token.mode == "name" and qualifier == "contains":
                mode = qualifier
            if not mode:
                continue
            label = text[token.label_start:token.label_end]
            hits, ambiguous = work.lookup(label, mode, lang)
            risks = [flag for flag, active in (
                ("excluded", excluded), ("opponent", side in {"opponent", "both"}),
                ("static", static), ("negative", negative), ("ambiguous", ambiguous),
                ("unmatched", not hits and not ambiguous),
            ) if active]
            yield dict(label=label, mode=mode, section=section, start=token.label_start,
                       end=token.label_end, targets=sorted(hits - {number}),
                       sameNumber=number in hits, side=side, excluded=excluded,
                       static=static, risks=risks)


def build_references(rows: Iterable[Row], details: Details) -> dict[str, list[dict]]:
    """Index each mention by its source card ID. Cards with no mentions are omitted.

    Sides and risk flags are local text cues only. Unknown ownership is not own
    ownership. 'static' flags name changes/aliases. 'excluded', 'negative' or
    'opponent' do not remove textual matches. Unmatched and ambiguous mentions
    keep their spans but have no verified targets. No score or legality implied.
    """
    works = defaultdict(_Work)
    sources = {}
    seen = set()
    for row in rows:
        if row[3] == "AP":
            continue
        number = row[0]
        if number in seen:
            raise ValueError(f"Duplicate card number {number}")
        seen.add(number)
        work = works[number.split("-", 1)[0]]
        detail = _detail(row, details)
        work.add(row, detail)
        if detail:
            sources[number] = (work, detail)
    result = {}
    for number, (work, detail) in sources.items():
        references = [ref for field in ("effect", "trigger")
                      for ref in _mentions(number, work, detail, field)]
        if references:
            result[number] = references
    return result
