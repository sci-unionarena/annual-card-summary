"""Build the local search and deck index from factual official filter results.

Run in project root after fetch_catalog.py. No card scans, rules pages, or raw
downloads are required by the built app. Display aliases are for search only.
"""
import json, re, os, gzip
from pathlib import Path
from collections import defaultdict, Counter
from opencc import OpenCC
from fetch_catalog import CACHE, RARES, KEYS
ROOT=Path(__file__).resolve().parent.parent
OUT=ROOT/'public/data'
OUT.mkdir(parents=True,exist_ok=True)
src=ROOT/'scripts'
cv=OpenCC('t2s')
def read(f):return json.loads((src/f).read_text(encoding='utf8'))
def simple(t):return re.sub(r'\s|[\U000e0100-\U000e01ef\ufe00-\ufe0f]','',cv.convert(t))
def tidy(t):return re.sub(r'[\U000e0100-\U000e01ef\ufe00-\ufe0f]','',t.strip())
def norm(x):return re.sub(r'★|_p\d+$','',x.split('/')[-1]).replace('_AP','-AP')
def rows(name,optional=False):
    f=CACHE/(name+'.json.gz')
    if optional and not f.exists():return []
    with gzip.open(f,'rt',encoding='utf8') as srcfile:return json.load(srcfile)['rows']

def index(key,span,multiple=False):
    a=defaultdict(list) if multiple else {}
    for k in span:
        for code,title,path in rows(key+str(k)):
            if multiple:a[code].append(k)
            else:
                if code in a: raise ValueError((code,key,k,a[code]))
                a[code]=k
    return a

# The current list view cuts off labels containing some double quotes. The
# stand-alone detail pages, checked by card number, have the intact labels.
special={
 'HIQ-1-067':('「6人」で強い方が強い','六个人一起强，才是真的强'),
 'BLK-1-029':('「潰す」一択だ','只有「击溃」这一个选择'),
 'BLK-1-031':('「好奇心」という名の衝動','名为「好奇心」的冲动'),
 'BLK-1-032':('これが俺の「領域」','这就是我的「领域」'),
}
names=read('names.json')
traits=read('traits.json')
works=[line.split('\t') for line in (src/'works.tsv').read_text(encoding='utf8').splitlines() if line.strip()]
worknames={w[0]:w[1] for w in works}
assert len(worknames)==len(works)
energy_range=[*range(13),13,15,100]
energy=index('energy',energy_range)
allcodes={x:t for k in energy_range for x,t,p in rows('energy'+str(k))}
assert set(allcodes)==set(x for k in [*range(13),'13plus'] for x,t,p in rows('energy'+str(k)))
colors=index('color',range(5),True)
triggers=index('trigger',range(7))
categories=index('type',[1,2])
cost=index('ap',[1,2,3])
generation=index('gen',[0,1,2,3])
bp=index('bp',[*range(0,10500,500),50000])
rare=index('rare',RARES)
skill=index('key',range(len(KEYS)),True)
timing=index('timing',range(5),True)
assert set(energy)==set(colors)==set(cost)
assert not (set(energy)-set(rare))
assert all(len(v) in (1,5) for v in colors.values())
zh={x:r for k in range(5) for x,r,p in rows('tc'+str(k))}
lookup={(norm(x)[:3],simple(allcodes[x])):r for x,r in zh.items() if x in allcodes}
zh_key={norm(x):t for x,t in zh.items()}
tag_map=defaultdict(set)
tag_list=json.loads((CACHE/'traits.json').read_text(encoding='utf8'))
missing=[]
for i,tag in enumerate(tag_list):
    if not (CACHE/('trait'+str(i)+'.json.gz')).exists(): missing.append(i)
    for x,_,_ in rows('trait'+str(i),True):tag_map[norm(x)].add(traits.get(tag,simple(tag)))
if missing:
    print('Still pending',len(missing),'traits')
    if not os.environ.get('PRELIMINARY'):raise RuntimeError('Run fetch_catalog.py traits first')
main=defaultdict(list)
for code in allcodes:main[norm(code)].append(code)
aps=defaultdict(list)
for code,title,path in rows('type3'):
    aid=norm(code)
    if aid[:3] in worknames:aps[aid].append(code)
TRIGGER=['GET','COLOR','DRAW','ACTIVE','RAID','FINAL','SPECIAL']
LABELS=['突袭','二次攻击','二次防御','冲击 1','冲击 2','冲击 3','冲击 4','冲击 +1','冲击 +3','冲击无效','移动','伤害 2','伤害 3','伤害 7','伤害 +1','狙击']
TIMING=['登场时','攻击时','退场时','防御时','启动主要']
# Common names that differ between editions, plus aliases used by players.
alt={'里维':'利威尔 兵长 利维','艾连':'艾伦','叶卡':'耶格尔','阿卡曼':'阿克曼','阿尔敏':'阿明','亚妮':'阿尼','莱纳':'莱纳','莎夏':'萨莎','米卡莎':'三笠','绫波零':'绫波丽','阿斯卡':'明日香','亚斯卡':'明日香','明日香':'阿斯卡','碇真嗣':'碇真治','初号机':'一号机','二号机':'2号机','2号机':'二号机','雾嶋':'雾岛','阿米娅':'amiya 兔兔','凯尔希':'kaltsit 凯尔西','塔露拉':'talulah','能天使':'exusiai','德克萨斯':'texas','霜星':'frostnova','煌':'blaze','迷迭香':'rosmontis','弑君者':'弑君者','御茶子':'丽日茶子','西索':'hisoka','埼玉':'琦玉','小杰':'gon 冈','筿泽':'筱泽','路修':'鲁鲁修','朱雀':'suzaku','五条悟':'五条 5t5 gojo','宿傩':'两面宿傩','狗卷棘':'狗卷','利姆鲁':'萌王','优哈巴哈':'友哈巴赫','优谷拉姆':'雨葛兰','鲁路修':'鲁鲁修','孙振宇':'程肖宇','水筿旬':'程肖宇 成振宇','水篠旬':'程肖宇 成振宇','流萤':'萤','有马贵将':'有马贵将','成振宇':'程肖宇','小樱':'樱','战栗的龙卷':'龙卷','赤霄·拔刀':'赤霄拔刀','应急理智加强剂':'理智恢复剂 初级理性回复剂'}
def name_for(i,key):
    s=i[:3]
    raw=tidy(allcodes[key])
    if i in special:return special[i][1],special[i][0],''
    alias=names.get(s,{}).get(simple(raw))
    tc=zh.get(key) or zh_key.get(i) or lookup.get((s,simple(raw)))
    n=(cv.convert(tc).strip() if tc else alias or simple(raw)).replace('・','·')
    if s=='KMR' and alias and simple(raw).startswith('仮面ライダー') and not n.startswith('假面骑士'):n='假面骑士'+n
    if s=='SLG':n=n.replace('水筿旬','水篠旬')
    n=re.sub(r'(?<=[\u3400-\u9fff])\s+(?=[\u3400-\u9fff])','',n)
    assert n and raw,(i,key)
    extra=[v for k,v in alt.items() if k in n and v not in n]
    if tc and tc!=n:extra.append(tc)
    return n,raw,' '.join(extra)
def priority(k):
    p=k.split('/')[0]
    return ('_p' in k or '★' in k,{'UA':0,'EX':1,'PC':2}.get(p[:2],5) if p.endswith('BT') else 3 if p.endswith('ST') else 4 if p.endswith('DC') else 5 if p.endswith('NC') else 6,p,k)
def printings(keys,ap=False):
    return [[k,'AP' if ap else rare[k],int(k in zh)] for k in sorted(keys,key=priority)]

records=[]
for i in sorted(main):
    ks=sorted(main[i],key=priority)
    primary=ks[0]
    assert i[:3] in worknames and re.fullmatch('[A-Z0-9]{3}-[0-9P]-[0-9]{3}',i)
    kind=categories.get(primary,0)
    typ=['角色','场地','事件'][kind]
    assert (primary in bp)==(kind==0),(primary,kind,bp.get(primary))
    title,original,alias=name_for(i,primary)
    color='全' if len(colors[primary])==5 else '红蓝黄绿紫'[colors[primary][0]]
    ap=cost[primary]
    tags=sorted(tag_map[i])
    generated=generation.get(primary,0)
    if primary=='EX09BT/TSK-2-071':generated=2
    skill_ids=sorted(set(y for x in ks for y in skill[x]))
    timing_ids=sorted(set(y for x in ks for y in timing[x]))
    trigger=TRIGGER[triggers[primary]] if primary in triggers else ''
    data=[i,title,original,typ,color,energy[primary],ap,bp.get(primary,0),generated,trigger,tags,[LABELS[k] for k in skill_ids]+[TIMING[k] for k in timing_ids],printings(ks),alias]
    records.append(data)
for i in sorted(aps):
    records.append([i,'行动点卡 '+i.split('-')[-1][2:],'アクションポイントカード','AP','',0,0,0,0,'',[],[],printings(aps[i],True),'行动值 AP卡'])
def write_json(name,data):
    (OUT/name).write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')),encoding='utf8')
write_json('cards.json',records)
write_json('works.json',works)
print('JP results',len(allcodes),'TW labels',len(zh),'unique main',len(main),'AP',len(aps),'works',len(works),'traits',len(tag_map))
print('unconverted labels',[(k,n) for k,n,*_ in records if re.search(r'[ぁ-ゖァ-ヺ]',n)][:12])
