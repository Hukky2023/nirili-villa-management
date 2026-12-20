import {checkedPartnerAges} from './partner-excursion-guests';
import {agentOrders,partnerEditAllowed,netPriceCents,text,type Agent} from './excursion-agents';
import {islandToday,validDate} from './guest-catalog';
import {excursionPriceCents} from './excursion-children';
import {authDb} from './auth';
import {readExcursionSchedulesPrimary} from './supabase-bridge';
import {isManualExcursionSchedule} from './manual-excursion-schedule';
import {scheduleCanServeRequest} from './excursion-operations';
import {buildExcursionManifest} from './excursion-manifest';
import {excursionResources} from './excursion-workflow';

export async function editPartnerExcursion(state:any,agent:Agent,ref:string,body:any){
 const order=agentOrders(state,agent.id).find(o=>o.id===ref);
 if(!order)throw Error('Booking not found.');
 if(!partnerEditAllowed(order))throw Error('This booking cannot be edited online. Contact Nirili Tours.');
 const date=String(body.date||''),names=Array.isArray(body.guestNames)?body.guestNames.map((n:any)=>text(n,100)):[],categories=Array.isArray(body.guestCategories)?body.guestCategories:[],feet=Array.isArray(body.footSizes)?body.footSizes:[];
 if(!validDate(date)||date<islandToday()||!names.length||names.length>20||names.some((n:string)=>!n)||categories.length!==names.length||categories.some((c:any)=>!['adult','child','infant'].includes(c))||feet.some((f:any)=>f!==null&&f!==''&&(!Number.isInteger(Number(f))||Number(f)<15||Number(f)>50)))throw Error('Check date, guest names, age categories and optional foot sizes.');
 const email=text(body.email,254),phone=String(body.phone||'').replace(/[\s()-]/g,''),pickup=text(body.pickup,150);
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||(phone&&!/^\+[1-9]\d{7,14}$/.test(phone))||!pickup)throw Error('Enter valid contact and pickup details.');
 const guestAges=checkedPartnerAges(body.guestAges===undefined?order.guestAges:body.guestAges,categories,phone);
 const quantity=names.length,adults=categories.filter((x:any)=>x==='adult').length,children=categories.filter((x:any)=>x==='child').length,infants=quantity-adults-children;
 const mixChanged=quantity!==Number(order.quantity)||adults!==Number(order.adults??order.quantity)||children!==Number(order.children||0)||infants!==Number(order.infants||0);
 if(order.packageGroupId&&mixChanged)throw Error('Contact Nirili to change passenger counts for a package.');
 if(order.privateBoatRequested&&mixChanged)throw Error('Contact Nirili to change private boat passenger counts.');
 if(order.separateVessel&&(mixChanged||date!==order.date))throw Error('Contact Nirili to change this extra-vessel assignment.');
 const changedDate=date!==order.date,wasConfirmed=order.approvalStatus==='Approved';
 if(mixChanged&&wasConfirmed&&!changedDate){
  let schedules=await readExcursionSchedulesPrimary(date);
  if(!schedules.length){const rows=await authDb().prepare('SELECT payload FROM operation_records WHERE key LIKE ?').bind('excursion-schedule:'+date+':%').all<any>();schedules=(rows.results||[]).map((r:any)=>JSON.parse(r.payload));}
  const target=schedules.find((s:any)=>s.id===order.scheduleId&&s.date===date);
  if(!target||target.status!=='Open'||!isManualExcursionSchedule(target)||!scheduleCanServeRequest(order.scheduleName||order.name,target.name))throw Error('Current trip is not available for passenger changes.');
  const manifest=buildExcursionManifest(target,schedules,{...state,orders:state.orders.filter((o:any)=>o.id!==order.id)},excursionResources(state),()=>false);
  if(quantity>manifest.totals.capacity-manifest.totals.boatPax)throw Error('Not enough seats on the current trip.');
 }
 if(mixChanged){
  if(!Number.isFinite(Number(order.unitPriceCents))||Number(order.unitPriceCents)<=0)throw Error('Contact Nirili to change the passenger count for this booking.');
  const publicCents=excursionPriceCents(Number(order.unitPriceCents),order.pricingUnit==='couple'?'couple':'guest',{adults,children,infants,total:quantity})+Number(order.privateBoatSurchargeCents||0);
  order.publicQuotedCents=publicCents;order.quotedCents=netPriceCents(publicCents,order.agentDiscountPercent??agent.discountPercent);
  order.cents=wasConfirmed&&!changedDate?order.quotedCents:0;
 }
 const previous={date:order.date,quantity:order.quantity,scheduleId:order.scheduleId||'',at:new Date().toISOString(),by:agent.id};
 order.guest=order.leadGuestName?agent.name+' - '+names[0]:names[0];if(order.leadGuestName)order.leadGuestName=names[0];
 Object.assign(order,{date,quantity,adults,children,infants,guestNames:names,guestCategories:categories,...(guestAges?{guestAges}:{}),footSizes:names.map((_:any,i:number)=>feet[i]==null||feet[i]===''?null:Number(feet[i])),email,phone,hotel:pickup,pickupLocation:pickup,externalRoom:text(body.room,50),notes:text(body.notes,1000),guestNotified:false,agentEditedAt:previous.at,agentEditHistory:[...(order.agentEditHistory||[]),previous]});
 order.excursionGuestRoster=names.map((name:string,i:number)=>({id:order.id+':'+(i+1),slot:i+1,name,ageCategory:categories[i],boarded:false,boardedAt:''}));
 if(changedDate){
  Object.assign(order,{time:'',endTime:'',returnTime:'',status:'Awaiting scheduling',approvalStatus:'Pending',unscheduledRequest:true,seatRequest:false,autoConfirmed:false,adminScheduled:false,cents:0});
  for(const k of ['scheduleId','schedule','vesselId','crewIds','guideIds','preferredTime','preferredEndTime','preferredScheduleId','matchedScheduleName','attendanceReviewedAt','attendanceReviewedBy'])delete order[k];
 }
 return order;
}
