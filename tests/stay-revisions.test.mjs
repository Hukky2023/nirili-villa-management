import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';

function load(file,mocks={},fetch=()=>{throw Error('Unexpected network access');}){
 const source=readFileSync(new URL('../'+file+'.ts',import.meta.url),'utf8');
 const {outputText,diagnostics}=ts.transpileModule(source,{reportDiagnostics:true,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}});
 assert.equal(diagnostics.length,0,file);
 const exports={};
 new Function('exports','require','fetch',outputText)(exports,id=>mocks[id]??mocks[id.split('/').at(-1)]??{},fetch);
 return exports;
}
function memoryDb(){
 const raw=new DatabaseSync(':memory:');
 raw.exec(`CREATE TABLE operation_records(key TEXT PRIMARY KEY,payload TEXT,revision INTEGER,updated_by TEXT);
 CREATE TABLE restaurant_bills(key TEXT PRIMARY KEY,payload TEXT,revision INTEGER,updated_by TEXT);
 CREATE TABLE accounts(id TEXT PRIMARY KEY,username TEXT UNIQUE,name TEXT,password_hash TEXT,salt TEXT,role TEXT,permissions TEXT,active INTEGER);
 CREATE TABLE account_sessions(account_id TEXT);`);
 const reads=[];
 const db={raw,reads,prepare(sql){
  const statement=raw.prepare(sql);let args=[];
  return {bind(...values){args=values;return this;},first:async()=>statement.get(...args),
   async all(){const results=statement.all(...args);reads.push({sql,bytes:results.reduce((n,x)=>n+Buffer.byteLength(x.payload||''),0)});return {results};},
   run:async()=>({meta:statement.run(...args)})};
 },async batch(writes){
  raw.exec('BEGIN');
  try{const results=[];for(const w of writes)results.push(await w.run());raw.exec('COMMIT');return results;}
  catch(e){raw.exec('ROLLBACK');throw e;}
 }};
 return db;
}
const key='hotel-stays-v1',date='2031-04-02',trip={id:'reef',date,name:'Clown Fish Snorkeling + Sandbank Trip',time:'14:00',endTime:'16:00',capacity:10,status:'Open',priceCents:3000};
const hotel=()=>({stays:[{id:'test',room:'302',guest:'Example',status:'Confirmed',checkIn:date,checkOut:'2031-04-05',payments:[{id:'existing',cents:1200}],history:[]}],rooms:[{number:'302',status:'Available'}],orders:[{id:'old',kind:'excursion',status:'Completed'}],posOrders:[]});
const request=body=>new Request('https://example.invalid/api/test',{method:'POST',body:JSON.stringify(body)});
function fixture({revision=12,local=8,enabled=true}={}){
 const db=memoryDb(),primary={payload:hotel(),revision},writes=[];
 const old=hotel();old.stays[0].payments=[];
 db.raw.prepare('INSERT INTO operation_records VALUES(?,?,?,?)').run(key,JSON.stringify(old),local,'rollback');
 const auth={authDb:()=>db,currentUser:async()=>({role:'admin',userId:'staff',username:'staff'}),sameOrigin:()=>true,hasPermission:()=>true,hashPassword:async()=>({hash:'unused',salt:'unused'}),verifyPassword:async()=>false};
 const bridge={
  supabaseBridgeConfigured:()=>enabled,readOperationalRecordPrimary:async()=>structuredClone(primary),
  async saveOperationalRecordPrimary(k,state,rev){
   assert.equal(k,key);writes.push(rev);if(rev!==primary.revision)return 0;
   primary.payload=structuredClone(state);return ++primary.revision;
  },
  readExcursionSchedulesPrimary:async()=>[trip],mirrorHotelState:async()=>true,mirrorLegacyAccount:async()=>true,
  restoreRestaurantOrdersPrimary:async state=>state
 };
 const liveBridge=Object.fromEntries(Object.keys(bridge).map(name=>[name,(...args)=>bridge[name](...args)]));
 const mocks={auth,'supabase-bridge':liveBridge,'pos-room-billing':load('lib/pos-room-billing'),'stay-package':load('lib/stay-package'),rooms:load('lib/rooms'),
  'excursion-extra-vessels':{prepareExtraVesselTrips:async()=>({trips:[],scheduleDays:[],scheduleReads:[]})},
  'credential-store':{credentialStatement:async id=>db.prepare("INSERT INTO operation_records VALUES(?, '{}', 1, 'test')").bind('credential:'+id),mirrorCredentialRecord:async()=>true},
  'excursion-children':load('lib/excursion-children'),'excursion-operations':load('lib/excursion-operations'),
  'excursion-manifest':load('lib/excursion-manifest',{'excursion-bookings':load('lib/excursion-bookings')}),
  'guest-catalog':{islandToday:()=>date,excursionDeparturePassed:()=>false},'excursion-workflow':{excursionResources:()=>({crew:[],vessels:[]}),excursionPaid:()=>false,excursionStage:()=>''},
  'excursion-menu':{loadExcursionMenu:async()=>[]},'walkin-excursion-access':load('lib/walkin-excursion-access'),
  'staff-data':{staffData:(_,data)=>data},'menu-server':{foodCatalog:async()=>[]},'property-catalog':{transferServices:()=>[]}};
 mocks.stays=load('lib/stays',mocks);
 const login=mocks['stay-login']=load('lib/stay-login',mocks);
 const checkIn=()=>load('app/api/guest-services/route',mocks).POST(request({action:'checkin',id:'test',revision}));
 const book=()=>load('app/api/excursion-schedules/route',mocks).PATCH(request({action:'admin-booking',date,scheduleId:trip.id,guestType:'inhouse',stayId:'test',quantity:2,guestNames:['A','B']}));
 const localRow=()=>db.raw.prepare('SELECT * FROM operation_records WHERE key=?').get(key);
 return {db,bridge,primary,writes,checkIn,book,localRow,...login,...mocks.stays};
}
test('room check-in with a behind mirror creates one login and preserves payments, orders and primary revision',async()=>{
 const f=fixture(),res=await f.checkIn();
 assert.equal(res.status,200,await res.text());assert.deepEqual(f.writes,[12]);
 const stay=f.primary.payload.stays[0];
 assert.equal(stay.status,'In House');assert.equal(stay.payments[0].cents,1200);
 assert.equal(f.primary.payload.orders[0].id,'old');assert.equal(f.localRow().revision,13);
 assert.equal(f.db.raw.prepare("SELECT id FROM accounts WHERE username='302' AND active=1").get().id,stay.accountId);
 assert.equal((await f.checkIn()).status,409);assert.deepEqual(f.writes,[12]);
});
test('two seats on a ten-seat departure use the current primary manifest and reject overbooking',async()=>{
 const f=fixture();f.primary.payload.stays[0].status='In House';
 const response=await f.book();assert.equal(response.status,201,await response.text());
 assert.equal(f.primary.payload.orders.at(-1).quantity,2);assert.equal(f.localRow().revision,13);
 f.primary.payload.orders.at(-1).quantity=9;
 const denied=await f.book();assert.match((await denied.json()).error,/capacity/);assert.deepEqual(f.writes,[12]);
});
test('a lost race never falls through to D1 or creates a guest account',async()=>{
 for(const conflict of [()=>0,()=>{throw Error('CAS_CONFLICT');}]){
  const f=fixture();f.bridge.saveOperationalRecordPrimary=conflict;
  assert.equal((await f.checkIn()).status,409);assert.equal(f.localRow().revision,8);
  assert.equal(f.db.raw.prepare('SELECT count(*) n FROM accounts').get().n,0);
 }
});
test('a newer D1 copy stops the write, and unavailable primary data never becomes demo data',async()=>{
 const f=fixture({local:14});assert.equal((await f.checkIn()).status,409);assert.deepEqual(f.writes,[]);
 f.bridge.readOperationalRecordPrimary=async()=>null;await assert.rejects(f.loadStays(),/unavailable/);
 f.bridge.readOperationalRecordPrimary=async()=>{throw Error('offline');};await assert.rejects(f.loadStays(),/offline/);
 assert.equal(f.localRow().revision,14);
});
test('a D1 account failure restores the previous state only if the primary revision still belongs to the operation',async()=>{
 const f=fixture();f.db.raw.exec("CREATE TRIGGER fail BEFORE INSERT ON accounts BEGIN SELECT RAISE(ABORT,'test'); END;");
 const res=await f.checkIn();assert.equal(res.status,400);assert.deepEqual(f.writes,[12,13]);assert.deepEqual(f.primary.payload,hotel());
 assert.equal(f.localRow().revision,14);assert.equal(f.db.raw.prepare('SELECT count(*) n FROM accounts').get().n,0);
});
test('a lost primary response is verified by write ID, without a second booking',async()=>{
 const f=fixture(),save=f.bridge.saveOperationalRecordPrimary;
 f.bridge.saveOperationalRecordPrimary=async(...args)=>{await save(...args);throw Error('timeout');};
 const res=await f.checkIn();assert.equal(res.status,200,await res.text());assert.deepEqual(f.writes,[12]);
});
test('D1-only deployments retain atomic check-in without running old cleanup on read',async()=>{
 const f=fixture({enabled:false,revision:8});const before=f.localRow();await f.loadStays();assert.deepEqual(f.localRow(),before);
 const res=await f.checkIn();assert.equal(res.status,200,await res.text());assert.equal(f.localRow().revision,9);
 assert.deepEqual(f.writes,[]);assert.equal(JSON.parse(f.localRow().payload).orders[0].id,'old');
});
test('large backfill pages metadata, skips credentials and newer rows, and guards races',async()=>{
 const db=memoryDb(),insert=db.raw.prepare('INSERT INTO operation_records VALUES(?,?,?,?)');
 for(let i=0;i<18;i++)insert.run('file-'+i,'x'.repeat(520000),1,'staff');
 insert.run('credential:room-test','private',1,'staff');insert.run('internal:stay-transaction','{}',2,'staff');insert.run(key,'{}',1,'staff');
 insert.run('newer','{}',1,'staff');insert.run('changed','{}',3,'staff');
 const remote=[...Array.from({length:1001},(_,i)=>({key:'a'+i,revision:1})),{key:'newer',revision:2},{key:'changed',revision:2}];
 const sent=[],offsets=[];
 const fetch=async(url,init)=>{
  const params=new URL(url).searchParams;
  if(init.method==='POST'){
   assert.match(init.headers.get("prefer"),/ignore-duplicates/);
   const keys=JSON.parse(init.body).map(r=>r.key);sent.push(...keys);
   return Response.json(keys.map(key=>({key})));
  }
  if(init.method==='PATCH'){assert.equal(params.get('revision'),'eq.2');return Response.json([]);}
  const offset=Number(params.get('offset'));offsets.push(offset);
  return Response.json(url.includes('restaurant_bills')?[]:remote.slice(offset,offset+500));
 };
 const bridge=load('lib/supabase-bridge',{'cloudflare:workers':{env:{SUPABASE_SECRET_KEY:'test-only'}}},fetch);
 const result=await bridge.mirrorOperationalSnapshot(db);
 assert.equal(result.operations,18);assert(sent.every(key=>key.startsWith('file-')));assert(offsets.includes(1000));
 assert(db.reads.every(page=>page.bytes<=4000000));assert(db.reads.filter(page=>page.bytes>0).length>=3);
});
test('admin sync advances only an older mirror, exposes no guest data and refuses reverse drift',async()=>{
 const f=fixture();let role='staff',origin=true,calls=0;
 const sync=load('app/api/supabase-sync/route',{
  auth:{authDb:()=>f.db,currentUser:async()=>({role}),sameOrigin:()=>origin},stays:{stayKey:key},
  'supabase-bridge':{...f.bridge,readStayRevisionPrimary:async()=>f.primary.revision,
   supabaseBridgeHealth:async()=>({reachable:true}),backfillMissingAccounts:async()=>({inserted:0,conflicts:0,existing:0}),
   mirrorOperationalSnapshot:async()=>{calls++;return {operations:0,bills:0,schedules:0,transport:false};}}
 });
 assert.equal((await sync.GET()).status,403);assert.equal((await sync.POST(request({}))).status,403);
 role='admin';origin=false;assert.equal((await sync.POST(request({}))).status,403);assert.equal(calls,0);
 origin=true;
 const health=await (await sync.GET()).json();
 assert.deepEqual(health.hotel,{d1:8,primary:12,aligned:false});assert.equal(f.localRow().revision,8);
 const response=await sync.POST(request({}));const summary=await response.json();
 assert.equal(response.status,200);assert.equal(summary.hotel.aligned,true);assert.equal(JSON.stringify(summary).includes('Example'),false);
 assert.deepEqual(JSON.parse(f.localRow().payload),hotel());f.primary.revision=9;
 assert.equal((await sync.POST(request({}))).status,409);assert.equal(calls,1);assert.equal(f.localRow().revision,12);
});
test('a concurrent primary edit survives a local transaction failure',async()=>{
 const f=fixture();f.db.batch=async()=>{f.primary.payload.stays[0].payments.push({id:'concurrent',cents:500});f.primary.revision++;throw Error('failed');};
 const res=await f.checkIn();assert.equal(res.status,400);assert.match((await res.json()).error,/Verify guest access/);
 assert.equal(f.primary.payload.stays[0].payments.at(-1).id,'concurrent');assert.equal(f.localRow().revision,8);
});
test('existing account ID, username and email stay untouched while unrelated accounts are backfilled',async()=>{
 const saved=[],fetch=async(url,init)=>{
  if(init.method!=='POST'){
   const params=new URL(url).searchParams;
   assert.equal(params.get('select'),'id,username,email');
   return Response.json(Number(params.get('offset'))?[]:[{id:'existing',username:'Taken',email:'owner@example.invalid'}]);
  }
  assert.match(init.headers.get('prefer'),/ignore-duplicates/);
  const batch=JSON.parse(init.body);
  assert(!batch.some(row=>['existing','user-collision','email-collision'].includes(row.id)));
  if(batch.some(row=>row.id==='race'))return Response.json({code:'23505',message:'duplicate'},{status:409});
  saved.push(...batch.map(row=>row.id));return new Response(null,{status:201});
 };
 const api=load('lib/supabase-bridge',{'cloudflare:workers':{env:{SUPABASE_SECRET_KEY:'test-only'}}},fetch);
 const row=id=>({id,username:id,name:'Sample',role:'guest',active:1});
 const result=await api.backfillMissingAccounts([row('existing'),{...row('user-collision'),username:'taken'},
  {...row('email-collision'),email:'Owner@example.invalid'},row('new'),row('race'),row('other')]);
 assert.deepEqual(saved,['new','other']);assert.deepEqual(result,{inserted:2,existing:1,conflicts:3});
});
test('a non-conflict response from the account store still fails synchronization',async()=>{
 const api=load('lib/supabase-bridge',{'cloudflare:workers':{env:{SUPABASE_SECRET_KEY:'test-only'}}},
  async(url,init)=>init.method==='POST'?Response.json({code:'42501',message:'permission denied'},{status:403}):Response.json([]));
 await assert.rejects(api.backfillMissingAccounts([{id:'id',name:'Example',username:'example',role:'guest'}]),/permission denied/);
});
