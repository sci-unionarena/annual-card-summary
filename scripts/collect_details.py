"""Resumable local, text-only evidence for every distinct number of the catalogue.
One official printing per ID. Reads traditional Chinese if indexed, Japanese otherwise.
Does not retrieve images, rulings or embedded resources. Keep cache outside public/.
"""
from __future__ import annotations
import argparse
import collections
import concurrent.futures
import datetime
import email.utils
import json
import os
from pathlib import Path
import re
import sys
import threading
import time
from urllib.parse import quote

import httpx
from lxml import html

ROOT=Path(__file__).resolve().parent.parent
DEFAULT=Path(os.environ.get("UA_EVIDENCE",ROOT.parent/"scratch"/"evidence"))
FIELDS="effect trigger needEnergy ap bp attribute generatedEnergy category".split()


def url_for(pr,lang):
    return f'https://www.unionarena-tcg.com/{lang}/cardlist/detail_iframe.php?card_no='+quote(pr,safe="/")


def flatten(node):
    for element in node.xpath('.//img|.//br'):
        if element.tag=='img':
            alt=element.get("alt","").strip()
            if not alt:
                raise ValueError("missing icon label "+element.get("src","").split("/")[-1])
            value="【"+alt+"】"
        else:
            value=" / "
        element.tail=value+(element.tail or "")
    return ' '.join(node.text_content().split())


def parse(content,pr,is_ap):
    doc=html.fromstring(content.decode("utf-8"))
    code=doc.xpath('normalize-space(//span[@class="cardNumData"])')
    if code!=pr:
        # The public label omits the parallel suffix. Match both the base
        # number and the exact asset identifier in the HTML, without loading it.
        sources=doc.xpath('//dd[@class="cardDataImgCol"]/img/@src')
        expected=pr.replace("/","_")+".png"
        if (code!=re.sub(r"_p\d+$","",pr) or
            not any(src.split("?")[0].split("/")[-1]==expected for src in sources)):
            raise ValueError("expected "+pr+", got "+repr(code))
    result={}
    if code!=pr:
        result["shown"]=code
    for field in FIELDS:
        node=doc.xpath('//dl[contains(concat(" ",normalize-space(@class)," ")," '+field+'Data ")]/dd')
        if len(node)>1:
            raise ValueError("ambiguous "+field)
        if node:
            result[field]=flatten(node[0])
    if not is_ap and not all(result.get(k) for k in ("effect","trigger","ap","category")):
        raise ValueError("incomplete detail "+str([k for k in FIELDS if not result.get(k)]))
    return result


class Gate:
    def __init__(self,delay):
        self.lock=threading.Lock()
        self.delay=delay
        self.next=0.
        self.stop=False

    def wait(self):
        while True:
            with self.lock:
                if self.stop:
                    raise RuntimeError('access denied, stopping')
                delta=self.next-time.monotonic()
                if delta<=0:
                    self.next=time.monotonic()+self.delay
                    return
            time.sleep(min(delta,5))

    def pause(self,header,status):
        try:
            pause=float(header)
        except (TypeError,ValueError):
            try:
                pause=email.utils.parsedate_to_datetime(header).timestamp()-time.time()
            except (ValueError,TypeError,AttributeError):
                pause=60
        with self.lock:
            self.delay=min(10,max(0.6,self.delay*1.5)) if status==429 else max(self.delay,0.4)
            self.next=max(self.next,time.monotonic()+max(30,pause))
        print(timestamp(),"server busy",status,"pause seconds",max(30,pause),"throttling",self.delay,flush=True)


def timestamp():
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")


def save(path,obj):
    tmp=path.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj,ensure_ascii=False,separators=(",",":")),encoding="utf-8")
    tmp.replace(path)


def options(row):
    for code,_,tc in row[12]:
        if tc:
            yield code,"tc"
        yield code,"jp"


def valid(obj,row):
    if obj.get("url") not in {url_for(p,l) for p,l in options(row)}:
        return False
    if row[3]=="AP":
        return obj.get("id")==row[0] and obj.get("printing") in [p[0] for p in row[12]]
    return all(obj.get(k) for k in ("effect","trigger","ap"))


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache",type=Path,default=DEFAULT)
    parser.add_argument("--seed",type=Path)
    parser.add_argument("--works",nargs="+")
    parser.add_argument("--limit",type=int)
    parser.add_argument("--interval",type=float,default=.5)
    parser.add_argument("--connections",type=int,default=3,choices=range(1,7))
    parser.add_argument("--catalog",type=Path,default=ROOT/"public"/"data"/"cards.json")
    args=parser.parse_args()
    rows=json.loads(args.catalog.read_text(encoding="utf-8"))
    rows=[row for row in rows if row[3]!="AP"]
    if args.works:
        rows=[r for r in rows if r[0].split('-')[0] in args.works]
    root=args.cache
    root.mkdir(parents=True,exist_ok=True)
    gate=Gate(max(.2,args.interval))
    ids=set()
    todo=[]
    counts=collections.Counter()
    for row in rows:
        key=row[0]
        if not re.fullmatch(r'[\w-]+',key) or key in ids:
            raise ValueError(key)
        ids.add(key)
        path=root/(key+'.json')
        for base in [root,args.seed]:
            if not base or not (base/path.name).exists():
                continue
            try:
                d=json.loads((base/path.name).read_text(encoding="utf-8"))
                if valid(d,row):
                    if base!=root:
                        save(path,d|{"id":key,"printing":d["url"].split('=')[-1],"seeded":True})
                    counts["cached"]+=1
                    break
            except (ValueError,TypeError):
                continue
        else:
            todo.append(row)
    if args.limit is not None:
        todo=todo[:args.limit]
    start=time.monotonic()

    def record(row):
        key=row[0]
        errors=[]
        for pr,lang in options(row):
            url=url_for(pr,lang)
            for attempt in range(4):
                gate.wait()
                try:
                    response=client.get(url)
                    if response.status_code in (401,403):
                        gate.stop=True
                        raise RuntimeError(f"access denied for {url}")
                    if response.status_code in (429,503):
                        gate.pause(response.headers.get('Retry-After'),response.status_code)
                    response.raise_for_status()
                    data=parse(response.content,pr,row[3]=='AP')
                    save(root/(key+'.json'),data|dict(id=key,printing=pr,url=url,collected=timestamp()))
                    return key,None
                except ValueError as ex:
                    errors.append(str(ex))
                    break
                except httpx.HTTPError as ex:
                    errors.append(str(ex)[:160])
                    if isinstance(ex,httpx.HTTPStatusError) and ex.response.status_code==404:
                        break
                    time.sleep(2**attempt)
        return key,errors

    def update():
        info=dict(time=timestamp(),target=len(rows),queued=len(todo),elapsed=round(time.monotonic()-start),**counts)
        save(root/"_status.json",info)
        print(info,flush=True)

    update()
    with httpx.Client(timeout=24,headers={"User-Agent":"DeckLibrary/2.0 (personal card data indexing; text only)"}) as client, \
            concurrent.futures.ThreadPoolExecutor(max_workers=args.connections) as executor, \
            (root/"_failures.jsonl").open("a",encoding="utf-8") as failures:
        for index,(key,error) in enumerate(executor.map(record,todo,buffersize=12) if sys.version_info>=(3,14) else executor.map(record,todo),1):
            if error:
                counts["failed"]+=1
                print(json.dumps([timestamp(),key,error],ensure_ascii=False),file=failures,flush=True)
            else:
                counts["ok"]+=1
            if index in (1,5,15) or index%50==0:
                update()
            if index>=15 and counts["failed"]>index*.7:
                gate.stop=True
                raise RuntimeError("many invalid pages, inspect cache log")
    update()
    return 1 if counts["failed"] else 0


if __name__=="__main__":
    sys.exit(main())
