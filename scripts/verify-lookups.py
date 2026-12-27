"""Independently audit the deck search CSV against plan quantities and printed text."""
import argparse
import csv
import json
import re
from fractions import Fraction
from math import comb
from pathlib import Path

# Extract the reveal and acquisition counts from a single contiguous clause.
# The surrounding effect (costs, later bonuses, trigger text) cannot supply targets.
CLAUSES = [
    re.compile(r"自分の山札の上から(?P<look>\d+)枚見る[。、]その中から"
               r"(?P<target>[^。]+?)を(?P<cap>\d+)枚まで公開し手札に加える"),
    re.compile(r"查看(?:自己卡組上面的)?(?P<look>\d+)張(?:自己卡組上面的)?卡片[。，]"
               r"公開(?:其中)?最多(?P<cap>\d+)張(?P<target>[^。]+?)並加入手牌")
]
KINDS = {"キャラカード": "角色", "角色卡": "角色", "フィールドカード": "场地", "場域卡": "场地",
         "イベントカード": "事件", "事件卡": "事件", "カード": "", "卡片": ""}
COLORS = dict(zip("赤青緑黄紫紅藍綠黃", "红蓝绿黄紫红蓝绿黄"))
ATTRIBUTE = re.compile(r"(?:元々の|原始)?(BP|必要エナジー|能源需求|消費AP)(?:が|為)?"
                       r"(\d+)(以上|以下)?(?:の|的|で)")


def rows(directory, file):
    with (directory / file).open(encoding="utf-8-sig", newline="") as f:
        yield from csv.DictReader(f)


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read_plans(directory, cards):
    plans = {}
    for row in rows(directory, "方案与起手概率.csv"):
        name = row["构筑编号"]
        deck = {}
        for entry in re.split(r"\s{2,}", row["按主卡号的数量"].strip()):
            code, qty = entry.split(" × ")
            require(code not in deck and int(qty) > 0 and cards[code]["work"] == row["作品编号"],
                    name + " 方案明细不符 " + code)
            deck[code] = int(qty)
        require(name not in plans and sum(deck.values()) == 50, name + " 重复方案或张数错误")
        plans[name] = deck
    return plans


def targets(card, match, deck, cards):
    """Resolve only plain disjunctions and simple filters. None means unsupported."""
    lo, hi = match.span("target")
    text = card["detail"]["effect"]
    # Replace the labels before splitting. A name containing か or 或 is one token.
    expr = text[lo:hi]
    groups = {}
    for ref in sorted(card["references"], key=lambda r: -r["start"]):
        i, j = ref["start"], ref["end"]
        if ref["section"] != "effect" or not (lo <= i < j <= hi):
            continue
        require(text[i:j] == ref["label"], card["id"] + " 引用位置错误")
        token = "@" + str(i)
        expr = expr[:i-lo] + token + expr[j-lo:]
        groups[token] = set(ref["targets"]) | ({card["id"]} if ref["sameNumber"] else set())

    all_hits = set()
    for term in re.split("[か或、]", expr.strip("『』、，")):
        found = set(deck)
        excluded = re.match(r"(?:〈(@\d+)〉以外の|「(@\d+)」特徵以外的)", term)
        if excluded:
            found -= groups[excluded[1] or excluded[2]]
            term = term[excluded.end():]
        condition = ATTRIBUTE.match(term)
        if condition:
            prop, count, relation = condition.groups()
            field = {"BP": "bp", "消費AP": "ap"}.get(prop, "cost")
            n = int(count)
            for code in deck:
                value = cards[code]["index"][field]
                if not {"以上": value >= n, "以下": value <= n, None: value == n}[relation]:
                    found.discard(code)
            term = term[condition.end():]
        included = re.match(r"(?:特徴に|カード名に|卡片名稱包含|卡片名稱含有)「(@\d+)」(?:を持つ|を含む|的)", term)
        if included:
            found &= groups[included[1]]
            term = term[included.end():]
        color = re.match(r"([赤青緑黄紫紅藍綠黃])[の色]", term)
        if color:
            found &= {k for k in deck if cards[k]["index"]["color"] == COLORS[color[1]]}
            term = term[color.end():]
        direct = re.fullmatch(r"(?:〈(@\d+)〉|［特[徴徵]：(@\d+)］)(?:的卡片)?", term)
        if direct:
            found &= groups[direct[1] or direct[2]]
        elif term in KINDS:
            if KINDS[term]:
                found &= {k for k in deck if cards[k]["type"] == KINDS[term]}
        else:
            return None
        all_hits |= found
    return all_hits


def chance(size, hits, draw, minimum):
    # Deliberately compute the complement, independently from the TypeScript sum.
    total = comb(size, draw)
    misses = sum(comb(hits, k) * comb(size-hits, draw-k) for k in range(minimum))
    p = Fraction(total-misses, total)
    percent = f"{100 * float(p):.2f}%"
    if percent == "100.00%" and p < 1:
        percent = ">99.99%"
    if percent == "0.00%" and p > 0:
        percent = "<0.01%"
    return percent, f"{p.numerator} / {p.denominator}"


def verify(row, deck, cards):
    code = row["发动卡号"]
    require(code in deck, "发动卡不在方案中")
    card = cards[code]
    draw, cap = int(row["查看张数"]), int(row["最多取得"])
    size = sum(deck.values()) - 1
    require(size == int(row["剩余张数"]) and 1 <= cap <= draw <= size, "抽取范围错误")
    matches = [m for pattern in CLAUSES for m in pattern.finditer(card["detail"]["effect"])
               if int(m["look"]) == draw and int(m["cap"]) == cap]
    require(len(matches) == 1, "卡文中的查看张数或取得上限不符，或存在多个同形片段")
    ids = row["匹配卡号"].split()
    require(len(set(ids)) == len(ids) and set(ids) <= deck.keys(), "重复目标或目标不在方案内")
    expected = targets(card, matches[0], deck, cards)
    if expected is not None:
        require(expected == set(ids), "目标差异 " + str(sorted(expected ^ set(ids))))
    hits = sum(deck[k] for k in ids) - int(code in ids)
    require(hits == int(row["可命中张数"]), "可命中张数错误")
    for threshold, rate, fraction in [(1, "至少一张", "命中分数"), (cap, "取满概率", "取满分数")]:
        answer = chance(size, hits, draw, threshold)
        require((row[rate], row[fraction]) == answer, rate + "和分数应为 " + "  ".join(answer))
    return expected is not None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--cards", type=Path, help="Directory containing card-text.jsonl")
    args = parser.parse_args()
    directory = args.directory
    library = args.cards or directory / "final-data/UA-card-text"
    with (library / "card-text.jsonl").open(encoding="utf-8") as f:
        cards = {card["id"]: card for card in map(json.loads, f)}
    plans = read_plans(directory, cards)
    possible = {c['id'] for c in cards.values() if c['body'] and
                {'查看牌库顶', '加入手牌'} <= set(c['body']['actions'])}
    pool = {}
    for c in cards.values():
        pool.setdefault(c['work'], set()).add(c['id'])
    checked, fixed = set(), set()
    for row in rows(directory, '检索卡文判定.csv'):
        code = row['卡号']
        card = cards[code]
        require(code in possible and code not in checked, '重复或不适用的卡号 ' + code)
        checked.add(code)
        if row['判定'] == '分列':
            require(row['检索句或分列理由'] and not row['同作品匹配卡号'], code + ' 分列理由缺失')
            continue
        require(row['判定'] == '固定条件', code + ' 判定类型未知')
        clause = row['检索句或分列理由']
        found = [m for regex in CLAUSES for m in regex.finditer(card['detail']['effect']) if m[0] == clause]
        require(len(found) == 1, code + ' 缺少对应原句')
        expect = targets(card, found[0], pool[card['work']], cards)
        require(expect and expect == set(row['同作品匹配卡号'].split()), code + ' 全作品范围匹配错误 ' + clause)
        fixed.add(code)
    require(checked == possible, '存在缺失的候选卡')
    print(f'逐卡核对 {len(checked)} 种候选卡，已独立重建 {len(fixed)} 种固定检索的同作品目标。')
    raw = {}
    seen = set()
    rebuilt = 0
    for row in rows(directory, "检索命中率.csv"):
        pair = row["构筑编号"], row["发动卡号"]
        try:
            require(pair not in seen, "重复行")
            rebuilt += verify(row, plans[pair[0]], cards)
        except (KeyError, ValueError) as error:
            raise ValueError(" ".join(pair) + " " + str(error)) from error
        seen.add(pair)
        raw[pair] = row
    require(seen, "检索表为空")
    # A recognized source should be present in every plan that runs that card.
    sources = {code for _, code in seen}
    require(sources <= fixed, '入组来源缺少对应的固定目标')
    missing = {(name, code) for name, deck in plans.items() for code in fixed & deck.keys()} - seen
    require(not missing, "同一发动卡在其他方案缺行 " + str(sorted(missing)[:3]))
    variant_path = directory / '检索补强与对照.json'
    if variant_path.exists():
        package = json.loads(variant_path.read_text(encoding='utf-8'))
        variants = {d['name'].split()[0]: d['cards'] for d in package['workspace']['saved']}
        empty = {key for key, row in raw.items() if row['可命中张数'] == '0'}
        require(set(variants) == {key[0] for key in empty}, '补强版清单与原方案不一致')
        require(len(variants) == len(package['workspace']['saved']), '补强版重复')
        require(not package['pools'] and not package['scratch'] and not package['lessons'], '示例文件包含无关数据')
        duels = {}
        for g in package['matches']:
            q = g['setup']
            a, b = q['sides']
            name = a['label'].split()[0]
            require(a['recipe'] == plans[name] and b['recipe'] == variants[name], '对照牌组不匹配')
            k = (name, q['seed'], q['first'])
            require(k not in duels, '重复对照')
            duels[k] = g['score'][1]-g['score'][0]
        require(len(duels) == 8*len(variants), '对照局数错误')
        confirmed = set()
        for row in rows(directory, '检索补强方案.csv'):
            name, code = pair = row['构筑编号'], row['发动卡号']
            require(pair in empty and pair not in confirmed, '错误的补强条目')
            confirmed.add(pair)
            d = variants[name]
            require(sum(d.values()) == 50 and all(d.get(k, 0)>0 for k in plans[name]), '张数或原卡号不符')
            require(int(row['现零费产能']) >= int(row['原零费产能']), '零费产能降低')
            require(d == {s.split(' × ')[0]: int(s.split(' × ')[1]) for s in row['补强版主卡号与张数'].split('  ')}, '补强清单与存档不一致')
            seed = int(row['起始种子'])
            scores = [duels[name, s, seat] for s in range(seed, seed+4) for seat in range(2)]
            require([sum(n>0 for n in scores), scores.count(0), sum(n<0 for n in scores)] ==
                    [int(row[k]) for k in ['补强版练习胜', '平', '负']], '胜平负错误')
            for other in fixed & d.keys():
                c = cards[other]
                m = next(m for regex in CLAUSES for m in regex.finditer(c['detail']['effect']))
                ids = targets(c, m, d, cards)
                hits = sum(d[i] for i in ids)-int(other in ids)
                before = raw.get((name, other), {}).get('可命中张数', '0')
                require(hits >= max(int(before), 1), '检索目标变少 ' + other)
                if other == code:
                    require(hits == int(row['补强后目标张数']), '目标张数不符')
                    verify({**raw[pair], **row, '匹配卡号': ' '.join(ids), '可命中张数': str(hits)}, d, cards)
        require(confirmed == empty, '有零目标检索未覆盖')
        print(f'独立核验补强版 {len(variants)} 套、{len(confirmed)} 条调整后概率及 {len(duels)} 局对照。')
    require(rebuilt == len(seen), "存在无法独立复核的入组目标")
    print(f"独立核验通过　{len(plans)} 套方案，{len(sources)} 种发动卡，{len(seen)} 行检索。"
          f"逐行核对卡文数字、剩余张数、命中张数、两组分数及百分比，另重建 {rebuilt} 行目标集合。")


if __name__ == "__main__":
    main()
