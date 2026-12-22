'use client';
import {scheduleCanServeRequest} from '../lib/excursion-operations';
import {createExcursionDayReader,type ExcursionDay} from '../lib/excursion-day-reader';
import './excursion-scheduler.css';
import './excursion-timetable-v2.css';
import ExcursionWeather from './excursion-weather';
import ExcursionPhotoGalleryEditor from './excursion-photo-gallery-editor';
import DateFieldDMY from './date-field-dmy';
import TimeField24 from './time-field-24';
import AdminExcursionBooking from './admin-excursion-booking';
import ExcursionBookings from './excursion-bookings';
import ExcursionGuestListButton from './excursion-guest-list';
import ExcursionShareTimetable from './excursion-share-timetable';
import ExcursionVessels from './excursion-vessels';
import ExcursionGoPros from './excursion-gopros';
import ExcursionDrones from './excursion-drones';
import ExcursionCrewForm from './excursion-crew-form';
import ExcursionCrewManage from './excursion-crew-manage';
import CrewLocationAdmin from './crew-location-admin';
import {combinedExcursionQuote} from '../lib/combined-excursion';
import {useEffect,useMemo,useRef,useState} from 'react';
import ExcursionGuidePicker from './excursion-guide-picker';
import {assignedGuideCount,requiredExcursionGuides} from '../lib/excursion-guides';
import {isPrivateResortVisit,isRomanticBeachDinner} from '../lib/excursion-services';
import {inferTripEndTime,isDroneRequiredTrip,isSnorkelingTrip,suggestedTripWindow} from '../lib/excursion-operations';
import {excursionScheduleNameOptions} from '../lib/excursion-schedule-options';

type ExcursionTab='Bookings'|'Schedule'|'Excursion menu'|'Crew members'|'Vessels'|'Accessories';
function maldivesToday(){const parts=new Intl.DateTimeFormat('en-US',{timeZone:'Indian/Maldives',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());const get=(type:string)=>parts.find(p=>p.type===type)?.value||'';return `${get('year')}-${get('month')}-${get('day')}`;}
const shiftDate=(date:string,days:number)=>new Date(Date.parse(date+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);
const displayDate=(value:string)=>/^\d{4}-\d{2}-\d{2}$/.test(value)?value.split('-').reverse().join('-'):value;
const scheduleDateStorageKey='nirili-excursion-schedule-date';


function ScheduleExcursionSelect({value,options,onChange}:{value:string;options:readonly string[];onChange:(name:string)=>void}){
 const [open,setOpen]=useState(false),[query,setQuery]=useState('');
 const choices=value&&!options.includes(value)?[value,...options]:options;
 const words=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
 const matches=choices.filter(name=>words.every(word=>name.toLowerCase().includes(word)));
 const close=()=>{setOpen(false);setQuery('');};
 return <div style={{display:'grid',gap:6,minWidth:0}} onKeyDown={e=>{if(e.key==='Escape'&&open){e.preventDefault();e.stopPropagation();close();document.getElementById('schedule-excursion-name')?.focus();}}}>
  <button id="schedule-excursion-name" type="button" aria-expanded={open} aria-controls="schedule-excursion-options" onClick={()=>{if(open)close();else setOpen(true);}} style={{width:'100%',minHeight:44,textAlign:'left',whiteSpace:'normal',overflowWrap:'anywhere',background:'#fff',color:'#14354a',border:'1px solid #b9ced8',borderRadius:8,padding:'10px 12px'}}>{value||'Choose excursion from excursion list'} <span aria-hidden="true" style={{float:'right'}}>▾</span></button>
  <input aria-label="Selected excursion" tabIndex={-1} required value={value} onChange={()=>{}} onInvalid={e=>{e.preventDefault();setOpen(true);document.getElementById('schedule-excursion-name')?.focus();}} style={{position:'absolute',width:1,height:1,minHeight:0,padding:0,opacity:0,pointerEvents:'none'}}/>
  {open&&<div id="schedule-excursion-options" style={{border:'1px solid #b9ced8',borderRadius:8,padding:8,background:'#fff',display:'grid',gap:6,minWidth:0}}>
   <input autoFocus type="search" aria-label="Search excursions" placeholder="Search excursions…" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();if(matches.length===1){onChange(matches[0]);close();document.getElementById('schedule-excursion-name')?.focus();}}}} style={{width:'100%',minHeight:44,fontSize:16}}/>
   <div role="group" aria-label="Matching excursions" style={{maxHeight:'min(260px,35dvh)',overflowY:'auto',display:'grid',gap:4}}>
    {matches.map(name=><button key={name} type="button" aria-pressed={name===value} onClick={()=>{onChange(name);close();document.getElementById('schedule-excursion-name')?.focus();}} style={{minHeight:44,textAlign:'left',whiteSpace:'normal',overflowWrap:'anywhere',padding:'10px 8px',border:'1px solid #d9e5eb',borderRadius:6,background:name===value?'#e4f4fc':'#fff',color:'#14354a'}}>{name}</button>)}
    {!matches.length&&<small role="status">No matching excursions.</small>}
   </div>
  </div>}
 </div>;
}

export default function ExcursionScheduler({data,mutate}:{data?:any;mutate?:(body:any)=>Promise<any>}){
 const [tab,setTab]=useState<ExcursionTab>('Schedule');
 const [addingCrew,setAddingCrew]=useState(false),[managingCrew,setManagingCrew]=useState<any>(null),[crewLogin,setCrewLogin]=useState<any>(null);
 const canAddCrew=data?.canSchedule===true&&Number.isInteger(data?.revision)&&typeof mutate==='function';
 const [date,setDate]=useState(maldivesToday());
 const [autoAdvanceDate,setAutoAdvanceDate]=useState(true);
 const [dateReady,setDateReady]=useState(false);
 const reader=useMemo(createExcursionDayReader,[]);
 const visibleDate=useRef('');
 const [snapshot,setSnapshot]=useState<ExcursionDay|null>(null);
 const [failure,setFailure]=useState<{date:string;message:string}|null>(null);
 const current=snapshot?.date===date?snapshot:null;
 const loadError=failure?.date===date?failure.message:'';
 const loading=!current&&!loadError;
 const schedules=current?.schedules||[],sharedBoatGroups=current?.sharedBoatGroups||{},unscheduledRequests=current?.unscheduledRequests||[];
 useEffect(()=>{
  try{
   const stored=window.sessionStorage.getItem(scheduleDateStorageKey);
   if(stored&&/^\d{4}-\d{2}-\d{2}$/.test(stored)){
    setAutoAdvanceDate(false);
    setDate(stored);
   }
  }catch{}
  setDateReady(true);
 },[]);
 const [crewTripRequests,setCrewTripRequests]=useState<any[]>([]),[message,setMessage]=useState(''),[editor,setEditor]=useState<any>(null),[assignment,setAssignment]=useState<any>(null),[accessoriesFor,setAccessoriesFor]=useState(''),[requestScheduler,setRequestScheduler]=useState<any>(null),[cancelSchedule,setCancelSchedule]=useState<any>(null),[menuEditor,setMenuEditor]=useState<any>(null),[saving,setSaving]=useState(false),[galleryBusy,setGalleryBusy]=useState(false),[requestBusy,setRequestBusy]=useState(''),[crewRequestBusy,setCrewRequestBusy]=useState(''),[crewReplacements,setCrewReplacements]=useState<Record<string,string>>({}),[requestVessels,setRequestVessels]=useState<Record<string,string>>({});
 const [assignExisting,setAssignExisting]=useState<any>(null),[assignTripId,setAssignTripId]=useState('');
 const [menu,setMenu]=useState<any[]>((data?.catalog||[]).filter((item:any)=>item.kind==='excursion'));
 const resources=data?.resources||{vessels:[],crew:[],gopros:[],drones:[]};
 const crewPool=(resources.crew||[]).filter((crew:any)=>!crew.removed);
 const tabs:ExcursionTab[]=['Bookings','Schedule','Excursion menu','Crew members','Vessels','Accessories'];
 const money=(cents:number)=>'$'+((Number(cents)||0)/100).toFixed(2);
 const nameSuggestions=useMemo(()=>excursionScheduleNameOptions(menu),[menu]);
 const availableVessels=(resources.vessels||[]).filter((v:any)=>(v.condition||'Available')==='Available');
 const availableGoPros=(resources.gopros||[]).filter((g:any)=>(g.condition||'Available')==='Available');
 const availableDrones=(resources.drones||[]).filter((d:any)=>(d.condition||'Available')==='Available');
 async function shareCrewLogin(login:any){
  const text='Nirili Villa Crew login\nName: '+login.name+'\nUsername: '+login.username+'\nPassword: '+login.password+'\nLogin: '+window.location.origin+'/login?portal=direct&username='+encodeURIComponent(login.username)+'\n\nOpen the link and sign in. You will be taken directly to the Crew portal.';
  try{if(navigator.share)await navigator.share({title:'Nirili Villa Crew login',text});else{await navigator.clipboard.writeText(text);setMessage('Crew login details copied.');}}catch(e){if((e as Error).name!=='AbortError')setMessage('Sharing unavailable. Copy the username and password manually.');}
 }
 async function removeCrewMember(crew:any){
  if(!canAddCrew||!mutate||saving)return;
  if(!confirm('Remove '+crew.name+' from excursion crew?\n\nThey cannot be removed while assigned to an active/future trip. Their dedicated Crew Member login and saved live location will also be removed. Historical trip records will remain.'))return;
  setSaving(true);setMessage('');
  try{
   await mutate({action:'excursion-crew-remove',crewId:crew.id});
   if(managingCrew?.id===crew.id)setManagingCrew(null);
   setMessage(crew.name+' removed from excursion crew. Historical records were retained.');
   window.dispatchEvent(new Event('services-updated'));
  }catch(e){setMessage(e instanceof Error?e.message:'Could not remove crew member.');}
  finally{setSaving(false);}
 }
 function guidePax(item:any){const latest=schedules.find(s=>s.id===item.id)||item;return Number(latest.guideRule?.confirmedPax)||0;}
 function insufficientGuides(item:any,guideIds=item.guideIds||[],crewIds=item.crewIds||[]){return assignedGuideCount(guideIds,crewIds,crewPool)<requiredExcursionGuides(guidePax(item));}
 function crewForTrip(item:any){
  const targetDate=String(item?.date||date),targetStart=String(item?.time||''),targetEnd=String(item?.endTime||inferTripEndTime(item?.name||'',targetStart)||'');
  if(!/^\d{2}:\d{2}$/.test(targetStart)||!/^\d{2}:\d{2}$/.test(targetEnd))return crewPool.map((member:any)=>({...member,busyUntil:''}));
  const minutes=(value:string)=>{const [hour,minute]=value.split(':').map(Number);return hour*60+minute;};
  const start=minutes(targetStart),end=minutes(targetEnd);
  return crewPool.map((member:any)=>{
   const conflicts=schedules.filter((trip:any)=>{
    if(!trip||trip.id===item?.id||trip.status==='Cancelled'||String(trip.date||'')!==targetDate)return false;
    if(!(trip.crewIds||[]).includes(member.id))return false;
    const otherStart=String(trip.time||''),otherEnd=String(trip.endTime||inferTripEndTime(trip.name,trip.time)||'');
    if(!/^\d{2}:\d{2}$/.test(otherStart)||!/^\d{2}:\d{2}$/.test(otherEnd))return false;
    return start<minutes(otherEnd)&&end>minutes(otherStart);
   });
   if(!conflicts.length)return {...member,busyUntil:''};
   const busyUntil=conflicts.map((trip:any)=>String(trip.endTime||inferTripEndTime(trip.name,trip.time)||'')).filter((value:string)=>/^\d{2}:\d{2}$/.test(value)).sort().at(-1)||'busy';
   return {...member,busyUntil};
  });
 }
 const crewRequest=useRef<AbortController|null>(null);
 async function loadCrewTripRequests(silent=false){
  crewRequest.current?.abort();
  const controller=new AbortController();
  crewRequest.current=controller;
  try{
   const r=await fetch('/api/crew-trip-requests?pending=1',{cache:'no-store',signal:controller.signal}),d:any=await r.json();
   if(!r.ok)throw Error(d.error||'Could not load crew requests');
   if(!controller.signal.aborted)setCrewTripRequests((d.requests||[]).filter((request:any)=>request.status==='Pending'));
  }catch(e){if(!silent&&!controller.signal.aborted)setMessage((e as Error).message);}
  finally{if(crewRequest.current===controller)crewRequest.current=null;}
 }
 async function load(selected=date,silent=false){
  if(visibleDate.current!==selected)return;
  if(!silent){setSnapshot(null);setFailure(null);setMessage('');}
  try{
   const day=await reader.read(selected);
   if(!day||visibleDate.current!==selected)return;
   setSnapshot(day);setFailure(null);
  }catch(e){
   if(visibleDate.current!==selected)return;
   setSnapshot(null);
   setFailure({date:selected,message:(e as Error).message||'Please try again.'});
  }
 }
 const [canRemoveMenu,setCanRemoveMenu]=useState(false);
 async function removeMenuItem(item:any){if(saving||!window.confirm('Remove '+item.name+' from the website and new bookings? Existing trips and bills will be kept.'))return;setSaving(true);setMessage('');try{const response=await fetch('/api/excursion-menu',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({...item,active:false})}),result:any=await response.json();if(!response.ok)throw Error(result.error||'Could not remove excursion.');setMessage('Excursion removed. Existing bookings and bills are retained.');await loadMenu(true);window.dispatchEvent(new Event('services-updated'));}catch(error){setMessage((error as Error).message);}finally{setSaving(false);}}
 async function loadMenu(silent=false){if(!silent)setMessage('');try{const r=await fetch('/api/excursion-menu',{cache:'no-store'}),d:any=await r.json();if(!r.ok)throw Error(d.error||'Could not load excursion menu');setMenu(d.items||[]);setCanRemoveMenu(d.canDelete===true);}catch(e){if(!silent)setMessage((e as Error).message);}}
 useEffect(()=>{
  const catalogExcursions=(data?.catalog||[]).filter((item:any)=>item?.kind==='excursion'&&item?.active!==false);
  if(catalogExcursions.length)setMenu(catalogExcursions);
 },[data?.catalog]);
 // A slow crew list or menu must never block a day's timetable.
 useEffect(()=>{
  if(tab!=='Schedule'||!dateReady)return;
  visibleDate.current=date;
  void load(date);
  const onRefresh=()=>{if(!reader.busy())void load(date,true);};
  window.addEventListener('nirili:auto-refresh',onRefresh);
  return()=>{
   visibleDate.current='';reader.cancel();
   window.removeEventListener('nirili:auto-refresh',onRefresh);
  };
 },[date,tab,dateReady,reader]);
 useEffect(()=>{
  const refreshExtras=()=>{
   if((tab==='Schedule'||tab==='Crew members')&&!crewRequest.current)void loadCrewTripRequests(true);
   if(tab==='Schedule'||tab==='Excursion menu')void loadMenu(true);
  };
  if(tab==='Excursion menu')void loadMenu();else refreshExtras();
  window.addEventListener('nirili:auto-refresh',refreshExtras);
  return()=>{crewRequest.current?.abort();crewRequest.current=null;window.removeEventListener('nirili:auto-refresh',refreshExtras);};
 },[tab]);
 useEffect(()=>{
  if(tab!=='Schedule'||!autoAdvanceDate||date!==maldivesToday()||loading||!schedules.length)return;
  const scheduledTrips=schedules.filter((item:any)=>item.status!=='Cancelled');
  const tripsToCheck=scheduledTrips.length?scheduledTrips:schedules;
  const endTimes=tripsToCheck.map((item:any)=>String(item.endTime||inferTripEndTime(item.name,item.time)||'')).filter((value:string)=>/^\d{2}:\d{2}$/.test(value));
  if(!endTimes.length)return;
  const lastEndMinutes=Math.max(...endTimes.map((value:string)=>{const [hour,minute]=value.split(':').map(Number);return hour*60+minute;}));
  const advanceIfFinished=()=>{
   if(date!==maldivesToday())return;
   const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Indian/Maldives',hour:'2-digit',minute:'2-digit',hour12:false}).formatToParts(new Date());
   const hour=Number(parts.find(part=>part.type==='hour')?.value||0),minute=Number(parts.find(part=>part.type==='minute')?.value||0);
   if(hour*60+minute>=lastEndMinutes)setDate(shiftDate(date,1));
  };
  advanceIfFinished();
  const timer=window.setInterval(advanceIfFinished,30000);
  return()=>window.clearInterval(timer);
 },[tab,date,schedules,loading,autoAdvanceDate]);
 function rememberScheduleDate(nextDate:string){
  try{window.sessionStorage.setItem(scheduleDateStorageKey,nextDate);}catch{}
 }
 function selectScheduleDate(nextDate:string){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(nextDate))return;
  setAutoAdvanceDate(false);
  rememberScheduleDate(nextDate);
  setDate(nextDate);
 }
 function moveScheduleDate(days:number){
  setAutoAdvanceDate(false);
  setDate(current=>{
   const nextDate=shiftDate(current,days);
   rememberScheduleDate(nextDate);
   return nextDate;
  });
 }
 async function reviewCrewTripRequest(request:any,decision:'Approved'|'Declined'){
  if(crewRequestBusy)return;
  let decisionNote='',replacementCrewId='';
  if(decision==='Declined'){decisionNote=prompt('Optional note to the crew member:','')||'';}
  if(decision==='Approved'){
   replacementCrewId=crewReplacements[request.id]||'';
   if(!replacementCrewId){setMessage('Assign a replacement crew member before approving '+request.crewName+'\'s request.');return;}
   const replacement=crewPool.find((member:any)=>member.id===replacementCrewId);
   if(!replacement){setMessage('Choose a valid replacement crew member.');return;}
   if(!confirm('Approve '+request.crewName+'\'s request to leave '+request.tripNames.join(' + ')+' on '+displayDate(request.date)+' at '+request.time+'?\n\n'+replacement.name+' will be assigned as the replacement immediately.'))return;
  }
  setCrewRequestBusy(request.id);setMessage('');
  try{
   const r=await fetch('/api/crew-trip-requests',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:request.id,decision,decisionNote,replacementCrewId})}),d:any=await r.json();
   if(!r.ok)throw Error(d.error||'Could not review crew request.');
   if(decision==='Approved'){
    setMessage(request.crewName+'\'s request approved. '+(d.replacementCrewName||'Replacement crew')+' has been assigned to the trip.');
    setCrewReplacements(current=>{const next={...current};delete next[request.id];return next;});
   }else setMessage(request.crewName+'\'s request was declined.');
   await Promise.all([load(date,true),loadCrewTripRequests(true)]);window.dispatchEvent(new Event('services-updated'));
  }catch(e){setMessage(e instanceof Error?e.message:'Could not review crew request.');}
  finally{setCrewRequestBusy('');}
 }
 function createSchedule(){setMessage('');setEditor({id:'',revision:0,date,time:'07:00',endTime:'09:00',name:'',vesselId:'',goproId:'',goproId2:'',droneId:'',crewIds:[],guideIds:[],capacity:6,priceCents:0,status:'Open',notes:''});}
 function editSchedule(item:any,tripNumber?:number){setMessage('');setEditor({...item,tripNumber:tripNumber||item.tripNumber||'',priceCents:Number(item.priceCents)||0,crewIds:item.crewIds||[],guideIds:item.guideIds||[]});}
 function changeName(name:string){const exact=menu.find((x:any)=>x.name===name);setEditor((x:any)=>({...x,name,goproId:isSnorkelingTrip(name)?x.goproId:'',goproId2:isSnorkelingTrip(name)?x.goproId2:'',droneId:isDroneRequiredTrip(name)?x.droneId:'',endTime:x.id?x.endTime:inferTripEndTime(name,x.time)||x.endTime,...(exact&&(!x.priceCents||x.priceCents===0)?{priceCents:exact.cents}:{})}));}
 async function saveSchedule(e:React.FormEvent){e.preventDefault();if(!editor)return;setSaving(true);setMessage('');try{const method=editor.id?'PUT':'POST';const r=await fetch('/api/excursion-schedules',{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(editor)}),d:any=await r.json();if(!r.ok)throw Error(d.error||'Could not save schedule');setEditor(null);setMessage(editor.id?'Schedule updated.':'Schedule created.');if(editor.date!==date)setDate(editor.date);else await load(date);}catch(e){setMessage((e as Error).message);}finally{setSaving(false);}}
 function openCancelSchedule(item:any){setMessage('');setCancelSchedule({item,reason:''});}
 async function submitCancelSchedule(e:React.FormEvent){e.preventDefault();if(!cancelSchedule||saving)return;const reason=String(cancelSchedule.reason||'').trim();if(!reason){setMessage('Enter a reason for cancelling this excursion.');return;}setSaving(true);setMessage('');try{const r=await fetch('/api/excursion-schedules',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'cancel-schedule',id:cancelSchedule.item.id,date:cancelSchedule.item.date,reason})}),d:any=await r.json();if(!r.ok)throw Error(d.error||'Could not cancel excursion');setCancelSchedule(null);setMessage('Excursion cancelled.'+(d.cancelledBookings?' '+d.cancelledBookings+' linked booking'+(d.cancelledBookings===1?' was':'s were')+' cancelled and charges removed.':'')+(d.rescheduledPackageSegments?' '+d.rescheduledPackageSegments+' Special Package leg'+(d.rescheduledPackageSegments===1?' was':'s were')+' returned to Awaiting Scheduling.':''));await load(date);window.dispatchEvent(new Event('services-updated'));}catch(e){setMessage((e as Error).message);}finally{setSaving(false);}}
 async function decideRequest(requestId:string,decision:'Approved'|'Declined'){const vesselId=decision==='Approved'?(requestVessels[requestId]||''):'';if(decision==='Approved'&&!vesselId){setMessage('Choose a new vessel before approving this over-capacity request.');return;}setRequestBusy(requestId);setMessage('');try{const r=await fetch('/api/excursion-schedules',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({requestId,decision,vesselId})}),d:any=await r.json();if(!r.ok)throw Error(d.error||'Could not review request');setMessage(decision==='Approved'?'Seat request approved and assigned to '+vesselName(vesselId)+'.':'Seat request declined.');setRequestVessels(v=>{const next={...v};delete next[requestId];return next});await load(date);window.dispatchEvent(new Event('services-updated'));}catch(e){setMessage((e as Error).message);}finally{setRequestBusy('');}}
 async function rejectUnscheduledRequest(req:any){
  if(requestBusy)return;
  const confirmed=!!req.alreadyConfirmed;
  const reason=confirmed?window.prompt('Reason for cancelling '+req.name+' for '+req.guest+'?'):'';
  if(confirmed&&reason===null)return;
  if(confirmed&&!reason?.trim()){setMessage('Enter a cancellation reason.');return;}
  if(!window.confirm((confirmed?'Cancel confirmed excursion ':'Reject excursion request ')+req.name+' for '+req.guest+'? Payment history will remain available.'))return;
  setRequestBusy(req.id);setMessage('');
  try{
   let response:Response;
   if(confirmed){
    response=await fetch('/api/excursion-bookings',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'cancel-booking',id:req.id,reason:reason?.trim()})});
   }else{
    response=await fetch('/api/excursion-schedules',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'reject-unscheduled-request',requestId:req.id})});
   }
   const result:any=await response.json();
   if(!response.ok)throw Error(result.error||'Could not remove excursion request.');
   const rejectedIds=new Set<string>(confirmed?[String(req.id)]:Array.isArray(result.rejectedIds)?result.rejectedIds:[String(req.id)]);
   setSnapshot(prev=>prev?.date===date?{...prev,unscheduledRequests:prev.unscheduledRequests.filter((item:any)=>!rejectedIds.has(String(item.id)))}:prev);
   setMessage(confirmed?'Confirmed excursion cancelled and removed from active scheduling.':result.rejectedCount>1
    ?'Excursion package rejected. '+result.rejectedCount+' waiting trip legs were removed.'
    :'Excursion rejected and removed from Trips waiting to be scheduled.');
   await load(date,true);
   window.dispatchEvent(new Event('services-updated'));
  }catch(e){setMessage(e instanceof Error?e.message:'Could not remove excursion.')}
  finally{setRequestBusy('')}
 }
 async function assignExistingTrip(){
  if(!assignExisting||!assignTripId||requestBusy)return;
  setRequestBusy(assignExisting.id);setMessage('');
  try{
   const r=await fetch('/api/excursion-schedules',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'assign-existing-trip',requestId:assignExisting.id,scheduleId:assignTripId})});
   const d:any=await r.json();if(!r.ok)throw Error(d.error||'Could not assign the selected trip.');
   setAssignExisting(null);setAssignTripId('');setMessage('Guest assigned to existing scheduled trip.');
   await load(date);window.dispatchEvent(new Event('services-updated'));
  }catch(e){setMessage((e as Error).message);}
  finally{setRequestBusy('');}
 }
 function openRequestScheduler(req:any){setMessage('');const dinnerService=isRomanticBeachDinner(req),resortVisit=isPrivateResortVisit(req),window=suggestedTripWindow(req.name);const time=dinnerService?'19:30':req.preferredTime||window.time;setRequestScheduler({request:req,dinnerService,resortVisit,time,endTime:req.preferredEndTime||window.endTime,returnTime:'',vesselId:'',goproId:'',droneId:'',crewIds:[],guideIds:[],capacity:Math.max(6,Number(req.quantity)||1)});}
 function requestNeedsGuides(req:any,guideIds:any[]=requestScheduler?.guideIds||[],crewIds:any[]=requestScheduler?.crewIds||[]){return assignedGuideCount(guideIds,crewIds,resources.crew||[])<requiredExcursionGuides(Number(req?.quantity)||0);}
 async function saveRequestSchedule(e:React.FormEvent){e.preventDefault();if(!requestScheduler||saving)return;setSaving(true);setMessage('');try{const body=requestScheduler.dinnerService?{action:'confirm-romantic-dinner',requestId:requestScheduler.request.id,time:requestScheduler.time}:{action:'schedule-request',requestId:requestScheduler.request.id,time:requestScheduler.time,endTime:requestScheduler.resortVisit?requestScheduler.returnTime:requestScheduler.endTime,returnTime:requestScheduler.resortVisit?requestScheduler.returnTime:'',vesselId:requestScheduler.vesselId,goproId:requestScheduler.goproId,droneId:requestScheduler.droneId,capacity:requestScheduler.capacity,crewIds:requestScheduler.crewIds,guideIds:requestScheduler.guideIds};const r=await fetch('/api/excursion-schedules',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),d:any=await r.json();if(!r.ok)throw Error(d.error||'Could not schedule booking request');setRequestScheduler(null);setMessage(requestScheduler.dinnerService?'Romantic dinner booking confirmed for '+requestScheduler.time+'. No vessel or excursion crew is required.':requestScheduler.resortVisit?'Resort visit confirmed. Departure '+requestScheduler.time+' · return pickup '+requestScheduler.returnTime+'.':requestScheduler.request.privateBoatRequested?'Private boat booking scheduled from '+requestScheduler.time+' to '+requestScheduler.endTime+'.':'Booking scheduled and confirmed. The new trip has been added to '+displayDate(date)+' schedule.');await load(date);window.dispatchEvent(new Event('services-updated'));}catch(e){setMessage((e as Error).message);}finally{setSaving(false);}}
 function openAssignment(item:any,type:'vessel'|'crew'|'gopro'|'drone'){setMessage('');setAssignment({type,item,vesselId:item.vesselId||'',goproId:item.goproId||'',droneId:item.droneId||'',crewIds:[...(item.crewIds||[])],guideIds:[...(item.guideIds||[])]});}
 function openAccessories(item:any,tripNumber?:number){setMessage('');setEditor({...item,tripNumber:tripNumber||item.tripNumber||'',priceCents:Number(item.priceCents)||0,crewIds:item.crewIds||[],guideIds:item.guideIds||[],focusSection:'accessories'});}
 async function saveAssignment(e:React.FormEvent){
  e.preventDefault();if(!assignment||saving)return;
  if(assignment.type==='crew'){
   if(!assignment.crewIds?.length){setMessage('Select at least one crew member before saving.');return;}
   const confirmed=guidePax(assignment.item),required=requiredExcursionGuides(confirmed),assigned=assignedGuideCount(assignment.guideIds||[],assignment.crewIds||[],crewPool);
   if(assigned<required){setMessage('This trip has '+confirmed+' confirmed passengers. Assign at least '+required+' crew members before saving.');return;}
  }
  if(assignment.type==='vessel'&&!assignment.vesselId){setMessage('Choose a vessel before saving.');return;}
  if(assignment.type==='gopro'&&!assignment.goproId){setMessage('Choose a GoPro before saving.');return;}
  if(assignment.type==='drone'&&!assignment.droneId){setMessage('Choose a drone before saving.');return;}
  setSaving(true);setMessage('');
  try{
   const base=schedules.find(s=>s.id===assignment.item.id)||assignment.item;
   const group=base.sharedBoatKey?sharedBoatGroups[base.sharedBoatKey]:null;
   const grouped=group?.scheduleIds?.length>1?schedules.filter((s:any)=>group.scheduleIds.includes(s.id)):[base];
   const targets=assignment.type==='gopro'?grouped.filter((s:any)=>isSnorkelingTrip(s.name)):assignment.type==='drone'?grouped.filter((s:any)=>isDroneRequiredTrip(s.name)):grouped;
   for(const item of targets){
    const update={...item,crewIds:assignment.type==='crew'?assignment.crewIds:(item.crewIds||[]),guideIds:assignment.type==='crew'?assignment.guideIds:(item.guideIds||[]),vesselId:assignment.type==='vessel'?assignment.vesselId:(item.vesselId||''),goproId:assignment.type==='gopro'?assignment.goproId:(item.goproId||''),droneId:assignment.type==='drone'?assignment.droneId:(item.droneId||'')};
    const r=await fetch('/api/excursion-schedules',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(update)}),d:any=await r.json();
    if(!r.ok)throw Error(d.error||'Could not update assignment');
   }
   setMessage(assignment.type==='crew'?'Crew and guides assigned.':assignment.type==='gopro'?'GoPro assigned to the snorkeling vessel.':assignment.type==='drone'?'Drone assigned to the trip.':'Vessel assigned.');
   setAssignment(null);await load(date);
  }catch(e){setMessage((e as Error).message);await load(date,true);}
  finally{setSaving(false);}
 }
 const singleCombinationOptions=menu.filter((item:any)=>item.category==='single'&&item.active!==false);
 function selectCombination(id:string){
  const current=menuEditor.componentIds||[],ids=current.includes(id)?current.filter((value:string)=>value!==id):[...current,id];
  if(ids.length>3)return;
  const selected=ids.map((value:string)=>menu.find((item:any)=>item.id===value));
  const quote=ids.length>=2?combinedExcursionQuote(ids,menu):null;
  setMenuEditor({...menuEditor,componentIds:ids,pricingUnit:'guest',name:selected.map((item:any)=>item.name).join(' + '),scheduleName:selected.map((item:any)=>item.scheduleName||item.name).join(' + '),cents:quote?.cents||0});
 }
 function openMenuEditor(item?:any){setMessage('');setMenuEditor(item?{...item,cents:Number(item.cents)||0,pricingUnit:item.pricingUnit==='couple'?'couple':'guest',youtubeUrl:item.youtubeUrl||'',longDetail:item.longDetail||'',galleryUrls:Array.isArray(item.galleryUrls)?item.galleryUrls:[]}:{id:'',name:'',cents:0,publishedToWebsite:false,category:'single',pricingUnit:'guest',detail:'',longDetail:'',youtubeUrl:'',galleryUrls:[],active:true});}
 async function toggleWebsitePublication(item:any){if(saving)return;const publish=item.publishedToWebsite===false;setSaving(true);setMessage('');try{const response=await fetch('/api/excursion-menu',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({...item,publishedToWebsite:publish})});const result=await response.json();if(!response.ok)throw Error(result.error||'Could not update website publication.');setMessage(item.name+(publish?' published on tours.nirilihotels.com.':' hidden from the public tours website.'));await loadMenu(true);window.dispatchEvent(new Event('services-updated'));}catch(error){setMessage(error instanceof Error?error.message:'Could not update website publication.');}finally{setSaving(false);}}
 async function saveMenuItem(e:React.FormEvent){e.preventDefault();if(!menuEditor||saving)return;if(menuEditor.category==='combined'&&(menuEditor.componentIds||[]).length<2){setMessage('Select two or three single excursions.');return;}setSaving(true);setMessage('');try{const method=menuEditor.id?'PUT':'POST';const r=await fetch('/api/excursion-menu',{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(menuEditor)}),d:any=await r.json();if(!r.ok)throw Error(d.error||'Could not save excursion');setMenuEditor(null);setMessage(menuEditor.id?'Excursion updated.':'Excursion added.');await loadMenu(true);window.dispatchEvent(new Event('services-updated'));}catch(e){setMessage((e as Error).message);}finally{setSaving(false);}}
 const categoryLabel=(category:string)=>category==='combined'?'Combined Excursions':category==='special'?'Special Packages':'Single Excursions';
 const menuGroups=[
  {key:'single',title:'Single Excursions',description:'Individual activities and experiences.',items:menu.filter((item:any)=>(item.category||'single')==='single')},
  {key:'combined',title:'Combined Excursions',description:'Popular combinations and multi-activity trips.',items:menu.filter((item:any)=>item.category==='combined')},
  {key:'special',title:'Special Packages',description:'Complete package experiences and special offers.',items:menu.filter((item:any)=>item.category==='special')}
 ];
 const crewName=(id:string)=>resources.crew?.find((x:any)=>x.id===id)?.name||'Crew name unavailable';
 const vesselName=(id:string)=>resources.vessels?.find((x:any)=>x.id===id)?.name||(id?'Vessel name unavailable':'Not assigned');
 const goproName=(id:string)=>resources.gopros?.find((x:any)=>x.id===id)?.name||'Not assigned';
 const goproCondition=(id:string)=>resources.gopros?.find((x:any)=>x.id===id)?.condition||'';
 const droneName=(id:string)=>resources.drones?.find((x:any)=>x.id===id)?.name||'Not assigned';
 const droneCondition=(id:string)=>resources.drones?.find((x:any)=>x.id===id)?.condition||'';
 return <section className="booking-review excursion-scheduler excursion-operations">
  <ExcursionWeather/>

  <div className="excursion-admin-shell">
   <header className="excursion-admin-header"><small>EXCURSION OPERATIONS</small><h2>Excursion management</h2><p>Guests can book excursions for future dates. Excursion schedules are created manually by the excursion team; bookings without a schedule stay in Trips waiting to be scheduled.</p></header>
   <nav className="excursion-admin-tabs" aria-label="Excursion management sections">{tabs.map(name=><button key={name} type="button" className={tab===name?'active':''} aria-pressed={tab===name} onClick={()=>setTab(name)}>{name}</button>)}</nav>

   {tab==='Bookings'&&<ExcursionBookings/>}

   {tab==='Schedule'&&<section className="excursion-panel">
    <div className="excursion-panel-head"><div><h3>Schedule</h3><p>Create and manage excursion trips manually, including trip times, boats, crew and guest-requested trips.</p></div><div style={{display:'flex',gap:10,flexWrap:'wrap'}}>{current&&<AdminExcursionBooking key={"book-"+date} schedules={schedules} sharedBoatGroups={sharedBoatGroups} resources={resources} stays={data?.stays||[]} menu={menu} date={date} onSaved={()=>load(date)} onMessage={setMessage}/>}<button type="button" className="excursion-primary-btn" disabled={!current} onClick={createSchedule}>+ Create schedule</button>{current&&<ExcursionShareTimetable key={date} date={date} disabled={loading||saving}/>}</div></div>
    <p className="excursion-guide-notice"><strong>Guide rule: 5 or more confirmed passengers require at least 3 guides.</strong>Assign at least 3 crew members to the trip; assigned crew count as guides. Trips needing more crew are flagged below; existing bookings are kept.</p>
    {unscheduledRequests.length>0&&<section className="excursion-unscheduled-requests"><div className="excursion-unscheduled-head"><div><small>NOT SCHEDULED</small><h4>Trips waiting to be scheduled</h4><p>These bookings do not yet have a suitable trip. Create the trip here; once the booking is scheduled successfully, it is removed from this list automatically.</p></div><span>{unscheduledRequests.length} waiting</span></div><div className="excursion-unscheduled-list">{unscheduledRequests.map((req:any)=><article key={req.id}><div><strong>{req.name}</strong><p>{req.guest} · {req.inHouse?'In-house':'Walk-in'}{req.room?' · Room '+req.room:''} · {req.quantity} guest{req.quantity===1?'':'s'} · {req.adults} adult{req.adults===1?'':'s'} · {req.children} child{req.children===1?'':'ren'} · {req.infants} under 3</p><small>{displayDate(req.date)} · {money(req.quotedCents)} total{req.privateBoatRequested?' · PRIVATE BOAT +$50':''}{req.preferredTime?' · '+(req.alreadyConfirmed?'Booked':'Suggested')+' '+req.preferredTime+(req.preferredEndTime?'–'+req.preferredEndTime:''):''}{req.alreadyConfirmed?' · CONFIRMED – needs trip assignment':''}{req.buggyRequested?' · Buggy '+(req.inHouse?'included':'requested'):''}{req.notes?' · '+req.notes:''}</small></div><div className="excursion-request-actions"><button type="button" className="excursion-secondary-btn" disabled={requestBusy===req.id} onClick={()=>rejectUnscheduledRequest(req)}>{requestBusy===req.id?'Removing…':'Reject'}</button>{!req.privateBoatRequested&&!isRomanticBeachDinner(req)&&<button type="button" className="excursion-secondary-btn" disabled={requestBusy===req.id} onClick={()=>{setAssignExisting(req);setAssignTripId('');setMessage('');}}>Assign trip</button>}<button type="button" className="excursion-primary-btn" disabled={requestBusy===req.id} onClick={()=>openRequestScheduler(req)}>{isRomanticBeachDinner(req)?'Confirm dinner':req.privateBoatRequested?'Create private trip':'Create schedule'}</button></div></article>)}</div></section>}
    <div className="excursion-schedule-tools"><button type="button" aria-label="Show previous excursion schedule day" onClick={()=>moveScheduleDate(-1)}>← Previous day</button><label>Date<DateFieldDMY value={date} onChange={selectScheduleDate} ariaLabel="Schedule date"/></label><button type="button" aria-label="Show next excursion schedule day" onClick={()=>moveScheduleDate(1)}>Next day →</button></div>
    {message&&<p className="excursion-schedule-message" role="status">{message}</p>}
    {crewTripRequests.length>0&&<section className="crew-trip-admin-requests"><div className="crew-trip-admin-head"><div><small>CREW REQUESTS</small><h4>Crew unable to attend</h4><p>A leave request can only be approved after Admin chooses an available replacement. Approval replaces the crew member immediately in the trip assignment.</p></div><span>{crewTripRequests.length} pending</span></div><div className="crew-trip-admin-list">{crewTripRequests.map((request:any)=>{const replacementChoices=crewPool.filter((member:any)=>member.active!==false&&member.active!==0&&member.id!==request.crewId&&!(request.assignedCrewIds||[]).includes(member.id));const replacementId=crewReplacements[request.id]||'';return <article key={request.id}><div className="crew-trip-admin-main"><strong>{request.crewName}</strong><h5>{request.tripNames.join(' + ')}</h5><p>{displayDate(request.date)} · {request.time}{request.endTime?'–'+request.endTime:''} · Maldives time</p><blockquote>{request.reason}</blockquote></div><div className="crew-trip-admin-actions"><label className="crew-replacement-select"><span>Replacement crew</span><select value={replacementId} disabled={crewRequestBusy===request.id} onChange={event=>setCrewReplacements({...crewReplacements,[request.id]:event.target.value})}><option value="">Choose replacement before approval</option>{replacementChoices.map((member:any)=><option key={member.id} value={member.id}>{member.name}</option>)}</select>{!replacementChoices.length&&<small>No unassigned active crew are available.</small>}</label><div className="crew-trip-admin-action-buttons"><button type="button" className="excursion-secondary-btn" disabled={crewRequestBusy===request.id} onClick={()=>reviewCrewTripRequest(request,'Declined')}>Decline</button><button type="button" className="excursion-primary-btn" disabled={crewRequestBusy===request.id||!replacementId} onClick={()=>reviewCrewTripRequest(request,'Approved')}>{crewRequestBusy===request.id?'Saving…':'Approve & replace'}</button></div></div></article>})}</div></section>}

    {current?.warning&&<p role="status" className="excursion-schedule-message">{current.warning}</p>}
    {loadError?<div role="alert" className="excursion-empty-state">
     <strong>Could not load the schedule for {displayDate(date)}</strong>
     <p>{loadError}</p>
     <button type="button" className="excursion-primary-btn" onClick={()=>void load(date)}>Retry schedule</button>
    </div>:loading?<div className="excursion-empty-state" role="status"><strong>Loading schedule for {displayDate(date)}…</strong></div>:schedules.length?<div className="excursion-timetable"><div className="excursion-timetable-head"><span>Trip</span><span>Guests</span><span>Actions</span></div><div className="excursion-day-list">{schedules.map((item:any,index:number)=>{const group=item.sharedBoatKey?sharedBoatGroups[item.sharedBoatKey]:null;const shared=!!group&&group.scheduleIds?.length>1;const booked=shared?group.bookedPax:(item.bookedPax||0);const pending=shared?group.pendingPax:(item.pendingPax||0);const capacity=shared?group.capacity:item.capacity;const full=booked>=capacity;const requests=item.requests||[],extra=item.extraVesselBookings||[];return <article key={item.id} className={(item.status==='Closed'?'is-closed ':'')+(item.status==='Cancelled'?'is-cancelled ':'')+(shared?'is-shared-boat ':'')+(full?'is-full':'')}>
     <div className="excursion-trip-cell excursion-trip-summary"><div className="excursion-trip-top"><div className="excursion-trip-identity"><span className="excursion-trip-number">Trip {index+1}</span><strong className="excursion-trip-name">{item.name}</strong></div><div className="excursion-trip-time-range"><div><small>Departure</small><strong>{item.time}</strong></div><span aria-hidden="true">→</span><div><small>End</small><strong>{item.endTime||'—'}</strong></div></div></div><div className="excursion-trip-badges"><span>{item.status}</span><span className="excursion-trip-status-badge">{item.tripStatus||'Excursion scheduled'}</span>{shared&&<span className="shared-boat-badge">Same boat</span>}{item.privateTrip&&<span className="private-trip-badge">Private boat</span>}{requests.length>0&&<span className="request-badge">{requests.length} request{requests.length===1?'':'s'} waiting</span>}</div><div className="excursion-trip-ops"><button type="button" className="excursion-trip-op-button" disabled={item.status==='Cancelled'} onClick={()=>openAssignment(item,'vessel')}><small>Vessel</small><strong>{item.vesselLabel||vesselName(item.vesselId)}</strong><span className="excursion-trip-op-hint">{item.status==='Cancelled'?'Cancelled':'Tap to assign'}</span></button><button type="button" className="excursion-trip-op-button" disabled={item.status==='Cancelled'} onClick={()=>openAssignment(item,'crew')}><small>Crew</small><strong>{item.crewIds?.length?item.crewIds.map((id:string,index:number)=>item.crewLabels?.[index]||crewName(id)).join(', '):'—'}</strong>{item.crewReplacementNeeded&&<em>Replacement needed</em>}{item.guideRule?.requiredGuides>0&&<em>{item.guideRule.assignedGuides}/{item.guideRule.requiredGuides} guides</em>}<span className="excursion-trip-op-hint">{item.status==='Cancelled'?'Cancelled':'Tap to assign'}</span></button><button type="button" className="excursion-trip-op-button" disabled={item.status==='Cancelled'} onClick={()=>openAccessories(item,index+1)}><small>Accessories</small><div className="excursion-trip-accessories">{isSnorkelingTrip(item.name)?<span className={item.goproId&&goproCondition(item.goproId)==='Available'?'':'missing'}>GoPro: {item.goproId?goproName(item.goproId):'—'}</span>:null}{isDroneRequiredTrip(item.name)?<span className={item.droneId&&droneCondition(item.droneId)==='Available'?'':'missing'}>Drone: {item.droneId?droneName(item.droneId):'—'}</span>:null}{!isSnorkelingTrip(item.name)&&!isDroneRequiredTrip(item.name)&&<span>Not required</span>}</div><span className="excursion-trip-op-hint">{item.status==='Cancelled'?'Cancelled':'Tap to manage'}</span></button><div><small>Capacity</small><strong>{booked} / {capacity}</strong>{pending>0&&<em>{pending} pending</em>}</div></div>{shared&&<small className="shared-capacity-note">This departure shares one vessel and capacity with another excursion.</small>}{item.returnTime&&<p className="resort-return-time"><strong>Return pickup:</strong> {item.returnTime}</p>}{item.status==='Cancelled'&&item.cancellationReason&&<p className="excursion-cancellation-reason"><strong>Cancelled:</strong> {item.cancellationReason}</p>}{item.notes&&<p className="excursion-trip-notes">{item.notes}</p>}</div>
     <div className="excursion-pax-cell excursion-guest-names-cell">{item.guestNames?.length?<div className="excursion-scheduled-guests">{item.guestNames.map((name:string,guestIndex:number)=><span key={guestIndex}>{name}</span>)}</div>:<small>No scheduled guests</small>}{pending>0&&<small>{pending} pending</small>}</div>
     <div className="excursion-day-actions">{item.status!=='Cancelled'&&<AdminExcursionBooking schedules={schedules} sharedBoatGroups={sharedBoatGroups} resources={resources} stays={data?.stays||[]} menu={menu} date={date} initialScheduleId={item.id} triggerLabel="Book" onSaved={()=>load(date)} onMessage={setMessage}/>}<button type="button" className="excursion-secondary-btn" disabled={item.status==='Cancelled'} onClick={()=>editSchedule(item,index+1)}>Edit trip</button>{item.status==='Cancelled'?<button type="button" className="excursion-cancelled-btn" disabled>Cancelled</button>:<button type="button" className="excursion-delete-btn" disabled={saving} onClick={()=>openCancelSchedule(item)}>Cancel</button>}<ExcursionGuestListButton scheduleId={item.id} tripName={item.name} date={item.date}/></div>
     {(extra.length>0||requests.length>0)&&<div className="excursion-row-detail">{extra.length>0&&<div className="extra-vessel-list">{extra.map((b:any)=><div key={b.id}><strong>Extra vessel: {b.vessel||vesselName(b.vesselId)}</strong> · {b.quantity} pax · {b.guest} · Room {b.room}</div>)}</div>}{requests.length>0&&<div className="excursion-request-list">{requests.map((req:any)=>{const choices=availableVessels.filter((v:any)=>v.id!==item.vesselId);return <div key={req.id} className="excursion-request-card"><div><strong>{req.guest} · Room {req.room}</strong><div>{req.name} · {req.quantity} seat{req.quantity===1?'':'s'} requested · {req.adults} adult{req.adults===1?'':'s'} · {req.children} child{req.children===1?'':'ren'} · {req.infants} under 3 · OVER CAPACITY REQUEST{req.buggyRequested?' · '+(req.inHouse?'BUGGY PICKUP INCLUDED':'BUGGY PICKUP REQUESTED'):''}{req.notes?' · '+req.notes:''}</div><small>Matched to this scheduled departure. Approval requires assigning a new vessel.</small></div><div className="excursion-request-actions"><select aria-label={'New vessel for '+req.guest} value={requestVessels[req.id]||''} onChange={e=>setRequestVessels(v=>({...v,[req.id]:e.target.value}))}><option value="">Assign new vessel</option>{choices.map((v:any)=><option key={v.id} value={v.id}>{v.name}</option>)}</select><button type="button" className="excursion-secondary-btn" disabled={requestBusy===req.id} onClick={()=>decideRequest(req.id,'Declined')}>Decline</button><button type="button" className="excursion-primary-btn" disabled={requestBusy===req.id||!requestVessels[req.id]} onClick={()=>decideRequest(req.id,'Approved')}>{requestBusy===req.id?'Saving…':'Approve'}</button></div></div>})}</div>}</div>}
    </article>})}</div></div>:<div className="excursion-empty-state"><strong>No scheduled trips for this date</strong><p>Use Create schedule to choose the excursion, departure time, vessel and available crew members.</p></div>}
   </section>}

   {tab==='Excursion menu'&&<section className="excursion-panel"><div className="excursion-panel-head"><div><h3>Excursion menu</h3><p>Manage excursion names, prices, guest-facing categories, YouTube videos and full excursion details.</p></div><button type="button" className="excursion-primary-btn" onClick={()=>openMenuEditor()}>+ Add excursion</button></div>{message&&<p className="excursion-schedule-message" role="status">{message}</p>}{menu.length?<div className="excursion-menu-groups">{menuGroups.map(group=><section className={'excursion-menu-group '+group.key} key={group.key}><header className="excursion-menu-group-head"><div><h4>{group.title}</h4><p>{group.description}</p></div><span>{group.items.length} item{group.items.length===1?'':'s'}</span></header>{group.items.length?<div className="excursion-menu-grid">{group.items.map((item:any)=><article className="excursion-menu-card" key={item.id}>{Array.isArray(item.galleryUrls)&&item.galleryUrls.length>0&&<div className="excursion-menu-card-gallery"><img src={item.galleryUrls[0]} alt={item.name+' cover'}/>{item.galleryUrls.length>1&&<span>+{item.galleryUrls.length-1} photos</span>}</div>}<div className="excursion-menu-card-top"><div><h4>{item.name}</h4><p>{item.detail||'Available for scheduling'}</p>{item.youtubeUrl&&<small className="excursion-video-linked">Video on main website</small>}{Array.isArray(item.galleryUrls)&&item.galleryUrls.length>0&&<small className="excursion-gallery-linked">{item.galleryUrls.length} gallery photo{item.galleryUrls.length===1?'':'s'}</small>}</div><span className="excursion-price-pill">{money(item.cents)} / {item.pricingUnit==='couple'?'couple':'guest'}</span></div><div className="excursion-menu-card-actions excursion-publish-actions"><div className="excursion-publication-row"><span className={"excursion-published-state "+(item.publishedToWebsite===false?"is-unpublished":"is-published")} role="status">{item.publishedToWebsite===false?"Not published":"Published on website"}</span><button type="button" className="excursion-primary-btn excursion-publish-btn" disabled={saving} onClick={()=>void toggleWebsitePublication(item)}>{item.publishedToWebsite===false?"Publish to website":"Unpublish"}</button></div><div className="excursion-card-button-row"><a className="excursion-secondary-btn" href={'https://tours.nirilihotels.com/book/excursions/details/'+encodeURIComponent(item.id)} target="_blank" rel="noopener noreferrer" aria-label={"View "+item.name+" on tours website"}>View website</a><button type="button" className="excursion-secondary-btn" onClick={()=>openMenuEditor(item)}>Edit</button>{canRemoveMenu&&<button type="button" className="excursion-secondary-btn" disabled={saving} onClick={()=>void removeMenuItem(item)}>Remove</button>}</div></div></article>)}</div>:<div className="excursion-menu-group-empty">No {group.title.toLowerCase()} added yet.</div>}</section>)}</div>:<div className="excursion-empty-state"><strong>No excursions added yet</strong><p>Add excursion names, prices and categories here.</p></div>}</section>}
   {tab==='Crew members'&&<section className="excursion-panel"><div className="excursion-panel-head"><div><h3>Crew members</h3><p>Manage excursion crew accounts, availability, assignments and live location sharing.</p></div><button type="button" className="excursion-primary-btn" disabled={!canAddCrew} onClick={()=>{setMessage('');setAddingCrew(true)}}>+ Add crew member</button></div>{message&&<p className="excursion-schedule-message" role="status">{message}</p>}{canAddCrew&&<CrewLocationAdmin/>}{!canAddCrew&&<p role="status">Only Admin or an Excursions Manager can manage crew members.</p>}{crewPool.length?<div className="excursion-menu-grid">{crewPool.map((crew:any)=>{const active=crew.active!==false&&crew.active!==0;return <article className={'excursion-menu-card crew-member-card '+(active?'':'crew-inactive')} key={crew.id}><div className="excursion-menu-card-top"><div><h4>{crew.name}</h4><p>Crew member{crew.username?' · Login: '+crew.username:''}</p></div><span className={'excursion-price-pill '+(active?'':'inactive')}>{active?'Active':'Inactive'}</span></div><div className="excursion-menu-card-actions crew-member-actions"><button type="button" className="excursion-secondary-btn crew-action-btn" disabled={!canAddCrew||saving} onClick={()=>{setMessage('');setManagingCrew(crew)}}>Manage & history</button><button type="button" className="excursion-remove-crew-btn crew-action-btn" disabled={!canAddCrew||saving} onClick={()=>removeCrewMember(crew)}>Remove crew</button></div></article>})}</div>:<div className="excursion-empty-state"><strong>No crew members added yet</strong><p>Add crew users here. Crew availability and leave will be used when assigning the daily schedule.</p></div>}</section>}
   {tab==='Vessels'&&<ExcursionVessels data={data}/>} 
   {tab==='Accessories'&&<section className="excursion-accessories-panel" aria-label="Excursion accessories"><div className="excursion-accessories-heading"><small>EXCURSION ACCESSORIES</small><h3>Accessories</h3><p>Manage GoPros and drones used for excursion operations from one place.</p></div><div className="excursion-accessories-sections"><ExcursionGoPros data={data}/><ExcursionDrones data={data}/></div></section>} 
  </div>

  {addingCrew&&<ExcursionCrewForm crew={crewPool} canManage={canAddCrew} onClose={()=>setAddingCrew(false)} onSave={async input=>{if(!canAddCrew||!mutate)throw Error('Only Admin or an Excursions Manager can add crew members.');const result=await mutate({action:'excursion-resource',resourceType:'crew',name:input.name,username:input.username,password:input.password});const login=result?.generatedCrewLogin;if(login)setCrewLogin(login);setMessage(login?input.name+' added with the username and password chosen by Admin or the Excursions Manager.':input.name+' added to the crew list.');setAddingCrew(false);return result;}}/>}

  {managingCrew&&<ExcursionCrewManage crew={managingCrew} allCrew={crewPool} canManage={canAddCrew} onClose={()=>setManagingCrew(null)} onSave={async update=>{if(!canAddCrew||!mutate)throw Error('Only Admin or an Excursions Manager can manage crew members.');await mutate({action:'excursion-crew-update',crewId:managingCrew.id,...update});setMessage(update.name+' updated.');setManagingCrew(null);}}/>}

  {crewLogin&&<div className="excursion-schedule-overlay" role="presentation"><section className="excursion-schedule-dialog crew-login-dialog" role="dialog" aria-modal="true" aria-labelledby="crew-login-title"><header><div><small>CREW LOGIN CREATED</small><h3 id="crew-login-title">{crewLogin.name}</h3><p>These are the username and password chosen by Admin or the Excursions Manager. Share them with the crew member so they can open the Crew Member portal and share live location with Admin.</p></div><button type="button" className="excursion-dialog-close" onClick={()=>setCrewLogin(null)} aria-label="Close">×</button></header><div className="crew-login-details"><div><span>Username</span><strong>{crewLogin.username}</strong></div><div><span>Password</span><strong>{crewLogin.password}</strong></div><div><span>Role</span><strong>Crew Member</strong></div></div><p className="crew-login-note">The password can also be managed later from Admin → Users & access.</p><footer><button type="button" className="excursion-secondary-btn" onClick={async()=>{try{await navigator.clipboard.writeText('Username: '+crewLogin.username+'\nPassword: '+crewLogin.password);setMessage('Crew login copied.');}catch{setMessage('Copy unavailable.');}}}>Copy login</button><button type="button" className="excursion-primary-btn" onClick={()=>shareCrewLogin(crewLogin)}>Share login details</button><button type="button" className="excursion-secondary-btn" onClick={()=>setCrewLogin(null)}>Done</button></footer></section></div>}

  {cancelSchedule&&<div className="excursion-schedule-overlay" role="presentation"><form className="excursion-schedule-dialog excursion-cancel-dialog" onSubmit={submitCancelSchedule}><header><div><small>CANCEL EXCURSION</small><h3>Cancel {cancelSchedule.item.name}</h3><p>{displayDate(cancelSchedule.item.date)} · {cancelSchedule.item.time} · Maldives time</p></div><button type="button" className="excursion-dialog-close" disabled={saving} onClick={()=>setCancelSchedule(null)} aria-label="Close">×</button></header><div className="excursion-cancel-warning"><strong>This keeps the excursion in the timetable as Cancelled.</strong><p>Confirmed and pending bookings linked to this excursion will be cancelled and their excursion charges removed. Other excursions sharing the same boat are not cancelled.</p></div><label className="excursion-cancel-reason">Cancellation reason<textarea required autoFocus rows={4} maxLength={500} placeholder="Example: Weather conditions are unsafe for this excursion." value={cancelSchedule.reason} onChange={e=>setCancelSchedule({...cancelSchedule,reason:e.target.value})}/><small>{String(cancelSchedule.reason||'').length} / 500 characters</small></label><p className="excursion-dialog-message" role="status">{message}</p><footer><button type="button" className="excursion-secondary-btn" disabled={saving} onClick={()=>setCancelSchedule(null)}>Keep excursion</button><button type="submit" className="excursion-cancel-confirm" disabled={saving||!String(cancelSchedule.reason||'').trim()}>{saving?'Cancelling…':'Confirm cancellation'}</button></footer></form></div>}

  {assignExisting&&<div className="excursion-schedule-overlay" role="presentation"><section className="excursion-schedule-dialog" role="dialog" aria-modal="true" aria-label="Assign existing trip"><header><div><small>EXISTING SCHEDULE</small><h3>Assign to scheduled trip</h3><p>{assignExisting.name} · {assignExisting.guest} · {assignExisting.quantity} guests · {displayDate(assignExisting.date)}</p></div><button type="button" className="excursion-dialog-close" onClick={()=>setAssignExisting(null)} aria-label="Close">×</button></header><label style={{display:'grid',gap:8,margin:'18px 0'}}>Available scheduled trips<select value={assignTripId} onChange={e=>setAssignTripId(e.target.value)}><option value="">Choose a compatible trip</option>{schedules.filter((s:any)=>s.date===assignExisting.date&&s.status==='Open'&&scheduleCanServeRequest(assignExisting.name,s.name)&&Number(s.remainingSeats)>=Number(assignExisting.quantity)).map((s:any)=><option key={s.id} value={s.id}>{s.name} · {s.time} · {s.remainingSeats} seats available</option>)}</select></label><p>Only trips covering every booked activity with enough seats can be assigned. Availability is checked again when saving.</p>{!schedules.some((s:any)=>s.date===assignExisting.date&&s.status==='Open'&&scheduleCanServeRequest(assignExisting.name,s.name)&&Number(s.remainingSeats)>=Number(assignExisting.quantity))&&<div className="excursion-request-summary" role="status"><strong>No compatible scheduled trip available</strong><p>Existing trips may cover only part of this booking, be full, or be closed. A combined excursion must cover all booked activities. Create a matching trip instead of assigning guests to an incomplete excursion.</p>{schedules.filter((s:any)=>s.date===assignExisting.date&&s.status!=='Cancelled').map((s:any)=><p key={s.id}><strong>{s.name}</strong> · {s.time} · {Number(s.remainingSeats)||0} seats — {scheduleCanServeRequest(assignExisting.name,s.name)?'Not enough available seats':'Does not include every booked activity'}</p>)}<button type="button" className="excursion-primary-btn" onClick={()=>{const request=assignExisting;setAssignExisting(null);setAssignTripId('');openRequestScheduler(request);}}>Create matching trip</button></div>}<p className="excursion-dialog-message" role="status">{message}</p><footer><button className="excursion-secondary-btn" type="button" onClick={()=>setAssignExisting(null)}>Back</button><button className="excursion-primary-btn" type="button" disabled={!assignTripId||!!requestBusy} onClick={()=>void assignExistingTrip()}>{requestBusy?'Assigning…':'Confirm assignment'}</button></footer></section></div>}

  {requestScheduler&&<div className="excursion-schedule-overlay" role="presentation"><form className="excursion-schedule-dialog" onSubmit={saveRequestSchedule}><header><div><small>BOOKING REQUEST</small><h3>{requestScheduler.dinnerService?'Confirm Romantic Beach Dinner':'Schedule '+requestScheduler.request.name}</h3><p>{requestScheduler.request.guest} · {requestScheduler.request.quantity} guest{requestScheduler.request.quantity===1?'':'s'} · {displayDate(requestScheduler.request.date)}</p></div><button type="button" className="excursion-dialog-close" onClick={()=>setRequestScheduler(null)} aria-label="Close">×</button></header>{requestScheduler.dinnerService?<><div className="excursion-request-summary romantic-dinner-summary"><strong>Romantic dinner service — no excursion trip required</strong><p>Assign the dinner time, then confirm the booking. No vessel, boat capacity, excursion crew or guides are required.</p></div><div className="romantic-dinner-logistics"><div><span>Date</span><strong>{displayDate(requestScheduler.request.date)}</strong></div><label className="romantic-dinner-time"><span>Dinner time</span><TimeField24 required value={requestScheduler.time} onChange={e=>setRequestScheduler({...requestScheduler,time:e.target.value})}/></label><div><span>Guests</span><strong>{requestScheduler.request.quantity}</strong></div><div><span>Buggy</span><strong>{requestScheduler.request.buggyRequested?'Round trip requested':'Not requested'}</strong></div></div>{requestScheduler.request.buggyRequested&&<p className="romantic-dinner-buggy-note"><strong>Buggy round trip:</strong> The buggy pickup is planned 15 minutes before the dinner time, then the driver will take the guest to the dinner location, collect them again after dinner, and return them to the hotel.</p>}</>:<><div className="excursion-request-summary"><strong>Confirm this booking by creating a new trip</strong><p>Once saved, the guest will see the booking as Confirmed and this trip will appear in the selected day's schedule.</p></div><div className="excursion-schedule-form-grid"><label>Date<input value={displayDate(requestScheduler.request.date)} disabled/></label><label>Departure time<TimeField24 required value={requestScheduler.time} onChange={e=>setRequestScheduler({...requestScheduler,time:e.target.value,endTime:inferTripEndTime(requestScheduler.request.name,e.target.value)||requestScheduler.endTime})}/></label>{requestScheduler.resortVisit?<label>Return pickup / trip end<TimeField24 required value={requestScheduler.returnTime} onChange={e=>setRequestScheduler({...requestScheduler,returnTime:e.target.value,endTime:e.target.value})}/><small>Time the vessel must return to the resort to pick the guests up.</small></label>:<label>Trip end time<TimeField24 required value={requestScheduler.endTime} onChange={e=>setRequestScheduler({...requestScheduler,endTime:e.target.value})}/><small>The vessel becomes available for another trip at this time.</small></label>}<label>Vessel<select required value={requestScheduler.vesselId} onChange={e=>{const vessel=(resources.vessels||[]).find((v:any)=>v.id===e.target.value);setRequestScheduler({...requestScheduler,vesselId:e.target.value,capacity:Math.max(Number(requestScheduler.request.quantity)||1,Number(vessel?.capacity)||requestScheduler.capacity||6)})}}><option value="">Choose vessel</option>{availableVessels.map((v:any)=><option key={v.id} value={v.id}>{v.name}{v.capacity?' · '+v.capacity+' pax':''}</option>)}</select></label>{isSnorkelingTrip(requestScheduler.request.name)&&<label>GoPro<select required value={requestScheduler.goproId||''} onChange={e=>setRequestScheduler({...requestScheduler,goproId:e.target.value})}><option value="">Choose GoPro</option>{availableGoPros.map((g:any)=><option key={g.id} value={g.id}>{g.name}</option>)}</select><small>Required for this snorkeling trip.</small></label>}{isDroneRequiredTrip(requestScheduler.request.name)&&<label>Drone<select required value={requestScheduler.droneId||''} onChange={e=>setRequestScheduler({...requestScheduler,droneId:e.target.value})}><option value="">Choose drone</option>{availableDrones.map((d:any)=><option key={d.id} value={d.id}>{d.name}</option>)}</select><small>Required for Shark snorkeling and Sandbank trips.</small></label>}<label>Boat capacity<input required type="number" min={Math.max(1,Number(requestScheduler.request.quantity)||1)} max={100} value={requestScheduler.capacity} onChange={e=>setRequestScheduler({...requestScheduler,capacity:Number(e.target.value)})}/></label></div><ExcursionGuidePicker crew={crewForTrip({...requestScheduler,date:requestScheduler.request.date,name:requestScheduler.request.name})} crewIds={requestScheduler.crewIds||[]} guideIds={requestScheduler.guideIds||[]} confirmedPax={Number(requestScheduler.request.quantity)||0} onChange={(crewIds,guideIds)=>setRequestScheduler({...requestScheduler,crewIds,guideIds})}/></>}<p className="excursion-dialog-message" role="status">{message}</p><footer><button type="button" className="excursion-secondary-btn" onClick={()=>setRequestScheduler(null)}>Cancel</button><button type="submit" className="excursion-primary-btn" disabled={saving||(requestScheduler.dinnerService?!requestScheduler.time:(!requestScheduler.vesselId||isSnorkelingTrip(requestScheduler.request.name)&&!requestScheduler.goproId||isDroneRequiredTrip(requestScheduler.request.name)&&!requestScheduler.droneId||!requestScheduler.endTime||requestScheduler.resortVisit&&!requestScheduler.returnTime||requestNeedsGuides(requestScheduler.request)))}>{saving?(requestScheduler.dinnerService?'Confirming…':'Scheduling…'):(requestScheduler.dinnerService?'Confirm dinner booking':'Schedule & confirm')}</button></footer></form></div>}

  {menuEditor&&<div className="excursion-schedule-overlay" role="presentation"><form className="excursion-schedule-dialog" onSubmit={saveMenuItem}><header><div><small>EXCURSION MENU</small><h3>{menuEditor.id?'Edit excursion':'Add excursion'}</h3><p>Set the guest-facing category, price and description.</p></div><button type="button" className="excursion-dialog-close" onClick={()=>setMenuEditor(null)} aria-label="Close">×</button></header><div className="excursion-schedule-form-grid"><label className="full">Excursion name<input required maxLength={180} value={menuEditor.name} onChange={e=>setMenuEditor({...menuEditor,name:e.target.value})}/></label><label>Category<select value={menuEditor.category||'single'} onChange={e=>setMenuEditor({...menuEditor,category:e.target.value,componentIds:[],scheduleName:menuEditor.name,...(e.target.value==='combined'?{pricingUnit:'guest',cents:0}:{})})}><option value="single">Single Excursions</option><option value="combined">Combined Excursions</option><option value="special">Special Packages</option></select></label><label>Price basis<select disabled={menuEditor.category==='combined'} value={menuEditor.pricingUnit||'guest'} onChange={e=>setMenuEditor({...menuEditor,pricingUnit:e.target.value})}><option value="guest">Per guest</option><option value="couple">Per couple</option></select></label>{menuEditor.category==='combined'&&<fieldset className="full" style={{border:'1px solid #d7e3eb',borderRadius:12,padding:16}}><legend>Choose 2 or 3 single excursions</legend><p>2 excursions: total − $10. 3 excursions: total − $20 per guest.</p><div style={{display:'grid',gap:8}}>{singleCombinationOptions.map((item:any)=>{const selected=(menuEditor.componentIds||[]).includes(item.id),unavailable=item.pricingUnit==='couple'||!item.cents;return <label key={item.id} style={{display:'flex',alignItems:'center',gap:10}}><input type="checkbox" style={{width:20,height:20}} checked={selected} disabled={unavailable||(!selected&&(menuEditor.componentIds||[]).length>=3)} onChange={()=>selectCombination(item.id)}/><span>{item.name} · {money(item.cents)}{unavailable?' (per-guest price required)':''}</span></label>})}</div>{(menuEditor.componentIds||[]).length>=2&&<p role="status"><strong>{money((menuEditor.componentIds||[]).reduce((sum:number,id:string)=>sum+(Number(menu.find((item:any)=>item.id===id)?.cents)||0),0))} − {money((menuEditor.componentIds||[]).length===3?2000:1000)} = {money(menuEditor.cents)} per guest</strong></p>}{!singleCombinationOptions.length&&<p>Add single excursions first.</p>}</fieldset>}<label>Price (USD)<input readOnly={menuEditor.category==='combined'} required type="number" min={0} max={10000} step="0.01" value={(Number(menuEditor.cents)||0)/100} onChange={e=>setMenuEditor({...menuEditor,cents:Math.round(Number(e.target.value||0)*100)})}/></label><label className="full">Short description<textarea rows={3} maxLength={1000} value={menuEditor.detail||''} onChange={e=>setMenuEditor({...menuEditor,detail:e.target.value})}/><small>Shown on excursion cards.</small></label><label className="full">Main website YouTube video link (optional)<input type="url" maxLength={500} placeholder="https://www.youtube.com/watch?v=..." value={menuEditor.youtubeUrl||''} onChange={e=>setMenuEditor({...menuEditor,youtubeUrl:e.target.value})}/><small>Paste a YouTube video link to publish the video on the main Nirili Hotel website’s excursion detail page.</small></label><label className="full">Detailed excursion information<textarea rows={8} maxLength={8000} placeholder="Write the full excursion description, what guests can expect, what to bring, inclusions, meeting information and any important notes." value={menuEditor.longDetail||''} onChange={e=>setMenuEditor({...menuEditor,longDetail:e.target.value})}/><small>This appears below the video on the main website.</small></label><div className="full"><ExcursionPhotoGalleryEditor value={menuEditor.galleryUrls||[]} onChange={galleryUrls=>setMenuEditor({...menuEditor,galleryUrls})} onBusy={setGalleryBusy}/></div></div><p className="excursion-dialog-message" role="status">{message}</p><footer><button type="button" className="excursion-secondary-btn" onClick={()=>setMenuEditor(null)}>Cancel</button><button type="submit" className="excursion-primary-btn" disabled={saving||galleryBusy}>{galleryBusy?'Uploading photos…':saving?'Saving…':menuEditor.id?'Save changes':'Add excursion'}</button></footer></form></div>}

  {assignment&&<div className="excursion-schedule-overlay" role="presentation"><form className="excursion-assignment-dialog" onSubmit={saveAssignment}><header><div><small>QUICK ASSIGNMENT</small><h3>{assignment.type==='vessel'?'Assign vessel':assignment.type==='gopro'?'Assign GoPro':assignment.type==='drone'?'Assign drone':'Assign crew'}</h3><p>{assignment.item.time} · {assignment.item.name}</p></div><button type="button" className="excursion-dialog-close" onClick={()=>setAssignment(null)} aria-label="Close">×</button></header>{assignment.item.sharedBoatKey&&sharedBoatGroups[assignment.item.sharedBoatKey]?.scheduleIds?.length>1&&<p className="assignment-shared-note">This is a same-boat group. The assignment will be applied to all excursions in this shared departure.</p>}{assignment.type==='vessel'?<label>Vessel<select required value={assignment.vesselId} onChange={e=>setAssignment({...assignment,vesselId:e.target.value})}><option value="">Choose vessel</option>{(resources.vessels||[]).map((v:any)=><option key={v.id} value={v.id} disabled={(v.condition||'Available')!=='Available'}>{v.name}{v.condition&&v.condition!=='Available'?' — '+v.condition:''}</option>)}</select></label>:assignment.type==='gopro'?<label>GoPro<select required value={assignment.goproId} onChange={e=>setAssignment({...assignment,goproId:e.target.value})}><option value="">Choose GoPro</option>{(resources.gopros||[]).map((g:any)=><option key={g.id} value={g.id} disabled={(g.condition||'Available')!=='Available'}>{g.name}{g.condition&&g.condition!=='Available'?' — '+g.condition:''}</option>)}</select><small>Every snorkeling trip must have one available GoPro assigned to the vessel.</small></label>:assignment.type==='drone'?<label>Drone<select required value={assignment.droneId} onChange={e=>setAssignment({...assignment,droneId:e.target.value})}><option value="">Choose drone</option>{(resources.drones||[]).map((d:any)=><option key={d.id} value={d.id} disabled={(d.condition||'Available')!=='Available'}>{d.name}{d.condition&&d.condition!=='Available'?' — '+d.condition:''}</option>)}</select><small>Required only for Shark snorkeling and Sandbank trips.</small></label>:<ExcursionGuidePicker crew={crewForTrip(assignment.item)} crewIds={assignment.crewIds} guideIds={assignment.guideIds||[]} confirmedPax={guidePax(assignment.item)} onChange={(crewIds,guideIds)=>setAssignment({...assignment,crewIds,guideIds})}/>}<p className="excursion-dialog-message" role="alert">{message}</p><footer><button type="button" className="excursion-secondary-btn" onClick={()=>setAssignment(null)}>Cancel</button><button type="submit" className="excursion-primary-btn" disabled={saving}>{saving?'Saving…':'Save assignment'}</button></footer></form></div>}

  {editor&&<div className="excursion-schedule-overlay" role="presentation"><form className="excursion-schedule-dialog" onSubmit={saveSchedule}><header><div><small>{editor.id&&editor.tripNumber?'TRIP '+editor.tripNumber:'EXCURSION SCHEDULE'}</small><h3>{editor.id?'Edit trip':'Create scheduled excursion'}</h3><p>{editor.id?'Change the excursion, timing, vessel, accessories, crew and other operating details here.':'Create a trip and assign all operating details.'}</p></div><button type="button" className="excursion-dialog-close" onClick={()=>setEditor(null)} aria-label="Close">×</button></header><div className="excursion-schedule-form-grid"><div className="full excursion-edit-section-title"><strong>Trip details</strong><small>Excursion name, date and operating time</small></div><label>Date<DateFieldDMY required value={editor.date} disabled={!!editor.id} onChange={value=>setEditor({...editor,date:value})} ariaLabel="Excursion schedule date"/></label><label>Departure time<TimeField24 required value={editor.time} onChange={e=>setEditor({...editor,time:e.target.value,endTime:inferTripEndTime(editor.name,e.target.value)||editor.endTime})}/></label><label>End time<TimeField24 required value={editor.endTime||inferTripEndTime(editor.name,editor.time)} onChange={e=>setEditor({...editor,endTime:e.target.value})}/><small>The vessel is unavailable until this time.</small></label><div className="full" style={{minWidth:0}}><label htmlFor="schedule-excursion-name">Excursion name</label><ScheduleExcursionSelect value={editor.name||''} options={nameSuggestions} onChange={changeName}/><small>Choose any excursion available in the Excursion menu.</small></div><div className="full excursion-edit-section-title"><strong>Operations</strong><small>Assign vessel and required accessories</small></div><label>Vessel assignment<select value={editor.vesselId} onChange={e=>setEditor({...editor,vesselId:e.target.value})}><option value="">Not assigned yet</option>{(resources.vessels||[]).map((v:any)=><option key={v.id} value={v.id}>{v.name}{v.condition&&v.condition!=='Available'?' — '+v.condition:''}</option>)}</select></label>{isSnorkelingTrip(editor.name)&&<label>Accessory · GoPro<select autoFocus={editor.focusSection==='accessories'} required value={editor.goproId||''} onChange={e=>setEditor({...editor,goproId:e.target.value})}><option value="">Choose GoPro</option>{availableGoPros.map((g:any)=><option key={g.id} value={g.id}>{g.name}</option>)}</select><small>Required for every snorkeling trip.</small></label>}{isSnorkelingTrip(editor.name)&&(editor.crewIds||[]).length>=3&&<label>Accessory · Extra GoPro (optional)<select value={editor.goproId2||''} onChange={e=>setEditor({...editor,goproId2:e.target.value})}><option value="">No extra GoPro</option>{availableGoPros.filter((g:any)=>g.id!==editor.goproId).map((g:any)=><option key={g.id} value={g.id}>{g.name}</option>)}</select><small>Optional when 3 or more crew / guides are assigned.</small></label>}{isDroneRequiredTrip(editor.name)&&<label>Accessory · Drone<select autoFocus={editor.focusSection==='accessories'&&!isSnorkelingTrip(editor.name)} required value={editor.droneId||''} onChange={e=>setEditor({...editor,droneId:e.target.value})}><option value="">Choose drone</option>{availableDrones.map((d:any)=><option key={d.id} value={d.id}>{d.name}</option>)}</select><small>Required only for Shark snorkeling and Sandbank trips.</small></label>}<label>Boat capacity<input required type="number" min={1} max={100} value={editor.capacity} onChange={e=>setEditor({...editor,capacity:Number(e.target.value)})}/><small>If another excursion uses the same vessel at the same time, this capacity is shared by both excursions.</small></label><label>Price per guest (USD)<input type="number" min={0} max={10000} step="0.01" value={(Number(editor.priceCents)||0)/100} onChange={e=>setEditor({...editor,priceCents:Math.round(Number(e.target.value||0)*100)})}/><small>This amount is added to an in-house guest's main bill when the booking is confirmed.</small></label><label>Status<select value={editor.status} onChange={e=>setEditor({...editor,status:e.target.value})}><option>Open</option><option>Closed</option></select></label><label className="full">Notes<textarea maxLength={1000} rows={3} placeholder="Same boat, meeting instructions, special conditions…" value={editor.notes} onChange={e=>setEditor({...editor,notes:e.target.value})}/></label></div><div className="excursion-edit-crew-section"><div className="excursion-edit-section-title"><strong>Crew & guides</strong><small>Add or change the crew assigned to this trip.</small></div><ExcursionGuidePicker crew={crewForTrip(editor)} crewIds={editor.crewIds||[]} guideIds={editor.guideIds||[]} confirmedPax={guidePax(editor)} onChange={(crewIds,guideIds)=>setEditor({...editor,crewIds,guideIds,goproId2:crewIds.length>=3?editor.goproId2:''})}/></div><p className="excursion-dialog-message" role="status">{message}</p><footer><button type="button" className="excursion-secondary-btn" onClick={()=>setEditor(null)}>Cancel</button><button type="submit" className="excursion-primary-btn" disabled={saving||editor.status!=='Closed'&&(insufficientGuides(editor)||isSnorkelingTrip(editor.name)&&!editor.goproId||isDroneRequiredTrip(editor.name)&&!editor.droneId)}>{saving?'Saving…':editor.id?'Save changes':'Create schedule'}</button></footer></form></div>}
 </section>;
}
