import {checkedPartnerAges} from './partner-excursion-guests';
import {checkedGuestDiscount} from './guest-excursion-price';
import {checkedPackageDates,packageSelection,type PackageDates} from './special-package-booking';
import {digest,limit,sameOrigin} from './auth';
import {readRecord,saveRecord} from './operation-records';
import {loadPartner,can} from './partners';
import {asAgent,AGENT_SOURCE,agentFromRequest,netPriceCents,text} from './excursion-agents';
import {createExcursionBooking,excursionBookingOptions} from './excursion-booking';
import {islandToday,validDate} from './guest-catalog';

type Trip={id:string;name:string;date:string;packageDates?:PackageDates;scheduleId?:string;needsFootSizes:boolean};
type Invite={agentId:string;trips:Trip[];pickup:string;discount:number;expires:number;results?:{id:string;status:string}[];complete?:boolean;lockUntil?:number;submissionHash?:string};
const headers={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'};
const json=(data:any,status=200)=>Response.json(data,{status,headers});
const prefix='agent-guest-invite:';
const validToken=(token:string)=>/^[a-f0-9]{64}$/.test(token);
const randomToken=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
async function getInvite(token:string){
 if(!validToken(token))throw Error('Invalid booking link.');
 const key=prefix+await digest(token),row=await readRecord<Invite>(key);
 if(!row||row.value.expires<Date.now())throw Error('This booking link has expired. Ask your agent for a new link.');
 const partner=(await loadPartner(row.value.agentId))?.partner;
 if(!partner||!can(partner,'excursions'))throw Error('This booking link is no longer available.');
 return {key,row,invite:row.value,agent:asAgent(partner)};
}
export async function createGuestInvite(r:Request,body:any){
 const agent=await agentFromRequest(r);
 if(!agent)return json({error:'Please sign in.'},401);
 if(!await limit('agent-invite:'+agent.id,60,3600000))return json({error:'Too many links. Try again later.'},429);
 const options=await excursionBookingOptions(),input=body.trips;
 if(!Array.isArray(input)||!input.length||input.length>20)throw Error('Select excursions and dates.');
 const trips:Trip[]=input.map((t:any)=>{
  const item=options.items.find((i:any)=>i.id===t.id);
  if(item?.id==='special-package'&&t.packageDates!==undefined){
   const dates=checkedPackageDates(t.packageDates,islandToday());
   return {id:item.id,name:item.name,...packageSelection(dates),needsFootSizes:item.needsFootSizes};
  }
  if(!item||!validDate(t.date)||t.date<islandToday())throw Error('Choose a valid date for each published excursion.');
  return {id:item.id,name:item.name,date:t.date,needsFootSizes:item.needsFootSizes,...(t.scheduleId?{scheduleId:text(t.scheduleId,120)}:{})};
 });
 if(new Set(trips.map(t=>t.id)).size!==trips.length)throw Error('Duplicate excursion.');
 const token=randomToken(),key=prefix+await digest(token);
 const invite:Invite={agentId:agent.id,trips,pickup:text(body.pickup,150)||agent.pickup,discount:checkedGuestDiscount(body.guestDiscountPercent),expires:Date.now()+7*86400000};
 if(!await saveRecord(key,invite,0,'agent:'+agent.id))throw Error('Could not create link. Try again.');
 return json({url:new URL('/?guestBooking='+token,r.url).href},201);
}
export async function readGuestInvite(token:string){
 try{const {invite,agent}=await getInvite(token);
 return json({agentName:agent.name,trips:invite.trips.map(({id,name,date,needsFootSizes,packageDates})=>({id,name,date,needsFootSizes,packageDates})),pickup:invite.pickup,complete:!!invite.complete,results:invite.complete?invite.results:undefined});}
 catch(e){return json({error:(e as Error).message},400);}
}
export async function submitGuestInvite(r:Request,body:any){
 if(!sameOrigin(r))return json({error:'Invalid request.'},403);
 const token=String(body.invite||'');
 try{
 const {key,row,invite,agent}=await getInvite(token);
 if(invite.complete)return json({ok:true,results:invite.results});
 if((invite.lockUntil||0)>Date.now())return json({error:'Submission already in progress. Try again shortly.'},409);
 const names=Array.isArray(body.guestNames)?body.guestNames.map((x:any)=>text(x,100)):[];
 const categories=Array.isArray(body.guestCategories)?body.guestCategories:[];
 const feet=Array.isArray(body.footSizes)?body.footSizes:[];
 const email=text(body.email,254),phone=text(body.phone,30),room=text(body.externalRoom,50),notes=text(body.notes,1000);
 if(!names.length||names.length>20||names.some((n:string)=>!n)||categories.length!==names.length||categories.some((c:any)=>!['adult','child','infant'].includes(c))||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)|| (phone&&!/^\+[1-9]\d{7,14}$/.test(phone.replace(/[\s()-]/g,'')))||feet.some((f:any)=>f!==null&&f!==''&&(!Number.isInteger(Number(f))||Number(f)<15||Number(f)>50)))throw Error('Check guest names, ages, email, phone and optional foot sizes.');
 const guestAges=checkedPartnerAges(body.guestAges,categories,phone);
 const payload={guest:names[0],guestNames:names,guestCategories:categories,guestAges,footSizes:feet,phone,email,externalRoom:room,notes,hotel:invite.pickup,buggyRequested:body.buggyRequested===true};
 const submissionHash=await digest(JSON.stringify(payload));
 if(invite.submissionHash&&invite.submissionHash!==submissionHash)throw Error('A previous submission was partially saved. Retry with the same guest details or contact your agent.');
 if(!await limit('agent-invite-submit:'+key,10,3600000))return json({error:'Too many attempts. Try again later.'},429);
 let current:Invite={...invite,submissionHash,lockUntil:Date.now()+120000};
 let revision=await saveRecord(key,current,row.revision,'guest-invite');
 if(!revision)return json({error:'Another submission is in progress. Retry shortly.'},409);
 const results=[...(invite.results||[])];
 try{
 for(let i=results.length;i<invite.trips.length;i++){
  const trip=invite.trips[i],stableToken=await digest(token+':'+i);
  const result=await createExcursionBooking({...payload,token:stableToken,menuItemId:trip.id,date:trip.date,packageDates:trip.packageDates,scheduleId:trip.scheduleId},{
   source:AGENT_SOURCE,createdBy:agent.name+' (agent guest link)',savedBy:'agent:'+agent.id,autoConfirm:agent.autoConfirm,guestContactRequired:false,guestEmail:true,guestManageLink:false,
   defaultPickup:invite.pickup,netPrice:cents=>netPriceCents(cents,agent.discountPercent),partnerGuestDiscount:invite.discount,
   extra:{agentId:agent.id,agentName:agent.name,agentPayer:'Agent',agentDiscountPercent:agent.discountPercent,guest:agent.name+' - '+names[0],leadGuestName:names[0]},
   notifyTitle:'New agent guest-link excursion booking',notifyPrefix:agent.name+' · ',allow:async()=>true
  });
  if(!result.body.ok)throw Error(result.body.error||'Could not save excursion.');
  results.push({id:result.body.booking.id,status:result.body.booking.status});
  current={...current,results,lockUntil:Date.now()+120000};
  const next=await saveRecord(key,current,revision,'guest-invite');if(!next)throw Error('Booking saved; retry to retrieve confirmation.');revision=next;
 }
 current={...current,results,complete:true,lockUntil:0};
 if(!await saveRecord(key,current,revision,'guest-invite'))throw Error('Bookings saved; retry to retrieve confirmation.');
 return json({ok:true,results},201);
 }catch(e){
  await saveRecord(key,{...current,results,lockUntil:0},revision,'guest-invite').catch(()=>0);
  return json({error:(results.length?results.length+' excursion(s) already saved. ':'')+(e as Error).message},400);
 }
 }catch(e){return json({error:(e as Error).message},400);}
}
