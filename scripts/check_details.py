"""Compare cards.json with the local collect_details.py cache. No network or dependencies.

Each ID is checked against its exact indexed printing and detail URL. A dash
means absence on the card, never a missing cache field. The catalogue stores
base BP and base energy, so variable modifiers are parsed but not added.
Effect prose is checked for presence only. For traits we compare whether any
are present, since the catalogue contains translated, deduplicated names.
"""
from __future__ import annotations

import argparse
from collections import Counter
import json
import os
from pathlib import Path
import re
import unicodedata
from urllib.parse import parse_qsl, urlsplit


ROOT = Path(__file__).resolve().parents[1]
DEFAULT = ROOT.parent / "scratch" / "evidence"
FIELDS = ("category", "needEnergy", "ap", "bp", "generatedEnergy",
          "trigger", "effect", "attribute")
COLORS = str.maketrans("赤紅青藍黃緑綠", "红红蓝蓝黄绿绿")
TYPES = {
    "角色": "角色", "キャラクター": "角色",
    "事件": "事件", "イベント": "事件",
    "场地": "场地", "場地": "场地", "場域": "场地", "场域": "场地", "フィールド": "场地",
    "AP": "AP", "AP卡": "AP", "APカード": "AP", "アクションポイントカード": "AP",
    "行动点卡": "AP", "行動點卡": "AP",
}
TRIGGERS = {
    word: code for code, labels in {
        "GET": "ゲット 獲得 获得", "DRAW": "ドロー 抽卡",
        "COLOR": "カラー 顏色 顔色 颜色", "ACTIVE": "アクティブ 活動 活动",
        "RAID": "レイド 突襲 突袭", "FINAL": "ファイナル 最終 最终",
        "SPECIAL": "スペシャル 特別 特别",
    }.items() for word in [code, *labels.split()]
}


def normalize(value):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", value)).replace("−", "-")


def icons(value):
    text = normalize(value).translate(COLORS)
    tokens = re.findall(r"【[^【】]+】|\[[^\[\]]+\]", text)
    return [token[1:-1] for token in tokens] if "".join(tokens) == text else []


def need_energy(value):
    groups = icons(value)
    if not groups or len(groups) != 1:
        return None
    match = re.fullmatch(r"([红蓝黄绿紫全/]+)([0-9]{1,3}|-)", groups[0])
    if not match:
        return None
    color, cost = match.groups()
    if sorted(color.split("/")) == sorted("红蓝黄绿紫"):
        color = "全"
    if len(color) != 1 or color == "/":
        return None
    return color, (0 if cost == "-" else int(cost))


def generated_energy(value):
    if normalize(value) == "-":
        return "", 0
    groups = icons(value)
    if not groups:
        return None
    # A lone plus has no printed base color. It denotes a modifier,
    # not an unconditional unit, and must never be counted as one.
    if groups == ["+"]:
        return "", 0
    units = []
    for icon in groups:
        many = re.fullmatch(r"([红蓝黄绿紫全])([1-3])[+±-]?", icon)
        basic = re.fullmatch(r"([红蓝黄绿紫全]+)[+±-]?", icon)
        if many:
            units.extend(many[1] * int(many[2]))
        elif basic:
            units.extend(basic[1])
        else:
            return None
    return "".join(sorted(set(units))), len(units)


def trigger(value):
    text = normalize(value)
    if text == "-":
        return ""
    match = re.match(r"^(?:【([^【】]+)】|\[([^\[\]]+)\])", text)
    label = (match[1] or match[2]) if match else text
    return TRIGGERS.get(label.upper())


def detail_url(value):
    try:
        url = urlsplit(value)
        params = parse_qsl(url.query, keep_blank_values=True, strict_parsing=True)
    except ValueError:
        return None
    path = re.fullmatch(r"/(jp|tc|sc|cn)/cardlist/detail_iframe\.php", url.path)
    if (url.scheme != "https" or url.netloc != "www.unionarena-tcg.com"
            or not path or url.fragment or len(params) != 1 or params[0][0] != "card_no"):
        return None
    return path[1], params[0][1]


def counts():
    return dict(total=0, found=0, missing=0, matched=0, mismatched=0, categorySkipped=0)


def audit_details(rows, details):
    """Return a JSON-ready report. Mismatches count distinct IDs, differences count fields.

    Missing IDs are kept separate so partial local cache snapshots can be
    audited during collection. AP detail pages may omit gameplay fields.
    """
    report = {"main": counts(), "ap": counts(), "works": {}, "missing": [], "differences": []}
    languages = Counter()
    seen = set()
    for row in rows:
        key, kind = row[0], row[3]
        if key in seen:
            raise ValueError(f"duplicate catalogue ID: {key}")
        seen.add(key)
        work = key.split("-")[0]
        section = "ap" if kind == "AP" else "main"
        per_work = report["works"].setdefault(work, {"main": counts(), "ap": counts()})

        def inc(stat):
            report[section][stat] += 1
            per_work[section][stat] += 1

        def error(field, expected, actual, reason="mismatch"):
            # Keep reports concise even for malformed cached documents.
            if not isinstance(actual, (str, int, bool, type(None))):
                actual = type(actual).__name__
            if isinstance(actual, str) and len(actual) > 140:
                actual = actual[:140] + "…"
            issue = dict(id=key, field=field, expected=expected, actual=actual, reason=reason)
            if isinstance(detail, dict):
                source_key = {"generatedColor": "generatedEnergy", "color": "needEnergy"}.get(field, field)
                if source_key in ("needEnergy", "generatedEnergy", "bp"):
                    raw = detail.get(source_key)
                    if isinstance(raw, str):
                        issue["raw"] = raw[:80]
            report["differences"].append(issue)

        def compare(field, expected, actual):
            if actual != expected:
                error(field, expected, actual)

        inc("total")
        if key not in details:
            inc("missing")
            report["missing"].append(key)
            continue
        inc("found")
        detail = details[key]
        if not isinstance(detail, dict):
            error("detail", "object", detail, "invalid")
            inc("mismatched")
            continue
        start = len(report["differences"])
        # The filename supplies the key in legacy caches. Check embedded IDs too.
        compare("id", key, detail.get("id", key))
        prints = {p[0]: bool(p[2]) for p in row[12]}
        printing = detail.get("printing")
        if not isinstance(printing, str) or printing not in prints:
            error("printing", list(prints), printing)
        url = detail.get("url")
        source = detail_url(url) if isinstance(url, str) else None
        if not source:
            error("url", "official detail URL", url, "invalid")
        else:
            lang, code = source
            languages[lang] += 1
            compare("url.card_no", printing, code)
            if lang == "tc" and code in prints and not prints[code]:
                error("url.language", "jp", lang)

        values = {}
        for field in FIELDS:
            if field not in detail:
                # Original ARK pages were cached before category was extracted.
                if field == "category" and (work == "ARK" or section == "ap"):
                    inc("categorySkipped")
                    continue
                if section == "ap":
                    continue
            value = detail.get(field)
            if not isinstance(value, str) or not value.strip():
                empty = value is None or isinstance(value, str)
                error(field, "nonempty text", value, "empty" if empty else "invalid")
            else:
                values[field] = value

        if "category" in values:
            text = normalize(values["category"])
            compare("category", kind, TYPES.get(text, text))
        if "ap" in values:
            text = normalize(values["ap"])
            if section == "ap" and text == "-":
                text = "0"
            compare("ap", str(row[6]), text)
        if "bp" in values:
            text = normalize(values["bp"])
            base = re.fullmatch(r"([0-9]+)[+±-]?", text)
            actual = "0" if text == "-" else text
            compare("bp", str(row[7]), base[1] if base else actual)
        if "needEnergy" in values:
            value = values["needEnergy"]
            requirement = ("", 0) if section == "ap" and normalize(value) == "-" else need_energy(value)
            if requirement is None:
                error("needEnergy", "color and cost", value, "invalid")
            else:
                compare("color", row[4], requirement[0])
                compare("needEnergy", row[5], requirement[1])
        if "generatedEnergy" in values:
            value = values["generatedEnergy"]
            generated = generated_energy(value)
            if generated is None:
                error("generatedEnergy", "energy icons or -", value, "invalid")
            else:
                compare("generatedEnergy", row[8], generated[1])
                if generated[1]:
                    compare("generatedColor", row[4], generated[0])
        if "trigger" in values:
            value = values["trigger"]
            tag = trigger(value)
            if tag is None:
                error("trigger", row[9], value, "invalid")
            else:
                compare("trigger", row[9], tag)
        if "attribute" in values:
            compare("attribute", bool(row[10]), normalize(values["attribute"]) != "-")
        inc("matched" if start == len(report["differences"]) else "mismatched")
    report["languages"] = dict(sorted(languages.items()))
    report["byField"] = dict(sorted(Counter(d["field"] for d in report["differences"]).items()))
    return report


def read_cache(rows, path):
    details = {}
    for row in rows:
        key = row[0]
        if not re.fullmatch(r"[\w-]+", key):
            raise ValueError(f"invalid catalogue ID: {key}")
        try:
            details[key] = json.loads((path / (key + ".json")).read_text(encoding="utf-8"))
        except FileNotFoundError:
            continue
        except (OSError, ValueError):
            details[key] = None  # Present but malformed, never count as missing.
    return details


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--catalog", type=Path, default=ROOT / "public/data/cards.json")
    parser.add_argument("--cache", type=Path, default=Path(os.environ.get("UA_EVIDENCE", DEFAULT)))
    parser.add_argument("--works", nargs="+")
    parser.add_argument("--include-ap", action="store_true", help="also audit an independently supplied AP cache")
    parser.add_argument("--out", type=Path, help="save the full report as JSON")
    parser.add_argument("--require-complete", action="store_true")
    args = parser.parse_args(argv)
    if not args.cache.is_dir():
        parser.error(f"cache directory not found: {args.cache}")
    rows = json.loads(args.catalog.read_text(encoding="utf-8"))
    if not args.include_ap:
        rows = [r for r in rows if r[3] != "AP"]
    if args.works:
        rows = [r for r in rows if r[0].split("-")[0] in args.works]
    if not rows:
        parser.error("no catalogue rows selected")
    report = audit_details(rows, read_cache(rows, args.cache))
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(json.dumps({k: report[k] for k in ("main", "ap", "languages", "byField")}))
    else:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    return int(bool(report["differences"] or (args.require_complete and report["missing"])))


if __name__ == "__main__":
    raise SystemExit(main())
