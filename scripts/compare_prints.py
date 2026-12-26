"""Independent review of inconsistent print filters and untranslated raid names.
Only use for a small follow-up pass after the main card process. No images.
"""
import argparse
from collections import defaultdict
import gzip
import json
from pathlib import Path
import re
from urllib.parse import unquote

from check_details import audit_details,read_cache
from collect_details import parse,url_for,save,timestamp,ROOT
from raid_evidence import build_raid_index


def fields(folder):
    filters={
        "cost":("energy",[*range(14),15,100]),"bp":("bp",[*range(0,10500,500),50000]),
        "gen":("gen",range(4)),"ap":("ap",range(1,4)),
        "color":("color",range(5)),"trigger":("trigger",range(7)),
        "type":("detail-category-jp",range(3)),"keywords":("key",range(16)),
    }
    table=defaultdict(lambda:defaultdict(list))
    for name,(prefix,values) in filters.items():
        for n in values:
            with gzip.open(folder/f"{prefix}{n}.json.gz","rt",encoding="utf8") as f:
                for code,_,_ in json.load(f)["rows"]:
                    table[code][name].append(n)
    return table


def compare(rows,table):
    for row in rows:
        first=row[12][0][0]
        base=table[first]
        for code,_,_ in row[12][1:]:
            alt=table[code]
            if base!=alt:
                diff={k:[base.get(k,[]),alt.get(k,[])] for k in sorted(base.keys()|alt.keys()) if base.get(k)!=alt.get(k)}
                yield {"id":row[0],"first":first,"other":code,"filters":diff}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache",type=Path,default=ROOT.parent/"scratch"/"evidence")
    parser.add_argument("--other",type=Path,default=ROOT.parent/"scratch"/"alternate")
    parser.add_argument("--filters",type=Path,default=ROOT.parent/"scratch"/"cards")
    parser.add_argument("--fetch",action="store_true")
    parser.add_argument("--out",type=Path,required=True)
    args=parser.parse_args()
    rows=[r for r in json.loads((ROOT/"public/data/cards.json").read_text(encoding="utf8")) if r[3]!="AP"]
    main=read_cache(rows,args.cache)
    diff=list(compare(rows,fields(args.filters)))
    check=audit_details(rows,main)
    raid=build_raid_index(rows,main)
    todo=set()
    need_jp=set()
    for x in diff:
        todo.update([(x["id"],x["first"]),(x["id"],x["other"])])
    for x in check["differences"]:
        if x["id"] in main:
            need_jp.add(x["id"])
    for key,x in raid.items():
        if x["status"]!="exact" and key in main:
            need_jp.add(key)
    same=defaultdict(list)
    for row in rows:
        d=main.get(row[0])
        if d and "/tc/" in d["url"] and len(d["effect"])>35:
            same[d["effect"]].append((row[0],row[3]))
    duplicates=[]
    for group in same.values():
        if len({kind for _,kind in group})>1:
            duplicates.append(group)
            need_jp.update(code for code,_ in group)
    for key in need_jp:
        todo.add((key,main[key]["printing"]))
    args.other.mkdir(exist_ok=True,parents=True)
    docs={}
    errors=[]
    for key,code in sorted(todo):
        url=url_for(code,"jp")
        if key in main and unquote(main[key]["url"])==unquote(url):
            docs[code]=main[key]
            continue
        path=args.other/(code.replace("/","_")+".json")
        if not path.exists() and args.fetch:
            import fetch_catalog
            fetch_catalog.PAUSE=1
            try:
                item=parse(fetch_catalog.fetch(url),code,False)
                save(path,item|dict(id=key,printing=code,url=url,collected=timestamp()))
            except (ValueError,RuntimeError,fetch_catalog.httpx.HTTPError) as e:
                if isinstance(e,fetch_catalog.httpx.HTTPStatusError) and e.response.status_code in (401,403,429):
                    raise
                errors.append([code,str(e)])
        if path.exists():
            d=json.loads(path.read_text(encoding="utf-8"))
            if d["printing"]!=code or d["url"]!=url:
                raise ValueError(code)
            docs[code]=d
    for x in diff:
        a,b=docs.get(x["first"]),docs.get(x["other"])
        if a and b:
            keys=("category","needEnergy","ap","bp","generatedEnergy","attribute","effect","trigger")
            x["details"]={k:[a.get(k),b.get(k)] for k in keys if k in a and k in b and re.sub(r"\s+","",a[k])!=re.sub(r"\s+","",b[k])}
    other={k:docs[main[k]["printing"]] for k in sorted(need_jp) if main[k]["printing"] in docs and main[k]["url"]!=docs[main[k]["printing"]]["url"]}
    cross=build_raid_index(rows,main|other)
    raid_ref={}
    for k,v in other.items():
        if k in raid and raid[k]["status"]!="exact":
            raid_ref[k]={"local":raid[k],"jp":cross.get(k),"jp_detail":v}
    second=audit_details([r for r in rows if r[0] in other],other)
    output=dict(alternate_filters=diff,number_prints=len(todo),checked=len(docs),remaining=sorted({p for _,p in todo}-docs.keys()),
                cross_type_duplicates=duplicates,
                alternate_languages=other,localized_raid=raid_ref,jp_differences=second["differences"],errors=errors)
    save(args.out,output)
    print("alternate filters",len(diff),"checked JP details",len(docs),"/",len(todo),"differences",sum(bool(x.get("details")) for x in diff),
          "cross-language",len(other),"localized raids",len(raid_ref),"unavailable",len(errors))


if __name__=="__main__":
    main()
