"""Build and verify an offline text pack. Run after the two official passes.
Uses the existing project checkout, local caches and installed JS dependencies.
"""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import sqlite3
import subprocess
import zipfile

from build_evidence import DATA,ROOT,BASE,read,write,emit,layout
from check_details import read_cache
from verify_registry import reconcile,load_lists


def version_notes(cross):
    pairs=cross["alternate_filters"]
    differ=[x for x in pairs if x.get("details")]
    fields={"effect":"正文","trigger":"触发","category":"类别","ap":"消耗 AP","bp":"基础 BP",
            "generatedEnergy":"产能","needEnergy":"所需能源","attribute":"特征"}
    out=["同号印刷版本复核","",
         f"共核对 {len(pairs)} 对官网筛选结果不同的印刷。其中 {len(differ)} 对的详情字段在忽略空白后仍有差异。",
         "换行、标点和图标文字的不同也会被记录。判断是否改变玩法仍需查阅实际卡面和官方勘误。",
         "本表不包含所有再版与异画的逐字核对。主卡库按首选印刷取值。",
         "官网目录　https://www.unionarena-tcg.com/jp/cardlist/"]
    for pair in differ:
        out+=["",pair["id"]+"　"+pair["first"]+"  /  "+pair["other"]]
        for field,(original,alternate) in pair["details"].items():
            out+=["  "+fields[field],"  首选　"+str(original),"  对照　"+str(alternate)]
        for v in ["first","other"]:
            out.append("  https://www.unionarena-tcg.com/jp/cardlist/detail.php?card_no="+pair[v])
    return "\n".join(out)+"\n"


def verify(db,items,report):
    with sqlite3.connect(db.as_uri()+"?mode=ro",uri=True) as sql:
        def scalar(q):
            return sql.execute(q).fetchone()[0]
        if scalar("PRAGMA integrity_check")!="ok" or sql.execute("PRAGMA foreign_key_check").fetchone():
            raise ValueError("SQLite consistency check failed")
        counts={k:scalar("SELECT COUNT(*) FROM "+k) for k in [
            "official_text","card_text","mentions","numeric_mentions","printed_references",
            "reference_hits","raid_bases","text_coverage","decks"]}
        data=report["text"]["total"]
        assert counts["official_text"]==counts["card_text"]==len(items)==data["total"]
        assert counts["mentions"]==data["spans"]
        assert counts["numeric_mentions"]==data["numbers"]
        assert counts["printed_references"]==data["references"]
        assert counts["text_coverage"]==len(report["text"]["works"])
        assert not scalar("SELECT COUNT(*) FROM card_text WHERE type='AP' OR effect='' OR trigger_text=''")
        assert not scalar("SELECT COUNT(*) FROM current_cards WHERE type!='AP' AND source IN ('索引线索','仅参数')")
        assert not scalar("SELECT COUNT(*) FROM targets WHERE kind='同名候选'")
        assert not scalar("SELECT COUNT(*) FROM (SELECT revision,plan_id,sum(copies) AS n FROM inclusions GROUP BY revision,plan_id HAVING n!=50)")
        for table,label in [("mentions","excerpt"),("numeric_mentions","excerpt"),("printed_references","label")]:
            q=("SELECT COUNT(*) FROM "+table+" JOIN official_text USING(revision,code) "
               "WHERE substr(CASE section WHEN '正文' THEN effect ELSE trigger_text END,start_at+1,end_at-start_at)!="+label)
            assert not scalar(q),table
        records={item["id"]:item for item in items}
        for code,body,trigger,raw in sql.execute("SELECT code,effect,trigger_text,detail_json FROM card_text"):
            item=records.pop(code)
            if item!=json.loads(raw) or body!=item["detail"]["effect"] or trigger!=item["detail"]["trigger"]:
                raise ValueError("mismatched card "+code)
        assert not records
        return counts


def run(*cmd):
    subprocess.run(cmd,check=True,cwd=ROOT)


def package(src,file,entries=None):
    with zipfile.ZipFile(file,"w",compression=zipfile.ZIP_DEFLATED,compresslevel=6) as bundle:
        for path in sorted(src.rglob("*")):
            name=path.relative_to(src)
            if path.is_file() and (not entries or name.parts[0] in entries):
                bundle.write(path,"UA-card-text/"+str(name))
    with zipfile.ZipFile(file) as bundle:
        if bundle.testzip() is not None:
            raise ValueError("bad archive "+str(file))


def main():
    if not __debug__:
        raise RuntimeError("Checks must be enabled.")
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--cache",type=Path,default=BASE/"evidence")
    p.add_argument("--filters",type=Path,default=BASE/"cards")
    p.add_argument("--cross",type=Path,default=BASE/"print-check.json")
    p.add_argument("--out",required=True,type=Path)
    p.add_argument("--derived-from",type=Path,help="Use an archived unpatched card-text batch for the KMY name check")
    options=p.parse_args()
    out=options.out.resolve()
    rows=read(DATA/"cards.json")
    titles={r[0]:r[1] for r in read(DATA/"works.json")}
    if out.exists() and any(out.iterdir()):
        raise FileExistsError(out)
    folder=out/"UA-card-text"
    if options.derived_from:
        from derive_kmy import derive
        old=options.derived_from.resolve()
        reg=read(old/"registry.json")
        cross=read(old/"print-check.json")
        if reg["differences"] or cross["remaining"]:
            raise ValueError("Archived source is incomplete.")
        correction=derive(old,folder)
        report=read(folder/"audit.json")
        items=[json.loads(line) for line in (folder/"card-text.jsonl").read_text(encoding="utf-8").splitlines()]
        assert set(r[0] for r in rows if r[3]!="AP")==set(i["id"] for i in items)
    else:
        reg,rows=reconcile(rows,load_lists(options.filters))
        if reg["differences"]:
            raise ValueError("Reconcile official number lists before building.")
        cross=read(options.cross)
        if cross["remaining"]:
            raise ValueError("Incomplete follow-up pass, see comparison file")
        items,report=layout(rows,read_cache(rows,options.cache),titles,cross)
    assert not report["missing"] and reg["main"]==len(items) and len(titles)==len(report["works"])
    assert reg["jp_total"]==sum(len(x["index"]["prints"]) for x in items)
    folder.mkdir(parents=True,exist_ok=True)
    emit(folder,items,report,titles)
    if options.derived_from:
        assert report["sha256"]==correction["sha256"]
    print("Verified source rows",report["text"]["total"],flush=True)
    write(folder/"registry.json",reg)
    write(folder/"print-check.json",cross)
    (folder/"同号版本差异.txt").write_text(version_notes(cross),encoding="utf-8-sig")
    run("npm","run","bundle:analysis")
    for filename in ["library.cjs","analyze.cjs","card-pool.xlsx"]:
        shutil.copyfile(ROOT/"dist/analysis"/filename,folder/filename)
    (folder/"使用说明.txt").write_text((ROOT/"CARD_TEXT.md").read_text(encoding="utf8"),encoding="utf-8-sig")
    db=folder/"cards.sqlite"
    run("node",str(folder/"library.cjs"),"build",str(db))
    counts=verify(db,items,report)
    for mode,term in [("text","AOT-1-002"),("refs","ARK-1-042"),("body","抽牌"),("trigger","抽牌"),("number","BP<=3000")]:
        result=json.loads(subprocess.check_output(["node",str(folder/"library.cjs"),mode,str(db),term],cwd=ROOT))
        if not (len(result) if isinstance(result,list) else result["total"]):
            raise ValueError("smoke check "+mode)
    print("Verified local analysis",counts,flush=True)
    write(folder/"verification.json",counts)
    package(folder,out/"UA-card-text.zip")
    package(folder,out/"UA-reading.zip",{"作品索引.txt","卡文核验表.txt","无效果卡号.txt","差异与待核卡号.txt","同号版本差异.txt","分作品卡文"})
    deliverables=sorted(out.glob("*.zip"))
    (out/"checksums.txt").write_text("".join(hashlib.sha256(f.read_bytes()).hexdigest()+"  "+f.name+"\n" for f in deliverables),encoding="utf-8")


if __name__=="__main__":
    main()
