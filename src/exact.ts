// Combinatorial draws from disjoint groups of physical cards. No simulation.
import {tally,type Catalog,type Deck} from './cards.ts'
type Odds={favorable:bigint;total:bigint;fraction:string;ratio:number}
export type Groups={a:string[];b:string[];minA:number;minB:number;draw:number;retry:boolean}
export function ways(n:number,k:number){
  if(k<0||n<0||k>n)return 0n
  let result=1n
  for(let i=1;i<=Math.min(k,n-k);i++)result=result*BigInt(n+1-i)/BigInt(i)
  return result
}
export function answer(favorable:bigint,total:bigint):Odds{
  let a=favorable,b=total
  while(b){const m=a%b;a=b;b=m}
  return {favorable,total,fraction:(favorable/a)+' / '+(total/a),ratio:Number(favorable)/Number(total)}
}
export function exactDraw(n:number,a:number,b:number,h:number,minA=1,minB=0,retry=false):Odds|null{
  if(![n,a,b,h,minA,minB].every(Number.isSafeInteger)||Math.min(n,a,b,h,minA,minB)<0||h<1||h>25||n>50000||a+b>n||n<h*(retry?2:1))return null
  const choices=new Map<number,bigint>()
  function pick(t:number,k:number){
    if(t<k||k<0)return 0n
    const key=t*32+k
    if(!choices.has(key))choices.set(key,ways(t,k))
    return choices.get(key)!
  }
  const single=(n:number,a:number,b:number)=>{
    let sum=0n
    if(!minA&&!minB)return pick(n,h)
    if(!minB||!minA){
      const target=minB?b:a
      for(let i=minA||minB;i<=Math.min(h,target);i++)sum+=pick(target,i)*pick(n-target,h-i)
    }else for(let i=minA;i<=Math.min(h-minB,a);i++)for(let j=minB;j<=Math.min(h-i,b);j++)
      sum+=pick(a,i)*pick(b,j)*pick(n-a-b,h-i-j)
    return sum
  }
  const first=single(n,a,b)
  if(!retry)return answer(first,pick(n,h))
  // Set the full first hand aside. A failed hand can contain some targets.
  let count=first*pick(n-h,h)
  for(let i=0;i<=Math.min(a,h);i++)for(let j=0;j<=Math.min(b,h-i);j++){
    if(i>=minA&&j>=minB)continue
    const ways=pick(a,i)*pick(b,j)*pick(n-a-b,h-i-j)
    if(ways)count+=ways*single(n-h,a-i,b-j)
  }
  return answer(count,pick(n,h)*pick(n-h,h))
}
export function printChance(o:Odds|null){
  if(!o)return '—'
  const result=(100*o.ratio).toFixed(2)
  if(result==='100.00'&&o.favorable<o.total)return '>99.99%'
  if(result==='0.00'&&o.favorable>0n)return '<0.01%'
  return result+'%'
}
export function mainGroups(db:Catalog,g:Groups){
  const valid=(key:string)=>{const card=db.byId.get(key);return !!card&&card.kind!=='AP'}
  return {...g,a:g.a.filter(valid),b:g.b.filter(valid)}
}
export function exactPanel(db:Catalog,d:Deck,g:Groups){
  g=mainGroups(db,g)
  const stats=tally(db,d),ids=new Set(stats.entries.filter(x=>x.card.kind!=='AP').map(x=>x.card.id))
  if(g.a.some(id=>g.b.includes(id)))throw Error('两组不可重复选同一卡号')
  const copies=(list:string[])=>[...new Set(list)].reduce((n,id)=>n+(ids.has(id)?d.cards[id]:0),0)
  const a=copies(g.a),b=copies(g.b),n=stats.total
  const start=exactDraw(n,stats.producers,0,g.draw,1,0,g.retry)
  const triggers=exactDraw(n,stats.triggered,0,g.draw,1,0,g.retry)
  const custom=g.a.length||g.b.length?exactDraw(n,a,b,g.draw,g.a.length?g.minA:0,g.b.length?g.minB:0,g.retry):null
  return {a,b,n,zero:stats.producers,hit:stats.triggered,custom,start,triggers}
}
