"""Offline tests. Run python3 -B -m unittest discover -s tests -p test_raid_evidence.py."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from scripts.raid_evidence import build_raid_index
from scripts.derive_kmy import derive, FIELDS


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
    def kmy_sample(self):
        rows = json.loads((ROOT/"public/data/cards.json").read_text(encoding="utf-8"))
        rows = [r for r in rows if r[0].startswith("KMY-")]
        data = {}
        for key, printing, label in [
            ("KMY-1-011", "UA05BT/KMY-1-011", "竈門 襧豆子"),
            ("KMY-3-021", "EX05BT/KMY-3-021", "竈門 禰\U000e0100豆子"),
        ]:
            data[key] = dict(id=key, printing=printing, effect="【レイド】〈"+label+"〉"+JP_END,
                             url="https://www.unionarena-tcg.com/jp/cardlist/detail_iframe.php?card_no="+printing)
        return rows, data

    def test_kmy_specific_reading_retains_printed_label_and_reciprocal_evidence(self):
        rows, data = self.kmy_sample()
        before = deepcopy((rows,data))
        out = build_raid_index(rows, data)
        source, peer = out["KMY-1-011"], out["KMY-3-021"]
        self.assertEqual(source["reason"], "same_work_name_check")
        self.assertEqual(source["status"], "exact")
        self.assertEqual(source["selectorText"], "〈竈門 襧豆子〉")
        self.assertEqual(source["groups"][0]["label"], "竈門 襧豆子")
        self.assertTrue(source["groups"][0]["sameNumber"] and source["sameNumber"])
        self.assertEqual(source["groups"][0]["targets"], source["targets"])
        check = source["nameResolution"]
        self.assertFalse(check["officialCorrection"])
        self.assertEqual(check["peerLabel"], peer["labels"][0])
        self.assertEqual(check["peerUrl"], peer["url"])
        self.assertEqual(check["catalogName"], "竈門 禰豆子")
        self.assertEqual(source["targets"], [
            "KMY-1-009","KMY-1-010","KMY-1-074","KMY-1-104","KMY-2-002",
            "KMY-3-003","KMY-3-018","KMY-3-019","KMY-3-020","KMY-3-021","KMY-P-001",
        ])
        self.assertEqual(source["lowerTargets"],
                         [i for i in source["targets"] if i not in ("KMY-1-104","KMY-3-021")])
        self.assertEqual(before,(rows,data))
        self.assertEqual(out,build_raid_index(reversed(rows),data))

    def test_kmy_reading_requires_both_attested_printings_and_exact_jp_names(self):
        rows, data = self.kmy_sample()
        source, peer = "KMY-1-011", "KMY-3-021"
        def unverified(r,d):
            result = build_raid_index(r,d)[source]
            self.assertFalse(result["targets"])
            self.assertFalse(result["sameNumber"])
            self.assertNotIn("nameResolution",result)
        unverified(rows,{source:data[source]})
        for key in (source,peer):
            for field, replacement in [("url","bad"),("id","bad"),("printing",data[key]["printing"]+"_p1"),
                                       ("effect","若自己場外有卡片，獲得"+data[key]["effect"])]:
                with self.subTest(key=key,field=field):
                    patched = deepcopy(data)
                    patched[key][field]=replacement
                    unverified(rows,patched)
            changed = deepcopy(rows)
            next(r for r in changed if r[0]==key)[2]="竈門 禰豆子（別名）"
            unverified(changed,data)

    def test_kmy_correction_never_widens_other_names_cards_or_raw_matches(self):
        rows, data = self.kmy_sample()
        source = "KMY-1-011"
        rows += [
            card("DIF-1-099","灶门祢豆子","竈門 禰豆子",raid=True),
            card("KMY-9-001","灶门祢豆子","竈門 禰豆子（幼年）",raid=True),
            card("KMY-9-002","灶门祢豆子","竈門 禰豆子",kind="事件"),
            card("KMY-9-003","仅搜索别名","別人",aliases="竈門 禰豆子"),
        ]
        for key in ("DIF-1-099","KMY-9-001"):
            data[key]={"effect":data[source]["effect"]}
        out=build_raid_index(rows,data)
        self.assertEqual(len(out[source]["targets"]),11)
        self.assertEqual(out["KMY-9-001"]["targets"],[])
        self.assertEqual(out["DIF-1-099"]["targets"],[])
        rows.append(card("KMY-9-004","原字面","竈門 襧豆子"))
        source_result=build_raid_index(rows,data)[source]
        self.assertEqual(source_result["targets"],["KMY-9-004"])
        self.assertFalse(source_result["sameNumber"])
        self.assertNotIn("nameResolution",source_result)

    def test_local_derivation_verifies_inputs_and_preserves_raw_rows_and_field_audit(self):
        rows, details = self.kmy_sample()
        source = "KMY-1-011"
        rows = [r for r in rows if r[0] in details]
        raids = build_raid_index(rows,details)
        raids[source] = build_raid_index(rows,{source:details[source]})[source]
        items = [dict(id=r[0],name=r[1],original=r[2],type=r[3],work="KMY",detail=details[r[0]],
                      index=dict(zip(FIELDS,r[4:13])),raid=raids[r[0]],
                      review=["正文语境","突袭条件"] if r[0]==source else []) for r in rows]
        raw = "".join(json.dumps(i)+"\n" for i in items).encode()
        counts = dict(total=2,raid=2,raid_exact=1,raid_unresolved=1)
        report = dict(sha256=sha256(raw).hexdigest(),missing=[],differences=[{"id":"example"}],
                      text=dict(total=counts,works={"KMY":counts}))
        with TemporaryDirectory() as tmp:
            base, out = Path(tmp)/"old", Path(tmp)/"new"
            base.mkdir()
            path = base/"card-text.jsonl"
            path.write_bytes(raw)
            (base/"audit.json").write_text(json.dumps(report),encoding="utf-8")
            with self.assertRaises(ValueError):
                derive(base,base/"nested")
            change=derive(base,out)
            self.assertEqual(change,derive(base))
            updated=(out/"card-text.jsonl").read_bytes()
            audit=json.loads((out/"audit.json").read_bytes())
            self.assertEqual(change,json.loads((out/"kmy-diff.json").read_bytes()))
            self.assertEqual(updated.splitlines()[1],raw.splitlines()[1])
            self.assertEqual(json.loads(updated.splitlines()[0])["detail"],details[source])
            self.assertEqual(audit["sha256"],sha256(updated).hexdigest())
            self.assertEqual(audit["differences"],report["differences"])
            self.assertEqual(audit["text"]["total"]["raid_exact"],2)
            self.assertEqual(audit["text"]["works"]["KMY"]["raid_unresolved"],0)
            self.assertEqual(path.read_bytes(),raw)
            with self.assertRaises(ValueError):
                derive(base,out)
            with self.assertRaises(ValueError):
                derive(out)
            path.write_bytes(raw+b"\n")
            with self.assertRaises(ValueError):
                derive(base)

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

