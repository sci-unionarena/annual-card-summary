"""Offline tests. Run python3 -B -m unittest discover -s tests -p test_raid_evidence.py."""
from copy import deepcopy
import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from scripts.raid_evidence import build_raid_index


def card(card_id, zh, jp, *, cost=1, color="红", kind="角色", raid=False, traits=(), aliases=""):
    return [card_id, zh, jp, kind, color, cost, 1, 1000, 1, "", list(traits),
            ["突袭"] if raid else [], [["UA00BT/"+card_id,"R",0]],aliases]


SOURCE = "EXM-1-001"
ROWS = [
    card(SOURCE,"风鸟","風鳥",cost=4,raid=True,traits=["飞行"]),
    card("EXM-1-002","风鸟","風 鳥",traits=["飞行"]),
    card("EXM-1-003","风鸟","風鳥",cost=6,color="绿"),
    card("EXM-1-004","风鸟（幼年）","風鳥（幼年）",traits=["飞行"]),
    card("EXM-1-005","风鸟","風鳥",kind="场地"),
    card("EXM-1-006","风鸟","風鳥",kind="事件"),
    card("EXM-1-007","纸鸢","カイト",traits=["飞行员"]),
    card("EXM-1-008","雨燕","ツバメ",aliases="风鸟 風鳥 纸鸢"),
    card("EXM-1-009","东·西","東・西"),
    card("EXM-1-010","蓝／红","青／赤"),
    card("EXM-1-011","A B","A B"),
    card("EXM-1-012","AB","AB"),
    card("EXM-1-013","海陆","陸海"),
    card("EXM-1-014","海陆","海陸"),
    card("DIF-1-001","风鸟","風鳥",traits=["飞行"]),
]
JP_END = "アクティブにし、フロントLに移動できる"
TC_END = "置為活動，並可移動至前線"


def parse(effect, **overrides):
    return build_raid_index(ROWS, {SOURCE:{"effect":effect,**overrides}})[SOURCE]


class RaidEvidenceTest(unittest.TestCase):
    def test_two_fragments_use_intersection_not_union(self):
        text="【レイド】カード名に「風」と「幼年」を含むキャラ "+JP_END
        self.assertEqual(parse(text)["targets"],["EXM-1-004"])
        self.assertFalse(parse(text.replace("幼年","海"))["targets"])

    def test_color_and_cost_always_apply_together(self):
        items=deepcopy(ROWS)
        for item in items:
            item[4]="黄"
        items[1][4],items[1][5]="紫",4
        items[2][4],items[2][5]="紫",5
        text="【突襲】能源需求4以下的紫色角色卡 "+TC_END+"，這張角色卡不會被對手的效果選擇。"
        result=build_raid_index(items,{SOURCE:{"effect":text}})[SOURCE]
        self.assertEqual(result["targets"],["EXM-1-002"])
        self.assertEqual(result["lowerTargets"],[])
        self.assertEqual(result["status"],"exact")
        self.assertEqual(parse(text.replace("色角色卡","色角色卡且非戰士"))["status"],"conditional")

    def test_immutable_additional_names_only(self):
        data = {
            SOURCE:{"effect":"【レイド】〈青葉〉"+JP_END},
            "EXM-1-002":{"effect":"このカードは〈青葉〉としても〈紅葉〉としても扱う。"},
            "EXM-1-003":{"effect":"このカードは〈青葉〉としても扱う。 / 【登場時】カードを1枚引く。"},
            "EXM-1-004":{"effect":"場外にある場合、このカードは〈青葉〉としても扱う。"},
        }
        result = build_raid_index(ROWS, data)[SOURCE]
        self.assertEqual(result["status"],"exact")
        self.assertEqual(result["targets"],["EXM-1-002","EXM-1-003"])
        self.assertEqual(result["groups"][0]["aliasTargets"],result["targets"])

    def test_chinese_name_contains_with_leading_verb(self):
        result = parse("【突襲】將卡片名稱包含「風鳥」的角色卡"+TC_END)
        self.assertEqual(result["status"],"exact")
        self.assertEqual(result["targets"],["EXM-1-002","EXM-1-003","EXM-1-004"])
        result = parse("【突襲】卡片名稱包含「風」與「鳥」的角色卡"+TC_END)
        self.assertEqual(result["status"],"conditional")
        self.assertFalse(result["targets"])

    def test_taiwanese_status_icon_is_not_a_second_base(self):
        result = parse("【突襲】〈風鳥〉"+TC_END+" / 【退場時】將【突襲】狀態的這張角色卡最下面的卡片放回手牌。")
        self.assertEqual(result["status"],"exact")
        self.assertEqual(result["labels"],["風鳥"])

    def test_normalized_exact_same_number_and_optional_cost_subset(self):
        result = parse("【レイド】〈風鳥〉"+JP_END, url="local#1")
        self.assertEqual(result["status"], "exact")
        self.assertEqual(result["labels"], ["風鳥"])
        self.assertEqual(result["targets"], ["EXM-1-002","EXM-1-003"])
        self.assertTrue(result["sameNumber"])
        self.assertEqual(result["lowerTargets"], ["EXM-1-002"])
        self.assertEqual(result["url"], "local#1")
        self.assertEqual(result["groups"][0]["targets"],result["targets"])

    def test_chinese_alternatives_with_spaces_and_duplicates(self):
        result = parse("【突襲】〈風 鳥〉／〈紙鳶〉／〈風 鳥〉"+TC_END)
        self.assertEqual(result["status"], "exact")
        self.assertEqual(result["targets"],["EXM-1-002","EXM-1-003","EXM-1-007"])
        self.assertEqual(result["labels"],["風 鳥","紙鳶"])
        self.assertTrue(result["sameNumber"])
        result = parse("【突襲】〈風鳥〉 ／ 〈東・西〉"+TC_END)
        self.assertEqual(result["status"],"exact")
        self.assertEqual(result["targets"],["EXM-1-002","EXM-1-003","EXM-1-009"])

    def test_script_uses_only_own_declaration_not_trigger_or_mention(self):
        data={r[0]:{"effect":"【退場時】自分の場外から【レイド】を持つキャラを選ぶ。",
                    "trigger":"【レイド】〈風鳥〉"} for r in ROWS}
        data["EXM-1-007"]["effect"]="【登場時】選擇沒有【突襲】的〈風鳥〉。"
        data["EXM-1-008"]["effect"]="自分の【レイド】を持つ〈カイト〉はこのキャラにレイドできる。"
        records=build_raid_index(ROWS,data)
        self.assertEqual(list(records), [SOURCE])
        self.assertEqual(records[SOURCE]["status"],"unresolved")
        self.assertFalse(records[SOURCE]["targets"])
        self.assertFalse(records[SOURCE]["sameNumber"])

    def test_keywords_can_be_missing_if_effect_is_explicit(self):
        items=deepcopy(ROWS)
        items[0][11]=[]
        items[1][9]="RAID"
        result=build_raid_index(items,{SOURCE:{"effect":"【レイド】〈カイト〉"}})
        self.assertEqual(list(result),[SOURCE])
        self.assertEqual(result[SOURCE]["targets"],["EXM-1-007"])

    def test_do_not_assume_substring_alias_or_reverse_translation(self):
        self.assertEqual(parse("【突襲】〈風〉")["status"],"unresolved")
        self.assertNotIn("EXM-1-008",parse("【突襲】〈風鳥〉")["targets"])
        self.assertEqual(parse("【レイド】〈カイト〉")["targets"],["EXM-1-007"])
        self.assertEqual(parse("【レイド】〈AB〉")["targets"],["EXM-1-012"])
        self.assertEqual(parse("【突襲】〈海陸〉")["reason"],"ambiguous_name")

    def test_name_contains_only_when_explicit(self):
        for effect in ["【突襲】卡片名稱包含「風鳥」的角色卡"+TC_END,
                       "【レイド】カード名に「風鳥」を含むキャラ"+JP_END,
                       "【レイド】「風鳥」をカード名に含むキャラ"]:
            with self.subTest(effect=effect):
                result=parse(effect)
                self.assertEqual(result["status"],"exact")
                self.assertEqual(result["groups"][0]["mode"],"contains")
                self.assertEqual(result["targets"],["EXM-1-002","EXM-1-003","EXM-1-004"])
                self.assertTrue(result["sameNumber"])

    def test_features_are_exact_membership_not_arbitrary_fragments(self):
        for effect in ["【突襲】［特徵：飛行］"+TC_END,"【突襲】擁有「飛行」特徵的角色卡"]:
            result=parse(effect)
            self.assertEqual(result["groups"][0]["mode"],"trait")
            self.assertEqual(result["targets"],["EXM-1-002","EXM-1-004"])
            self.assertTrue(result["sameNumber"])
        result=build_raid_index(ROWS,{
            SOURCE:{"effect":"【レイド】［特徴：撃墜隊］のキャラ"+JP_END},
            "EXM-1-007":{"attribute":"飛行隊／撃墜隊"},
            "EXM-1-008":{"attribute":"撃墜隊員"},
        })[SOURCE]
        self.assertEqual(result["targets"],["EXM-1-007"])

    def test_space_delimited_attributes_must_match_declared_tag_count(self):
        items = deepcopy(ROWS)
        items[6][10] = ["一","二"]
        details = {
            SOURCE: {"effect":"【突襲】［特徵：飛行隊］"},
            "EXM-1-007": {"attribute":"飛行隊 支援"},
            "EXM-1-008": {"attribute":"飛行隊 司令"},
        }
        self.assertEqual(build_raid_index(items, details)[SOURCE]["targets"], ["EXM-1-007"])
        details[SOURCE]["effect"] = "【突襲】［特徵：飛行隊支援］"
        self.assertEqual(build_raid_index(items, details)[SOURCE]["targets"], [])

    def test_partial_and_conditional_never_invent_targets(self):
        partial=parse("【レイド】〈カイト〉/〈not-in-pool〉")
        self.assertEqual(partial["status"],"partial")
        self.assertEqual(partial["targets"],["EXM-1-007"])
        self.assertEqual(partial["groups"][1]["targets"],[])
        for text in [
            "若自己場外有10張牌，獲得【突襲】〈風鳥〉",
            "【レイド】〈風鳥〉以外のキャラ",
            "【レイド】〈風鳥〉/BP4000以下のキャラ",
            "【突襲】〈風鳥〉及〈東・西〉",
            "【突襲】〈風鳥〉且需為黃色",
            "【突襲】〈風鳥〉 / 【突襲】〈東・西〉",
            "【レイド】〈風鳥〉/〈カイト",
        ]:
            with self.subTest(text=text):
                result=parse(text)
                self.assertEqual(result["status"],"conditional")
                self.assertFalse(result["targets"])
                self.assertFalse(result["sameNumber"])

    def test_multiple_quoted_names_or_slash_inside_one_name(self):
        result=parse("【レイド】〈青／赤〉または〈ツバメ〉")
        self.assertEqual(result["targets"],["EXM-1-008","EXM-1-010"])
        self.assertEqual(result["labels"],["青／赤","ツバメ"])

    def test_annotations_do_not_contaminate_selector(self):
        for s in [
            "選擇〈東・西〉。 / 【突襲】〈風鳥〉"+TC_END+" / 【登場時】〈東・西〉",
            "〈東・西〉。\n【突襲】〈風鳥〉"+TC_END+" / 〈東・西〉也可攻擊。",
            "【突襲】〈風鳥〉"+TC_END+" / 不持有【突襲】的〈東・西〉",
        ]:
            with self.subTest(s=s):
                self.assertEqual(parse(s)["labels"],["風鳥"])

    def test_missing_or_mismatched_details_and_repeatable_output(self):
        self.assertEqual(build_raid_index(ROWS,{})[SOURCE]["status"],"unresolved")
        self.assertFalse(parse("【突襲】〈風鳥〉",id="wrong")["targets"])
        self.assertFalse(parse("【突襲】〈風鳥〉",printing="wrong")["targets"])
        data={SOURCE:{"effect":"【突襲】〈風鳥〉"}}
        copy=deepcopy((ROWS,data))
        out=build_raid_index(ROWS,data)
        self.assertEqual(out,build_raid_index(reversed(ROWS),data))
        self.assertEqual(copy,(ROWS,data))
        self.assertEqual(json.loads(json.dumps(out)),out)
        with self.assertRaises(ValueError):
            build_raid_index(ROWS+[ROWS[0]],data)

    def test_actual_catalog_labels_and_multiple_prints(self):
        rows=json.loads((ROOT/"public/data/cards.json").read_text(encoding="utf-8"))
        selected={"ARK-1-007":{"effect":"【レイド】〈ミーシャ〉/〈アレックス〉"+JP_END},
                  "ARK-2-042":{"effect":"【突襲】〈鬥士 塔露拉〉／〈不死黑蛇 塔露拉〉"+TC_END},
                  "ARK-1-003":{"effect":"【退場時】自分の場外から【レイド】を持つキャラを選ぶ。"}}
        out=build_raid_index(rows,selected)
        self.assertEqual(out["ARK-1-007"]["targets"],["ARK-1-001","ARK-1-002","ARK-1-003","ARK-1-093","ARK-2-001"])
        self.assertEqual(out["ARK-2-042"]["targets"],["ARK-2-039","ARK-2-040","ARK-2-041","ARK-2-044"])
        self.assertTrue(out["ARK-2-042"]["sameNumber"])
        self.assertNotIn("ARK-1-003",out)

    def test_same_number_only_still_counts_as_a_verified_name(self):
        result=build_raid_index(ROWS[:1],{SOURCE:{"effect":"【突襲】〈風鳥〉"}})[SOURCE]
        self.assertEqual(result["status"],"exact")
        self.assertTrue(result["sameNumber"])
        self.assertEqual(result["targets"],[])
        self.assertTrue(result["groups"][0]["sameNumber"])


if __name__=="__main__":
    unittest.main()

