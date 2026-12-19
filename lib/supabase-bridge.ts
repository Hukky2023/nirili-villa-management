import {env} from 'cloudflare:workers';
import {reconcileRestaurantRoomBills} from './pos-room-billing';

type LegacyAccountRow={
  id:string;
  username:string;
  email?:string|null;
  name:string;
  password_hash?:string;
  salt?:string;
  role:'admin'|'staff'|'guest';
  permissions?:string|string[];
  active?:number|boolean;
};

const projectUrl='https://vjbyrjqibzebpzontxgc.supabase.co';
const publishableFallback='sb_publishable_78tYy6PCg8n0LSQeOvCacw_Y45t--Xk';

function config(){
  const values=env as unknown as Record<string,string|undefined>;
  const nodeEnv=(typeof process!=='undefined'&&process.env?process.env:{}) as Record<string,string|undefined>;
  const readRaw=(...keys:string[])=>{
    for(const key of keys){
      const value=values[key]??nodeEnv[key];
      if(typeof value==='string'&&value.trim())return value;
    }
    return '';
  };
  const normalizeKey=(value:string)=>{
    const trimmed=value.trim().replace(/^["']|["']$/g,'');
    // Supabase sb_* keys contain no whitespace. Remove accidental line breaks,
    // spaces and zero-width characters introduced while copying from a dashboard.
    return trimmed.replace(/[\s\u200B-\u200D\uFEFF]+/g,'');
  };
  const secretRaw=readRaw('SUPABASE_SECRET_KEY');
  const publishableRaw=readRaw('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY','SUPABASE_PUBLISHABLE_KEY');
  return {
    url:readRaw('NEXT_PUBLIC_SUPABASE_URL','SUPABASE_URL').trim()||projectUrl,
    publishable:normalizeKey(publishableRaw)||publishableFallback,
    secret:normalizeKey(secretRaw),
    secretWasNormalized:!!secretRaw&&normalizeKey(secretRaw)!==secretRaw.trim()
  };
}

export function supabaseBridgeConfigured(){return !!config().secret;}

export async function supabaseBridgeHealth(){
  const cfg=config();
  const redact=(value:unknown)=>String(value||'').replace(/sb_(?:secret|publishable)_[A-Za-z0-9_-]+/g,'[redacted]');
  let publicReachable=false,publicError='';
  try{
    await sb('/rest/v1/rooms?select=room_number&limit=1',{headers:{Accept:'application/json'}},'publishable');
    publicReachable=true;
  }catch(error){
    publicError=redact(error instanceof Error?error.message:error);
  }
  if(!cfg.secret)return {
    configured:false,
    reachable:false,
    publicReachable,
    publicError:publicReachable?undefined:publicError,
    projectRef:'vjbyrjqibzebpzontxgc',
    diagnosticVersion:'supabase-health-v2',
    error:'SUPABASE_SECRET_KEY is not available to this deployment.'
  };
  try{
    const rows=await restSelect('rooms','select=room_number&limit=1');
    return {
      configured:true,
      reachable:true,
      publicReachable,
      roomsVisible:Array.isArray(rows)?rows.length:0,
      projectRef:'vjbyrjqibzebpzontxgc',
      diagnosticVersion:'supabase-health-v2'
    };
  }catch(error){
    const message=redact(error instanceof Error?error.message:'Supabase connection failed.');
    return {
      configured:true,
      reachable:false,
      publicReachable,
      publicError:publicReachable?undefined:publicError,
      projectRef:'vjbyrjqibzebpzontxgc',
      diagnosticVersion:'supabase-health-v2',
      error:message
    };
  }
}

function permissions(value:LegacyAccountRow['permissions']){
  if(Array.isArray(value))return value;
  try{return JSON.parse(String(value||'[]'));}catch{return [];}
}

function appRole(role:string):'admin'|'staff'|'guest'{
  return role==='admin'||role==='staff'?role:'guest';
}

function syntheticEmail(username:string){
  const safe=username.trim().toLowerCase().replace(/[^a-z0-9._-]/g,'-').slice(0,64)||'user';
  return safe+'@accounts.nirili.local';
}

async function sb(path:string,init:RequestInit={},kind:'secret'|'publishable'='secret'){
  const cfg=config(),key=kind==='secret'?cfg.secret:cfg.publishable;
  if(!key)throw Error('Supabase bridge is not configured.');
  const headers=new Headers(init.headers||{});
  headers.set('apikey',key);
  if(init.body&&!headers.has('content-type'))headers.set('content-type','application/json');
  const response=await fetch(cfg.url+path,{...init,headers});
  const text=await response.text();
  let body:any=null;try{body=text?JSON.parse(text):null}catch{body=text}
  if(!response.ok){
    const error=Error(body?.msg||body?.message||body?.error_description||body?.error||('Supabase request failed ('+response.status+')'));
    const code=/^(?:[A-Z0-9]{5}|PGRST[0-9]{3})$/.test(body?.code)?body.code:String(response.status);
    throw Object.assign(error,{syncCode:code,syncTable:path.match(/^\/rest\/v1\/([a-z_]+)/)?.[1]});
  }
  return body;
}

async function restSelect(table:string,query:string){
  return await sb('/rest/v1/'+table+'?'+query,{headers:{Accept:'application/json'}},'secret') as any[];
}

async function restUpsert(table:string,rows:any[],onConflict:string){
  if(!rows.length)return [];
  return await sb('/rest/v1/'+table+'?on_conflict='+encodeURIComponent(onConflict),{
    method:'POST',
    headers:{Prefer:'resolution=merge-duplicates,return=minimal'},
    body:JSON.stringify(rows)
  },'secret') as any[];
}

function parseRestaurantOrderPayload(value:any){
  if(value&&typeof value==='object')return value;
  if(typeof value==='string')try{return JSON.parse(value)}catch{}
  return null;
}

function restaurantOrderVersion(order:any){
  const values:any[]=[order?.updatedAt,order?.paidAt,order?.createdAt];
  if(Array.isArray(order?.history))for(const entry of order.history)values.push(entry?.date,entry?.at);
  return values.reduce((latest:number,value:any)=>{
    const time=Date.parse(String(value||''));
    return Number.isFinite(time)&&time>latest?time:latest;
  },0);
}

function mergeRestaurantOrdersIntoHotelState(state:any,orders:any[]){
  if(!state||typeof state!=='object')return state;
  state.posOrders=Array.isArray(state.posOrders)?state.posOrders:[];
  state.stays=Array.isArray(state.stays)?state.stays:[];
  state.deletedPOSOrders=Array.isArray(state.deletedPOSOrders)?state.deletedPOSOrders:[];
  const deleted=new Set(state.deletedPOSOrders.map((order:any)=>String(order?.id||'')).filter(Boolean));
  const indexById=new Map<string,number>();
  state.posOrders.forEach((order:any,index:number)=>{const id=String(order?.id||'');if(id)indexById.set(id,index);});

  for(const raw of orders||[]){
    const incoming=parseRestaurantOrderPayload(raw?.payload??raw);
    const id=String(incoming?.id||raw?.id||'');
    if(!id||deleted.has(id)||!incoming)continue;
    const index=indexById.get(id);
    if(index===undefined){
      state.posOrders.push(incoming);
      indexById.set(id,state.posOrders.length-1);
      continue;
    }
    const current=state.posOrders[index];
    if(restaurantOrderVersion(incoming)>restaurantOrderVersion(current))state.posOrders[index]=incoming;
  }

  reconcileRestaurantRoomBills(state);

  for(const order of state.posOrders){
    const id=String(order?.id||'');
    if(!id||deleted.has(id))continue;
    const stay=state.stays.find((item:any)=>String(item?.id||'')===String(order.stayId||''));
    if(!stay)continue;
    stay.payments=Array.isArray(stay.payments)?stay.payments:[];
    if(['Cash','Card','Bank transfer'].includes(String(order.method||''))&&Number(order.cents)>0&&!stay.payments.some((payment:any)=>payment?.reference===id&&Number(payment?.cents)>0&&!payment?.reversedAt)){
      const payment:any={
        id:'recovered-pos:'+id,
        cents:Number(order.cents),
        method:String(order.method),
        reference:id,
        date:order.paidAt||order.updatedAt||order.createdAt||new Date().toISOString(),
        by:order.updatedBy||order.createdBy||'POS recovery'
      };
      if(['Cash','Card'].includes(String(order.method||''))){
        payment.currency=['MVR','EUR'].includes(String(order.paymentCurrency||''))?order.paymentCurrency:'USD';
        if(payment.currency==='MVR'){payment.exchangeRate=Number(order.exchangeRate)||0;payment.paidMvr=Number(order.paidMvr)||0;}
        if(payment.currency==='EUR'){payment.exchangeRate=Number(order.exchangeRate)||0;payment.paidEur=Number(order.paidEur)||0;}
      }
      stay.payments.push(payment);
    }
  }
  return state;
}

export async function readRestaurantOrdersPrimary(){
  if(!supabaseBridgeConfigured())return [];
  const rows=await restSelect('restaurant_orders','select=id,payload,created_at,synced_at&order=created_at.asc');
  return rows||[];
}

export async function restoreRestaurantOrdersPrimary(state:any){
  if(!state||typeof state!=='object')return state;
  reconcileRestaurantRoomBills(state);
  if(!supabaseBridgeConfigured())return state;
  return mergeRestaurantOrdersIntoHotelState(state,await readRestaurantOrdersPrimary());
}

export async function deleteRestaurantOrderPrimary(id:string){
  if(!supabaseBridgeConfigured()||!id)return false;
  await sb('/rest/v1/restaurant_orders?id=eq.'+encodeURIComponent(id),{
    method:'DELETE',
    headers:{Prefer:'return=minimal'}
  },'secret');
  return true;
}

async function protectHotelStatePayload(key:string,payload:any){
  if(key!=='hotel-stays-v1')return payload;
  try{return await restoreRestaurantOrdersPrimary(payload);}catch{return payload;}
}


export async function mirrorLegacyAccounts(rows:LegacyAccountRow[]){
  if(!supabaseBridgeConfigured()||!Array.isArray(rows)||!rows.length)return 0;
  const now=new Date().toISOString();
  const values=rows.map(row=>({
    id:row.id,
    username:row.username,
    email:row.email||null,
    name:row.name,
    password_hash:row.password_hash||'',
    salt:row.salt||'',
    role:appRole(row.role),
    permissions:permissions(row.permissions),
    active:row.active===undefined?true:!!row.active,
    updated_at:now
  }));
  // Backfill only missing accounts. A stale rollback mirror must not undo a
  // password change, disabled account or permission change on the primary.
  await sb('/rest/v1/legacy_accounts?on_conflict=id',{
    method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=minimal'},body:JSON.stringify(values)
  },'secret');
  return values.length;
}

// Account IDs, usernames and emails can each conflict independently. Never
// remap a login, reactivate it or change a password from the rollback copy.
export async function backfillMissingAccounts(rows:LegacyAccountRow[]){
  const result={inserted:0,existing:0,conflicts:0};
  if(!supabaseBridgeConfigured()||!rows.length)return result;
  const ids=new Set<string>(),names=new Set<string>(),emails=new Set<string>();
  const normalized=(value:unknown)=>String(value??'').trim().toLowerCase();
  let offset=0;
  for(;;){
    const page=await restSelect('legacy_accounts','select=id,username,email&order=id.asc&limit=500&offset='+offset);
    if(!page.length)break;
    for(const account of page){
      ids.add(String(account.id));
      names.add(normalized(account.username));
      if(account.email)emails.add(normalized(account.email));
    }
    offset+=page.length;
  }
  const missing=rows.filter(row=>{
    if(ids.has(row.id)){result.existing++;return false;}
    if(names.has(normalized(row.username))||(row.email&&emails.has(normalized(row.email)))){
      result.conflicts++;return false;
    }
    return true;
  });
  // A login may have been created since the index was read. Isolate only
  // uniqueness violations. Outages and permission errors must remain visible.
  async function insert(batch:LegacyAccountRow[]):Promise<void>{
    if(!batch.length)return;
    try{result.inserted+=await mirrorLegacyAccounts(batch);}
    catch(error:any){
      if(error?.syncCode!=='23505')throw error;
      if(batch.length===1){result.conflicts++;return;}
      const middle=Math.floor(batch.length/2);
      await insert(batch.slice(0,middle));
      await insert(batch.slice(middle));
    }
  }
  await insert(missing);
  return result;
}

type SyncTable='operational_records'|'restaurant_bills';
type SnapshotKey={key:string;revision:number;bytes:number};

// Fetch only metadata until a key actually needs copying. A single unbounded
// read of the D1 operation table can exceed both D1 result and Worker memory limits.
async function primaryRevisions(table:SyncTable){
  const revisions=new Map<string,number>();
  let offset=0;
  for(;;){
    const rows=await restSelect(table,'select=key,revision&order=key.asc&limit=500&offset='+offset);
    if(!rows.length)return revisions;
    for(const row of rows)revisions.set(String(row.key),Number(row.revision));
    offset+=rows.length;
  }
}

export async function mirrorOperationalSnapshot(db:typeof env.DB){
  const counts={operations:0,schedules:0,bills:0,transport:false};
  if(!supabaseBridgeConfigured())return counts;
  const batch=crypto.randomUUID();
  for(const table of ['operational_records','restaurant_bills'] as const){
    const localTable=table==='operational_records'?'operation_records':'restaurant_bills';
    const filter=table==='operational_records'?" WHERE key NOT LIKE 'credential:%' AND key NOT LIKE 'internal:%' AND key<>'hotel-stays-v1'":'';
    const [local,remote]=await Promise.all([
      db.prepare('SELECT key,revision,length(CAST(payload AS BLOB)) AS bytes FROM '+localTable+filter+' ORDER BY key').all<SnapshotKey>(),
      primaryRevisions(table)
    ]);
    const pending=local.results.filter(row=>!remote.has(row.key)||Number(row.revision)>remote.get(row.key)!);
    for(let i=0;i<pending.length;){
      const page:SnapshotKey[]=[];
      let size=0;
      while(i<pending.length&&page.length<40&&(!page.length||size+pending[i].bytes<=4_000_000)){
        size+=Number(pending[i].bytes);page.push(pending[i++]);
      }
      // Recheck local revisions as part of this read. Later changes are left
      // for the next pass rather than mixed into a snapshot already in flight.
      const query='SELECT key,payload,revision,updated_by FROM '+localTable+' WHERE (key,revision) IN (VALUES '+page.map(()=>'(?,?)').join(',')+')';
      const records=(await db.prepare(query).bind(...page.flatMap(row=>[row.key,row.revision])).all<any>()).results;
      const rows=records.map((row:any)=>{
        let payload=row.payload;
        if(typeof payload==='string')try{payload=JSON.parse(payload);}catch{/* encrypted documents are strings */}
        return {key:row.key,payload,revision:Number(row.revision),updated_by:row.updated_by||null,synced_at:new Date().toISOString(),sync_batch_id:batch};
      });
      const missing=rows.filter(row=>!remote.has(row.key));
      const written=new Set<string>();
      if(missing.length){
        const inserted=await sb('/rest/v1/'+table+'?on_conflict=key&select=key',{
          method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=representation'},body:JSON.stringify(missing)
        });
        for(const row of inserted)written.add(row.key);
      }
      for(const row of rows){
        if(!remote.has(row.key))continue;
        const updated=await sb('/rest/v1/'+table+'?select=key&key=eq.'+encodeURIComponent(row.key)+'&revision=eq.'+remote.get(row.key),{
          method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify(row)
        });
        if(updated.length)written.add(row.key);
      }
      if(table==='restaurant_bills')counts.bills+=written.size;
      else{
        counts.operations+=written.size;
        const projections=await mirrorSnapshotDetails(rows.filter(row=>written.has(row.key)),batch);
        counts.schedules+=projections.schedules;
        counts.transport||=projections.transport;
      }
    }
  }
  return counts;
}

async function mirrorSnapshotDetails(opRows:any[],batch:string){
  const now=new Date().toISOString();
  const scheduleRows=opRows.filter((row:any)=>row.key.startsWith('excursion-schedule:')).map((row:any)=>{
    const schedule=row.payload||{};
    return {
      source_key:row.key,
      schedule_id:String(schedule.id||''),
      schedule_date:schedule.date||null,
      departure_time:schedule.time||null,
      end_time:schedule.endTime||null,
      excursion_name:schedule.name||null,
      vessel_id:schedule.vesselId||null,
      capacity:Number.isFinite(Number(schedule.capacity))?Number(schedule.capacity):null,
      status:schedule.status||null,
      payload:schedule,
      synced_at:now,
      sync_batch_id:batch
    };
  });
  await restUpsert('excursion_schedules',scheduleRows,'source_key');

  const transport=opRows.find((row:any)=>row.key==='transport-bookings-v1');
  if(transport)await mirrorTransportState(transport.payload);

  return {schedules:scheduleRows.length,transport:!!transport};
}


async function syncMappedEmployeeMetadata(row:LegacyAccountRow){
  if(!['admin','staff'].includes(row.role))return;
  const mapped=await restSelect('legacy_accounts','id=eq.'+encodeURIComponent(row.id)+'&select=auth_user_id&limit=1');
  const authUserId=mapped[0]?.auth_user_id as string|undefined;
  if(!authUserId)return;
  const p=new Set(permissions(row.permissions));
  await restUpsert('profiles',[{
    id:authUserId,
    username:row.username,
    full_name:row.name,
    email:row.email||syntheticEmail(row.username),
    role:appRole(row.role),
    active:row.active===undefined?true:!!row.active,
    legacy_account_id:row.id,
    updated_at:new Date().toISOString()
  }],'id');
  if(row.role==='staff')await restUpsert('staff_permissions',[{
    user_id:authUserId,
    guesthouse_reception:p.has('guesthouse_reception'),
    excursions_manager:p.has('excursions_manager'),
    waiter_pos:p.has('waiter_pos'),
    restaurant_pos:p.has('restaurant_pos'),
    kitchen_pos:p.has('kitchen_pos'),
    edit_bills:p.has('edit_bills'),
    edit_excursions:p.has('edit_excursions'),
    edit_transfers:p.has('edit_transfers'),
    buggy_driver:p.has('buggy_driver'),
    crew_location:p.has('crew_location'),
    updated_at:new Date().toISOString()
  }],'user_id');
}

export async function mirrorLegacyAccount(row:LegacyAccountRow){
  if(!supabaseBridgeConfigured())return false;
  if(row.role==='guest'&&row.id.startsWith('room-')&&row.active!==0&&row.active!==false&&/^\d{3,10}$/.test(row.username)){
    const conflicts=await restSelect('legacy_accounts','username=eq.'+encodeURIComponent(row.username)+'&id=neq.'+encodeURIComponent(row.id)+'&select=id,role');
    if(conflicts.length){
      const state=(await readOperationalRecordPrimary('hotel-stays-v1'))?.payload;
      const stays=state?.stays||[];
      if(!stays.some((s:any)=>s.accountId===row.id&&String(s.room)===row.username&&s.status==='In House'))throw Error('Room account is not linked to a checked-in stay.');
      for(const previous of conflicts){
        if(previous.role!=='guest'||!previous.id.startsWith('room-')||stays.some((s:any)=>s.accountId===previous.id&&s.status==='In House'))throw Error('Room login is still in use.');
        await deactivateSupabaseAccount(previous.id);
        await deleteLegacySessionsForAccount(previous.id);
        await sb('/rest/v1/legacy_accounts?id=eq.'+encodeURIComponent(previous.id)+'&username=eq.'+encodeURIComponent(row.username),{
          method:'PATCH',headers:{Prefer:'return=minimal'},
          body:JSON.stringify({username:'retired-'+previous.id,active:false,updated_at:new Date().toISOString()})
        },'secret');
      }
    }
  }
  const legacy={
    id:row.id,
    username:row.username,
    email:row.email||null,
    name:row.name,
    password_hash:row.password_hash||'',
    salt:row.salt||'',
    role:appRole(row.role),
    permissions:permissions(row.permissions),
    active:row.active===undefined?true:!!row.active,
    updated_at:new Date().toISOString()
  };
  await restUpsert('legacy_accounts',[legacy],'id');
  try{await syncMappedEmployeeMetadata(row);}catch{}
  return true;
}







export async function updatePublicBookingRequestStatus(id:string,status:string,extra:any={}){
  if(!supabaseBridgeConfigured())return false;
  await sb('/rest/v1/public_booking_requests?id=eq.'+encodeURIComponent(id),{
    method:'PATCH',
    headers:{Prefer:'return=minimal'},
    body:JSON.stringify({
      status,
      updated_at:new Date().toISOString(),
      payload:{...extra,status}
    })
  },'secret');
  return true;
}

export async function submitPublicBookingRequest(request:any){
  if(!supabaseBridgeConfigured())throw Error('Booking service is unavailable.');
  return await sb('/rest/v1/rpc/submit_public_booking_request',{
    method:'POST',
    body:JSON.stringify({p_request:request})
  },'secret');
}

export async function hitSupabaseRateLimit(key:string,max:number){
  if(!supabaseBridgeConfigured())throw Error('Supabase bridge is not configured.');
  const result=await sb('/rest/v1/rpc/hit_rate_limit',{
    method:'POST',
    body:JSON.stringify({p_key:key,p_max:max})
  },'secret');
  return result===true;
}

export async function readLegacySessionAccount(tokenHash:string,nowMs:number){
  if(!supabaseBridgeConfigured())return null;
  const result=await sb('/rest/v1/rpc/get_legacy_session_account',{
    method:'POST',
    body:JSON.stringify({p_token_hash:tokenHash,p_now_ms:nowMs})
  },'secret');
  return result&&typeof result==='object'?result:null;
}

export async function upsertLegacySession(tokenHash:string,accountId:string,expiresAt:number){
  if(!supabaseBridgeConfigured())return false;
  await restUpsert('legacy_sessions',[{
    token_hash:tokenHash,
    account_id:accountId,
    expires_at:expiresAt,
    created_at:new Date().toISOString()
  }],'token_hash');
  return true;
}

export async function deleteLegacySession(tokenHash:string){
  if(!supabaseBridgeConfigured())return false;
  await sb('/rest/v1/legacy_sessions?token_hash=eq.'+encodeURIComponent(tokenHash),{
    method:'DELETE',
    headers:{Prefer:'return=minimal'}
  },'secret');
  return true;
}

export async function deleteLegacySessionsForAccount(accountId:string){
  if(!supabaseBridgeConfigured())return false;
  await sb('/rest/v1/legacy_sessions?account_id=eq.'+encodeURIComponent(accountId),{
    method:'DELETE',
    headers:{Prefer:'return=minimal'}
  },'secret');
  return true;
}

export async function deactivateSupabaseAccount(legacyAccountId:string){
  if(!supabaseBridgeConfigured())return false;
  const rows=await restSelect('legacy_accounts','id=eq.'+encodeURIComponent(legacyAccountId)+'&select=auth_user_id&limit=1');
  const authUserId=rows[0]?.auth_user_id as string|undefined;
  await sb('/rest/v1/legacy_accounts?id=eq.'+encodeURIComponent(legacyAccountId),{
    method:'PATCH',
    headers:{Prefer:'return=minimal'},
    body:JSON.stringify({active:false,updated_at:new Date().toISOString()})
  },'secret');
  if(authUserId)await sb('/rest/v1/profiles?id=eq.'+encodeURIComponent(authUserId),{
    method:'PATCH',
    headers:{Prefer:'return=minimal'},
    body:JSON.stringify({active:false,updated_at:new Date().toISOString()})
  },'secret');
  await sb('/rest/v1/guest_accounts?legacy_account_id=eq.'+encodeURIComponent(legacyAccountId),{
    method:'PATCH',
    headers:{Prefer:'return=minimal'},
    body:JSON.stringify({active:false,valid_until:new Date().toISOString()})
  },'secret');
  return true;
}

export async function updateSupabaseEmployeePassword(legacyAccountId:string,password:string){
  if(!supabaseBridgeConfigured())return {mapped:false,updated:false};
  const rows=await restSelect('legacy_accounts','id=eq.'+encodeURIComponent(legacyAccountId)+'&select=auth_user_id,role&limit=1');
  const row=rows[0];
  const authUserId=row?.auth_user_id as string|undefined;
  if(!authUserId||!['admin','staff'].includes(String(row?.role||'')))return {mapped:false,updated:false};
  await sb('/auth/v1/admin/users/'+encodeURIComponent(authUserId),{
    method:'PUT',
    body:JSON.stringify({password})
  },'secret');
  return {mapped:true,updated:true};
}

export async function ensureSupabaseEmployee(row:LegacyAccountRow,password:string){
  if(!supabaseBridgeConfigured()||!['admin','staff'].includes(row.role))return null;
  await mirrorLegacyAccount(row);
  const existing=await restSelect('legacy_accounts','id=eq.'+encodeURIComponent(row.id)+'&select=auth_user_id,email,username,name,role');
  let authUserId=existing[0]?.auth_user_id as string|undefined;
  const authEmail=(row.email||syntheticEmail(row.username)).toLowerCase();

  if(!authUserId){
    const profile=await restSelect('profiles','email=eq.'+encodeURIComponent(authEmail)+'&select=id&limit=1');
    authUserId=profile[0]?.id;
  }

  if(!authUserId){
    try{
      const created=await sb('/auth/v1/admin/users',{
        method:'POST',
        body:JSON.stringify({
          email:authEmail,
          password,
          email_confirm:true,
          user_metadata:{username:row.username,full_name:row.name}
        })
      },'secret');
      authUserId=created?.id||created?.user?.id;
    }catch(error){
      const profile=await restSelect('profiles','email=eq.'+encodeURIComponent(authEmail)+'&select=id&limit=1');
      authUserId=profile[0]?.id;
      if(!authUserId)throw error;
    }
  }

  if(!authUserId)throw Error('Supabase user migration did not return a user id.');

  // A legacy staff login is authoritative during cutover. If a synthetic-email
  // Auth user already exists with stale guest metadata, repair it and align the
  // password so subsequent logins can use Supabase directly.
  await sb('/auth/v1/admin/users/'+encodeURIComponent(authUserId),{
    method:'PUT',
    body:JSON.stringify({password,user_metadata:{username:row.username,full_name:row.name}})
  },'secret');

  await sb('/rest/v1/legacy_accounts?id=eq.'+encodeURIComponent(row.id),{
    method:'PATCH',
    headers:{Prefer:'return=minimal'},
    body:JSON.stringify({auth_user_id:authUserId,updated_at:new Date().toISOString()})
  },'secret');

  await restUpsert('profiles',[{
    id:authUserId,
    username:row.username,
    full_name:row.name,
    email:authEmail,
    role:appRole(row.role),
    active:row.active===undefined?true:!!row.active,
    legacy_account_id:row.id,
    updated_at:new Date().toISOString()
  }],'id');

  if(row.role==='staff'){
    const p=new Set(permissions(row.permissions));
    await restUpsert('staff_permissions',[{
      user_id:authUserId,
      guesthouse_reception:p.has('guesthouse_reception'),
      excursions_manager:p.has('excursions_manager'),
      waiter_pos:p.has('waiter_pos'),
      restaurant_pos:p.has('restaurant_pos'),
      kitchen_pos:p.has('kitchen_pos'),
      edit_bills:p.has('edit_bills'),
      edit_excursions:p.has('edit_excursions'),
      edit_transfers:p.has('edit_transfers'),
      buggy_driver:p.has('buggy_driver'),
      crew_location:p.has('crew_location'),
      updated_at:new Date().toISOString()
    }],'user_id');
  }
  return authUserId;
}

export async function authenticateSupabaseEmployee(identifier:string,password:string){
  if(!supabaseBridgeConfigured())return null;
  const encoded=encodeURIComponent(identifier.toLowerCase());
  let rows=await restSelect('legacy_accounts','username=eq.'+encoded+'&active=eq.true&select=id,username,email,name,role,permissions,active,auth_user_id,password_hash,salt&limit=1');
  if(!rows.length)rows=await restSelect('legacy_accounts','email=eq.'+encoded+'&active=eq.true&select=id,username,email,name,role,permissions,active,auth_user_id,password_hash,salt&limit=1');
  const row=rows[0];
  if(!row||!['admin','staff'].includes(row.role))return null;
  // Accounts not yet mapped to Auth keep working against the authoritative
  // primary hash. Never consult D1 or overwrite an existing Auth password.
  if(!row.auth_user_id)return await verifyPrimaryPassword(row,password)?{legacyId:String(row.id),account:row}:null;
  const email=(row.email||syntheticEmail(row.username)).toLowerCase();
  try{
    await sb('/auth/v1/token?grant_type=password',{
      method:'POST',
      body:JSON.stringify({email,password})
    },'publishable');
    return {legacyId:String(row.id),account:row};
  }catch{return null;}
}

function roomStatus(value:any){
  const v=String(value||'Available').toLowerCase().replace(/\s+/g,'_');
  return ['available','occupied','cleaning','maintenance'].includes(v)?v:'available';
}
function bookingStatus(value:any){
  const v=String(value||'Confirmed').toLowerCase();
  if(v==='in house')return 'checked_in';
  if(v==='checked out')return 'checked_out';
  if(v==='cancelled')return 'cancelled';
  if(v==='pending')return 'pending';
  return 'confirmed';
}



export async function listSystemNotifications(limit=150){
  if(!supabaseBridgeConfigured())return [];
  const rows=await restSelect('system_notifications','select=id,event_key,event_type,title,detail,created_at,read_at,payload&order=created_at.desc&limit='+Math.max(1,Math.min(200,limit)));
  return rows.map((row:any)=>({
    id:row.event_key||row.id,
    type:row.event_type,
    title:row.title,
    detail:row.detail||'',
    at:row.created_at,
    read:!!row.read_at
  }));
}

export async function saveSystemNotifications(notices:any[]){
  if(!supabaseBridgeConfigured()||!Array.isArray(notices)||!notices.length)return 0;
  const rows=notices.slice(0,100).map((n:any)=>({
    event_key:String(n.id||crypto.randomUUID()).slice(0,250),
    event_type:String(n.type||'change').slice(0,80),
    title:String(n.title||'Notification').slice(0,200),
    detail:String(n.detail||'').slice(0,1000),
    created_at:n.at||new Date().toISOString(),
    read_at:n.read?new Date().toISOString():null,
    payload:n
  }));
  await restUpsert('system_notifications',rows,'event_key');
  return rows.length;
}

export async function markSystemNotificationsRead(eventKeys?:string[]){
  if(!supabaseBridgeConfigured())return false;
  const now=new Date().toISOString();
  const filter=Array.isArray(eventKeys)&&eventKeys.length
    ?'event_key=in.('+eventKeys.map(x=>encodeURIComponent(String(x))).join(',')+')'
    :'read_at=is.null';
  await sb('/rest/v1/system_notifications?'+filter,{
    method:'PATCH',
    headers:{Prefer:'return=minimal'},
    body:JSON.stringify({read_at:now})
  },'secret');
  return true;
}

export async function clearSystemNotifications(){
  if(!supabaseBridgeConfigured())return false;
  await sb('/rest/v1/system_notifications?id=not.is.null',{method:'DELETE',headers:{Prefer:'return=minimal'}},'secret');
  return true;
}





export async function readOperationalRecordsPrimary(prefix:string){
  if(!supabaseBridgeConfigured())return [];
  const rows=await restSelect('operational_records','select=key,payload,revision,updated_by&key=like.'+encodeURIComponent(prefix+'*')+'&order=key.asc');
  return rows||[];
}

export async function readStayRevisionPrimary(){
  const rows=await restSelect('operational_records','select=revision&key=eq.hotel-stays-v1&limit=1');
  return rows[0]?Number(rows[0].revision):null;
}

export async function readOperationalRecordPrimary(key:string){
  if(!supabaseBridgeConfigured())return null;
  const rows=await restSelect('operational_records','select=key,payload,revision,updated_by&key=eq.'+encodeURIComponent(key)+'&limit=1');
  return rows[0]||null;
}

export async function readOperationalRecordsPrimaryByPrefix(prefix:string){
  if(!supabaseBridgeConfigured())return [];
  const rows=await restSelect('operational_records','select=key,payload,revision,updated_by&key=like.'+encodeURIComponent(prefix+'*')+'&order=key.asc');
  return rows||[];
}

export async function readExcursionSchedulesPrimary(date:string){
  if(!supabaseBridgeConfigured())return [];
  const pattern='excursion-schedule:'+date+':*';
  const rows=await restSelect('operational_records','select=key,payload,revision&key=like.'+encodeURIComponent(pattern)+'&order=key.asc');
  return rows.map((row:any)=>({...row.payload,revision:Number(row.revision)||0,__key:row.key}));
}

export async function deleteFutureExcursionSchedulesPrimary(fromDate:string){
  if(!supabaseBridgeConfigured())return 0;
  const rows=await restSelect('operational_records','select=key,payload&key=like.'+encodeURIComponent('excursion-schedule:*')+'&order=key.asc');
  const future=(rows||[]).filter((row:any)=>String(row?.payload?.date||'')>=fromDate&&String(row?.key||'').startsWith('excursion-schedule:'));
  for(const row of future){
    const key=String(row.key||'');
    if(!key)continue;
    await sb('/rest/v1/operational_records?key=eq.'+encodeURIComponent(key),{method:'DELETE',headers:{Prefer:'return=minimal'}},'secret');
    await sb('/rest/v1/excursion_schedules?source_key=eq.'+encodeURIComponent(key),{method:'DELETE',headers:{Prefer:'return=minimal'}},'secret');
  }
  return future.length;
}


export async function saveOperationalPairPrimary(
  keyA:string,payloadA:any,expectedRevisionA:number,
  keyB:string,payloadB:any,expectedRevisionB:number,
  updatedBy:string
){
  if(!supabaseBridgeConfigured())return null;
  const result=await sb('/rest/v1/rpc/save_operational_pair',{
    method:'POST',
    body:JSON.stringify({
      p_key_a:keyA,
      p_payload_a:await protectHotelStatePayload(keyA,payloadA),
      p_expected_revision_a:expectedRevisionA,
      p_key_b:keyB,
      p_payload_b:await protectHotelStatePayload(keyB,payloadB),
      p_expected_revision_b:expectedRevisionB,
      p_updated_by:updatedBy
    })
  },'secret');
  if(!result||typeof result!=='object')return null;
  return {revisionA:Number(result.revisionA)||0,revisionB:Number(result.revisionB)||0};
}

export async function saveOperationalRecordPrimary(key:string,payload:any,expectedRevision:number,updatedBy:string){
  if(!supabaseBridgeConfigured())return 0;
  const result=await sb('/rest/v1/rpc/save_operational_record',{
    method:'POST',
    body:JSON.stringify({
      p_key:key,
      p_payload:await protectHotelStatePayload(key,payload),
      p_expected_revision:expectedRevision,
      p_updated_by:updatedBy
    })
  },'secret');
  return Number(result)||0;
}

export async function readDashboardOperationalSnapshot(today:string){
  if(!supabaseBridgeConfigured())throw Error('Supabase bridge is not configured.');
  const [hotelRows,transportRows,scheduleRows]=await Promise.all([
    restSelect('operational_records','select=key,payload&key=eq.hotel-stays-v1&limit=1'),
    restSelect('operational_records','select=key,payload&key=eq.transport-bookings-v1&limit=1'),
    restSelect('operational_records','select=key,payload&key=like.'+encodeURIComponent('excursion-schedule:'+today+':*')+'&order=key.asc')
  ]);
  return {
    hotel:hotelRows[0]?.payload||null,
    transport:transportRows[0]?.payload||null,
    schedules:scheduleRows.map((row:any)=>row.payload).filter(Boolean)
  };
}


export async function deleteOperationalRecordPrimary(key:string){
  if(!supabaseBridgeConfigured())return false;
  await sb('/rest/v1/operational_records?key=eq.'+encodeURIComponent(key),{
    method:'DELETE',
    headers:{Prefer:'return=minimal'}
  },'secret');
  return true;
}

export async function mirrorOperationalRecord(key:string,payload:any,revision:number=0,updatedBy:string=''){
  if(!supabaseBridgeConfigured())return false;
  const batch=crypto.randomUUID();
  const protectedPayload=await protectHotelStatePayload(key,payload);
  await restUpsert('operational_records',[{
    key,
    payload:protectedPayload,
    revision:Number(revision)||0,
    updated_by:updatedBy||null,
    synced_at:new Date().toISOString(),
    sync_batch_id:batch
  }],'key');
  return true;
}


export async function readRestaurantBillRecord(key:string){
  if(!supabaseBridgeConfigured())return null;
  const rows=await restSelect('restaurant_bills','key=eq.'+encodeURIComponent(key)+'&select=key,payload,revision,updated_by&limit=1');
  return rows[0]||null;
}

export async function saveRestaurantBillPrimary(key:string,payload:any,expectedRevision:number,updatedBy:string){
  if(!supabaseBridgeConfigured())return 0;
  const result=await sb('/rest/v1/rpc/save_restaurant_bill',{
    method:'POST',
    body:JSON.stringify({
      p_key:key,
      p_payload:payload,
      p_expected_revision:expectedRevision,
      p_updated_by:updatedBy
    })
  },'secret');
  return Number(result)||0;
}

export async function mirrorRestaurantBillRecord(key:string,payload:any,revision:number=0,updatedBy:string=''){
  if(!supabaseBridgeConfigured())return false;
  await restUpsert('restaurant_bills',[{
    key,
    payload,
    revision:Number(revision)||0,
    updated_by:updatedBy||null,
    synced_at:new Date().toISOString(),
    sync_batch_id:crypto.randomUUID()
  }],'key');
  return true;
}

export async function mirrorExcursionScheduleRecord(key:string,schedule:any){
  if(!supabaseBridgeConfigured()||!schedule)return false;
  await mirrorOperationalRecord(key,schedule,Number(schedule.revision||0),String(schedule.updatedBy||''));
  await restUpsert('excursion_schedules',[{
    source_key:key,
    schedule_id:String(schedule.id||''),
    schedule_date:schedule.date||null,
    departure_time:schedule.time||null,
    end_time:schedule.endTime||null,
    excursion_name:schedule.name||null,
    vessel_id:schedule.vesselId||null,
    capacity:Number.isFinite(Number(schedule.capacity))?Number(schedule.capacity):null,
    status:schedule.status||null,
    payload:schedule,
    synced_at:new Date().toISOString(),
    sync_batch_id:crypto.randomUUID()
  }],'source_key');
  return true;
}

export async function mirrorTransportState(state:any){
  if(!supabaseBridgeConfigured()||!state)return false;
  const batch=crypto.randomUUID(),now=new Date().toISOString();
  const bookings=(state.bookings||[]).map((b:any)=>({
    id:String(b.id),
    owner_id:b.owner||null,
    stay_id:b.stayId||null,
    room:b.room||null,
    guest:b.guest||b.name||null,
    status:b.status||null,
    payment_status:b.paymentStatus||b.payment||null,
    created_at:b.created||b.createdAt||null,
    payload:b,
    synced_at:now,
    sync_batch_id:batch
  })).filter((x:any)=>x.id);
  await restUpsert('transfer_bookings',bookings,'id');
  const sailings=(state.sailings||[]).map((s:any)=>({
    id:String(s.id),
    boat:s.boat||null,
    from_location:s.from||null,
    to_location:s.to||null,
    depart_time:s.depart||null,
    arrive_time:s.arrive||null,
    capacity:Number.isFinite(Number(s.capacity))?Number(s.capacity):null,
    fare_cents:Number.isFinite(Number(s.fare))?Number(s.fare):null,
    room_fare_cents:Number.isFinite(Number(s.roomFare))?Number(s.roomFare):null,
    active:s.active!==false,
    payload:s,
    synced_at:now,
    sync_batch_id:batch
  })).filter((x:any)=>x.id);
  await restUpsert('transport_sailings',sailings,'id');
  const payments:any[]=[];
  for(const booking of state.bookings||[]){
    for(const p of booking.paymentHistory||[])payments.push({
      id:'transfer:'+String(p.id||crypto.randomUUID()),
      module:'transfer',
      reference_id:String(booking.id||''),
      booking_reference:booking.stayId||null,
      amount_cents:Number(p.cents||0),
      currency:'MVR',
      method:p.method||'Transfer payment',
      status:Number(p.cents||0)>=0?'Paid':'Reversed',
      paid_at:p.date||p.at||null,
      payload:p,
      synced_at:now,
      sync_batch_id:batch
    });
  }
  await restUpsert('payments',payments,'id');
  return true;
}

export async function mirrorHotelState(state:any){
  reconcileRestaurantRoomBills(state);
  if(!supabaseBridgeConfigured())return false;
  const now=new Date().toISOString();
  const rooms=(state.rooms||[]).map((room:any)=>({
    room_number:String(room.number),
    status:roomStatus(room.status),
    max_adults:3,
    max_children:1,
    notes:room.note||null,
    updated_at:now
  }));
  await restUpsert('rooms',rooms,'room_number');

  const bookings=(state.stays||[]).filter((stay:any)=>stay?.id&&stay?.checkIn&&stay?.checkOut).map((stay:any)=>({
    booking_reference:String(stay.id),
    legacy_id:String(stay.id),
    room_number:String(stay.room||''),
    status:bookingStatus(stay.status),
    meal_plan:stay.meal||null,
    check_in:stay.checkIn,
    check_out:stay.checkOut,
    adults:Number(stay.adults??stay.pax??1),
    children:Number(stay.children??0),
    pax:Number(stay.pax??1),
    primary_guest_name:String(stay.guest||'Guest'),
    primary_guest_phone:stay.whatsapp||stay.guests?.[0]?.phone||null,
    source:stay.source||null,
    rate_cents:Number(stay.rateCents||0),
    total_cents:Number(stay.base||0),
    legacy_payload:stay,
    legacy_synced_at:now,
    updated_at:now
  }));
  await restUpsert('bookings',bookings,'booking_reference');

  const guests:any[]=[];
  for(const stay of state.stays||[]){
    const list=Array.isArray(stay.guests)&&stay.guests.length?stay.guests:[{name:stay.guest,phone:stay.whatsapp||null,kind:'adult'}];
    list.forEach((guest:any,index:number)=>guests.push({
      legacy_key:String(stay.id)+':'+index,
      booking_reference:String(stay.id),
      full_name:String(guest.name||stay.guest||'Guest'),
      phone:guest.phone||null,
      kind:guest.kind||'adult',
      legacy_passport_id:guest.passportId||null,
      is_primary:index===0,
      legacy_payload:guest
    }));
  }
  await restUpsert('guests',guests,'legacy_key');

  const guestAccounts=(state.stays||[])
    .filter((stay:any)=>stay?.accountId&&stay?.id)
    .map((stay:any)=>({
      legacy_account_id:String(stay.accountId),
      booking_reference:String(stay.id),
      room_number:String(stay.room||''),
      active:stay.status==='In House'||stay.status==='Confirmed',
      valid_from:stay.loginIssuedAt||stay.checkedInAt||null,
      valid_until:stay.checkedOutAt||null
    }));
  await restUpsert('guest_accounts',guestAccounts,'legacy_account_id');

  const batch=crypto.randomUUID();
  const restaurantOrders=(state.posOrders||[]).map((o:any)=>({
    id:String(o.id),
    stay_id:o.stayId||null,
    room:o.room||null,
    customer:o.customer||null,
    table_number:o.table||null,
    status:o.kitchen||o.status||null,
    payment_method:o.method||null,
    total_cents:Number(o.cents||0),
    created_at:o.createdAt||null,
    payload:o,
    synced_at:now,
    sync_batch_id:batch
  })).filter((x:any)=>x.id);
  await restUpsert('restaurant_orders',restaurantOrders,'id');

  const excursionBookings=(state.orders||[]).filter((o:any)=>o.kind==='excursion').map((o:any)=>({
    id:String(o.id),
    stay_id:o.stayId||null,
    room:o.room||null,
    guest:o.guest||null,
    excursion_name:o.name||null,
    booking_date:o.date||o.schedule?.date||null,
    booking_time:o.time||o.schedule?.time||null,
    status:o.status||null,
    payment_status:o.paymentStatus||null,
    total_cents:Number(o.cents||0),
    schedule_id:o.scheduleId||null,
    payload:o,
    synced_at:now,
    sync_batch_id:batch
  })).filter((x:any)=>x.id);
  await restUpsert('excursion_bookings',excursionBookings,'id');

  const payments:any[]=[];
  for(const stay of state.stays||[]){
    for(const p of stay.payments||[])payments.push({
      id:'hotel:'+String(p.id||crypto.randomUUID()),
      module:'hotel',
      reference_id:String(stay.id||''),
      booking_reference:String(stay.id||''),
      amount_cents:Number(p.cents||0),
      currency:'USD',
      method:p.method||null,
      status:Number(p.cents||0)>=0?'Paid':'Reversed',
      paid_at:p.date||p.at||null,
      payload:p,
      synced_at:now,
      sync_batch_id:batch
    });
  }
  for(const order of state.posOrders||[]){
    if(['Cash','Card','Bank transfer'].includes(String(order.method||'')))payments.push({
      id:'restaurant:'+String(order.id),
      module:'restaurant',
      reference_id:String(order.id),
      booking_reference:order.stayId||null,
      amount_cents:Number(order.cents||0),
      currency:order.currency||'USD',
      method:order.method||null,
      status:'Paid',
      paid_at:order.paidAt||order.updatedAt||order.createdAt||null,
      payload:order,
      synced_at:now,
      sync_batch_id:batch
    });
  }
  for(const order of state.orders||[]){
    if(order.kind!=='excursion')continue;
    for(const p of order.excursionPayments||[])payments.push({
      id:'excursion:'+String(p.id||crypto.randomUUID()),
      module:'excursion',
      reference_id:String(order.id),
      booking_reference:order.stayId||null,
      amount_cents:Number(p.cents||0),
      currency:'USD',
      method:p.method||null,
      status:Number(p.cents||0)>=0?'Paid':'Reversed',
      paid_at:p.at||p.date||null,
      payload:p,
      synced_at:now,
      sync_batch_id:batch
    });
  }
  await restUpsert('payments',payments,'id');

  return true;
}


export async function verifyPrimaryPassword(row:any,password:string){
 if(!row?.active||!row.salt||!row.password_hash)return false;
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);
 const bits=await crypto.subtle.deriveBits({name:'PBKDF2',salt:new TextEncoder().encode(row.salt),iterations:100000,hash:'SHA-256'},key,256);
 const hash=Array.from(new Uint8Array(bits),x=>x.toString(16).padStart(2,'0')).join('');
 let mismatch=hash.length^row.password_hash.length;
 for(let i=0;i<hash.length;i++)mismatch|=hash.charCodeAt(i)^(row.password_hash.charCodeAt(i)||0);
 return mismatch===0;
}
export async function primaryGuestAccount(username:string){
 const state=(await readOperationalRecordPrimary('hotel-stays-v1'))?.payload;
 const stays=(state?.stays||[]).filter((s:any)=>String(s.room)===username&&s.status==='In House');
 if(stays.length!==1||!String(stays[0].accountId||'').startsWith('room-'))return null;
 const id=stays[0].accountId;
 const rows=await restSelect('legacy_accounts','id=eq.'+encodeURIComponent(id)+'&username=eq.'+encodeURIComponent(username)+'&role=eq.guest&active=eq.true&select=*&limit=1');
 if(rows[0])return rows[0];
 // Repair an interrupted check-in sync only for the account linked by the
 // primary checked-in stay. Never fall back to an old account for this room.
 const local=await env.DB.prepare("SELECT * FROM accounts WHERE id=? AND username=? AND role='guest' AND active=1").bind(id,username).first<LegacyAccountRow>();
 if(!local)return null;
 await mirrorLegacyAccount(local);
 const repaired=await restSelect('legacy_accounts','id=eq.'+encodeURIComponent(id)+'&username=eq.'+encodeURIComponent(username)+'&role=eq.guest&active=eq.true&select=*&limit=1');
 if(!repaired[0])throw Error('Guest account synchronization is incomplete.');
 return repaired[0];
}
