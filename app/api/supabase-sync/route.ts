import {authDb,currentUser,sameOrigin} from '../../../lib/auth';
import {stayKey} from '../../../lib/stays';
import {mirrorHotelState,backfillMissingAccounts,mirrorOperationalSnapshot,readOperationalRecordPrimary,readStayRevisionPrimary,supabaseBridgeConfigured,supabaseBridgeHealth} from '../../../lib/supabase-bridge';

const headers={'Cache-Control':'no-store'};
async function localRevision(){
  const row=await authDb().prepare('SELECT revision FROM operation_records WHERE key=?').bind(stayKey).first<any>();
  return row?Number(row.revision):null;
}
async function revisions(){
  const [d1,primary]=await Promise.all([localRevision(),readStayRevisionPrimary()]);
  return {d1,primary,aligned:primary!==null&&d1===primary};
}

export async function GET(){
  const user=await currentUser();
  if(user?.role!=='admin')return Response.json({error:'Admin access required'},{status:403,headers});
  const health=await supabaseBridgeHealth();
  const hotel=health.reachable?await revisions().catch(()=>null):null;
  return Response.json({...health,hotel},{headers});
}

export async function POST(request:Request){
  const user=await currentUser();
  if(user?.role!=='admin'||!sameOrigin(request))return Response.json({error:'Admin access required'},{status:403,headers});
  if(!supabaseBridgeConfigured())return Response.json({error:'Supabase secret is not configured on Cloudflare yet.'},{status:503,headers});
  let stage='revisions';
  try{
    const db=authDb(),initial=await revisions();
    // Only a verified primary snapshot can advance the rollback copy. Never
    // seed or overwrite a primary booking record during an admin page load.
    if(!initial.primary||(initial.d1??0)>initial.primary){
      console.warn('Booking revisions need review',initial);
      return Response.json({error:'Booking revisions need administrator review.',hotel:initial},{status:409,headers});
    }
    stage='accounts';
    const accounts=(await db.prepare('SELECT * FROM accounts').all<any>()).results;
    const accountSummary=await backfillMissingAccounts(accounts);
    stage='operations';
    const ops=await mirrorOperationalSnapshot(db);
    stage='hotel';
    const hotel=await readOperationalRecordPrimary(stayKey);
    const state=typeof hotel?.payload==='string'?JSON.parse(hotel.payload):hotel?.payload;
    const revision=Number(hotel?.revision);
    if(!Array.isArray(state?.stays)||!Array.isArray(state?.rooms)||!Number.isSafeInteger(revision)||revision<initial.primary)throw Error('Invalid primary snapshot');
    if(revision!==(initial.d1??0)){
      stage='rollback-copy';
      await db.prepare('INSERT INTO operation_records(key,payload,revision,updated_by) VALUES(?,?,?,?) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload,revision=excluded.revision,updated_by=excluded.updated_by WHERE operation_records.revision<excluded.revision')
        .bind(stayKey,JSON.stringify(state),revision,hotel.updated_by||'system:sync').run();
    }
    stage='hotel-projections';
    await mirrorHotelState(state);
    const status=await revisions();
    console.info('Booking synchronization completed',{...status,accountConflicts:accountSummary.conflicts,operations:ops.operations});
    return Response.json({
      ok:true,hotel:status,accounts:accountSummary.inserted,accountSummary,bookings:state.stays.length,rooms:state.rooms.length,
      operations:ops.operations,excursionSchedules:ops.schedules,restaurantBills:ops.bills,transport:ops.transport
    },{headers});
  }catch(error:any){
    const issue={stage,table:error?.syncTable,code:error?.syncCode};
    console.error('Booking synchronization failed',issue);
    return Response.json({error:'Synchronization failed during '+stage+'.',...issue},{status:503,headers});
  }
}
