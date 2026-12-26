"""Read public card-list result indexes from the official UNION ARENA catalogue.

Keep only short labels, identity, and official URL keys. No art or page copies.
Python 3.11+, httpx & lxml. Reruns reuse the compressed local query cache.
"""
from pathlib import Path
from urllib.parse import urlencode, unquote, parse_qs, urlsplit
from lxml import html
import httpx, time, gzip, json, os, re, ssl, sys, argparse

CACHE=Path(os.environ.get('CARD_CACHE','../scratch/cards'))
CACHE.mkdir(parents=True,exist_ok=True)
URL='https://www.unionarena-tcg.com/{}/cardlist/?search=true&'
MAX_ROWS=2000
PAUSE=0.85
TRIGGERS=['ゲット','カラー','ドロー','アクティブ','レイド','ファイナル','スペシャル']
KEYS=['レイド','2回アタック','2回ブロック','インパクト（1）','インパクト（2）','インパクト（3）','インパクト（4）','インパクト（+1）','インパクト（+3）','インパクト無効','ステップ','ダメージ（2）','ダメージ（3）','ダメージ（7）','ダメージ（+1）','狙い撃ち']
COLORS=['赤','青','黄','緑','紫']
TYPES=['キャラクター','フィールド','イベント','アクションポイント']
RARES=['SR','R','U','C','PcSR','PcR','PcC','UR','SP','PR','OBC']
session=None

def fetch(url):
    global session
    if session is None:
        session=httpx.Client(timeout=45,verify=ssl.create_default_context(),headers={'User-Agent':'DeckLibrary/1.0 (personal public card index; low frequency)'})
    for attempt in range(4):
        try:
            time.sleep(PAUSE if not attempt else 5*attempt)
            r=session.get(url)
            if r.status_code==429:
                time.sleep(max(30,int(r.headers.get('Retry-After','60'))))
                continue
            if r.status_code>=500 and attempt<3:continue
            r.raise_for_status()
            return r.content
        except httpx.TransportError as e:
            print(type(e).__name__,e,flush=True)
            if attempt==3:raise
    raise RuntimeError('Service busy; try again later.')

def read_page(content):
    root=html.fromstring(content.decode('utf-8'))
    count=int(root.xpath('string(//span[@class="searchCount"])'))
    links=root.xpath('//li[@class="cardImgCol"]/a')
    result=[]
    for link in links:
        img=link.find('img')
        code=parse_qs(urlsplit(link.get('href')).query)['card_no'][0]
        label=img.get('alt').strip().split(' ',1)
        title=label[-1].strip() if len(label)>1 else ''
        path=img.get('data-src','').split('?')[0].split('/')[-1]
        result.append([code,title,path])
    if count!=len(result) and (len(result) or count<=MAX_ROWS):
        raise ValueError(f'Incomplete result {len(result)}/{count}')
    return count,result

def query(name,params,lang='jp'):
    path=CACHE/(name+'.json.gz')
    url=URL.format(lang)+urlencode(params)
    if path.exists():
        with gzip.open(path,'rt',encoding='utf8') as f:
            obj=json.load(f)
            if obj['url']==url:return obj['rows']
    count,rows=read_page(fetch(url))
    print(name,count,flush=True)
    if count and not rows:
        # Server shows a count but hides results above 2,000. Narrow the public
        # search by a disjoint property so no individual card pages are needed.
        if 'needEnergy_min' in params and 'needEnergy_max' in params:
            groups=[{'color[]':c} for c in COLORS]
        elif 'categories[]' in params and params['categories[]']==TYPES[0]:
            groups=[{'needEnergy_min':lo,'needEnergy_max':hi} for lo,hi in [(0,0),(1,1),(2,2),(3,3),(4,4),(5,5),(6,100)]]
        else:
            groups=[{'needEnergy_min':lo,'needEnergy_max':hi} for lo,hi in [(0,2),(3,4),(5,100)]]
        for n,group in enumerate(groups):
            if set(group)&set(params):
                raise ValueError(f'Too many in {params}')
            rows += query(name+'-'+str(n),params|group,lang)
        # A few promotional cards appear in every colour filter.
        rows = list({row[0]: row for row in rows}.values())
        if len(rows)!=count:
            raise ValueError(f'Missing results for {name} {len(rows)}/{count}')
    tmp=path.with_suffix('.temp')
    with gzip.open(tmp,'wt',encoding='utf8') as f:
        json.dump({'url':url,'rows':rows}, f, ensure_ascii=False,separators=(',',':'))
    tmp.replace(path)
    return rows

def run(steps):
    if 'extras' in steps:
        for i,term in enumerate(['何枚でも','デッキに','枚まで入れ','枚まで入れる','枚までデッキ','枚まで入れて','枚まで入れることができる']):
            query('copyrule'+str(i),{'freewords':term})
        for i in (13,15,100):query(f'energy{i}',{'needEnergy_min':i,'needEnergy_max':i})
        query('bp50000',{'bp_min':50000,'bp_max':50000})
        query('ap1',{'ap[]':1})
        query('gen1',{'energyNum[]':1})
        for i,term in enumerate(['登場時','アタック時','退場時','ブロック時','起動メイン','レイドトリガー']):
            query('timing'+str(i),{'freewords':term})
    if 'traits' in steps:
        path=CACHE/'traits.json'
        if not path.exists():
            root=html.fromstring(fetch('https://www.unionarena-tcg.com/jp/cardlist/?search=true').decode('utf8'))
            values=[v for v in root.xpath('//select[@name="attribute"]/option/@value') if v]
            path.write_text(json.dumps(values,ensure_ascii=False),encoding='utf-8')
        for i,term in enumerate(json.loads(path.read_text())):
            query('trait'+str(i),{'attribute':term})
    if 'tc' in steps:
        for idx,c in enumerate(['紅','藍','黃','綠','紫']):
            query(f'tc{idx}',{'color[]':c},'tc')
    if 'core' in steps:
        for i in range(13):
            query(f'energy{i}',{'needEnergy_min':i,'needEnergy_max':i})
        query('energy13plus',{'needEnergy_min':13,'needEnergy_max':100})
        for idx,c in enumerate(COLORS):query(f'color{idx}',{'color[]':c})
        for idx,t in enumerate(TRIGGERS):query(f'trigger{idx}',{'triggerEffectType':t})
        for idx in (1,2,3):query(f'type{idx}',{'categories[]':TYPES[idx]})
        for v in (2,3):query(f'ap{v}',{'ap[]':v})
        for v in (0,2,3):query(f'gen{v}',{'energyNum[]':v})
        for idx in RARES:query(f'rare{idx}',{'rare[]':idx})
    if 'bp' in steps:
        for i in range(0,10500,500):
            query(f'bp{i}',{'bp_min':i,'bp_max':i})
        for k,lo,hi in [('odd',1,499),('high',10001,50000)]:
            query('bp'+k,{'bp_min':lo,'bp_max':hi})
    if 'keys' in steps:
        for idx,v in enumerate(KEYS):query(f'key{idx}',{'keyeffect':v})

if __name__=='__main__':
    try:
        run(sys.argv[1:] or ['tc','core','bp','keys'])
    finally:
        if session:session.close()
