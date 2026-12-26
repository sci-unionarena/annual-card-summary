import {test} from 'node:test'
import assert from 'node:assert/strict'
import {exactDraw} from '../src/exact.ts'
test('按张数穷举核对两组门槛、留置第一次抽牌及单组统计',()=>{
  const universe='AABBBCCC'.split('').map((value,id)=>({value,id}))
  function hands(pool:typeof universe,k:number):number[][]{
    if(!k)return [[]]
    return pool.flatMap((v,i)=>hands(pool.slice(i+1),k-1).map(t=>[v.id,...t]))
  }
  for(const h of [2,3,4])for(const a of [0,1,2,3])for(const b of [0,1,2])for(const redraw of [false,true]){
    const hit=(s:number[])=>s.filter(x=>x<2).length>=a&&s.filter(x=>x>=2&&x<5).length>=b
    let total=0,favorable=0
    for(const first of hands(universe,h)){
      for(const second of redraw?hands(universe.filter(v=>!first.includes(v.id)),h):[[]]){
        total++;favorable+=+(hit(first)||(redraw&&hit(second)))
      }
    }
    const answer=exactDraw(8,2,3,h,a,b,redraw)!
    assert.equal(answer.total,BigInt(total))
    assert.equal(answer.favorable,BigInt(favorable))
  }
})
test('牌数不足、非法分组和不可能的事件有不同结果',()=>{
  assert.equal(exactDraw(50,1,0,7)!.fraction,'7 / 50')
  assert.equal(exactDraw(50,1,0,7,1,0,true)!.fraction,'7 / 25')
  assert.equal(exactDraw(13,1,1,7,1,1,true),null)
  assert.equal(exactDraw(50,27,24,7),null)
  assert.equal(exactDraw(50,3,3,7,4,1)!.fraction,'0 / 1')
})
