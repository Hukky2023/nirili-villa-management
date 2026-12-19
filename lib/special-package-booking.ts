// Keys are independent of the public excursion catalogue. Only the package is priced.
export const SPECIAL_PACKAGE_TRIPS=[
 {key:'shark-turtle',name:'Shark Snorkeling + Turtle Snorkeling',coverage:['shark','turtle']},
 {key:'sandbank-coral',name:'Sandbank + Coral Garden',coverage:['sandbank','coral garden']},
 {key:'dolphin-fishing',name:'Dolphin Watching + Fishing with Dinner',coverage:['dolphin','fishing']}
] as const;
export type PackageDates=Partial<Record<typeof SPECIAL_PACKAGE_TRIPS[number]['key'],string>>;

export function packageItinerary(dates:PackageDates){
 return SPECIAL_PACKAGE_TRIPS.map(trip=>({...trip,date:dates[trip.key]||''}));
}
export function packageSelection(dates:PackageDates){
 return {packageDates:dates,date:packageItinerary(dates).map(t=>t.date).sort()[0]};
}
export function checkedPackageDates(input:unknown,minimum:string,checkout?:string):PackageDates{
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==SPECIAL_PACKAGE_TRIPS.length)
  throw Error('Choose all three Special Package dates.');
 const dates:PackageDates={};
 for(const {key,name} of SPECIAL_PACKAGE_TRIPS){
  const value=(input as Record<string,unknown>)[key];
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value<minimum||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value)
   throw Error('Choose a valid date for '+name+'.');
  if(checkout&&value>=checkout)throw Error('Choose a date before checkout for '+name+'.');
  dates[key]=value;
 }
 return dates;
}

const SPECIAL_PACKAGE_COMPONENTS=['turtle','shark','sandbank','coral garden','dolphin','fishing'] as const;

const labels:Record<string,string>={
 turtle:'Turtle Snorkeling',
 shark:'Shark Snorkeling (Nurse Shark)',
 sandbank:'Sandbank Trip',
 'coral garden':'Coral Garden Snorkeling',
 dolphin:'Dolphin Watching',
 fishing:'Fishing with Dinner'
};

export function specialPackageComponentLabel(component:string){
 return labels[component]||component.replace(/\b\w/g,letter=>letter.toUpperCase());
}

export function specialPackageGroupId(){
 return 'PKG-'+crypto.randomUUID().slice(0,8).toUpperCase();
}

export function buildSpecialPackageOrders(input:{
 base:any;
 totalCents:number;
 plan?:any[]|null;
 packageDates?:PackageDates;
 resources?:{vessels?:any[];crew?:any[]};
 packageGroupId?:string;
 sourceDate:string;
 pendingPrivateBoat?:boolean;
}){
 const base=input.base||{},plan=Array.isArray(input.plan)?input.plan:[],resources=input.resources||{vessels:[],crew:[]};
 const groupId=input.packageGroupId||specialPackageGroupId();
 const covered=new Set<string>();
 for(const schedule of plan)for(const component of schedule.coverage||[])covered.add(String(component));
 const uncovered=SPECIAL_PACKAGE_COMPONENTS.filter(component=>!covered.has(component));
 const definitions=input.packageDates?packageItinerary(input.packageDates).map(trip=>{
  const schedule=plan.find(candidate=>candidate.packageTripKey===trip.key&&candidate.date===trip.date);
  return {kind:schedule?'scheduled':'pending',schedule,coverage:[...trip.coverage],trip};
 }):[
  ...plan.map((schedule:any)=>({kind:'scheduled' as const,schedule,coverage:(schedule.coverage||[]).map(String)})),
  ...uncovered.map(component=>({kind:'pending' as const,component,coverage:[component]}))
 ];
 if(!definitions.length)throw Error('Special Package requires at least one package leg.');
 const total=Math.max(0,Math.round(Number(input.totalCents)||0)),partCount=definitions.length;
 const createdAt=base.createdAt||new Date().toISOString();
 const orders=definitions.map((definition:any,index:number)=>{
  const id='EXC-'+crypto.randomUUID().slice(0,8).toUpperCase();
  const share=(value:number)=>index===partCount-1?value-Math.floor(value/partCount)*(partCount-1):Math.floor(value/partCount);
  const partQuoted=share(total);
  const common={
   ...base,id,
   ...(definition.trip?{
    packageTripKey:definition.trip.key,scheduleName:definition.trip.name,
    ...(Number.isFinite(base.publicQuotedCents)?{publicQuotedCents:share(base.publicQuotedCents)}:{}),
    ...(base.privateBoatSurchargeCents?{privateBoatSurchargeCents:share(base.privateBoatSurchargeCents)}:{})
   }:{}),
   excursionGuestRoster:Array.isArray(base.guestNames)?base.guestNames.map((name:string,slot:number)=>({
    id:id+':'+(slot+1),slot:slot+1,name,ageCategory:base.guestCategories?.[slot]||'',boarded:false,boardedAt:''
   })):base.excursionGuestRoster,
   packageGroupId:groupId,packageName:'Special Package',packagePart:index+1,packageParts:partCount,
   packageTotalCents:total,packageCoverage:definition.coverage,specialPackage:true,
   menuItemId:'special-package',createdAt
  };
  if(definition.kind==='scheduled'){
   const schedule=definition.schedule,vessel=(resources.vessels||[]).find((item:any)=>item.id===schedule.vesselId),crew=(resources.crew||[]).filter((item:any)=>schedule.crewIds?.includes(item.id));
   const segmentName=definition.trip?.name||definition.coverage.map((component:string)=>specialPackageComponentLabel(component)).join(' + ')||String(schedule.name||'Package trip');
   return {
    ...common,name:segmentName,packageSegmentName:segmentName,date:schedule.date,
    cents:partQuoted,quotedCents:partQuoted,baseQuotedCents:partQuoted,
    unitPriceCents:Math.max(1,Number(base.quantity)||1)?Math.round(partQuoted/Math.max(1,Number(base.quantity)||1)):partQuoted,
    time:schedule.time,endTime:schedule.endTime||'',returnTime:schedule.returnTime||'',scheduleId:schedule.id,
    seatRequest:false,unscheduledRequest:false,approvalStatus:'Approved',status:'Scheduled',
    requestedOverCapacity:false,autoConfirmed:true,matchedFromMenu:true,matchedScheduleName:schedule.name,guestNotified:false,
    schedule:{date:schedule.date,time:schedule.time,endTime:schedule.endTime||'',...(schedule.returnTime?{returnTime:schedule.returnTime}:{}),vesselId:schedule.vesselId||'',vessel:vessel?.name||'',crewIds:schedule.crewIds||[],crew:crew.map((person:any)=>person.name)}
   };
  }
  const segmentName=definition.trip?.name||specialPackageComponentLabel(definition.component);
  return {
   ...common,name:segmentName,packageSegmentName:segmentName,date:definition.trip?.date||input.sourceDate,
   cents:0,quotedCents:partQuoted,baseQuotedCents:partQuoted,
   unitPriceCents:Math.round(partQuoted/Math.max(1,Number(base.quantity)||1)),
   time:'',status:'Awaiting scheduling',approvalStatus:'Pending',seatRequest:false,unscheduledRequest:true,
   autoConfirmed:false,requestedSchedule:true,guestNotified:false,privateBoatRequested:input.pendingPrivateBoat===true||base.privateBoatRequested===true
  };
 });
 return {packageGroupId:groupId,orders,covered:[...covered],uncovered};
}
