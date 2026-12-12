import {authDb,limit,sameOrigin} from '../../../lib/auth';
import {islandToday,nightly,plans,validDate} from '../../../lib/guest-catalog';
import {readOperationalRecordPrimary,submitPublicBookingRequest} from '../../../lib/supabase-bridge';
import {sendBookingReceivedEmail} from '../../../lib/booking-email';
import {createBookingManageToken} from '../../../lib/booking-manage';
import {normalizeTransportPlan} from '../../../lib/transport-plan';
import {emitAdminNotification} from '../../../lib/admin-notifications';
import {bookingClosureForStay} from '../../../lib/booking-closures';
import {loadExcursionMenu} from '../../../lib/excursion-menu';

import {packageSnapshot} from '../../../lib/stay-package';
const headers={'Cache-Control':'no-store'};
const phonePattern=/^\+[1-9]\d{7,14}$/;
const emailPattern=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cleanPhone(value:any){return String(value||'').replace(/[\s()-]/g,'');}
function safeText(value:any,max:number){return String(value||'').trim().replace(/\s+/g,' ').slice(0,max);}
function nightsBetween(checkIn:string,checkOut:string){return (Date.parse(checkOut)-Date.parse(checkIn))/86400000;}

function extraNightPrice(state:any,meal:string,rooms:{adults:number;children:number}[],checkIn:string,checkOut:string,included:number){
 let total=0;
 for(let i=included;i<nightsBetween(checkIn,checkOut);i++){
  const date=new Date(Date.parse(checkIn)+i*86400000).toISOString().slice(0,10);
  for(const room of rooms)total+=nightly(meal,room.adults+room.children,state.roomRates,date,state.roomRatePeriods||[]);
 }
 return total;
}

async function hotelState(){
 const row=await readOperationalRecordPrimary('hotel-stays-v1');
 if(!row?.payload)throw Error('Booking availability is temporarily unavailable.');
 return {state:row.payload,revision:Number(row.revision)||0};
}
function availability(state:any,checkIn:string,checkOut:string,pax:number){
 const rooms=Array.isArray(state?.rooms)?state.rooms:[];
 const stays=Array.isArray(state?.stays)?state.stays:[];
 return rooms.filter((room:any)=>{
  const capacity=Number(room.capacity)||3;
  if(room.status==='Maintenance'||capacity<pax)return false;
  if(bookingClosureForStay(state,checkIn,checkOut,String(room.number)))return false;
  return !stays.some((stay:any)=>stay.room===room.number&&stay.status!=='Checked Out'&&stay.status!=='Cancelled'&&stay.checkIn<checkOut&&stay.checkOut>checkIn);
 });
}

export async function GET(request:Request){
 try{
  const url=new URL(request.url),today=islandToday();
  const checkIn=url.searchParams.get('checkIn')||'';
  const checkOut=url.searchParams.get('checkOut')||'';
  const adults=Math.max(1,Math.min(3,Number(url.searchParams.get('adults')||1)));
  const children=Math.max(0,Math.min(2,Number(url.searchParams.get('children')||0)));
  const pax=adults+children;
  let requestedRooms:{adults:number;children:number}[]=[{adults,children}];
  if(url.searchParams.has('rooms')){
   try{const parsed=JSON.parse(url.searchParams.get('rooms')||'');if(!Array.isArray(parsed)||parsed.length<1||parsed.length>14||!parsed.every(r=>r&&Number.isInteger(r.adults)&&r.adults>=1&&r.adults<=3&&Number.isInteger(r.children)&&r.children>=0&&r.adults+r.children<=3))throw Error('Invalid rooms');requestedRooms=parsed;}catch{return Response.json({error:'Choose 1–14 rooms, each with 1–3 guests and at least one adult.'},{status:400,headers});}
  }
  const {state}=await hotelState();
  const excursionMenu=await loadExcursionMenu();
  const excursionNames=new Map(excursionMenu.map((item:any)=>[String(item.id),String(item.name||item.id)]));
  const packages=(Array.isArray(state.propertyPackages)?state.propertyPackages:[])
   .filter((item:any)=>item&&item.active!==false)
   .map((item:any)=>({
    id:String(item.id||''),
    name:String(item.name||'Package'),
    nights:Number(item.nights)||1,
    days:Number(item.days)||Number(item.nights||1)+1,
    mealPlan:String(item.mealPlan||'Bed & Breakfast'),
    excursions:Array.isArray(item.excursions)?item.excursions:[],
    excursionNames:Array.isArray(item.excursions)?item.excursions.map((id:any)=>excursionNames.get(String(id))||String(id)):[],
    includeTransfer:item.includeTransfer===true,
    transferLabel:String(item.transferLabel||''),
    singleCents:Number(item.singleCents??item.cents??0),
    doubleCents:Number(item.doubleCents??item.cents??0),
    tripleCents:Number(item.tripleCents??item.cents??0),
    childPolicy:String(item.childPolicy||''),
    roomPhoto:String(item.roomPhoto||''),
    excursionPhoto:String(item.excursionPhoto||''),
    youtubeUrl:String(item.youtubeUrl||'')
   }));
  const promotions=(Array.isArray(state.propertyPromotions)?state.propertyPromotions:[])
   .filter((item:any)=>item&&item.active!==false)
   .map((item:any)=>({id:String(item.id||''),name:String(item.name||'Promotion'),detail:String(item.detail||''),packageIds:Array.isArray(item.packageIds)?item.packageIds:[],roomTypes:Array.isArray(item.roomTypes)?item.roomTypes:[],validFrom:String(item.validFrom||''),validTo:String(item.validTo||'')}));
  const room360=(Array.isArray(state.rooms)?state.rooms:[])
   .filter((room:any)=>room&&room.number!=null)
   .map((room:any)=>({number:String(room.number),type:String(room.type||'Room'),room360Photo:String(room.room360Photo||''),toilet360Photo:String(room.toilet360Photo||'')}))
   .filter((room:any)=>room.room360Photo||room.toilet360Photo)
   .sort((a:any,b:any)=>a.number.localeCompare(b.number,undefined,{numeric:true}));
  const base={room360,today,plans:plans.map(plan=>({name:plan,nightlyCents:nightly(plan,Math.min(3,pax),state.roomRates,checkIn||today,state.roomRatePeriods||[])})),packages,promotions};
  if(!checkIn||!checkOut)return Response.json(base,{headers});
  if(!validDate(checkIn)||!validDate(checkOut)||checkIn<today||checkOut<=checkIn||nightsBetween(checkIn,checkOut)>365||!requestedRooms.every(room=>Number.isInteger(room.adults)&&room.adults>=1&&Number.isInteger(room.children)&&room.children>=0&&room.adults+room.children<=3))return Response.json({...base,error:'Choose valid stay dates and up to 3 guests per room.'},{status:400,headers});
  const rooms=availability(state,checkIn,checkOut,0);
  const bookingClosed=rooms.length===0&&!!bookingClosureForStay(state,checkIn,checkOut);
  const nights=nightsBetween(checkIn,checkOut);
  return Response.json({...base,availableRooms:rooms.length,bookingClosed,nights,packageExtras:packages.map(item=>({id:item.id,extraCents:extraNightPrice(state,item.mealPlan,requestedRooms,checkIn,checkOut,item.nights)})),estimates:plans.map(plan=>{const nightlyCents=nightly(plan,requestedRooms[0].adults+requestedRooms[0].children,state.roomRates,checkIn,state.roomRatePeriods||[]);const totalCents=extraNightPrice(state,plan,requestedRooms,checkIn,checkOut,0);return {name:plan,totalCents,nightlyCents};})},{headers});
 }catch{return Response.json({error:'Could not check room availability. Please try again.'},{status:503,headers});}
}

export async function POST(request:Request){
 if(!sameOrigin(request))return Response.json({error:'Invalid request.'},{status:403,headers});
 try{
  const body=await request.json();
  const guest=safeText(body.guest,100),phone=cleanPhone(body.phone),email=safeText(body.email,254).toLowerCase();
  const checkIn=String(body.checkIn||''),checkOut=String(body.checkOut||''),meal=String(body.meal||'');
  const adults=Number(body.adults),children=Number(body.children),pax=adults+children;
  const packageId=safeText(body.packageId,100);
  const requestedRooms=Array.isArray(body.rooms)?body.rooms:[{adults,children}];
  const validRooms=requestedRooms.length>=1&&requestedRooms.length<=14&&requestedRooms.every((room:any)=>Number.isInteger(room.adults)&&room.adults>=1&&room.adults<=3&&Number.isInteger(room.children)&&room.children>=0&&room.children<=2&&room.adults+room.children<=3);
  const totalAdults=requestedRooms.reduce((n:number,room:any)=>n+Number(room.adults||0),0),totalChildren=requestedRooms.reduce((n:number,room:any)=>n+Number(room.children||0),0);
  const notes=safeText(body.notes,1000),token=String(body.token||''),transportPlan=normalizeTransportPlan(body.transportPlan,checkIn,checkOut);
  const today=islandToday(),nights=nightsBetween(checkIn,checkOut);
  if(!guest||!phonePattern.test(phone)||!email||!emailPattern.test(email))throw Error('Enter your name, WhatsApp number with country code, and a valid email address.');
  if(!validDate(checkIn)||!validDate(checkOut)||checkIn<today||checkOut<=checkIn||!Number.isInteger(nights)||nights<1||nights>365)throw Error('Choose valid check-in and check-out dates.');
  if(!validRooms||totalAdults!==adults||totalChildren!==children)throw Error('Choose 1–14 rooms, each with 1–3 guests and at least one adult.');
  if(!plans.includes(meal))throw Error('Choose a valid meal plan.');
  if(!/^[a-f0-9-]{20,80}$/i.test(token))throw Error('Refresh the booking page and try again.');
  const ip=request.headers.get('cf-connecting-ip')||'unknown';
  if(!await limit('public-booking-ip:'+ip,12,3600000)||!await limit('public-booking-phone:'+phone,5,3600000))throw Error('Too many booking requests. Please contact reception or try again later.');
  const {state}=await hotelState();
  const rooms=availability(state,checkIn,checkOut,0);
  if(rooms.length<requestedRooms.length)return Response.json({error:'Not enough suitable rooms are available for the requested group. Change dates or contact reception.'},{status:409,headers});
  // Ensure a distinct physical room can fit each requested occupancy (not just matching counts).
  const unassigned=[...rooms];
  for(const item of [...requestedRooms].sort((a:any,b:any)=>(b.adults+b.children)-(a.adults+a.children))){const idx=unassigned.findIndex((r:any)=>(Number(r.capacity)||3)>=item.adults+item.children);if(idx<0)return Response.json({error:'Not enough rooms can accommodate this group.'},{status:409,headers});unassigned.splice(idx,1);}
  const selectedPackage=packageId?(Array.isArray(state.propertyPackages)?state.propertyPackages:[]).find((item:any)=>String(item.id)===packageId&&item.active!==false):null;
  if(packageId&&!selectedPackage)throw Error('The selected package is no longer available. Refresh and choose again.');
  if(selectedPackage&&Number(selectedPackage.nights)>nights)throw Error('The selected package requires at least '+selectedPackage.nights+' nights. Update your stay dates.');
  if(selectedPackage&&String(selectedPackage.mealPlan||'')!==meal)throw Error('The selected package uses '+selectedPackage.mealPlan+'. Refresh and choose the package again.');
  const packagePrice=selectedPackage?requestedRooms.reduce((sum:number,room:any)=>{const people=room.adults+room.children;const rate=Number((people===1?selectedPackage.singleCents:people===2?selectedPackage.doubleCents:selectedPackage.tripleCents)??selectedPackage.cents??0);return sum+rate*people;},0):0;
  const packageRatePerGuest=selectedPackage?Math.round(packagePrice/pax):0;
  const packageExtraCents=selectedPackage?extraNightPrice(state,meal,requestedRooms,checkIn,checkOut,Number(selectedPackage.nights)):0;
  const estimate=selectedPackage?packagePrice+packageExtraCents:extraNightPrice(state,meal,requestedRooms,checkIn,checkOut,0);
  const id='REQ-'+crypto.randomUUID().slice(0,8).toUpperCase(),manageToken=createBookingManageToken();
  const booking={
   id,token,manageToken,guest,whatsapp:phone,email,checkIn,checkOut,pax,adults,children,rooms:requestedRooms,roomCount:requestedRooms.length,meal,notes,transportPlan,
   ...(selectedPackage?{...packageSnapshot(selectedPackage,estimate,packageRatePerGuest,await loadExcursionMenu()),packageBaseCents:packagePrice,packageExtraCents,packageExtraNights:nights-Number(selectedPackage.nights)}:{}),
   status:'Pending',source:'Guest booking website',createdAt:new Date().toISOString(),estimate
  };
  const result:any=await submitPublicBookingRequest(booking);
  const bookingRef=result?.id||id;
  let latest:any=null;try{latest=await readOperationalRecordPrimary('hotel-stays-v1')}catch{}
  const stored=latest?.payload?.requests?.find((request:any)=>request.id===bookingRef)||booking;
  const emailResult=await sendBookingReceivedEmail({...stored,email:stored.email||email,guest:stored.guest||guest,reference:bookingRef,checkIn:stored.checkIn||checkIn,checkOut:stored.checkOut||checkOut,meal:stored.meal||meal,pax:stored.pax||pax,totalCents:stored.estimate||estimate,manageToken:stored.manageToken||manageToken});
  // Keep Cloudflare D1 as the rollback mirror; failure here must not lose a successful Supabase request.
  try{
   if(latest?.payload)await authDb().prepare("INSERT INTO operation_records(key,payload,revision,updated_by) VALUES('hotel-stays-v1',?,?,?) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload,revision=excluded.revision,updated_by=excluded.updated_by")
    .bind(JSON.stringify(latest.payload),Number(latest.revision)||1,'public-booking-site').run();
  }catch{}
  if(!result?.duplicate)try{await emitAdminNotification({
   id:'hotel:new:'+bookingRef,type:'hotel',title:'New hotel booking',
   detail:guest+' · '+checkIn+' → '+checkOut+' · '+requestedRooms.length+' room(s) · '+(selectedPackage?selectedPackage.name+' · ':'')+meal+' · '+pax+' guest'+(pax===1?'':'s'),
   ref:bookingRef,url:'/home'
  });}catch{}
  return Response.json({ok:true,id:bookingRef,duplicate:!!result?.duplicate,estimateCents:estimate,nights,email:emailResult},{status:201,headers});
 }catch(error){
  const message=error instanceof Error?error.message:'Could not send your booking request.';
  return Response.json({error:message},{status:400,headers});
 }
}

