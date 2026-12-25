import {authDb,hashPassword,verifyPassword} from './auth';
import {credentialStatement,mirrorCredentialRecord} from './credential-store';
import {stayKey} from './stays';
import {prepareExtraVesselTrips} from './excursion-extra-vessels';
import {preserveAccountHistoryStatement} from './account-history';
import {deactivateSupabaseAccount,deleteOperationalRecordPrimary,mirrorHotelState,mirrorLegacyAccount,mirrorOperationalRecord,readOperationalRecordPrimary,saveOperationalRecordPrimary,supabaseBridgeConfigured} from './supabase-bridge';
export async function prepareStayLogin(state:any,s:any){
 const db=authDb(),username=String(s.room);
 const existing=await db.prepare('SELECT id,role,password_hash,salt FROM accounts WHERE username=?').bind(username).first<any>();
 if(existing&&(existing.role!=='guest'||state.stays.some((x:any)=>x.id!==s.id&&x.accountId===existing.id&&x.status==='In House')))throw Error('This room login is already in use. Please review the room assignment.');
 const retire=new Set<string>();if(existing)retire.add(existing.id);
 if(s.accountId&&!state.stays.some((x:any)=>x.id!==s.id&&x.accountId===s.accountId&&x.status==='In House'))retire.add(s.accountId);
 let password='';do{let n;do{n=crypto.getRandomValues(new Uint32Array(1))[0];}while(n>=4294890000);password=String(10000+n%90000);}while(existing&&await verifyPassword(password,existing.salt,existing.password_hash));
 const id='room-'+crypto.randomUUID(),hash=await hashPassword(password);
 if(!s.accountId&&s.legacyFolio!==false)s.legacyFolio=true;s.accountId=id;s.roomLogin=true;s.loginIssuedAt=new Date().toISOString();
 return {id,username,password,hash,name:s.guest,retire:[...retire]};
}
async function copyStayToD1(state:any,revision:number,by:string){
 try{
  await authDb().prepare('INSERT INTO operation_records(key,payload,revision,updated_by) VALUES(?,?,?,?) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload,revision=excluded.revision,updated_by=excluded.updated_by WHERE operation_records.revision<excluded.revision')
   .bind(stayKey,JSON.stringify(state),revision,by).run();
 }catch{console.warn('Stay mirror needs synchronization',{revision});}
}

export async function saveStayAccess(state:any,revision:number,by:string,plan:any=null,revoke:string[]=[],documents:{id:string;payload:string}[]=[],removedDocuments:string[]=[],options:{extraVesselsOnly?:boolean;rosterSchedule?:{key:string;revision:number}}={}){
 const db=authDb();
 // A roster-only change must verify the reviewed departure and never move another booking.
 const extra=options.rosterSchedule
  ?{trips:[],scheduleDays:[],scheduleReads:[options.rosterSchedule],movedBookings:0}
  :await prepareExtraVesselTrips(db,state);
 if(options.extraVesselsOnly&&!extra.movedBookings)return true;
 const primary=supabaseBridgeConfigured();
 const marker=crypto.randomUUID(),primaryState={...state,accessWriteId:marker},next=revision+1;
 const hasSideEffects=!!plan||revoke.length>0||documents.length>0||removedDocuments.length>0||extra.scheduleDays.length>0||extra.scheduleReads.length>0||extra.trips.length>0;
 // The primary validates its own revision. In D1-only installations the token
 // belongs to the local state. Never bind the entire hotel to every statement.
 const guardKey=primary?'internal:stay-transaction':stayKey;
 const guard="EXISTS(SELECT 1 FROM operation_records WHERE key=? AND revision=? AND json_extract(payload,'$.accessWriteId')=?)";
 const args=[guardKey,next,marker];
 // If a referenced timetable row changes while preparing an extra trip, retry
 // instead of moving the booking onto stale operational details.
 const dayGuard=extra.scheduleDays.map(()=>" AND (SELECT COUNT(*) FROM operation_records WHERE key LIKE ?)=?").join('');
 const scheduleGuard=dayGuard+extra.scheduleReads.map(()=>" AND EXISTS(SELECT 1 FROM operation_records WHERE key=? AND revision=?)").join('');
 const scheduleArgs=[...extra.scheduleDays.flatMap(day=>[day.pattern,day.count]),...extra.scheduleReads.flatMap(row=>[row.key,row.revision])];
 const writes:any[]=[];
 if(!primary){
  const payload=JSON.stringify(primaryState);
  writes.push(revision===0
   ?db.prepare('INSERT OR IGNORE INTO operation_records(key,payload,revision,updated_by) SELECT ?,?,1,? WHERE 1'+scheduleGuard).bind(stayKey,payload,by,...scheduleArgs)
   :db.prepare('UPDATE operation_records SET payload=?,revision=revision+1,updated_by=? WHERE key=? AND revision=?'+scheduleGuard).bind(payload,by,stayKey,revision,...scheduleArgs));
 }else if(hasSideEffects){
  // A transaction-local fence joins the timetable, account, history and
  // credential changes without depending on the size or age of the D1 mirror.
  writes.push(db.prepare('INSERT INTO operation_records(key,payload,revision,updated_by) SELECT ?,?,?,? WHERE 1'+scheduleGuard+
   ' ON CONFLICT(key) DO UPDATE SET payload=excluded.payload,revision=excluded.revision,updated_by=excluded.updated_by')
   .bind(guardKey,JSON.stringify({accessWriteId:marker}),next,by,...scheduleArgs));
 }
 // D1 batches are transactional. The same CAS guard covers both records; a
 // failed state save cannot leave a new, empty boat open for guest bookings.
 for(const trip of extra.trips)writes.push(db.prepare('INSERT INTO operation_records(key,payload,revision,updated_by) SELECT ?,?,1,? WHERE '+guard).bind('excursion-schedule:'+trip.date+':'+trip.id,JSON.stringify(trip),by,...args));
 const disabledIds=new Set<string>([...(plan?.retire||[]),...revoke]);
 const actor=disabledIds.size?(await db.prepare('SELECT username FROM accounts WHERE id=?').bind(by).first<any>())?.username||by:by;
 for(const id of disabledIds){
  writes.push(db.prepare("UPDATE accounts SET active=0,username=CASE WHEN ?=1 THEN 'retired-'||id ELSE username END WHERE id=? AND role='guest' AND "+guard).bind(plan?.retire.includes(id)?1:0,id,...args));
  writes.push(db.prepare('DELETE FROM account_sessions WHERE account_id=? AND '+guard).bind(id,...args));
  // Capture both the old persisted links and the new checkout/expiry state.
  // Preparing before batch execution preserves links replaced by a room move.
  writes.push(await preserveAccountHistoryStatement(id,{at:new Date().toISOString(),action:'Account disabled',by:actor,detail:plan?.retire.includes(id)?'Previous room login retired. History retained for Admin only.':'Guest login ended. History retained for Admin only.'},{state,guard:guard+" AND EXISTS(SELECT 1 FROM accounts WHERE id=? AND active=0 AND role='guest')",args:[...args,id]}));
 }
 if(plan){writes.push(db.prepare("INSERT INTO accounts(id,username,name,password_hash,salt,role,permissions,active) SELECT ?,?,?,?,?,'guest','[]',1 WHERE "+guard).bind(plan.id,plan.username,plan.name,plan.hash.hash,plan.hash.salt,...args));writes.push(await credentialStatement(plan.id,plan.hash.hash,plan.password,by));}
 for(const doc of documents)writes.push(db.prepare('INSERT INTO operation_records(key,payload,revision,updated_by) SELECT ?,?,1,? WHERE '+guard).bind('passport:'+doc.id,doc.payload,by,...args));
 for(const id of removedDocuments)writes.push(db.prepare('DELETE FROM operation_records WHERE key=? AND '+guard).bind('passport:'+id,...args));
 let saved=false;
 if(primary){
  const local=await db.prepare('SELECT revision FROM operation_records WHERE key=?').bind(stayKey).first<any>();
  if(Number(local?.revision||0)>revision)return false;
  const before=hasSideEffects?await readOperationalRecordPrimary(stayKey):null;
  if(hasSideEffects&&(!before?.payload||Number(before.revision)!==revision))return false;
  let committed:number;
  try{committed=await saveOperationalRecordPrimary(stayKey,primaryState,revision,by);}
  catch(error){
   if(error instanceof Error&&error.message.includes('CAS_CONFLICT'))return false;
   // A response can be lost after the commit. Only our exact write can proceed.
   const current=await readOperationalRecordPrimary(stayKey);
   if(current?.payload?.accessWriteId!==marker||Number(current.revision)!==next)throw Error('Could not verify the booking save. Refresh before retrying.');
   committed=next;
  }
  if(!committed)return false;
  if(committed!==next)throw Error('Unexpected booking revision. Refresh before retrying.');
  if(hasSideEffects){
   let applied=false;
   try{applied=!!(await db.batch(writes))[0].meta.changes;}
   catch{
    // An ambiguous batch response must not undo a committed room login.
    const receipt=await db.prepare('SELECT payload,revision FROM operation_records WHERE key=?').bind(guardKey).first<any>();
    if(Number(receipt?.revision)>next)throw Error('Booking changed again. Verify guest access before retrying.');
    applied=Number(receipt?.revision)===next&&JSON.parse(receipt.payload).accessWriteId===marker;
   }
   if(!applied){
    // Only compensate the exact revision we just wrote, never a later booking.
    const restored=await saveOperationalRecordPrimary(stayKey,before.payload,next,by);
    if(!restored)throw Error('Booking changed again. Verify guest access before retrying.');
    await copyStayToD1(before.payload,restored,by);
    throw Error('Could not complete the guest access or trip update. Refresh before retrying.');
   }
  }
  await copyStayToD1(primaryState,next,by);
  saved=true;
 }else{
  saved=!!(await db.batch(writes))[0].meta.changes;
 }
 if(saved){
  try{await Promise.all([
    mirrorHotelState(primaryState),
    ...extra.trips.map(trip=>mirrorOperationalRecord('excursion-schedule:'+trip.date+':'+trip.id,trip,1,by)),
    ...documents.map(doc=>mirrorOperationalRecord('passport:'+doc.id,doc.payload,1,by)),
    ...removedDocuments.map(id=>deleteOperationalRecordPrimary('passport:'+id))
  ]);}catch{}
  if(plan){await mirrorLegacyAccount({id:plan.id,username:plan.username,name:plan.name,password_hash:plan.hash.hash,salt:plan.hash.salt,role:'guest',permissions:'[]',active:1});await mirrorCredentialRecord(plan.id);}
  for(const id of disabledIds)await deactivateSupabaseAccount(id);
 }
 return saved;
}

