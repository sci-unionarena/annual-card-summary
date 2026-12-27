import {other,sameAction,type Board,type Setup} from './battle.ts'
import {decide,type Advice,type Lesson} from './coach.ts'
import {stateKey} from './policy.ts'
import {simulationView} from './decisionLab.ts'

// This is a present-day comparison, never a reconstruction of historical advice.
// Use the original style and strategy. Deep play may sample the public roster
// minus plays already made, but has no seed, pile order or actual rival hand.
function visible(setup:Setup,position:Board){
  const {policy,board}=simulationView(setup,position)
  policy.thinking=setup.thinking
  if(policy.thinking){
    const rival=other(board.turn)
    policy.sides[rival].tokens=setup.sides[rival].tokens
    for(const i of [0,1])board.state[i].priorPlays=position.state[i].priorPlays
  }
  return {policy,board}
}

export function reviewLessons(setup:Setup,position:Board,lessons:Lesson[]){
  if(position.over)throw Error('请选择行动前的局面')
  const {policy,board}=visible(setup,position)
  const active=lessons.slice(0,180)
  const key=stateKey(policy,board)
  const exact=active.findIndex(l=>l.position===key)
  const plain=decide({...policy,trained:false},board,[])
  const trained={...policy,trained:true}
  const ranked=active.length?decide(trained,board,active):plain
  const before=plain[0],after=ranked[0]
  const affected=ranked.filter(r=>r.bias!==0).length
  const changed=!sameAction(before.a,after.a)
  const hit=after.exact?'exact':affected?'similar':exact>=0?'unavailable':'none'

  // The first exact instruction overrides all other samples. Otherwise try
  // every omission, because even a weighted negative preference may matter.
  // Yield between trials so the caller can stop when the user moves on.
  function* trials(){
    for(let i=0;i<active.length;i++){
      if(exact>=0&&i!==exact)continue
      const rest=active.filter((_,j)=>j!==i)
      const without=rest.length?decide(trained,board,rest)[0]:before
      yield {index:i,lesson:active[i],without,changed:!sameAction(after.a,without.a)}
    }
  }
  return {before,after,affected,changed,hit,exact:active[exact] as Lesson|undefined,
    count:active.length,trialCount:exact>=0?1:active.length,trials} as const
}

export type LessonComparison=ReturnType<typeof reviewLessons>
export type LessonTrial={index:number;lesson:Lesson;without:Advice;changed:boolean}
