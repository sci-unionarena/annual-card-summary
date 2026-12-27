"""Check the printed evidence against the packaged SQLite model and deck samples."""
from pathlib import Path
from collections import Counter, defaultdict
import argparse
import csv
import json
import hashlib
import sqlite3

from check_details import generated_energy, detail_url, normalize


def safe(value):
    return "'" + value if isinstance(value, str) and value != "-" and value.lstrip().startswith(("=", "-", "+", "@")) else value


def checked(library):
    data = (library / "card-text.jsonl").read_bytes()
    audit = json.loads((library / "audit.json").read_text(encoding="utf-8"))
    if hashlib.sha256(data).hexdigest() != audit["sha256"] or audit["missing"]:
        raise ValueError("卡文批次校验失败")
    records = {r["id"]: r for r in map(json.loads, data.decode().splitlines())}
    cross = json.loads((library / "print-check.json").read_text(encoding="utf-8"))["alternate_languages"]
    with sqlite3.connect((library / "cards.sqlite").resolve().as_uri()+"?mode=ro", uri=True) as db:
        sql = """SELECT c.code, c.energy, c.traits, json_extract(m.detail_json,'$.supply'),
                 json_extract(m.detail_json,'$.practice.skill'), t.detail_json
                 FROM current_cards c JOIN models m USING(revision,code)
                 JOIN official_text t USING(revision,code)"""
        for code, count, traits, raw, skill, source in db.execute(sql):
            row = records.pop(code)
            if json.loads(source) != row:
                raise ValueError("卡库版本不同 "+code)
            detail = row["detail"]
            compare = row.get("energyComparison")
            other = cross.get(code)
            if other and (other["id"] != code or other["printing"] != detail["printing"] or
                          detail_url(other["url"]) != ("jp",detail["printing"])):
                raise ValueError("印刷对照不匹配 "+code)
            jp = detail if row["language"] == "jp" else other
            tc = detail if row["language"] == "tc" else row.get("localAlternative")
            expected = generated_energy((jp or tc)["generatedEnergy"])
            supply = json.loads(raw)
            if not skill or expected != (supply["color"], supply["count"]) or count != expected[1]:
                raise ValueError("基础产能不一致 "+code)
            if count and expected[0] != row["index"]["color"]:
                raise ValueError("产能颜色仍有分歧 "+code)
            if compare and (not jp or not tc or compare["jp"] != jp["generatedEnergy"] or
                            compare["tc"] != tc["generatedEnergy"] or compare["url"] != jp["url"]):
                raise ValueError("产能对照缺失 "+code)
            if any(f["field"]=="attribute" for f in row["conflicts"]) and not traits:
                raise ValueError("详情特征未生效 "+code)
            yield row, jp, tc, supply, skill, traits
    if records:
        raise ValueError("SQLite 缺少卡号 "+str(next(iter(records))))


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("library", type=Path)
    p.add_argument("report", type=Path)
    args = p.parse_args()
    uses, plays = defaultdict(dict), Counter()
    with (args.report / "单卡对局样本.csv").open(encoding="utf-8-sig", newline="") as f:
        for x in csv.DictReader(f):
            code, plan = x["卡号"], x["构筑编号"]
            if plan in uses[code]:
                raise ValueError("重复样本 "+plan+" "+code)
            uses[code][plan] = x["练习技能"]
            plays[code] += int(x["出场局数"])
    rows, groups = [], Counter()
    total = variable = 0
    for card, jp, tc, supply, skill, traits in checked(args.library):
        total += 1
        code, detail, index = card["id"], card["detail"], card["index"]
        selected = uses.pop(code,{})
        if any(s != skill for s in selected.values()):
            raise ValueError("练习技能与出场快照不一致 "+code)
        variable += int(supply["variable"])
        named = (card["raid"] or {}).get("nameResolution")
        memo = supply["note"]
        if named:
            category, memo = "异体字待确认", named["review"]
        elif normalize(detail["generatedEnergy"]) in ("【+】", "[+]"):
            category = "仅有条件增量"
        elif card.get("energyComparison"):
            category = "跨语言采用日版"
        elif any(x["field"]=="attribute" for x in card["conflicts"]):
            category, memo = "特征补录", "按详情补录 "+traits
        elif card["conflicts"]:
            category = "详情产能覆盖索引"
        else:
            continue
        if not memo:
            raise ValueError("未说明处理依据 "+code)
        def val(r, k):
            return r[k] if r else ""
        def href(r):
            return val(r,"url").replace("detail_iframe.php","detail.php")
        groups[category, bool(selected)] += 1
        line = [code, card["series"], card["name"], card["type"], category,
                index["gen"], val(tc,"generatedEnergy"), val(jp,"generatedEnergy"),
                supply["count"], supply["color"], memo, skill, len(selected), plays[code],
                "、".join(sorted(selected)), href(tc), href(jp)]
        rows.append(((not selected, -len(selected), -plays[code], code), line))
    if uses:
        raise ValueError("样本存在未收录的卡号")
    with (args.report / "卡牌字段核对.csv").open("w",encoding="utf-8-sig",newline="") as f:
        out = csv.writer(f)
        out.writerow(["卡号","作品","卡名","类型","处理方式","原索引产能","繁中图标","日版图标",
                      "计算基础产能","产能颜色","取值依据","基础练习技能","入组套数","出场局数","构筑编号","繁中详情","日版详情"])
        for _, line in sorted(rows):
            out.writerow(map(safe,line))
    summary = [f"核对 {total} 种主卡的原始字段与卡库取值，其中 {variable} 种产能带可变标记。",
               "按同一印刷的详情图标计算基础产能。繁中与日文图标有分歧时沿用本地日版优先口径，未认定任何地区的官方勘误。",
               "图标列中空白表示没有该语种的对照记录，横线代表详情明确无基础产能。",
               "表内逐卡列出需要单独说明的字段。入组卡排在前面，同一张卡在不同构筑中的基础技能均与卡库一致。实战按单卡对局样本的实战动作列结算。"]
    for label in sorted({k[0] for k in groups}):
        a, b = groups[label, True], groups[label, False]
        summary.append(f"{label}　{a+b} 种，其中入组 {a} 种")
    message = "\n".join(summary)+"\n"
    (args.report/"卡牌字段核对.txt").write_text(message,encoding="utf-8-sig")
    print(message)


if __name__ == "__main__":
    main()
