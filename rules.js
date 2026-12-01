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
/* Independents: the cheapest voter (1 point each, any policy) and the most common (24 voters in 12 cards,
   against 15 for each bloc), but Swing appeal can take them all from a territory */
const IND_PRICE=1,IND_SETS=[[1,4],[2,4],[3,4]],IND_CARDS=IND_SETS.reduce((s,[,c])=>s+c,0);
const COLORS=[["#c62f3b","Crimson"],["#1d4fa3","Cobalt"],["#f2f2ec","Ivory"],["#2b2e35","Charcoal"]];
/* hex island, odd rows shifted right; letters are territories, dots are sea */
const MAP=["......ABB........","...AAAABBBBBCC...",".DAAAAABBBBBCCC..",".DAAAAAEEEBBCCCCC",".DDDAAAAEEEBCCCCC","DDDDDDEEEEGGGGG..","..DDDDDFFEGGGGGG.",".DDDDDFFFFFGGGG..","...DDDDFFFFFGG...","......FFFFF......"];
const ZONES={A:["Northreach",0,"#8fb8de"],B:["Old Harbor",0,"#b9a3d6"],C:["Southplains",0,"#e9d07c"],D:["Ironvale",0,"#d9a87d"],E:["The Capital",0,"#ea969c"],F:["Highmoor",0,"#b4c0cc"],G:["Saltmarsh",0,"#93cdb6"]};
const HAND=12,HX=34,MARKET=4,PICK=3,INCOME_CAP=Infinity,START_EACH=1;
/* each territory's income is paid in one themed policy, liked by a bloc that calls it home */
const ZONE_PAY={A:"c",B:"o",C:"s",D:"t",E:"f",F:"t",G:"b"};
/* territory perks: whoever wins a territory keeps its perk for the rest of the game */
const PERKS={A:["Power broker","Power cards cost you 3 policy points instead of 5"],B:["Port revenue","Every decision pays you 2 extra points"],C:["Granary","Hold up to 15 policy points"],D:["Industry","+1 point of your scarcest policy each turn"],E:["Seat of power","Gerrymander twice per turn"],F:["Hill farms","+1 free Conservative voter in your reserve each turn"],G:["Signal towers","Throw out up to 2 market cards per turn, free"]};
/* a territory's perk belongs to whoever holds its majority (more than half its slots), or its winner once it's full */
const holderOf=(st,z)=>{if(z in st.won)return st.won[z];if(!ZI[z])return -1;const n=ZI[z].length;
  for(let q=0;q<st.players.length;q++)if(ZI[z].filter(i=>st.cells[i]===q).length*2>n)return q;return -1};
/* opening rounds: perks, gerrymanders and power cards stay locked until after this round, so nobody
   (above all an early Capital holder) can block everyone else before the map takes shape */
const UNLOCK_AFTER={2:5,3:4,4:2};
const unlockRound=st=>(UNLOCK_AFTER[st.players.length]||2)+1;
const unlocked=st=>st.round>=unlockRound(st);
const has=(st,p,z)=>unlocked(st)&&holderOf(st,z)===p;
const SALT_LIMIT=15;
const limitOf=(st,p)=>has(st,p,"C")?SALT_LIMIT:HAND;
const tradeCost=()=>3;
/* the points limit applies the moment you go over it: you must discard or trade down before doing anything else.
   resume = the phase to return to once you're back under ("answer", "act", or "next" to end the turn) */
function enforceLimit(st,p,resume){const over=total(st.players[p].res)-limitOf(st,p);
  if(over>0){st.phase="discard";st.need=over;st.resume=resume;return true}return false}
function backFromDiscard(st){const r=st.resume||"next";st.need=0;st.resume=null;if(r==="next")next(st);else st.phase=r}
const gerryMax=(st,p)=>(has(st,p,"E")?2:1)+(st.fx&&st.fx.redistrict?2:0);
/* three hexes on territory C's east tail sit further north instead (they hid under the scoreboard in portrait).
   They keep their place in the cell list, so saved and running games still line up. */
const MOVED={"3,15":[1,14],"3,16":[1,15],"4,16":[2,15]};
const CELLS=[];MAP.forEach((row,r0)=>[...row].forEach((z,c0)=>{if(z===".")return;const [r,c]=MOVED[r0+","+c0]||[r0,c0];
  CELLS.push({r,c,z,x:HX*Math.sqrt(3)*(c+.5*(r&1)),y:HX*1.5*r})}));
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
  redistrict:["Redistricting","2 extra gerrymanders this turn, from any territory: no majority needed."],
  persuade:["Persuasion","Any 2 opponent voters in one territory switch to your side."],
  appeal:["Swing appeal","Every Independent in one territory joins your side, whoever held them."],
  deport:["Deport","Remove 2 voters from one territory for good."],
  payday:["Double payday","Collect your income again right now."]};
const POWER_COPIES=3,POWER_MAX=3,THROW_COST=3,POWER_PRICE=5;
/* Swing appeal comes up twice as often, to keep Independents a gamble */
const POWER_COPIES_OF={appeal:6};
const isPower=vc=>!!(vc&&vc.pw);
/* a sealed power's price is random (3 of one policy + 2 of another), so the price never gives the power away */
/* every power costs the same (5 points of any policies), so a sealed card's price gives nothing away */
function powerCard(st,k){return{pw:k,price:POWER_PRICE}}
function voterDeck(st){const out=[];
  for(const k of BK){if(k==="ind")continue;for(let i=0;i<3;i++)out.push({bloc:k,n:1,price:PRICE[1]});for(let i=0;i<3;i++)out.push({bloc:k,n:2,price:PRICE[2]});for(let i=0;i<2;i++)out.push({bloc:k,n:3,price:PRICE[3]})}
  for(const [n,c] of IND_SETS)for(let i=0;i<c;i++)out.push({bloc:"ind",n,price:IND_PRICE*n});
  for(const k of Object.keys(POWERS))for(let i=0;i<(POWER_COPIES_OF[k]||POWER_COPIES);i++)out.push(powerCard(st,k));
  return shuffle(st,out)}
/* the policies a card can be paid with: the bloc's two, or any policy for Independents */
const payWith=vc=>isPower(vc)?PK:BLOCS[vc.bloc][2].length?BLOCS[vc.bloc][2]:PK;
/* a voter card's price this turn (Cut-price campaign takes 2 off) */
const priceOf=(vc,disc=0)=>Math.max(1,vc.price-disc);
/* power cards cost POWER_PRICE, or 3 for whoever holds Northreach (A, Power broker) */
const powerPrice=(st,p)=>has(st,p,"A")?3:POWER_PRICE;
const canBuy=(res,vc,disc=0,pwp=POWER_PRICE)=>!!vc&&(isPower(vc)?total(res)>=pwp:payWith(vc).reduce((s,k)=>s+res[k],0)>=priceOf(vc,disc));
/* pay from the policy you hold most of first */
function payFor(res,vc,disc=0,pwp=POWER_PRICE){if(isPower(vc)){for(let i=0;i<pwp;i++){const k=PK.reduce((a,b)=>res[b]>res[a]?b:a);res[k]--}return}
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
    /* turn-order balance: the second seat starts with 1 Independent in reserve, the third and later with 2,
       and the fourth also gets +2 points on its first policy pick */
    players:names.map((n,i)=>({name:n,color:COLORS[i][0],res:Object.fromEntries(PK.map(k=>[k,START_EACH])),reserve:Object.fromEntries(BK.map(k=>[k,k==="ind"?Math.min(i,2):0])),bonus:i>=3?2:0,powers:[]})),fx:{},
    cells:CELLZ.map(()=>null),blocs:CELLZ.map(()=>null),won:{},deck:[],discard:[],vdeck:[],vdisc:[],market:[],
    turn:0,round:1,phase:"answer",card:null,reveal:null,need:0,over:false,log:["The campaign begins."]};
  st.deck=shuffle(st,CHOICES.map((_,i)=>i));st.vdeck=voterDeck(st);
  for(let i=0;i<MARKET;i++)st.market.push(drawV(st));draw(st);return st;
}
function draw(st){if(!st.deck.length){st.deck=shuffle(st,st.discard);st.discard=[];st.log.unshift("The policy deck is reshuffled.")}st.card=st.deck.pop()}
/* Old Harbor perk (Port revenue): +2 on every decision. decisionGain is what a decision pays this player now */
const PORT_BONUS=2;
const decisionGain=(st,p)=>PICK+(st.players[p].bonus||0)+(has(st,p,"B")?PORT_BONUS:0);
/* voters can go anywhere */
/* at most PLACE_CAP voters can be placed in one territory per turn (gerrymanders and powers don't count) */
const PLACE_CAP=3;
const placedIn=(st,z)=>(st.placed&&st.placed[z])||0;
const legalCells=st=>st.cells.map((v,i)=>v===null&&placedIn(st,CELLZ[i])<PLACE_CAP?i:-1).filter(i=>i>=0);

/* income: every 3 voters of one bloc in a territory that bloc prefers earn 1 point a turn, no cap,
   paid in that territory's own policy (ZONE_PAY); older note:
   each point goes to whichever of that bloc's two policies the player holds fewer of */
/* income each turn:
   - like-minded voters: every 3 of a bloc in a territory it prefers pay 1 point of that territory's policy;
     your Independents there act as wildcards that complete a group: each bloc group there may borrow up to 2 of them
     to reach its next 3 (they never pay on their own)
   - majority dividend: holding a territory's majority pays its policy by size: 1 per 6 slots, at least 1 */
const dividend=z=>Math.max(1,Math.floor(ZI[z].length/6));
function incomeSources(st,p){const out=[];
  for(const z of Object.keys(ZI)){
    const mine=ZI[z].filter(i=>st.cells[i]===p);let wild=mine.filter(i=>st.blocs[i]==="ind").length;
    const groups=BK.filter(k=>k!=="ind"&&likes(k,z)).map(k=>({k,n:mine.filter(i=>st.blocs[i]===k).length,w:0})).filter(g=>g.n>0);
    for(const g of [...groups].sort((a,b)=>(3-a.n%3)%3-(3-b.n%3)%3)){const need=(3-g.n%3)%3;if(need&&need<=wild){g.w+=need;wild-=need}}
    for(const g of groups){const pts=Math.floor((g.n+g.w)/3);if(pts)out.push({z,k:g.k,n:g.n+g.w,wild:g.w,pts})}
    if(holderOf(st,z)===p)out.push({z,k:null,div:true,pts:dividend(z)})}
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
/* Defection: opponent voters in an undecided territory whose owner doesn't hold its majority */
/* Persuasion: opponent voters (any) in one territory */
const persuadable=(st,z,p)=>!ZI[z]?[]:ZI[z].filter(i=>st.cells[i]!==null&&st.cells[i]!==p);
/* Swing appeal: territories holding someone else's Independents */
const appealZones=(st,p)=>Object.keys(ZI).filter(z=>ZI[z].some(i=>st.cells[i]!==null&&st.cells[i]!==p&&st.blocs[i]==="ind"));
/* Deport: any voters in one territory */
const deportable=(st,z)=>!ZI[z]?[]:ZI[z].filter(i=>st.cells[i]!==null);
/* after voters change hands in a full territory, decide it again */
function resettle(st,z){if(z in st.won){delete st.won[z];settle(st,z)}}
const canGerry=(st,p)=>unlocked(st)&&st.phase==="act"&&st.gerried<gerryMax(st,p)&&st.cells.some((_,i)=>gerryTargets(st,i,p).length>0);
function settle(st,z){
  if(!ZI[z].every(i=>st.cells[i]!==null))return;
  const cnt=st.players.map((_,q)=>ZI[z].filter(i=>st.cells[i]===q).length),top=Math.max(...cnt);
  const lead=cnt.map((c,q)=>c===top?q:-1).filter(q=>q>=0);
  st.won[z]=lead.length===1?lead[0]:-1;
  st.log.unshift(lead.length===1?`${st.players[lead[0]].name} wins ${ZONES[z][0]} (+${ZONES[z][1]}) and gains ${PERKS[z][0]}.`:`${ZONES[z][0]} is deadlocked. Nobody wins it.`);
  if(st.cells.every(v=>v!==null)){st.over=true;st.phase="over";st.log.unshift("Every territory is decided.")}
}
/* a full territory that loses a voter reopens: its points and perk are withdrawn until it fills again */
/* a full territory with a slot free again: whoever still holds the majority keeps its points and perk */
function reopen(st,z){if(!(z in st.won))return;const w=st.won[z];delete st.won[z];const h=holderOf(st,z);
  st.log.unshift(w>=0&&h===w?`${ZONES[z][0]} has an empty slot again; ${st.players[w].name} still holds its majority.`
    :`${ZONES[z][0]} reopens${w>=0?`: ${st.players[w].name} loses its ${ZONES[z][1]} points and ${PERKS[z][0]}`:""}.`)}
/* electoral points: every territory counts for its holder, the winner once it's full or whoever holds its majority before that */
function scores(st){const sc=st.players.map(()=>0);for(const z of Object.keys(ZI)){const h=holderOf(st,z);if(h>=0)sc[h]+=ZONES[z][1]}return sc}
/* the mandate: more than half of all electoral points ends the game at the end of that player's turn */
const TOTAL_POINTS=Object.keys(ZONES).reduce((s,z)=>s+ZONES[z][1],0),MANDATE=Math.floor(TOTAL_POINTS/2)+1;

/* undo: the move right after a placement may take it back. The state before the placement rides along as
   st.undo and any other move drops it, so only the latest placement can be undone, once. */
/* cards dealt before a price change keep their old price: reprice Independents to today's rule */
function reprice(st){for(const pile of [st.market,st.vdeck,st.vdisc])if(Array.isArray(pile))for(const c of pile)if(c&&c.bloc==="ind")c.price=IND_PRICE*c.n;return st}
function apply(prev,a){
  if(a.type==="undo"){
    if(!prev.undo||prev.over)throw Error("There's no placement to undo.");
    const st=structuredClone(prev.undo);st.log.unshift(`${st.players[st.turn].name} took back a placement.`);return st}
  const st=reprice(apply0(prev,a));
  if(a.type==="place"){const snap=structuredClone(prev);delete snap.undo;st.undo=snap}else delete st.undo;
  return st}
function apply0(prev,a){
  const st=structuredClone(prev),p=st.turn,me=st.players[p];
  st.fx=st.fx||{};st.players.forEach(pl=>{pl.powers=pl.powers||[]});
  if(st.over)throw Error("The game is over.");
  /* over the limit, the only way back is the bank: every 3-for-1 trade lowers your total by 2 */
  if(st.phase==="discard"&&a.type!=="trade")throw Error(`You're over the ${limitOf(st,p)}-point limit: trade with the bank first.`);
  if(a.type==="answer"){
    if(st.phase!=="answer")throw Error("Already chose a policy.");
    const o=CHOICES[st.card][a.opt+1];if(!o)throw Error("Pick one of the two policies.");
    const port=has(st,p,"B")?PORT_BONUS:0,gain=decisionGain(st,p);me.res[o[1]]+=gain;
    st.log.unshift(`${me.name} backed ${POL[o[1]][0]} (+${gain}): “${o[0]}”`);
    st.reveal={pol:o[1],n:gain,bonus:me.bonus||0,port};me.bonus=0;st.discard.push(st.card);st.card=null;st.phase="act";
    enforceLimit(st,p,"act");
  }else if(a.type==="buy"){
    /* buying is allowed before the decision too, with whatever you can already afford */
    if(st.phase!=="act"&&st.phase!=="answer")throw Error("You can't buy right now.");
    const vc=st.market[a.idx];if(!vc)throw Error("No card there.");
    const disc=st.fx.discount?2:0;
    if(!canBuy(me.res,vc,disc,powerPrice(st,p)))throw Error("You don't have the policy points for that card.");
    if(isPower(vc)){if(me.powers.length>=POWER_MAX)throw Error(`You can hold at most ${POWER_MAX} power cards.`);
      payFor(me.res,vc,0,powerPrice(st,p));me.powers.push(vc.pw);st.market[a.idx]=null;st.market[a.idx]=drawV(st);st.log.unshift(`${me.name} bought a sealed power card.`);
    }else{payFor(me.res,vc,disc);me.reserve[vc.bloc]+=vc.n;st.vdisc.push(vc);st.market[a.idx]=null;st.market[a.idx]=drawV(st);
    st.log.unshift(`${me.name} won over ${vc.n} ${BLOCS[vc.bloc][0]} voter${vc.n>1?"s":""}.`)}
  }else if(a.type==="place"){
    if(st.phase!=="act")throw Error("Choose a policy first.");
    if(!BLOCS[a.bloc]||me.reserve[a.bloc]<1)throw Error("You have no voters of that kind to place.");
    if(st.cells[a.cell]!==null||st.cells[a.cell]===undefined)throw Error("That slot is taken.");
    if(placedIn(st,CELLZ[a.cell])>=PLACE_CAP)throw Error(`You can place at most ${PLACE_CAP} voters in one territory per turn.`);
    st.placed=st.placed||{};st.placed[CELLZ[a.cell]]=placedIn(st,CELLZ[a.cell])+1;
    me.reserve[a.bloc]--;st.cells[a.cell]=p;st.blocs[a.cell]=a.bloc;
    st.log.unshift(`${me.name} placed a ${BLOCS[a.bloc][0]} voter in ${ZONES[CELLZ[a.cell]][0]}.`);settle(st,CELLZ[a.cell]);
  }else if(a.type==="gerry"){
    if(st.phase!=="act")throw Error("Choose a policy first.");
    if(!unlocked(st))throw Error(`Gerrymandering unlocks in round ${unlockRound(st)}.`);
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
    if(!(st.phase==="discard"||st.phase==="act"||st.phase==="answer"))throw Error("You can't trade right now.");
    if(!Array.isArray(a.give)||a.give.length!==cost||!POL[a.get])throw Error(`Trade ${cost} points for 1.`);
    /* a trade is 3 of one policy; with 6 policies and a limit of 12, going over always leaves one with 3 */
    if(a.give.some(k=>k!==a.give[0]))throw Error(`A trade must be ${cost} points of the same policy.`);
    if(a.get===a.give[0])throw Error("Pick a different policy to get.");
    if(a.give.some(k=>!POL[k])||!affordable(me.res,a.give.join("")))throw Error("You don't have those points.");
    for(const k of a.give)me.res[k]--;me.res[a.get]++;
    st.log.unshift(`${me.name} traded ${cost} points to the bank for 1 ${POL[a.get][0].toLowerCase()}.`);
    if(st.phase==="discard"){st.need-=cost-1;if(st.need<=0)backFromDiscard(st)}
  }else if(a.type==="power"){
    if(st.phase!=="act")throw Error("Choose a policy first.");
    if(!unlocked(st))throw Error(`Power cards can be played from round ${unlockRound(st)}.`);
    const k=a.pw,i=me.powers.indexOf(k);if(i<0)throw Error("You don't hold that power.");
    if(st.fx[k])throw Error("That power is already in play this turn.");
    const name=POWERS[k][0];
    if(k==="persuade"||k==="deport"){
      const cells=[...new Set(a.cells||[])];if(!cells.length||cells.length>2)throw Error("Pick 1 or 2 voters.");
      const z=CELLZ[cells[0]],ok=k==="persuade"?persuadable(st,z,p):deportable(st,z);
      if(cells.some(j=>CELLZ[j]!==z||!ok.includes(j)))throw Error(k==="persuade"?"Pick 1 or 2 opponent voters in one territory.":"Pick 1 or 2 voters in one territory.");
      if(k==="persuade"){const was=cells.map(j=>st.players[st.cells[j]].name);cells.forEach(j=>st.cells[j]=p);resettle(st,z);
        st.log.unshift(`${me.name} played ${name}: ${cells.length} voter${cells.length>1?"s":""} in ${ZONES[z][0]} switched sides (from ${[...new Set(was)].join(" and ")}).`)}
      else{const was=cells.map(j=>st.players[st.cells[j]].name);cells.forEach(j=>{st.cells[j]=null;st.blocs[j]=null});reopen(st,z);
        st.log.unshift(`${me.name} played ${name}: ${cells.length} voter${cells.length>1?"s":""} removed from ${ZONES[z][0]} (${[...new Set(was)].join(" and ")}).`)}
    }else if(k==="appeal"){
      const z=a.zone;if(!appealZones(st,p).includes(z))throw Error("Pick a territory with someone else's Independents.");
      const turned=ZI[z].filter(i=>st.cells[i]!==null&&st.cells[i]!==p&&st.blocs[i]==="ind");turned.forEach(i=>st.cells[i]=p);resettle(st,z);
      st.log.unshift(`${me.name} played ${name}: ${turned.length} Independent${turned.length>1?"s":""} in ${ZONES[z][0]} joined them.`);
    }else if(k==="payday"){
      const got=payIncome(st,p),n=Object.values(got).reduce((x,y)=>x+y,0);
      st.log.unshift(`${me.name} played ${name} and collects ${n} more point${n===1?"":"s"}.`);
    }else if(k==="redistrict"){st.log.unshift(`${me.name} played ${name}.`)}
    else throw Error("Unknown power.");
    me.powers.splice(i,1);st.fx[k]=true;if(k==="payday")enforceLimit(st,p,"act");st.vdisc.push(powerCard(st,k));
    if(st.cells.every(v=>v!==null)&&!st.over){st.over=true;st.phase="over"}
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
  }else throw Error("Unknown move.");
  if(st.log.length>150)st.log.length=150;
  return st;
}
function payIncome(st,q){const pl=st.players[q],got={};
  for(const src of incomeSources(st,q)){const k=ZONE_PAY[src.z];pl.res[k]+=src.pts;got[k]=(got[k]||0)+src.pts}
  return got}
/* online only: the player whose turn it is made no move for 24 hours. They forfeit: their voters leave the map
   (any territory they were in reopens), their reserve and powers are gone, and play passes on without them.
   The last player left wins. Not reachable through apply, so nobody can send it as a move. */
function forfeit(st0){const st=structuredClone(st0),p=st.turn,pl=st.players[p];if(st.over||pl.out)return st;
  pl.out=true;let n=0;const hit=new Set();
  st.cells.forEach((v,i)=>{if(v===p){st.cells[i]=null;st.blocs[i]=null;n++;hit.add(CELLZ[i])}});
  for(const z of hit)delete st.won[z];
  pl.reserve=Object.fromEntries(BK.map(k=>[k,0]));pl.powers=[];delete st.undo;st.need=0;
  st.log.unshift(`${pl.name} made no move for 24 hours and forfeits${n?`: their ${n} voter${n>1?"s":""} leave the map`:""}.`);
  return passOn(st,p)}
/* after someone drops out: the last player left wins; otherwise play moves on if it was their turn */
function passOn(st,p){const live=liveSeats(st);
  if(st.draw)st.draw=Object.fromEntries(Object.entries(st.draw).filter(([q])=>!st.players[q].out));
  if(live.length===1){st.over=true;st.phase="over";st.winner=live[0];st.byForfeit=true;st.log.unshift(`${st.players[live[0]].name} wins: every other player is out.`);return st}
  if(drawAgreed(st))return endDrawn(st);
  if(p===st.turn)next(st);return st}
const liveSeats=st=>st.players.map((q,i)=>q.out?-1:i).filter(i=>i>=0);
/* online: a player resigns at any time. Their voters stay where they are, but they can no longer win */
function resign(st0,p){const st=structuredClone(st0),pl=st.players[p];if(st.over||!pl||pl.out)return st;
  pl.out=true;pl.resigned=true;pl.reserve=Object.fromEntries(BK.map(k=>[k,0]));pl.powers=[];if(p===st.turn){delete st.undo;st.need=0}
  st.log.unshift(`${pl.name} resigned. Their voters stay on the map.`);return passOn(st,p)}
/* online: a draw needs every player still in the game to agree; declining clears every offer */
const drawAgreed=st=>!!st.draw&&liveSeats(st).every(q=>st.draw[q]);
function endDrawn(st){st.over=true;st.phase="over";st.drawn=true;delete st.draw;st.log.unshift("The players agreed to a draw. Nobody wins.");return st}
function drawVote(st0,p,yes){const st=structuredClone(st0),pl=st.players[p];if(st.over||!pl||pl.out)return st;
  if(!yes){if(st.draw){delete st.draw;st.log.unshift(`${pl.name} declined the draw.`)}return st}
  const first=!st.draw||!Object.keys(st.draw).length;st.draw={...(st.draw||{}),[p]:true};
  st.log.unshift(first?`${pl.name} offers a draw.`:`${pl.name} agrees to a draw.`);return drawAgreed(st)?endDrawn(st):st}
/* who wins a finished game: the forfeit/mandate winner, else the best score among players still in; [] for a draw */
function winners(st){if(st.drawn)return[];if(st.byForfeit)return[st.winner];if(st.mandate!=null)return[st.mandate];
  const sc=scores(st),live=liveSeats(st),b=Math.max(...live.map(q=>sc[q]));return live.filter(q=>sc[q]===b)}
function next(st){
  {const p=st.turn,sc=scores(st);
   if(!st.players[p].out&&sc[p]>=MANDATE){st.over=true;st.phase="over";st.mandate=p;st.log.unshift(`${st.players[p].name} wins the mandate with ${sc[p]} of ${TOTAL_POINTS} electoral points.`);return}}
  st.reveal=null;st.gerried=0;st.cleared=0;st.fx={};st.placed={};
  /* the market persists: unbought cards wait for the next player */
  /* players who forfeited are skipped */
  do{st.turn=(st.turn+1)%st.players.length;if(st.turn===0){st.round++;if(st.round===unlockRound(st))st.log.unshift("Round "+st.round+": territory perks, gerrymanders and power cards are now unlocked.")}}while(st.players[st.turn].out);st.phase="answer";
  const q=st.turn,pl=st.players[q];
  /* income from like-minded voters in places they like */
  const got=payIncome(st,q);
  /* Industry and Hill farms perks */
  if(has(st,q,"D")){const k=scarcest(pl.res,PK);pl.res[k]++;got[k]=(got[k]||0)+1}
  if(has(st,q,"F")){pl.reserve.con++;st.log.unshift(`${pl.name} gains a Conservative voter from the Hill farms.`)}
  const n=Object.values(got).reduce((a,b)=>a+b,0);
  if(n)st.log.unshift(`${pl.name} collects ${n} policy point${n>1?"s":""} from loyal voters and holdings.`);
  st.income={who:q,got};
  enforceLimit(st,q,"answer");
  draw(st)}

export {decisionGain,PORT_BONUS,resign,drawVote,winners,liveSeats,forfeit,UNLOCK_AFTER,unlockRound,unlocked,PLACE_CAP,placedIn,reprice,dividend,POWER_PRICE,powerPrice,persuadable,appealZones,deportable,MANDATE,TOTAL_POINTS,holderOf,ZONE_PAY,THROW_COST,POWERS,POWER_MAX,isPower,priceOf,payIncome,BK,BLOCS,CELLS,CELLZ,CHOICES,COLORS,HAND,HX,INCOME_CAP,IND_CARDS,IND_PRICE,MAP,MARKET,NB,PERKS,PICK,PK,POL,PRICE,START_EACH,ZADJ,ZI,ZONES,affordable,apply,at,canBuy,canGerry,costOf,draw,drawV,esc,gerryMax,gerryTargets,has,incomeOf,incomeSources,legalCells,likes,limitOf,majorityZones,newGame,next,payFor,payWith,rand,reserveTotal,scarcest,scores,settle,shuffle,total,tradeCost,voterDeck};
