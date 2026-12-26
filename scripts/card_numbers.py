"""Numeric evidence for one UA effect or trigger, using Python [start:end] offsets.

These are explicit mentions, not instructions to execute. Targets, alternatives
and optionality remain in the source. In particular, a draw of one followed by a
discard of one yields two records. Values are unsigned, with changes in op.
"""
from __future__ import annotations

import re


# Keep punctuation boundaries. Only fold characters used by the grammars.
_FOLD = str.maketrans(
    "０１２３４５６７８９ＡＰＢ＋－−，：（）［］张组顶库将弃场为发动仅选择费",
    "0123456789APB+--,:()[]張組頂庫將棄場為發動僅選擇費",
)
_PAIRS = dict(zip('〈《「“‘([【『"', '〉》」”’)]】』"'))
_ENERGY = r"(?:必要エナジー|能源需求|能量需求|所需能量|必要能量|費用)"
_COUNT = r"(?P<v>[0-9]{1,2})"
_NUMBER = r"(?P<v>[0-9]{1,6})"
_Z = rf"(?P<limit>最多|至多)?{_COUNT}張"
_J = rf"{_COUNT}枚(?P<limit>まで)?"
_TOP = r"(?:自己|对手|對手)?的?(?:卡組|牌庫|牌組)(?:上面|頂)(?:的)?(?:卡片|牌)?"
_COLOR = r"【[赤红紅青蓝藍黄黃緑绿綠紫]×" + _COUNT + "】"
_RELATION = {"以上": ">=", "以下": "<=", "未満": "<", "未满": "<",
             "未滿": "<", "を超える": ">", "より高い": ">", "より低い": "<"}

# Ignore rules text granted in quotations, reminder text and names. The game
# also encloses *actual numeric restrictions* in 『』, sometimes with 以下
# outside the closing mark. Preserve just those and numeric cost badges.
_BADGE = re.compile(
    r"(?:ターン|每回合)[0-9]{1,2}(?:次)?|[赤红紅青蓝藍黄黃緑绿綠紫]×[0-9]{1,2}|"
    r"APを[0-9]+支払う|支付[0-9]+AP|手札を[0-9]+枚場外に置く|將[0-9]+張手牌放置在場外"
)
_QUANTITY = re.compile(rf"(?:BP|消[費耗]AP|{_ENERGY})[がを為]?[+-]?[0-9]+(?:以上|以下|未満)?")


def _masked(text):
    active = []
    chars = list(text)
    for i, ch in enumerate(text):
        if active and ch == _PAIRS[active[-1][1]]:
            start, opener = active.pop()
            if active:
                continue
            inside = text[start+1:i]
            if opener in "【[" and _BADGE.fullmatch(inside):
                continue
            if opener == "『" and _QUANTITY.fullmatch(inside):
                continue
            chars[start:i+1] = "\0" * (i-start+1)
        elif ch in _PAIRS:
            active.append((i, ch))
    if active:
        chars[active[0][0]:] = "\0" * (len(text)-active[0][0])
    return "".join(chars)


def _stat(label):
    return (rf"(?P<quote>『)?{label}(?:が|を(?=[+-])|為|是)?(?P<sign>[-+])?{_NUMBER}"
            r"(?![0-9]|[.,][0-9]|[-+~～〜到至][0-9])"
            r"(?P<rel>以上|以下|未満|未满|未滿|を超える|より高い|より低い)?"
            r"(?(quote)』)(?P<outer>以上|以下|未満)?")


# Every rule captures one number as v. No rule consumes arbitrary prose
# between the quantity and the action it qualifies.
_RULES = [(kind, unit, op, re.compile(pattern)) for kind, unit, op, pattern in (
    ("查看牌库顶", "张", "=", rf"山札の上から(?:カードを)?{_J}を?見(?:る|て(?:もよい)?)"),
    ("查看牌库顶", "张", "=", rf"查看{_Z}{_TOP}"),
    ("查看牌库顶", "张", "=", rf"查看{_TOP}{_Z}(?:卡片|牌)?"),
    ("抽牌", "张", "=", rf"(?:カードを)?(?<![0-9]){_J}引(?:く|き|いて(?:もよい)?|ける)"),
    ("抽牌", "张", "=", rf"抽(?:取|牌)?{_Z}(?:卡片|牌|卡)?"),
    ("弃牌", "张", "=", rf"手札を{_J}場外に置(?:く|き|いて(?:もよい)?)"),
    ("弃牌", "张", "=", rf"將{_Z}(?:自己|对手|對手)?的?手牌放置?(?:在|至|到)場外"),
    ("弃牌", "张", "=", rf"(?:舍棄|捨棄|棄置?|丢棄|丟棄){_Z}(?:自己的?)?手牌"),
    ("BP", "BP", "=", _stat("BP")),
    ("所需能量", "能量", "=", _stat(_ENERGY)),
    ("所需能量", "能量", "-", rf"必要エナジーを{_COLOR}減らす"),
    ("所需能量", "能量", "-", rf"{_ENERGY}[减減]少{_COLOR}"),
    ("消耗AP", "AP", "=", _stat("消[費耗]AP")),
    ("支付AP", "AP", "=", rf"APを{_COUNT}支払(?:う|ってもよい)"),
    ("支付AP", "AP", "=", rf"支付{_COUNT}AP(?!卡|カード)"),
    ("激活AP", "AP", "=", rf"APカードを{_J}選び、アクティブにする"),
    ("激活AP", "AP", "=", rf"選擇{_Z}(?:自己(?:的)?)?AP卡,置為活動"),
    ("每回合次数", "次", "<=", rf"[【\[](?:ターン|每回合){_COUNT}次?[】\]]"),
    ("每回合次数", "次", "<=", rf"(?<![0-9])1ターンに{_COUNT}回(?:のみ|まで)(?:発動|使用)"),
    ("每回合次数", "次", "<=", rf"每回合(?:僅|只|最多)(?:可|能)?(?:發動|使用|選擇){_COUNT}次"),
)]

_BEFORE = re.compile(
    r"(?:不能|不得|不可|不[会會]|禁止|[无無]法|[无無][需須须]|不需要|不允[許许]|不|防止)"
    r"(?:以|再|被|使|直接|[进進]行|[获獲]得)?$"
)
_AFTER = re.compile(
    r"^(?:こと(?:は|が)?できな|代わりに|かわりに|ではな|でな|じゃな|"
    r"(?:し|され|でき|にし|になら)な[いかく]|されません|できません|"
    r"しません|はいけな|はならな|以外|減らす|増やす|[上下][げが]|することはできな|[无無]效)"
)


def extract_numbers(text: str) -> list[dict]:
    """Extract ordered numeric mentions. Slice the unmodified text for evidence."""
    if not text or text.strip() == "-":
        return []
    # Only remove inline spacing. Keep the original offsets even around fullwidth
    # characters and supplementary-plane names.
    indices = [i for i, c in enumerate(text) if c not in " \t\u3000\xa0"]
    clean = _masked("".join(text[i] for i in indices).translate(_FOLD))
    result = []
    for kind, unit, default, rule in _RULES:
        for match in rule.finditer(clean):
            a, b = match.span()
            if _BEFORE.search(clean[max(a-14, 0):a]) or _AFTER.match(clean[b:b+18]):
                continue
            fields = match.groupdict()
            rel = fields.get("rel") or fields.get("outer")
            if rel and (fields.get("sign") or (fields.get("rel") and fields.get("outer"))):
                continue
            op = fields.get("sign") or _RELATION.get(rel) or ("<=" if fields.get("limit") else default)
            result.append(dict(start=indices[a], end=indices[b-1]+1, kind=kind,
                               op=op, value=int(fields["v"]), unit=unit))
    return sorted(result, key=lambda record: record["start"])
