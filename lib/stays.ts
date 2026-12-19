import {recoverStayPackages} from './stay-package';
import {roomNumbers,roomDetails,updateRoomInventory} from './rooms';
import {paidBillStatus} from './bill-payment';
import {excursionFolioBill} from './excursion-billing';
import {authDb} from './auth';
import {readBill} from './restaurant-server';
import {total} from './restaurant';
import {reconcileRestaurantRoomBills} from './pos-room-billing';
import {readOperationalRecordPrimary,readOperationalRecordsPrimaryByPrefix,supabaseBridgeConfigured} from './supabase-bridge';
import {transferBillItems,transferBillStatus} from './transfer-billing';
export const stayKey='hotel-stays-v1';
export const money=(n:number)=>'$'+(n/100).toFixed(2);
export function seedStays(){return {rooms:roomNumbers.map((number,i)=>({number,...roomDetails,status:i===5?'Cleaning':i===9?'Maintenance':i<4?'Occupied':'Available',note:''})),stays:['Qiao Mingzhi','Liu Yutong','Marco Rossi','Victoria Chen'].map((guest,i)=>({id:'NV-'+(1260+i),guest,room:String(101+i),billRoom:String(101+i),checkIn:'2026-09-'+(12+i),checkOut:'2026-09-'+(15+i),meal:i===2?'Full Board':i===3?'Half Board':'Bed & Breakfast',source:'Direct',pax:2,status:'In House',base:[18000,24000,40000,32000][i],initialPaid:[18000,10000,40000,0][i],extensions:[] as any[],payments:[] as any[],history:[] as any[]}))};}
function billableOrder(o:any,s:any){return o.stayId===s.id&&o.status!=='Cancelled'&&o.approvalStatus!=='Pending'&&o.approvalStatus!=='Declined';}
// Stay and excursion writes share a revision. Read the payload and its revision
// together, from the database which will validate the next write. In particular,
// a failed primary read is not permission to save the rollback copy.
export async function loadStays(menu:any[]=[]){
 const primary=supabaseBridgeConfigured();
 const row=primary
  ?await readOperationalRecordPrimary(stayKey)
  :await authDb().prepare('SELECT payload,revision FROM operation_records WHERE key=?').bind(stayKey).first<any>();
 if(primary&&!row)throw Error('Booking data is unavailable. Contact the administrator before saving.');
 const state=row?(typeof row.payload==='string'?JSON.parse(row.payload):row.payload):seedStays();
 const revision=Number(row?.revision??0);
 if(!Array.isArray(state?.stays)||!Number.isSafeInteger(revision)||revision<0)throw Error('Invalid booking snapshot.');
 state.requests??=[];state.orders??=[];state.posOrders??=[];state.rooms??=[];state.bookingClosures??=[];
 recoverStayPackages(state,menu);
 reconcileRestaurantRoomBills(state);
 updateRoomInventory(state);
 return {state,revision};
}
function usesDemoLegacyFolio(s:any){return ['NV-1260','NV-1261','NV-1262','NV-1263'].includes(String(s?.id||''))&&['101','102','103','104'].includes(String(s?.billRoom||''));}
async function folioOverrides(room:string){
 const p='folio:'+room+':';
 const [d1,primary]=await Promise.all([
  authDb().prepare('SELECT key,payload,revision FROM operation_records WHERE key LIKE ?').bind(p+'%').all<any>(),
  typeof readOperationalRecordsPrimaryByPrefix==='function'?readOperationalRecordsPrimaryByPrefix(p).catch(()=>[]):Promise.resolve([])
 ]);
 const byKey=new Map<string,any>();
 for(const row of d1.results||[])byKey.set(String(row.key),{revision:Number(row.revision)||0,payload:typeof row.payload==='string'?JSON.parse(row.payload):row.payload});
 for(const row of primary||[]){const key=String(row.key),current=byKey.get(key);if(!current||Number(row.revision||0)>=Number(current.revision||0))byKey.set(key,{revision:Number(row.revision)||0,payload:row.payload});}
 return [...byKey.values()].map(row=>row.payload).filter(Boolean);
}
export async function folioFor(s:any,orders?:any[],readOverrides=folioOverrides){if(!usesDemoLegacyFolio(s)){const all=orders??(await loadStays()).state.orders;let bills=[...(s.posBills||[]),{department:'Accommodation',id:s.id,items:[[(s.packageId?'Package · '+s.packageName+' · '+s.meal+(s.packageIncludeTransfer?' · Transfer included':'')+' · Excursions included':s.meal)+' · '+s.checkIn+' to '+s.checkOut,1,s.base/100,0]],status:'Posted',totalCents:s.base},...all.filter((o:any)=>billableOrder(o,s)).map((o:any)=>o.kind==='excursion'?excursionFolioBill(o):(o.kind==='food'?{department:'Restaurant',id:o.id,items:[[o.name,o.quantity,o.cents/100,0]],status:o.status,totalCents:o.cents}:{department:'Transfer',id:o.id,items:transferBillItems(o),status:transferBillStatus(o),totalCents:Number(o.cents)||0})),...s.extensions.map((e:any)=>({department:'Accommodation',id:e.id,items:[['Stay extension · '+e.from+' to '+e.to,e.nights,e.cents/100,0]],status:'Posted',totalCents:e.cents}))];
const sourceExcursionIds=new Set(all.filter((o:any)=>o.kind==='excursion'&&o.stayId===s.id).map((o:any)=>String(o.id)));
const overrides=(await readOverrides(String(s.billRoom||s.room))).filter((o:any)=>!(o?.department==='Excursions'&&sourceExcursionIds.has(String(o?.id||''))));
const overrideKey=(b:any)=>String(b.department)+':'+String(b.id);
const byKey=new Map(overrides.map((b:any)=>[overrideKey(b),b]));
bills=bills.map((b:any)=>{const o:any=byKey.get(overrideKey(b));if(!o)return b;byKey.delete(overrideKey(b));return {...b,...o,totalCents:o.status==='Cancelled'?0:Math.round(Number(o.total||0)*100)};});
for(const o of byKey.values() as any){bills.push({...o,totalCents:o.status==='Cancelled'?0:Math.round(Number(o.total||0)*100)});}
const visibleBills=bills.filter((b:any)=>!b.deleted),totalCents=visibleBills.filter((b:any)=>b.status!=='Cancelled').reduce((n:number,b:any)=>n+Number(b.totalCents||0),0),recordedPaidCents=s.initialPaid+s.payments.reduce((n:number,p:any)=>n+p.cents,0),directPaidCents=s.markedUnpaid?0:visibleBills.filter((b:any)=>b.status==='Paid'&&b.status!=='Cancelled').reduce((n:number,b:any)=>{const covered=s.paidBills?.[String(b.department)+':'+String(b.id)];return n+(Number.isInteger(covered)&&covered===Number(b.totalCents||0)?0:Number(b.totalCents||0));},0),paidCents=recordedPaidCents+directPaidCents;return {bills:visibleBills.map((b:any)=>paidBillStatus(s,b)),totalCents,paidCents,balanceCents:totalCents-paidCents};}const guestOrders=orders??(await loadStays()).state.orders;
const sourceExcursionIds=new Set(guestOrders.filter((o:any)=>o.kind==='excursion'&&o.stayId===s.id).map((o:any)=>String(o.id)));
const overrides=(await readOverrides(String(s.billRoom))).filter((o:any)=>!(o?.department==='Excursions'&&sourceExcursionIds.has(String(o?.id||''))));
const bill=(department:string,id:string,items:any[])=>overrides.find((x:any)=>x.department===department&&x.id===id)||{department,id,items,status:'Posted'};
const bills=[bill('Accommodation',s.id,[[(s.packageId?'Package · '+s.packageName+' · '+s.meal+(s.packageIncludeTransfer?' · Transfer included':'')+' · Excursions included':s.meal)+' · '+s.checkIn+' to '+s.checkOut,1,s.base/100,0]]),...await Promise.all(['RES-1048','RES-1061'].map(async id=>({...await readBill(s.billRoom,id),department:'Restaurant'}))),bill('Transfer','TRF-0784',[['Airport → Dhiffushi shared speedboat',2,70,0]]),bill('Excursions','EXC-0921',[['Turtle Snorkeling',2,50,0]]),bill('Excursions','EXC-0934',[['Coral Garden + Sandbank',2,60,0]])].map((b:any)=>({...b,totalCents:b.status==='Cancelled'?0:Math.round(total({...b,items:b.items.map((i:any)=>[i[0],i[1],i[2],i[3]||0])})*100)}));
bills.push(...(s.posBills||[]));
bills.push(...guestOrders.filter((o:any)=>billableOrder(o,s)).map((o:any)=>o.kind==='excursion'?excursionFolioBill(o):(o.kind==='food'?{department:'Restaurant',id:o.id,items:[[o.name,o.quantity,o.cents/100,0]],status:o.status,totalCents:o.cents}:{department:'Transfer',id:o.id,items:transferBillItems(o),status:transferBillStatus(o),totalCents:Number(o.cents)||0})));
for(const e of s.extensions)bills.push({department:'Accommodation',id:e.id,items:[['Stay extension · '+e.from+' to '+e.to,e.nights,e.cents/100,0]],status:'Posted',totalCents:e.cents});
const visibleBills=bills.filter((b:any)=>!b.deleted),totalCents=visibleBills.filter((b:any)=>b.status!=='Cancelled').reduce((n:number,b:any)=>n+Number(b.totalCents||0),0),recordedPaidCents=s.initialPaid+s.payments.reduce((n:number,p:any)=>n+p.cents,0),directPaidCents=s.markedUnpaid?0:visibleBills.filter((b:any)=>b.status==='Paid'&&b.status!=='Cancelled').reduce((n:number,b:any)=>{const covered=s.paidBills?.[String(b.department)+':'+String(b.id)];return n+(Number.isInteger(covered)&&covered===Number(b.totalCents||0)?0:Number(b.totalCents||0));},0),paidCents=recordedPaidCents+directPaidCents;return {bills:visibleBills.map((b:any)=>paidBillStatus(s,b)),totalCents,paidCents,balanceCents:totalCents-paidCents};}
export async function projectStayFolios(stays:any[],orders:any[]){
 const reads=new Map<string,ReturnType<typeof folioOverrides>>();
 const readOverrides=(room:string)=>{let pending=reads.get(room);if(!pending){pending=folioOverrides(room);reads.set(room,pending);}return pending;};
 return Promise.all(stays.map(async(s:any)=>({...s,folio:await folioFor(s,orders,readOverrides)})));
}
export async function stayView(){const {state,revision}=await loadStays();return {...state,revision,stays:await projectStayFolios(state.stays,state.orders)};}

