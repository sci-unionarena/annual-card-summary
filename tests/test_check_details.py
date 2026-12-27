"""Local fixtures, independent of both the collector and the current cache."""

import io
import json
from contextlib import redirect_stdout
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from scripts.check_details import FIELDS, audit_details, main


def fixture(key="ABC-1-001", *, ap=False):
    code = ("UAPB/" if ap else "UA99BT/") + key
    url = "https://www.unionarena-tcg.com/jp/cardlist/detail_iframe.php?card_no=" + code
    if ap:
        return ([key, "行动点卡", "AP", "AP", "", 0, 0, 0, 0, "", [], [], [[code, "AP", 0]], ""],
                {"id": key, "url": url, "printing": code})
    return ([key, "例", "例", "角色", "绿", 0, 1, 4000, 2, "GET", ["友人"], [], [[code, "C", 1]], ""],
            dict(id=key, url=url, printing=code, category="キャラクター", attribute="友人",
                 effect="-", needEnergy="【緑-】", generatedEnergy="【緑緑+】", trigger="【ゲット】…",
                 bp="4000±", ap="1"))


def issues(row, detail):
    report = audit_details([row], {row[0]: detail})
    return {d["field"] for d in report["differences"]}


class DetailTests(unittest.TestCase):
    def test_valid_languages_base_stats_and_unicode(self):
        row, detail = fixture()
        for need, energy, tag, bp in [
            ("【緑-】", "【緑緑+】", "【ゲット】…", "4000±"),
            ("【綠０】", "【綠】【綠】", "[獲得] …", "4000-"),
            ("【绿－】", "【绿绿】", "［获得］", "４０００＋"),
        ]:
            with self.subTest(tag=tag):
                detail.update(needEnergy=need, generatedEnergy=energy, trigger=tag, bp=bp)
                self.assertFalse(issues(row, detail))

    def test_colors_and_costs(self):
        row, detail = fixture()
        for expected, symbols in zip("红蓝黄绿紫", ["红紅赤", "蓝藍青", "黄黃", "绿綠緑", "紫"]):
            row[4:6] = expected, 10
            for color in symbols:
                detail.update(needEnergy=f"【{color}10】", generatedEnergy=f"【{color}{color}】")
                self.assertFalse(issues(row, detail))
        row[4:6] = "黄", 100
        detail.update(needEnergy="【黃100】", generatedEnergy="【黃黃】")
        self.assertFalse(issues(row, detail))

    def test_category_and_multicolor(self):
        row, detail = fixture()
        row[3:11] = "事件", "全", 4, 2, 0, 0, "", []
        detail.update(attribute="-", needEnergy="【赤／青／黄／緑／紫4】", bp="-", ap="2",
                      generatedEnergy="-", trigger="-")
        for category in ["事件", "イベント"]:
            detail["category"] = category
            self.assertFalse(issues(row, detail))
        detail["needEnergy"] = "【赤／赤／黄／緑／紫4】"
        self.assertEqual(issues(row, detail), {"needEnergy"})
        row[3:6] = "场地", "蓝", 3
        detail.update(needEnergy="【藍3】")
        for category in ["場域", "场地", "フィールド"]:
            detail["category"] = category
            self.assertFalse(issues(row, detail))

    def test_trigger_tag_only(self):
        row, detail = fixture()
        for code, labels in [
            ("GET", "ゲット 獲得 获得"), ("RAID", "レイド 突襲 突袭"),
            ("DRAW", "ドロー 抽卡"), ("ACTIVE", "アクティブ 活動 活动"),
            ("SPECIAL", "スペシャル 特別 特别"), ("FINAL", "ファイナル 最終 最终"),
            ("COLOR", "カラー 顏色 颜色"),
        ]:
            row[9] = code
            for label in labels.split():
                detail["trigger"] = f"[{label}] 【ゲット】"
                self.assertFalse(issues(row, detail))
        row[9] = ""
        detail["trigger"] = "[未知]【ゲット】"
        self.assertEqual(issues(row, detail), {"trigger"})

    def test_errors_count_fields_and_unique_cards_separately(self):
        row, detail = fixture()
        detail.update(category="事件", needEnergy="【藍5】", ap="2", bp="500+", attribute="-",
                      generatedEnergy="【赤】", trigger="[活動] …")
        report = audit_details([row], {row[0]: detail})
        expected = {"category", "color", "needEnergy", "ap", "bp", "attribute",
                    "generatedEnergy", "generatedColor", "trigger"}
        self.assertEqual(set(report["byField"]), expected)
        self.assertEqual(len(report["differences"]), len(expected))
        self.assertEqual(report["main"]["mismatched"], 1)
        for d in report["differences"]:
            if d["field"].startswith("generated"):
                self.assertEqual(d["raw"], "【赤】")

    def test_standalone_plus_keeps_zero_printed_energy(self):
        row, detail = fixture()
        row[8] = 0
        for value in ("【+】", "[＋]"):
            self.assertFalse(issues(row, detail | {"generatedEnergy": value}))
        for value in ("【++】", "【+】【緑】", "【+】?", "+"):
            self.assertEqual(issues(row, detail | {"generatedEnergy": value}), {"generatedEnergy"})
        row[8] = 1
        self.assertEqual(issues(row, detail | {"generatedEnergy": "【+】"}), {"generatedEnergy"})

    def test_invalid_icons_and_partial_numeric_text(self):
        row, detail = fixture()
        for field, value in [("generatedEnergy", "【緑緑】?"), ("generatedEnergy", "【NO】"),
                             ("needEnergy", "【緑】"), ("needEnergy", "【緑-】2"),
                             ("bp", "4000+1000"), ("ap", "1/2"), ("trigger", "【ゲット")]:
            with self.subTest(value=value):
                self.assertEqual(issues(row, detail | {field: value}), {field})

    def test_missing_or_empty_main_fields(self):
        row, detail = fixture()
        for key in FIELDS:
            with self.subTest(key=key):
                missing = detail.copy()
                del missing[key]
                self.assertEqual(issues(row, missing), {key})
                for value in [" ", None, [], False, 0]:
                    self.assertEqual(issues(row, detail | {key: value}), {key})

    def test_ark_only_skips_absent_category(self):
        row, detail = fixture("ARK-1-010")
        del detail["category"]
        result = audit_details([row], {row[0]: detail})
        self.assertEqual(result["main"]["categorySkipped"], 1)
        self.assertEqual(result["main"]["matched"], 1)
        detail.update(category="", effect="")
        self.assertEqual(issues(row, detail), {"effect", "category"})

    def test_printing_must_match_url_and_index_including_variant(self):
        row, detail = fixture()
        detail["url"] = detail["url"].replace("/jp/", "/tc/")
        variant = detail["printing"] + "_p1"
        row[12].append([variant, "R", 1])
        self.assertEqual(issues(row, detail | {"printing": variant}), {"url.card_no"})
        detail.update(printing=variant, url=detail["url"].replace("BT/", "BT%2F") + "_p1")
        self.assertFalse(issues(row, detail))
        row[12].pop()
        self.assertEqual(issues(row, detail), {"printing"})
        row[12].append([variant, "R", 0])
        self.assertEqual(issues(row, detail), {"url.language"})
        for url in [detail["url"] + "&card_no=abc", "http://[broken", "", "https://example.com"]:
            self.assertEqual(issues(row, detail | {"url": url}), {"url"})
        self.assertIn("id", issues(row, detail | {"id": "another"}))

    def test_ap_metadata_and_per_work_missing_totals(self):
        row, detail = fixture()
        ap, meta = fixture("ABC-AP01", ap=True)
        absent, _ = fixture("XYZ-1-001")
        broken, _ = fixture("XYZ-1-002")
        report = audit_details([row, ap, absent, broken], {row[0]: detail, ap[0]: meta, broken[0]: None})
        self.assertEqual(report["missing"], [absent[0]])
        self.assertEqual(report["main"]["found"], 2)
        self.assertEqual(report["main"]["total"], 3)
        self.assertEqual(report["ap"]["matched"], 1)
        self.assertEqual(report["works"]["ABC"]["ap"]["total"], 1)
        self.assertEqual(report["works"]["XYZ"]["main"]["missing"], 1)
        self.assertEqual(report["works"]["XYZ"]["main"]["mismatched"], 1)
        self.assertFalse(issues(ap, meta | {"category": "アクションポイントカード"}))
        self.assertEqual(issues(ap, meta | {"category": "角色", "ap": ""}), {"category", "ap"})
        self.assertIn("printing", issues(ap, meta | {"printing": "bogus"}))
        with self.assertRaises(ValueError):
            audit_details([row, row], {})

    def test_cli_partial_snapshot_strict_mode_and_bad_json(self):
        row, detail = fixture()
        with tempfile.TemporaryDirectory() as tmp, redirect_stdout(io.StringIO()):
            base = Path(tmp)
            catalog = base / "cards.json"
            catalog.write_text(json.dumps([row]), encoding="utf-8")
            out = base / "audit.json"
            args = ["--cache", tmp, "--catalog", str(catalog), "--out", str(out)]
            self.assertEqual(main(args), 0)
            self.assertEqual(main(args + ["--require-complete"]), 1)
            cached = base / (row[0] + ".json")
            cached.write_text("{", encoding="utf-8")
            self.assertEqual(main(args), 1)
            self.assertEqual(json.loads(out.read_text())["byField"], {"detail": 1})
            cached.write_text(json.dumps(detail), encoding="utf-8")
            self.assertEqual(main(args + ["--require-complete"]), 0)


if __name__ == "__main__":
    unittest.main()
