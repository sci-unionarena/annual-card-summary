"""No downloaded card data or third-party dependencies needed."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from scripts.card_numbers import extract_numbers


def labels(text):
    return [(r["kind"], r["op"], r["value"]) for r in extract_numbers(text)]


class CardNumberTests(unittest.TestCase):
    def test_exact_offsets_preserve_spaces_unicode_and_repetition(self):
        text = " 𠮷🃏 / 【登場時】　抽 ２ 張卡片。  \n 抽 ２ 張卡片。BP ＋ １５００。"
        result = extract_numbers(text)
        self.assertEqual(result[0], {"start": text.index("抽"), "end": text.index("。"),
                                    "kind": "抽牌", "op": "=", "value": 2, "unit": "张"})
        self.assertEqual(result[1]["start"], text.rindex("抽"))
        self.assertEqual([text[r["start"]:r["end"]] for r in result],
                         ["抽 ２ 張卡片", "抽 ２ 張卡片", "BP ＋ １５００"])
        self.assertEqual(result[2]["value"], 1500)
        self.assertEqual(result[2]["op"], "+")

    def test_top_view_is_not_milling_or_moving(self):
        for text in ("山札の上から4枚見る。", "查看4張自己卡組上面的卡片。", "查看自己牌库顶4张牌。"):
            self.assertEqual(labels(text), [("查看牌库顶", "=", 4)])
        self.assertEqual(labels("山札の上から3枚までを見てもよい。"), [("查看牌库顶", "<=", 3)])
        self.assertEqual(labels("山札の上から3枚を場外に置く。手札から1枚場外に置く。"), [])
        self.assertEqual(labels("將2張卡組上面的卡片放置在場外。"), [])

    def test_draw_and_hand_discard_remain_separate(self):
        for text in ("カードを2枚引き、自分の手札を1枚場外に置く。",
                     "抽2張卡片，並將1張自己的手牌放置在場外。",
                     "抽取2张牌，弃置1张手牌。"):
            self.assertEqual(labels(text), [("抽牌", "=", 2), ("弃牌", "=", 1)])
        self.assertEqual(labels("抽最多2張卡片。"), [("抽牌", "<=", 2)])
        self.assertEqual(labels("カードを1枚まで引いてもよい。"), [("抽牌", "<=", 1)])

    def test_bp_changes_thresholds_and_exact_values(self):
        text = "『BP2000』以下。BPが2500。BP3500以上。BP4000未満。BP-1000。ＢＰ＋５００。"
        self.assertEqual(labels(text), [
            ("BP", "<=", 2000), ("BP", "=", 2500), ("BP", ">=", 3500),
            ("BP", "<", 4000), ("BP", "-", 1000), ("BP", "+", 500),
        ])
        self.assertEqual(labels("『BP3000以下』。『BP5000以下』。"),
                         [("BP", "<=", 3000), ("BP", "<=", 5000)])
        self.assertEqual(labels("BPの範囲+1000。（BP2000以下の例）"), [])

    def test_cost_and_energy_constraints(self):
        for text in ("必要エナジーが2以下で消費APが1の", "能源需求2以下消耗AP1的", "费用2以下，消耗AP为1"):
            self.assertEqual(labels(text), [("所需能量", "<=", 2), ("消耗AP", "=", 1)])
        self.assertEqual(labels("必要エナジーが0のカード。消費APを-1する。"),
                         [("所需能量", "=", 0), ("消耗AP", "-", 1)])
        self.assertEqual(labels("能源需求減少【綠×２】。必要エナジーを【赤×3】減らす。"),
                         [("所需能量", "-", 2), ("所需能量", "-", 3)])
        self.assertEqual(labels("【紫×2】"), [])

    def test_payment_badges_and_turn_limits(self):
        for text in ("【APを1支払う】【手札を2枚場外に置く】【ターン1】",
                     "【支付1AP】【將2張手牌放置在場外】【每回合1】"):
            self.assertEqual(labels(text), [("支付AP", "=", 1), ("弃牌", "=", 2),
                                            ("每回合次数", "<=", 1)])
        for text in ("この効果は1ターンに1回のみ発動できる。", "每回合僅可發動1次。", "每回合只能发动1次。"):
            self.assertEqual(labels(text), [("每回合次数", "<=", 1)])
        self.assertEqual(labels("1ターンに1枚のみ使用できる。"), [])

    def test_activation_is_not_payment(self):
        for text in ("自分のAPカードを2枚まで選び、アクティブにする。",
                     "選擇最多2張自己的AP卡，置為活動。"):
            self.assertEqual(labels(text), [("激活AP", "<=", 2)])
        self.assertEqual(labels("APを1支払ってもよい。"), [("支付AP", "=", 1)])

    def test_ignore_names_quoted_actions_traits_and_reminders(self):
        text = ("〈BP+2000〉［特徴：BP3000以下］《支付2AP》「【ターン1】カードを3枚引く。」"
                "【衝擊（2）】（抽2張卡片。BP-1000。）『【攻击时】抽1张牌。』"
                "“弃1张手牌”【2回ブロック】【ダメージ（3）】抽1张牌。")
        self.assertEqual(labels(text), [("抽牌", "=", 1)])
        self.assertEqual(extract_numbers(text)[0]["start"], text.rindex("抽"))
        self.assertEqual(labels("〈未闭合的卡名BP+1000"), [])

    def test_negations_and_substitutions(self):
        for text in ("不可抽1張卡片。", "不能支付1AP。", "無須支付1AP。", "不得将1张手牌放置在场外。",
                     "カードを1枚引くことはできない。", "手札を1枚場外に置いてはいけない。",
                     "APを1支払わないと選べない。", "BP+1000されない。", "BPが3000ではない。",
                     "カードを1枚引く代わりに"):
            with self.subTest(text=text):
                self.assertEqual(labels(text), [])
        self.assertEqual(labels("不能抽2张牌，BP-500。"), [("BP", "-", 500)])

    def test_no_guessing_incomplete_quantities_or_unrelated_numbers(self):
        for text in ("", "-", "　", "APカードが2枚。", "第2回合。", "生命區有3張以上。", "卡组上面4张。",
                     "BP+1,000。", "BP1.5。", "BP2000〜3000。", "BP+1000以上。", "BPを500下げる。"):
            with self.subTest(text=text):
                self.assertEqual(labels(text), [])


if __name__ == "__main__":
    unittest.main()
