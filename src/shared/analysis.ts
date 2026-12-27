import { type Ball, type Game, fresh, deliver } from './cricket'

export function replay(balls:Ball[],seq:number):Game{
 const g=fresh(balls[0].cycle,balls[0].seq-1)
 for(const b of balls){
  if(b.seq>seq)break
  deliver(g,b.outcome,b.timestamp)
 }
 return g
}
export function recap(balls:Ball[]){
 const runs=balls.reduce((sum,b)=>sum+b.runs+b.extras,0)
 const wickets=balls.filter(b=>b.isWicket).length
 const boundaries=balls.filter(b=>b.runs>=4).length
 const featured=balls.find(b=>b.isWicket)??balls.find(b=>b.runs===6)??balls.find(b=>b.runs===4)??balls[0]
 return {runs,wickets,boundaries,featured:featured?.seq,count:balls.length}
}
export type Recap=ReturnType<typeof recap>
