import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {stripTypeScriptTypes} from 'node:module';

const source=fs.readFileSync(new URL('../app/api/crew-trip-requests/route.ts',import.meta.url),'utf8');
const compiled=stripTypeScriptTypes(source.replace(/^import .*;\n/gm,'').replace(/^export /gm,''));
const members=['sifaah','dhaain','areef'].map(id=>({id,accountId:id,username:id,name:id}));
const trip=(id,overrides={})=>({id,date:'2026-09-30',time:'07:00',endTime:'10:30',name:'Fish Tank Snorkeling',status:'Open',crewIds:members.map(m=>m.id),...overrides});

async function loadTrips(schedules,username='sifaah',orders){
 const saved={excursionResources:{crew:members,vessels:[]},orders:orders??schedules.map(s=>({kind:'excursion',scheduleId:s.id,date:s.date,quantity:4,status:'Confirmed',approvalStatus:'Approved'}))};
 const db={prepare(sql){return {bind(value){this.value=value;return this;},async all(){return {results:this.value==='excursion-schedule:%'?schedules.map(s=>({key:'excursion-schedule:'+s.date+':'+s.id,payload:JSON.stringify(s),revision:1})):[]};},async first(){return {payload:JSON.stringify(saved)};}};}};
 const context=vm.createContext({Response,Date,Map,Set,JSON,Number,String,Array,Error,authDb:()=>db,currentUser:async()=>({userId:username,username,role:'staff'}),hasPermission:(_u,p)=>p==='crew_location',excursionResources:s=>s.excursionResources,islandToday:()=> '2026-09-30',excursionDeparturePassed:(date,time)=>date<'2026-09-30'||date==='2026-09-30'&&time<='07:33'});
 vm.runInContext(compiled,context);
 const response=await vm.runInContext('GET()',context);
 assert.equal(response.status,200);
 return (await response.json()).trips;
}
for(const member of members)test(member.id+' sees the 07:00 Fish Tank trip at 07:33 without a Departed update',async()=>{
 const trips=await loadTrips([trip('fish')],member.id);
 assert.equal(trips.length,1);
 assert.equal(trips[0].tripNames[0],'Fish Tank Snorkeling');
 assert.equal(trips[0].pax,4);
});
test('late status updates do not hide today’s assigned trips even after their scheduled end',async()=>{
 const trips=await loadTrips([trip('early',{time:'05:00',endTime:'07:00',tripStatus:'Excursion scheduled'})]);
 assert.equal(trips.length,1);
});
test('future and departed trips remain visible; completed, cancelled, past and unassigned trips stay excluded',async()=>{
 const schedules=[
  trip('future',{date:'2026-10-01'}),
  trip('departed',{tripStatus:'Departed'}),
  trip('completed',{tripStatus:'Completed'}),
  trip('arrived',{tripStatus:'Arrived & Completed'}),
  trip('cancelled',{status:'Cancelled'}),
  trip('past',{date:'2026-09-29'}),
  trip('other',{crewIds:['another-crew']}),
 ];
 const trips=await loadTrips(schedules);
 assert.deepEqual(trips.flatMap(t=>t.scheduleIds).sort(),['departed','future']);
});
test('trips without confirmed passengers remain excluded',async()=>{
 const schedules=[trip('fish')];
 for(const orders of [[],[{kind:'excursion',scheduleId:'fish',date:'2026-09-30',quantity:4,approvalStatus:'Pending'}],[{kind:'excursion',scheduleId:'fish',date:'2026-09-30',quantity:4,status:'Cancelled'}]]){
  assert.equal((await loadTrips(schedules,'sifaah',orders)).length,0);
 }
});

test('admin pending panel reads only the requested crew dates and skips empty lists',async()=>{
 const reads=[],requests=[];
 const db={prepare(){return {bind(pattern){this.pattern=pattern;return this;},async all(){
  reads.push(this.pattern);
  const rows=this.pattern==='crew-trip-request:%'?requests:[trip('fish')];
  return {results:rows.map(item=>({payload:JSON.stringify(item)}))};
 }}}};
 const context=vm.createContext({Response,Request,URL,authDb:()=>db,currentUser:async()=>({role:'admin'})});
 vm.runInContext(compiled,context);
 const pending=async()=>await (await vm.runInContext("GET(new Request('https://example.test/api/crew-trip-requests?pending=1'))",context)).json();
 assert.equal((await pending()).pendingCount,0);
 assert.deepEqual(reads,['crew-trip-request:%']);
 requests.push({id:'pending',scheduleId:'fish',date:'2026-09-30',status:'Pending',crewId:members[0].id},
  {id:'old',scheduleId:'other',date:'2026-09-29',status:'Approved',createdAt:new Date().toISOString()});
 const result=await pending();
 assert.equal(result.requests.length,1);
 assert.equal(result.requests[0].stillAssigned,true);
 assert.deepEqual(reads,['crew-trip-request:%','crew-trip-request:%','excursion-schedule:2026-09-30:%']);
});
