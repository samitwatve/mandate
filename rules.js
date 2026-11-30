/* Mandate rules: shared by the app (index.html) and the game server (server/).
   Pure functions over one plain state object; no DOM, no network. */
/* ===== Mandate rules v6: policies, voter blocs, income =====
   Pure functions over one plain state object. No DOM. Spliced into index.html in place of the v5 rules. */

/* six policies are the currency; key: [name, colour, icon path] */
const POL={
  f:["Free trade","#2f8f8a","M6 10h11l-3-3M18 14H7l3 3"],
  t:["Tariffs","#b5542e","M7 7h10v5c0 3-2.4 5-5 6-2.6-1-5-3-5-6z"],
  o:["Open immigration","#3a8fd6","M8 18V9a4 4 0 0 1 8 0v9"],
  b:["Border control","#56606b","M7 18V9M12 18V7M17 18V9M6 12h12M6 15h12"],
  s:["More spending","#c99a2e","M12 7v10M7 12h10"],
  c:["Spending cuts","#8a4f9e","M7 12h10"]
};
const PK=Object.keys(POL);
/* four voter blocs: [name, colour, [two policies they like], [two territories they prefer]] */
const BLOCS={
  lib:["Liberal","#3a8fd6",["f","o"],["E","B"]],
  bus:["Pro-Business","#2f8f8a",["f","c"],["E","A"]],
  wrk:["Worker","#c99a2e",["t","s"],["D","C"]],
  con:["Conservative","#b5542e",["t","b"],["F","G"]],
  /* Independents: swing voters. Bought with any policy at 3 points each, no home, no income.
     They stay marked as Independents on the board so a later power can convert them. */
  ind:["Independent","#7d8590",[],[]]
};
const BK=Object.keys(BLOCS);
const IND_PRICE=3,IND_CARDS=4;
const COLORS=[["#c62f3b","Crimson"],["#1d4fa3","Cobalt"],["#f2f2ec","Ivory"],["#2b2e35","Charcoal"]];
/* hex island, odd rows shifted right; letters are territories, dots are sea */
const MAP=["......ABB........","...AAAABBBBBCC...",".DAAAAABBBBBCCC..",".DAAAAAEEEBBCCCCC",".DDDAAAAEEEBCCCCC","DDDDDDEEEEGGGGG..","..DDDDDFFEGGGGGG.",".DDDDDFFFFFGGGG..","...DDDDFFFFFGG...","......FFFFF......"];
const ZONES={A:["Northreach",0,"#8fb8de"],B:["Old Harbor",0,"#b9a3d6"],C:["Saltmarsh",0,"#93cdb6"],D:["Ironvale",0,"#d9a87d"],E:["The Capital",0,"#ea969c"],F:["Southplains",0,"#e9d07c"],G:["Highmoor",0,"#b4c0cc"]};
const HAND=15,HX=34,MARKET=4,PICK=3,INCOME_CAP=Infinity,START_EACH=1;
/* each territory's income is paid in one themed policy, liked by a bloc that calls it home */
const ZONE_PAY={A:"c",B:"o",C:"s",D:"t",E:"f",F:"t",G:"b"};
/* territory perks: whoever wins a territory keeps its perk for the rest of the game */
const PERKS={A:["Polling","See next turn's policy choice in advance"],B:["Trade port","Bank trades cost 2 for 1 instead of 3"],C:["Salt stores","Hold up to 20 policy points"],D:["Industry","+1 point of your scarcest policy each turn"],E:["Seat of power","Gerrymander twice per turn"],F:["Harvest","+1 free Conservative voter in your reserve each turn"],G:["Signal towers","Throw out up to 2 market cards per turn, free"]};
/* a territory's perk belongs to whoever holds its majority (more than half its slots), or its winner once it's full */
const holderOf=(st,z)=>{if(z in st.won)return st.won[z];if(!ZI[z])return -1;const n=ZI[z].length;
  for(let q=0;q<st.players.length;q++)if(ZI[z].filter(i=>st.cells[i]===q).length*2>n)return q;return -1};
const has=(st,p,z)=>holderOf(st,z)===p;
const SALT_LIMIT=20;
const limitOf=(st,p)=>has(st,p,"C")?SALT_LIMIT:HAND;
const tradeCost=(st,p)=>has(st,p,"B")?2:3;
/* the points limit applies the moment you go over it: you must discard or trade down before doing anything else.
   resume = the phase to return to once you're back under ("answer", "act", or "next" to end the turn) */
function enforceLimit(st,p,resume){const over=total(st.players[p].res)-limitOf(st,p);
  if(over>0){st.phase="discard";st.need=over;st.resume=resume;return true}return false}
function backFromDiscard(st){const r=st.resume||"next";st.need=0;st.resume=null;if(r==="next")next(st);else st.phase=r}
const gerryMax=(st,p)=>(has(st,p,"E")?2:1)+(st.fx&&st.fx.redistrict?2:0);
const CELLS=[];MAP.forEach((row,r)=>[...row].forEach((z,c)=>{if(z!==".")CELLS.push({r,c,z,x:HX*Math.sqrt(3)*(c+.5*(r&1)),y:HX*1.5*r})}));
const CELLZ=CELLS.map(c=>c.z);
const ZI={};CELLZ.forEach((z,i)=>(ZI[z]=ZI[z]||[]).push(i));
/* a territory is worth its majority, like an electoral college (25 slots -> 13 points) */
Object.keys(ZONES).forEach(z=>ZONES[z][1]=Math.floor(ZI[z].length/2)+1);
const likes=(k,z)=>BLOCS[k][3].includes(z);
const at=(r,c)=>CELLS.findIndex(o=>o.r===r&&o.c===c);
const NB=CELLS.map(({r,c})=>{const d=r&1?[[1,0],[-1,0],[1,-1],[0,-1],[1,1],[0,1]]:[[1,0],[-1,0],[0,-1],[-1,-1],[0,1],[-1,1]];return d.map(([dc,dr])=>at(r+dr,c+dc)).filter(i=>i>=0)});
/* policy choices: [headline, [stance, policy], [stance, policy]] */
const CHOICES=[
["A neighbour proposes a free trade pact.",["Sign the pact","f"],["Protect local industry","t"]],
["Refugees arrive on the southern coast.",["Welcome them","o"],["Tighten the border","b"]],
["The budget shows a surplus.",["Invest in hospitals and schools","s"],["Cut taxes and spending","c"]],
["Cheap steel imports are undercutting Ironvale's mills.",["Let prices fall","f"],["Put tariffs on steel","t"]],
["Southplains farms can't find enough workers.",["Expand work visas","o"],["Hire locally first","b"]],
["A recession looms.",["Launch a stimulus","s"],["Balance the books","c"]],
["Tech firms want to hire abroad.",["Open the doors to talent","o"],["Cut red tape for start-ups","c"]],
["Port workers fear automation.",["Fund retraining","s"],["Keep the port open and competitive","f"]],
["Cheap goods flood the shops.",["Welcome lower prices","f"],["Raise import tariffs","t"]],
["A smuggling ring is exposed.",["More border patrols","b"],["Tax the smuggled goods","t"]],
["Public workers demand a pay rise.",["Pay it","s"],["Freeze public pay","c"]],
["A trade war breaks out abroad.",["Stay open to everyone","f"],["Shield home industry","t"]],
["The capital is short of nurses.",["Recruit from abroad","o"],["Raise nurses' pay","s"]],
["Rural towns are shrinking.",["Subsidise rural jobs","s"],["Protect farm prices with tariffs","t"]],
["Business leaders call for leaner government.",["Merge and cut departments","c"],["Defend public services","s"]],
["Seasonal workers are overstaying their visas.",["Offer a path to stay","o"],["Enforce the rules","b"]],
["Exporters want new markets.",["Sign more trade deals","f"],["Cut business taxes instead","c"]],
["Border towns report rising tension.",["Welcome newcomers to revive them","o"],["Reinforce the border","b"]]
];
const costOf=s=>{const o={};for(const k of s)o[k]=(o[k]||0)+1;return o};
const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const total=r=>PK.reduce((s,k)=>s+r[k],0);
const affordable=(res,cost)=>Object.entries(costOf(cost)).every(([k,n])=>res[k]>=n);
const reserveTotal=p=>BK.reduce((s,k)=>s+p.reserve[k],0);

/* ---- seeded RNG, so a stored game replays identically (needed for async later) ---- */
function rand(st){let s=st.seed=(st.seed+0x6D2B79F5)|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}
function shuffle(st,a){for(let i=a.length-1;i>0;i--){const j=Math.floor(rand(st)*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}

/* ---- voter market: each card is one bloc; 1 voter for 2 points, 2 for 3, 3 for 4,
   paid in any mix of that bloc's two policies. Unbought cards stay until someone buys them. ---- */
const PRICE={1:2,2:3,3:4};
/* ---- power cards: dealt face down into the voter market; bought with exact policy points, held (max 3) and
   played on any of your turns; single use, and the effect lasts for that turn ---- */
const POWERS={
  appeal:["Swing appeal","Turn up to 3 of your Independents on the map into one bloc of your choice."],
  redistrict:["Redistricting","2 extra gerrymanders this turn, and you don't need a majority for any gerrymander."],
  recount:["Recount","Move up to 2 opponent voters out of a territory into empty slots of neighbouring territories."],
  scandal:["Scandal","A majority holder of your choice loses 2 voters in that territory: they go back to their reserve."],
  defect:["Defection","Up to 3 opponent voters in one territory become yours, even a majority holder's."],
  discount:["Cut-price campaign","Voter cards cost 2 less this turn (minimum 1)."],
  payday:["Double payday","Collect your income again right now."]};
const POWER_COPIES=2,POWER_MAX=3,THROW_COST=3;
const isPower=vc=>!!(vc&&vc.pw);
/* a sealed power's price is random (3 of one policy + 2 of another), so the price never gives the power away */
function powerCard(st,k){const a=PK[Math.floor(rand(st)*6)];let b=a;while(b===a)b=PK[Math.floor(rand(st)*6)];return{pw:k,cost:a+a+b+b}}
function voterDeck(st){const out=[];
  for(const k of BK){if(k==="ind")continue;for(let i=0;i<3;i++)out.push({bloc:k,n:1,price:PRICE[1]});for(let i=0;i<3;i++)out.push({bloc:k,n:2,price:PRICE[2]});for(let i=0;i<2;i++)out.push({bloc:k,n:3,price:PRICE[3]})}
  for(let i=0;i<IND_CARDS;i++)out.push(i<3?{bloc:"ind",n:1,price:IND_PRICE}:{bloc:"ind",n:2,price:IND_PRICE*2});
  for(const k of Object.keys(POWERS))for(let i=0;i<POWER_COPIES;i++)out.push(powerCard(st,k));
  return shuffle(st,out)}
/* the policies a card can be paid with: the bloc's two, or any policy for Independents */
const payWith=vc=>isPower(vc)?[...new Set(vc.cost)]:BLOCS[vc.bloc][2].length?BLOCS[vc.bloc][2]:PK;
/* a voter card's price this turn (Cut-price campaign takes 2 off) */
const priceOf=(vc,disc=0)=>Math.max(1,vc.price-disc);
const canBuy=(res,vc,disc=0)=>!!vc&&(isPower(vc)?affordable(res,vc.cost):payWith(vc).reduce((s,k)=>s+res[k],0)>=priceOf(vc,disc));
/* pay from the policy you hold most of first */
function payFor(res,vc,disc=0){if(isPower(vc)){for(const k of vc.cost)res[k]--;return costOf(vc.cost)}
  const pol=payWith(vc),out={};for(let i=0;i<priceOf(vc,disc);i++){const k=pol.reduce((a,b)=>res[b]>res[a]?b:a);res[k]--;out[k]=(out[k]||0)+1}return out}
/* at most POWER_SLOTS power cards show in the market at once: a surplus one goes back under the deck */
const POWER_SLOTS=2;
function drawV(st){
  for(let tries=0;tries<60;tries++){
    /* reshuffle when the deck is empty, or holds only power cards the market can't take */
    const blocked=st.market.filter(isPower).length>=POWER_SLOTS;
    if(st.vdisc.length&&(!st.vdeck.length||(blocked&&st.vdeck.every(isPower)))){st.vdeck=shuffle(st,st.vdeck.concat(st.vdisc));st.vdisc=[]}
    const c=st.vdeck.pop();if(!c)return null;
    if(isPower(c)&&st.market.filter(isPower).length>=POWER_SLOTS){st.vdeck.unshift(c);continue}
    return c}
  return null}

function newGame(names,seed){
  const st={v:7,seed,gerried:0,
    /* later seats get a head start: +1, +2, +3 points on their first policy pick */
    players:names.map((n,i)=>({name:n,color:COLORS[i][0],res:Object.fromEntries(PK.map(k=>[k,START_EACH])),reserve:Object.fromEntries(BK.map(k=>[k,0])),bonus:i,powers:[]})),fx:{},
    cells:CELLZ.map(()=>null),blocs:CELLZ.map(()=>null),won:{},deck:[],discard:[],vdeck:[],vdisc:[],market:[],
    turn:0,round:1,phase:"answer",card:null,reveal:null,need:0,over:false,log:["The campaign begins."]};
  st.deck=shuffle(st,CHOICES.map((_,i)=>i));st.vdeck=voterDeck(st);
  for(let i=0;i<MARKET;i++)st.market.push(drawV(st));draw(st);return st;
}
function draw(st){if(!st.deck.length){st.deck=shuffle(st,st.discard);st.discard=[];st.log.unshift("The policy deck is reshuffled.")}st.card=st.deck.pop()}
const peekChoice=st=>st.deck.length?st.deck[st.deck.length-1]:null;
/* voters can go anywhere */
const legalCells=st=>st.cells.map((v,i)=>v===null?i:-1).filter(i=>i>=0);

/* income: every 3 voters of one bloc in a territory that bloc prefers earn 1 point a turn, no cap,
   paid in that territory's own policy (ZONE_PAY); older note:
   each point goes to whichever of that bloc's two policies the player holds fewer of */
function incomeSources(st,p){const out=[];
  for(const z of Object.keys(ZI))for(const k of BK){if(!likes(k,z))continue; /* Independents like nowhere, so never pay */
    const n=ZI[z].filter(i=>st.cells[i]===p&&st.blocs[i]===k).length;if(n>=3)out.push({z,k,n,pts:Math.floor(n/3)})}
  return out}
const incomeOf=(st,p)=>incomeSources(st,p).reduce((s,o)=>s+o.pts,0);
const scarcest=(res,keys)=>keys.reduce((a,k)=>res[k]<res[a]?k:a,keys[0]);

/* gerrymander: once per turn, if you hold more than half of a territory's slots, move one voter out of that
   territory into any empty slot of a neighbouring territory, into it from a neighbouring territory, or between
   two neighbouring territories that both border it. Voters can leave full territories, which then reopen */
const ZADJ={};Object.keys(ZI).forEach(z=>ZADJ[z]=new Set());CELLS.forEach((c,i)=>NB[i].forEach(j=>{if(CELLZ[j]!==c.z)ZADJ[c.z].add(CELLZ[j])}));
const majorityZones=(st,p)=>Object.keys(ZI).filter(z=>ZI[z].filter(i=>st.cells[i]===p).length*2>ZI[z].length);
const gerryTargets=(st,from,p)=>{if(st.cells[from]===null)return[];const zf=CELLZ[from],mz=majorityZones(st,p),free=st.fx&&st.fx.redistrict;
  /* allowed: out of or into a majority territory of yours, or between two neighbouring territories that both border one */
  return st.cells.map((v,j)=>j).filter(j=>{const zt=CELLZ[j];return st.cells[j]===null&&zt!==zf&&ZADJ[zf].has(zt)&&(free||mz.includes(zf)||mz.includes(zt)||mz.some(m=>ZADJ[m].has(zf)&&ZADJ[m].has(zt)))})};
/* Recount: any opponent voter in an undecided territory, to an empty slot next door */
const recountTargets=(st,from,p)=>st.cells[from]===null||st.cells[from]===p?[]:
  st.cells.map((v,j)=>j).filter(j=>{const zt=CELLZ[j];return st.cells[j]===null&&zt!==CELLZ[from]&&ZADJ[CELLZ[from]].has(zt)&&!(zt in st.won)});
/* Defection: opponent voters in an undecided territory whose owner doesn't hold its majority */
/* Defection: any opponent voters in one territory, majority holders included */
const defectable=(st,z,p)=>!ZI[z]?[]:ZI[z].filter(i=>st.cells[i]!==null&&st.cells[i]!==p);
/* Scandal: territories whose majority belongs to an opponent */
const scandalZones=(st,p)=>Object.keys(ZI).filter(z=>{const h=holderOf(st,z);return h>=0&&h!==p&&ZI[z].some(i=>st.cells[i]===h)});
/* Persuasion: the majority holder's voters, in a territory where you have a voter, priced 3 in that bloc's policies */
const PERSUADE_COST=3;
const persuadable=(st,p)=>st.cells.map((v,i)=>i).filter(i=>{const o=st.cells[i];if(o===null||o===p||(st.loyal||[]).includes(i))return false;const z=CELLZ[i];
  return holderOf(st,z)===o&&ZI[z].some(j=>st.cells[j]===p)&&canBuy(st.players[p].res,{bloc:st.blocs[i],price:PERSUADE_COST})});
/* after voters change hands in a full territory, decide it again */
function resettle(st,z){if(z in st.won){delete st.won[z];settle(st,z)}}
const canGerry=(st,p)=>st.phase==="act"&&st.gerried<gerryMax(st,p)&&st.cells.some((_,i)=>gerryTargets(st,i,p).length>0);
function settle(st,z){
  if(!ZI[z].every(i=>st.cells[i]!==null))return;
  const cnt=st.players.map((_,q)=>ZI[z].filter(i=>st.cells[i]===q).length),top=Math.max(...cnt);
  const lead=cnt.map((c,q)=>c===top?q:-1).filter(q=>q>=0);
  st.won[z]=lead.length===1?lead[0]:-1;
  st.log.unshift(lead.length===1?`${st.players[lead[0]].name} wins ${ZONES[z][0]} (+${ZONES[z][1]}) and gains ${PERKS[z][0]}.`:`${ZONES[z][0]} is deadlocked. Nobody wins it.`);
  if(st.cells.every(v=>v!==null)){st.over=true;st.phase="over";st.log.unshift("Every territory is decided.")}
}
/* a full territory that loses a voter reopens: its points and perk are withdrawn until it fills again */
function reopen(st,z){if(!(z in st.won))return;const w=st.won[z];delete st.won[z];
  st.log.unshift(`${ZONES[z][0]} reopens${w>=0?`: ${st.players[w].name} loses its ${ZONES[z][1]} points and ${PERKS[z][0]}`:""}.`)}
/* electoral points: every territory counts for its holder, the winner once it's full or whoever holds its majority before that */
function scores(st){const sc=st.players.map(()=>0);for(const z of Object.keys(ZI)){const h=holderOf(st,z);if(h>=0)sc[h]+=ZONES[z][1]}return sc}
/* the mandate: more than half of all electoral points ends the game at the end of that player's turn */
const TOTAL_POINTS=Object.keys(ZONES).reduce((s,z)=>s+ZONES[z][1],0),MANDATE=Math.floor(TOTAL_POINTS/2)+1;

function apply(prev,a){
  const st=structuredClone(prev),p=st.turn,me=st.players[p];
  st.fx=st.fx||{};st.players.forEach(pl=>{pl.powers=pl.powers||[]});
  if(st.over)throw Error("The game is over.");
  if(st.phase==="discard"&&a.type!=="trade"&&a.type!=="discard")throw Error(`You're over the ${limitOf(st,p)}-point limit: trade with the bank or discard first.`);
  if(a.type==="answer"){
    if(st.phase!=="answer")throw Error("Already chose a policy.");
    const o=CHOICES[st.card][a.opt+1];if(!o)throw Error("Pick one of the two policies.");
    const gain=PICK+(me.bonus||0);me.res[o[1]]+=gain;
    st.log.unshift(`${me.name} backed ${POL[o[1]][0]} (+${gain}): “${o[0]}”`);
    st.reveal={pol:o[1],n:gain,bonus:me.bonus||0};me.bonus=0;st.discard.push(st.card);st.card=null;st.phase="act";
    enforceLimit(st,p,"act");
  }else if(a.type==="buy"){
    if(st.phase!=="act")throw Error("Choose a policy first.");
    const vc=st.market[a.idx];if(!vc)throw Error("No card there.");
    const disc=st.fx.discount?2:0;
    if(!canBuy(me.res,vc,disc))throw Error("You don't have the policy points for that card.");
    if(isPower(vc)){if(me.powers.length>=POWER_MAX)throw Error(`You can hold at most ${POWER_MAX} power cards.`);
      payFor(me.res,vc);me.powers.push(vc.pw);st.market[a.idx]=null;st.market[a.idx]=drawV(st);st.log.unshift(`${me.name} bought a sealed power card.`);
    }else{payFor(me.res,vc,disc);me.reserve[vc.bloc]+=vc.n;st.vdisc.push(vc);st.market[a.idx]=null;st.market[a.idx]=drawV(st);
    st.log.unshift(`${me.name} won over ${vc.n} ${BLOCS[vc.bloc][0]} voter${vc.n>1?"s":""}.`)}
  }else if(a.type==="place"){
    if(st.phase!=="act")throw Error("Choose a policy first.");
    if(!BLOCS[a.bloc]||me.reserve[a.bloc]<1)throw Error("You have no voters of that kind to place.");
    if(st.cells[a.cell]!==null||st.cells[a.cell]===undefined)throw Error("That slot is taken.");
    me.reserve[a.bloc]--;st.cells[a.cell]=p;st.blocs[a.cell]=a.bloc;
    st.log.unshift(`${me.name} placed a ${BLOCS[a.bloc][0]} voter in ${ZONES[CELLZ[a.cell]][0]}.`);settle(st,CELLZ[a.cell]);
  }else if(a.type==="gerry"){
    if(st.phase!=="act")throw Error("Choose a policy first.");
    if(st.gerried>=gerryMax(st,p))throw Error("No gerrymanders left this turn.");
    if(!st.fx.redistrict&&!majorityZones(st,p).length)throw Error("You need more than half of a territory to gerrymander.");
    if(!gerryTargets(st,a.from,p).includes(a.to))throw Error("That voter can't move there.");
    const who=st.cells[a.from];st.cells[a.to]=who;st.blocs[a.to]=st.blocs[a.from];st.cells[a.from]=null;st.blocs[a.from]=null;st.gerried++;
    reopen(st,CELLZ[a.from]);
    st.log.unshift(`${me.name} gerrymandered ${st.players[who].name}'s ${BLOCS[st.blocs[a.to]][0].toLowerCase().replace(/s$/,"")} voter from ${ZONES[CELLZ[a.from]][0]} into ${ZONES[CELLZ[a.to]][0]}.`);
    settle(st,CELLZ[a.to]);
  }else if(a.type==="end"){
    if(st.phase!=="act")throw Error("Choose a policy first.");
    const over=total(me.res)-limitOf(st,p);
    if(over>0){st.phase="discard";st.need=over;st.resume="next";return st}
    next(st);
  }else if(a.type==="trade"){
    const cost=tradeCost(st,p);
    if(!(st.phase==="discard"||st.phase==="act"))throw Error("Choose a policy first.");
    if(!Array.isArray(a.give)||a.give.length!==cost||!POL[a.get])throw Error(`Trade ${cost} points for 1.`);
    if(a.give.some(k=>!POL[k])||!affordable(me.res,a.give.join("")))throw Error("You don't have those points.");
    for(const k of a.give)me.res[k]--;me.res[a.get]++;
    st.log.unshift(`${me.name} traded ${cost} points to the bank for 1 ${POL[a.get][0].toLowerCase()}.`);
    if(st.phase==="discard"){st.need-=cost-1;if(st.need<=0)backFromDiscard(st)}
  }else if(a.type==="power"){
    if(st.phase!=="act")throw Error("Choose a policy first.");
    const k=a.pw,i=me.powers.indexOf(k);if(i<0)throw Error("You don't hold that power.");
    if(st.fx[k])throw Error("That power is already in play this turn.");
    const name=POWERS[k][0];
    if(k==="appeal"){
      if(!BLOCS[a.bloc]||a.bloc==="ind")throw Error("Pick a bloc to turn your Independents into.");
      /* prefer Independents standing in that bloc's home territories */
      const mine=st.cells.map((v,j)=>j).filter(j=>st.cells[j]===p&&st.blocs[j]==="ind");
      if(!mine.length)throw Error("You have no Independents on the map.");
      mine.sort((x,y)=>likes(a.bloc,CELLZ[y])-likes(a.bloc,CELLZ[x]));
      const turned=mine.slice(0,3);turned.forEach(j=>st.blocs[j]=a.bloc);
      st.log.unshift(`${me.name} played ${name}: ${turned.length} Independent${turned.length>1?"s":""} became ${BLOCS[a.bloc][0]}.`);
    }else if(k==="recount"){
      const moves=(a.moves||[{from:a.from,to:a.to}]).slice(0,2);if(!moves.length)throw Error("Pick a voter to move.");
      for(const mv of moves){
        if(!recountTargets(st,mv.from,p).includes(mv.to))throw Error("That voter can't be moved there.");
        const who=st.cells[mv.from],zf=CELLZ[mv.from];st.cells[mv.to]=who;st.blocs[mv.to]=st.blocs[mv.from];st.cells[mv.from]=null;st.blocs[mv.from]=null;
        st.log.unshift(`${me.name} played ${name}: ${st.players[who].name}'s voter moved from ${ZONES[zf][0]} to ${ZONES[CELLZ[mv.to]][0]}.`);
        reopen(st,zf);settle(st,CELLZ[mv.to]);
      }
    }else if(k==="defect"){
      const cells=[...new Set(a.cells||[])];if(!cells.length||cells.length>3)throw Error("Pick 1 to 3 voters.");
      const z=CELLZ[cells[0]],ok=defectable(st,z,p);
      if(cells.some(j=>CELLZ[j]!==z||!ok.includes(j)))throw Error("Pick up to 3 opponent voters from one territory.");
      cells.forEach(j=>st.cells[j]=p);resettle(st,z);
      st.log.unshift(`${me.name} played ${name}: ${cells.length} voter${cells.length>1?"s":""} in ${ZONES[z][0]} defected.`);
    }else if(k==="scandal"){
      const z=a.zone;if(!scandalZones(st,p).includes(z))throw Error("Pick a territory whose majority belongs to an opponent.");
      const h=holderOf(st,z),gone=ZI[z].filter(i=>st.cells[i]===h).slice(-2);
      gone.forEach(i=>{st.players[h].reserve[st.blocs[i]]++;st.cells[i]=null;st.blocs[i]=null});
      reopen(st,z);
      st.log.unshift(`${me.name} played ${name}: ${st.players[h].name} loses ${gone.length} voters in ${ZONES[z][0]}.`);
    }else if(k==="payday"){
      const got=payIncome(st,p),n=Object.values(got).reduce((x,y)=>x+y,0);
      st.log.unshift(`${me.name} played ${name} and collects ${n} more point${n===1?"":"s"}.`);
    }else if(k==="redistrict"||k==="discount"){st.log.unshift(`${me.name} played ${name}.`)}
    else throw Error("Unknown power.");
    me.powers.splice(i,1);st.fx[k]=true;if(k==="payday")enforceLimit(st,p,"act");st.vdisc.push(powerCard(st,k));
    if(st.cells.every(v=>v!==null)&&!st.over){st.over=true;st.phase="over"}
  }else if(a.type==="persuade"){
    /* once per turn: pay 3 of a bloc's policies to win one opponent voter of that bloc to your side,
       in a territory where you already have a voter */
    if(st.phase!=="act")throw Error("Choose a policy first.");
    if(st.persuaded)throw Error("You've already persuaded a voter this turn.");
    if(!persuadable(st,p).includes(a.cell))throw Error("You can persuade an opponent voter in a territory where you have a voter, if you have 3 points of the policies that bloc likes.");
    const k=st.blocs[a.cell],who=st.cells[a.cell],z=CELLZ[a.cell];
    /* a persuaded voter stays loyal: it can't be persuaded again (so nobody can win it straight back) */
    payFor(me.res,{bloc:k,price:PERSUADE_COST});st.cells[a.cell]=p;st.persuaded=true;st.loyal=[...(st.loyal||[]),a.cell];resettle(st,z);
    st.log.unshift(`${me.name} persuaded ${st.players[who].name}'s ${BLOCS[k][0]} voter in ${ZONES[z][0]} to switch sides.`);
  }else if(a.type==="clear"){
    /* once per turn, pay THROW_COST points (any mix, taken from what you hold most of) to throw out one market card */
    if(st.phase!=="act")throw Error("Choose a policy first.");
    const free=has(st,p,"G"),most=free?2:1;
    if((st.cleared||0)>=most)throw Error(free?"You've already thrown out 2 cards this turn.":"You've already thrown out a card this turn.");
    const vc=st.market[a.idx];if(!vc)throw Error("No card there.");
    if(!free){if(total(me.res)<THROW_COST)throw Error(`Throwing out a card costs ${THROW_COST} policy points.`);
      for(let i=0;i<THROW_COST;i++){const k=PK.reduce((x,y)=>me.res[y]>me.res[x]?y:x);me.res[k]--}}
    st.vdisc.push(vc);st.market[a.idx]=null;st.market[a.idx]=drawV(st);st.cleared=(st.cleared||0)+1;
    st.log.unshift(`${me.name} threw out a market card${free?" with Signal towers":""}.`);
  }else if(a.type==="discard"){
    if(st.phase!=="discard"||!POL[a.res]||me.res[a.res]<1)throw Error("Can't discard that.");
    me.res[a.res]--;if(--st.need===0){st.log.unshift(`${me.name} discarded down to ${limitOf(st,p)}.`);backFromDiscard(st)}
  }else throw Error("Unknown move.");
  if(st.log.length>40)st.log.length=40;
  return st;
}
function payIncome(st,q){const pl=st.players[q],got={};
  for(const src of incomeSources(st,q)){const k=ZONE_PAY[src.z];pl.res[k]+=src.pts;got[k]=(got[k]||0)+src.pts}
  return got}
function next(st){st.persuaded=false;if(st.loyal)st.loyal=st.loyal.filter(i=>st.cells[i]!==null);
  {const p=st.turn,sc=scores(st);
   if(sc[p]>=MANDATE){st.over=true;st.phase="over";st.mandate=p;st.log.unshift(`${st.players[p].name} wins the mandate with ${sc[p]} of ${TOTAL_POINTS} electoral points.`);return}}
  st.reveal=null;st.gerried=0;st.cleared=0;st.fx={};
  /* the market persists: unbought cards wait for the next player */
  st.turn=(st.turn+1)%st.players.length;if(st.turn===0)st.round++;st.phase="answer";
  const q=st.turn,pl=st.players[q];
  /* income from like-minded voters in places they like */
  const got=payIncome(st,q);
  /* Industry and Harvest perks */
  if(has(st,q,"D")){const k=scarcest(pl.res,PK);pl.res[k]++;got[k]=(got[k]||0)+1}
  if(has(st,q,"F")){pl.reserve.con++;st.log.unshift(`${pl.name} gains a Conservative voter from the Harvest.`)}
  const n=Object.values(got).reduce((a,b)=>a+b,0);
  if(n)st.log.unshift(`${pl.name} collects ${n} policy point${n>1?"s":""} from loyal voters and holdings.`);
  st.income={who:q,got};
  enforceLimit(st,q,"answer");
  draw(st)}

export {PERSUADE_COST,persuadable,scandalZones,MANDATE,TOTAL_POINTS,holderOf,ZONE_PAY,THROW_COST,POWERS,POWER_MAX,isPower,priceOf,recountTargets,defectable,payIncome,BK,BLOCS,CELLS,CELLZ,CHOICES,COLORS,HAND,HX,INCOME_CAP,IND_CARDS,IND_PRICE,MAP,MARKET,NB,PERKS,PICK,PK,POL,PRICE,START_EACH,ZADJ,ZI,ZONES,affordable,apply,at,canBuy,canGerry,costOf,draw,drawV,esc,gerryMax,gerryTargets,has,incomeOf,incomeSources,legalCells,likes,limitOf,majorityZones,newGame,next,payFor,payWith,peekChoice,rand,reserveTotal,scarcest,scores,settle,shuffle,total,tradeCost,voterDeck};
