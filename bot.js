/* Mandate bots: choose one action at a time for the player whose turn it is.
   Hard bots look one move ahead with a position score; Easy bots play loosely. */
import {persuadable,scandalZones,holderOf,BK,BLOCS,CHOICES,PK,ZI,ZONES,CELLZ,ZONE_PAY,POWER_MAX,THROW_COST,
  apply,canBuy,canGerry,gerryTargets,incomeOf,isPower,legalCells,limitOf,likes,recountTargets,
  defectable,reserveTotal,scores,total,tradeCost} from "./rules.js";

const R=Math.random;
const pick=a=>a[Math.floor(R()*a.length)];
const VOTER_BLOCS=["lib","bus","wrk","con"];

/* how good a position is for player p: likely territory points, minus the best rival's, plus income */
function evaluate(st,p){
  const n=st.players.length,val=new Array(n).fill(0),won=scores(st);
  for(let q=0;q<n;q++)val[q]+=won[q];
  const empty=st.cells.filter(v=>v===null).length;
  for(const z of Object.keys(ZI)){
    if(holderOf(st,z)>=0)continue;/* already counted in scores() */
    const cells=ZI[z],e=cells.filter(i=>st.cells[i]===null).length,k=1.6/Math.sqrt(e+1);
    const w=st.players.map((_,q)=>Math.exp(k*cells.filter(i=>st.cells[i]===q).length));
    const sum=w.reduce((a,b)=>a+b,0)+Math.exp(0);/* the "+1" stands for a deadlock or a late arrival */
    for(let q=0;q<n;q++)val[q]+=ZONES[z][1]*w[q]/sum;
  }
  const rivals=val.filter((_,q)=>q!==p),best=rivals.length?Math.max(...rivals):0;
  const incomeWeight=Math.min(3,empty/(8*n));/* income matters most early */
  return val[p]-best+incomeWeight*incomeOf(st,p);
}
const tryApply=(st,a)=>{try{return apply(st,a)}catch(e){return null}};

/* the bloc this bot is building around: where it already has the most voters at home, else the given favourite */
function focusBloc(st,p,fav){
  let best=fav,bestN=-1;
  for(const k of VOTER_BLOCS){const n=BLOCS[k][3].reduce((s,z)=>s+ZI[z].filter(i=>st.cells[i]===p&&st.blocs[i]===k).length,0)+st.players[p].reserve[k];
    if(n>bestN||(n===bestN&&k===fav)){best=k;bestN=n}}
  return bestN>0?best:fav;
}

function answer(st,p,fav,hard){
  const c=CHOICES[st.card];if(!hard&&R()<.5)return{type:"answer",opt:R()<.5?0:1};
  const want=BLOCS[focusBloc(st,p,fav)][2],me=st.players[p];
  const score=j=>(want.includes(c[j][1])?2:0)-me.res[c[j][1]]*.1;
  return{type:"answer",opt:score(2)>score(1)?1:0};
}

function discard(st,p,fav){
  const me=st.players[p],c=tradeCost(st,p),want=BLOCS[focusBloc(st,p,fav)][2];
  if(st.need>=c-1&&total(me.res)>=c){
    const r={...me.res},give=[];
    for(let i=0;i<c;i++){const k=PK.filter(k=>r[k]>0).sort((a,b)=>(want.includes(a)-want.includes(b))||r[b]-r[a])[0];r[k]--;give.push(k)}
    return{type:"trade",give,get:want.reduce((a,k)=>me.res[k]<me.res[a]?k:a)};
  }
  return{type:"discard",res:PK.filter(k=>me.res[k]>0).sort((a,b)=>(want.includes(a)-want.includes(b))||me.res[b]-me.res[a])[0]};
}

/* best single board move (place, gerrymander or power) by look-ahead; null if nothing beats standing still */
function bestBoardMove(st,p,fav,hard){
  const me=st.players[p],base=evaluate(st,p),moves=[];
  /* placements: one candidate slot per territory, per bloc in reserve */
  for(const k of BK)if(me.reserve[k]>0){
    const seen=new Set();for(const i of legalCells(st)){const z=CELLZ[i];if(seen.has(z))continue;seen.add(z);moves.push({type:"place",cell:i,bloc:k})}
  }
  if(canGerry(st,p))st.cells.forEach((v,i)=>{if(v===null)return;const seen=new Set();for(const t of gerryTargets(st,i,p)){if(seen.has(CELLZ[t]))continue;seen.add(CELLZ[t]);moves.push({type:"gerry",from:i,to:t})}});
  for(const k of me.powers){if(st.fx[k])continue;
    if(k==="appeal"){if(st.cells.some((v,i)=>v===p&&st.blocs[i]==="ind"))for(const b of VOTER_BLOCS)moves.push({type:"power",pw:k,bloc:b})}
    else if(k==="recount"){st.cells.forEach((v,i)=>{const t=recountTargets(st,i,p);if(t.length)moves.push({type:"power",pw:k,from:i,to:t[0]})})}
    else if(k==="defect"){for(const z of Object.keys(ZI)){const d=defectable(st,z,p);if(d.length)moves.push({type:"power",pw:k,cells:d.slice(0,3)})}}
    else if(k==="scandal"){for(const z of scandalZones(st,p))moves.push({type:"power",pw:k,zone:z})}
    else if(k==="payday"){if(incomeOf(st,p)>=2)moves.push({type:"power",pw:k})}
    else if(k==="redistrict"){if(st.cells.some(v=>v===null))moves.push({type:"power",pw:k})}
    else if(k==="discount"){if(st.market.filter(v=>v&&!isPower(v)).length>=2)moves.push({type:"power",pw:k})}
  }
  /* persuasion: one opponent voter a turn, where we already have a voter */
  if(!st.persuaded)for(const i of persuadable(st,p).slice(0,40))moves.push({type:"persuade",cell:i});
  if(!moves.length)return null;
  if(!hard){/* easy: mostly random placements, the odd sensible move */
    const places=moves.filter(m=>m.type==="place");
    if(places.length&&R()<.6)return pick(places);
  }
  let best=null,bestV=-Infinity,bestPlace=null,bestPlaceV=-Infinity;
  for(const m of moves){const n=tryApply(st,m);if(!n)continue;
    let v=evaluate(n,p);
    if(m.type==="power"&&(m.pw==="redistrict"||m.pw==="discount"))v=base+.3;/* enabling powers: worth playing when held */
    if(m.type==="persuade")v-=1.2;/* it costs 3 points: only worth it when it really changes a territory */
    if(m.type==="place"){if(v>bestPlaceV){bestPlaceV=v;bestPlace=m}continue}
    if(v>bestV){bestV=v;best=m}}
  /* a gerrymander or power must clearly beat the best placement (or standing still); otherwise place */
  if(best&&bestV>Math.max(base,bestPlaceV)+.2)return best;
  return bestPlace;
}

/* what to buy: the card that most improves the position once placed, or a sealed power now and then */
function bestBuy(st,p,fav,hard){
  const me=st.players[p],disc=st.fx.discount?2:0,focus=focusBloc(st,p,fav);
  const ok=st.market.map((v,i)=>v&&canBuy(me.res,v,disc)&&!(isPower(v)&&me.powers.length>=POWER_MAX)?i:-1).filter(i=>i>=0);
  if(!ok.length)return null;
  if(!hard)return R()<.85?{type:"buy",idx:pick(ok)}:null;
  const value=i=>{const v=st.market[i];
    if(isPower(v))return me.powers.length<2&&st.cells.filter(c=>c===null).length>20?2.2:0;
    const home=BLOCS[v.bloc][3].filter(z=>!(z in st.won)&&ZI[z].some(c=>st.cells[c]===null)).length;
    return v.n*(v.bloc===focus?1.6:v.bloc==="ind"?.8:home?1.1:.7)/v.price*3;
  };
  ok.sort((a,b)=>value(b)-value(a));
  return value(ok[0])>0?{type:"buy",idx:ok[0]}:null;
}

/* one step for the current player; returns an action for apply() */
export function botMove(st,level="hard",fav="con"){
  const p=st.turn,me=st.players[p],hard=level==="hard";
  if(st.phase==="answer")return answer(st,p,fav,hard);
  if(st.phase==="discard")return discard(st,p,fav);
  /* act: board moves first (placements, gerrymanders, powers), then shopping, then end */
  if(reserveTotal(me)>0||canGerry(st,p)||me.powers.some(k=>!st.fx[k])||(!st.persuaded&&persuadable(st,p).length)){
    const m=bestBoardMove(st,p,fav,hard);if(m)return m;
  }
  const b=bestBuy(st,p,fav,hard);if(b)return b;
  /* nothing affordable: trade surplus at the bank toward the focus bloc, or clear a useless card */
  const focus=BLOCS[focusBloc(st,p,fav)][2],c=tradeCost(st,p);
  if(hard&&total(me.res)>=c+2){
    const nearly=st.market.some(v=>v&&!isPower(v)&&BLOCS[v.bloc][2].length&&v.bloc!=="ind"&&BLOCS[v.bloc][2].some(k=>focus.includes(k))
      &&BLOCS[v.bloc][2].reduce((s,k)=>s+me.res[k],0)+1>=v.price);
    if(nearly){const r={...me.res},give=[];for(let i=0;i<c;i++){const k=PK.filter(k=>r[k]>0&&!focus.includes(k)).sort((a,b)=>r[b]-r[a])[0];if(!k)break;r[k]--;give.push(k)}
      if(give.length===c)return{type:"trade",give,get:focus.reduce((a,k)=>me.res[k]<me.res[a]?k:a)}}
  }
  if(hard&&!(st.cleared>0)&&total(me.res)>=THROW_COST+4){
    const bad=st.market.findIndex(v=>v&&!isPower(v)&&!BLOCS[v.bloc][2].some(k=>focus.includes(k)));
    if(bad>=0)return{type:"clear",idx:bad};
  }
  return{type:"end"};
}
export const BOT_NAMES=["Marlow","Petra","Okafor"];
export const randomFav=()=>pick(VOTER_BLOCS);
