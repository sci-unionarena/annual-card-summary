import unittest
from scripts.build_evidence import layout,status,analyze_text
from scripts.collect_details import parse,url_for,valid
from scripts.verify_registry import reconcile


def row(code="LAB-1-001",kind="角色"):
    return [code,"星石","ほし",kind,"蓝",1,1,1000,1,"",[],[],[["A/"+code,"R",1]],""]


def doc(code="LAB-1-001",body="-",life="-"):
    return {"effect":body,"trigger":life,"needEnergy":"【青1】","bp":"1000","ap":"1","attribute":"-",
            "generatedEnergy":"【青】","category":"キャラクター","printing":"A/"+code,"id":code,
            "url":url_for("A/"+code,"jp")}


def html(code="A/LAB-1-001",body="-",life="-"):
    parts={"effect":body,"trigger":life,"category":"角色","ap":"1"}
    doc='<span class="cardNumData">'+code+'</span>'
    for key,data in parts.items():
        if data is not None:
            doc+='<dl class="cardDataCol '+key+'Data"><dd>'+data+'</dd></dl>'
    return doc.encode()


class TextTests(unittest.TestCase):
    def test_unknown_is_not_absent(self):
        for item in [{},None,{"effect":"-"},{"trigger":"-"},{"effect":"-","trigger":" "}]:
            self.assertEqual(status(item),"missing")
        self.assertEqual(status(doc()),"neither")
        self.assertEqual(status(doc(body="效果")),"effect_only")
        self.assertEqual(status(doc(life="触发")),"trigger_only")
        self.assertEqual(status(doc(life="触发",body="正文")),"both")

    def test_detail_image_labels_breaks_and_card_number(self):
        key="A/LAB-1-001"
        result=parse(html(body='<img src="icon" alt="登場時">x<br>y'),key,False)
        self.assertEqual(result["effect"],"【登場時】x / y")
        for raw in [html(code="A/LAB-1-002"),html(life=None),html(body=""),html(body='<img src="x">')]:
            with self.assertRaises(ValueError):
                parse(raw,key,False)

    def test_only_known_printing_can_resume(self):
        self.assertTrue(valid(doc(),row()))
        self.assertFalse(valid(doc(code="ABC-1-004"),row()))
        self.assertFalse(valid(doc(body=""),row()))

    def test_alternate_print_needs_separate_html_identifier(self):
        marker=b'<dd class="cardDataImgCol"><img src="/dir/A_LAB-1-001_p1.png?v9"></dd>'
        data=html()+marker
        self.assertEqual(parse(data,"A/LAB-1-001_p1",False)["shown"],"A/LAB-1-001")
        with self.assertRaises(ValueError):
            parse(data,"A/LAB-1-001_p2",False)
        with self.assertRaises(ValueError):
            parse(html(),"A/LAB-1-001_p1",False)

    def test_partial_report_counts_every_main_and_excludes_ap(self):
        rows=[row(f"LAB-1-00{i}") for i in range(1,6)]+[row("LAB-1-AP01","AP")]
        details={r[0]:doc(r[0]) for r in rows}
        details[rows[0][0]]["trigger"]="【ドロー】カードを1枚引く。"
        details[rows[1][0]]["effect"]="【登場時】カードを1枚引く。"
        details[rows[3][0]]["id"]="LAB-1-999"
        del details[rows[4][0]]
        items,report=layout(rows,details,{"LAB":"实验"})
        totals=report["text"]["total"]
        self.assertEqual((totals["total"],totals["missing"],totals["fetched"]),(5,2,3))
        self.assertEqual((totals["trigger_only"],totals["body"],totals["neither"]),(1,1,1))
        self.assertIsNone(items[0]["body"])
        self.assertIn("抽牌",items[0]["life"]["actions"])
        self.assertEqual(report["missing"],["LAB-1-004","LAB-1-005"])
        self.assertEqual(totals["with_text"],2)

    def test_unicode_offsets(self):
        text="𠮷【登場時】カードを1枚引く。"
        facts=analyze_text(text)
        span=next(x for x in facts["evidence"] if x["label"]=="抽牌")
        self.assertIn("1枚",text[span["start"]:span["end"]])

    def test_retain_both_official_readings_when_two_types_share_a_local_body(self):
        a,b=row(),row("LAB-1-002","场地")
        b[7]=0
        main,other={},{}
        for card in (a,b):
            code=card[0]
            source=doc(code,body="【登場時】抽1張卡片。")
            if card==b:
                source.update(category="場域",bp="-")
            alternate=source|{"effect":"【登場時】カードを1枚引く。" if card==a else "【起動メイン】カードを2枚引く。"}
            main[code]=source|{"url":url_for(source["printing"],"tc"),"generatedEnergy":"【藍藍】"}
            other[code]=alternate
        cross={"alternate_languages":other,"cross_type_duplicates":[[(a[0],a[3]),(b[0],b[3])]]}
        items,stats=layout([a,b],main,{"LAB":"实验"},cross)
        self.assertEqual(stats["text"]["total"]["duplicate_jp"],2)
        self.assertEqual(items[1]["localAlternative"]["effect"],main[b[0]]["effect"])
        self.assertEqual(items[0]["energyComparison"]["count"],1)
        self.assertEqual(items[1]["detail"]["effect"],other[b[0]]["effect"])
        other[a[0]]["printing"]="wrong"
        with self.assertRaises(ValueError):
            layout([a,b],main,{"LAB":"实验"},cross)

    def test_independent_registry_verifies_all_prints(self):
        main=row()
        first=main[12][0][0]
        extra="B/"+main[0]
        main[12].append([extra,"C",0])
        lists={"jp":{first:"角色",extra:"事件"},"tc":{first:"角色"}}
        report,records=reconcile([main,row("LAB-1-AP02","AP")],lists)
        self.assertEqual(len(records),1)
        self.assertEqual(report["differences"],[])
        self.assertEqual(report["alternate_types"][0]["printing"],extra)
        lists["jp"]["C/MIS-1-002"]="角色"
        del lists["jp"][first]
        changed,_=reconcile([main],lists)
        self.assertTrue(any(d["printing"]=="C/MIS-1-002" for d in changed["differences"]))
        self.assertTrue(any(d["printing"]==first for d in changed["differences"]))


if __name__=="__main__":
    unittest.main()
