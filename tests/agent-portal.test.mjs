import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {resolve,dirname,basename} from 'node:path';
import {createRequire} from 'node:module';

const require=createRequire(import.meta.url),ts=require('typescript');
const root=resolve(import.meta.dirname,'..');
// Loads TypeScript sources; any import whose module name (e.g. "stays") is stubbed gets the stub.
function load(path,stubs={},cache=new Map()){
 const file=resolve(root,path);
 if(cache.has(file))return cache.get(file);
 const mod={exports:{}};cache.set(file,mod.exports);
 const source=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('require','module','exports',source)(id=>{
  const name=basename(id).replace(/\.ts$/,'');
  if(id.startsWith('.')&&Object.hasOwn(stubs,name))return stubs[name];
  if(!id.startsWith('.'))return Object.hasOwn(stubs,id)?stubs[id]:require(id);
  const base=resolve(dirname(file),id);
  return load(existsSync(base+'.ts')?base+'.ts':base,stubs,cache);
 },mod,mod.exports);
 return mod.exports;
}

const sha=s=>createHash('sha256').update(s).digest('hex');
function fakeD1(){
 const rows=new Map();
 const run=(sql,args)=>{
  if(sql.startsWith('INSERT OR IGNORE')){const [key,payload,by]=args;if(rows.has(key))return {meta:{changes:0}};rows.set(key,{key,payload,revision:1,updated_by:by});return {meta:{changes:1}};}
  if(sql.startsWith('UPDATE')){const [payload,by,key,rev]=args,row=rows.get(key);if(!row||row.revision!==rev)return {meta:{changes:0}};rows.set(key,{key,payload,revision:rev+1,updated_by:by});return {meta:{changes:1}};}
  if(sql.startsWith('DELETE FROM operation_records WHERE key=?')){rows.delete(args[0]);return {meta:{changes:1}};}
  throw Error('unexpected SQL '+sql);
 };
 const db={prepare:sql=>({bind:(...args)=>({
  run:async()=>run(sql,args),
  first:async()=>rows.get(args[0])||null,
  all:async()=>({results:[...rows.values()].filter(r=>r.key.startsWith(String(args[0]).replace(/%$/,'')))}),
 })})};
 return {db,rows};
}

const TODAY='2026-10-01',TRIP='2026-10-03',ORIGIN='https://partners.nirilihotels.test';
const MENU=[
 {id:'sandbank',kind:'excursion',name:'Sandbank Trip',cents:2500,pricingUnit:'guest',active:true,publishedToWebsite:true},
];
function setup({menu=MENU,staff={role:'admin',userId:'U1',displayName:'Admin',username:'admin',permissions:[]}}={}){
 const d1=fakeD1(),notices=[],emails=[],who={staff};
 const hotel={state:{orders:[],vessels:[],crew:[]},revision:1};
 const addTrip=(date,{id='T1',capacity=10,name='Sandbank Trip',time='09:00',endTime='12:00',...extra}={})=>d1.rows.set('excursion-schedule:'+date+':'+id,{key:'excursion-schedule:'+date+':'+id,payload:JSON.stringify({id,date,time,endTime,name,status:'Open',capacity,vesselId:'V1',crewIds:[],...extra}),revision:1});
 const auth={
  authDb:()=>d1.db,digest:async s=>sha(s),
  hashPassword:async(p,salt='salt'+Math.random())=>({hash:sha(salt+p),salt}),
  verifyPassword:async(p,salt,expected)=>sha(salt+p)===expected,
  validPassword:p=>typeof p==='string'&&p.length>=8&&p.length<=128,
  limit:async()=>true,sameOrigin:r=>r.headers.get('origin')===new URL(r.url).origin,
  currentUser:async()=>who.staff,
  hasPermission:(u,p)=>!!u&&(u.role==='admin'||(u.role==='staff'&&u.permissions.includes(p))),
 };
 const stubs={
  auth,
  'supabase-bridge':{supabaseBridgeConfigured:()=>false,readExcursionSchedulesPrimary:async()=>[],readOperationalRecordPrimary:async()=>null,readOperationalRecordsPrimary:async()=>[],saveOperationalRecordPrimary:async()=>0},
  'guest-catalog':{plans:['Bed & Breakfast'],islandToday:()=>TODAY,validDate:d=>/^\d{4}-\d{2}-\d{2}$/.test(d),excursionDeparturePassed:()=>false},
  stays:{loadStays:async()=>({state:structuredClone(hotel.state),revision:hotel.revision})},
  'stay-login':{saveStayAccess:async(state,revision)=>{if(revision!==hotel.revision)return false;hotel.state=structuredClone(state);hotel.revision++;return true;}},
  'excursion-default-schedule':{ensureStandardDailyExcursions:async()=>{}},
  'excursion-menu':{loadExcursionMenu:async()=>menu},
  'excursion-email':{sendExternalExcursionBookedEmail:async m=>{emails.push(m);return {sent:true};}},
  'admin-notifications':{emitAdminNotification:async n=>{notices.push(n);}},
  'excursion-workflow':{excursionResources:()=>({vessels:[{id:'V1',name:'Nirili One'}],crew:[]})},
  'transport-store':{loadTransport:async()=>({state:{sailings:[],bookings:[],boats:[],charterRates:[],charters:[]},revision:1}),updateTransport:async(by,change)=>{const state={sailings:[],bookings:[],boats:[],charterRates:[],charters:[]};return {result:await change(state),state,revision:2};}},
 };
 const cache=new Map();
 const lib=load('lib/excursion-agents.ts',stubs,cache);
 const portal=load('app/api/agent-portal/bookings/route.ts',stubs,cache);
 const session=load('app/api/partner-portal/session/route.ts',stubs,cache);
 const admin=load('app/api/partners/route.ts',stubs,cache);
 const pub=load('app/api/public-excursions/route.ts',stubs,cache);
 const req=(path,method,body,cookie='')=>new Request(ORIGIN+path,{method,headers:{origin:ORIGIN,'content-type':'application/json',...(cookie?{cookie}:{})},body:body&&JSON.stringify(body)});
 const createAgent=async(extra={})=>{
  // Partner accounts take excursionDiscountPercent; older tests say discountPercent.
  const {discountPercent=10,...rest}=extra;
  const r=await admin.POST(req('/api/partners','POST',{name:'Island Breeze',contactName:'Ali',phone:'+960 777 1111',pickup:'Island Breeze GH',permissions:['excursions'],excursionDiscountPercent:discountPercent,username:'islandbreeze',password:'breeze-pass-1',...rest}));
  assert.equal(r.status,201,JSON.stringify(await r.clone().json()));
  return (await r.json()).partner;
 };
 const signIn=async(username='islandbreeze',password='breeze-pass-1')=>{
  const r=await session.POST(req('/api/partner-portal/session','POST',{username,password}));
  return {status:r.status,cookie:(r.headers.get('set-cookie')||'').split(';')[0]};
 };
 const book=(cookie,extra={})=>portal.POST(req('/api/agent-portal/bookings','POST',{token:crypto.randomUUID(),menuItemId:'sandbank',date:TRIP,guestNames:['Anna Lee','Ben Lee'],guestCategories:['adult','adult'],email:'anna@example.com',agentReference:'IB-204',...extra},cookie));
 const schedule=()=>load('app/api/excursion-schedules/route.ts',{...stubs,'web-push':{}},cache);
 const roomRoute=name=>load('app/api/tour-operator-portal/'+name+'/route.ts',stubs,cache);
 return {lib,portal,session,admin,pub,schedule,roomRoute,req,hotel,addTrip,createAgent,signIn,book,notices,emails,who,d1};
}

test('admin creates a partner; usernames are unique and passwords never leave the server',async()=>{
 const s=setup();
 const agent=await s.createAgent();
 assert.match(agent.id,/^PT-[A-Z0-9]{8}$/);
 assert.equal(agent.passwordHash,undefined);
 const dup=await s.admin.POST(s.req('/api/partners','POST',{name:'Other GH',permissions:['excursions'],username:'islandbreeze',password:'another-pass'}));
 assert.equal(dup.status,400);
 assert.match((await dup.json()).error,/already in use/);
 const list=await (await s.admin.GET(s.req('/api/partners','GET'))).json();
 assert.equal(list.partners.length,1);
 assert.ok(!JSON.stringify(list).includes('passwordHash')&&!JSON.stringify(list).includes('"salt"'));
});

test('only Admin creates partners; reception and agents cannot reach the admin API',async()=>{
 const s=setup({staff:{role:'staff',userId:'S1',permissions:['guesthouse_reception']}});
 assert.equal((await s.admin.GET(s.req('/api/partners','GET'))).status,403);
 assert.equal((await s.admin.POST(s.req('/api/partners','POST',{name:'X',username:'xxx',password:'xxxxxxxx'}))).status,403);
 s.who.staff={role:'staff',userId:'S2',permissions:['excursions_manager']};
 assert.equal((await s.admin.GET(s.req('/api/partners','GET'))).status,200);
 assert.equal((await s.admin.POST(s.req('/api/partners','POST',{name:'X',username:'xxx',password:'xxxxxxxx'}))).status,403);
 s.who.staff=null;
 assert.equal((await s.admin.GET(s.req('/api/partners','GET'))).status,403);
});

test('agents sign in with their own login; wrong passwords and signed-out requests are refused',async()=>{
 const s=setup();await s.createAgent();
 assert.equal((await s.signIn('islandbreeze','wrong-password')).status,401);
 assert.equal((await s.signIn('nobody','breeze-pass-1')).status,401);
 const {status,cookie}=await s.signIn();
 assert.equal(status,200);
 assert.match(cookie,/^nirili_partner_session=[a-f0-9]{64}$/);
 const me=await (await s.session.GET(s.req('/api/partner-portal/session','GET',null,cookie))).json();
 assert.equal(me.partner.name,'Island Breeze');
 assert.equal((await s.portal.GET(s.req('/api/agent-portal/bookings','GET'))).status,401);
 assert.equal((await s.book('')).status,401);
});

test('an agent booking lands on a trip with free seats at the partner rate, with guest confirmation email but no self-service manage link',async()=>{
 const s=setup();await s.createAgent();s.addTrip(TRIP);
 const {cookie}=await s.signIn();
 const r=await s.book(cookie);
 const d=await r.json();
 assert.equal(r.status,201,JSON.stringify(d));
 assert.equal(d.booking.status,'Confirmed');
 assert.equal(d.booking.time,'09:00');
 assert.equal(d.booking.manageUrl,'');
 const order=s.hotel.state.orders[0];
 assert.equal(order.source,'Agent portal');
 assert.equal(order.agentName,'Island Breeze');
 assert.equal(order.agentReference,'IB-204');
 assert.equal(order.publicQuotedCents,5000);
 assert.equal(order.quotedCents,4500);
 assert.equal(order.cents,4500);
 assert.equal(order.hotel,'Island Breeze GH');
 assert.equal(order.manageToken,'');
 assert.equal(s.emails.length,1);
 assert.equal(s.notices[0].title,'New agent excursion booking');
 assert.match(s.notices[0].detail,/^Island Breeze · Anna Lee/);
 const mine=await (await s.portal.GET(s.req('/api/agent-portal/bookings','GET',null,cookie))).json();
 assert.equal(mine.bookings.length,1);
 assert.equal(mine.bookings[0].status,'Confirmed');
 assert.equal(mine.bookings[0].netCents,4500);
 assert.equal(mine.items[0].netCents,2250);
});

test('double submits do not create duplicate agent bookings',async()=>{
 const s=setup();await s.createAgent();s.addTrip(TRIP);
 const {cookie}=await s.signIn(),token=crypto.randomUUID();
 const a=await (await s.book(cookie,{token})).json(),b=await (await s.book(cookie,{token})).json();
 assert.equal(a.booking.id,b.booking.id);
 assert.equal(s.hotel.state.orders.length,1);
});

test('partners set to staff approval always wait in Pending, even with free seats',async()=>{
 const s=setup();await s.createAgent({autoConfirm:false});s.addTrip(TRIP);
 const {cookie}=await s.signIn();
 const d=await (await s.book(cookie)).json();
 assert.equal(d.booking.status,'Pending');
 assert.equal(s.hotel.state.orders[0].approvalStatus,'Pending');
 assert.equal(s.hotel.state.orders[0].quotedCents,4500);
});

test('a full trip sends the agent booking to staff instead of overbooking',async()=>{
 const s=setup();await s.createAgent();s.addTrip(TRIP,{capacity:1});
 const {cookie}=await s.signIn();
 assert.equal((await (await s.book(cookie)).json()).booking.status,'Pending');
});

test('agents see and cancel only their own bookings',async()=>{
 const s=setup();await s.createAgent();await s.createAgent({name:'Coral View',username:'coralview',password:'coral-pass-1'});
 const a=(await s.signIn()).cookie,b=(await s.signIn('coralview','coral-pass-1')).cookie;
 const ref=(await (await s.book(a)).json()).booking.id;
 assert.equal((await (await s.portal.GET(s.req('/api/agent-portal/bookings','GET',null,b))).json()).bookings.length,0);
 const r=await s.portal.PATCH(s.req('/api/agent-portal/bookings','PATCH',{action:'cancel',ref},b));
 assert.equal(r.status,400);
 assert.equal(s.hotel.state.orders[0].status!=='Cancelled',true);
});

test('pending bookings cancel at once; confirmed ones become a request staff decide on',async()=>{
 const s=setup();await s.createAgent();
 const {cookie}=await s.signIn();
 const pending=(await (await s.book(cookie)).json()).booking.id;
 let r=await (await s.portal.PATCH(s.req('/api/agent-portal/bookings','PATCH',{action:'cancel',ref:pending,reason:'Guest left early'},cookie))).json();
 assert.equal(r.mode,'cancelled');
 assert.equal(r.bookings.find(b=>b.ref===pending).status,'Cancelled');

 s.addTrip(TRIP);
 const confirmed=(await (await s.book(cookie)).json()).booking.id;
 r=await (await s.portal.PATCH(s.req('/api/agent-portal/bookings','PATCH',{action:'cancel',ref:confirmed,reason:'Weather worry'},cookie))).json();
 assert.equal(r.mode,'requested');
 assert.equal(r.bookings.find(b=>b.ref===confirmed).cancelRequested,true);
 const order=()=>s.hotel.state.orders.find(o=>o.id===confirmed);
 assert.equal(order().approvalStatus,'Approved');
 assert.equal((await s.portal.PATCH(s.req('/api/agent-portal/bookings','PATCH',{action:'cancel',ref:confirmed},cookie))).status,400);

 const list=await (await s.admin.GET(s.req('/api/partners','GET'))).json();
 assert.deepEqual(list.partners[0].excursionStatement.cancelRequests,[confirmed]);
 assert.equal((await s.admin.PATCH(s.req('/api/partners','PATCH',{action:'resolve-cancel',ref:confirmed,approve:true}))).status,200);
 assert.equal(order().status,'Cancelled');
 assert.equal(order().cents,0);
 assert.equal(order().agentCancelRequest,undefined);
});

test('pausing a partner or changing the password ends their sessions immediately',async()=>{
 const s=setup();const agent=await s.createAgent();
 let {cookie}=await s.signIn();
 const rev=async()=>(await (await s.admin.GET(s.req('/api/partners','GET'))).json()).partners[0].revision;
 assert.equal((await s.admin.PATCH(s.req('/api/partners','PATCH',{id:agent.id,revision:await rev(),password:'new-pass-123'}))).status,200);
 assert.equal((await s.portal.GET(s.req('/api/agent-portal/bookings','GET',null,cookie))).status,401);
 assert.equal((await s.signIn()).status,401);
 cookie=(await s.signIn('islandbreeze','new-pass-123')).cookie;
 assert.equal((await s.portal.GET(s.req('/api/agent-portal/bookings','GET',null,cookie))).status,200);
 assert.equal((await s.admin.PATCH(s.req('/api/partners','PATCH',{id:agent.id,revision:await rev(),active:false}))).status,200);
 assert.equal((await s.portal.GET(s.req('/api/agent-portal/bookings','GET',null,cookie))).status,401);
 assert.equal((await s.signIn('islandbreeze','new-pass-123')).status,401);
 // A stale screen cannot overwrite a newer change.
 assert.equal((await s.admin.PATCH(s.req('/api/partners','PATCH',{id:agent.id,revision:1,active:true}))).status,409);
});

test('signing out revokes the session',async()=>{
 const s=setup();await s.createAgent();
 const {cookie}=await s.signIn();
 await s.session.DELETE(s.req('/api/partner-portal/session','DELETE',null,cookie));
 assert.equal((await s.portal.GET(s.req('/api/agent-portal/bookings','GET',null,cookie))).status,401);
});

test('the monthly statement totals what each partner owes and has paid for confirmed trips',async()=>{
 const s=setup();await s.createAgent();s.addTrip(TRIP);
 const {cookie}=await s.signIn();
 await s.book(cookie);
 await s.book(cookie,{guestNames:['Cara','Dan','Eve'],guestCategories:['adult','adult','child']});
 s.hotel.state.orders[0].excursionPayments=[{cents:4500}];
 const d=await (await s.admin.GET(s.req('/api/excursion-agents?month=2026-10','GET'))).json();
 const st=d.partners[0].excursionStatement;
 assert.equal(st.bookings,2);
 assert.equal(st.guests,5);
 assert.equal(st.owedCents,4500+5625);
 assert.equal(st.paidCents,4500);
 assert.equal(st.balanceCents,5625);
 const other=await (await s.admin.GET(s.req('/api/excursion-agents?month=2026-11','GET'))).json();
 assert.equal(other.partners[0].excursionStatement.owedCents,0);
});

test('agent bookings require valid guest email, while WhatsApp is optional but must be valid',async()=>{
 const s=setup();await s.createAgent();
 const {cookie}=await s.signIn();
 assert.equal((await s.book(cookie,{date:'2026-09-30'})).status,400);
 assert.equal((await s.book(cookie,{menuItemId:'submarine'})).status,400);
 assert.equal((await s.book(cookie,{email:''})).status,400);
 assert.equal((await s.book(cookie,{phone:'7771234'})).status,400);
 assert.equal((await s.book(cookie,{guestNames:['Anna',''],guestCategories:['adult','adult']})).status,400);
 assert.equal((await s.book(cookie,{phone:'+447700900123'})).status,201);
 const cross=new Request(ORIGIN+'/api/agent-portal/bookings',{method:'POST',headers:{origin:'https://evil.example',cookie},body:'{}'});
 assert.equal((await s.portal.POST(cross)).status,403);
});

test('the public tours website books exactly as before',async()=>{
 const s=setup();s.addTrip(TRIP);
 const r=await s.pub.POST(s.req('/api/public-excursions','POST',{token:crypto.randomUUID(),menuItemId:'sandbank',date:TRIP,guest:'Guest One',phone:'+447700900123',email:'one@example.com',hotel:'Some GH',guestNames:['Guest One'],guestCategories:['adult']}));
 const d=await r.json();
 assert.equal(r.status,201,JSON.stringify(d));
 assert.equal(d.booking.status,'Confirmed');
 assert.match(d.booking.manageUrl,/manage/);
 const order=s.hotel.state.orders[0];
 assert.equal(order.source,'External guest website');
 assert.equal(order.quotedCents,2500);
 assert.equal(order.agentId,undefined);
 assert.equal(s.emails.length,1);
 assert.equal(s.notices[0].title,'New excursion booking');
 // The public site still requires guest email and WhatsApp.
 assert.equal((await s.pub.POST(s.req('/api/public-excursions','POST',{token:crypto.randomUUID(),menuItemId:'sandbank',date:TRIP,guest:'G',hotel:'H',guestNames:['G'],guestCategories:['adult']}))).status,400);
});

test('a partner only reaches the parts of the portal Nirili enabled for them',async()=>{
 const s=setup();s.addTrip(TRIP);
 await s.createAgent({username:'boatsonly',name:'Coral Speed',permissions:['boats'],password:'boats-pass-1'});
 const boats=(await s.signIn('boatsonly','boats-pass-1')).cookie;
 assert.match(boats,/^nirili_partner_session=/);
 // Running trips does not allow booking excursions for guests.
 assert.equal((await s.portal.GET(s.req('/api/agent-portal/bookings','GET',null,boats))).status,401);
 assert.equal((await s.book(boats)).status,401);
 const me=await (await s.session.GET(s.req('/api/partner-portal/session','GET',null,boats))).json();
 assert.deepEqual(me.partner.permissions,['boats']);
 await s.createAgent();
 const ok=(await s.signIn()).cookie;
 assert.equal((await s.portal.GET(s.req('/api/agent-portal/bookings','GET',null,ok))).status,200);
 assert.equal((await s.book(ok)).status,201);
});

test('partner details are validated: something to do, and a WhatsApp number for operators',async()=>{
 const s=setup();
 const post=body=>s.admin.POST(s.req('/api/partners','POST',{name:'X',username:'xpartner',password:'x-pass-123',...body}));
 assert.match((await (await post({permissions:[]})).json()).error,/Tick at least one/);
 assert.match((await (await post({permissions:['boats'],phone:''})).json()).error,/WhatsApp number for a partner who runs trips/);
 assert.match((await (await post({permissions:['excursions'],excursionDiscountPercent:80})).json()).error,/between 0% and 50%/);
 assert.equal((await post({permissions:['rooms','excursions'],roomDiscountPercent:15})).status,201);
});

test('the clean-up removes the old separate test logins and keeps the new partners',async()=>{
 const s=setup();
 const partner=await s.createAgent();
 for(const key of ['excursion-agent:AG-1','excursion-agent-username:old','travel-operator:OP-1','travel-operator-session:abc','tour-operator:TO-1'])s.d1.rows.set(key,{key,payload:'{}',revision:1});
 s.d1.rows.set('travel-crew:CREW-OLD',{key:'travel-crew:CREW-OLD',payload:JSON.stringify({id:'CREW-OLD',operatorId:'OP-1'}),revision:1});
 s.d1.rows.set('travel-crew:CREW-NEW',{key:'travel-crew:CREW-NEW',payload:JSON.stringify({id:'CREW-NEW',operatorId:partner.id}),revision:1});
 // Staff other than Admin cannot run it.
 s.who.staff={role:'staff',userId:'S2',permissions:['excursions_manager']};
 assert.equal((await s.admin.POST(s.req('/api/partners','POST',{action:'purge-legacy'}))).status,403);
 s.who.staff={role:'admin',userId:'U1',permissions:[]};
 const r=await s.admin.POST(s.req('/api/partners','POST',{action:'purge-legacy'}));
 assert.equal(r.status,200,JSON.stringify(await r.clone().json()));
 assert.equal((await r.json()).accounts,6);
 assert.deepEqual([...s.d1.rows.keys()].filter(k=>/^(excursion-agent|travel-operator|tour-operator|travel-crew)/.test(k)),['travel-crew:CREW-NEW']);
 assert.ok(s.d1.rows.has('partner:'+partner.id));
 assert.equal((await s.signIn()).status,200);
});

test('partner package applies child ages to room, excursion and transfer prices on create and edit',async()=>{
 const s=setup();
 await s.createAgent({permissions:['rooms'],roomDiscountPercent:20,excursionDiscountPercent:10,transferDiscountPercent:10});
 const {cookie}=await s.signIn();
 s.hotel.state.rooms=[{number:'101',type:'Double Room',capacity:3}];
 s.hotel.state.roomRates={'Bed & Breakfast':[7500,9000,11700]};
 const catalog=s.roomRoute('catalog'),manage=s.roomRoute('manage');
 const guests=[{name:'Adult',passport:'A1'},{name:'Younger',passport:'C1',age:'2'},{name:'Older',passport:'C2',age:'12'}];
 const body={action:'book-package',checkIn:TRIP,checkOut:'2026-10-10',meal:'Bed & Breakfast',roomType:'Double Room',
  adults:1,children:2,guests,phone:'+9607771234',email:'guest@example.test',excursionIds:['sandbank'],transfer:'return'};
 const post=(route,body)=>route.POST(s.req('/api/tour-operator-portal','POST',body,cookie));
 const availability=await post(catalog,{...body,action:'check-availability'});
 assert.equal((await availability.json()).totalAvailable,1);
 for(const invalid of ['',null,true,13,-1,2.5]){
  const r=await post(catalog,{...body,guests:[guests[0],{...guests[1],age:invalid},guests[2]]});
  assert.equal(r.status,400);
 }
 const created=await post(catalog,{...body,totalCents:1}),d=await created.json();
 assert.equal(created.status,201,JSON.stringify(d));
 assert.equal(d.pricing.roomCents,46200);
 assert.equal(d.pricing.excursionCents,3375);
 assert.equal(d.pricing.publicTransferCents,12000);
 assert.equal(d.pricing.transferCents,10800);
 assert.equal(d.totalCents,46200+3375+10800);
 const booking=s.hotel.state.requests[0];
 assert.deepEqual(booking.guests.slice(1).map(g=>g.age),[2,12]);
 assert.equal(booking.packageQuotedCents,d.totalCents);
 assert.equal(booking.pax,3);
 assert.equal(booking.packageTransferOption,'return');
 assert.equal(d.bookings[0].transfer,'return');
 // Simulate the historical missing inclusion flag after confirmation.
 delete booking.packageTransferOption;booking.packageIncludeTransfer=false;booking.packageTransferLabel='';
 booking.stayId='confirmed-stay';
 s.hotel.state.stays.push({id:booking.stayId,room:'101',status:'Confirmed',checkIn:body.checkIn,checkOut:body.checkOut});
 for(const route of [catalog,manage]){
  const loaded=await route.GET(s.req('/api/tour-operator-portal','GET',undefined,cookie));
  assert.equal(loaded.status,200);
  assert.equal((await loaded.json()).bookings[0].transfer,'return');
 }
 const edited={...body,action:'modify',id:d.id,guests:[guests[0],{...guests[1],age:1},{...guests[2],age:2}]};
 assert.equal((await post(manage,{...edited,guests:[guests[0],guests[1],{...guests[2],age:''}]})).status,400);
 const response=await post(manage,edited),updated=await response.json();
 assert.equal(response.status,200,JSON.stringify(updated));
 assert.equal(updated.totalCents,42000+2250+5400);
 assert.equal(s.hotel.state.stays[0].base,updated.totalCents);
 assert.deepEqual(s.hotel.state.stays[0].guests.slice(1).map(g=>g.age),[1,2]);
 assert.equal(s.hotel.state.requests[0].estimate,updated.totalCents);
 assert.equal(updated.bookings[0].transfer,'return');
 assert.equal(s.hotel.state.stays[0].packageTransferOption,'return');
});

test('partner child pricing includes age three, preserves adult tariffs and handles couple excursions',()=>{
 const {partnerPackagePrice, childAge}=load('lib/partner-package-pricing.ts');
 const input={adults:2,childAges:[],nights:1,meal:'Bed & Breakfast',rates:{'Bed & Breakfast':[5000,9000,11000]},
  excursions:[{cents:10000,pricingUnit:'couple'}],transfer:'none',
  commission:{roomDiscountPercent:20,excursionDiscountPercent:10,transferDiscountPercent:0}};
 assert.equal(childAge('0'),0);
 assert.equal(childAge(''),null);
 assert.equal(childAge('3'),3);
 assert.equal(partnerPackagePrice(input).totalCents,7200+9000);
 assert.equal(partnerPackagePrice({...input,childAges:[2]}).totalCents,7200+9000);
 for(const age of [3,12]){
  const quote=partnerPackagePrice({...input,childAges:[age]});
  assert.equal(quote.roomCents,8000);
  assert.equal(quote.excursionCents,13500);
 }
 assert.equal(partnerPackagePrice({...input,adults:3}).totalCents,8800+18000);
});

test('partner transfers charge each leg at the adult rate from the third birthday',()=>{
 const {partnerPackagePrice}=load('lib/partner-package-pricing.ts');
 const input={adults:1,childAges:[],nights:1,meal:'Bed & Breakfast',excursions:[],
  commission:{roomDiscountPercent:0,excursionDiscountPercent:0,transferDiscountPercent:10}};
 for(const [ages,paying] of [[[],1],[[0,2],1],[[2,3],2],[[3,12],3]]){
  for(const [transfer,legs] of [['none',0],['arrival',1],['return',2]]){
   const quote=partnerPackagePrice({...input,childAges:ages,transfer});
   assert.equal(quote.publicTransferCents,3000*paying*legs);
   assert.equal(quote.transferCents,2700*paying*legs);
  }
 }
});

test('booking confirmation transfer resolves exact legacy quote without using net commission',()=>{
 const {bookedPartnerTransfer}=load('lib/partner-package-pricing.ts');
 const booking={adults:2,children:1,guests:[{name:'A'},{name:'B'},{name:'C',age:5}],packageIncludeTransfer:false,tourOperatorPricing:{publicTransferCents:18000,transferCents:18000}};
 assert.equal(bookedPartnerTransfer(booking),'return');
 assert.equal(bookedPartnerTransfer({...booking,tourOperatorPricing:{publicTransferCents:9000,transferCents:0}}),'arrival');
 assert.equal(bookedPartnerTransfer({...booking,tourOperatorPricing:{publicTransferCents:0,transferCents:0}}),'none');
 assert.equal(bookedPartnerTransfer({...booking,packageTransferOption:'none'}),'none');
 assert.equal(bookedPartnerTransfer({packageIncludeTransfer:true,packageTransferLabel:'Return airport transfer'}),'return');
 assert.equal(bookedPartnerTransfer({packageIncludeTransfer:false}),'none');
});

test('shared guest form is anonymous, agent-linked and idempotent',async()=>{
 const s=setup();const agent=await s.createAgent();s.addTrip(TRIP);
 const {cookie}=await s.signIn();
 const post=(body,session='')=>s.portal.POST(s.req('/api/agent-portal/bookings','POST',body,session));
 const inviteBody={action:'create-invite',guestDiscountPercent:12.5,trips:[{id:'sandbank',date:TRIP}]};
 assert.equal((await post(inviteBody)).status,401);
 const created=await post(inviteBody,cookie),link=await created.json();
 assert.equal(created.status,201,JSON.stringify(link));
 const token=new URL(link.url).searchParams.get('guestBooking');
 const preview=await s.portal.GET(s.req('/api/agent-portal/bookings?invite='+token,'GET'));
 assert.equal(preview.status,200);
 const details=await preview.json();
 assert.equal(details.agentName,'Island Breeze');
 assert.equal(details.discount,undefined);
 assert.equal(details.agentId,undefined);
 assert.equal(details.trips[0].date,TRIP);
 const body={action:'submit-invite',invite:token,guestNames:['Anna Lee'],guestCategories:['adult'],footSizes:[null],email:'anna@example.com',agentId:'forged',guestDiscountPercent:100};
 const response=await post(body),result=await response.json();
 assert.equal(response.status,201,JSON.stringify(result));
 assert.equal(result.results[0].status,'Confirmed');
 const order=s.hotel.state.orders[0];
 assert.equal(order.agentId,agent.id);
 assert.equal(order.guest,'Island Breeze - Anna Lee');
 assert.deepEqual(order.guestNames,['Anna Lee']);
 assert.equal(order.cents,2250);
 assert.equal(s.emails[0].guest,'Anna Lee');
 assert.equal(s.emails[0].guestDiscountPercent,12.5);
 assert.equal(s.emails[0].quotedCents,2188);
 const repeated=await (await post(body)).json();
 assert.deepEqual(repeated.results,result.results);
 assert.equal(s.hotel.state.orders.length,1);
});
test('partner schedule lists empty manual trips but not generated trips',async()=>{
 const s=setup();await s.createAgent();const {cookie}=await s.signIn();
 s.addTrip(TRIP,{id:'manual-trip'});s.addTrip(TRIP,{id:'std-v7-trip1'});
 const r=await s.portal.GET(s.req('/api/agent-portal/bookings?view=schedules','GET',null,cookie));
 const d=await r.json();assert.equal(r.status,200,JSON.stringify(d));
 assert.deepEqual(d.schedules.map(x=>x.id),['manual-trip']);
 assert.equal(d.schedules[0].remaining,10);
});

test('partners can edit their own confirmed excursion and date changes return to scheduling',async()=>{
 const s=setup();await s.createAgent();s.addTrip(TRIP);const {cookie}=await s.signIn();
 const booked=await (await s.book(cookie)).json(),ref=booked.booking.id;
 const body={action:'edit',ref,date:TRIP,guestNames:['Anna Updated','Ben Lee'],guestCategories:['adult','adult'],footSizes:[null,42],email:'anna@example.com',pickup:'Island Breeze GH',phone:'',room:'204',notes:'Updated'};
 const patch=(data,session=cookie)=>s.portal.PATCH(s.req('/api/agent-portal/bookings','PATCH',data,session));
 assert.equal((await patch(body,'')).status,401);
 assert.equal((await patch({...body,ref:'other'})).status,400);
 let r=await patch(body);assert.equal(r.status,200,JSON.stringify(await r.clone().json()));
 assert.equal(s.hotel.state.orders[0].guest,'Anna Updated');assert.equal(s.hotel.state.orders[0].approvalStatus,'Approved');
 r=await patch({...body,date:'2026-10-04'});assert.equal(r.status,200,JSON.stringify(await r.clone().json()));
 assert.equal(s.hotel.state.orders[0].approvalStatus,'Pending');assert.equal(s.hotel.state.orders[0].scheduleId,undefined);
});

test('partner partial payment is only credited after admin approval and cannot be credited twice',async()=>{
 const s=setup();await s.createAgent();s.addTrip(TRIP);const {cookie}=await s.signIn();await s.book(cookie);
 const body={action:'request-payment',id:crypto.randomUUID(),month:'2026-10',amountCents:2000,receipt:btoa('%PDF-1.4 test receipt'),receiptType:'application/pdf',receiptName:'slip.pdf'};
 const post=await s.portal.POST(s.req('/api/agent-portal/bookings','POST',body,cookie));assert.equal(post.status,200,JSON.stringify(await post.clone().json()));
 assert.equal(s.hotel.state.orders[0].excursionPayments,undefined);
 const approve=()=>s.admin.PATCH(s.req('/api/partners','PATCH',{action:'resolve-payment',id:body.id,approve:true}));
 assert.equal((await approve()).status,200);assert.equal((await approve()).status,200);
 assert.equal(s.hotel.state.orders[0].excursionPayments.length,1);
 const mine=await (await s.portal.GET(s.req('/api/agent-portal/bookings','GET',null,cookie))).json();
 assert.equal(mine.bookings[0].paidCents,2000);assert.equal(mine.bookings[0].balanceCents,2500);assert.equal(mine.paymentRequests[0].status,'Approved');
});

test('cash payment requests need no slip and are credited only once after admin confirmation',async()=>{
 const s=setup();await s.createAgent();s.addTrip(TRIP);const {cookie}=await s.signIn();await s.book(cookie);
 const body={action:'request-payment',id:crypto.randomUUID(),month:'2026-10',amountCents:1500,method:'Cash'};
 const request=await s.portal.POST(s.req('/api/agent-portal/bookings','POST',body,cookie));assert.equal(request.status,200,JSON.stringify(await request.clone().json()));
 assert.equal(s.hotel.state.orders[0].excursionPayments,undefined);
 const approve=()=>s.admin.PATCH(s.req('/api/partners','PATCH',{action:'resolve-payment',id:body.id,approve:true}));
 assert.equal((await approve()).status,200);assert.equal((await approve()).status,200);
 assert.equal(s.hotel.state.orders[0].excursionPayments.length,1);
 assert.equal(s.hotel.state.orders[0].excursionPayments[0].method,'Cash');
 const mine=await (await s.portal.GET(s.req('/api/agent-portal/bookings','GET',null,cookie))).json();
 assert.equal(mine.bookings[0].balanceCents,3000);assert.equal(mine.paymentRequests[0].method,'Cash');
});

const packageMenu=[...MENU,{id:'special-package',name:'Special Package',kind:'excursion',active:true,publishedToWebsite:true,pricingUnit:'guest',cents:22000}];
const packageDates={'shark-turtle':'2026-10-15','sandbank-coral':TRIP,'dolphin-fishing':'2026-10-04'};
const packageNames=['Turtle + Shark Snorkeling','Sandbank Trip + Corel Garden Snorkeling','Dolphin Watching + Fishing with Dinner'];
const packageBody={menuItemId:'special-package',packageDates};
test('dated partner package uses three exact departures, a single price and one retry-safe reference',async()=>{
 const s=setup({menu:packageMenu});await s.createAgent();const {cookie}=await s.signIn();
 Object.values(packageDates).forEach((day,i)=>s.addTrip(day,{id:'trip-'+i,name:packageNames[i]}));
 s.addTrip(TRIP,{id:'wrong-day',name:packageNames[0]});
 const body={...packageBody,token:crypto.randomUUID()};
 const response=await s.book(cookie,body),d=await response.json();
 assert.equal(response.status,201,JSON.stringify(d));
 assert.equal(d.booking.status,'Confirmed');
 assert.match(d.booking.id,/^PKG-/);
 assert.equal(s.hotel.state.orders.length,3);
 assert.equal(s.hotel.revision,2);
 assert.deepEqual(s.hotel.state.orders.map(o=>o.scheduleId),['trip-0','trip-1','trip-2']);
 assert.deepEqual(s.hotel.state.orders.map(o=>o.date),Object.values(packageDates));
 assert.ok(s.hotel.state.orders.every(o=>o.packageGroupId===d.booking.id&&o.guestNames.length===2));
 assert.equal(s.emails.length,1);
 assert.equal(s.emails[0].quotedCents,44000);
 assert.equal(s.emails[0].packageSegments.length,3);
 const mine=await (await s.portal.GET(s.req('/api/agent-portal/bookings','GET',null,cookie))).json();
 assert.equal(mine.bookings.length,1);
 assert.equal(mine.bookings[0].publicCents,44000);
 assert.equal(mine.bookings[0].netCents,39600);
 assert.equal(mine.bookings[0].segments.length,3);
 const again=await (await s.book(cookie,body)).json();
 assert.equal(again.booking.id,d.booking.id);
 assert.equal(s.hotel.state.orders.length,3);
 assert.equal(s.emails.length,1);
});
test('full or unsuitable trips stay on the requested dates for staff scheduling',async()=>{
 const s=setup({menu:packageMenu});await s.createAgent();const {cookie}=await s.signIn();
 s.addTrip(packageDates['shark-turtle'],{name:packageNames[0],capacity:1});
 s.addTrip(TRIP,{name:'Sandbank Trip'});
 s.addTrip(TRIP,{name:packageNames[1],id:'private',privateTrip:true});
 s.addTrip('2026-10-04',{name:packageNames[1],id:'other-date'});
 s.addTrip('2026-10-04',{name:packageNames[2]});
 const r=await s.book(cookie,packageBody),d=await r.json();
 assert.equal(r.status,201,JSON.stringify(d));
 assert.equal(d.booking.status,'Pending');
 const orders=s.hotel.state.orders;
 assert.deepEqual(orders.map(o=>o.approvalStatus),['Pending','Pending','Approved']);
 assert.deepEqual(orders.map(o=>o.date),Object.values(packageDates));
 assert.deepEqual(orders.map(o=>o.cents),[0,0,13200]);
 assert.equal(orders.reduce((sum,o)=>sum+o.quotedCents,0),39600);
});
test('same day departure selection avoids overlaps and uses a later compatible trip',async()=>{
 const s=setup({menu:packageMenu});await s.createAgent();const {cookie}=await s.signIn();
 const sameDay=Object.fromEntries(Object.keys(packageDates).map(k=>[k,TRIP]));
 s.addTrip(TRIP,{id:'early',name:packageNames[0]});
 s.addTrip(TRIP,{id:'late',name:packageNames[0],time:'12:00',endTime:'14:00'});
 s.addTrip(TRIP,{id:'beach',name:packageNames[1],time:'09:30'});
 s.addTrip(TRIP,{id:'dinner',name:packageNames[2],time:'16:00',endTime:'19:00'});
 const r=await s.book(cookie,{...packageBody,packageDates:sameDay});
 assert.equal(r.status,201);
 assert.deepEqual(s.hotel.state.orders.map(o=>o.scheduleId),['late','beach','dinner']);
});
test('guest link preserves the partner choices and rejects incomplete dates before saving',async()=>{
 const s=setup({menu:packageMenu});await s.createAgent();const {cookie}=await s.signIn();
 const post=(body,session='')=>s.portal.POST(s.req('/api/agent-portal/bookings','POST',body,session));
 const invite=dates=>post({action:'create-invite',trips:[{id:'special-package',date:TRIP,packageDates:dates}]},cookie);
 const partial={...packageDates,'sandbank-coral':''};
 assert.equal((await invite(partial)).status,400);
 assert.equal((await s.book(cookie,{...packageBody,packageDates:partial})).status,400);
 assert.equal(s.hotel.state.orders.length,0);
 const link=await (await invite(packageDates)).json();
 const token=new URL(link.url).searchParams.get('guestBooking');
 const details=await (await s.portal.GET(s.req('/api/agent-portal/bookings?invite='+token,'GET'))).json();
 assert.deepEqual(details.trips[0].packageDates,packageDates);
 const payload={action:'submit-invite',invite:token,guestNames:['Test Guest'],guestCategories:['adult'],email:'sample@example.com',packageDates:partial};
 const booked=await post(payload),result=await booked.json();
 assert.equal(booked.status,201,JSON.stringify(result));
 assert.equal(result.results.length,1);
 assert.deepEqual(s.hotel.state.orders.map(o=>o.date),Object.values(packageDates));
 assert.equal(s.emails[0].quotedCents,22000);
 assert.equal(s.emails[0].packageSegments.length,3);
 assert.deepEqual((await (await post(payload)).json()).results,result.results);
 assert.equal(s.hotel.state.orders.length,3);
});
test('private dated packages stay pending with one surcharge and preserve child pricing',async()=>{
 const s=setup({menu:packageMenu});await s.createAgent();const {cookie}=await s.signIn();
 const r=await s.book(cookie,{...packageBody,privateBoatRequested:true,guestNames:['A','B','C','D'],guestCategories:['adult','adult','child','infant']});
 const d=await r.json();assert.equal(r.status,201,JSON.stringify(d));
 assert.equal(d.booking.status,'Pending');
 const rows=s.hotel.state.orders;
 assert.equal(rows.length,3);
 assert.ok(rows.every(o=>o.privateBoatRequested&&o.approvalStatus==='Pending'));
 assert.equal(rows.reduce((sum,o)=>sum+o.privateBoatSurchargeCents,0),5000);
 assert.equal(rows.reduce((sum,o)=>sum+o.publicQuotedCents,0),60000);
 assert.equal(rows.reduce((sum,o)=>sum+o.quotedCents,0),54000);
});

test('guest discount is applied to public cents while the contracted amount stays separate',async()=>{
 const s=setup();await s.createAgent({discountPercent:20});s.addTrip(TRIP);
 const {cookie}=await s.signIn();
 for(const [percent,expected] of [[0,5000],[10,4500],[12.35,4383],[100,0]]){
  const body={token:crypto.randomUUID(),guestDiscountPercent:percent,guestPriceCents:1,quotedCents:2};
  const r=await s.book(cookie,body),result=await r.json();
  assert.equal(r.status,201,JSON.stringify(result));
  assert.equal(result.booking.status,'Confirmed');
  assert.equal(s.hotel.state.orders.at(-1).cents,4000);
  const mail=s.emails.at(-1);
  assert.equal(mail.email,'anna@example.com');
  assert.equal(mail.guestDiscountPercent,percent);
  assert.equal(mail.quotedCents,expected);
  assert.equal(mail.status,'Confirmed');
  assert.equal((await s.book(cookie,body)).status,200);
 }
 assert.equal(s.emails.length,4);
});

test('invalid guest discounts are rejected before saving bookings or generating links',async()=>{
 const s=setup();await s.createAgent();const {cookie}=await s.signIn();
 for(const guestDiscountPercent of [-1,100.01,1.005,true,'NaN',[],null]){
  assert.equal((await s.book(cookie,{guestDiscountPercent})).status,400);
  const body={action:'create-invite',guestDiscountPercent,trips:[{id:'sandbank',date:TRIP}]};
  assert.equal((await s.portal.POST(s.req('/api/agent-portal/bookings','POST',body,cookie))).status,400);
 }
 assert.equal(s.hotel.state.orders.length,0);
 assert.equal(s.emails.length,0);
});

test('partner approval sends one guest price for the three-trip package after the last approval',async()=>{
 const s=setup({menu:packageMenu});await s.createAgent({discountPercent:20,autoConfirm:false});
 const {cookie}=await s.signIn();
 const r=await s.book(cookie,{...packageBody,guestDiscountPercent:10,guestNames:['Test Guest'],guestCategories:['adult']});
 const {booking}=await r.json();
 assert.equal(booking.status,'Pending');
 assert.equal(s.emails[0].status,'Pending');
 assert.equal(s.emails[0].quotedCents,19800);
 const ids=s.hotel.state.orders.map(o=>o.id);
 Object.values(packageDates).forEach((day,i)=>s.addTrip(day,{id:'trip-'+i,name:packageNames[i]}));
 const assign=i=>s.schedule().PATCH(s.req('/api/excursion-schedules','PATCH',{action:'assign-existing-trip',requestId:ids[i],scheduleId:'trip-'+i}));
 for(const i of [2,0,1]){
  const response=await assign(i);
  assert.equal(response.status,200,JSON.stringify(await response.json()));
  assert.equal(s.emails.length,i===1?2:1);
 }
 const mail=s.emails[1];
 assert.equal(mail.reference,booking.id);
 assert.equal(mail.email,'anna@example.com');
 assert.equal(mail.status,'Confirmed');
 assert.equal(mail.quotedCents,19800);
 const mine=await (await s.portal.GET(s.req('/api/agent-portal/bookings','GET',null,cookie))).json();
 assert.equal(mine.bookings[0].guestCents,19800);
 assert.equal(mine.bookings[0].guestDiscountPercent,10);
 assert.equal(mine.bookings[0].netCents,17600);
 assert.equal(mail.guestDiscountPercent,10);
 assert.deepEqual(mail.packageSegments.map(t=>t.date),Object.values(packageDates));
 assert.equal(s.hotel.state.orders.reduce((n,o)=>n+o.cents,0),17600);
 await assign(1);
 assert.equal(s.emails.length,2);
});

test('guest price confirmation waits for a successful save and skips older and cancelled orders',async()=>{
 const s=setup();await s.createAgent({autoConfirm:false});
 const {cookie}=await s.signIn();
 await s.book(cookie,{guestDiscountPercent:15});
 const [order]=s.hotel.state.orders;
 s.addTrip(TRIP);
 const send=()=>s.schedule().PATCH(s.req('/api/excursion-schedules','PATCH',{action:'assign-existing-trip',requestId:order.id,scheduleId:'T1'}));
 const saveRevision=s.hotel.revision;
 s.hotel.revision=NaN; // fails optimistic concurrency in the fake database
 assert.equal((await send()).status,409);
 assert.equal(s.emails.length,1);
 s.hotel.revision=saveRevision;
 assert.equal((await send()).status,200);
 assert.deepEqual(s.emails.map(m=>[m.status,m.quotedCents]),[['Pending',4250],['Confirmed',4250]]);
 const {partnerConfirmation}=load('lib/partner-confirmation.ts',{'excursion-agents':{AGENT_SOURCE:'Agent portal'},'excursion-email':{}});
 const approved=s.hotel.state.orders[0];
 for(const override of [{partnerGuestConfirmation:undefined},{adminCreated:true},{status:'Cancelled'},{email:''},{approvalStatus:'Declined'},{publicQuotedCents:undefined},{source:'External guest website'}]){
  assert.equal(partnerConfirmation([],{...approved,...override}),null);
 }
});

test('HTML and text confirmation emails show the guest price and have a separate key from receipts',async t=>{
 const requests=[];
 t.mock.method(globalThis,'fetch',async(_url,options)=>{
  requests.push({key:options.headers['Idempotency-Key'],...JSON.parse(options.body)});
  return Response.json({id:'test'});
 });
 const {sendExternalExcursionBookedEmail}=load('lib/excursion-email.ts',{'cloudflare:workers':{env:{RESEND_API_KEY:'test'}}});
 const mail={email:'guest@example.com',guest:'Guest',reference:'PKG-TEST',excursion:'Special Package',date:TRIP,quantity:1,quotedCents:19800,guestDiscountPercent:10};
 for(const status of ['Pending','Confirmed','Confirmed'])assert.equal((await sendExternalExcursionBookedEmail({...mail,status})).sent,true);
 assert.notEqual(requests[0].key,requests[1].key);
 assert.equal(requests[1].key,requests[2].key);
 assert.match(requests[1].subject,/Excursion confirmed/);
 assert.deepEqual(requests[1].to,['guest@example.com']);
 for(const body of [requests[1].html,requests[1].text]){
  assert.match(body,/Guest price after 10% discount/);
  assert.match(body,/\$198\.00/);
  assert.doesNotMatch(body,/partner|commission|settlement|manage excursion|\$176/i);
 }
});

test('partner approval rules control guest price confirmation when a new trip appears',async()=>{
 for(const autoConfirm of [false,true]){
  const s=setup();await s.createAgent({autoConfirm});
  const {cookie}=await s.signIn();
  const result=await (await s.book(cookie,{guestDiscountPercent:4})).json();
  assert.equal(result.booking.status,'Pending');
  s.addTrip(TRIP);
  const refresh=()=>s.schedule().GET(s.req('/api/excursion-schedules?date='+TRIP,'GET'));
  assert.equal((await refresh()).status,200);
  assert.equal((await refresh()).status,200);
  assert.equal(s.hotel.state.orders[0].approvalStatus,autoConfirm?'Approved':'Pending');
  assert.deepEqual(s.emails.map(m=>m.status),autoConfirm?['Pending','Confirmed']:['Pending']);
  assert.equal(s.emails.at(-1).quotedCents,4800);
 }
});

test('partner child ages round-trip through a booking and edit with one lead phone and the correct guest discount',async()=>{
 const s=setup();await s.createAgent();s.addTrip(TRIP);
 const {cookie}=await s.signIn();
 const body={guestNames:['Lead','Second','Baby','Toddler','Child','Older'],phone:'+960 777 0000',
  guestCategories:['adult','adult','infant','infant','child','child'],guestAges:[null,null,0,2,3,11],guestDiscountPercent:20};
 const r=await s.book(cookie,body),d=await r.json();
 assert.equal(r.status,201,JSON.stringify(d));
 const [order]=s.hotel.state.orders;
 assert.equal(order.phone,'+9607770000');
 assert.deepEqual(order.guestAges,body.guestAges);
 assert.deepEqual([order.quantity,order.adults,order.children,order.infants],[6,2,2,2]);
 assert.equal(order.publicQuotedCents,7500);
 assert.equal(order.quotedCents,6750);
 assert.equal(s.emails[0].quotedCents,6000);
 const mine=await (await s.portal.GET(s.req('/api/agent-portal/bookings','GET',null,cookie))).json();
 const trip=mine.bookings[0].editableTrips[0];
 assert.deepEqual(trip.guestAges,body.guestAges);
 const patch=extra=>s.portal.PATCH(s.req('/api/agent-portal/bookings','PATCH',{...trip,action:'edit',ref:trip.id,...extra},cookie));
 assert.equal((await patch({guestAges:[null,null,0,3,3,11]})).status,400);
 assert.equal((await patch({guestAges:[null,null,1,2,5,10]})).status,200);
 assert.deepEqual(s.hotel.state.orders[0].guestAges,[null,null,1,2,5,10]);
 assert.equal(s.hotel.state.orders[0].quotedCents,6750);
});

test('partner forms reject missing lead phone, missing or out-of-band child ages and conflicting price categories',async()=>{
 const s=setup();await s.createAgent();const {cookie}=await s.signIn();
 const body={phone:'+9607770000',guestCategories:['adult','child'],guestAges:[null,5]};
 for(const guestAges of [null,[],[null],[null,null],[null,'5'],[null,3.5],[null,12],[null,-1],[null,0],[14,5]]){
  assert.equal((await s.book(cookie,{...body,guestAges})).status,400);
 }
 assert.equal((await s.book(cookie,{...body,phone:''})).status,400);
 assert.equal((await s.book(cookie,{...body,guestCategories:['adult','infant']})).status,400);
 assert.equal(s.hotel.state.orders.length,0);
 assert.equal(s.emails.length,0);
});

test('shared guest form saves each child age across three package trips without exposing it in the link',async()=>{
 const s=setup({menu:packageMenu});await s.createAgent();const {cookie}=await s.signIn();
 const post=(body,session='')=>s.portal.POST(s.req('/api/agent-portal/bookings','POST',body,session));
 const link=await (await post({action:'create-invite',guestDiscountPercent:10,trips:[{id:'special-package',date:TRIP,packageDates}]},cookie)).json();
 const invite=new URL(link.url).searchParams.get('guestBooking');
 const data={action:'submit-invite',invite,phone:'+9607770000',email:'lead@example.com',guestNames:['Lead','Child','Baby'],guestCategories:['adult','child','infant'],guestAges:[null,4,0],footSizes:[41,25,null]};
 assert.equal((await post({...data,phone:''})).status,400);
 assert.equal((await post({...data,guestAges:[null,2,0]})).status,400);
 const response=await post(data);
 assert.equal(response.status,201,JSON.stringify(await response.json()));
 assert.equal(s.hotel.state.orders.length,3);
 for(const o of s.hotel.state.orders){
  assert.deepEqual(o.guestAges,data.guestAges);
  assert.deepEqual(o.footSizes,data.footSizes);
  assert.equal(o.phone,data.phone);
 }
 assert.equal(s.emails[0].quotedCents,29700);
 assert.equal((await post(data)).status,200);
 assert.equal(s.emails.length,1);
 const preview=await s.portal.GET(s.req('/api/agent-portal/bookings?invite='+invite,'GET'));
 assert.doesNotMatch(await preview.text(),/guestAges|guestNames|7770000|lead@example/);
});

const voucherFixture=()=>{
 const stay={id:'NV-TEST',guest:'Test Guest',room:'201',status:'Confirmed',checkIn:'2027-03-01',checkOut:'2027-03-05',
  meal:'Half Board',pax:2,adults:2,base:80000,source:'Tour operator · PRIVATE',email:'private@example.com',
  manageToken:'PRIVATE',notes:'PRIVATE',guests:[{name:'Test Guest',passport:'PRIVATE'},{name:'Guest Two',passportNumber:'PRIVATE'}],
  packageName:'Island stay',packageExcursions:[{name:'Turtle Snorkeling',price:12345},{name:'Fishing with Dinner'}]};
 const state={stays:[stay],rooms:[{number:'201',type:'Double Room'}],requests:[
  {status:'Confirmed',stayId:'NV-OTHER',guest:'Test Guest',packageTransferOption:'none'},
  {status:'Confirmed',stayId:stay.id,packageTransferOption:'return',notes:'PRIVATE',estimate:12345}
 ]};
 return {stay,state};
};

test('management voucher uses the selected stay and accepted operator services without room, passport or billing fields',()=>{
 const {voucherForStays}=load('lib/stay-voucher.ts');
 const {stay,state}=voucherFixture();
 const before=structuredClone(state);
 const project=voucherForStays(state),b=project(stay);
 assert.equal(b.id,stay.id);
 assert.equal(b.roomType,'Double Room');
 assert.equal(b.transfer,'return');
 assert.deepEqual(b.excursions,['Turtle Snorkeling','Fishing with Dinner']);
 assert.deepEqual(b.guests.map(g=>g.name),['Test Guest','Guest Two']);
 assert.doesNotMatch(JSON.stringify(b),/PRIVATE|201|80000|12345|passport|token|@|notes|folio|"room"/i);
 for(const status of ['Pending','Checked Out','Declined','Cancelled'])assert.equal(project({...stay,status}),null);
 assert.equal(project({...stay,status:'In House'}).id,stay.id);
 const direct=project({...stay,id:'NV-DIRECT',guest:'New Guest',packageName:'',packageExcursions:undefined});
 assert.deepEqual(direct.guests,[]);
 assert.equal(direct.transfer,'none');
 assert.deepEqual(direct.excursions,[]);
 assert.deepEqual(state,before);
});

test('the PDF share payload is one operator-format attachment with no booking URL',async t=>{
 const {voucherForStays}=load('lib/stay-voucher.ts');
 const {stay,state}=voucherFixture();
 const booking=voucherForStays(state)(stay);
 const drawn=[],calls=[];
 const context=new Proxy({
  measureText:text=>({width:text.length*8}),
  fillText:text=>drawn.push(text)
 },{get:(obj,key)=>obj[key]??(()=>{})});
 const canvas={getContext:()=>context,toDataURL:()=>'data:image/jpeg;base64,/9j/2Q=='};
 const device={canShare:p=>p.files.length===1,share:async p=>calls.push(p)};
 for(const [key,value] of Object.entries({navigator:device,document:{createElement:tag=>{assert.equal(tag,'canvas');return canvas;}}})){
  const prior=Object.getOwnPropertyDescriptor(globalThis,key);
  Object.defineProperty(globalThis,key,{value,configurable:true});
  t.after(()=>{if(prior)Object.defineProperty(globalThis,key,prior);else delete globalThis[key];});
 }
 const {shareGuestVoucher}=load('lib/share-guest-voucher.ts');
 assert.equal(await shareGuestVoucher(booking),'shared');
 assert.equal(calls.length,1);
 assert.deepEqual(Object.keys(calls[0]).sort(),['files','title']);
 assert.equal(calls[0].files.length,1);
 const file=calls[0].files[0];
 assert.equal(file.name,'Booking Confirmation.pdf');
 assert.equal(file.type,'application/pdf');
 assert.equal(await file.slice(0,5).text(),'%PDF-');
 const rendered=drawn.join(' ');
 for(const value of ['NV-TEST','Test Guest','Guest Two','Half Board','Return airport transfer','Turtle Snorkeling','Fishing with Dinner'])assert.ok(rendered.includes(value),value);
 assert.doesNotMatch(rendered,/PRIVATE|Room 201|80000|12345|passport|@|https?:/i);
});

test('PDF sharing respects cancellation, manual save and unavailable share targets',async t=>{
 const original=Object.getOwnPropertyDescriptor(globalThis,'navigator');
 const device={};
 Object.defineProperty(globalThis,'navigator',{value:device,configurable:true});
 t.after(()=>{if(original)Object.defineProperty(globalThis,'navigator',original);else delete globalThis.navigator;});
 const saved=[],file=new File(['%PDF-test'],'Booking Confirmation.pdf',{type:'application/pdf'});
 const {shareGuestVoucher}=load('lib/share-guest-voucher.ts',{
  'booking-confirmation-pdf':{createBookingConfirmationPdf:()=>file},
  'bill-pdf':{downloadBill:f=>saved.push(f)}
 });
 assert.equal(await shareGuestVoucher({}),'download');
 device.canShare=()=>true;
 device.share=async()=>{throw new DOMException('Dismissed','AbortError');};
 assert.equal(await shareGuestVoucher({}),'cancelled');
 assert.equal(saved.length,1);
 assert.equal(await shareGuestVoucher({},true),'download');
 device.share=async()=>{throw new DOMException('Unavailable','NotAllowedError');};
 assert.equal(await shareGuestVoucher({}),'download');
 assert.deepEqual(saved,[file,file,file]);
});
