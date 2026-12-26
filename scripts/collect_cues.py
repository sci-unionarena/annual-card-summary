"""Index selected factual text matches on the public card catalogue.

Only short human-labelled indicators are shipped. Matches do not establish
who can play a card, whether the clause is optional, or whether it appears
in a trigger or the main text. Keep them distinct from complete interpretations.
"""
from pathlib import Path
from collections import Counter
import json,re
import fetch_catalog as fc
phrases=[
 ('自分の場外から','从己方场外取牌'),
 ('自分の山札の上から','查看或处理牌库顶'),
 ('自分の手札から','从己方手牌操作'),
 ('手札を1枚場外に置く','弃 1 张手牌'),
 ('自分の場にアクティブで登場','激活登场'),
 ('自分の場にレストで登場','休息登场'),
 ('相手のフロントLのキャラを','以对手前线角色为对象'),
 ('レストにしてもよい','可选择休息'),
 ('アタック終了時','攻击结束时'),
 ('カードを2枚引く','抽 2 张'),
 ('カードを1枚引く。その後','抽 1 张后继续处理'),
 ('相手のターン中','对方回合中'),
 ('自分のターン中','己方回合中'),
 ('このキャラはアタックできない','攻击受限'),
 ('このキャラはブロックできない','防御受限'),
 ('入れ替える','交换位置或卡牌'),
 ('山札の下に置く','置于牌库底'),
 ('ターン1','回合次数限制'),
 ('次の相手の','涉及对方下一次时机'),
 ('手札に戻す','返回手牌'),
 ('BPを','涉及 BP 数值'),
 ('BP-','BP 下降'),
 ('自分の場にある','检查己方场上'),
 ('レイド元','涉及突袭底牌'),
]
out=Path(__file__).resolve().parents[1]/'public/data'
def normalize(code):return re.sub(r'★|_p\d+$','',code.split('/')[-1]).replace('_AP','-AP')
if __name__=='__main__':
    data=json.loads((out/'cards.json').read_text())
    real={r[0] for r in data if r[3]!='AP'}
    a={}
    try:
        for i,(term,label) in enumerate(phrases):
            ids={normalize(x) for x,_,_ in fc.query('cue-'+str(i),{'freewords':term})}&real
            for idx in sorted(ids):a.setdefault(idx,[]).append(i)
            print(label,len(ids),sum(1 for n in ids if n.startswith('ARK-')),flush=True)
        val={'labels':[x[1] for x in phrases],'byCard':a}
        (out/'cues.json').write_text(json.dumps(val,ensure_ascii=False,separators=(',',':'))+'\n')
        print('Unique cards',len(a),'matches',sum(map(len,a.values())),flush=True)
    finally:
        if fc.session:fc.session.close()
