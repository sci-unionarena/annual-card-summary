"""Independently audit the deck search CSV against plan quantities and printed text."""
import argparse
import csv
import json
import re
from collections import Counter
from fractions import Fraction
from math import comb
from pathlib import Path
from typing import NamedTuple

# Capture a complete, contiguous selection clause. Costs, later bonuses and
# unrelated trigger references must not supply targets or quantities.
JP = r"自分の山札の上から(?P<look>\d+)枚(?:見る[。、]その中から|見て、)"
TC = r"查看(?:(?P<look>\d+)張自己卡組上面的卡片|自己卡組上面的『?(?P<alt>\d+)張』?卡片)[。，]"
REVEAL = r"(?:公開(?:其中)?|從其?中公開)"
CLAUSES = [
    re.compile(JP + r"(?:(?P<target>[^。/]+?)を)?(?:それぞれ1枚ずつ合計|(?P<each>それぞれ))?"
               r"(?P<cap>\d+)枚(?:まで)?(?:公開して?|自分の|を)?手札に加え(?:る|てもよい|(?=、))"),
    re.compile(TC + REVEAL + r"(?:最多)?(?P<each>各)?(?P<cap>\d+)張(?P<target>[^。/]*?)並加入手牌"),
    re.compile(TC + REVEAL + r"(?P<target>[^。/]+?)(?P<each>各最多|最多各)(?P<cap>\d+)張並加入手牌"),
    re.compile(TC + r"(?:若有執行此動作時，)?將(?:其中)?(?:最多)?(?P<cap>\d+)張(?:卡片)?加入手牌"),
    re.compile(r"自分の山札の上から(?P<look>1)枚(?:見る。そのカードが|見て、見たカードが|を見て、そのカードを自分の山札の上に置く。そのカードが)"
               r"(?P<target>[^。/]+?)の場合、公開し手札に加え(?:る|てもよい|(?=、))"),
    re.compile(r"查看(?P<look>1)張自己卡組上面的卡片，若該張?卡片為"
               r"(?P<target>[^。/]+?)(?:時)?，可公開並加入手牌"),
]
KINDS = {"キャラカード": "角色", "角色卡": "角色", "フィールドカード": "场地", "場域卡": "场地",
         "イベントカード": "事件", "事件卡": "事件", "カード": "", "卡片": ""}
COLORS = dict(zip("赤青緑黄紫紅藍綠黃", "红蓝绿黄紫红蓝绿黄"))
ATTRIBUTE = re.compile(r"(?:元々の|原始)?(BP|必要エナジー|能源需求|消費AP|消耗AP)(?:が|為)?"
                       r"(\d+)(以上|以下)?(?:の|的|で|且)?")
PROPERTIES = {
    "特徴を持たない": lambda c: c["detail"]["attribute"] == "-",
    "特徴を持たず": lambda c: c["detail"]["attribute"] == "-",
    "不具備特徵的": lambda c: c["detail"]["attribute"] == "-",
    "【レイド】を持ち": lambda c: bool(c["raid"]),
    "【レイド】を持つ": lambda c: bool(c["raid"]),
    "【レイド】を持たない": lambda c: not c["raid"],
    "持有【突襲】的": lambda c: bool(c["raid"]),
    "【トリガー】を持たない": lambda c: not c["index"]["triggerType"],
    "不持有【觸發】的": lambda c: not c["index"]["triggerType"],
    "擁有【獲得觸發】的": lambda c: c["index"]["triggerType"] == "GET",
    "不具有【最終觸發】的": lambda c: c["index"]["triggerType"] != "FINAL",
}


class Rule(NamedTuple):
    draw: int
    cap: int
    mode: str
    hits: set
    groups: list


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


def resolve(term, pool, refs, cards):
    """Narrow a single target from the original catalogue and exact references."""
    found = set(pool)
    while term:
        if term in KINDS:
            kind = KINDS[term]
            return {k for k in found if not kind or cards[k]["type"] == kind}
        prop = next((word for word in PROPERTIES if term.startswith(word)), None)
        if prop:
            found = {k for k in found if PROPERTIES[prop](cards[k])}
            term = term[len(prop):]
            continue
        m = ATTRIBUTE.match(term)
        if m:
            name, value, relation = m.groups()
            field = {"BP": "bp", "消費AP": "ap", "消耗AP": "ap"}.get(name, "cost")
            n = int(value)
            for code in tuple(found):
                x = cards[code]["index"][field]
                if not {None: x == n, "以上": x >= n, "以下": x <= n}[relation]:
                    found.remove(code)
        elif (m := re.match(r"([赤青緑黄紫紅藍綠黃])(以外の|の|色的?)", term)):
            found = {k for k in found if (cards[k]["index"]["color"] == COLORS[m[1]]) != (m[2] == "以外の")}
        elif (m := re.match(r"(?:〈(@\d+)〉以外の|(?:擁有)?「(@\d+)」特徵以外的|"
                            r"特徴に「(@\d+)」を持たない|不具備［特徵：(@\d+)］的)", term)):
            found -= refs[next(x for x in m.groups() if x)]
        elif (m := re.match(r"(?:特徴に|カード名に|卡片名稱包?含有?)「(@\d+)」(?:を持つ|を含む|的)", term)):
            found &= refs[m[1]]
        elif (m := re.match(r"(?:擁有)?(?:〈(@\d+)〉|［特[徴徵]：(@\d+)］)的?", term)):
            found &= refs[m[1] or m[2]]
        else:
            raise ValueError("无法独立解释目标 " + term)
        term = term[m.end():]
    return found


def alternatives(expr, pool, refs, cards):
    # A prefix outside brackets applies to every item inside them.
    while (m := re.search(r"〔([^〔〕]+)〕|『([^『』]+)』|「([^「」]+[か或][^「」]+)」", expr)):
        key = "@" + str(len(refs) + 10000)
        refs[key] = alternatives(next(x for x in m.groups() if x), pool, refs, cards)
        expr = expr[:m.start()] + "〈" + key + "〉" + expr[m.end():]
    # A list of substring references shares the following card type.
    while (m := re.search(r"「@\d+」(?:[か或]「@\d+」)+", expr)):
        key = "@" + str(len(refs) + 10000)
        refs[key] = set().union(*(refs[k] for k in re.findall(r"@\d+", m[0])))
        expr = expr[:m.start()] + "「" + key + "」" + expr[m.end():]
    terms = re.split(r"[か或、]", expr.strip("、，").replace("，或", "或"))
    require(all(terms), "目标子句为空")
    return set().union(*(resolve(term, pool, refs, cards) for term in terms))


def compile_rule(card, clause, pool, cards):
    text = card["detail"]["effect"]
    found = [m for regex in CLAUSES for m in regex.finditer(text) if m[0] == clause]
    require(len(found) == 1, card["id"] + " 缺少唯一对应原句 " + clause)
    m = found[0]
    fields = m.groupdict()
    draw = int(fields["look"] or fields["alt"])
    cap = int(fields.get("cap", 1))
    expr = fields.get("target") or "卡片"
    refs = {}
    if fields.get("target"):
        lo, hi = m.span("target")
        # Mask labels before splitting. か, と, 或 and 與 can be part of a name.
        for r in sorted(card["references"], key=lambda r: -r["start"]):
            i, j = r["start"], r["end"]
            if r["section"] != "effect" or not (lo <= i < j <= hi):
                continue
            require(text[i:j] == r["label"], card["id"] + " 引用位置错误")
            token = "@" + str(i)
            expr = expr[:i-lo] + token + expr[j-lo:]
            refs[token] = set(r["targets"]) | ({card["id"]} if r["sameNumber"] else set())
    groups = []
    if fields.get("each"):
        parts = re.split(r"[と、與和]", expr)
        require(cap == 1 and len(parts) > 1, card["id"] + " 分组取得数量错误")
        groups = [alternatives(s, pool, refs, cards) for s in parts]
        mode, cap, hits = "各取一张", len(groups), set().union(*groups)
    else:
        plain = re.sub(r"、?異なるカード名の|不同卡片名稱的|，卡片名稱各不相同且", "", expr)
        mode = "普通" if plain == expr else "不同卡名"
        hits = alternatives(plain, pool, refs, cards)
    require(1 <= cap <= draw <= 25, card["id"] + " 检索范围错误")
    return Rule(draw, cap, mode, hits, groups)


def check_scope(row, rule, included, column):
    code = row.get("发动卡号") or row["卡号"]
    require((int(row["查看张数"]), int(row["最多取得"])) == (rule.draw, rule.cap),
            code + " 查看张数或取得上限不符")
    ids = row[column].split()
    require(len(set(ids)) == len(ids), code + " 重复目标卡号")
    delta = (rule.hits & included) ^ set(ids)
    require(not delta, code + " 目标差异 " + str(sorted(delta)[:4]))
    require(row.get("检索模式", "普通") == rule.mode, code + " 检索模式不符")
    groups = json.loads(row.get("分组卡号", "[]"))
    require(isinstance(groups, list) and len(groups) == len(rule.groups), code + " 分组数不符")
    for supplied, expected in zip(groups, rule.groups):
        require(isinstance(supplied, list) and len(set(supplied)) == len(supplied)
                and set(supplied) == expected & included, code + " 分组卡号错误")


def printed(p):
    percent = f"{100 * float(p):.2f}%"
    if percent == "100.00%" and p < 1:
        percent = ">99.99%"
    if percent == "0.00%" and p > 0:
        percent = "<0.01%"
    return percent, f"{p.numerator} / {p.denominator}"


def chance(size, hits, draw, minimum):
    # Compute the complement, independently from the TypeScript sum.
    total = comb(size, draw)
    misses = sum(comb(hits, k) * comb(size-hits, draw-k) for k in range(minimum))
    return printed(Fraction(total-misses, total))


def all_groups(stock, draw, groups):
    # Enumerate physical draw counts by membership mask. Hall's criterion:
    # every subset of requested groups must see at least that many cards.
    masks = Counter()
    for code, qty in stock.items():
        masks[sum(1 << i for i, group in enumerate(groups) if code in group)] += qty
    tests = range(1, 1 << len(groups))
    classes = list(masks.items())

    def count(i, left, counts):
        if not left:
            return int(all(sum(q for k, q in counts if k & s) >= s.bit_count() for s in tests))
        if i == len(classes):
            return 0
        mask, qty = classes[i]
        return sum(comb(qty, q) * count(i+1, left-q, counts + [(mask, q)])
                   for q in range(min(left, qty)+1))

    return printed(Fraction(count(0, draw, []), comb(sum(stock.values()), draw)))


def distinct_names(stock, draw, hits, cap, names):
    # Each distinct original name contributes zero or one successful name.
    by_name = Counter()
    for code in stock.keys() & hits:
        by_name[names[code]] += stock[code]
    size = sum(stock.values())
    miss = size - sum(by_name.values())
    ways = {(n, 0): comb(miss, n) for n in range(min(draw, miss)+1)}
    for qty in by_name.values():
        expanded = Counter()
        for (n, unique), count in ways.items():
            for k in range(min(draw-n, qty)+1):
                expanded[n+k, unique+(k > 0)] += count * comb(qty, k)
        ways = expanded
    favorable = sum(count for (n, unique), count in ways.items() if n == draw and unique >= cap)
    return printed(Fraction(favorable, comb(size, draw)))


def project(code, deck, rule, names):
    require(deck.get(code, 0) > 0, "发动卡不在方案中")
    stock = dict(deck)
    stock[code] -= 1
    size = sum(stock.values())
    hits = sum(stock[k] for k in stock.keys() & rule.hits)
    one = chance(size, hits, rule.draw, 1)
    if rule.groups:
        full = all_groups(stock, rule.draw, rule.groups)
    elif rule.mode == "不同卡名":
        full = distinct_names(stock, rule.draw, rule.hits, rule.cap, names)
    else:
        full = chance(size, hits, rule.draw, rule.cap)
    return hits, one, full


def verify(row, deck, rule, names, variant=False):
    code = row["发动卡号"]
    require(sum(deck.values()) - 1 == int(row["剩余张数"]) >= rule.draw, "抽取范围错误")
    if not variant:
        check_scope(row, rule, deck.keys(), "匹配卡号")
    hits, one, full = project(code, deck, rule, names)
    require(hits == int(row["补强后目标张数" if variant else "可命中张数"]), "可命中张数错误")
    require((row["至少一张"], row["命中分数"]) == one, "至少一张和分数应为 " + "  ".join(one))
    require((row["取满概率"], row["取满分数"]) == full, "取满概率和分数应为 " + "  ".join(full))


def verify_swap(row, deck, rule, names):
    remove, add = row["减一张"], row["加一张"]
    if not remove:
        require(not (add or row["调整后命中"] or row["调整后取满"]), "换牌建议不完整")
        return 0
    code = row["发动卡号"]
    require(add in rule.hits and remove not in rule.hits and code not in (add, remove), "换牌目标错误")
    require(deck.get(remove, 0) > 1, "换牌后原卡号丢失")
    new = dict(deck)
    new[remove] -= 1
    new[add] = new.get(add, 0) + 1
    hits, one, full = project(code, new, rule, names)
    require(hits == int(row["可命中张数"])+1, "换牌后目标张数不符")
    require((row["调整后命中"], row["调整后取满"]) == (one[0], full[0]), "换牌后概率不符")
    return 1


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
    index = Path(__file__).resolve().parents[1] / "public/data/cards.json"
    names = {r[0]: r[2] or r[1] for r in json.loads(index.read_text(encoding="utf-8"))}
    require(cards.keys() <= names.keys(), "原始卡名索引缺失")
    rules = {}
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
        require(row['作品编号'] == card['work'] and row['原文链接'] == card['detail']['url'],
                code + ' 作品或原文来源不符')
        checked.add(code)
        if row['判定'] == '分列':
            require(row['检索句或分列理由'] and not row['同作品匹配卡号'], code + ' 分列理由缺失')
            require(not (row['查看张数'] or row['最多取得'] or row.get('检索模式'))
                    and json.loads(row.get('分组卡号', '[]')) == [], code + ' 分列卡不应计入目标')
            continue
        require(row['判定'] == '固定条件', code + ' 判定类型未知')
        clause = row['检索句或分列理由']
        rule = compile_rule(card, clause, pool[card['work']], cards)
        require(rule.hits, code + ' 同作品范围内缺少目标')
        check_scope(row, rule, pool[card['work']], '同作品匹配卡号')
        rules[code] = rule
        fixed.add(code)
    require(checked == possible, '存在缺失的候选卡')
    modes = Counter(r.mode for r in rules.values())
    print(f'逐卡核对 {len(checked)} 种候选卡，已独立重建 {len(fixed)} 种固定检索的同作品目标。'
          f'普通 {modes["普通"]} 种，各取一张 {modes["各取一张"]} 种，不同卡名 {modes["不同卡名"]} 种。')
    raw = {}
    seen = set()
    swaps = 0
    for row in rows(directory, "检索命中率.csv"):
        pair = row["构筑编号"], row["发动卡号"]
        try:
            require(pair not in seen, "重复行")
            verify(row, plans[pair[0]], rules[pair[1]], names)
            swaps += verify_swap(row, plans[pair[0]], rules[pair[1]], names)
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
        stranded = {key for key, row in raw.items() if row['可命中张数'] == '0' or
                    (row.get('检索模式') == '各取一张' and row['取满分数'] == '0 / 1')}
        require(set(variants) == {key[0] for key in stranded}, '补强版清单与原方案不一致')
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
            require(pair in stranded and pair not in confirmed, '错误的补强条目')
            require(row['原可命中张数'] == raw[pair]['可命中张数'], '原可命中张数不符')
            if rules[code].groups:
                require(row['取满分数'] != '0 / 1', '分组补强后仍无法取满')
            confirmed.add(pair)
            d = variants[name]
            require(sum(d.values()) == 50 and all(d.get(k, 0)>0 for k in plans[name]), '张数或原卡号不符')
            changes = Counter(plans[name])
            for step in row['替换明细'].split('，'):
                remove, add = step.split(' → ')
                require(changes[remove] > 1 and cards[remove]['work'] == cards[add]['work'] and
                        cards[remove]['index']['color'] == cards[add]['index']['color'], '替换对象不合要求')
                changes[remove] -= 1
                changes[add] += 1
            require(dict(changes) == d, '替换明细无法还原补强版')
            require(int(row['现零费产能']) >= int(row['原零费产能']), '零费产能降低')
            require(d == {s.split(' × ')[0]: int(s.split(' × ')[1]) for s in row['补强版主卡号与张数'].split('  ')}, '补强清单与存档不一致')
            seed = int(row['起始种子'])
            scores = [duels[name, s, seat] for s in range(seed, seed+4) for seat in range(2)]
            require([sum(n>0 for n in scores), scores.count(0), sum(n<0 for n in scores)] ==
                    [int(row[k]) for k in ['补强版练习胜', '平', '负']], '胜平负错误')
            for other in fixed & d.keys():
                hits, _, full = project(other, d, rules[other], names)
                before = raw.get((name, other), {})
                require(hits >= max(int(before.get('可命中张数', 0)), 1), '检索目标变少 ' + other)
                previous = Fraction(before.get('取满分数', '0').replace(' ', ''))
                require(Fraction(full[1].replace(' ', '')) >= previous, '检索取满概率降低 ' + other)
                if before:
                    require(plans[name][other] == d[other], '补强调整了原检索卡张数')
                if other == code:
                    verify({**raw[pair], **row}, d, rules[code], names, variant=True)
        require(confirmed == stranded, '有检索补强未覆盖')
        print(f'独立核验补强版 {len(variants)} 套、{len(confirmed)} 条调整后概率及 {len(duels)} 局对照。')
    print(f"独立核验通过　{len(plans)} 套方案，{len(sources)} 种发动卡，{len(seen)} 行检索。"
          f"逐行核对卡文数字、剩余张数、命中张数、两组分数及百分比，重建所有目标集合及 {swaps} 条单换建议。")


if __name__ == "__main__":
    main()
