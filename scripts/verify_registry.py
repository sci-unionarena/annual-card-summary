"""Independently verify card numbers by type on the JP and TC official lists.
The base index is derived from energy filters. Exclude AP cards.
"""
from collections import Counter
import argparse
import gzip
import json
from pathlib import Path

ROOT=Path(__file__).resolve().parent.parent
KINDS=("角色","场地","事件")
LABELS={"jp":["キャラクター","フィールド","イベント"],
        "tc":["角色","場域","事件"]}


def fetch_indexes():
    import fetch_catalog as fc
    fc.PAUSE=2.5
    try:
        for lang,labels in LABELS.items():
            for number,label in enumerate(labels):
                fc.query(f"detail-category-{lang}{number}",{"categories[]":label},lang)
    finally:
        if fc.session:
            fc.session.close()


def load_lists(path):
    lists={}
    for lang in LABELS:
        plist={}
        for i,kind in enumerate(KINDS):
            with gzip.open(path/f"detail-category-{lang}{i}.json.gz","rt",encoding="utf-8") as fp:
                data=json.load(fp)
                for code,_,_ in data["rows"]:
                    if code in plist:
                        raise ValueError(f"duplicate official printing {lang} {code}")
                    plist[code]=kind
        lists[lang]=plist
    return lists


def reconcile(rows,lists):
    jp,tc=lists["jp"],lists["tc"]
    rows=[r for r in rows if r[3]!="AP"]
    known={}
    supplied=set()
    by_id={}
    for row in rows:
        code=row[0]
        if code in by_id:
            raise ValueError("duplicate "+code)
        by_id[code]=row
        for p,_,has_tc in row[12]:
            if p in known:
                raise ValueError("duplicate print "+p)
            known[p]=row[3]
            if has_tc:
                supplied.add(p)
    issues=[]
    variants=[]
    firsts={r[12][0][0] for r in rows}
    for p,kind in known.items():
        if jp.get(p)!=kind:
            bucket=issues if p in firsts or p not in jp else variants
            bucket.append({"printing":p,"kind":kind,"jp":jp.get(p)})
    for p,kind in tc.items():
        if jp.get(p)!=kind:
            issues.append({"printing":p,"tc":kind,"jp":jp.get(p)})
    for p in sorted(supplied^{k for k,v in tc.items() if v!="AP"}):
        issues.append({"printing":p,"tc_in_index":p in supplied,"tc_listed":p in tc})
    for p in sorted(jp.keys()-known.keys()):
        issues.append({"printing":p,"kind":jp[p],"index":"missing"})
    numbers=Counter(r[3] for r in rows)
    summary={
        "jp_prints":dict(Counter(jp.values())),"jp_total":len(jp),
        "tc_prints":dict(Counter(tc.values())),"tc_total":len(tc),
        "codes":dict(numbers),"main":len(rows),"alternate_types":variants,"differences":issues,
    }
    return summary,rows


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--indexes",type=Path,default=ROOT.parent/"scratch"/"cards")
    parser.add_argument("--catalog",type=Path,default=ROOT/"public"/"data"/"cards.json")
    parser.add_argument("--fetch",action="store_true")
    parser.add_argument("--output",type=Path,required=True)
    args=parser.parse_args()
    if args.fetch:
        import os
        os.environ['CARD_CACHE']=str(args.indexes)
        fetch_indexes()
    rows=json.loads(args.catalog.read_text(encoding="utf-8"))
    lists=load_lists(args.indexes)
    summary,registry=reconcile(rows,lists)
    args.output.mkdir(exist_ok=True,parents=True)
    for name,item in [("registry",summary),("catalog",registry),("prints_tc",sorted(lists["tc"]))]:
        (args.output/f"{name}.json").write_text(json.dumps(item,ensure_ascii=False,indent=2 if name=="registry" else None)+"\n",encoding="utf-8")
    print({**summary,"differences":len(summary["differences"])})
    if summary["differences"]:
        raise SystemExit(1)


if __name__=='__main__':
    main()
