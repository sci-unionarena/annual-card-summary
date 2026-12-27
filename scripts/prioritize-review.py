"""Link a verified text batch to per-deck samples, without treating usage as strength."""
from collections import defaultdict
from pathlib import Path
import argparse
import csv
import hashlib
import json


def rows(path):
    with path.open(encoding="utf-8-sig", newline="") as f:
        yield from csv.DictReader(f)


def safe(value):
    if isinstance(value, str) and value.lstrip().startswith(("=", "+", "-", "@")):
        return "'" + value
    return value


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("library", type=Path, help="UA-card-text folder used by the studio build")
    parser.add_argument("report", type=Path, help="directory containing verify-studio.mjs output")
    args = parser.parse_args()
    library, out = args.library, args.report
    data = (library / "card-text.jsonl").read_bytes()
    audit = json.loads((library / "audit.json").read_text(encoding="utf-8"))
    if audit["missing"] or hashlib.sha256(data).hexdigest() != audit["sha256"]:
        raise ValueError("卡文批次校验失败")
    cards = {c["id"]: c for c in map(json.loads, data.decode("utf-8").splitlines())}
    review = {r["id"]: r["review"] for r in json.loads((library / "review.json").read_text(encoding="utf-8"))}
    if review != {k: c["review"] for k, c in cards.items() if c["review"]}:
        raise ValueError("待核清单与卡文不属于同一批次")
    works = {w[0]: w[1] for w in json.loads((Path(__file__).resolve().parents[1] / "public/data/works.json").read_text(encoding="utf-8"))}
    plans = {p["构筑编号"]: p["作品编号"] for p in rows(out / "方案与起手概率.csv")}
    per_card = defaultdict(dict)
    totals = defaultdict(int)
    for item in rows(out / "单卡对局样本.csv"):
        code, key = item["卡号"], item["构筑编号"]
        if code not in cards or plans.get(key) != cards[code]["work"] or key in per_card[code]:
            raise ValueError("单卡样本与构筑不一致或重复")
        per_card[code][key] = item
        totals[key] += int(item["投入"])
    if not plans or set(totals) != set(plans) or any(n != 50 for n in totals.values()):
        raise ValueError("单卡样本缺失或牌数异常")
    result = []
    for code, flags in review.items():
        card, group = cards[code], per_card.get(code, {})
        def total(field):
            return sum(int(x[field]) for x in group.values())
        def terms(part):
            return "、".join((card[part] or {}).get("actions", []))
        sensitive = bool("条件产能，基础为零" in flags or card["conflicts"] or (card["raid"] or {}).get("nameResolution") or card.get("energyComparison"))
        band = (0 if sensitive else 1) + (0 if group else 2)
        cause = ("入组且需核对字段或条件产能", "入组且待核语境", "未入组且需核对字段或条件产能", "未入组且待核语境")[band]
        examples = sorted(group, key=lambda k: (-int(group[k]["出场局数"]), k))
        row = [cause, works[card["work"]], code, card["name"], "、".join(flags),
               len(group), total("投入"), total("参赛次数"), total("上手局数"), total("出场局数"),
               total("持有未用局数"), total("曾可打仍未用局数"), "、".join(examples[:5]),
               terms("body"), terms("life"), card["detail"]["url"].replace("detail_iframe.php", "detail.php")]
        result.append(((band, -len(group), -total("出场局数"), code), row))
    with (out / "卡效复核顺序.csv").open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["排序依据", "作品", "卡号", "卡名", "待核提示", "入组套数", "合计投入", "参赛席次",
                         "上手局数", "出场局数", "持有未用局数", "曾可打仍未用局数", "示例构筑编号",
                         "正文动作标注", "触发动作标注", "官网详情"])
        for _, row in sorted(result):
            writer.writerow(map(safe, row))
    print("待复核", len(result), "按优先级分组", [sum(k[0] == i for k, _ in result) for i in range(4)])
    print("入组主卡", len(per_card), "种，涉及待复核", len(review.keys() & per_card.keys()), "种")


if __name__ == "__main__":
    main()
