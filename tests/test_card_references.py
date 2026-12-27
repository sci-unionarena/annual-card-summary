"""Run python3 -B -m unittest discover -s tests -p test_card_references.py."""
from copy import deepcopy
import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from scripts.card_references import build_references


def card(number, zh, jp, *traits, category="角色", alias=""):
    return [number, zh, jp, category, "蓝", 1, 1, 2000, 1, "", list(traits), [],
            [["UA00BT/"+number,"C",1]], alias]


SOURCE = "Z00-1-001"
ROWS = [
    card(SOURCE, "风鸟", "風鳥", "飞行"),
    card("Z00-1-002", "风鸟", "風 鳥", "飞行"),
    card("Z00-1-003", "风鸟（晴天）", "風鳥（晴天）", "飞行"),
    card("Z00-1-004", "晴空", "晴れ空", "飞行员", category="事件"),
    card("Z00-1-005", "雨雾", "霧雨", "天气", category="场地"),
    card("Z00-1-006", "海陆", "陸海", "天气"),
    card("Z00-1-007", "海陆", "海陸", "天气"),
    card("Z00-1-008", "蓝·红", "青・赤", alias="風鳥 风鸟"),
    card("Z00-1-009", "风鸟", "風鳥", "飞行", category="AP"),
    card("Z00-2-001", "风鸟", "風鳥", "飞行"),
    card("Z01-1-001", "风鸟", "風鳥", "飞行"),
]


def extract(text, trigger="-", **kwargs):
    data = {SOURCE: dict(effect=text, trigger=trigger, **kwargs)}
    return build_references(ROWS, data).get(SOURCE, [])


class TestCardReferences(unittest.TestCase):
    def test_variant_characters_are_local_to_tc_and_keep_literal_mentions(self):
        raw = "選擇〈轟雷刃〉或〈切換記憶體〉。"
        rows = [card("Z00-1-001", "测试", "テスト"), card("Z00-1-002", "轰雷刃", "雷"),
                card("Z00-1-003", "切换记忆体", "メモリ")]
        refs = build_references(rows, {SOURCE: dict(effect=raw, url="/tc/")})[SOURCE]
        self.assertEqual([r["targets"] for r in refs], [["Z00-1-002"], ["Z00-1-003"]])
        self.assertEqual([raw[r["start"]:r["end"]] for r in refs], ["轟雷刃", "切換記憶體"])
        jp = build_references(rows, {SOURCE: dict(effect=raw, url="/jp/")})[SOURCE]
        self.assertTrue(all(not ref["targets"] for ref in jp))

    def test_trait_translation_does_not_leak_to_names_or_other_titles(self):
        for series, label, local in [("AOT", "無垢的巨人", "无垢巨人"), ("KMR", "重新想像", "重新构想")]:
            for title in [series, "Z00"]:
                source, target = title + "-1-001", title + "-1-002"
                rows = [card(source, "测试", "テスト"), card(target, local, "対象", local)]
                refs = build_references(rows, {source: dict(effect=f"［特徵：{label}］或〈{label}〉", url="/tc/")})[source]
                self.assertEqual(refs[0]["targets"], [target] if title == series else [])
                self.assertEqual(refs[1]["targets"], [])

    def test_original_spans_and_separate_repeated_occurrences(self):
        effect = "🙂若自己場上有〈 風 鳥 〉，選擇對手的〈風鳥〉。"
        trigger = "［顏色］自己場外［特徵：飛行］或〈晴空〉"
        result = extract(effect, trigger)
        self.assertEqual([r["label"] for r in result], ["風 鳥","風鳥","飛行","晴空"])
        self.assertEqual([r["section"] for r in result], ["effect","effect","trigger","trigger"])
        for r in result:
            text = effect if r["section"]=="effect" else trigger
            self.assertEqual(text[r["start"]:r["end"]], r["label"])
        self.assertEqual(result[0]["side"], "self")
        self.assertEqual(result[1]["side"], "opponent")
        self.assertIn("opponent", result[1]["risks"])
        self.assertEqual(result[2]["targets"], ["Z00-1-002","Z00-1-003","Z00-2-001"])
        self.assertEqual(result[3]["targets"], ["Z00-1-004"])

    def test_names_do_not_match_aliases_ap_substrings_or_different_works(self):
        name, field = extract("自己場上的〈風鳥〉與〈雨霧〉")
        self.assertEqual(name["targets"], ["Z00-1-002","Z00-2-001"])
        self.assertTrue(name["sameNumber"])
        self.assertEqual(field["targets"], ["Z00-1-005"])
        self.assertFalse(field["sameNumber"])
        self.assertEqual(extract("【卡名：藍‧紅】")[0]["targets"], ["Z00-1-008"])

    def test_japanese_contains_alternatives_and_reverse_grammar(self):
        for text in [
            "自分の場にカード名に「風鳥」か「晴れ」を含むカードがある。",
            "自分の場に「風鳥」または「晴れ」をカード名に含むカードがある。",
        ]:
            with self.subTest(text=text):
                a,b = extract(text)
                self.assertEqual((a["mode"],b["mode"]),("contains","contains"))
                self.assertEqual(a["targets"],["Z00-1-002","Z00-1-003","Z00-2-001"])
                self.assertEqual(b["targets"],["Z00-1-004"])
                self.assertTrue(a["sameNumber"])

    def test_chinese_contains_and_exact_names_are_not_conflated(self):
        a,b,c = extract("卡片名稱包含「風鳥」或「晴」的角色卡。〈風鳥〉")
        self.assertEqual([a["mode"],b["mode"],c["mode"]],["contains","contains","name"])
        self.assertIn("Z00-1-003",a["targets"])
        self.assertIn("Z00-1-004",b["targets"])
        self.assertNotIn("Z00-1-003",c["targets"])
        item = extract("卡名不包含〈風鳥〉的卡片")[0]
        self.assertEqual(item["mode"], "contains")
        self.assertTrue(item["excluded"])

    def test_negative_or_excluded_mentions_are_kept_and_flagged(self):
        for text in ["自分の〈風鳥〉以外のキャラ","〈風鳥〉を除く","除了〈風鳥〉之外",
                     "我方不具備［特徵：飛行］的卡片","不具備「飛行」以外的特徵",
                     "特徴に「飛行」を持たないキャラ","自己場上「飛行」特徵以外的卡片"]:
            with self.subTest(text=text):
                r = extract(text)[0]
                self.assertTrue(r["excluded"])
                self.assertIn("excluded",r["risks"])
                self.assertIn("Z00-1-002",r["targets"])
        a,b = extract("〈風鳥〉か〈晴れ空〉以外の相手のキャラ")
        self.assertTrue(a["excluded"] and b["excluded"])
        self.assertEqual((a["side"],b["side"]),("opponent","opponent"))
        self.assertIn("negative",extract("若自己場上沒有〈風鳥〉")[0]["risks"])
        self.assertIn("negative",extract("自分の場に〈風鳥〉がない場合")[0]["risks"])
        self.assertFalse(extract("移除〈風鳥〉")[0]["excluded"])

    def test_neighboring_name_exclusion_does_not_exclude_trait(self):
        name, trait = extract("自分の場外から〈晴れ空〉以外の特徴に「飛行」を持つキャラを選ぶ。")
        self.assertEqual((name["mode"],trait["mode"]),("name","trait"))
        self.assertTrue(name["excluded"])
        self.assertFalse(trait["excluded"])
        self.assertEqual(trait["targets"],["Z00-1-002","Z00-1-003","Z00-2-001"])

    def test_side_is_local_and_turn_is_not_an_owner(self):
        s = "【相手のターン中】自分の場に〈風鳥〉がある場合、相手の〈晴れ空〉を選ぶ。〈霧雨〉"
        a,b,c = extract(s)
        self.assertEqual([a["side"],b["side"],c["side"]],["self","opponent","unknown"])
        self.assertFalse("opponent" in a["risks"])
        self.assertIn("opponent",b["risks"])
        both = extract("自分か相手の場の［特徴：飛行］")[0]
        self.assertEqual(both["side"],"both")
        self.assertIn("opponent",both["risks"])
        post = extract("特徴に「飛行」を持たない自分と相手のキャラ")[0]
        self.assertEqual(post["side"],"both")
        self.assertEqual(post["risks"],["excluded","opponent"])
        self.assertEqual(extract("【對方回合中】〈雨霧〉")[0]["side"],"unknown")
        self.assertEqual(extract("若自己有〈風鳥〉，使對方角色卡退場。")[0]["side"],"self")

    def test_static_name_assignment_is_not_a_new_alias_or_a_positive_relation(self):
        for text in ["這張卡片也視為〈晴空〉、〈雨霧〉。","這張卡片的卡片名稱變為〈雨霧〉。",
                     "このカードは〈晴れ空〉としても扱う。"]:
            with self.subTest(text=text):
                items = extract(text)
                self.assertTrue(items)
                for r in items:
                    self.assertTrue(r["static"])
                    self.assertIn("static",r["risks"])
                    self.assertFalse(r["sameNumber"])
                    self.assertNotIn("synergy",r)
        items = extract("這張卡片也視為〈晴空〉。 / 【突襲】〈晴空〉")
        self.assertEqual([r["static"] for r in items],[True,False])

    def test_trait_source_and_exact_membership(self):
        for text in ["［特徵：飛行］", "【特征：飞行】", "[特徴: 飛行]", "特徴に「飛行」を持つ"]:
            with self.subTest(text=text):
                r = extract(text)[0]
                self.assertEqual(r["mode"],"trait")
                self.assertEqual(r["targets"],["Z00-1-002","Z00-1-003","Z00-2-001"])
                self.assertNotIn("Z00-1-004",r["targets"])
        d = {SOURCE:{"effect":"自分の［特徴：天候］"}, "Z00-1-005":{"attribute":"自然／天候"}}
        self.assertEqual(build_references(ROWS,d)[SOURCE][0]["targets"],["Z00-1-005"])

    def test_no_guesses_for_ambiguous_or_missing_names(self):
        a,b = extract("自己場上有〈海陸〉或〈虛構〉")
        self.assertIn("ambiguous",a["risks"])
        self.assertEqual(a["targets"],[])
        self.assertIn("unmatched",b["risks"])
        self.assertEqual(b["targets"],[])
        self.assertEqual(extract("〈海陸〉", url="https://example.test/jp/cardlist/")[0]["targets"],
                         ["Z00-1-007"])

    def test_ordinary_quotes_icons_malformed_and_nested_text(self):
        self.assertEqual(extract("【登場時】「抽1張」或「BP+1000」。〈風鳥 【突襲】","[獲得]"),[])
        self.assertEqual(extract("【アタック時】「自分の〈風鳥〉を選ぶ。」")[0]["label"],"風鳥")
        self.assertEqual(extract("-","【顏色】若有〈風鳥〉")[0]["section"],"trigger")

    def test_no_mutation_and_bad_detail_identity(self):
        inp = {SOURCE: {"effect":"【突襲】〈風鳥〉"}}
        before = deepcopy((ROWS,inp))
        out = build_references(ROWS,inp)
        self.assertEqual(out,build_references(reversed(ROWS),inp))
        self.assertEqual(before,(ROWS,inp))
        self.assertEqual(out,json.loads(json.dumps(out)))
        self.assertEqual(extract("〈風鳥〉",id="bad"),[])
        self.assertEqual(extract("〈風鳥〉",printing="bad"),[])
        with self.assertRaises(ValueError):
            build_references(ROWS+[ROWS[0]],inp)

    def test_real_catalog_different_prints_work_and_events(self):
        rows = json.loads((ROOT/"public/data/cards.json").read_text(encoding="utf8"))
        out = build_references(rows,{
            "ARK-1-007":{"effect":"【レイド】〈ミーシャ〉/〈アレックス〉"},
            "ARK-2-039":{"effect":"卡片名稱變為〈不死黑蛇 塔露拉〉"},
            "CSM-1-051":{"effect":"〈作為交換…讓我看看你的夢想吧〉"},
        })
        self.assertEqual(len(out["ARK-1-007"]),2)
        self.assertTrue(out["ARK-2-039"][0]["static"])
        self.assertEqual(out["ARK-2-039"][0]["targets"],["ARK-2-044"])
        self.assertEqual(out["CSM-1-051"][0]["targets"],["CSM-1-076"])


if __name__ == "__main__":
    unittest.main()
