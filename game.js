/* Project Kingdom — game rules and data. Visual presentation lives in style.css. */
'use strict';
const KEY='project-kingdom-save-v01';
const PK_APP_VERSION='0.13.1'; // Kolonisatie en meerdere dorpen.
const PK_VERSION_ENDPOINT='version.json';
const TYPES={
  wood:{name:'Houthakker',resource:'Hout',icon:'🌲',field:'wood',base:[10,25,25,15]},
  clay:{name:'Kleigroeve',resource:'Klei',icon:'🧱',field:'clay',base:[25,10,25,15]},
  iron:{name:'Ertsmijn',resource:'Erts',icon:'⛏️',field:'iron',base:[25,25,10,15]},
  crop:{name:'Graanveld',resource:'Graan',icon:'🌾',field:'crop',base:[20,20,20,10]}
};
const RES=['wood','clay','iron','crop'];
const ICON={wood:'🪵',clay:'🧱',iron:'⛏️',crop:'🌾'};
const YIELD=[0,10,15,23,35,53,80,120,180,270,405];
let paused=null,offset=0;
const now=()=>(paused??Date.now())-offset;
const cap=n=>{let v=800;for(let i=2;i<=n;i++)v*=i<5?1.2:i<10?1.3:1.5;return Math.round(v)};
const storageCap=n=>n>0?cap(n):600;
const fmt=n=>Math.floor(n).toLocaleString('nl-NL');
const duration=n=>Math.round(20*Math.pow(1.55,n-1))*1000;
const speedFactor=level=>Math.pow(.95,Math.max(0,(level||1)-1));
const buildDuration=(n,main=state.buildings.main)=>Math.max(1000,Math.round(duration(n)*speedFactor(main||1)));
const trainDuration=(ms,building=state.buildings.barracks)=>Math.max(1000,Math.round(ms*speedFactor(building||1)));
const researchDuration=(ms,building=state.buildings.academy)=>Math.max(1000,Math.round(ms*speedFactor(building||1)));
const initial=()=>({
  version:1,
  plots:{},
  stock:{wood:200,clay:200,iron:200,crop:200},
  fields:['wood','crop','iron','crop','clay','crop','wood','iron','crop','clay'].map((type,i)=>({type,id:i,level:0})),
  buildings:{main:1,warehouse:0,granary:0,wall:0,rally:0,barracks:0,market:0,smithy:0,academy:0,stables:0,residence:0,workshop:0},
  queue:null,
  villageName:'Dorp 1',
  colonists:{count:0,training:[],usedSlots:0},
  last:now()
});
function load(){
  try{
    const x=JSON.parse(localStorage.getItem(KEY));
    if(x&&x.version===1&&Array.isArray(x.fields)&&x.fields.length===10&&x.stock&&x.buildings)return x;
  }catch{}
  return initial();
}
let state=load(),screen='fields',resourceOpen=null;
// Save-compatible village migration: the original root always holds the active village.
// Inactive villages are snapshots. The world and reports remain shared.
const VILLAGE_KEYS=['plots','stock','fields','buildings','queue','villageName','army','research','smithyResearch','colonists','last','economyV127a'];
const villageSnapshot=()=>Object.fromEntries(VILLAGE_KEYS.map(k=>[k,structuredClone(state[k])]));
function initVillageSystem(){
 paused=state.pausedAt??null;offset=state.clockOffset||0;
 if(!Number.isInteger(state.activeVillageId))state.activeVillageId=0;
 if(!Array.isArray(state.otherVillages))state.otherVillages=[];
 if(!state.colonists||typeof state.colonists!=='object')state.colonists={count:0,training:[],usedSlots:0};
 if(!Array.isArray(state.colonists.training))state.colonists.training=[];
 if(!Number.isInteger(state.colonists.count))state.colonists.count=0;
 if(!Number.isInteger(state.colonists.usedSlots))state.colonists.usedSlots=0;
 if(!state.villageCoordinates)state.villageCoordinates={q:0,r:0};
 if(!Array.isArray(state.villageRegistry))state.villageRegistry=[{id:0,q:0,r:0,name:state.villageName||'Dorp 1'}];
 if(!state.world)state.world={seed:Math.floor(Math.random()*2147483646)+1,discovered:[]};
 if(!Array.isArray(state.world.colonyMissions))state.world.colonyMissions=[];
}
initVillageSystem();
const villageById=id=>state.villageRegistry.find(v=>v.id===id);
const activeVillage=()=>villageById(state.activeVillageId)||state.villageRegistry[0];
const villageAt=(q,r)=>state.villageRegistry.find(v=>v.q===q&&v.r===r);
function syncVillageName(){const entry=activeVillage();if(entry)entry.name=state.villageName;}
function switchVillage(id){
 if(id===state.activeVillageId||!villageById(id))return;
 update();syncVillageName();
 state.otherVillages.push({id:state.activeVillageId,...villageSnapshot()});
 const next=state.otherVillages.find(v=>v.id===id);if(!next)return;
 state.otherVillages=state.otherVillages.filter(v=>v.id!==id);
 for(const k of VILLAGE_KEYS)if(k in next)state[k]=structuredClone(next[k]);
 state.activeVillageId=id;state.villageCoordinates={q:villageById(id).q,r:villageById(id).r};
 initScouts();initResearch();initSmithyResearch();initVillageSystem();
 update();save();screen='fields';closeModal();render();
}
function showVillageSwitcher(){
 update();const rows=state.villageRegistry.map(v=>`<button class="action" data-switch-village="${v.id}" ${v.id===state.activeVillageId?'disabled':''}>🏘️ ${safeText(v.name)} (${v.q} | ${v.r})${v.id===state.activeVillageId?' · Huidig dorp':''}</button>`).join('');
 modal(`<h2>🏰 Mijn dorpen</h2><p>Je dorpen hebben afzonderlijke grondstoffen, gebouwen, legers en onderzoek.</p>${rows}<button class="small-btn" id="pk-rename-current" style="margin-top:12px">✎ Huidig dorp hernoemen</button>`);
 document.querySelectorAll('[data-switch-village]').forEach(b=>b.onclick=()=>switchVillage(Number(b.dataset.switchVillage)));
 document.getElementById('pk-rename-current').onclick=showRenameVillage;
}

if(typeof state.villageName!=='string'||!state.villageName.trim())state.villageName='Dorp 1';
const villageName=()=>state.villageName||'Dorp 1';
const safeText=t=>String(t).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const villagePill=()=>`<button type="button" class="pill village-name-pill" data-village-switch title="Dorpen beheren">${safeText(villageName())} ▾</button>`;
if(!state.plots||typeof state.plots!=='object')state.plots={};
if(!state.buildings)state.buildings={main:1,warehouse:0,granary:0};
for(const [id,def] of Object.entries({main:1,warehouse:0,granary:0,wall:0,rally:0,barracks:0,market:0,smithy:0,academy:0,stables:0,residence:0,workshop:0})){
  if(state.buildings[id]==null)state.buildings[id]=def;
}

// Units persist inside the original village save, alongside world state.
const SCOUT_COST=[160,100,50,50],SCOUT_TRAIN_MS=600000,SCOUT_STEP_MS=400000;
// Approved infantry costs, upkeep, prerequisites and academy research times.
const INFANTRY={
 spear:{name:'Speerdrager',icon:'assets/unit-spear.png',cost:[90,100,35,25],ms:480000,researchMs:900000,attack:15,inf:35,cav:55,speed:6,carry:30,upkeep:1,barracks:1,academy:1},
 sword:{name:'Zwaardkrijger',icon:'assets/unit-sword.png',cost:[150,150,180,40],ms:720000,researchMs:1800000,attack:55,inf:45,cav:25,speed:6,carry:40,upkeep:2,barracks:3,academy:3},
 bow:{name:'Boogschutter',icon:'assets/unit-bow.png',cost:[240,80,110,50],ms:660000,researchMs:2700000,attack:30,inf:55,cav:20,speed:6,carry:20,upkeep:2,barracks:5,academy:5},
 axe:{name:'Bijlkrijger',icon:'assets/unit-axe.png',cost:[270,180,240,110],ms:900000,researchMs:3600000,attack:80,inf:25,cav:15,speed:5,carry:45,upkeep:3,barracks:7,academy:8,smithy:3},
 german:{name:'Germaanse ruiter',icon:'🐎',cost:[600,450,340,180],ms:1200000,researchMs:4500000,attack:120,inf:65,cav:50,speed:14,carry:120,upkeep:3,stables:5,academy:8,smithy:5,cavalry:true},
 noble:{name:'Edele ruiter',icon:'♞',cost:[600,700,850,240],ms:1800000,researchMs:7200000,attack:180,inf:80,cav:105,speed:10,carry:70,upkeep:4,stables:10,academy:10,smithy:10,cavalry:true},
 ram:{name:'Stormram',icon:'🪵',cost:[500,300,350,100],ms:1800000,researchMs:3600000,attack:50,inf:20,cav:10,speed:4,carry:0,upkeep:3,workshop:1,academy:5,siege:true},
 catapult:{name:'Katapult',icon:'🏗️',cost:[850,600,750,200],ms:2700000,researchMs:5400000,attack:40,inf:15,cav:10,speed:3,carry:0,upkeep:6,workshop:5,academy:10,siege:true}
};
const unitIconHtml=id=>INFANTRY[id]?.icon?.startsWith('assets/')?`<img src="${INFANTRY[id].icon}" width="28" height="28" alt="">`:`<span class="pk-emoji-unit">${INFANTRY[id]?.icon||'⚔️'}</span>`;
const unitEffectiveStat=(id,stat,levels=state.smithyResearch?.levels)=>{const base=INFANTRY[id]?.[stat]||0;return base*(1+.01*(levels?.[id]||0));};
// Wall fortifies only village defense. Oasis wildlife never benefits from a player's wall.
const wallFactor=(level=state.buildings.wall)=>Math.pow(1.035,Math.max(0,Math.min(20,level||0)));
// Siege resolution for future village battles. Only surviving engines of a victorious
// attacker can damage structures; this deliberately is NOT called for oases.
function siegeDamageOnVictory(survivors,targetBuildings,targetId){
 const rams=Math.max(0,Math.floor(survivors?.ram||0));
 const cats=Math.max(0,Math.floor(survivors?.catapult||0));
 const damage={wall:0,building:null,levels:0};
 if(rams>=5&&targetBuildings.wall>0){const levels=Math.min(targetBuildings.wall,Math.floor(rams/5));targetBuildings.wall-=levels;damage.wall=levels;}
 const valid=targetId&&targetId!=='wall'&&Object.prototype.hasOwnProperty.call(BLD,targetId)&&targetBuildings[targetId]>0;
 if(valid&&cats>=5){const levels=Math.min(targetBuildings[targetId],Math.floor(cats/5));targetBuildings[targetId]-=levels;damage.building=targetId;damage.levels=levels;}
 return damage;
}
function villageDefensePower(units,cavalryShare=0){
 const share=Math.max(0,Math.min(1,cavalryShare));
 const troopDef=Object.entries(units||{}).reduce((v,[id,n])=>v+Math.max(0,n)*((1-share)*unitEffectiveStat(id,'inf')+share*unitEffectiveStat(id,'cav')),0);
 return (troopDef+10*Math.max(0,state.buildings.wall||0))*wallFactor();
}
function initSmithyResearch(){
 if(!state.smithyResearch||typeof state.smithyResearch!=='object')state.smithyResearch={levels:{},queue:[]};
 if(!state.smithyResearch.levels||typeof state.smithyResearch.levels!=='object')state.smithyResearch.levels={};
 if(!Array.isArray(state.smithyResearch.queue))state.smithyResearch.queue=[];
}
const smithyResearchCost=(id,level)=>INFANTRY[id].cost.map(v=>Math.ceil(v*2*Math.pow(1.2,level-1)));
const smithyResearchMs=(level,building=state.buildings.smithy)=>Math.max(1000,Math.round(1200000*Math.pow(1.15,level-1)*speedFactor(building||1)));
function resolveSmithyResearch(at){
 initSmithyResearch();
 while(state.smithyResearch.queue.length&&state.smithyResearch.queue[0].end<=at){
  const item=state.smithyResearch.queue.shift();
  state.smithyResearch.levels[item.type]=Math.max(state.smithyResearch.levels[item.type]||0,item.level);
 }
}

const researchCost=def=>def.cost.map(n=>Math.ceil((n*13-0.000001)/10));
const COLONIST_COST=[2000,1500,1500,1000];
const COLONIST_RESEARCH_COST=[4000,4000,3000,2000];
const COLONY_FOUNDING_COST=[2000,2000,2000,2000];
const COLONIST_TRAIN_MS=3600000;
const COLONIST_SPEED=5;
const colonistPrerequisites=(b=state.buildings)=> (b.residence||0)>=10&&(b.academy||0)>=15&&(b.main||0)>=15;
const residenceSlots=(b=state.buildings)=> (b.residence||0)>=20?2:(b.residence||0)>=10?1:0;
// usedSlots includes expeditions already underway, so do not count them twice.
const colonistTrainingSpace=()=>Math.max(0,3*(residenceSlots()-state.colonists.usedSlots)-state.colonists.count-state.colonists.training.length);
const colonistTrainMs=()=>Math.max(1000,Math.round(COLONIST_TRAIN_MS*speedFactor(state.buildings.residence||1)));

function initResearch(){
 if(!state.research||typeof state.research!=='object')state.research={done:{},queue:null};
 if(!state.research.done||typeof state.research.done!=='object')state.research.done={};
 if(!state.research.queue||typeof state.research.queue!=='object')state.research.queue=null;
}
function resolveResearch(at){
 initResearch();const q=state.research.queue;
 if(q&&q.end<=at){if(INFANTRY[q.type]||q.type==='colonist')state.research.done[q.type]=true;state.research.queue=null;}
}
function researchRequirements(def,b=state.buildings){return (!def.barracks||(b.barracks||0)>=def.barracks)&&(!def.stables||(b.stables||0)>=def.stables)&&(b.academy||0)>=def.academy&&(!def.smithy||(b.smithy||0)>=def.smithy)&&(!def.workshop||(b.workshop||0)>=def.workshop)}
const UNIT_ICON_SCOUT='assets/unit-scout.png';
const HORSE_SCOUT={name:'Bereden verkenner',icon:'🐎',cost:[200,150,250,100],ms:900000,researchMs:2700000,attack:0,inf:15,cav:10,speed:18,carry:50,upkeep:2};
const SCOUT_TYPES={scout:{name:'Verkenner',icon:'🥾',speed:9,vision:1,upkeep:1},horse:{name:'Bereden verkenner',icon:'🐎',speed:18,vision:2,upkeep:2}};
const scoutAvailable=(type='scout')=>Math.max(0,(type==='horse'?state.army.mountedScouts:state.army.scouts)-state.army.expeditions.filter(m=>m.type===type).reduce((n,m)=>n+m.count,0));

function armyTrainingEntries(){return [...state.army.training.map(t=>({end:t,type:'scout'})),...(state.army.unitTraining||[])].sort((a,b)=>a.end-b.end)}
function lastTrainingEnd(){const list=armyTrainingEntries();return list.length?list[list.length-1].end:0}
function maxUnitOrder(def){return Math.max(0,Math.min(500,...RES.map((r,i)=>Math.floor((state.stock[r]+0.00000001)/def.cost[i]))))}
function unitAvailable(type){return type==='scout'?scoutAvailable('scout'):(state.army.units[type]||0)}
function nextArmyTrainingBoundary(cursor){const ends=[...armyTrainingEntries().map(t=>t.end),...(state.army.mountedTraining||[]),...(state.army.cavalryTraining||[]).map(t=>t.end),...(state.army.siegeTraining||[]).map(t=>t.end),...(state.smithyResearch?.queue||[]).map(t=>t.end),state.army.mountedResearch?.queue?.end,...(state.colonists?.training||[])].filter(t=>Number.isFinite(t)&&t>cursor);return ends.length?Math.min(...ends):Infinity}
function unitUnlocked(def){return researchRequirements(def)&&!!state.research.done[Object.keys(INFANTRY).find(id=>INFANTRY[id]===def)]}

function initScouts(){
 if(!state.army||typeof state.army!=='object')state.army={scouts:1,training:[],scout:{q:0,r:0,travel:null}};
 if(!Number.isFinite(state.army.scouts))state.army.scouts=1;
 if(!Array.isArray(state.army.training))state.army.training=[];
 if(!state.army.trainingStarted||typeof state.army.trainingStarted!=='object')state.army.trainingStarted={};
 if(!state.army.scout)state.army.scout={q:0,r:0,travel:null};
 if(!Number.isFinite(state.army.starvationProgress))state.army.starvationProgress=0;
 if(!Array.isArray(state.army.losses))state.army.losses=[];
 if(!state.army.units||typeof state.army.units!=='object')state.army.units={};
 if(!Array.isArray(state.army.unitTraining))state.army.unitTraining=[];
 if(!Array.isArray(state.army.cavalryTraining))state.army.cavalryTraining=[];
 if(!Array.isArray(state.army.siegeTraining))state.army.siegeTraining=[];
 if(!Number.isInteger(state.army.scout.q))state.army.scout.q=0;
 if(!Number.isInteger(state.army.scout.r))state.army.scout.r=0;
 if(!Number.isFinite(state.army.mountedScouts))state.army.mountedScouts=0;
 if(!Array.isArray(state.army.mountedTraining))state.army.mountedTraining=[];
 if(!Array.isArray(state.army.expeditions))state.army.expeditions=[];
 if(!state.army.mountedResearch||typeof state.army.mountedResearch!=='object')state.army.mountedResearch={done:false,queue:null};
 // One-time migration of a pre-0.12.7a expedition. No old journey is discarded.
 const old=state.army.scout;
 if(old.travel&&!old.migrated){const tr=old.travel, count=Math.min(state.army.scouts,Math.max(1,old.missionCount||1));
  if(count)state.army.expeditions.push({id:'legacy-'+(tr.start||Date.now()),type:'scout',count:tr.returning?Math.max(0,count-(old.missionLost||0)):count,lost:old.missionLost||0,q:old.q||0,r:old.r||0,target:old.missionTarget||{q:tr.q,r:tr.r},travel:{...tr,route:Array.isArray(tr.route)?tr.route:[],nextStepEnd:tr.nextStepEnd||tr.end}});
  if(tr.returning&&old.missionLost)state.army.scouts=Math.max(0,state.army.scouts-old.missionLost);
  old.migrated=true;old.travel=null;old.missionTarget=null;old.missionCount=0;old.q=0;old.r=0;
 }
}
// Population: one point requires one grain per hour. A field at level 0 has no workers.
const BUILDING_POP={main:3,warehouse:1,granary:1,barracks:3,market:3,smithy:3,academy:5,stables:5,residence:3,workshop:5,rally:1,wall:0};
const FIELD_POP={wood:2,clay:2,iron:3,crop:0};
function levelBand(level){return Math.min(3,Math.floor((Math.max(1,level)-1)/5))}
function populationForLevel(base,level){let total=0;for(let lv=1;lv<=Math.max(0,level);lv++)total+=base+levelBand(lv);return total}
function buildingPopulation(){return Object.entries(BUILDING_POP).reduce((sum,[id,base])=>{const lv=state.buildings[id]||0;return sum+(!state.economyV127a?(lv>0&&id!=='wall'?base+levelBand(lv):0):populationForLevel(base,lv))},0)}
function fieldPopulation(){return state.fields.reduce((sum,f)=>sum+(!state.economyV127a?(f.level>0?(FIELD_POP[f.type]||0)+levelBand(f.level):0):populationForLevel(FIELD_POP[f.type]||0,f.level)),0)}
function population(){return buildingPopulation()+fieldPopulation()}
function upkeepPerHour(){if(!state.army)return 0;const atHome=Object.entries(INFANTRY).reduce((a,[id,d])=>a+(state.army.units[id]||0)*d.upkeep,0);const stationed=Object.values(state.world?.oases||{}).reduce((s,o)=>s+((o.ownerVillage||0)===state.activeVillageId?Object.entries(o.garrison||{}).reduce((a,[id,n])=>a+n*(INFANTRY[id]?.upkeep||0),0):0),0);const moving=(state.world?.missions||[]).reduce((s,m)=>s+((m.originVillage||0)===state.activeVillageId?Object.entries(m.units||{}).reduce((a,[id,n])=>a+n*(INFANTRY[id]?.upkeep||0),0):0),0);return state.army.scouts+state.army.mountedScouts*2+atHome+stationed+moving}
function cropNet(){return perHour('crop')-population()-upkeepPerHour()}

function maxScoutOrder(){return Math.max(0,Math.min(500,...RES.map((r,i)=>Math.floor((state.stock[r]+0.000001)/SCOUT_COST[i]))))}
function applyCropInterval(hours){
 if(hours<=0)return;
 let crop=state.stock.crop,prod=perHour('crop')-population(),remaining=hours,guard=0;
 while(remaining>1e-10 && guard++<10000){
  const deficit=upkeepPerHour()-prod;
  if(deficit<=0){crop=Math.min(availableCap('crop'),crop-deficit*remaining);break;}
  if(crop>0){const toZero=crop/deficit;const step=Math.min(remaining,toZero);crop=Math.max(0,crop-deficit*step);remaining-=step;if(remaining<1e-10)break;}
  if(upkeepPerHour()<=0){crop=Math.min(availableCap('crop'),crop+prod*remaining);break;}
  const progress=state.army.starvationProgress||0;
  const timeUntilDeath=Math.max(0,(1-progress)/deficit);
  if(remaining+1e-10<timeUntilDeath){state.army.starvationProgress=progress+remaining*deficit;remaining=0;break;}
  remaining-=timeUntilDeath;state.army.starvationProgress=0;
  // Every soldier consumes grain, including those travelling or stationed at an oasis.
  // Famine removes a real unit rather than charging an invisible army.
  const candidates=[];
  for(const [id,d] of Object.entries(INFANTRY)){
   if((state.army.units[id]||0)>0)candidates.push({id,rate:d.upkeep,remove:()=>state.army.units[id]--});
   for(const o of Object.values(state.world?.oases||{}))if((o.garrison?.[id]||0)>0)candidates.push({id,rate:d.upkeep,remove:()=>{o.garrison[id]--;if(Object.values(o.garrison).reduce((a,b)=>a+b,0)<2&&o.unprotectedSince==null)o.unprotectedSince=now();}});
   for(const m of state.world?.missions||[])if((m.units?.[id]||0)>0)candidates.push({id,rate:d.upkeep,remove:()=>m.units[id]--});
  }
  // For starvation, first remove free scouts, then remove a deployed scout from its expedition.
  for(const type of ['horse','scout']){
   const available=scoutAvailable(type),rate=SCOUT_TYPES[type].upkeep;
   if(available>0)candidates.push({id:type,rate,remove:()=>{if(type==='horse')state.army.mountedScouts--;else state.army.scouts--;}});
   else for(const m of state.army.expeditions.filter(x=>x.type===type&&x.count>0))candidates.push({id:type,rate,remove:()=>{m.count--;m.lost=(m.lost||0)+1;if(type==='horse')state.army.mountedScouts--;else state.army.scouts--;}});
  }
  candidates.sort((a,b)=>b.rate-a.rate);
  if(!candidates.length){remaining=0;break;}
  const victim=candidates[0];victim.remove();
  state.army.losses.push({time:Date.now(),kind:victim.id,reason:'starvation',count:1});
  if(state.army.losses.length>30)state.army.losses=state.army.losses.slice(-30);
 }
 state.stock.crop=Math.max(0,Math.min(availableCap('crop'),crop));
 if(state.stock.crop>0||upkeepPerHour()<=perHour('crop')-population())state.army.starvationProgress=0;
}
function applyResourceInterval(from,to){
 let hours=Math.max(0,to-from)/3600000;if(!hours)return;
 for(const r of ['wood','clay','iron'])state.stock[r]=Math.max(0,Math.min(availableCap(r),state.stock[r]+perHour(r)*hours));
 applyCropInterval(hours);
}
function resolveArmyTraining(time){
 while(state.army.training.length&&state.army.training[0]<=time){const done=state.army.training.shift();delete state.army.trainingStarted[String(done)];state.army.scouts++;}
 while(state.army.unitTraining.length&&state.army.unitTraining[0].end<=time){const finished=state.army.unitTraining.shift();state.army.units[finished.type]=(state.army.units[finished.type]||0)+1;}
 while(state.army.mountedTraining.length&&state.army.mountedTraining[0]<=time){state.army.mountedTraining.shift();state.army.mountedScouts++;}
 while(state.army.cavalryTraining.length&&state.army.cavalryTraining[0].end<=time){const item=state.army.cavalryTraining.shift();state.army.units[item.type]=(state.army.units[item.type]||0)+1;}
 while(state.army.siegeTraining.length&&state.army.siegeTraining[0].end<=time){const item=state.army.siegeTraining.shift();state.army.units[item.type]=(state.army.units[item.type]||0)+1;}
 if(state.colonists){while(state.colonists.training.length&&state.colonists.training[0]<=time){state.colonists.training.shift();state.colonists.count++;}}
 const research=state.army.mountedResearch;if(research.queue&&research.queue.end<=time){research.queue=null;research.done=true;}
}
function expeditionStepMs(type){return Math.round(3600000/SCOUT_TYPES[type].speed)}
function advanceExpeditions(time){
 const active=[];
 for(const m of state.army.expeditions){
  if(m.count<=0)continue;
  let tr=m.travel,guard=0;
  while(tr&&tr.nextStepEnd<=time&&guard++<600){
   const step=Array.isArray(tr.route)?tr.route.shift():null;
   if(step){m.q=step.q;m.r=step.r;if(!tr.returning)revealScoutHex(m.q,m.r,SCOUT_TYPES[m.type].vision);}
   tr.nextStepEnd+=expeditionStepMs(m.type);
   if(tr.route?.length)continue;
   if(!tr.returning){
    const o=oasisByCoord(m.target.q,m.target.r),risk=o?Math.min(.85,.16+Object.entries(o.animals).reduce((v,[id,n])=>v+n*(ANIMALS[id]?.atk||0),0)/24000):.08;
    const random=worldHash(m.target.q,m.target.r,Math.floor(tr.start/3600000)+901+m.count);
    const lost=Math.min(m.count,Math.floor(risk*m.count)+(random<risk?1:0));
    m.lost=(m.lost||0)+lost;m.count-=lost;
    if(m.type==='horse')state.army.mountedScouts=Math.max(0,state.army.mountedScouts-lost);
    else state.army.scouts=Math.max(0,state.army.scouts-lost);
    if(m.count===0){logReport({kind:'loss',title:'Verkenners vermist',q:m.target.q,r:m.target.r,detail:`Alle verkenners van deze expeditie zijn omgekomen. Geen informatie ontvangen.`});tr=null;break;}
    const origin=villageById(m.originVillage??0)||{q:0,r:0},route=scoutRoute(m.q,m.r,origin.q,origin.r,true)||[],ms=expeditionStepMs(m.type);
    tr={q:origin.q,r:origin.r,start:tr.end,end:tr.end+route.length*ms,nextStepEnd:tr.end+ms,route,returning:true};m.travel=tr;
    if(!route.length){tr.nextStepEnd=tr.end;}
   }else{
    const o=oasisByCoord(m.target.q,m.target.r);
    state.world.scouted[oasisKey(m.target.q,m.target.r)]=true;
    logReport({kind:'scout',title:o?'Verkenning van oase':'Verkenningsrapport',q:m.target.q,r:m.target.r,detail:o?`Oase +${o.bonus*100}% ${TYPES[o.resource].resource.toLowerCase()}. Aanwezige dieren zijn hieronder weergegeven. ${m.lost||0} verkenner(s) verloren.`:`Terrein verkend. ${m.lost||0} verkenner(s) verloren.`,animals:o?Object.fromEntries(Object.entries(o.animals).map(([id,n])=>[id,Math.ceil(n)])):null});
    tr=null;break;
   }
  }
  if(tr)active.push(m);
 }
 state.army.expeditions=active;
}
const availableCap=r=>storageCap(state.buildings[r==='crop'?'granary':'warehouse']||0);
function perHour(r){const base=25+state.fields.filter(f=>f.type===r).reduce((n,f)=>n+(YIELD[f.level]??Math.round(405*Math.pow(1.5,f.level-10))),0);return base*(1+oasisBonus(r))}
// Advance idle settlements without advancing global wildlife a second time.
function tickInactiveVillages(t){
 const keys=VILLAGE_KEYS,active=villageSnapshot(),originalId=state.activeVillageId;
 for(const v of state.otherVillages){
  for(const k of keys)if(k in v)state[k]=structuredClone(v[k]);
  state.activeVillageId=v.id;initVillageSystem();initScouts();initResearch();initSmithyResearch();
  let start=Math.min(t,state.last||t),safety=0;
  while(start<t&&safety++<10000){
   let end=t;
   if(state.queue?.end>start)end=Math.min(end,state.queue.end);
   end=Math.min(end,nextArmyTrainingBoundary(start));
   for(const m of state.army.expeditions||[])if(m.travel?.nextStepEnd>start)end=Math.min(end,m.travel.nextStepEnd);
   if(state.research.queue?.end>start)end=Math.min(end,state.research.queue.end);
   if(!Number.isFinite(end)||end<=start)break;
   applyResourceInterval(start,end);start=end;
   if(state.queue?.end<=end){const q=state.queue;if(q.kind==='field')state.fields[q.id].level=Math.min(20,state.fields[q.id].level+1);else if(q.kind==='building')state.buildings[q.id]=Math.min(20,(state.buildings[q.id]||0)+1);state.queue=null;}
   resolveArmyTraining(end);resolveResearch(end);resolveSmithyResearch(end);advanceExpeditions(end);
  }
  advanceExpeditions(t);resolveArmyTraining(t);resolveResearch(t);resolveSmithyResearch(t);
  state.last=t;state.economyV127a=true;
  for(const k of keys)v[k]=structuredClone(state[k]);
 }
 for(const k of keys)state[k]=active[k];state.activeVillageId=originalId;
}
function normalizeLevelCaps(v){
 for(const f of v.fields||[])if(f.level>20)f.level=20;
 for(const k of Object.keys(v.buildings||{}))if(v.buildings[k]>20)v.buildings[k]=20;
 // A previously paid invalid upgrade is cancelled; restore cost up to storage capacity.
 const q=v.queue;
 if(q&&((q.kind==='field'&&v.fields[q.id]?.level>=20)||(q.kind==='building'&&v.buildings[q.id]>=20))){
  const cost=q.kind==='field'?price(v.fields[q.id].type,20):buildingPrice(q.id,21);
  RES.forEach((r,i)=>{const cap=storageCap(v.buildings[r==='crop'?'granary':'warehouse']||0);v.stock[r]=Math.max(v.stock[r],Math.min(cap,v.stock[r]+cost[i]));});v.queue=null;
 }
}
function update(){
 if(paused!==null)return;
 normalizeLevelCaps(state);for(const v of state.otherVillages)normalizeLevelCaps(v);
 const t=now();initWorld();initScouts();initResearch();settleKingdoms(t);initOases();advanceKingdoms(t);
 initSmithyResearch();
 let cursor=Math.min(t,state.last||t),safety=0;
 // Event-based offline progression: finish construction and training in chronological order.
 while(cursor<t&&safety++<10000){
  let boundary=t;
  if(state.queue&&state.queue.end>cursor)boundary=Math.min(boundary,state.queue.end);
  boundary=Math.min(boundary,nextArmyTrainingBoundary(cursor));
  if(state.research.queue&&state.research.queue.end>cursor)boundary=Math.min(boundary,state.research.queue.end);
  if(state.world?.missions?.length){for(const m of state.world.missions)if(m.arrive>cursor)boundary=Math.min(boundary,m.arrive);}
  for(const m of state.army.expeditions){if(m.travel?.nextStepEnd>cursor)boundary=Math.min(boundary,m.travel.nextStepEnd);}
  if(state.world?.oases)for(const o of Object.values(state.world.oases)){
   if(o.owner==='player'&&Number.isFinite(o.unprotectedSince)&&Object.values(o.garrison||{}).reduce((a,b)=>a+b,0)<2){
    const deadline=o.unprotectedSince+(1+2*worldHash(o.q,o.r,777))*3600000;
    if(deadline>cursor)boundary=Math.min(boundary,deadline);
   }else if(!o.owner&&o.cleared&&Number.isFinite(o.clearedAt)){
    const deadline=o.clearedAt+(1+2*worldHash(o.q,o.r,778))*3600000;
    if(deadline>cursor)boundary=Math.min(boundary,deadline);
   }
  }
  applyResourceInterval(cursor,boundary);if(!Number.isFinite(state.world.lastWorldTick))state.world.lastWorldTick=cursor;if(boundary>state.world.lastWorldTick){advanceOases(state.world.lastWorldTick,boundary);state.world.lastWorldTick=boundary;}cursor=boundary;
  advanceExpeditions(cursor);resolveMissions(cursor);
  if(state.queue&&state.queue.end<=cursor){
   const q=state.queue;
   if(q.kind==='field')state.fields[q.id].level=Math.min(20,state.fields[q.id].level+1);
   if(q.kind==='building')state.buildings[q.id]=Math.min(20,(state.buildings[q.id]||0)+1);
   state.queue=null;
  }
  resolveArmyTraining(cursor);resolveResearch(cursor);resolveSmithyResearch(cursor);
 }
 // Legacy saves may have timers ending before their saved last-update timestamp.
 if(state.queue&&state.queue.end<=t){const q=state.queue;if(q.kind==='field')state.fields[q.id].level=Math.min(20,state.fields[q.id].level+1);if(q.kind==='building')state.buildings[q.id]=Math.min(20,(state.buildings[q.id]||0)+1);state.queue=null;}
 resolveArmyTraining(t);resolveResearch(t);advanceExpeditions(t);resolveMissions(t);
 state.last=t;state.economyV127a=true;resolveColonies(t);tickInactiveVillages(t);save();
}

function save(){try{syncVillageName();localStorage.setItem(KEY,JSON.stringify(state))}catch{}}
function price(type,level){return TYPES[type].base.map(x=>Math.ceil(x*Math.pow(1.3,level)))}
const BLD={
  main:{name:'Hoofdgebouw',icon:'🏛️',base:[65,70,50,35]},
  warehouse:{name:'Pakhuis',icon:'📦',base:[65,70,45,30]},
  granary:{name:'Graanschuur',icon:'🌾',base:[55,60,40,35]},
  wall:{name:'Stadsmuur',icon:'🧱',base:[70,95,80,40]},
  rally:{name:'Verzamelplaats',icon:'🚩',base:[40,55,55,20]},
  barracks:{name:'Kazerne',icon:'⚔️',base:[100,110,85,65]},
  market:{name:'Marktplaats',icon:'🏪',base:[90,110,70,50]},
  smithy:{name:'Smederij',icon:'⚒️',base:[120,100,130,60]},
  academy:{name:'Academie',icon:'📚',base:[130,145,100,80]},
  stables:{name:'Stallen',icon:'🐎',base:[170,150,130,110]},
  residence:{name:'Residentie',icon:'👑',base:[140,180,120,100]},
  workshop:{name:'Werkplaats',icon:'🏗️',base:[220,190,240,130]}
};
const buildingPrice=(id,lvl)=>BLD[id].base.map(c=>Math.ceil(c*Math.pow(1.3,Math.max(0,lvl-1))));
const enough=c=>RES.every((r,i)=>state.stock[r]>=c[i]);
function startBuild(kind,id,cost,next){
  update();
  const current=kind==='field'?state.fields[id]?.level:kind==='building'?state.buildings[id]:undefined;
  if(!Number.isInteger(current)||current>=20||next!==current+1||state.queue||!enough(cost)||next>20)return;
  RES.forEach((r,i)=>state.stock[r]-=cost[i]);
  state.queue={kind,id,next,start:now(),end:now()+buildDuration(next)};
  save();
  closeModal();
  render();
}
const $=s=>document.querySelector(s);
function renderResources(){
  const el=$('#resources'),net=cropNet();
  el.innerHTML=RES.map(r=>`<button class="resource ${state.stock[r]>=availableCap(r)?'full':''}" data-res="${r}"><span class="emoji">${ICON[r]}</span><span class="num">${fmt(state.stock[r])}</span><span class="cap">/ ${fmt(availableCap(r))}</span>${r==='crop'?`<span class="pk-crop-net ${net<0?'pk-negative':'pk-positive'}">${net>=0?'+':''}${fmt(net)}/u</span>`:''}</button>`).join('');
  const p=$('#productionPanel');
  p.classList.toggle('hidden',!resourceOpen);
  if(resourceOpen==='crop')p.innerHTML=`<b>🌾 Graanbalans</b><div>Brutoproductie: <b>+${fmt(perHour('crop'))}/u</b></div><div>Gebouwen: <b>−${fmt(buildingPopulation())}/u</b></div><div>Landerijen: <b>−${fmt(fieldPopulation())}/u</b></div><div>Troepen: <b>−${fmt(upkeepPerHour())}/u</b></div><div>Netto: <b class="${net<0?'pk-negative':'pk-positive'}">${net>=0?'+':''}${fmt(net)}/u</b></div><div>Populatie: <b>${fmt(population())}</b></div>${net<0&&state.stock.crop<=0?'<div class="pk-negative">⚠️ Hongersnood: troepen sterven geleidelijk.</div>':''}`;
  else if(resourceOpen)p.innerHTML=`${ICON[resourceOpen]} <b>${TYPES[resourceOpen].resource}</b> · +${fmt(perHour(resourceOpen))} per uur · opslag ${fmt(state.stock[resourceOpen])} / ${fmt(availableCap(resourceOpen))}`;
  el.querySelectorAll('button').forEach(b=>b.addEventListener('click',()=>{resourceOpen=resourceOpen===b.dataset.res?null:b.dataset.res;renderResources()}));
}

const LAND_PLOTS=[
 {id:0,x:13.5,y:10.5,w:24,h:16},
 {id:1,x:50,y:14,w:29,h:14},
 {id:2,x:15,y:31,w:26,h:17},
 {id:3,x:14,y:53.5,w:27,h:15},
 {id:4,x:15,y:75,w:28,h:16},
 {id:5,x:86,y:53.5,w:27,h:15},
 {id:6,x:86,y:10.5,w:24,h:16},
 {id:7,x:85,y:31,w:26,h:17},
 {id:8,x:50,y:83,w:31,h:16},
 {id:9,x:85,y:75,w:28,h:16}
];
function renderFields(){
  const standardTypes=['wood','crop','iron','crop','clay','crop','wood','iron','crop','clay'];
  const pools=Object.fromEntries(RES.map(r=>[r,state.fields.filter(f=>f.type===r)]));
  const standard=RES.every(r=>pools[r].length===standardTypes.filter(t=>t===r).length);
  const arranged=standard?standardTypes.map(r=>pools[r].shift()):state.fields;
  const spots=LAND_PLOTS.map(pos=>{
    const f=arranged[pos.id],busy=state.queue?.kind==='field'&&state.queue.id===f.id;
    return `<button type="button" class="land-hotspot ${busy?'land-busy':''}" style="left:${pos.x}%;top:${pos.y}%;width:${pos.w}%;height:${pos.h}%" data-field="${f.id}" aria-label="${TYPES[f.type].name} ${f.id+1}, niveau ${f.level}"><span class="land-level">${busy?'🔨 ':''}${ICON[f.type]} ${f.level}</span></button>`;
  }).join('');
  const tiles=state.fields.map(f=>`<button class="pk-field-tile" data-field="${f.id}" aria-label="${TYPES[f.type].name}, niveau ${f.level}"><img src="assets/${f.type}-v022.png" alt="" draggable="false"><span>${state.queue?.kind==='field'&&state.queue.id===f.id?'🔨 ':''}${ICON[f.type]} ${TYPES[f.type].name} · ${f.level}</span></button>`).join('');
  return `<div class="scene-head"><div><h1>De landerijen</h1></div>${villagePill()}</div><p class="note" style="margin:4px 12px 10px">Grondstofvelden: 🪵 ${state.fields.filter(f=>f.type==='wood').length} · 🧱 ${state.fields.filter(f=>f.type==='clay').length} · ⛏️ ${state.fields.filter(f=>f.type==='iron').length} · 🌾 ${state.fields.filter(f=>f.type==='crop').length}</p>${standard?`<section class="landscape-scene" aria-label="Geïllustreerde landerijen met tien interactieve grondstofvelden"><img class="landscape-art" src="assets/landerijen-v040.webp" alt="Geïllustreerd landschap met aanklikbare grondstofvelden; aantallen worden erboven weergegeven" draggable="false">${spots}<button type="button" class="land-village" data-open-village aria-label="Ga naar de dorpskern"><span>🏰 Dorp</span></button></section>`:`<section class="pk-field-grid" aria-label="Landerijen met afwijkende grondstofverdeling">${tiles}</section><button class="action pk-field-village" data-open-village>🏰 Naar de dorpskern</button>`}`;
}

const VILLAGE_PLOTS=[
 {n:1,x:67,y:26},{n:2,x:79,y:35},{n:3,x:80,y:46},
 {n:4,x:75,y:57},{n:5,x:50,y:63},{n:6,x:24,y:57},
 {n:7,x:20,y:46},{n:8,x:20,y:35},{n:9,x:33,y:26}
];
function plotArt(type){
  return type==='warehouse'?'assets/warehouse-v050.png'
    :type==='granary'?'assets/granary-v050.png'
    :type==='barracks'?'assets/barracks-v070.png'
    :type==='market'?'assets/market-v081.png'
    :type==='smithy'?'assets/smithy-v082.png'
    :type==='academy'?'assets/academy-v090.png'
    :type==='stables'?'assets/stables-v0112.png'
    :type==='residence'?'assets/residence-v010.png'
    :type==='workshop'?'assets/workshop-v010.png'
    :null;
}
function renderVillage(){
  const rallyBuilt=(state.buildings.rally||0)>0;
  const wallBuilt=(state.buildings.wall||0)>0;
  const plots=VILLAGE_PLOTS.map(p=>{
    const type=state.plots[p.n];
    const art=plotArt(type);
    return `<button class="village-plot plot-${p.n} ${[1,2,9].includes(p.n)?'village-rear':'village-front'} ${art?'village-occupied':''}" style="left:${p.x}%;top:${p.y}%" data-plot="${p.n}" aria-label="Bouwplaats ${p.n}${type?', '+BLD[type].name:''}">${art?`<img src="${art}?v=0129b" alt="" class="building-asset" onerror="this.hidden=true;this.nextElementSibling.hidden=false"><span class="pk-building-fallback" hidden>${BLD[type]?.icon||'🏠'}</span><span class="level-badge">${state.buildings[type]||'🔨'}</span>`:`<span class="plot-number">${p.n}</span>`}</button>`;
  }).join('');
  return `<div class="scene-head"><div><h1>De dorpskern</h1></div>${villagePill()}</div>
  <section class="village-layout" aria-label="Illustratie van een dorp met negen bouwplaatsen">
    <img class="village-art" src="${wallBuilt?'assets/village-wall-integrated-v0112.png':'assets/village-no-wall-v0112.png'}" alt="Dorpskern met hoofdgebouw, negen bouwplaatsen, een rivier en brug" draggable="false">
    ${rallyBuilt?`<img class="village-rally-v011" src="assets/rally-v060.png" alt="" draggable="false">`:''}
    ${plots}
    <button class="village-main-hotspot" data-building="main" aria-label="Hoofdgebouw verbeteren"><span class="level-badge">${state.buildings.main||1}</span></button>
    <button class="fixed-hotspot fixed-rally ${rallyBuilt?'is-built':''}" data-building="rally" aria-label="${rallyBuilt?'Verzamelplaats verbeteren':'Verzamelplaats bouwen'}">${rallyBuilt?`<span class="level-badge">${state.buildings.rally||1}</span>`:`<span class="fixed-placeholder">🚩</span>`}</button>
    <button class="fixed-hotspot fixed-wall ${wallBuilt?'is-built':''}" data-building="wall" aria-label="${wallBuilt?'Stadsmuur verbeteren':'Stadsmuur bouwen'}">${wallBuilt?`<span class="level-badge">${state.buildings.wall||1}</span>`:`<span class="fixed-placeholder">🛡️</span>`}</button>
  </section>
  `;
}
function barracksReady(b=state.buildings){return (b.main||0)>=3 && (b.rally||0)>=1;}
function marketReady(b=state.buildings){return (b.main||0)>=3;}
function smithyReady(b=state.buildings){return (b.main||0)>=5 && (b.barracks||0)>=3;}
function academyReady(b=state.buildings){return (b.main||0)>=5 && (b.barracks||0)>=3;}
function stablesReady(b=state.buildings){return (b.academy||0)>=5 && (b.smithy||0)>=3;}
function residenceReady(b=state.buildings){return (b.main||0)>=5;}
function workshopReady(b=state.buildings){return (b.main||0)>=10 && (b.academy||0)>=10;}
function typeReady(type,b=state.buildings){
  if(type==='barracks')return barracksReady(b);
  if(type==='market')return marketReady(b);
  if(type==='smithy')return smithyReady(b);
  if(type==='academy')return academyReady(b);
  if(type==='stables')return stablesReady(b);
  if(type==='residence')return residenceReady(b);
  if(type==='workshop')return workshopReady(b);
  return true;
}
function buildRequirementText(type){
  if(type==='barracks')return `Vereisten: hoofdgebouw niveau 3 ${(state.buildings.main||0)>=3?'✅':'🔒'} · verzamelplaats niveau 1 ${(state.buildings.rally||0)>=1?'✅':'🔒'}`;
  if(type==='market')return `Vereiste: hoofdgebouw niveau 3 ${(state.buildings.main||0)>=3?'✅':'🔒'}`;
  if(type==='smithy')return `Vereisten: hoofdgebouw niveau 5 ${(state.buildings.main||0)>=5?'✅':'🔒'} · kazerne niveau 3 ${(state.buildings.barracks||0)>=3?'✅':'🔒'}`;
  if(type==='academy')return `Vereisten: hoofdgebouw niveau 5 ${(state.buildings.main||0)>=5?'✅':'🔒'} · kazerne niveau 3 ${(state.buildings.barracks||0)>=3?'✅':'🔒'}`;
  if(type==='stables')return `Vereisten: academie niveau 5 ${(state.buildings.academy||0)>=5?'✅':'🔒'} · smederij niveau 3 ${(state.buildings.smithy||0)>=3?'✅':'🔒'}`;
  if(type==='residence')return `Vereiste: hoofdgebouw niveau 5 ${(state.buildings.main||0)>=5?'✅':'🔒'}`;
  if(type==='workshop')return `Vereisten: hoofdgebouw niveau 10 ${(state.buildings.main||0)>=10?'✅':'🔒'} · academie niveau 10 ${(state.buildings.academy||0)>=10?'✅':'🔒'}`;
  return 'Direct beschikbaar';
}
function beginPlacedBuilding(plot,type){
  update();
  if(state.queue||state.plots[plot]||Object.values(state.plots).includes(type)||!typeReady(type))return;
  const cost=buildingPrice(type,1);
  if(!enough(cost))return;
  RES.forEach((r,i)=>state.stock[r]-=cost[i]);
  state.plots[plot]=type;
  const t=now();
  state.queue={kind:'building',id:type,next:1,start:t,end:t+buildDuration(1)};
  save();closeModal();render();
}
function placeExistingBuilding(plot,type){
  if(state.plots[plot]||Object.values(state.plots).includes(type))return;
  state.plots[plot]=type;save();closeModal();render();
}
function buildOptionHtml(type){
  const builtLevel=state.buildings[type]||0;
  const placed=Object.values(state.plots).includes(type);
  if(placed)return '';
  const ready=typeReady(type);
  const cost=buildingPrice(type,1);
  const placeOnly=builtLevel>0;
  const disabled=!placeOnly&&( !ready || state.queue || !enough(cost));
  const title=placeOnly
    ? `${BLD[type].icon} Plaats ${BLD[type].name} (niveau ${builtLevel})`
    : `${BLD[type].icon} Bouw ${BLD[type].name} · niveau 1${!ready?' 🔒':''}`;
  const actionAttr=placeOnly?`data-place-existing="${type}"`:`data-build-place="${type}"`;
  const details=buildRequirementText(type);
  const costs=placeOnly?`<p class="subtle">Dit gebouw is al gebouwd en kan gratis op een vrije plek worden neergezet.</p>`:costHtml(cost,BUILDING_POP[type]||0);
  return `<div class="build-option"><button class="action ${!placeOnly&&!ready?'locked-choice':''}" ${actionAttr} ${disabled?'disabled':''}>${title}</button><div class="subtle">${details}</div>${costs}${!placeOnly&&ready?affordability(cost):''}</div>`;
}
function showPlot(n){
  update();
  const built=state.plots[n];
  if(built){showBuilding(built);return;}
  const controls=['warehouse','granary','market','barracks','smithy','academy','stables','residence','workshop'].map(buildOptionHtml).filter(Boolean).join('');
  modal(`<h2>🏗️ Bouwplaats ${n}</h2><p>Jij bepaalt waar je gebouwen komen te staan.</p>${controls||'<p>Alle beschikbare gebouwen hebben al een plek gekregen. Andere gebouwen volgen later.</p>'}<p class="subtle">Je begint met 600 opslagruimte. Pakhuis en graanschuur verhogen dat naar 800 op niveau 1.</p>`);
  document.querySelectorAll('[data-place-existing]').forEach(b=>b.addEventListener('click',()=>placeExistingBuilding(n,b.dataset.placeExisting)));
  document.querySelectorAll('[data-build-place]').forEach(b=>b.addEventListener('click',()=>beginPlacedBuilding(n,b.dataset.buildPlace)));
}
// v0.12: persistent, seeded hex-world. The world is independent of village progression.
const WORLD_RADIUS=10;
let mapCamera={x:0,y:0,zoom:1},mapSelection=null, mapMounted=false;
const worldArt=new Image();worldArt.src='assets/fantasyhextiles_v3.png';
const scoutMapArt=new Image();scoutMapArt.src='assets/unit-scout.png';
const worldHash=(q,r,salt=0)=>{let x=(Math.imul(q+1027,374761393)^Math.imul(r+2049,668265263)^Math.imul(state.world.seed+salt,2246822519))|0;x=Math.imul(x^(x>>>13),1274126177);return ((x^(x>>>16))>>>0)/4294967296};
function initWorld(){
 if(!state.world||!Number.isInteger(state.world.seed)){
   state.world={seed:Math.floor(Math.random()*2147483646)+1,discovered:[]};
 }
 if(!Array.isArray(state.world.discovered))state.world.discovered=[];
 // 3x3 beginning around our hometown. Fogged tiles keep their content hidden.
 for(let q=-1;q<=1;q++)for(let r=-1;r<=1;r++){
  const key=`${q},${r}`;if(!state.world.discovered.includes(key))state.world.discovered.push(key);
 }
 save();
}
function worldTerrain(q,r){
 const village=villageAt(q,r)||npcAt(q,r);if(village)return {name:village.name,sprite:[1,1],kind:'village'};
 const n=worldHash(q,r);
 if(n<.09)return {name:'Water',sprite:[6,0],kind:'water'};
 if(n<.17)return {name:'Heuvels',sprite:[3,0],kind:'hills'};
 if(n<.23)return {name:'Bergen',sprite:[5,0],kind:'mountain'};
 if(n<.45)return {name:'Dicht bos',sprite:[2,0],kind:'forest'};
 if(n<.65)return {name:'Bos',sprite:[1,0],kind:'forest'};
 if(n<.73)return {name:'Moeras',sprite:[4,1],kind:'swamp'};
 if(n<.83)return {name:'Akkerland',sprite:[3,1],kind:'field'};
 if(n<.94)return {name:'Grasland',sprite:[0,0],kind:'plain'};
 return {name:'Open vlakte',sprite:[6,1],kind:'plain'};
}

// Stable field distribution, decided at world generation, revealed on scouting.
function fieldDistribution(q,r){
 const t=worldTerrain(q,r),n=worldHash(q,r,611),roll=worldHash(q,r,612);
 if(n<.10)return [1,1,1,7]; // approximately 10% exceptional grain villages
 const options={forest:[[4,2,1,3],[3,2,2,3],[2,2,2,4]],mountain:[[1,2,4,3],[2,1,4,3],[2,2,2,4]],hills:[[1,2,4,3],[2,2,3,3],[2,2,2,4]],swamp:[[2,4,1,3],[2,3,2,3],[2,2,2,4]],field:[[2,2,2,4],[1,2,1,6],[2,1,2,5]],plain:[[2,2,2,4],[1,2,1,6],[2,2,1,5]]};
 const list=options[t.kind]||[[2,2,2,4]];return list[Math.min(list.length-1,Math.floor(roll*list.length))];
}
const fieldDistributionHtml=a=>`<div class="cost-grid"><div class="cost">🪵<br><b>${a[0]}</b></div><div class="cost">🧱<br><b>${a[1]}</b></div><div class="cost">⛏️<br><b>${a[2]}</b></div><div class="cost">🌾<br><b>${a[3]}</b></div></div>`;
function canFoundAt(q,r){
 if(!state.world.discovered.includes(oasisKey(q,r)))return false;
 const t=worldTerrain(q,r);
 if(t.kind==='water'||t.kind==='village'||oasisByCoord(q,r))return false;
 return [...state.villageRegistry,...state.world.kingdoms].every(v=>hexDistance(q,r,v.q,v.r)>=2); 
}
function foundNewVillage(q,r){
 update();if(!canFoundAt(q,r)||!state.research.done.colonist||state.colonists.count<3||state.colonists.usedSlots>=residenceSlots()||!enough(COLONY_FOUNDING_COST))return;
 const origin=activeVillage(),travelMs=Math.max(1,hexDistance(origin.q,origin.r,q,r))*3600000/COLONIST_SPEED;
 if(!confirm(`Drie kolonisten vanuit ${origin.name} naar ${q} | ${r} sturen? Stichtingskosten: 2.000 van elke grondstof. De kosten en kolonisten worden direct afgeschreven.`))return;
 RES.forEach((r,i)=>state.stock[r]-=COLONY_FOUNDING_COST[i]);state.colonists.count-=3;state.colonists.usedSlots++;
 state.world.colonyMissions.push({q,r,originVillage:state.activeVillageId,start:now(),arrive:now()+travelMs});
 save();closeModal();render();
}
function resolveColonies(t){
 const pending=[];
 for(const m of state.world.colonyMissions||[]){
  if(m.arrive>t){pending.push(m);continue;}
  // No new village may overwrite a village established while the expedition traveled.
  if(!canFoundAt(m.q,m.r)){
   const source=m.originVillage===state.activeVillageId?state.colonists:state.otherVillages.find(v=>v.id===m.originVillage)?.colonists;
   if(source)source.usedSlots=Math.max(0,(source.usedSlots||0)-1);
   logReport({kind:'other',title:'Kolonisatie mislukt',q:m.q,r:m.r,detail:'De gekozen locatie is niet langer geschikt. De kolonisten en stichtingskosten zijn verloren; de kolonisatieplaats is vrijgegeven.'});continue;
  }
  const id=Math.max(...state.villageRegistry.map(v=>v.id))+1;
  const fresh=initial(),distribution=fieldDistribution(m.q,m.r),types=['wood','clay','iron','crop'];
  fresh.fields=distribution.flatMap((count,i)=>Array.from({length:count},()=>({type:types[i],level:0}))).map((f,i)=>({...f,id:i}));
  fresh.villageName=`Dorp ${id+1}`;fresh.army={scouts:0,training:[],scout:{q:m.q,r:m.r,travel:null}};
  fresh.research={done:{},queue:null};fresh.smithyResearch={levels:{},queue:[]};fresh.economyV127a=true;fresh.last=m.arrive;
  state.otherVillages.push({id,...Object.fromEntries(VILLAGE_KEYS.map(k=>[k,structuredClone(fresh[k])]))});
  state.villageRegistry.push({id,q:m.q,r:m.r,name:fresh.villageName});
  revealScoutHex(m.q,m.r,1);
  logReport({kind:'other',icon:'🏘️',title:`Nieuw dorp gesticht: ${fresh.villageName}`,q:m.q,r:m.r,detail:`De kolonisten hebben ${fresh.villageName} gesticht. Het dorp begint met 200 van elke grondstof en opslagcapaciteit 600.`});
 }
 state.world.colonyMissions=pending;
}
// v0.12.8a Wilde Oases: persistent world population, missions and military reports.
const ANIMALS={
 snake:{name:'Slang',icon:'🐍',atk:45,inf:8,cav:5},wolf:{name:'Wolf',icon:'🐺',atk:22,inf:12,cav:8},hyena:{name:'Hyena',icon:'🐾',atk:32,inf:18,cav:12},eagle:{name:'Adelaar',icon:'🦅',atk:25,inf:12,cav:18},
 boar:{name:'Wild zwijn',icon:'🐗',atk:35,inf:25,cav:15},lion:{name:'Leeuw',icon:'🦁',atk:90,inf:55,cav:35},tiger:{name:'Tijger',icon:'🐅',atk:105,inf:50,cav:40},
 moose:{name:'Eland',icon:'🫎',atk:65,inf:70,cav:45},bear:{name:'Beer',icon:'🐻',atk:85,inf:75,cav:55},croc:{name:'Krokodil',icon:'🐊',atk:100,inf:80,cav:50},bison:{name:'Wisent',icon:'🐂',atk:75,inf:95,cav:65},
 rhino:{name:'Neushoorn',icon:'🦏',atk:125,inf:125,cav:110},elephant:{name:'Olifant',icon:'🐘',atk:150,inf:160,cav:145}
};
const OASIS_HERDS={forest:{wolf:80,boar:40,bear:20},field:{hyena:120,lion:40,boar:20},plain:{hyena:120,lion:40,boar:20},swamp:{snake:120,croc:80,boar:40},mountain:{eagle:100,bear:40,bison:30},hills:{wolf:80,moose:45,bear:35}};
const oasisKey=(q,r)=>`${q},${r}`;
const oasisByCoord=(q,r)=>state.world.oases?.[oasisKey(q,r)]||null;
function makeOasis(q,r){
 const t=worldTerrain(q,r),key=oasisKey(q,r),rare=worldHash(q,r,400)<.15;
 const primary={forest:'wood',mountain:'iron',hills:'iron',swamp:'clay',field:'crop',plain:'crop'};
 const resource=t.kind!=='field'&&t.kind!=='plain'&&worldHash(q,r,401)<.10?'crop':primary[t.kind];
 let base=OASIS_HERDS[t.kind]||OASIS_HERDS.forest;
 // Savanna colossi are rare; give some rare plains herds heavier defenders.
 if(rare&&(t.kind==='plain'||t.kind==='field')&&worldHash(q,r,402)<.55)base={hyena:60,lion:80,rhino:60,elephant:40};
 if(rare&&t.kind==='forest'){base=worldHash(q,r,403)<.5?{wolf:80,moose:60,bear:40,bison:20}:{wolf:60,boar:50,bear:25,tiger:20};}
 const original={};for(const [id,n] of Object.entries(base)){original[id]=Math.max(1,Math.round(n*(.8+.4*worldHash(q,r,430+Object.keys(ANIMALS).indexOf(id)))))}
 return {q,r,resource,bonus:rare?.5:.25,owner:null,cleared:false,animals:{...original},original,unprotectedSince:null,lastWildUpdate:now()};
}
function initOases(){
 if(!state.world)return;
 if(!state.world.oases||typeof state.world.oases!=='object'){
  const candidates=[];
  for(let q=-WORLD_RADIUS;q<=WORLD_RADIUS;q++)for(let r=-WORLD_RADIUS;r<=WORLD_RADIUS;r++){
   if(distanceTo({q,r},{q:0,r:0})<=3)continue;
   const terrain=worldTerrain(q,r);
   if(terrain.kind==='water'||terrain.kind==='village')continue;
   candidates.push({q,r,score:worldHash(q,r,500)});
  }
  candidates.sort((a,b)=>a.score-b.score);
  const target=Math.round(candidates.length*.05),picked=[];
  for(const c of candidates){
   if(picked.length>=target)break;
   if(state.world.kingdoms.some(k=>distanceTo(c,k)<=3)||picked.some(p=>distanceTo(p,c)<3))continue;
   picked.push(c);
  }
  state.world.oases={};for(const x of picked)state.world.oases[oasisKey(x.q,x.r)]=makeOasis(x.q,x.r);
 }
 for(const oasis of Object.values(state.world.oases)){
  if(oasis.animals)for(const id of Object.keys(oasis.animals))oasis.animals[id]=Math.max(0,Math.round(oasis.animals[id]));
  // Old saves did not timestamp cleared, unclaimed oases. Start their grace period
  // from the installation of this version, never retroactively punish a player.
  if(oasis.cleared&&!oasis.owner&&!Number.isFinite(oasis.clearedAt))oasis.clearedAt=now();
 }
 if(!Array.isArray(state.world.reports))state.world.reports=[];
 if(!Array.isArray(state.world.missions))state.world.missions=[];
 if(!state.world.scouted||typeof state.world.scouted!=='object')state.world.scouted={};
}
function logReport(report){state.world.reports.unshift({id:`${Date.now()}-${Math.random().toString(36).slice(2,6)}`,time:Date.now(),read:false,...report});state.world.reports=state.world.reports.slice(0,100)}
const oasisBonus=r=>Object.values(state.world?.oases||{}).reduce((sum,o)=>sum+(o.owner==='player'&&(o.ownerVillage||0)===state.activeVillageId&&o.resource===r?o.bonus:0),0);
function advanceOases(from,to){
 const hours=Math.max(0,(to-from)/3600000);
 for(const o of Object.values(state.world.oases||{})){
  if(o.owner==='player'){
   const count=Object.values(o.garrison||{}).reduce((a,b)=>a+b,0);
   if(count>=2){o.unprotectedSince=null;continue;}
   if(o.unprotectedSince===null||o.unprotectedSince===undefined)o.unprotectedSince=from;
   const age=Math.max(0,(to-o.unprotectedSince)/3600000);
   // Testable deterministic hazard, continuous over time (not one roll per page load).
   const threshold=1+2*worldHash(o.q,o.r,777);
   if(age>=threshold){if(count){const units=Object.fromEntries(Object.entries(o.garrison||{}).filter(([,n])=>n>0));const speed=Math.min(...Object.keys(units).map(id=>INFANTRY[id]?.speed||5));const origin=villageById(o.ownerVillage??0)||{q:0,r:0};const travelMs=Math.ceil(hexDistance(origin.q,origin.r,o.q,o.r)/speed*3600000);state.world.missions.push({kind:'return',q:o.q,r:o.r,units,originVillage:o.ownerVillage??0,arrive:to+travelMs,travelMs});}o.owner=null;o.cleared=false;o.garrison={};o.unprotectedSince=null;o.animals={...o.original};logReport({kind:'loss',q:o.q,r:o.r,title:'Oase verloren',detail:'Wilde dieren hebben je onbewaakte oase overgenomen. De productiebonus is vervallen.'});}
  }else if(o.cleared&&!o.owner){
   // An unclaimed, cleared oasis is not a permanent free claim: wildlife returns
   // at a stable, seed-derived instant between one and three unattended hours.
   if(!Number.isFinite(o.clearedAt))o.clearedAt=from;
   const deadline=o.clearedAt+(1+2*worldHash(o.q,o.r,778))*3600000;
   if(to>=deadline){
    o.cleared=false;o.clearedAt=null;o.animals={...o.original};o.wildRecovery={};o.lastWildUpdate=deadline;
    logReport({kind:'loss',q:o.q,r:o.r,title:'Wilde dieren teruggekeerd',detail:'De vrijgemaakte oase is niet op tijd geclaimd. De oorspronkelijke dierenpopulatie is teruggekeerd; versla de dieren opnieuw om deze oase vrij te maken.'});
   }
  }else if(!o.cleared&&hours>0){
   for(const id of Object.keys(o.original)){const extra=(o.wildRecovery?.[id]||0)+o.original[id]*.25*hours,whole=Math.floor(extra);o.animals[id]=Math.min(o.original[id],Math.round(o.animals[id]||0)+whole);o.wildRecovery ||= {};o.wildRecovery[id]=extra-whole;}
  }
 }
}
function splitLosses(counts,lossRatio,atLeastOne=false){
 const entries=Object.entries(counts).filter(([,n])=>n>0);
 const total=entries.reduce((v,[,n])=>v+n,0);
 const dead=Math.min(total-(atLeastOne?1:0),Math.max(0,Math.round(total*lossRatio)));
 const alloc=entries.map(([id,n])=>({id,n,dead:Math.floor(n*dead/total),frac:n*dead/total%1}));
 let left=dead-alloc.reduce((a,x)=>a+x.dead,0);
 alloc.sort((a,b)=>b.frac-a.frac);for(const e of alloc)if(left>0&&e.dead<e.n){e.dead++;left--}
 const survivors={};for(const e of alloc)survivors[e.id]=e.n-e.dead;
 return survivors;
}
function fightOasis(o,attackers,arrivalTime=now()){
 const atk=Object.entries(attackers).reduce((s,[id,n])=>s+unitEffectiveStat(id,'attack')*n,0);
 const cavalryAttack=Object.entries(attackers).reduce((v,[id,n])=>v+(INFANTRY[id]?.cavalry?unitEffectiveStat(id,'attack')*n:0),0);
 const share=atk>0?cavalryAttack/atk:0;
 const def=Object.entries(o.animals).reduce((s,[id,n])=>s+((1-share)*(ANIMALS[id]?.inf||0)+share*(ANIMALS[id]?.cav??ANIMALS[id]?.inf??0))*Math.ceil(n),0)*1.05;
 const winner=atk>def;
 const ratio=Math.pow(Math.min(atk,def)/Math.max(1,atk,def),1.5);
 const survivingAttackers=winner?splitLosses(attackers,ratio):{};
 const survivingAnimals=winner?{}:splitLosses(Object.fromEntries(Object.entries(o.animals).map(([id,n])=>[id,Math.ceil(n)])),Math.min(.95,ratio),true);
 const priorAnimals=Object.fromEntries(Object.entries(o.animals).map(([id,n])=>[id,Math.ceil(n)]));
 o.animals=winner?Object.fromEntries(Object.keys(o.original).map(id=>[id,0])):survivingAnimals;o.wildRecovery={};
 o.cleared=winner;
 o.clearedAt=winner?arrivalTime:null;
 logReport({kind:'battle',title:winner?'Overwinning bij oase':'Aanval op oase mislukt',q:o.q,r:o.r,winner,attackers,attackLeft:survivingAttackers,defenders:priorAnimals,defenseLeft:survivingAnimals,attackPower:Math.round(atk),defensePower:Math.round(def)});
 return survivingAttackers;
}
function resolveMissions(t){
 const active=[];
 for(const m of state.world.missions){
  if(m.arrive>t){active.push(m);continue;}
  const o=oasisByCoord(m.q,m.r);
  if(m.kind==='return'){
   const target=m.originVillage??0,army=target===state.activeVillageId?state.army:state.otherVillages.find(v=>v.id===target)?.army;
   if(army){army.units ||= {};for(const [id,n] of Object.entries(m.units))army.units[id]=(army.units[id]||0)+n;}
  }else if(m.kind==='reinforce'){
   if(o?.owner==='player'&&(o.ownerVillage||0)===(m.originVillage??0)){
    o.garrison ||= {};for(const [id,n] of Object.entries(m.units))o.garrison[id]=(o.garrison[id]||0)+n;
    if(Object.values(o.garrison).reduce((a,b)=>a+b,0)>=2)o.unprotectedSince=null;
   }else active.push({kind:'return',q:m.q,r:m.r,units:m.units,originVillage:m.originVillage??0,arrive:m.arrive+m.travelMs});
  }else if(m.kind==='attack'){
   if(o){
    const from=m.originVillage??0,homeSmithy=state.smithyResearch,foreign=from===state.activeVillageId?null:state.otherVillages.find(v=>v.id===from);
    if(foreign?.smithyResearch)state.smithyResearch=foreign.smithyResearch;
    const survivors=o.cleared||o.owner==='player'?m.units:fightOasis(o,m.units,m.arrive);
    state.smithyResearch=homeSmithy;
    if(Object.values(survivors).some(n=>n>0))active.push({kind:'return',q:m.q,r:m.r,units:survivors,originVillage:m.originVillage??0,arrive:m.arrive+m.travelMs});
   }else active.push({kind:'return',q:m.q,r:m.r,units:m.units,originVillage:m.originVillage??0,arrive:m.arrive+m.travelMs});
  }
 }
 state.world.missions=active;
}
function oasisStatus(o){
 if(o.owner!=='player')return o.cleared?'Vrijgemaakt':'Wild gebied';
 return Object.values(o.garrison||{}).reduce((a,b)=>a+b,0)>=2?'Beschermd':'Onbewaakt';
}
function sendOasisMission(o,kind){
 update();if(!o||kind==='attack'&&(o.owner||o.cleared)||kind==='reinforce'&&(o.owner!=='player'||(o.ownerVillage||0)!==state.activeVillageId))return;
 const units={};
 for(const id of Object.keys(INFANTRY).filter(id=>!INFANTRY[id].siege)){
  const input=document.getElementById(`pk-send-${id}`),n=Number(input?.value||0);
  if(!Number.isSafeInteger(n)||n<0||n>(state.army.units[id]||0))return;
  if(n)units[id]=n;
 }
 if(!Object.keys(units).length){alert('Selecteer eerst ten minste één soldaat.');return;}
 const slowest=Math.min(...Object.keys(units).map(id=>INFANTRY[id].speed));
 const travelMs=Math.ceil(hexDistance(activeVillage().q,activeVillage().r,o.q,o.r)/slowest*3600000);
 for(const [id,n] of Object.entries(units))state.army.units[id]-=n;
 state.world.missions.push({kind,q:o.q,r:o.r,units,originVillage:state.activeVillageId,arrive:now()+travelMs,travelMs});
 save();closeModal();render();
}
function sendOasisReinforcementHome(o){
 update();if(o?.owner!=='player'||(o.ownerVillage||0)!==state.activeVillageId)return;
 const g=o.garrison||{};const units={};
 for(const id of Object.keys(INFANTRY)){
  const n=Number(document.getElementById(`pk-recall-${id}`)?.value||0);
  if(!Number.isSafeInteger(n)||n<0||n>(g[id]||0))return;
  if(n)units[id]=n;
 }
 if(!Object.keys(units).length)return;
 for(const [id,n] of Object.entries(units))g[id]-=n;
 if(Object.values(g).reduce((a,b)=>a+b,0)<2)o.unprotectedSince=now();
 const travelMs=Math.ceil(hexDistance(activeVillage().q,activeVillage().r,o.q,o.r)/Math.min(...Object.keys(units).map(id=>INFANTRY[id].speed))*3600000);
 state.world.missions.push({kind:'return',q:o.q,r:o.r,units,originVillage:state.activeVillageId,arrive:now()+travelMs,travelMs});
 save();closeModal();render();
}
function claimOasis(o){
 update();if(!o||o.owner||!o.cleared||!state.world.discovered.includes(oasisKey(o.q,o.r)))return;
 const claimed=Object.values(state.world.oases).filter(x=>x.owner==='player'&&(x.ownerVillage||0)===state.activeVillageId).length;
 const level=state.buildings.residence||0,slots=level>=15?3:level>=10?2:level>=5?1:0;
 if(claimed>=slots)return;
 o.owner='player';o.ownerVillage=state.activeVillageId;o.clearedAt=null;o.unprotectedSince=now();o.garrison={};save();showWorldTile(o.q,o.r);renderResources();
}
function unitInputRows(ids,prefix,counts){return `<div class="pk-mission-rows">${ids.filter(id=>(counts[id]||0)>0).map(id=>`<label>${unitIconHtml(id)}<span>${INFANTRY[id].name} (${counts[id]})</span><input id="${prefix}-${id}" type="number" min="0" max="${counts[id]}" value="0" inputmode="numeric"></label>`).join('')}</div>`}
let reportFilter='all';
const reportCategory=r=>r.kind==='scout'?'scout':r.kind==='battle'?'battle':'other';
function unreadReports(){return (state.world?.reports||[]).filter(r=>r.read===false).length;}
function renderUnread(){const badge=document.getElementById('pk-unread-badge');if(badge){const n=unreadReports();badge.textContent=n>99?'99+':n;badge.hidden=!n;}}
function showReports(){
 update();const tabs=[['all','Alles'],['scout','Verkenning'],['battle','Gevechten'],['other','Overig']];
 const list=state.world.reports.map((r,i)=>({...r,index:i})).filter(r=>reportFilter==='all'||reportCategory(r)===reportFilter);
 modal(`<h2>📜 Berichten en rapporten</h2><p class="subtle">${unreadReports()} ongelezen · maximaal 100 bewaarde berichten</p><div class="pk-report-tabs">${tabs.map(([id,label])=>`<button class="small-btn ${reportFilter===id?'selected':''}" data-filter="${id}">${label}</button>`).join('')}</div>${list.length?list.map(r=>`<div class="pk-message-row ${r.read===false?'unread':''}"><button class="pk-report-item" data-report="${r.index}"><strong>${r.kind==='battle'?'⚔️':r.kind==='scout'?'🥾':r.icon||(r.title.startsWith('Nieuw dorp gesticht:')?'🏘️':'⚠️')} ${safeText(r.title)}</strong><small>${new Date(r.time).toLocaleString('nl-NL')} · ${Number.isFinite(r.q)?r.q+' | '+r.r:'Koninkrijk'} ${r.read===false?'· Nieuw':''}</small></button><button class="pk-report-delete" data-delete-report="${r.index}" aria-label="Verwijder bericht">✕</button></div>`).join(''):'<p>Geen berichten in deze categorie.</p>'}`);
 document.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{reportFilter=b.dataset.filter;showReports()});
 document.querySelectorAll('[data-report]').forEach(b=>b.onclick=()=>showReport(Number(b.dataset.report)));
 document.querySelectorAll('[data-delete-report]').forEach(b=>b.onclick=()=>{state.world.reports.splice(Number(b.dataset.deleteReport),1);save();renderUnread();showReports()});
 renderUnread();
}
function reportTable(title,counts,left,animals=false){
 const ids=Object.keys(counts||{}).filter(id=>counts[id]>0);const defs=animals?ANIMALS:INFANTRY;
 return `<h3>${title}</h3><div class="pk-report-scroll"><table class="pk-report-table"><thead><tr><th></th>${ids.map(id=>`<th title="${safeText(defs[id]?.name||id)}"><span>${animals?defs[id]?.icon:unitIconHtml(id)}</span><small>${safeText(defs[id]?.name||id)}</small></th>`).join('')}</tr></thead><tbody><tr><th>Aantal</th>${ids.map(id=>`<td>${Math.round(counts[id])}</td>`).join('')}</tr><tr><th>Verlies</th>${ids.map(id=>`<td>${Math.max(0,Math.round(counts[id])-Math.round(left[id]||0))}</td>`).join('')}</tr><tr><th>Over</th>${ids.map(id=>`<td>${Math.round(left[id]||0)}</td>`).join('')}</tr></tbody></table></div>`;
}
function showReport(index){
 const r=state.world.reports[index];if(!r)return;r.read=true;save();renderUnread();
 const content=r.kind==='battle'?`${reportTable('⚔️ Aanvaller',r.attackers,r.attackLeft)}${reportTable('🛡️ Wilde dieren',r.defenders,r.defenseLeft,true)}<p><b>Gevechtssterkte:</b> ⚔️ ${fmt(r.attackPower)} · 🛡️ ${fmt(r.defensePower)}</p><p>${r.winner?'De dieren zijn verslagen. De oase is vrijgemaakt.':'De aanval is afgeslagen.'}</p>`:
 r.kind==='scout'?`<p>${safeText(r.detail||'')}</p>${r.animals?reportTable('Waargenomen dieren',r.animals,r.animals,true):''}`:`<p>${safeText(r.detail||'')}</p>`;
 modal(`<button class="small-btn" id="pk-back-reports">← Rapporten</button><h2>${safeText(r.title)}</h2><p class="subtle">${new Date(r.time).toLocaleString('nl-NL')} · ${r.q} | ${r.r}</p>${content}`);
 document.getElementById('pk-back-reports').onclick=showReports;
}
function renderMap(){
 initWorld();
 return `<div class="scene-head"><div><h1>De wereld</h1><p>Ontdek je eigen koninkrijk</p></div>${villagePill()}<span class="pill" id="worldCounter">${state.world.discovered.length} ontdekt</span></div>
  <div class="world-map-shell"><canvas id="kingdomWorld" aria-label="Hexagonwereldkaart"></canvas>
  <div class="map-controls"><button type="button" data-world-zoom="in" aria-label="Inzoomen">＋</button><button type="button" data-world-zoom="out" aria-label="Uitzoomen">−</button><button type="button" data-world-zoom="home" aria-label="Centreer op eigen dorp">⌂</button></div></div>
  <p class="note" id="scoutStatus">Tik op een ontdekt vakje of de rand van de mist om je verkenner automatisch een route te laten lopen.</p>
  ${(state.world.colonyMissions||[]).length?`<p class="note">🏡 Kolonisten onderweg: ${state.world.colonyMissions.map(m=>`${m.q} | ${m.r} (nog ${clockTime(m.arrive-now())})`).join(', ')}</p>`:''}<button type="button" class="pk-map-reports" id="pk-map-reports">📜 Berichten en rapporten</button><p class="world-credit">Kaarttegels: The Clover Patch, Fantasy Hex Tiles (CC BY 4.0).</p>`;
}
let mapRedraw=null;
function setupWorld(){
 const canvas=document.getElementById('kingdomWorld');if(!canvas)return;
 const wrap=canvas.parentElement,ctx=canvas.getContext('2d');
 const scale=2.18,stepX=32*scale*.75,stepY=28*scale;
 const known=new Set(state.world.discovered);
 const at=(q,r)=>({x:q*stepX,y:r*stepY+(q%2!==0?stepY/2:0)});
 const draw=()=>{
  known.clear();for(const key of state.world.discovered)known.add(key);
  const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(2,window.devicePixelRatio||1);
  if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)}
  ctx.setTransform(dpr,0,0,dpr,0,0);ctx.fillStyle='#14261d';ctx.fillRect(0,0,w,h);
  ctx.save();ctx.translate(w/2+mapCamera.x,h/2+mapCamera.y);ctx.scale(mapCamera.zoom,mapCamera.zoom);
  ctx.imageSmoothingEnabled=false;
  for(let q=-WORLD_RADIUS;q<=WORLD_RADIUS;q++)for(let r=-WORLD_RADIUS;r<=WORLD_RADIUS;r++){
    const {x,y}=at(q,r),key=`${q},${r}`,visible=known.has(key),t=worldTerrain(q,r);
    const dx=x+mapCamera.x/mapCamera.zoom,dy=y+mapCamera.y/mapCamera.zoom;
    if(Math.abs(dx)>w/(mapCamera.zoom*2)+130||Math.abs(dy)>h/(mapCamera.zoom*2)+130)continue;
    if(visible&&worldArt.complete&&worldArt.naturalWidth){
      ctx.drawImage(worldArt,t.sprite[0]*32,t.sprite[1]*48,32,48,x-32*scale/2,y-24*scale,32*scale,48*scale);
    }else{
      // Hex footprint: width 32, height 28; obscure unexplored locations.
      ctx.beginPath();let pts=[[x-16*scale,y],[x-8*scale,y-14*scale],[x+8*scale,y-14*scale],[x+16*scale,y],[x+8*scale,y+14*scale],[x-8*scale,y+14*scale]];
      pts.forEach(([px,py],i)=>i?ctx.lineTo(px,py):ctx.moveTo(px,py));ctx.closePath();ctx.fillStyle='#26382f';ctx.fill();ctx.strokeStyle='#45584b';ctx.lineWidth=1;ctx.stroke();
    }
    const oasis=visible?oasisByCoord(q,r):null;
    if(oasis){
      ctx.beginPath();ctx.arc(x,y-5,18,0,Math.PI*2);ctx.fillStyle='#254837';ctx.fill();ctx.strokeStyle=oasis.bonus===.5?'#ffd969':'#d8bd85';ctx.lineWidth=oasis.bonus===.5?4:2.5;ctx.stroke();
      ctx.textAlign='center';ctx.font='21px system-ui';ctx.fillStyle='#fff7db';ctx.fillText(oasis.resource==='wood'?'🌲':oasis.resource==='crop'?'🌾':oasis.resource==='clay'?'🧱':'⛏️',x,y+2);
      if(oasis.bonus===.5){ctx.font='bold 13px system-ui';ctx.fillStyle='#ffdc68';ctx.fillText('★',x+16,y-21);}
    }
    if(visible&&npcAt(q,r)){
      ctx.beginPath();ctx.arc(x+14,y-19,10,0,Math.PI*2);ctx.fillStyle='#883931';ctx.fill();ctx.strokeStyle='#ffda91';ctx.lineWidth=1.5;ctx.stroke();
      ctx.fillStyle='#fff0c1';ctx.font='bold 15px serif';ctx.textAlign='center';ctx.fillText('♛',x+14,y-14);
    }
    if(mapSelection&&mapSelection.q===q&&mapSelection.r===r){ctx.beginPath();ctx.ellipse(x,y,29,27,0,0,Math.PI*2);ctx.strokeStyle='#ffe7aa';ctx.lineWidth=2.5;ctx.stroke()}
  }
  for(const m of state.world.colonyMissions||[]){const spot=at(m.q,m.r);ctx.font='20px system-ui';ctx.textAlign='center';ctx.fillStyle='#f8dba2';ctx.fillText('🏡',spot.x,spot.y-10);}
  for(const m of state.army.expeditions){
   if(!m.travel)continue;
   const spot=at(m.q,m.r);
   ctx.fillStyle='#fce3a7';ctx.strokeStyle='#183b28';ctx.lineWidth=2.5;ctx.beginPath();ctx.arc(spot.x,spot.y-16,11,0,Math.PI*2);ctx.fill();ctx.stroke();
   if(m.type==='scout'&&scoutMapArt.complete&&scoutMapArt.naturalWidth){ctx.drawImage(scoutMapArt,spot.x-11,spot.y-27,22,22)}else{ctx.font='17px system-ui';ctx.textAlign='center';ctx.fillStyle='#132f24';ctx.fillText(SCOUT_TYPES[m.type]?.icon||'🥾',spot.x,spot.y-11);}
   const stops=m.travel.route||[];
   ctx.strokeStyle='#f7d78b';ctx.lineWidth=2;ctx.setLineDash([4,4]);ctx.beginPath();ctx.moveTo(spot.x,spot.y-16);
   for(const node of stops){const v=at(node.q,node.r);ctx.lineTo(v.x,v.y-16)}
   ctx.stroke();ctx.setLineDash([]);
  }
  ctx.restore();
 };
 mapRedraw=draw;
 const redraw=()=>{draw()};worldArt.addEventListener('load',redraw,{once:true});scoutMapArt.addEventListener('load',redraw,{once:true});draw();
 const pointers=new Map();let dragStart=null,moved=false,pinch=null;
 const px=e=>({x:e.clientX-canvas.getBoundingClientRect().left,y:e.clientY-canvas.getBoundingClientRect().top});
 canvas.addEventListener('pointerdown',e=>{canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,px(e));if(pointers.size===1){dragStart=px(e);moved=false}else if(pointers.size===2){let a=[...pointers.values()];pinch=Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y)}});
 canvas.addEventListener('pointermove',e=>{if(!pointers.has(e.pointerId))return;let old=pointers.get(e.pointerId),pos=px(e);pointers.set(e.pointerId,pos);if(pointers.size===2){let a=[...pointers.values()],dist=Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y);if(pinch)mapCamera.zoom=Math.max(.65,Math.min(2.7,mapCamera.zoom*dist/pinch));pinch=dist;moved=true}else{mapCamera.x+=pos.x-old.x;mapCamera.y+=pos.y-old.y;if(Math.hypot(pos.x-dragStart.x,pos.y-dragStart.y)>7)moved=true}draw()});
 canvas.addEventListener('pointerup',e=>{const pos=px(e);pointers.delete(e.pointerId);if(!moved&&pointers.size===0){
    let nearest=null,dist=Infinity;for(let q=-WORLD_RADIUS;q<=WORLD_RADIUS;q++)for(let r=-WORLD_RADIUS;r<=WORLD_RADIUS;r++){
      let a=at(q,r),sx=canvas.clientWidth/2+mapCamera.x+a.x*mapCamera.zoom,sy=canvas.clientHeight/2+mapCamera.y+a.y*mapCamera.zoom,d=Math.hypot(pos.x-sx,pos.y-sy);if(d<dist){nearest={q,r};dist=d}
    }
    if(nearest&&dist<stepY*mapCamera.zoom*.7){mapSelection=nearest;draw();showWorldTile(nearest.q,nearest.r)}
  }if(pointers.size<2)pinch=null;});
 canvas.addEventListener('pointercancel',e=>{pointers.delete(e.pointerId);pinch=null});
 canvas.addEventListener('wheel',e=>{e.preventDefault();mapCamera.zoom=Math.max(.65,Math.min(2.7,mapCamera.zoom*(e.deltaY>0?.9:1.1)));draw()},{passive:false});
 wrap.querySelectorAll('[data-world-zoom]').forEach(b=>b.addEventListener('click',()=>{if(b.dataset.worldZoom==='home'){const v=activeVillage();mapCamera={x:-v.q*stepX,y:-(v.r*stepY+(v.q%2!==0?stepY/2:0)),zoom:1}}else{mapCamera.zoom=Math.max(.65,Math.min(2.7,mapCamera.zoom*(b.dataset.worldZoom==='in'?1.2:1/1.2)))}draw()}));
}
function adjacent(q,r,a,b){let dq=q-a,dr=r-b;return (dq===0&&Math.abs(dr)===1)||(Math.abs(dq)===1&&(dr===0||dr===(a%2!==0?1:-1)));}
function hexDistance(q,r,toQ=0,toR=0){
 const key=(a,b)=>`${a},${b}`,queue=[[q,r,0]],seen=new Set([key(q,r)]);
 for(let i=0;i<queue.length;i++){
  const [a,b,d]=queue[i];if(a===toQ&&b===toR)return d;
  for(const [dq,dr] of [[0,-1],[0,1],[1,0],[-1,0],[1,a%2!==0?1:-1],[-1,a%2!==0?1:-1]]){
   const x=a+dq,y=b+dr,k=key(x,y);if(Math.abs(x)>WORLD_RADIUS||Math.abs(y)>WORLD_RADIUS||seen.has(k))continue;
   seen.add(k);queue.push([x,y,d+1]);
  }
 }
 return Math.abs(q-toQ)+Math.abs(r-toR);
}
// Neighbour rules use the same odd-column offset layout as the canvas.
function hexNeighbours(q,r){
 return [[q,r-1],[q,r+1],[q-1,r],[q+1,r],
         [q-1,r+(q%2!==0?1:-1)],[q+1,r+(q%2!==0?1:-1)]]
  .filter(([x,y])=>Math.abs(x)<=WORLD_RADIUS&&Math.abs(y)<=WORLD_RADIUS);
}
function revealScoutHex(q,r,radius=1){
 if(!state.world||!Array.isArray(state.world.discovered))return;
 const seen=new Set(state.world.discovered);
 for(let x=q-radius;x<=q+radius;x++)for(let y=r-radius-1;y<=r+radius+1;y++){
  if(Math.abs(x)<=WORLD_RADIUS&&Math.abs(y)<=WORLD_RADIUS&&hexDistance(q,r,x,y)<=radius)seen.add(`${x},${y}`);
 }
 state.world.discovered=[...seen];
}
function scoutRoute(fromQ,fromR,toQ,toR,allowUnknownDestination=false){
 const goal=`${toQ},${toR}`,known=new Set(state.world.discovered),start=`${fromQ},${fromR}`;
 if(!known.has(goal)&&!allowUnknownDestination)return null;
 const queue=[[fromQ,fromR]],came=new Map([[start,null]]);
 for(let i=0;i<queue.length;i++){
  const [q,r]=queue[i],key=`${q},${r}`;
  if(key===goal){
   const path=[];let cur=key;
   while(cur!==start){const [x,y]=cur.split(',').map(Number);path.unshift({q:x,r:y});cur=came.get(cur);}
   return path;
  }
  for(const [x,y] of hexNeighbours(q,r)){
   const next=`${x},${y}`;
   if(came.has(next)||(!known.has(next)&&next!==goal))continue;
   came.set(next,key);queue.push([x,y]);
  }
 }
 return null;
}
function dispatchScout(q,r){
 update();const type=document.getElementById('pk-scout-type')?.value||'scout',available=scoutAvailable(type);
 const n=Number(document.getElementById('pk-scout-count')?.value||1);
 if(!SCOUT_TYPES[type]||!Number.isSafeInteger(n)||n<1||n>available)return;
 const origin=activeVillage(),path=scoutRoute(origin.q,origin.r,q,r,!state.world.discovered.includes(`${q},${r}`));
 if(!path?.length){alert('Er is nog geen route beschikbaar. Ontdek eerst de aangrenzende hexagons.');return;}
 const ms=expeditionStepMs(type),t=now();
 state.army.expeditions.push({id:`${t}-${Math.random().toString(36).slice(2,7)}`,type,count:n,lost:0,q:origin.q,r:origin.r,originVillage:state.activeVillageId,target:{q,r},travel:{q,r,start:t,end:t+path.length*ms,nextStepEnd:t+ms,route:path,returning:false}});
 save();closeModal();render();
}
function showWorldTile(q,r){
 update();const known=state.world.discovered.includes(oasisKey(q,r));
 const start=activeVillage(),path=scoutRoute(start.q,start.r,q,r,!known);
 const can=!!path?.length&&(scoutAvailable('scout')>0||scoutAvailable('horse')>0);
 const choices=[['scout',scoutAvailable('scout')],['horse',scoutAvailable('horse')]].filter(([,n])=>n>0);
 const expedition=can?`<div class="pk-mission-box"><label>Soort verkenner <select id="pk-scout-type">${choices.map(([id,n])=>`<option value="${id}">${SCOUT_TYPES[id].name} (${n})</option>`).join('')}</select></label><label>Aantal verkenners <input type="number" id="pk-scout-count" value="1" min="1" max="${Math.max(...choices.map(c=>c[1]))}"></label><p class="subtle" id="pk-scout-eta">Reistijd heen: ${clockTime(path.length*expeditionStepMs(choices[0][0]))}</p><button class="action" id="sendScout">🥾 Verken · ${path.length} velden</button></div>`:'';
 const bindScout=()=>{if(!can)return;const button=$('#sendScout'),sel=$('#pk-scout-type'),input=$('#pk-scout-count'),eta=$('#pk-scout-eta');if(button)button.onclick=()=>dispatchScout(q,r);if(sel)sel.onchange=()=>{const available=scoutAvailable(sel.value);input.max=available;input.value=Math.min(Number(input.value)||1,available);eta.textContent=`Reistijd heen: ${clockTime(path.length*expeditionStepMs(sel.value))}`;};};
 if(!known){modal(`<h2>🌫️ Onbekend gebied</h2><p>Dit terrein is nog niet verkend.</p><p class="subtle">${can?'Verkenners keren automatisch terug. Je ontvangt pas na terugkomst een rapport.':'Ontdek eerst de aangrenzende hexagons, of wacht tot je verkenners terug zijn.'}</p>${expedition}`);bindScout();return;}
 const t=worldTerrain(q,r),o=oasisByCoord(q,r),scouted=state.world.scouted[oasisKey(q,r)];
 if(t.kind==='village'){showTown(q,r);return;}
 if(t.kind==='water'){modal(`<h2>Water</h2><p>Coördinaten: ${q} | ${r}</p><p>Op water kun je geen dorp stichten.</p>${expedition}`);bindScout();return;}
 if(!o){const fields=fieldDistribution(q,r),eligible=canFoundAt(q,r),slots=residenceSlots()>state.colonists.usedSlots,ready=eligible&&slots&&state.research.done.colonist&&state.colonists.count>=3&&enough(COLONY_FOUNDING_COST);modal(`<h2>${t.name}</h2><p>Terrein: ${t.name.toLowerCase()}</p><p>Coördinaten: ${q} | ${r}</p><h3>🏡 Grondstofverdeling voor een nieuw dorp</h3>${fieldDistributionHtml(fields)}<p class="subtle">${eligible?'Geschikte dorpslocatie':'Niet geschikt: water, oase, bestaand dorp of minder dan 2 hexagonstappen afstand.'}</p><p>Stichtingskosten: 2.000 per grondstof, naast drie kolonisten.</p>${costHtml(COLONY_FOUNDING_COST)}<button class="action" id="pk-found-village" ${ready?'':'disabled'}>${ready?'🏘️ Nieuw dorp stichten':!eligible?'Niet geschikt':!slots?'Geen vrije kolonisatieplaats':!state.research.done.colonist?'Kolonisten nog niet onderzocht':state.colonists.count<3?'Drie kolonisten nodig':'Onvoldoende grondstoffen'}</button>${expedition}`);const founding=$('#pk-found-village');if(founding)founding.onclick=()=>foundNewVillage(q,r);bindScout();return;}
 if(!scouted&&o.owner!=='player'){
  modal(`<h2>🌿 ${safeText(TYPES[o.resource].resource)}oase +${o.bonus*100}%</h2><p>Terrein: ${t.name} · ${q} | ${r}</p><p>Deze oase is ontdekt. Welke dieren er leven, ontdek je pas wanneer verkenners levend terugkeren.</p>${expedition}`);bindScout();return;
 }
 const animals=Object.entries(o.animals).filter(([,n])=>n>0).map(([id,n])=>`${ANIMALS[id].icon} ${ANIMALS[id].name}: <b>${Math.ceil(n)}</b>`).join('<br>');
 const slots=(state.buildings.residence||0)>=15?3:(state.buildings.residence||0)>=10?2:(state.buildings.residence||0)>=5?1:0;
 const owned=Object.values(state.world.oases).filter(x=>x.owner==='player'&&(x.ownerVillage||0)===state.activeVillageId).length;
 const g=Object.values(o.garrison||{}).reduce((a,b)=>a+b,0);
 const claim=o.cleared&&!o.owner?`<p>✅ Deze oase is vrijgemaakt. Open de <b>residentie</b> om haar te claimen (niveau 5, 10 of 15).</p><p class="subtle">⚠️ Zonder eigenaar keren de wilde dieren na 1 tot 3 uur terug. Nog maximaal ${clockTime(Math.max(0,(o.clearedAt||now())+(1+2*worldHash(o.q,o.r,778))*3600000-now()))}.</p>`:'';
 const attack=!o.cleared&&!o.owner?`<h3>⚔️ Aanvallen</h3><p class="subtle">Eenheden reizen met de langzaamste deelnemer. De uitkomst wordt bij aankomst berekend.</p>${unitInputRows(Object.keys(INFANTRY).filter(id=>!INFANTRY[id].siege),'pk-send',state.army.units)}<button class="action" id="pk-attack">Stuur aanval</button>`:'';
 const reinforce=o.owner==='player'&&(o.ownerVillage||0)===state.activeVillageId?`<h3>🛡️ Garnizoen</h3><p>Gestationeerd: ${g} · <b>${oasisStatus(o)}</b>${g<2&&o.unprotectedSince!==null?` · ${clockTime(now()-o.unprotectedSince)} onbewaakt`:''}</p><p class="subtle">Twee soldaten beschermen deze oase volledig tegen wilde dieren.</p>${unitInputRows(Object.keys(INFANTRY).filter(id=>!INFANTRY[id].siege),'pk-send',state.army.units)}<button class="action" id="pk-reinforce">Versterking sturen</button><h3>Troepen terugroepen</h3>${unitInputRows(Object.keys(INFANTRY).filter(id=>!INFANTRY[id].siege),'pk-recall',o.garrison||{})}<button class="small-btn" id="pk-recall-units">Terugroepen</button>`:'';
 modal(`<h2>🌿 ${safeText(TYPES[o.resource].resource)}oase +${o.bonus*100}%</h2><p>Terrein: ${t.name} · ${q} | ${r}</p><p><b>Status:</b> ${oasisStatus(o)}</p>${!o.cleared&&!o.owner?`<h3>Wilde dieren</h3><p>${animals||'Geen dieren'}</p>`:''}${claim}${attack}${reinforce}`);
 const bind=(id,cb)=>{const el=document.getElementById(id);if(el)el.onclick=cb};
 bind('pk-attack',()=>sendOasisMission(o,'attack'));bind('pk-reinforce',()=>sendOasisMission(o,'reinforce'));bind('pk-recall-units',()=>sendOasisReinforcementHome(o));
}

function renderQueue(){
  const q=state.queue,el=$('#queue');
  if(!q){el.innerHTML='';return}
  let label=q.kind==='field'?TYPES[state.fields[q.id].type].name:BLD[q.id].name;
  let left=Math.max(0,Math.ceil((q.end-now())/1000)),total=q.end-q.start;
  el.innerHTML=`<strong>🔨 In aanbouw: ${label} → niveau ${q.next}</strong><div>Resterend: ${Math.floor(left/60)}:${String(left%60).padStart(2,'0')}</div><div class="meter"><div style="width:${Math.min(100,Math.max(0,(now()-q.start)/total*100))}%"></div></div>`;
}
function render(){
  if(paused!==null){if(!$('#resume')||!$('#app').inert)vacation();return;}
  update();
  renderResources();
  const mainEl=$('#main');
  if(screen==='messages'){if(!$('#modalBackdrop').classList.contains('hidden'))closeModal();screen='fields';showReports();}
  if(screen!=='map'||!mainEl.querySelector('#kingdomWorld')){
    mainEl.innerHTML=screen==='fields'?renderFields():screen==='village'?renderVillage():renderMap();
    if(screen==='map'){setupWorld();const reports=document.getElementById('pk-map-reports');if(reports)reports.onclick=showReports;}
  }
  renderQueue();
  if(publicView&&publicView.signature!==JSON.stringify(standings()))publicView.refresh();
  refreshLiveTimers();
  if(screen==='map'){
    const status=$('#scoutStatus');
    if(status)status.innerHTML=state.army.expeditions.length?state.army.expeditions.map(m=>`<div>${SCOUT_TYPES[m.type].icon} ${m.count} ${SCOUT_TYPES[m.type].name.toLowerCase()}(s) · ${m.travel.returning?'terugreis':'heenreis'} ${m.target.q} | ${m.target.r} · nog <span data-timer-end="${m.travel.end}">${clockTime(m.travel.end-now())}</span></div>`).join(''):`🥾 ${scoutAvailable('scout')} verkenner(s), 🐎 ${scoutAvailable('horse')} bereden verkenner(s) beschikbaar.`;
    const counter=$('#worldCounter');if(counter)counter.textContent=`${state.world.discovered.length} ontdekt`;
    if(mapRedraw)mapRedraw();
  }
  document.querySelectorAll('.bottom button').forEach(b=>b.classList.toggle('active',b.dataset.screen===screen));renderUnread();
  document.querySelectorAll('[data-village-switch]').forEach(b=>b.addEventListener('click',showVillageSwitcher));
  document.querySelectorAll('[data-field]').forEach(b=>b.addEventListener('click',()=>showField(+b.dataset.field)));
  document.querySelectorAll('[data-open-village]').forEach(b=>b.addEventListener('click',()=>{screen='village';render()}));
  document.querySelectorAll('[data-building]').forEach(b=>b.addEventListener('click',()=>showBuilding(b.dataset.building)));
  document.querySelectorAll('[data-plot]').forEach(b=>b.addEventListener('click',()=>showPlot(+b.dataset.plot)));
}
function modal(html){publicView=null;$('#modal').innerHTML=`<button class="close" aria-label="Sluiten" id="closeModal">✕</button>`+html;$('#modalBackdrop').classList.remove('hidden');$('#closeModal').onclick=closeModal}
function showRenameVillage(){
 modal(`<h2>🏡 Dorp hernoemen</h2><p>Kies een naam voor je dorp (maximaal 24 tekens).</p><form id="villageRenameForm"><input class="village-name-input" id="villageNameInput" maxlength="24" required value="${safeText(villageName())}" aria-label="Dorpsnaam"><p class="subtle" id="villageNameError"></p><button type="submit" class="action">Naam opslaan</button></form>`);
 const input=$('#villageNameInput');input.focus();input.select();
 $('#villageRenameForm').onsubmit=e=>{e.preventDefault();const name=input.value.trim();if(!name||name.length>24){$('#villageNameError').textContent='Vul een naam in van maximaal 24 tekens.';return;}state.villageName=name;save();closeModal();render();};
}
function closeModal(){publicView=null;if(paused!==null)return;$('#modalBackdrop').classList.add('hidden')}
// Project Kingdom v0.10.1: estimate affordability using current production.
function affordability(cost){
  const missing=RES.map((r,i)=>({r,needed:cost[i],have:state.stock[r],rate:r==='crop'?cropNet():perHour(r),cap:availableCap(r)}));
  const blocked=missing.filter(x=>x.needed>x.cap);
  if(blocked.length){
    const names=blocked.map(x=>x.r==='crop'?'graanschuur':'pakhuis');
    const unique=[...new Set(names)];
    return `<p class="affordability warning">📦 Opslag te klein voor deze upgrade. Verbeter eerst ${unique.length===2?'je pakhuis en graanschuur':unique[0]==='pakhuis'?'je pakhuis':'je graanschuur'}.</p>`;
  }
  if(enough(cost))return '<p class="affordability ready">✓ Voldoende grondstoffen: je kunt bouwen.</p>';
  // Real stock accumulates until capped; the slowest resource sets the target.
  const hours=Math.max(...missing.map(x=>Math.max(0,x.needed-x.have)/x.rate));
  if(!Number.isFinite(hours))return '<p class="affordability warning">Geen productie voor een benodigde grondstof.</p>';
  const date=new Date(Date.now()+Math.ceil(hours*3600000));
  const clock=date.toLocaleTimeString('nl-NL',{hour:'2-digit',minute:'2-digit'});
  const day=date.toLocaleDateString('nl-NL',{weekday:'long',day:'numeric',month:'long'});
  const today=new Date().toDateString()===date.toDateString();
  return `<p class="affordability">🕒 Voldoende grondstoffen ${today?'vandaag':'op '+day} om <b>${clock}</b></p>`;
}
// Project Kingdom v0.10.1: estimate affordability using current production.
function affordability(cost){
  const missing=RES.map((r,i)=>({r,needed:cost[i],have:state.stock[r],rate:r==='crop'?cropNet():perHour(r),cap:availableCap(r)}));
  const blocked=missing.filter(x=>x.needed>x.cap);
  if(blocked.length){
    const names=blocked.map(x=>x.r==='crop'?'graanschuur':'pakhuis');
    const unique=[...new Set(names)];
    return `<p class="affordability warning">📦 Opslag te klein voor deze upgrade. Verbeter eerst ${unique.length===2?'je pakhuis en graanschuur':unique[0]==='pakhuis'?'je pakhuis':'je graanschuur'}.</p>`;
  }
  if(enough(cost))return '<p class="affordability ready">✓ Voldoende grondstoffen: je kunt bouwen.</p>';
  // Real stock accumulates until capped; the slowest resource sets the target.
  const hours=Math.max(...missing.map(x=>Math.max(0,x.needed-x.have)/x.rate));
  if(!Number.isFinite(hours))return '<p class="affordability warning">Geen productie voor een benodigde grondstof.</p>';
  const date=new Date(Date.now()+Math.ceil(hours*3600000));
  const clock=date.toLocaleTimeString('nl-NL',{hour:'2-digit',minute:'2-digit'});
  const day=date.toLocaleDateString('nl-NL',{weekday:'long',day:'numeric',month:'long'});
  const today=new Date().toDateString()===date.toDateString();
  return `<p class="affordability">🕒 Voldoende grondstoffen ${today?'vandaag':'op '+day} om <b>${clock}</b></p>`;
}
function costHtml(cost,extra=null){return `<div class="cost-grid ${extra!==null?'with-upkeep':''}">${cost.map((c,i)=>`<div class="cost ${state.stock[RES[i]]<c?'insufficient':''}">${ICON[RES[i]]}<br><b>${fmt(c)}</b></div>`).join('')}${extra!==null?`<div class="cost upkeep-cost">🚫🌾<br><b>+${extra}/u</b></div>`:''}</div>`}
function showField(id){
  update();
  let f=state.fields[id],t=TYPES[f.type],next=f.level+1,cost=price(f.type,f.level),busy=!!state.queue;
  if(f.level>=20){modal(`<h2>${t.icon} ${t.name}</h2><p>Veld ${id+1} · niveau ${f.level}</p><div class="stat">Huidige productie<b>+${fmt(YIELD[f.level]??405*Math.pow(1.5,f.level-10))}/u</b></div><p><b>Maximaal niveau bereikt</b></p>`);return;}
  modal(`<h2>${t.icon} ${t.name}</h2><p>Veld ${id+1} · niveau ${f.level}</p><div class="stats"><div class="stat">Huidige productie<b>+${fmt(YIELD[f.level]??405*Math.pow(1.5,f.level-10))}/u</b></div><div class="stat">Na verbetering<b>+${fmt(YIELD[next]||405*Math.pow(1.5,next-10))}/u</b></div></div><p><b>Upgrade naar niveau ${next}</b></p>${costHtml(cost,(FIELD_POP[f.type]||0)+levelBand(next))}${affordability(cost)}<p class="subtle">Bouwtijd: ${clockTime(buildDuration(next))} · kosten groeien per niveau ×1,3.</p><button class="action" id="doBuild" ${busy||!enough(cost)?'disabled':''}>${busy?'Er loopt al een bouwopdracht':!enough(cost)?'Niet genoeg grondstoffen':'Verbeter veld'}</button>`);
  $('#doBuild').onclick=()=>startBuild('field',id,cost,next);
}

// v0.12.2: render read-only timer values without recreating open modals every second.
function clockTime(ms){let sec=Math.max(0,Math.ceil(ms/1000));return `${Math.floor(sec/3600)>0?String(Math.floor(sec/3600))+':':''}${String(Math.floor(sec%3600/60)).padStart(2,'0')}:${String(sec%60).padStart(2,'0')}`}
function troopAtHome(){return scoutAvailable('scout')}
function trainingQueueHtml(filter=null){
 const entries=armyTrainingEntries();const pending=filter?entries.filter(x=>x.type===filter):entries;
 if(!pending.length)return '<p class="subtle">Geen eenheden in training.</p>';
 const next=pending[0],idx=entries.findIndex(x=>x.end===next.end&&x.type===next.type);
 const prev=idx>0?entries[idx-1].end:now();
 const stored=next.type==='scout'?state.army.trainingStarted[String(next.end)]:null;
 const base=next.type==='scout'?trainDuration(SCOUT_TRAIN_MS):trainDuration(INFANTRY[next.type]?.ms||600000);
 const start=Number.isFinite(stored)?stored:Math.min(prev,next.end-base);
 return `<div class="pk-training-queue"><div class="pk-timer-row"><span>Volgende ${next.type==='scout'?'verkenner':INFANTRY[next.type]?.name.toLowerCase()||'eenheid'} gereed over</span><strong data-timer-end="${next.end}">${clockTime(next.end-now())}</strong></div><div class="meter pk-training-meter"><div data-training-progress="${next.end}" data-training-start="${start}"></div></div><p class="subtle">${pending.length} in training · Laatste gereed over <span data-timer-end="${pending[pending.length-1].end}">${clockTime(pending[pending.length-1].end-now())}</span></p></div>`;
}
function unitStatsHtml(type){const d=INFANTRY[type];const scout=type==='scout',horse=type==='horse';return `<div class="pk-unit-details"><p><b>Aanval:</b> ${scout?0:horse?0:unitEffectiveStat(type,'attack').toLocaleString('nl-NL',{maximumFractionDigits:2})}<br><b>Verdediging tegen infanterie:</b> ${scout?10:horse?15:unitEffectiveStat(type,'inf').toLocaleString('nl-NL',{maximumFractionDigits:2})}<br><b>Verdediging tegen cavalerie:</b> ${scout?5:horse?10:unitEffectiveStat(type,'cav').toLocaleString('nl-NL',{maximumFractionDigits:2})}<br><b>Snelheid:</b> ${scout?9:horse?18:d.speed} velden/u<br><b>Draagkracht:</b> ${scout?25:horse?50:d.carry}<br><b>Graanverbruik:</b> ${scout?1:horse?2:d.upkeep} per uur</p>${!scout&&!horse?`<p><b>Uitrusting:</b> niveau ${state.smithyResearch?.levels?.[type]||0} (+${state.smithyResearch?.levels?.[type]||0}% gevechtskracht)</p>`:''}<b>Trainingskosten</b>${costHtml(scout?SCOUT_COST:horse?HORSE_SCOUT.cost:d.cost)}</div>`}
function bindTroopDetails(){document.querySelectorAll('#modal [data-troop-detail]').forEach(b=>b.onclick=()=>{const detail=b.nextElementSibling;if(detail)detail.hidden=!detail.hidden;});}
function scoutingHtml(){
 const a=state.army;
 const stationed=[...(scoutAvailable('scout')>0?[['scout','Verkenner',UNIT_ICON_SCOUT,scoutAvailable('scout')]]:[]),...(scoutAvailable('horse')>0?[['horse','Bereden verkenner',null,scoutAvailable('horse')]]:[]),...Object.entries(INFANTRY).filter(([id])=>(a.units[id]||0)>0).map(([id,d])=>[id,d.name,d.icon,a.units[id]])];
 const garrison=stationed.length?stationed.map(([id,name,icon,count])=>`<div class="pk-troop-item"><button type="button" data-troop-detail="${id}" class="pk-troop-toggle">${icon?icon.startsWith('assets/')?`<img src="${icon}" width="24" height="24" alt="">`:icon:'🐎'} <span>${name}: <b>${count}</b></span> <span>⌄</span></button><div hidden>${unitStatsHtml(id)}</div></div>`).join(''):'<p class="subtle">Er zijn geen troepen in het dorp.</p>';
 const expedition=a.expeditions.length?a.expeditions.map(m=>`<div class="pk-movement"><b>${SCOUT_TYPES[m.type].icon} ${SCOUT_TYPES[m.type].name} · ${m.count} eenheden</b><p>Bestemming: ${m.target.q} | ${m.target.r} · ${m.travel.returning?'Terugreis':'Heenreis'}</p><div>Resterend: <strong data-timer-end="${m.travel.end}">${clockTime(m.travel.end-now())}</strong></div></div>`).join(''):'<p class="subtle">Er zijn geen expedities onderweg.</p>';
 return `<section class="pk-army"><hr><h3>🚩 Troepenoverzicht</h3><div class="pk-army-stats"><div><b>${scoutAvailable('scout')+scoutAvailable('horse')+Object.values(a.units).reduce((n,v)=>n+v,0)}</b><small>In dorp</small></div><div><b>${a.expeditions.reduce((n,m)=>n+m.count,0)}</b><small>Verkenners onderweg</small></div><div><b>${armyTrainingEntries().length+a.mountedTraining.length+a.cavalryTraining.length+a.siegeTraining.length}</b><small>In training</small></div></div><p>🌾 Graanverbruik troepen: <b>${upkeepPerHour()} per uur</b></p><h3>Lopende expedities</h3>${expedition}<h3>Garnizoen</h3>${garrison}<h3>Training</h3>${trainingQueueHtml()}${a.siegeTraining.length?`<h3>Werkplaatsproductie</h3><p>${a.siegeTraining.length} in productie · volgende gereed over <strong data-timer-end="${a.siegeTraining[0].end}">${clockTime(a.siegeTraining[0].end-now())}</strong></p>`:''}<h3>📜 Rapporten</h3><button class="action" id="pk-open-reports">Berichten bekijken (${state.world.reports.length})</button>${state.world.missions.length?`<h3>Legerbewegingen</h3>${state.world.missions.map(m=>`<p class="pk-movement">${m.kind==='attack'?'⚔️ Aanval':m.kind==='reinforce'?'🛡️ Versterking':'🏠 Terugreis'} · ${m.q} | ${m.r}<br>${Object.values(m.units).reduce((a,b)=>a+b,0)} soldaten · aankomst over <span data-timer-end="${m.arrive}">${clockTime(m.arrive-now())}</span></p>`).join('')}`:''}</section>`;
}
function refreshLiveTimers(){
 const overview=$('#npc-back');
 if(overview&&!$('#modalBackdrop').classList.contains('hidden')&&Number(overview.dataset.change)<=now()){
  const top=$('#modal').scrollTop;showKingdoms();$('#modal').scrollTop=top;
 }
 const view=$('#king-view');
 if(view&&!$('#modalBackdrop').classList.contains('hidden')){
  const k=state.world.kingdoms[view.dataset.index];
  if(now()>=Number(view.dataset.change)){
   const top=$('#modal').scrollTop;showKing(+view.dataset.index);$('#modal').scrollTop=top;
  }else view.querySelectorAll('[data-stock]').forEach(el=>el.textContent=fmt(k.stock[el.dataset.stock]));
 }
 const m=document.getElementById('modal');if(!m||document.getElementById('modalBackdrop').classList.contains('hidden'))return;
 m.querySelectorAll('[data-ago]').forEach(el=>el.textContent=clockTime(now()-Number(el.dataset.ago)));
 m.querySelectorAll('[data-timer-end]').forEach(el=>el.textContent=clockTime(Number(el.dataset.timerEnd)-now()));
 m.querySelectorAll('[data-training-progress]').forEach(el=>{const end=Number(el.dataset.trainingProgress),start=Number(el.dataset.trainingStart);el.style.width=`${Math.max(0,Math.min(100,100*(now()-start)/Math.max(1,end-start)))}%`});
 // On completion refresh the modal once to update unit counts without losing an active interaction.
 if(m.querySelector('[data-timer-end]')&&state.research&&state.research.queue===null&&m.querySelector('.pk-new-infantry')&&m.querySelector('h3')?.textContent?.includes('Troepenonderzoek'))showBuilding('academy');
 const nextShown=m.querySelector('.pk-training-queue [data-timer-end]');if(nextShown&&Number(nextShown.dataset.timerEnd)<=now()){const barracks=m.querySelector('.scout-training');if(barracks)showBuilding('barracks');else if(m.querySelector('.pk-army'))showBuilding('rally');}
 const preview=m.querySelector('[data-army-training-count]');if(preview&&Number(preview.dataset.armyTrainingCount)!==state.army.training.length){const id=preview.dataset.armyBuilding;if(id)showBuilding(id)}
}

function showBuilding(id){
  if(!BLD[id])return;
  update();
  let level=state.buildings[id]||0,next=level+1,cost=buildingPrice(id,next);
  const underConstruction=level===0 && Object.values(state.plots).includes(id);
  if(underConstruction){modal(`<h2>${BLD[id].icon} ${BLD[id].name} in aanbouw</h2><p>Dit gebouw wordt op deze plek gebouwd. Na afronding verschijnt het op niveau 1.</p>`);return;}
  let info=
    id==='warehouse'?`Opslag hout, klei en erts: ${fmt(storageCap(level))}${level<20?` → ${fmt(storageCap(next))}`:''}`:
    id==='granary'?`Graanopslag: ${fmt(storageCap(level))}${level<20?` → ${fmt(storageCap(next))}`:''}`:
    id==='main'?`Het hoofdgebouw versnelt het bouwen en verbeteren van gebouwen en velden. Huidige bouwtijdbesparing: ${Math.round((1-speedFactor(level))*100)}%.`:
    id==='wall'?`De stadsmuur geeft <b>+${((wallFactor()-1)*100).toFixed(1)}%</b> verdediging en <b>${10*level}</b> basisverdediging. Alleen bij dorpsverdediging; niet bij oases.`:
    id==='barracks'?`Train hier verkenners en onderzochte infanterie. Huidige trainingstijdbesparing: ${Math.round((1-speedFactor(level))*100)}%.`:
    id==='market'?'De marktplaats wordt later de plek voor handel en transport. Voor nu kun je hem bouwen en verbeteren.':
    id==='smithy'?'Verbeter hier per troepensoort de uitrusting. Ieder niveau geeft +1% aanval en beide verdedigingen aan alle bestaande en toekomstige troepen van dit type.':
    id==='academy'?`Onderzoek hier nieuwe infanterie, cavalerie en belegeringswapens. Huidige onderzoekstijdbesparing: ${Math.round((1-speedFactor(level))*100)}%.`:
    id==='stables'?'Hier train je bereden verkenners en onderzochte cavalerie. Hogere stallen versnellen de training.':
    id==='residence'?'Met residentie niveau 5, 10 en 15 kun je maximaal 1, 2 of 3 wilde oases claimen. Train onderzochte kolonisten vanaf niveau 10; een tweede uitbreiding is mogelijk op niveau 20.':
    id==='workshop'?`Bouw hier onderzochte stormrammen en katapulten. Hogere werkplaatsniveaus verkorten de bouwtijd met ${Math.round((1-speedFactor(level))*100)}%. Deze wapens zijn bedoeld voor toekomstige aanvallen op vijandelijke dorpen.`:
    'De verzamelplaats is de vaste plek voor troepenbewegingen. Gevechten en troepen volgen later.';
  modal(`<h2>${BLD[id].icon} ${BLD[id].name}</h2><p>Huidig niveau: ${level}</p><p>${info}</p>${level>=20?'<p><b>Maximaal niveau bereikt</b></p>':`<p><b>${level?'Upgrade':'Bouwen'} naar niveau ${next}</b></p>${costHtml(cost,(BUILDING_POP[id]||0)+levelBand(next))}${affordability(cost)}<p class="subtle">Bouwtijd: ${clockTime(buildDuration(next))}</p><button class="action" id="doBuild" ${state.queue||!enough(cost)||level>=20?'disabled':''}>${level>=20?'Maximaal niveau bereikt':state.queue?'Er loopt al een bouwopdracht':!enough(cost)?'Niet genoeg grondstoffen':level?'Gebouw verbeteren':'Gebouw plaatsen'}</button>`}`);
  if($('#doBuild'))$('#doBuild').onclick=()=>startBuild('building',id,cost,next);
  if(id==='smithy'&&level>=1){
    initSmithyResearch();
    const panel=document.createElement('section');panel.className='pk-new-infantry';
    const jobs=state.smithyResearch.queue;
    panel.innerHTML=`<hr><h3>⚒️ Uitrustingsonderzoek</h3><p class="subtle">Eén upgradepad per eenheid: +1% aanval en beide verdedigingswaarden per niveau. Maximaal niveau ${Math.min(20,level)}. Onderzoek geldt voor alle bestaande en toekomstige eenheden in dit dorp.</p>${jobs.length?`<p><b>Onderzoek bezig:</b> ${INFANTRY[jobs[0].type].name} naar niveau ${jobs[0].level} · <strong data-timer-end="${jobs[0].end}">${clockTime(jobs[0].end-now())}</strong></p><p class="subtle">Wachtrij: ${jobs.length} onderzoek(en)</p>`:''}`;
    $('#modal').appendChild(panel);
    for(const [type,def] of Object.entries(INFANTRY)){
      if(!state.research.done[type])continue;
      const current=state.smithyResearch.levels[type]||0;
      const planned=jobs.filter(j=>j.type===type).reduce((v,j)=>Math.max(v,j.level),current);
      const nextLevel=planned+1,canResearch=nextLevel<=Math.min(20,level);
      const costs=canResearch?smithyResearchCost(type,nextLevel):null;
      const ms=canResearch?smithyResearchMs(nextLevel):0;
      const box=document.createElement('div');box.className='pk-unit-card';
      box.innerHTML=`<div class="pk-unit-title">${unitIconHtml(type)}<b>${def.name}</b></div><p>Uitrusting <b>niveau ${current}/${Math.min(20,level)}</b> · +${current}% aanval en verdediging</p>${canResearch?`<p>Volgende upgrade: niveau <b>${nextLevel}</b> (+${nextLevel}%) · basisonderzoek ${clockTime(ms)}</p>${costHtml(costs)}<button class="action" ${!enough(costs)?'disabled':''}>${!enough(costs)?'Niet genoeg grondstoffen':'Onderzoek toevoegen aan wachtrij'}</button>`:'<p class="subtle">Maximaal niveau bereikt voor huidige smederij.</p>'}`;
      panel.appendChild(box);
      const button=box.querySelector('button');if(button)button.onclick=()=>{
        update();initSmithyResearch();const scheduled=state.smithyResearch.queue.filter(j=>j.type===type).reduce((v,j)=>Math.max(v,j.level),state.smithyResearch.levels[type]||0)+1;
        if(scheduled>Math.min(20,state.buildings.smithy||0))return;
        const price=smithyResearchCost(type,scheduled);if(!enough(price))return;
        RES.forEach((r,i)=>state.stock[r]-=price[i]);
        const start=Math.max(now(),state.smithyResearch.queue.at(-1)?.end||0);
        state.smithyResearch.queue.push({type,level:scheduled,start,end:start+smithyResearchMs(scheduled)});
        save();showBuilding('smithy');renderResources();
      };
    }
  }
  if(id==='residence'){
    const current=Object.values(state.world.oases||{}).filter(o=>o.owner==='player'&&(o.ownerVillage||0)===state.activeVillageId).length;
    const limit=level>=15?3:level>=10?2:level>=5?1:0;
    const free=Object.values(state.world.oases||{}).filter(o=>o.cleared&&!o.owner&&state.world.discovered.includes(oasisKey(o.q,o.r)));
    const panel=`<section class="pk-residence-oases"><hr><h3>🌿 Oasebeheer</h3><p>Geclaimde oases: <b>${current}/${limit}</b> · niveaus 5 / 10 / 15 geven 1 / 2 / 3 plaatsen.</p>${free.length?free.map(o=>`<div class="pk-report-item"><b>${TYPES[o.resource].resource}oase +${o.bonus*100}% (${o.q} | ${o.r})</b><button class="action" data-residence-claim="${oasisKey(o.q,o.r)}" ${current>=limit?'disabled':''}>Oase claimen</button></div>`).join(''):'<p class="subtle">Er zijn nog geen vrijgemaakte oases beschikbaar.</p>'}</section>`;
    $('#modal').insertAdjacentHTML('beforeend',panel);
    document.querySelectorAll('[data-residence-claim]').forEach(b=>b.onclick=()=>{const o=state.world.oases[b.dataset.residenceClaim];claimOasis(o);showBuilding('residence');});
  }
  if(id==='residence'){
    const c=state.colonists,slotLimit=residenceSlots(),remaining=colonistTrainingSpace();
    const travel=state.world.colonyMissions.filter(m=>m.originVillage===state.activeVillageId).length;
    const panel=document.createElement('section');panel.className='pk-unit-card';
    panel.innerHTML=`<h3>🏡 Kolonisatie</h3><p>Kolonisatieplaatsen gebruikt of gereserveerd: <b>${c.usedSlots}/${slotLimit}</b> (1 plek op residentie 10; 2 op niveau 20).</p><p>Kolonisten beschikbaar: <b>${c.count}</b> · in training: <b>${c.training.length}</b> · op reis: <b>${travel*3}</b></p>${c.training.length?`<p>Volgende klaar over <strong data-timer-end="${c.training[0]}">${clockTime(c.training[0]-now())}</strong></p>`:''}<p>${state.research.done.colonist?'✅ Onderzocht in academie':'🔒 Eerst onderzoek in academie, met hoofdgebouw 15 en academie 15'}</p><p><b>Training per kolonist:</b> ${clockTime(colonistTrainMs())}</p><label>Aantal <input type="number" id="pk-colonist-count" min="1" max="${remaining}" value="${remaining?1:0}" ${remaining?'':'disabled'} inputmode="numeric"></label><p class="subtle">Nog te trainen: ${remaining}${c.count+c.training.length>3*Math.max(0,slotLimit-c.usedSlots)?' · Eerder betaalde kolonisten blijven behouden.':''}</p><div id="pk-colonist-cost">${costHtml(COLONIST_COST)}</div><button class="action" id="pk-train-colonist">Train kolonisten</button><p class="subtle">Voor een dorp zijn 3 kolonisten nodig, plus 2.000 van elke grondstof als definitieve stichtingskosten. Selecteer daarna een ontdekte hexagon op de wereldkaart.</p>`;
    $('#modal').appendChild(panel);
    const count=$('#pk-colonist-count'),btn=$('#pk-train-colonist');
    const refresh=()=>{const n=Number(count.value),valid=Number.isSafeInteger(n)&&n>0&&n<=colonistTrainingSpace(),cost=COLONIST_COST.map(x=>x*(valid?n:0));$('#pk-colonist-cost').innerHTML=costHtml(cost);btn.disabled=!valid||!state.research.done.colonist||!colonistTrainingSpace()||!enough(cost);btn.textContent=colonistTrainingSpace()?'Train kolonisten':'Maximaal aantal kolonisten bereikt';return valid?n:0;};
    count.oninput=refresh;btn.onclick=()=>{update();const n=refresh(),cost=COLONIST_COST.map(x=>x*n);if(!n||!state.research.done.colonist||n>colonistTrainingSpace()||!enough(cost))return;RES.forEach((r,i)=>state.stock[r]-=cost[i]);let end=Math.max(now(),state.colonists.training.at(-1)||0);for(let i=0;i<n;i++){end+=colonistTrainMs();state.colonists.training.push(end);}save();showBuilding('residence');renderResources();};refresh();
  }
  if(id==='rally'){$('#modal').insertAdjacentHTML('beforeend',scoutingHtml());const recall=$('#recallScout');if(recall)recall.onclick=recallScout;bindTroopDetails();const reports=$('#pk-open-reports');if(reports)reports.onclick=showReports;}
  if(id==='academy'&&level>=1){
    const panel=document.createElement('section');panel.className='pk-new-infantry';
    panel.innerHTML='<hr><h3>📚 Troepenonderzoek</h3><p class="subtle">Eenheden worden eenmalig per dorp onderzocht. Militaire eenheden kosten 130% van de trainingskosten; kolonisten hebben vaste onderzoekskosten. Maximaal één onderzoek tegelijk.</p>';
    $('#modal').appendChild(panel);
    if(state.research.queue){const q=state.research.queue;const def=INFANTRY[q.type];
      panel.insertAdjacentHTML('beforeend',`<div class="pk-unit-card"><b>🔬 Onderzoek bezig: ${def?def.name:q.type==='colonist'?'Kolonisten':q.type}</b><p>Gereed over <strong data-timer-end="${q.end}">${clockTime(q.end-now())}</strong></p><div class="meter"><div data-training-progress="${q.end}" data-training-start="${q.start}" style="width:${Math.max(0,Math.min(100,100*(now()-q.start)/(q.end-q.start)))}%"></div></div></div>`);
    }
    Object.entries(INFANTRY).forEach(([type,def])=>{
      const done=!!state.research.done[type],active=state.research.queue?.type===type,requirements=researchRequirements(def),costs=researchCost(def);
      if(done||active)return;
      const req=`${def.siege?'Werkplaats '+def.workshop:def.cavalry?'Stallen '+def.stables:'Kazerne '+def.barracks} · Academie ${def.academy}${def.smithy?' · Smederij '+def.smithy:''}`;
      const box=document.createElement('div');box.className='pk-unit-card';
      box.innerHTML=`<div class="pk-unit-title">${unitIconHtml(type)}<b>${def.name}</b></div><p class="subtle">Vereisten: ${req}</p><p>${done?'✅ Onderzocht':active?'⏳ Onderzoek bezig':requirements?'🔓 Onderzoek beschikbaar':'🔒 Gebouwen nog niet op niveau'}</p><p>Onderzoekstijd: <b>${clockTime(researchDuration(def.researchMs))}</b> (basis ${clockTime(def.researchMs)})</p><p><b>Eenmalige onderzoekskosten:</b></p>${costHtml(costs)}<button type="button" class="action" ${done||active||!requirements||!!state.research.queue||!!state.army.mountedResearch.queue||!enough(costs)?'disabled':''}>${done?'Onderzocht':active?'Bezig':state.research.queue?'Ander onderzoek bezig':!requirements?'Vereisten ontbreken':!enough(costs)?'Niet genoeg grondstoffen':'Start onderzoek'}</button>`;
      panel.appendChild(box);
      box.querySelector('button').onclick=()=>{
        update();initResearch();if(state.research.done[type]||state.research.queue||state.army.mountedResearch.queue||!researchRequirements(def)||!enough(costs))return;
        RES.forEach((r,i)=>state.stock[r]-=costs[i]);const start=now();state.research.queue={type,start,end:start+researchDuration(def.researchMs)};
        save();showBuilding('academy');renderResources();
      };
    });
  }
  if(id==='academy'&&level>=1&&!state.research.done.colonist&&state.research.queue?.type!=='colonist'){
    const can=colonistPrerequisites(),costs=COLONIST_RESEARCH_COST;
    const panel=$('#modal .pk-new-infantry');
    panel.insertAdjacentHTML('beforeend',`<div class="pk-unit-card"><div class="pk-unit-title"><span class="pk-emoji-unit">🏡</span><b>Kolonisten</b></div><p class="subtle">Vereisten: Hoofdgebouw 15 · Academie 15 · Residentie 10</p><p>${can?'🔓 Onderzoek beschikbaar':'🔒 Gebouwen nog niet op niveau'}</p><p>Onderzoekstijd: <b>${clockTime(researchDuration(7200000))}</b> (basis 2:00:00)</p><p><b>Eenmalige onderzoekskosten:</b></p>${costHtml(costs)}<button class="action" id="pk-colonist-research" ${!can||!!state.research.queue||!!state.army.mountedResearch.queue||!enough(costs)?'disabled':''}>${state.research.queue||state.army.mountedResearch.queue?'Ander onderzoek bezig':!can?'Vereisten ontbreken':!enough(costs)?'Niet genoeg grondstoffen':'Start onderzoek'}</button></div>`);
    $('#pk-colonist-research').onclick=()=>{update();if(state.research.done.colonist||!colonistPrerequisites()||state.research.queue||state.army.mountedResearch.queue||!enough(costs))return;RES.forEach((r,i)=>state.stock[r]-=costs[i]);const t=now();state.research.queue={type:'colonist',start:t,end:t+researchDuration(7200000)};save();showBuilding('academy');renderResources();};
  }
  if(id==='academy'&&level>=5){
   const d=HORSE_SCOUT,research=state.army.mountedResearch;
   if(!research.done){const prereq=(state.buildings.stables||0)>=1,price=researchCost(d),running=research.queue;
    $('#modal').insertAdjacentHTML('beforeend',`<section class="pk-unit-card"><h3>🐎 Bereden verkenner onderzoeken</h3><p>Vereisten: academie niveau 5 en stallen niveau 1.</p>${running?`<p>Onderzoek gereed over <strong data-timer-end="${running.end}">${clockTime(running.end-now())}</strong></p>`:`<p>Onderzoekstijd: ${clockTime(researchDuration(d.researchMs))}</p>${costHtml(price)}<button class="action" id="pk-research-horse" ${!prereq||!enough(price)||!!state.research.queue?'disabled':''}>Onderzoeken</button>`}</section>`);
    const b=$('#pk-research-horse');if(b)b.onclick=()=>{update();if(state.army.mountedResearch.done||state.army.mountedResearch.queue||state.research.queue||!prereq||!enough(price))return;RES.forEach((r,i)=>state.stock[r]-=price[i]);const t=now();state.army.mountedResearch.queue={start:t,end:t+researchDuration(d.researchMs)};save();showBuilding('academy');renderResources()};
   }
  }
  if(id==='stables'&&level>=1){
   const d=HORSE_SCOUT,ready=state.army.mountedResearch.done;
   $('#modal').insertAdjacentHTML('beforeend',`<section class="pk-unit-card"><h3>🐎 Bereden verkenner</h3><p>Beschikbaar: <b>${state.army.mountedScouts}</b> · In training: <b>${state.army.mountedTraining.length}</b></p><p>⚔️ 0 · 🛡️ 15/10 · 🐎 18 hex/u · 📦 50 · 🌾 2/u · zichtstraal 2</p><p>${ready?'Onderzocht':'🔒 Eerst onderzoeken in de academie (niveau 5)'}</p>${state.army.mountedTraining.length?`<p>Volgende gereed over <strong data-timer-end="${state.army.mountedTraining[0]}">${clockTime(state.army.mountedTraining[0]-now())}</strong></p>`:''}<label>Aantal <input id="pk-horse-count" type="number" min="1" max="500" value="1" inputmode="numeric"></label><div id="pk-horse-cost">${costHtml(d.cost)}</div><button class="action" id="pk-horse-train" ${ready?'':'disabled'}>Train bereden verkenners</button></section>`);
   const input=$('#pk-horse-count'),btn=$('#pk-horse-train');const preview=()=>{const n=Number(input.value),valid=Number.isSafeInteger(n)&&n>=1&&n<=500,price=d.cost.map(c=>c*(valid?n:0));$('#pk-horse-cost').innerHTML=costHtml(price);btn.disabled=!ready||!valid||!enough(price);return valid?n:0};
   input.oninput=preview;btn.onclick=()=>{update();const n=preview(),price=d.cost.map(c=>c*n);if(!n||!state.army.mountedResearch.done||!enough(price))return;RES.forEach((r,i)=>state.stock[r]-=price[i]);let last=Math.max(now(),state.army.mountedTraining.at(-1)||0,state.army.cavalryTraining.at(-1)?.end||0);for(let i=0;i<n;i++){last+=Math.max(1000,Math.round(d.ms*speedFactor(state.buildings.stables||1)));state.army.mountedTraining.push(last);}save();showBuilding('stables');renderResources()};preview();
  }
  if(id==='stables'&&level>=1){
    const list=document.createElement('section');list.className='pk-new-infantry';
    list.innerHTML='<hr><h3>🐎 Cavalerie</h3><p class="subtle">Eerst onderzoeken in de academie. De stallen gebruiken een eigen trainingswachtrij.</p>';
    $('#modal').appendChild(list);
    const queue=state.army.cavalryTraining;
    if(queue.length)list.insertAdjacentHTML('beforeend',`<p>Volgende cavalerie gereed over <strong data-timer-end="${queue[0].end}">${clockTime(queue[0].end-now())}</strong> · ${queue.length} in training</p>`);
    for(const [type,def] of Object.entries(INFANTRY).filter(([,d])=>d.cavalry)){
      if(!unitUnlocked(def))continue;
      const box=document.createElement('div');box.className='pk-unit-card';
      const duration=Math.max(1000,Math.round(def.ms*speedFactor(level)));
      box.innerHTML=`<div class="pk-unit-title">${unitIconHtml(type)}<b>${def.name}</b></div><p>In dorp: <b>${state.army.units[type]||0}</b> · In training: <b>${queue.filter(j=>j.type===type).length}</b></p><p class="subtle">⚔️ ${unitEffectiveStat(type,'attack').toFixed(1)} · 🛡️ ${unitEffectiveStat(type,'inf').toFixed(1)}/${unitEffectiveStat(type,'cav').toFixed(1)} · 🐎 ${def.speed} hex/u · 📦 ${def.carry} · 🌾 ${def.upkeep}/u</p><p>Training per eenheid: <b>${clockTime(duration)}</b> (basis ${clockTime(def.ms)})</p><label>Aantal <input type="number" min="1" max="500" value="1" inputmode="numeric"></label><div class="pk-unit-cost"></div><p class="pk-unit-time subtle"></p><button class="action">Train ${def.name.toLowerCase()}</button>`;
      list.appendChild(box);
      const input=box.querySelector('input'),costBox=box.querySelector('.pk-unit-cost'),timeBox=box.querySelector('.pk-unit-time'),button=box.querySelector('button');
      const preview=()=>{const n=Number(input.value),valid=Number.isSafeInteger(n)&&n>=1&&n<=500;const price=def.cost.map(v=>v*(valid?n:0));costBox.innerHTML=costHtml(price);timeBox.textContent=valid?`Laatste gereed over ${clockTime(Math.max(now(),queue.at(-1)?.end||0,state.army.mountedTraining.at(-1)||0)+duration*n-now())}`:'';button.disabled=!valid||!enough(price);return valid?n:0};
      input.oninput=preview;button.onclick=()=>{
        update();const n=preview(),price=def.cost.map(v=>v*n);
        if(!n||!unitUnlocked(def)||!enough(price))return;
        RES.forEach((r,i)=>state.stock[r]-=price[i]);
        let end=Math.max(now(),state.army.cavalryTraining.at(-1)?.end||0,state.army.mountedTraining.at(-1)||0);
        for(let i=0;i<n;i++){end+=Math.max(1000,Math.round(def.ms*speedFactor(state.buildings.stables||1)));state.army.cavalryTraining.push({type,end});}
        save();showBuilding('stables');renderResources();
      };preview();
    }
  }
  if(id==='workshop'&&level>=1){
    const panel=document.createElement('section');panel.className='pk-new-infantry pk-workshop';
    const queue=state.army.siegeTraining;
    panel.innerHTML=`<hr><h3>🏗️ Belegeringswerktuigen</h3><p class="subtle">Onderzoek stormram en katapult eerst in de academie. De werkplaats heeft een eigen productiewachtrij, die ook offline doorloopt. Aanvallen op vijandelijke dorpen worden met de NPC-uitbreiding toegevoegd.</p>${queue.length?`<div class="pk-training-queue"><div class="pk-timer-row"><span>Volgende gereed: ${INFANTRY[queue[0].type]?.name||'werktuig'}</span><strong data-timer-end="${queue[0].end}">${clockTime(queue[0].end-now())}</strong></div><div class="meter"><div data-training-progress="${queue[0].end}" data-training-start="${queue[0].start||queue[0].end-1800000}"></div></div><p class="subtle">${queue.length} in productie · laatste over <span data-timer-end="${queue[queue.length-1].end}">${clockTime(queue[queue.length-1].end-now())}</span></p></div>`:''}`;
    $('#modal').appendChild(panel);
    for(const [type,def] of Object.entries(INFANTRY).filter(([,d])=>d.siege)){
      const unlocked=!!state.research.done[type]&&researchRequirements(def);
      const unitQueue=queue.filter(j=>j.type===type).length;
      const buildMs=Math.max(1000,Math.round(def.ms*speedFactor(level)));
      const card=document.createElement('div');card.className='pk-unit-card';
      card.innerHTML=`<div class="pk-unit-title">${unitIconHtml(type)}<b>${def.name}</b></div><p>In dorp: <b>${state.army.units[type]||0}</b> · In productie: <b>${unitQueue}</b></p><p class="subtle">⚔️ ${def.attack} · 🛡️ ${def.inf}/${def.cav} · 🚶 ${def.speed} velden/u · 🌾 ${def.upkeep}/u</p><p>${type==='ram'?'Beschadigt later vijandelijke stadsmuren.':'Beschadigt later geselecteerde gebouwen in vijandelijke dorpen.'}</p><p class="subtle">Vereisten: werkplaats ${def.workshop}, academie ${def.academy}, en afgerond onderzoek.</p><p>${unlocked?'✅ Onderzocht':!state.research.done[type]?'🔒 Eerst onderzoeken in de academie':'🔒 Werkplaatsniveau te laag'}</p><p>Bouwtijd per stuk: <b>${clockTime(buildMs)}</b> (basis ${clockTime(def.ms)})</p><label>Aantal <input type="number" min="1" max="500" value="1" inputmode="numeric" ${unlocked?'':'disabled'}></label><div class="pk-unit-cost"></div><p class="pk-unit-time subtle"></p><button class="action" ${unlocked?'':'disabled'}>Bouw ${def.name.toLowerCase()}</button>`;
      panel.appendChild(card);
      const input=card.querySelector('input'),button=card.querySelector('button'),costBox=card.querySelector('.pk-unit-cost'),etaBox=card.querySelector('.pk-unit-time');
      const preview=()=>{const n=Number(input.value),valid=Number.isSafeInteger(n)&&n>=1&&n<=500;const price=def.cost.map(v=>v*(valid?n:0));costBox.innerHTML=costHtml(price);etaBox.textContent=valid?`Laatste gereed over ${clockTime(Math.max(now(),queue.at(-1)?.end||0)+buildMs*n-now())}`:'Kies een geheel aantal van 1 t/m 500.';button.disabled=!unlocked||!valid||!enough(price);return valid?n:0;};
      input.oninput=preview;button.onclick=()=>{
        update();const n=preview(),price=def.cost.map(v=>v*n);
        if(!n||!state.research.done[type]||!researchRequirements(def)||!enough(price))return;
        RES.forEach((r,i)=>state.stock[r]-=price[i]);let end=Math.max(now(),queue.at(-1)?.end||0);
        for(let i=0;i<n;i++){const start=end;end+=Math.max(1000,Math.round(def.ms*speedFactor(state.buildings.workshop||1)));queue.push({type,start,end});}
        save();showBuilding('workshop');renderResources();
      };preview();
    }
  }
  if(id==='barracks'&&(state.buildings.barracks||0)>=1){
    const sc=state.army.scout,wait=state.army.training.length;
    const card=document.createElement('div');card.className='scout-training';
    const t=state.army.training[0],ts=state.army.trainingStarted||{};
    card.innerHTML=`<div data-army-training-count="${wait}" data-army-building="barracks"><hr><h3><img class="pk-inline-unit" src="${UNIT_ICON_SCOUT}" alt=""> Verkenner</h3><p>Beschikbaar: <b>${state.army.scouts}</b> · In training: <b>${wait}</b></p><p>⚔️ Aanval 0 · 🛡️ Verdediging 10 / 5 · 🚶 9 velden/u · 📦 25 · 🌾 1 graan/u</p><p><b>Training:</b> ${clockTime(trainDuration(SCOUT_TRAIN_MS))} per verkenner (basis 10:00)</p>${wait?trainingQueueHtml('scout'):''}<div class="pk-batch"><label for="scoutAmount">Aantal verkenners</label><div class="pk-batch-row"><input type="number" inputmode="numeric" min="1" max="500" step="1" id="scoutAmount" value="1"><button type="button" class="small-btn" id="scoutMax">Maximum (${maxScoutOrder()})</button></div><p class="subtle" id="scoutTotalTime"></p><p><b>Totale kosten</b></p><div id="scoutCostPreview"></div><button type="button" class="action" id="trainScout">Train verkenners</button></div></div>`;
    $('#modal').appendChild(card);
    const quantity=$('#scoutAmount'),train=$('#trainScout'),preview=$('#scoutCostPreview'),timing=$('#scoutTotalTime');
    function selection(){
      const n=Number(quantity.value),valid=Number.isSafeInteger(n)&&n>=1&&n<=500;
      const costs=SCOUT_COST.map(c=>c*(valid?n:0));
      preview.innerHTML=costHtml(costs);
      const end=Math.max(now(),lastTrainingEnd())+Math.max(0,valid?n:0)*trainDuration(SCOUT_TRAIN_MS);
      timing.textContent=valid?`${n} × ${clockTime(trainDuration(SCOUT_TRAIN_MS))} · laatste gereed over ${clockTime(end-now())}`:'Vul een geldig aantal van 1 tot 500 in.';
      train.disabled=!valid||!enough(costs);train.textContent=valid?`Train ${n} verkenner${n===1?'':'s'}`:'Train verkenners';
      return valid?n:0;
    }
    quantity.addEventListener('input',selection);
    $('#scoutMax').onclick=()=>{quantity.value=maxScoutOrder();selection()};
    train.onclick=()=>{
      update();const n=selection(),costs=SCOUT_COST.map(c=>c*n);
      if(!n||!enough(costs))return;
      RES.forEach((r,i)=>state.stock[r]-=costs[i]);
      const times=state.army.training;let nextStart=Math.max(now(),lastTrainingEnd());
      for(let i=0;i<n;i++){const finish=nextStart+trainDuration(SCOUT_TRAIN_MS);times.push(finish);state.army.trainingStarted[String(finish)]=nextStart;nextStart=finish;}
      save();showBuilding('barracks');renderResources();
    };
    selection();
    // Additional infantry shares the barracks queue with scouts, including offline completion.
    const list=document.createElement('section');list.className='pk-new-infantry';
    list.innerHTML='<hr><h3>⚔️ Overige infanterie</h3><p class="subtle">Eenheden vereisen onderzoek in de academie (behalve de verkenner).</p>';
    $('#modal').appendChild(list);
    list.insertAdjacentHTML('beforeend',trainingQueueHtml());
    Object.entries(INFANTRY).filter(([,def])=>!def.cavalry&&!def.siege).forEach(([type,def])=>{
      const unlocked=unitUnlocked(def),queued=state.army.unitTraining.filter(x=>x.type===type).length;
      if(!unlocked)return;
      const node=document.createElement('div');node.className='pk-unit-card';
      const requirements=[`Kazerne niveau ${def.barracks}`,def.academy?`Academie niveau ${def.academy}`:'',def.smithy?`Smederij niveau ${def.smithy}`:''].filter(Boolean).join(' · ');
      node.innerHTML=`<div class="pk-unit-title"><img src="${def.icon}" width="28" height="28" alt=""><b>${def.name}</b></div><p>In dorp: <b>${unitAvailable(type)}</b> · In training: <b>${queued}</b></p>${queued?trainingQueueHtml(type):''}<p class="subtle">Aanval ${def.attack} · Verdediging ${def.inf}/${def.cav} · ${def.speed} velden/u · Draagkracht ${def.carry} · 🌾 ${def.upkeep}/u</p><p class="subtle">${requirements}${unlocked?' · Onderzocht':' · 🔒 Eerst onderzoeken in academie'}</p><p>Training per eenheid: <b>${clockTime(trainDuration(def.ms))}</b> (basis ${clockTime(def.ms)})</p><div class="pk-unit-order"><label>Aantal <input type="number" min="1" max="500" inputmode="numeric" value="1" ${unlocked?'':'disabled'}></label><button type="button" class="small-btn" ${unlocked?'':'disabled'}>Maximum (${maxUnitOrder(def)})</button></div><div class="pk-unit-cost"></div><p class="pk-unit-time subtle"></p><button type="button" class="action pk-unit-train" ${unlocked?'':'disabled'}>Train ${def.name.toLowerCase()}</button>`;
      list.appendChild(node);
      const input=node.querySelector('input'),max=node.querySelector('.small-btn'),button=node.querySelector('.pk-unit-train');
      const costNode=node.querySelector('.pk-unit-cost'),timeNode=node.querySelector('.pk-unit-time');
      function preview(){const n=Number(input.value),valid=Number.isSafeInteger(n)&&n>=1&&n<=500;const total=def.cost.map(v=>v*(valid?n:0));costNode.innerHTML=costHtml(total);timeNode.textContent=valid?`Totale trainingsduur ${clockTime(trainDuration(def.ms)*n)} · laatste gereed over ${clockTime(Math.max(now(),lastTrainingEnd())+trainDuration(def.ms)*n-now())}`:'Vul een aantal van 1 t/m 500 in.';button.disabled=!unlocked||!valid||!enough(total);return valid?n:0}
      max.onclick=()=>{input.value=maxUnitOrder(def);preview()};input.addEventListener('input',preview);
      button.onclick=()=>{update();let n=preview();const cost=def.cost.map(v=>v*n);if(!unlocked||!n||!enough(cost))return;RES.forEach((r,i)=>state.stock[r]-=cost[i]);let end=Math.max(now(),lastTrainingEnd());for(let j=0;j<n;j++){end+=trainDuration(def.ms);state.army.unitTraining.push({type,end});}state.army.unitTraining.sort((a,b)=>a.end-b.end);save();showBuilding('barracks');renderResources()};
      preview();
    });
  }
}
// v0.12.9b: the original localStorage save key is deliberately unchanged.
// A backup contains the entire game state, including expedition and world data.
function validKingdom(k){
 const lv=n=>Number.isInteger(n)&&n>=0&&n<=20;
 const o=k?.queue;
 return !!k&&validMilitary(k)&&Number.isInteger(k.q)&&Number.isInteger(k.r)&&Math.abs(k.q)<=10&&Math.abs(k.r)<=10
  &&typeof k.name==='string'&&typeof k.ruler==='string'
  &&Array.isArray(k.traits)&&k.traits.length===6&&k.traits.every(n=>Number.isInteger(n)&&n>=1&&n<=100)
  &&Array.isArray(k.history)&&k.history.length<=5&&k.history.every(h=>h&&Number.isFinite(h.time)&&typeof h.reason==='string')
  &&Number.isSafeInteger(k.last)&&k.last>0&&Number.isSafeInteger(k.next)&&k.next>k.last&&k.next<=k.last+DECISION_MS
  &&RES.every(r=>Number.isFinite(k.stock?.[r])&&k.stock[r]>=0)
  &&Array.isArray(k.fields)&&k.fields.length===10&&k.fields.every((f,i)=>f?.id===i&&RES.includes(f.type)&&lv(f.level))
  &&Object.keys(BLD).every(id=>lv(k.buildings?.[id]))
  &&(!o||(Number.isSafeInteger(o.end)&&o.end>k.last&&typeof o.label==='string'&&lv(o.next)
   &&(o.field?Number.isInteger(o.id)&&o.id>=0&&o.id<10:Object.hasOwn(BLD,o.id))));
}
function pkValidateSave(candidate){
  return !!(candidate && typeof candidate==='object' && !Array.isArray(candidate)
    && candidate.version===1 && candidate.stock && typeof candidate.stock==='object'
    && RES.every(k=>Number.isFinite(candidate.stock[k]) && candidate.stock[k]>=0)
    && Array.isArray(candidate.fields) && candidate.fields.length===10
    && candidate.fields.every(f=>f && TYPES[f.type] && Number.isInteger(f.level) && f.level>=0)
    && candidate.buildings && typeof candidate.buildings==='object'
    && Number.isInteger(candidate.buildings.main) && candidate.buildings.main>=1
    && (candidate.pausedAt==null||Number.isSafeInteger(candidate.pausedAt))
    && (candidate.clockOffset==null||Number.isSafeInteger(candidate.clockOffset))
    && (candidate.world?.kingdoms==null||(Array.isArray(candidate.world.kingdoms)&&candidate.world.kingdoms.length<=8&&candidate.world.kingdoms.every(validKingdom)))
    && (!candidate.army || typeof candidate.army==='object')
    && (!candidate.world || typeof candidate.world==='object') );
}
function pkBackupFilename(){
  const d=new Date();const day=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  return `project-kingdom-${day}-${d.getHours()}${String(d.getMinutes()).padStart(2,'0')}.json`;
}
function pkDownloadBackup(){
  update();save();
  const snapshot={app:'Project Kingdom',format:'pk-save-export',formatVersion:1,exportedAt:new Date().toISOString(),gameVersion:PK_APP_VERSION,save:state};
  const blob=new Blob([JSON.stringify(snapshot,null,2)],{type:'application/json;charset=utf-8'});
  const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=pkBackupFilename();
  document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
  const feedback=document.getElementById('pk-backup-feedback');
  if(feedback)feedback.textContent='De back-up is aangeboden als download. Controleer in Bestanden of het bestand daadwerkelijk is opgeslagen.';
}
async function pkImportBackup(file){
  const feedback=document.getElementById('pk-backup-feedback');
  if(!file)return;
  try{
    if(file.size>15*1024*1024)throw Error('Bestand is te groot (maximaal 15 MB).');
    const parsed=JSON.parse(await file.text());
    if(parsed?.format && parsed.format!=='pk-save-export')throw Error('Dit is geen Project Kingdom-back-up.');
    const incoming=parsed?.format==='pk-save-export'?parsed.save:parsed;
    if(!pkValidateSave(incoming))throw Error('De spelstand is niet geldig of hoort bij een niet-ondersteunde versie.');
    if(!confirm(`Spelstand van ${incoming.villageName||'onbekend dorp'} terugzetten? Hiermee overschrijf je de huidige voortgang op DIT apparaat. Maak eerst een back-up.`))return;
    const previous=localStorage.getItem(KEY);
    try{
      localStorage.setItem(KEY,JSON.stringify(incoming));
    }catch(err){if(previous!==null)try{localStorage.setItem(KEY,previous)}catch{};throw err;}
    state=incoming;screen='fields';$('#main').innerHTML='';initVillageSystem();initScouts();initResearch();initSmithyResearch();
    closeModal();render();alert('Spelstand succesvol geïmporteerd. Je kunt nu verder spelen.');
  }catch(err){if(feedback)feedback.textContent='Importeren mislukt: '+err.message;else alert('Importeren mislukt: '+err.message);}
}
let pkLastVersionCheck=0,pkAvailableVersion=null;
async function pkCheckVersion(showResult=false){
  const label=document.getElementById('pk-update-feedback');
  if(label&&showResult)label.textContent='Controleren op updates…';
  try{
    const url=new URL(PK_VERSION_ENDPOINT,location.href);url.searchParams.set('_',String(Date.now()));
    const res=await fetch(url.toString(),{cache:'no-store'});
    if(!res.ok)throw Error('Versiebestand niet bereikbaar ('+res.status+').');
    const data=await res.json();
    if(!/^\d+\.\d+\.\d+[a-z]?$/.test(data.version||''))throw Error('Ongeldig versiebestand.');
    // suffix (e.g. b) is part of a release; compare numeric and suffix separately.
    const v=data.version;
    const parse=v=>{const m=String(v).match(/^(\d+)\.(\d+)\.(\d+)([a-z]?)$/);return m?[+m[1],+m[2],+m[3],m[4].charCodeAt(0)||0]:[0,0,0,0]};
    const x=parse(v),y=parse(PK_APP_VERSION);
    const newer=x.some((n,i)=>n!==y[i]&&x.slice(0,i).every((q,j)=>q===y[j])&&n>y[i]);
    pkAvailableVersion=newer?v:null;pkLastVersionCheck=Date.now();
    if(label)label.textContent=newer?`Nieuwe versie ${v} beschikbaar!`:`Je speelt al de nieuwste versie (v${PK_APP_VERSION}).`;
    const flag=document.getElementById('pk-settings-update-dot');if(flag)flag.hidden=!newer;
    // Refresh can also be useful when iOS serves stale assets at the same app version.
    const btn=document.getElementById('pk-load-newest');if(btn)btn.disabled=false;
    return newer;
  }catch(err){if(label)label.textContent='Updatecontrole niet gelukt. Controleer je internetverbinding. ('+err.message+')';return false;}
}
function pkLoadNewest(){
  // Only re-fetch the HTML/JS. No localStorage key, clearStorage, or reset is touched.
  save();
  const url=new URL(location.href);
  url.searchParams.set('pk_update',String(Date.now()));
  location.replace(url.toString());
}
// Kingdoms live in world, outside the player's village registry.
const DECISION_MS=300000;
const TRAITS=['Agressiviteit','Defensiviteit','Economie','Expansionisme','Diplomatie','Handelsgeest'];
const npcAt=(q,r)=>state.world.kingdoms?.find(k=>k.q===q&&k.r===r);
const distanceTo=(a,b)=>{
 const dx=a.q-b.q,dz=a.r-Math.floor(a.q/2)-b.r+Math.floor(b.q/2);
 return Math.max(Math.abs(dx),Math.abs(dz),Math.abs(dx+dz));
};
const development=v=>v.fields.reduce((n,f)=>n+f.level,0)+Object.keys(BLD).reduce((n,id)=>n+(v.buildings[id]||0),0);
function settleKingdoms(t){
 const w=state.world;
 if(Array.isArray(w.kingdoms))return;
 const capital=state.activeVillageId===0?state:state.otherVillages.find(v=>v.id===0)||state;
 const progress=Math.max(0,development(capital)-1);
 const reserved=[...state.villageRegistry,...w.colonyMissions];
 const oases=Object.values(w.oases||{}),land=[];
 for(let q=-WORLD_RADIUS;q<=WORLD_RADIUS;q++)for(let r=-WORLD_RADIUS;r<=WORLD_RADIUS;r++){
  const p={q,r};
  if(worldTerrain(q,r).kind==='water'||oasisByCoord(q,r)||reserved.some(v=>distanceTo(p,v)<5))continue;
  p.clear=oases.every(o=>distanceTo(p,o)>3);
  land.push(p);
 }
 // Preserve legacy oases. Prefer the normal buffer, then relax only that buffer.
 let sites=[];
 for(let pass=0;pass<40&&sites.length<8;pass++){
  const picks=[];
  for(const p of land)p.rank=worldHash(p.q,p.r,701+pass)+(pass<20&&p.clear?1:0);
  land.sort((a,b)=>b.rank-a.rank);
  for(const p of land){
   if(pass<10&&!p.clear)continue;
   if(picks.every(v=>distanceTo(p,v)>=5))picks.push(p);
   if(picks.length===8)break;
  }
  if(picks.length>sites.length)sites=picks;
 }
 const rulers='Ragnar Berengar Alaric Freya Astrid Einar Aldrik Helga Arnulf Dagmar Rolf Edda Harald Brunhild Siegfried Ivar Solveig Gisela'.split(' ');
 const roots='Eiken Raven Wolf Valk Linden Steen Noord Zilver Duin Beuken West Berken'.split(' ');
 const suffix=['burg','heim','horst','woud','dam','hoven'];
 const bands=[[30,50],[30,50],[50,75],[50,75],[50,75],[75,100],[75,100],[100,120]];
 w.kingdoms=sites.map(({q,r},i)=>{
  const roll=(n,s)=>Math.floor(n*worldHash(q,r,s));
  const take=(list,s)=>list.splice(roll(list.length,s),1)[0];
  const [lo,hi]=take(bands,800);
  const percent=progress?lo+roll(hi-lo+1,801):100;
  const {fields,stock,buildings}=initial();
  const k={q,r,name:take(roots,802)+suffix[roll(suffix.length,803)],ruler:take(rulers,804),
    traits:TRAITS.map((_,j)=>1+roll(100,820+j)),percent,fields,stock,buildings,
    queue:null,last:t,next:t+DECISION_MS,history:[]};
  // Reconstruct levels once. No ongoing catch-up or production multiplier.
  for(let n=Math.round(progress*percent/100);n>0;n--){
   const order=npcPlan(k,npcRates(k));
   if(!order)break;
   npcFinish(k,order);
  }
  return k;
 });
}
function npcRates(k){
 const rates={wood:25,clay:25,iron:25,crop:25};
 for(const f of k.fields){
  rates[f.type]+=YIELD[f.level]??Math.round(405*Math.pow(1.5,f.level-10));

 }
 rates.crop-=residents(k)+forceUpkeep(k);
 return rates;
}
const npcCap=(k,r)=>storageCap(k.buildings[r==='crop'?'granary':'warehouse']);
function npcPlan(k,rates){
 const [attack,def,economy,expand,diplomacy,trade]=k.traits.map(x=>x/100);
 const b=k.buildings,orders=[];
 const weights={main:1+expand*.4,warehouse:.75+trade*.4,granary:.7+economy*.35,
  rally:.65+attack*.5,wall:.45+def,barracks:.55+attack,market:.45+(trade+diplomacy)*.5,
  academy:.7+economy*.5,smithy:.5+(attack+def)*.4,stables:.55+expand*.6,
  residence:.45+expand,workshop:.5+attack*.7};
 const low=Math.min(...Object.values(rates));
 for(const f of k.fields){
  if(f.level>=20)continue;
  const urgent=f.type==='crop'&&rates.crop<(k.military?25:15);
  const weight=1.35+economy*.85+(rates[f.type]===low ? .65 : 0);
  orders.push({field:true,id:f.id,next:f.level+1,cost:price(f.type,f.level),
   label:TYPES[f.type].name,score:urgent?100:weight/(1+f.level)});
 }
 for(const id of Object.keys(BLD)){
  if(b[id]>=20||!typeReady(id,b))continue;
  orders.push({id,next:b[id]+1,cost:buildingPrice(id,b[id]+1),label:BLD[id].name,
   score:weights[id]/(1+b[id])});
 }
 orders.sort((a,b)=>b.score-a.score);
 // Reserve resources for the chosen job. Upgrade storage first if necessary.
 for(let order of orders){
  for(let i=0;i<3&&order;i++){
   const missing=RES.findIndex((r,j)=>order.cost[j]>npcCap(k,r));
   if(missing<0)return order;
   const store=missing===3?'granary':'warehouse';
   order=orders.find(o=>o.id===store);
  }
 }
 return null;
}
function npcFinish(k,o){
 if(o.field)k.fields[o.id].level=o.next;
 else k.buildings[o.id]=o.next;
 k.queue=null;
}
function npcDecide(k,rates){
 const o=npcPlan(k,rates);
 if(!o)return 'Alle niveaus bereikt';
 const need=RES.filter((r,i)=>k.stock[r]+1e-7<o.cost[i]);
 const title=o.label+' '+o.next;
 if(need.length)return 'Spaart voor '+title+' · '+need.map(r=>TYPES[r].resource).join(', ');
 RES.forEach((r,i)=>k.stock[r]=Math.max(0,k.stock[r]-o.cost[i]));
 k.queue={...o,start:k.last,end:k.last+buildDuration(o.next,k.buildings.main)};
 return 'Gestart · '+title;
}
// The budget is a spending ceiling, never a second resource stock.
const forces={
 ...INFANTRY,
 scout:{name:'Verkenner',cost:SCOUT_COST,ms:SCOUT_TRAIN_MS,upkeep:1,barracks:1},
 horse:{...HORSE_SCOUT,academy:5,stables:1},
 colonist:{name:'Kolonist',cost:COLONIST_COST,ms:COLONIST_TRAIN_MS,researchMs:7200000,upkeep:0}
};
const forceIds=Object.keys(forces);
const facility=id=>id==='colonist'?'residence':forces[id].stables?'stables':forces[id].workshop?'workshop':'barracks';
const forceMap=fn=>Object.fromEntries(forceIds.map(id=>[id,fn(id)]));
const supplies=fn=>Object.fromEntries(RES.map((r,i)=>[r,fn(r,i)]));
function doctrine(k){
 const [a,d,e,x]=k.traits.map(n=>n/100);
 const share=Math.min(.60,Math.max(.15,.295+.30*a+.10*d-.29*e));
 const reserve=.10+.06*d+.045*x;
 const weights={spear:8+30*d+11*e,bow:4+21*d,sword:7+12*a,axe:2+31*a*a,
  german:2+16*x+6*a,noble:2+11*a+4*d,ram:1+4*a,catapult:1+3*a,
  scout:3+5*x,horse:2+8*x};
 const sum=Object.values(weights).reduce((n,v)=>n+v,0);
 const total=Math.ceil(residents(k)*(.20+1.6*share+.25*x));
 const targets=forceMap(id=>id==='colonist'?3*residenceSlots(k.buildings):Math.ceil(total*weights[id]/sum));
 return {share,reserve,targets};
}
function enlist(k){
 const {share}=doctrine(k);
 k.military={units:forceMap(()=>0),done:{scout:true},levels:forceMap(()=>0),jobs:[],
  credit:supplies(r=>k.stock[r]*share),note:'Eerste militaire besluit volgt'};
}
function validMilitary(k){
 const m=k.military;
 if(m===undefined)return true;
 const count=n=>Number.isSafeInteger(n)&&n>=0&&n<=1000000;
 return !!m&&typeof m.note==='string'&&m.done?.scout===true&&
  RES.every(r=>Number.isFinite(m.credit?.[r])&&m.credit[r]>=0)&&
  forceIds.every(id=>count(m.units?.[id])&&count(m.levels?.[id])&&m.levels[id]<=20&&
   (m.done[id]===undefined||typeof m.done[id]==='boolean'))&&
  Array.isArray(m.jobs)&&m.jobs.length<=6&&new Set(m.jobs.map(j=>j?.slot)).size===m.jobs.length&&
  m.jobs.every(j=>j&&forceIds.includes(j.id)&&Number.isSafeInteger(j.end)&&j.end>k.last&&
   (j.slot==='academy'||(j.slot==='smithy'&&Object.hasOwn(INFANTRY,j.id)&&count(j.level)&&j.level>0&&j.level<=20)||
    (j.slot===facility(j.id)&&count(j.left)&&j.left>0&&j.left<=500&&Number.isSafeInteger(j.ms)&&j.ms>=1000)));
}
const forceUpkeep=k=>k.military?forceIds.reduce((n,id)=>n+k.military.units[id]*forces[id].upkeep,0):0;
const nextMilitary=k=>Math.min(...(k.military?.jobs||[]).map(j=>j.end));
function finishOrders(k){
 const m=k.military;
 m.jobs=m.jobs.filter(j=>{
  if(j.end>k.last)return true;
  if(j.slot==='academy')m.done[j.id]=true;
  else if(j.slot==='smithy')m.levels[j.id]=j.level;
  else{
   m.units[j.id]++;
   if(--j.left){j.end+=j.ms;return true;}
  }
  return false;
 });
}
function militaryDecision(k,rates,plan){
 const m=k.military,b=k.buildings,{targets,reserve}=plan;
 const busy=slot=>m.jobs.some(j=>j.slot===slot);
 const eligible=id=>id==='colonist'?colonistPrerequisites(b):id==='scout'?b.barracks>=1:researchRequirements(forces[id],b);
 const pending=m.jobs.reduce((n,j)=>n+(j.left||0)*forces[j.id].upkeep,0);
 // Leave room for the current building and the next decision.
 let food=Math.floor(rates.crop-pending-15);
 const started=[];
 let saving='';
 function buy(job,cost,ms,limit=1){
  if(cost.some((v,i)=>v>npcCap(k,RES[i])*(1-reserve)))return false;
  const qty=Math.min(limit,...RES.map((r,i)=>Math.floor((Math.min(m.credit[r],k.stock[r]*(1-reserve))+1e-7)/cost[i])));
  if(qty<1){
   saving=BLD[job.slot].name+' · '+forces[job.id].name;
   return false;
  }
  RES.forEach((r,i)=>{
   k.stock[r]=Math.max(0,k.stock[r]-qty*cost[i]);
   m.credit[r]=Math.max(0,m.credit[r]-qty*cost[i]);
  });
  const training=job.slot===facility(job.id);
  if(training){job.left=qty;job.ms=ms;food-=qty*forces[job.id].upkeep;}
  m.jobs.push({...job,end:k.last+ms});
  started.push(BLD[job.slot].name+' · '+(training?qty+'× ':'')+forces[job.id].name+(job.level?' '+job.level:''));
  return true;
 }
 if(!busy('academy')){
  const id=forceIds.filter(id=>!m.done[id]&&eligible(id)).sort((a,b)=>targets[b]-targets[a])[0];
  if(id){
   const def=forces[id];
   buy({slot:'academy',id},id==='colonist'?COLONIST_RESEARCH_COST:researchCost(def),researchDuration(def.researchMs,b.academy));
  }
 }
 if(!saving&&!busy('smithy')){
  const id=Object.keys(INFANTRY).filter(id=>m.done[id]&&m.levels[id]<b.smithy&&m.units[id]>=5*(m.levels[id]+1))
   .sort((a,b)=>m.units[b]/(1+m.levels[b])-m.units[a]/(1+m.levels[a]))[0];
  if(id){
   const level=m.levels[id]+1;
   buy({slot:'smithy',id,level},smithyResearchCost(id,level),smithyResearchMs(level,b.smithy));
  }
 }
 // Unit types furthest below their intended share have priority.
 const priority=id=>(targets[id]-m.units[id])/Math.max(1,targets[id]);
 const options=forceIds.filter(id=>m.done[id]&&eligible(id)&&m.units[id]<targets[id])
  .sort((a,b)=>priority(b)-priority(a)||targets[b]-targets[a]);
 for(const id of options){
  if(saving)break;
  const slot=facility(id),def=forces[id];
  if(busy(slot))continue;
  const ms=trainDuration(def.ms,b[slot]);
  const limit=Math.min(targets[id]-m.units[id],Math.ceil(1800000/ms),def.upkeep?Math.floor(food/def.upkeep):1);
  if(limit>0)buy({slot,id},def.cost,ms,limit);
 }
 m.note=started.join(' · ')||(saving?'Spaart voor '+saving:food<1?'Eerst meer graan produceren':
  m.jobs.length?'Opdrachten in uitvoering':!b.barracks?'Wacht op de kazerne':'Wacht op uitbreiding of nieuw onderzoek');
 return started.length?m.note:'';
}
function armyOverview(k,row,timer){
 const m=k.military;
 if(!m)return '';
 const {share,reserve}=doctrine(k);
 const power=stat=>Object.keys(INFANTRY).reduce((n,id)=>n+m.units[id]*unitEffectiveStat(id,stat,m.levels),0);
 const defense=stat=>(power(stat)+10*k.buildings.wall)*wallFactor(k.buildings.wall);
 const total=forceIds.reduce((n,id)=>n+(id==='colonist'?0:m.units[id]),0);
 return `<h3>Militair overzicht</h3>
 ${row('Troepen',fmt(total))}${row('Graanverbruik',fmt(forceUpkeep(k))+'/u')}
 ${row('Aanval',fmt(power('attack')))}${row('Stadsmuur','Niveau '+k.buildings.wall)}
 ${row('Tegen infanterie',fmt(defense('inf')))}${row('Tegen cavalerie',fmt(defense('cav')))}
 <p class="subtle">Verdediging inclusief muur · Kolonisten apart</p>
 ${row('Militair budget',Math.round(share*100)+'%')}${row('Streefreserve',Math.round(reserve*100)+'%')}
 <div class="pk-mission-box">${safeText(m.note)}</div>
 <h3>Lopende opdrachten</h3>
 ${m.jobs.map(j=>row(BLD[j.slot].name+' · '+forces[j.id].name+(j.level?' '+j.level:'')+(j.left?' × '+j.left:''),timer(j.end))).join('')||'<p class="subtle">Geen lopende opdrachten.</p>'}
 ${m.jobs.some(j=>j.left)?'<p class="subtle">Bij training loopt de timer tot de volgende eenheid.</p>':''}
 <h3>Garnizoen en onderzoek</h3>
 ${forceIds.map(id=>row(forces[id].name,m.done[id]?fmt(m.units[id])+(m.levels[id]?' · Smederij '+m.levels[id]:''):m.jobs.some(j=>j.slot==='academy'&&j.id===id)?'In onderzoek':'Niet onderzocht')).join('')}`;
}

function advanceKingdoms(t){
 for(const k of state.world.kingdoms){
  // Catch up a pre-military save under the previous rules only.
  const active=!!k.military;
  if(active&&t<=k.last)continue;
  let plan=active?doctrine(k):null;
  const share=plan?.share||0;
  let rates=npcRates(k);
  while(k.last<t){
   const end=Math.min(t,k.next,k.queue?.end??Infinity,nextMilitary(k));
   for(const r of RES){
    const gain=rates[r]*(end-k.last)/3600000;
    k.stock[r]=Math.max(0,Math.min(npcCap(k,r),k.stock[r]+gain));
    if(active)k.military.credit[r]=Math.min(k.stock[r],k.military.credit[r]+Math.max(0,gain)*share);
   }
   k.last=end;
   if(k.queue&&end===k.queue.end){npcFinish(k,k.queue);rates=npcRates(k);if(active)plan=doctrine(k);}
   if(active&&end===nextMilitary(k)){finishOrders(k);rates=npcRates(k);}
   if(end===k.next){
    const reason=k.queue?'Bouw loopt · '+k.queue.label+' '+k.queue.next:npcDecide(k,rates);
    const action=active?militaryDecision(k,rates,plan):'';
    k.history.unshift({time:end,reason:action?reason+' · '+action:reason});k.history.length=Math.min(5,k.history.length);
    k.next+=DECISION_MS;
    // Skip redundant idle decisions only, retaining the most recent five.
    if(active&&!k.military.jobs.length&&!k.military.note.startsWith('Spaart')&&(k.queue||reason==='Alle niveaus bereikt')){
     const stop=Math.min(t,k.queue?.end??Infinity);
     k.next+=Math.max(0,Math.floor((stop-k.next)/DECISION_MS)-5)*DECISION_MS;
    }
    if(!active&&reason==='Alle niveaus bereikt')k.next+=Math.floor((t-end)/DECISION_MS)*DECISION_MS;
   }
  }
  if(!active)enlist(k);
 }
}
// Public standings never expose hidden coordinates, orders or military information.
function residents(v){
 if(!v)return 0;
 return v.fields.reduce((sum,f)=>sum+populationForLevel(FIELD_POP[f.type],f.level),0)
  +Object.keys(BUILDING_POP).reduce((sum,id)=>sum+populationForLevel(BUILDING_POP[id],v.buildings[id]||0),0);
}
function standings(){
 const town=(v,data,capital,own)=>({
  name:v.name,id:v.id,capital,people:residents(data),
  coords:own||state.world.discovered.includes(oasisKey(v.q,v.r))?v.q+' | '+v.r:null
 });
 const mine=state.villageRegistry.map(v=>town(v,v.id===state.activeVillageId?state:
  state.otherVillages.find(x=>x.id===v.id),v.id===0,true));
 const rows=[{key:-1,name:'Jij',towns:mine},...state.world.kingdoms.map((k,key)=>({
  key,name:k.ruler,towns:[town(k,k,true,false)]
 }))];
 for(const row of rows)row.people=row.towns.reduce((sum,t)=>sum+t.people,0);
 rows.sort((a,b)=>b.people-a.people||a.name.localeCompare(b.name,'nl'));
 rows.forEach((row,i)=>row.rank=i&&rows[i-1].people===row.people?rows[i-1].rank:i+1);
 return rows;
}
let publicView=null;
function openStandings(key=null,origin=null,retain=false){
 const rows=standings(),me=rows.find(r=>r.key===-1);
 const selected=rows.find(r=>r.key===key);
 const scroll=retain?$('#modal').scrollTop:0;
 if(key===null){
  modal(`<section class="pk-rank"><h2>🏆 Ranglijst</h2>
   <p>Je staat op plek <b>${me.rank} van ${rows.length}</b> met ${fmt(me.people)} inwoners.</p>
   <div class="pk-standing pk-label"><span>#</span><span>Speler</span><span>Dorpen</span><span>Populatie</span></div>
   ${rows.map(r=>`<button class="pk-standing ${r.key===-1?'pk-mine':''}" data-profile="${r.key}"><b>${r.rank}</b><strong>${safeText(r.name)}</strong><span>${r.towns.length}</span><b>${fmt(r.people)}</b></button>`).join('')}
   <p class="subtle">Tik op een speler voor alle dorpen. Alleen inwoners van gebouwen en landerijen tellen mee.</p></section>`);
  document.querySelectorAll('[data-profile]').forEach(btn=>btn.onclick=()=>openStandings(Number(btn.dataset.profile)));
 }else if(selected){
  const r=selected;
  modal(`<section class="pk-rank"><button id="pk-rank-back" class="small-btn">‹ ${origin?'Dorp':'Ranglijst'}</button>
   <h2>${key===-1?'Mijn profiel':safeText(r.name)}</h2>
   <p>Rang <b>${r.rank}</b> van ${rows.length} · ${r.towns.length} ${r.towns.length===1?'dorp':'dorpen'}</p>
   <div class="pk-total">Totale populatie <b>${fmt(r.people)}</b></div>
   <h3>Dorpen</h3>${r.towns.map(t=>`<div class="pk-town"><div><strong>${safeText(t.name)}</strong><small>${t.capital?'Hoofdstad · ':''}${t.coords||'Locatie onbekend'}</small></div><b>${fmt(t.people)} inw.</b></div>`).join('')}
   ${origin?'<button class="action" id="pk-full-rank">Bekijk ranglijst</button>':''}</section>`);
  $('#pk-rank-back').onclick=()=>origin?showWorldTile(origin.q,origin.r):openStandings();
  if(origin)$('#pk-full-rank').onclick=()=>openStandings();
 }
 publicView={signature:JSON.stringify(rows),refresh:()=>openStandings(key,origin,true)};
 $('#modal').scrollTop=scroll;
}
function showTown(q,r){
 const v=villageAt(q,r),k=npcAt(q,r);
 const key=v?-1:state.world.kingdoms.indexOf(k);
 const rows=standings(),owner=rows.find(row=>row.key===key);
 const t=owner.towns.find(x=>!v||x.id===v.id);
 modal(`<section class="pk-rank"><h2>${v?'🏰':'♛'} ${safeText(t.name)}</h2>
  <p>${t.capital?'Hoofdstad':'Dorp'} · ${q} | ${r}</p>
  <div class="pk-total">Populatie <b>${fmt(t.people)}</b></div>
  <button class="pk-town" id="pk-owner"><strong>${safeText(owner.name)}</strong><span>Bekijk profiel ›</span></button>
  ${v?'<button class="action" id="pk-open-map-village">Naar dit dorp</button>':''}</section>`);
 $('#pk-owner').onclick=()=>openStandings(key,{q,r});
 if(v)$('#pk-open-map-village').onclick=()=>{
  if(v.id!==state.activeVillageId)switchVillage(v.id);
  else{closeModal();screen='village';render();}
 };
 publicView={signature:JSON.stringify(rows),refresh:()=>showTown(q,r)};
 $('#modal').scrollTop=0;
}
$('#pk-ranking').onclick=()=>{update();openStandings()};

function showKingdoms(){
 const list=state.world.kingdoms;
 modal(`<button class="small-btn" id="npc-back" data-change="${Math.min(...list.map(k=>k.next))}">‹ Spelbeheer</button>
 <h2>🏰 Koninkrijken · ${list.length}</h2><p class="subtle">Testoverzicht inclusief onontdekte dorpen. Selecteer een heerser om mee te kijken.</p>
 ${list.length<8?'<p>Onvoldoende vrije locaties voor acht startdorpen op vijf stappen afstand.</p>':''}
 ${list.map((k,i)=>`<button class="npc-row" data-king="${i}"><strong>${safeText(k.ruler)} · ${safeText(k.name)}</strong><span>${k.q} | ${k.r} ›</span>
 <small>Populatie ${fmt(residents(k))} · ${safeText(k.history[0]?.reason||'Eerste besluit volgt')}</small></button>`).join('')}`);
 $('#npc-back').onclick=pkShowSettings;
 document.querySelectorAll('[data-king]').forEach(btn=>btn.onclick=()=>showKing(+btn.dataset.king));
}
function showKing(i){
 const k=state.world.kingdoms[i],rates=npcRates(k);
 const timer=t=>`<b data-timer-end="${t}">${clockTime(t-now())}</b>`;
 const row=(name,value)=>`<div class="stat">${name}<b>${value}</b></div>`;
 modal(`<button class="small-btn" id="npc-list">‹ Alle koninkrijken</button>
 <div id="king-view" data-index="${i}" data-change="${Math.min(k.next,k.queue?.end??Infinity,nextMilitary(k))}">
 <h2>${safeText(k.ruler)} · ${safeText(k.name)}</h2>
 <p class="subtle">Hoofdstad (${k.q} | ${k.r}) · Populatie ${fmt(residents(k))}</p>
 <div class="pk-mission-box">${k.queue?safeText(k.queue.label)+' '+k.queue.next+' · '+timer(k.queue.end):safeText(k.history[0]?.reason||'Nog geen bouwopdracht')}
 <br>Volgend besluit over ${timer(k.next)}</div>
 <h3>Voorraad en productie</h3>
 ${RES.map(r=>row(ICON[r]+' '+TYPES[r].resource,`<span data-stock="${r}">${fmt(k.stock[r])}</span> / ${fmt(npcCap(k,r))} · ${rates[r]>=0?'+':''}${fmt(rates[r])}/u`)).join('')}
 ${armyOverview(k,row,timer)}
 <h3>Laatste beslissingen</h3>${k.history.map(h=>`<p class="subtle"><span data-ago="${h.time}">${clockTime(now()-h.time)}</span> geleden · ${safeText(h.reason)}</p>`).join('')||'<p>Nog geen beslissingen.</p>'}
 <h3>Persoonlijkheid</h3>${TRAITS.map((n,j)=>row(n,k.traits[j])).join('')}
 <h3>Velden</h3>${RES.map(r=>row(TYPES[r].name,k.fields.filter(f=>f.type===r).map(f=>f.level).join(' · '))).join('')}
 <h3>Gebouwen</h3>${Object.keys(BLD).map(id=>row(BLD[id].name,k.buildings[id])).join('')}</div>`);
 $('#npc-list').onclick=showKingdoms;
 $('#modal').scrollTop=0;
}
function vacation(){
 $('#app').inert=true;
 modal(`<h2>🌙 Vakantiemodus</h2><p>De hele wereld staat stil. Ook als je het spel sluit, blijven alle timers gepauzeerd.</p>
 <button class="action" id="resume">Spel hervatten</button><button class="small-btn" id="pause-backup">Back-up downloaden</button>`);
 $('#closeModal').remove();
 $('#pause-backup').onclick=pkDownloadBackup;
 $('#resume').onclick=()=>{
  offset+=Math.max(0,Date.now()-paused);
  state.clockOffset=offset;paused=null;delete state.pausedAt;
  $('#app').inert=false;save();closeModal();render();
 };
}

function pkShowSettings(){
  modal(`<h2>⚙️ Spelbeheer</h2><p>Huidige versie: <strong>v${PK_APP_VERSION}</strong></p>
  <button class="action" id="kingdoms">🏰 NPC-overzicht · testmenu</button>
  <button class="small-btn" id="pause">🌙 Vakantiemodus inschakelen</button>
  <h3>💾 Spelstand veiligstellen</h3><p>Bewaar je hele koninkrijk als JSON-bestand. Je spelstand blijft ook op dit apparaat staan.</p>
  <button type="button" class="action" id="pk-export-save">Back-up downloaden</button>
  <p class="subtle">Terugzetten overschrijft de huidige spelstand. Maak dus eerst een back-up.</p>
  <label for="pk-import-save"><strong>Back-up importeren</strong></label><input id="pk-import-save" type="file" accept=".json,application/json" style="display:block;max-width:100%;margin:8px 0 14px">
  <p class="subtle" role="status" id="pk-backup-feedback"></p>
  <h3>🔄 Spel updaten</h3><p class="subtle" role="status" id="pk-update-feedback">Nog niet gecontroleerd.</p>
  <button type="button" class="small-btn" id="pk-check-update">Controleer op updates</button>
  <button type="button" class="action" id="pk-load-newest" style="margin-top:10px">Nieuwste versie laden</button>
  <p class="subtle">Je spelstand wordt niet gewist. Een nieuwe versie wordt vanaf GitHub geladen; offline werkt deze controle niet.</p>`);
  $('#kingdoms').onclick=showKingdoms;
  $('#pause').onclick=()=>{update();paused=Date.now();state.pausedAt=paused;save();vacation()};
  document.getElementById('pk-export-save').onclick=pkDownloadBackup;
  document.getElementById('pk-import-save').onchange=e=>pkImportBackup(e.target.files?.[0]);
  document.getElementById('pk-check-update').onclick=()=>pkCheckVersion(true);
  document.getElementById('pk-load-newest').onclick=pkLoadNewest;
  pkCheckVersion(true);
}
document.getElementById('pk-settings-btn').onclick=pkShowSettings;

$('#helpBtn').onclick=()=>modal(`<h2>📜 Welkom in Project Kingdom!</h2><p>Dit is ons eerste speelbare prototype. Je begint met 200 van elke grondstof, produceert 25 per uur en hebt standaard maximaal 600 opslagruimte per grondstof.</p><p>Open <b>Velden</b>, tik op een stuk land en koop een upgrade. Na de bouwtijd stijgt de productie. Ook als je deze pagina sluit, verstrijkt de tijd gewoon.</p><p>Bij <b>Dorp</b> kun je gebouwen bouwen, plaatsen of verbeteren. Pakhuis en graanschuur verhogen je opslag vanaf niveau 1 naar 800. De marktplaats ontgrendel je met hoofdgebouw niveau 3. De kazerne ontgrendel je met hoofdgebouw niveau 3 en verzamelplaats niveau 1. De smederij en academie ontgrendel je met hoofdgebouw niveau 5 en kazerne niveau 3. Hoofdgebouw, verzamelplaats en muur hebben een vaste plek.</p><p class="subtle">Tip: op een iPhone kun je via Safari → Deel → Zet op beginscherm een snelkoppeling toevoegen zodra de game online staat.</p><button class="small-btn" id="resetBtn">Begin opnieuw (verwijder spelstand)</button>`);
document.addEventListener('click',e=>{if(e.target.id==='resetBtn'&&confirm('Weet je zeker dat je opnieuw wilt beginnen?')){state=initial();initVillageSystem();initScouts();initResearch();initSmithyResearch();save();closeModal();render()}});
$('#modalBackdrop').addEventListener('click',e=>{if(e.target.id==='modalBackdrop')closeModal()});
document.querySelectorAll('.bottom button').forEach(b=>b.onclick=()=>{if(b.dataset.screen==='messages'){showReports();return;}screen=b.dataset.screen;resourceOpen=null;closeModal();render()});
render();
setInterval(render,1000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden){render();if(Date.now()-pkLastVersionCheck>5*60*1000)pkCheckVersion(false)}});
setTimeout(()=>pkCheckVersion(false),2500);
setInterval(()=>{if(!document.hidden && Date.now()-pkLastVersionCheck>10*60*1000)pkCheckVersion(false)},10*60*1000);
