"""Make a non-public, deterministic card text pack from local official details.
Do not mark an absent page or an empty tag as a confirmed blank. Each JSON line
includes the original source, two separate layers of evidence and the index data.
Run the checker even on partial runs; publishing an incomplete release is blocked.
"""
import argparse
from collections import Counter,defaultdict
import hashlib
import json
from pathlib import Path
import re

if __package__:
    from .check_details import audit_details, read_cache, normalize, detail_url, generated_energy
    from .effect_facts import extract_facts
    from .raid_evidence import build_raid_index
    from .card_numbers import extract_numbers
    from .card_references import build_references
else:
    from check_details import audit_details, read_cache, normalize, detail_url, generated_energy
    from effect_facts import extract_facts
    from raid_evidence import build_raid_index
    from card_numbers import extract_numbers
    from card_references import build_references

ROOT=Path(__file__).resolve().parents[1]
DATA=ROOT/"public"/"data"
BASE=ROOT.parent/"scratch"
FACT_LABELS={"timings":"时机","actions":"动作","keywords":"关键词","costs":"代价","conditions":"条件","zones":"区域","limitations":"限制"}
STATUS={"effect_only":"仅正文","both":"正文与触发","trigger_only":"仅触发","neither":"两栏均无","missing":"缺失"}
CRITICAL={"id","url","url.card_no","url.language","detail","printing"}
RAID={"exact":"静态匹配","unresolved":"未找到完整目标","conditional":"条件待判","partial":"部分匹配"}


def read(path):
    return json.loads(path.read_text(encoding="utf8"))


def compact(item):
    return json.dumps(item,ensure_ascii=False,separators=(",",":"),sort_keys=True)


def write(path,item):
    path.write_text(json.dumps(item,ensure_ascii=False,indent=2)+"\n",encoding="utf8")


def status(detail):
    if not detail or not isinstance(detail,dict):
        return "missing"
    a,b=detail.get("effect"),detail.get("trigger")
    if not all(isinstance(s,str) and s.strip() for s in (a,b)):
        return "missing"
    return {(False,False):"neither",(True,False):"effect_only",
            (False,True):"trigger_only",(True,True):"both"}[normalize(a)!="-",normalize(b)!="-"]


def analyze_text(text):
    if normalize(text)=="-":
        return None
    result=extract_facts(text)
    result["numbers"]=extract_numbers(text)
    for value in result["numbers"]:
        if not (0<=value["start"]<value["end"]<=len(text)):
            raise ValueError("number outside source text")
    for span in result["evidence"]:
        if not (0<=span["start"]<span["end"]<=len(text)):
            raise ValueError("offset outside source text")
        if span["label"] not in result[span["field"]]:
            raise ValueError("missing evidence tag")
    for field in FACT_LABELS:
        if set(result[field])!={e["label"] for e in result["evidence"] if e["field"]==field}:
            raise ValueError("label without supporting span")
    return result


def describe(facts):
    if not facts:
        return ""
    labels=[label+" "+"/".join(facts[field]) for field,label in FACT_LABELS.items() if facts[field]]
    if facts["numbers"]:
        labels.append("数值 "+"、".join(v["kind"]+v["op"]+str(v["value"]) for v in facts["numbers"]))
    return "　".join(labels)


def review(item):
    reasons=[]
    for label,facts in [("正文",item["body"]),("触发",item["life"])]:
        if facts and not facts["evidence"]:
            reasons.append(label+"未识别")
        elif facts and facts["review"]:
            reasons.append(label+"语境")
    if item["raid"] and item["raid"]["status"]!="exact":
        reasons.append("突袭条件")
    if item["raid"] and item["raid"].get("nameResolution"):
        reasons.append(item["raid"]["nameResolution"]["review"])
    if item["conflicts"]:
        reasons.append("详情与索引不同")
    if normalize(item["detail"].get("generatedEnergy", "")) in ("【+】", "[+]"):
        reasons.append("条件产能，基础为零")
    if item.get("localAlternative"):
        reasons.append("繁中跨卡种正文相同，分析改用同号日版")
    if item.get("energyComparison"):
        reasons.append("日版与繁中产能不同")
    if re.match(r"^(?:このキャラは|這張角色卡)(?:的)?BP[−－-]\s*\d+。",item["detail"]["effect"]):
        reasons.append("自身常驻减BP，另查失效条件")
    return reasons


def display(item):
    detail=item["detail"]
    base=item["index"]
    title=item["id"]+"  "+item["name"]+"　"+item["type"]+"　"+base["color"]+" "+str(base["cost"])+" 费　"+str(base["ap"])+" AP　"+item["language"]
    out=[title,"  "+STATUS[item["status"]]+"　"+detail["printing"]]
    out.append("  所需能源　"+detail["needEnergy"]+"　产能　"+detail["generatedEnergy"]+
               ("　基础 BP　"+detail["bp"] if item["type"]=="角色" else ""))
    if item.get("energyComparison"):
        e=item["energyComparison"]
        out.append("  产能核对　繁中 "+e["tc"]+"　日版 "+e["jp"]+"　组牌采用日版　"+e["url"].replace("detail_iframe.php","detail.php"))
    if item.get("localAlternative"):
        alt=item["localAlternative"]
        out.extend(["  繁中原文待复核　"+alt["effect"],"  繁中触发　"+alt["trigger"],"  繁中来源　"+alt["url"].replace("detail_iframe.php","detail.php")])
    if detail.get('attribute') and detail['attribute']!='-':
        out.append('  特征　'+detail['attribute'])
    for label,field,key in [("正文","effect","body"),("触发","trigger","life")]:
        if item[key]:
            out.append("  "+label+"　"+detail[field])
            tags=describe(item[key])
            if tags:
                out.append("  线索　"+tags)
    if item["raid"]:
        raid=item["raid"]
        out.append("  突袭　"+("同作品推断，待核" if raid.get("nameResolution") else RAID[raid["status"]])+"　"+" / ".join(raid["labels"]))
        if item.get("raidComparison"):
            out.append("  同号日版核对　"+item["raidComparison"]["jp"]["url"].replace("detail_iframe.php","detail.php"))
        if raid["status"]=="exact":
            out.append("  对应卡号　"+("、".join(raid["targets"]) or "无其他卡号")+("（另有同号匹配）" if raid["sameNumber"] else ""))
    if item["review"]:
        out.append("  待核　"+"、".join(item["review"]))
    out.append("  官网　"+detail["url"].replace("detail_iframe.php","detail.php"))
    return "\n".join(out)


def layout(rows,details,titles,cross=None):
    rows=[r for r in rows if r[3]!="AP"]
    report=audit_details(rows,details)
    issues=defaultdict(list)
    for d in report["differences"]:
        issues[d["id"]].append(d)
    readings={}
    for row in rows:
        key=row[0]
        d=details.get(key)
        if status(d)=="missing" or any(i["field"] in CRITICAL or i["reason"]=="empty" for i in issues[key]):
            continue
        readings[key]=d
    translations,switched,energy={}, {}, {}
    if cross:
        other={key:value for key,value in cross["alternate_languages"].items() if key in readings}
        for key,d in other.items():
            local=readings[key]
            if (d.get("printing")!=local["printing"] or detail_url(d["url"])!=("jp",d["printing"])
                or d.get("id")!=key or status(d)=="missing" or detail_url(local["url"])[0]!="tc"):
                raise ValueError("mismatched translation "+key)
            origin=generated_energy(local["generatedEnergy"])
            jp=generated_energy(d["generatedEnergy"])
            if jp and origin!=jp:
                energy[key]={"jp":d["generatedEnergy"],"tc":local["generatedEnergy"],"url":d["url"],"count":jp[1],"color":jp[0]}
        # Keep both readings. Only switch when cards of different types
        # repeat the same long body in TC but diverge on their JP printings.
        for group in cross.get("cross_type_duplicates",[]):
            keys=[key for key,_ in group]
            if (all(k in other for k in keys) and len({kind for _,kind in group})>1
                and len({readings[k]["effect"] for k in keys})==1
                and len({other[k]["effect"] for k in keys})>1):
                for k in keys:
                    switched[k]=readings[k]
                    readings[k]=other[k]
    raids=build_raid_index(rows,readings)
    refs=build_references(rows,readings)
    if cross:
        alt=build_raid_index(rows,readings|other)
        for key,d in other.items():
            if key in raids and raids[key]["status"]!="exact" and alt.get(key,{}).get("status")=="exact":
                translations[key]={"local":raids[key],"jp":d}
                raids[key]=alt[key]
    works=defaultdict(Counter)
    total=Counter()
    seen=set()
    missing=[]
    items=[]
    for row in rows:
        key=row[0]
        if key in seen:
            raise ValueError("duplicate number "+key)
        seen.add(key)
        work=key.split("-")[0]
        data=works[work]
        data["total"]+=1
        if key not in readings:
            missing.append(key)
            data["missing"]+=1
            continue
        detail=readings[key]
        body=analyze_text(detail["effect"])
        life=analyze_text(detail["trigger"])
        lang,_=detail_url(detail["url"])
        result=dict(id=key,work=work,series=titles[work],name=row[1],original=row[2],type=row[3],
                    index=dict(zip(["color","cost","ap","bp","gen","triggerType","traits","keywords","prints"],row[4:13])),
                    language=lang,status=status(detail),detail=detail,body=body,life=life,raid=raids.get(key),conflicts=issues[key],
                    references=refs.get(key,[]))
        if key in translations:
            result["raidComparison"]=translations[key]
            data["raid_jp_resolution"]+=1
        if key in switched:
            result["localAlternative"]=switched[key]
            data["duplicate_jp"]+=1
        if key in energy:
            result["energyComparison"]=energy[key]
            data["energy_jp"]+=1
        for ref in result["references"]:
            if detail[ref["section"]][ref["start"]:ref["end"]]!=ref["label"]:
                raise ValueError("reference outside source text "+key)
        data["references"]+=len(result["references"])
        data["reference_targets"]+=sum(len(v["targets"]) for v in result["references"])
        result["review"]=review(result)
        data["fetched"]+=1
        data[lang]+=1
        data[result["status"]]+=1
        data["with_text"]+=int(bool(body or life))
        data["to_review"]+=int(bool(result["review"]))
        data["parsed"]+=int(bool(body or life) and all(not f or f["evidence"] for f in [body,life]))
        data["conflicts"]+=int(bool(issues[key]))
        for label,facts in [("body",body),("trigger",life)]:
            if facts:
                data[label]+=1
                data[label+"_tagged"]+=int(bool(facts["evidence"]))
                data[label+"_actions"]+=int(bool(facts["actions"]))
                data["spans"]+=len(facts["evidence"])
                data["numbers"]+=len(facts["numbers"])
        if raids.get(key):
            data["raid"]+=1
            data["raid_"+raids[key]["status"]]+=1
            if raids[key].get("nameResolution"):
                data["raid_local_name_check"]+=1
        items.append(result)
    for v in works.values():
        total.update(v)
    for name in [*STATUS,"fetched","raid","raid_exact","body","trigger","conflicts","with_text","spans","to_review","parsed","body_tagged","trigger_tagged"]:
        total.setdefault(name,0)
    assert total["fetched"]+total["missing"]==len(rows)
    assert total["with_text"]+total["neither"]==len(items)
    assert total["body"]+total["trigger"]-total["both"]==total["with_text"]
    report["missing"]=missing
    report["text"]={"total":dict(total),"works":{key:dict(value) for key,value in works.items()}}
    return items,report


def report_text(report,titles):
    t=Counter(report["text"]["total"])
    s=["携战之境　主卡卡文核验表","",
       f"范围　{len(report['works'])} 部作品，按主卡号去重，排除 AP 卡。同号版本保留印刷清单，各选一个官网详情核查卡文。",
       f"已取得 {t['fetched']:,} / {t['total']:,} 张详情　缺失 {t['missing']}　日文 {t['jp']:,}　繁中 {t['tc']:,}",
       f"有正文或触发 {t['with_text']:,}　其中两栏都有 {t['both']:,}　仅正文 {t['effect_only']:,}　仅触发 {t['trigger_only']:,}",
       f"两栏均为官网明确的无效果标记 {t['neither']:,} 张。下载失败、空节点和不匹配的编号均不计入该项。",
       f"正文有标签 {t['body_tagged']:,} / {t['body']:,}　触发有标签 {t['trigger_tagged']:,} / {t['trigger']:,}　共 {t['spans']:,} 处原文位置。",
       f"提取 {t['numbers']:,} 处数值、{t['references']:,} 处名称或特征引用。引用可能是排除对象，不能直接当成正向联动。",
       f"静态突袭底座直接匹配 {t['raid_exact']-t['raid_local_name_check']:,} / {t['raid']:,}　另有 {t['raid_local_name_check']} 张依同作卡名推断，待官方确认。未解析 {t['raid']-t['raid_exact']:,} 张。",
       f"详情与索引字段有分歧 {t['conflicts']} 张。含语义或数据复核提示共 {t['to_review']:,} 张。",
       f"跨语言核对后，{t['duplicate_jp']} 张跨卡种重复正文选用日版，{t['energy_jp']} 张产能按日版详情计，{t['raid_jp_resolution']} 张使用同号日文核对突袭底座。",
       "标签只表示文本提到了某个时机、动作或条件。对象、代价、分支与结算顺序需回到原句确认。",
       "原文图标以替代文字表示，斜线分隔官网换行。首选繁中，缺少或有上述跨卡种分歧时使用日文。切换时保留两份原文。",
       "来源　https://www.unionarena-tcg.com/jp/cardlist/　https://www.unionarena-tcg.com/tc/cardlist/","",
       "作品代号    已取得 / 应有    正文    仅触发    两栏均无    缺失    名称"]
    for key,v in sorted(report["text"]["works"].items()):
        c=Counter(v)
        s.append(f"{key}       {c['fetched']:4d} / {c['total']:4d}    {c['body']:4d}    {c['trigger_only']:4d}     {c['neither']:4d}     {c['missing']:4d}    {titles[key]}")
    if report["missing"]:
        s.extend(["","缺失卡号","、".join(report["missing"])])
    return "\n".join(s)+"\n"


def discrepancies(items):
    result=["卡文核对记录","",
            "按主卡号列出筛选参数分歧、跨语言取值、重复正文和仍需核实的突袭底座。未列出的卡也可能有待确认的结算条件。",
            "字段对比中左侧为初始索引，右侧为优先读取的详情。详情的产能图标优先。若使用同号日文版修订，另列采用的值与来源。"]
    names={"generatedEnergy":"产能数量","generatedColor":"产能颜色","attribute":"是否标有特征",
           "bp":"BP","ap":"消耗 AP","trigger":"触发","category":"类型","needEnergy":"所需能源"}
    def show(value):
        if isinstance(value,bool):
            return "有" if value else "无"
        return str(value)
    for r in items:
        detail=r["detail"]
        raid=r["raid"]
        e=r.get("energyComparison")
        local=r.get("localAlternative")
        conditional = "条件产能，基础为零" in r["review"]
        if not (r["conflicts"] or e or local or conditional or (raid and (raid["status"]!="exact" or raid.get("nameResolution")))):
            continue
        result.extend(["",r["id"]+"　"+r["series"]+"　"+r["name"]])
        for d in r["conflicts"]:
            result.append("  "+names.get(d["field"],d["field"])+"　"+show(d["expected"])+" → "+show(d["actual"])+"　"+d.get("raw",""))
        if conditional:
            result.append("  产能只有加号，基础为零。增加量与适用对象按正文条件判断。")
        if e:
            result.append("  产能采用同号日版　"+e["jp"]+"　繁中标记　"+e["tc"])
        if local:
            result.append("  跨卡种正文重复，详见对应作品文件中的两版原文。")
        if raid and raid.get("nameResolution"):
            result.append("  本地推断　"+raid["nameResolution"]["review"])
        if raid and raid["status"]!="exact":
            result.append("  突袭底座待核实　"+" / ".join(raid["labels"])+"　未自动作为完整匹配使用。")
        for url in dict.fromkeys(d["url"] for d in (detail,e,local) if d):
            result.append("  "+url.replace("detail_iframe.php","detail.php"))
    return "\n".join(result)+"\n"


def emit(output,items,report,titles):
    output.mkdir(parents=True,exist_ok=True)
    name="card-text.jsonl" if not report["missing"] else "incomplete.jsonl"
    path=output/name
    works=defaultdict(list)
    text=hashlib.sha256()
    with path.open("wb") as file:
        for item in items:
            line=(compact(item)+"\n").encode("utf8")
            text.update(line)
            file.write(line)
            works[item["work"]].append(item)
    report["sha256"]=text.hexdigest()
    write(output/"audit.json",report)
    write(output/"review.json",[{"id":i["id"],"review":i["review"],"url":i["detail"]["url"]} for i in items if i["review"]])
    (output/"卡文核验表.txt").write_text(report_text(report,titles),encoding="utf-8-sig")
    (output/"差异与待核卡号.txt").write_text(discrepancies(items),encoding="utf-8-sig")
    folder=output/"分作品卡文"
    folder.mkdir(exist_ok=True)
    names=[]
    combined=[]
    for code,group in sorted(works.items()):
        selected=[i for i in group if i["status"]!="neither"]
        names.append(f"{code}　{titles[code]}　{len(selected)} 张有正文或触发")
        page=[names[-1],"官网文字按印刷编号摘录。动作标签仅供检索，出处见每张卡末尾。",""]
        name=re.sub(r'[/\\:*?"<>|]',"_",code+" "+titles[code])+".txt"
        content="\n".join(page)+"\n\n".join(map(display,selected))+"\n"
        (folder/name).write_text(content,encoding="utf-8-sig")
        combined.append(content)
    (output/"作品索引.txt").write_text("\n".join(names)+"\n",encoding="utf-8-sig")
    (output/"全部有效卡文.txt").write_text("\n".join(names)+"\n\n"+"\n\n".join(combined),encoding="utf-8-sig")
    (output/"无效果卡号.txt").write_text("两栏均为无效果标记\n"+"\n".join(i["id"]+"  "+i["name"] for i in items if i["status"]=="neither")+"\n",encoding="utf-8-sig")


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache",type=Path,default=BASE/"evidence")
    parser.add_argument("--out",type=Path)
    parser.add_argument("--partial",action="store_true")
    parser.add_argument("--cross",type=Path,help="optional cross-language JP checks from compare_prints.py")
    parser.add_argument("--catalog",type=Path,default=DATA/"cards.json")
    parser.add_argument("--titles",type=Path,default=DATA/"works.json")
    args=parser.parse_args()
    rows=[r for r in read(args.catalog) if r[3]!="AP"]
    titles={r[0]:r[1] for r in read(args.titles)}
    items,report=layout(rows,read_cache(rows,args.cache),titles,read(args.cross) if args.cross else None)
    print(compact(report["text"]["total"]))
    print("field differences",report["byField"])
    if (report["missing"] or not items) and not args.partial:
        raise SystemExit("Incomplete card text. No release generated.")
    if args.out:
        if args.out.exists() and any(args.out.iterdir()):
            raise SystemExit("Use a fresh output directory.")
        emit(args.out,items,report,titles)


if __name__=="__main__":
    main()
