"""Run with python3 -B -m unittest discover -s tests -p test_effect_facts.py."""
import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from scripts.effect_facts import extract_facts


def entries(facts, field, label=None):
    return [item for item in facts["evidence"]
            if item["field"] == field and (label is None or item["label"] == label)]


class TestEffectFacts(unittest.TestCase):
    def test_traditional_energy_and_mixed_language_life(self):
        a = extract_facts("此角色為活動狀態時，此角色的產生能量+【綠】。")
        self.assertIn("活动状态条件",a["conditions"])
        self.assertIn("增加产能",a["actions"])
        b = extract_facts("[最終] 若自己沒有生命卡時，將1張卡片放置在自分の生命區。")
        self.assertIn("放入生命区",b["actions"])

    def parse(self, text):
        result = extract_facts(text)
        self.assertEqual(json.loads(json.dumps(result)), result)
        starts = []
        for item in result["evidence"]:
            self.assertIn(item["label"], result[item["field"]])
            self.assertTrue(0 <= item["start"] < item["end"] <= len(text))
            self.assertTrue(text[item["start"]:item["end"]].strip())
            starts.append(item["start"])
        self.assertEqual(starts, sorted(starts))
        for field in ("timings", "actions", "costs", "zones", "limitations", "conditions", "keywords"):
            self.assertEqual(set(result[field]), {m["label"] for m in entries(result, field)})
            self.assertEqual(len(result[field]), len(set(result[field])))
        return result

    def test_empty_and_unsupported(self):
        empty = self.parse("")
        self.assertEqual(empty["evidence"], [])
        self.assertFalse(empty["review"])
        for value in ("-", " － ", "  ", "—"):
            self.assertEqual(self.parse(value), empty)
        self.assertTrue(self.parse("特殊なルールがある。")["review"])

    def test_reminders_and_headers(self):
        facts = self.parse(
            "【インパクト無効】（このキャラとバトルをしたキャラはこのバトル中、【インパクト】を失う）"
            " / 【退場時】カードを1枚引き、自分の手札を1枚場外に置く。")
        self.assertEqual(facts["keywords"], ["冲击无效"])
        self.assertEqual(facts["timings"], ["退场时"])
        self.assertEqual(facts["actions"], ["抽牌", "弃牌"])
        self.assertEqual(facts["costs"], [])
        for text in ("【衝擊（1）】（攻擊後戰勝時，造成對手玩家1傷害）",
                     "【雙重防禦】（這張角色卡在這個回合的第一次防禦時置為活動）",
                     "【階梯】（在自己的移動階段可以從前線移動至能源線）",
                     "【レイド】〈あ〉/〈い〉アクティブにし、フロントLに移動できる",
                     "【突襲】〈甲〉／〈乙〉置為活動，並可移動至前線"):
            facts = self.parse(text)
            self.assertTrue(facts["keywords"])
            self.assertFalse(facts["actions"], text)
            self.assertFalse(facts["timings"])

    def test_no_grant_or_new_timing_from_filter(self):
        text = "【退場時】自分の場外から【レイド】を持つキャラカードを1枚まで手札に加える。"
        facts = self.parse(text)
        self.assertEqual(facts["keywords"], [])
        self.assertEqual(facts["actions"], ["加入手牌"])
        self.assertTrue(entries(facts, "actions")[0]["optional"])
        facts = self.parse("【啟動主要】【支付1AP】【每回合1】發動這張角色卡的【登場時】效果。")
        self.assertEqual(facts["timings"], ["启动主要"])
        self.assertIn("发动登场效果", facts["actions"])
        self.assertIn("支付AP", facts["costs"])
        self.assertIn("每回合限一次", facts["limitations"])
        facts = self.parse("這張角色卡無法防禦擁有【衝擊】的角色卡。")
        self.assertFalse(facts["keywords"])
        self.assertIn("防御受限", facts["limitations"])
        facts = self.parse("【フロントLにある場合】自分の【退場時】が発動する際、"
                           "自分の手札を1枚場外に置いてもよい。そうした場合、その【退場時】は発動しない。")
        self.assertIn("发动受限", facts["limitations"])
        self.assertEqual(facts["costs"], ["弃牌"])
        self.assertFalse(facts["timings"])

    def test_negation(self):
        for text in (
            "相手はカードを1枚引けない。", "カードを1枚引くことはできない。",
            "このカードはフロントLに登場できず、フロントLに移動できない。",
            "自分のエナジーLのキャラは退場しない。",
            "このキャラはレストにならず、選ばれない。", "這張角色卡無法置為活動。",
            "對手不能抽1張卡片。", "無法發動這張角色卡的【登場時】。",
            "このキャラの【登場時】を発動できない。", "這張角色卡不會獲得【狙擊】。",
        ):
            facts = self.parse(text)
            self.assertFalse(facts["actions"], text)
            self.assertTrue(facts["limitations"] or facts["review"], text)

    def test_cost_and_outcome(self):
        for text in (
            "【起動メイン】【手札を1枚場外に置く】 【ターン1】相手のエナジーLのキャラを1枚選び、レストにする。",
            "【啟動主要】【將1張手牌放置在場外】【每回合1】選擇1張對手能源線的角色卡，轉為休息。",
        ):
            facts = self.parse(text)
            self.assertEqual(facts["actions"], ["转为休息"])
            self.assertEqual(facts["costs"], ["弃牌"])
            self.assertEqual(entries(facts, "actions")[0]["owner"], "对方")
            self.assertEqual(entries(facts, "costs")[0]["owner"], "己方")
        for text in (
            "自分の手札を1枚場外に置いてもよい。そうした場合、カードを2枚引く。",
            "可將1張自己的手牌放置在場外。若有執行此動作時，抽2張卡片。",
        ):
            facts = self.parse(text)
            self.assertEqual(facts["costs"], ["弃牌"])
            self.assertTrue(entries(facts, "costs")[0]["optional"])
            self.assertEqual(facts["actions"], ["抽牌"])
            self.assertEqual(facts["conditions"], ["执行前项后"])

    def test_owner_does_not_leak(self):
        text = ("【登場時】相手はカードを1枚引く。カードを2枚引く。"
                " / 【アタック時】相手の手札を1枚場外に置く。")
        facts = self.parse(text)
        self.assertEqual(facts["actions"], ["抽牌", "弃牌"])
        self.assertEqual([m["owner"] for m in entries(facts, "actions")], ["对方", "己方", "对方"])

    def test_conditions_are_not_moves(self):
        text = ("【防禦時】若這張角色卡為休息狀態時，選擇最多1張對手前線BP1500以上的角色卡，"
                "在這個回合中，BP-1000。")
        facts = self.parse(text)
        self.assertTrue(facts["conditions"])
        self.assertEqual(facts["actions"], ["BP下降"])
        self.assertEqual(entries(facts, "actions")[0]["owner"], "对方")
        self.assertTrue(entries(facts, "actions")[0]["optional"])
        facts = self.parse("このターン中に場外から自分の場にキャラが登場している場合、このキャラはBP+1000。")
        self.assertEqual(facts["actions"], ["BP上升"])

    def test_original_offsets_and_false_hits_in_names(self):
        text = "【登場時】〈抽１張卡片〉與［特徵：使其退場］，這張角色卡在這個回合中，ＢＰ＋２０００。"
        facts = self.parse(text)
        self.assertEqual(facts["actions"], ["BP上升"])
        match = entries(facts, "actions")[0]
        self.assertEqual(text[match["start"]:match["end"]], "ＢＰ＋２０００")
        self.assertTrue(self.parse("【衝擊】（抽1張卡片。")["review"])

    def test_delayed_and_nested_text(self):
        facts = self.parse("【起動メイン】【レストにする】 【ターン1】このキャラはこのターン中、"
                           "発生エナジー+【青】と「メインフェイズ終了時、このキャラを退場させる。」を得る。")
        self.assertIn("增加产能", facts["actions"])
        self.assertEqual(facts["costs"], ["转为休息"])
        self.assertEqual(entries(facts, "actions", "退场")[0]["scope"], "引述效果")
        self.assertEqual(entries(facts, "actions", "退场")[0]["owner"], "己方")
        self.assertTrue(facts["review"])

    def test_distinct_destination_and_predicate(self):
        text = ("【登場時】自分の山札の上から7枚見る。その中からBPが4500のキャラカードを1枚まで公開し手札に加える。"
                "残りを望む順で自分の山札の下に置く。"
                "その後、自分の手札からBPが4500で消費APが1の青のキャラカードを1枚まで自分の場にレストで登場させる。")
        facts = self.parse(text)
        self.assertEqual(set(facts["actions"]), {"查看牌库顶", "公开", "加入手牌", "置于牌库底", "登场"})
        self.assertFalse(facts["costs"])

    def test_deck_building_exception_is_not_a_game_effect(self):
        # CGD-1-041. Preserve the printed number, never assume a universal cap.
        for n, expected in (("12", "12"), ("８", "8")):
            facts = self.parse(f"※このカードはデッキに{n}枚まで入れられる。")
            self.assertEqual(facts["limitations"], [f"此卡最多放入{expected}张"])
            self.assertFalse(facts["actions"])
        for text in ("このカードはデッキに12枚まで入れられない。",
                     "このカードはデッキに12枚まで入れられる場合、カードを1枚引く。"):
            self.assertNotIn("此卡最多放入12张", self.parse(text)["limitations"])

    def test_entrance_skill_and_cards_under_character(self):
        # AOT-2-017 uses 登場技能 where other sets use 登場時.
        text = ("【登場技能】從自己場上或場外，選擇最多合計3張卡片名稱各不相同，"
                "擁有「地鳴」特徵以外且能源需求為3以下的角色卡，以背面朝上放置在這張角色卡下面。"
                " / 【啟動主要】【轉為休息】查看這張角色卡下面的背面朝上卡片，並將其中最多1張卡片加入手牌。")
        facts = self.parse(text)
        self.assertEqual(facts["timings"], ["登场时", "启动主要"])
        self.assertEqual(facts["actions"], ["置于卡下", "查看卡下", "加入手牌"])
        self.assertEqual(facts["costs"], ["转为休息"])
        self.assertTrue(entries(facts, "actions", "置于卡下")[0]["optional"])
        self.assertIn("卡下", facts["zones"])
        facts = self.parse("自分の山札の上から1枚を裏向きでこのキャラの下に置いてもよい。")
        self.assertEqual(facts["actions"], ["置于卡下"])
        self.assertTrue(entries(facts, "actions")[0]["optional"])
        facts = self.parse("このキャラの下に裏向きのカードがある場合、カードを1枚引く。")
        self.assertEqual(facts["actions"], ["抽牌"])

    def test_location_conditions_choices_and_mandates(self):
        facts = self.parse("【啟動主要】【若在場外時】【支付1AP】僅限滿足這張卡片的能源需求時可發動。"
                           "使場外的這張卡片以休息狀態在自己場上登場。")
        self.assertIn("位于场外", facts["conditions"])
        self.assertEqual(facts["actions"], ["登场"])
        self.assertEqual(facts["costs"], ["支付AP"])
        for text in ("以下から1つまで選ぶ。", "選擇以下其中1項。", "從以下選擇1項。"):
            self.assertEqual(self.parse(text)["actions"], ["选择效果"])
        for text in ("這張卡片僅限自己場上有〈神田優〉時才能使用。",
                     "このカードは自分の場に〈出雲 風子〉がある場合のみ使用できる。"):
            self.assertIn("使用受限", self.parse(text)["limitations"])
        facts = self.parse("このキャラはアタックもブロックもできない。")
        self.assertEqual(set(facts["limitations"]), {"攻击受限", "防御受限"})
        self.assertIn("必须尽可能防御", self.parse("對手必須盡可能防禦這張角色卡的攻擊。")["limitations"])

    def test_opponent_deck_bottom_and_grant(self):
        facts = self.parse("選擇1張對手前線BP5000以下的角色卡，放置在對手卡組下面。"
                           "若放置在卡組下面時，對手抽最多1張卡片。")
        self.assertEqual(facts["actions"], ["置于牌库底", "抽牌"])
        self.assertEqual([m["owner"] for m in entries(facts, "actions")], ["对方", "对方"])
        facts = self.parse("選擇最多1張自己場上的角色卡，在這個回合中，賦予其【衝擊（1）】。")
        self.assertEqual(facts["actions"], ["赋予关键词"])
        self.assertFalse(facts["keywords"])

    def test_top_or_bottom_is_a_choice(self):
        for text in ("將該張卡片放置在自己卡組的上面或下面。",
                     "そのカードを自分の山札の上か下に置く。",
                     "相手の山札の上か下の『自分が選んだ方』に置く。"):
            facts = self.parse(text)
            self.assertEqual(facts["actions"], ["置于牌库顶或底"])
            expected = "对方" if text.startswith("相手") else "己方"
            self.assertEqual(entries(facts, "actions")[0]["owner"], expected)

    def test_trigger_classes_are_independent(self):
        for text, timing, action in (
            ("【ドロー】カードを1枚引く。", "抽牌触发", "抽牌"),
            ("[獲得] 將這張卡片加入手牌。", "获得触发", "加入手牌"),
            ("[特別] 選擇1張對手前線的角色卡，使其退場。", "特殊触发", "退场"),
            ("[最終] 若自己沒有生命卡時，將1張自己卡組上面的卡片放置在自己的生命區。", "最终触发", "放入生命区"),
            ("[最終] 若自己沒有生命卡時，將1張自己卡組上面的卡片放置到自己的生命區。", "最终触发", "放入生命区"),
            ("【カラー】相手のフロントLのキャラを1枚選び、レストにする。それは次の1回アクティブにならない。", "颜色触发", "转为休息"),
            ("[顏色] 選擇1張對手前線的角色卡，轉為休息。下一次無法置為活動。", "颜色触发", "转为休息"),
            ("[顔色] 選擇1張對手前線BP3500以下的角色卡，放回手牌。", "颜色触发", "返回手牌"),
        ):
            facts = self.parse(text)
            self.assertEqual(facts["timings"], [timing])
            self.assertEqual(facts["actions"], [action])
        facts = self.parse("[突襲] 將這張卡片加入手牌，或若是滿足能源需求時，可發動突襲。")
        self.assertEqual(facts["timings"], ["突袭触发"])
        self.assertEqual(facts["actions"], ["加入手牌", "发动突袭"])
        self.assertTrue(facts["review"])
        self.assertFalse(facts["keywords"])
        self.assertTrue(all(m["optional"] for m in entries(facts, "actions")))


if __name__ == "__main__":
    unittest.main()
