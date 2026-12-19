'use client';

import {GuestEmailWarning,PartnerGuestPrice} from '../../partner-guest-price';
import {guestDiscountPercent as parseDiscount,guestPriceCents} from '../../../lib/guest-excursion-price';
import PackageTripDates from '../../package-trip-dates';
import {packageItinerary,packageSelection,type PackageDates} from '../../../lib/special-package-booking';
import {matches} from '../../../lib/portal-filters';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {ArrowRight,CalendarDays,Car,CheckCircle2,ClipboardList,MapPin,MessageCircle,Plus,Ship,ShipWheel,Trash2,X} from 'lucide-react';
import {Rides,Transfers,useTravel} from './travel';

type Agent={id:string;name:string;contactName:string;pickup:string;discountPercent:number;autoConfirm:boolean};
type Item={id:string;name:string;detail:string;cents:number;netCents:number;pricingUnit:'guest'|'couple';group:string;needsFootSizes:boolean};
type Guest={name:string;age:'adult'|'child'|'infant';feet:string};
type AvailableSchedule={id:string;name:string;date:string;time:string;endTime:string;remaining:number;items:{id:string;name:string;cents:number;pricingUnit:string;needsFootSizes:boolean}[]};
type EditableTrip={id:string;name:string;date:string;guestNames:string[];guestCategories:string[];footSizes:(number|null)[];email:string;phone:string;pickup:string;room:string;notes:string;fixedCount:boolean};
type Booking={
 editableTrips?:EditableTrip[];
 ref:string;excursion:string;date:string;time:string;endTime:string;status:'Confirmed'|'Pending'|'Cancelled'|'Declined';
 cancelRequested:boolean;leadGuest:string;guestNames:string[];guests:number;adults:number;children:number;infants:number;
 pickup:string;room:string;phone:string;agentReference:string;notes:string;netCents:number;publicCents:number;guestCents?:number;guestDiscountPercent?:number;paidCents:number;balanceCents:number;createdAt:string;
 segments:{id:string;name:string;date:string;time:string;status:string}[];
};

const money=(cents:number)=>'$'+(Math.max(0,cents)/100).toFixed(cents%100?2:0);
const niceDate=(d:string)=>d?new Date(d+'T00:00:00Z').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}):'';
const newGuest=():Guest=>({name:'',age:'adult',feet:''});
// Same rule as the booking engine: under 3 free, 3–11 half price, couples priced per pair.
function priceFor(unit:number,pricingUnit:string,guests:Guest[]){
 const adults=guests.filter(g=>g.age==='adult').length,children=guests.filter(g=>g.age==='child').length;
 return pricingUnit==='couple'?unit*Math.ceil(Math.max(1,guests.length)/2):Math.round(unit*(adults+children*.5));
}
const statusClass=(b:Booking)=>b.cancelRequested?'is-request':'is-'+b.status.toLowerCase();
const statusLabel=(b:Booking)=>b.cancelRequested?'Cancellation requested':b.status==='Pending'?'Awaiting confirmation':b.status;
function voucher(b:{ref:string;excursion:string;date:string;time?:string;pickup?:string;guests:number;segments?:{name:string;date:string;time?:string;status?:string}[]},agent:Agent){
 const itinerary=b.segments?.map(s=>s.name+' · '+niceDate(s.date)+(s.time?' · '+s.time+' (Maldives time)':'')+(s.status?' · '+s.status:'')).join('\n');
 return ['Your excursion with Nirili Tours','',b.excursion,itinerary||niceDate(b.date)+(b.time?' · departure '+b.time+' (Maldives time)':' · departure time to be confirmed'),
  b.guests+' guest'+(b.guests===1?'':'s')+(b.pickup?' · pickup: '+b.pickup:''),'Reference: '+b.ref,'','Booked by '+agent.name+'. Please be ready 10 minutes before departure.'].join('\n');
}
// Transfers and buggy rides load their own data when opened.
export function Travel({kind,pickup}:{kind:'transfers'|'rides';pickup:string}){
 const travel=useTravel();
 return <>{travel.error&&<p className="nh-error" role="alert">{travel.error}</p>}{!travel.data?<p className="nh-exc-none">Loading…</p>:kind==='transfers'?<Transfers travel={travel} pickup={pickup}/>:<Rides travel={travel} pickup={pickup}/>}</>;
}
const waLink=(phone:string,message:string)=>'https://wa.me/'+phone.replace(/\D/g,'')+'?text='+encodeURIComponent(message);

// Partner portal → Excursions: book trips for guests and follow them. The portal shell
// (app/partners/portal.tsx) handles sign-in and only shows this to partners allowed to book
// excursions.
export function AgentExcursions(){
 const [agent,setAgent]=useState<Agent|null|undefined>(undefined);
 const [tab,setTab]=useState<'book'|'bookings'|'schedules'>('book');
 const [items,setItems]=useState<Item[]>([]),[today,setToday]=useState(''),[surcharge,setSurcharge]=useState(0),[bookings,setBookings]=useState<Booking[]>([]);
 const [loadError,setLoadError]=useState('');
 const [payments,setPayments]=useState<any[]>([]);
 const [scheduleChoice,setScheduleChoice]=useState<{id:string;date:string;itemId:string}|null>(null);

 const load=useCallback(async()=>{
  try{
   const r=await fetch('/api/agent-portal/bookings',{cache:'no-store'}),d:any=await r.json();
   if(r.status===401){setAgent(null);return;}
   if(!r.ok)throw Error(d.error||'Could not load your bookings.');
   setAgent(d.agent);setItems(d.items||[]);setToday(d.today||'');setSurcharge(d.privateBoatSurchargeCents||0);setBookings(d.bookings||[]);setPayments(d.paymentRequests||[]);setLoadError('');
  }catch(e){setLoadError((e as Error).message);setAgent(a=>a===undefined?null:a);}
 },[]);
 useEffect(()=>{void load();},[load]);
 // Keep confirmations fresh while the portal is open.
 useEffect(()=>{if(!agent)return;const t=setInterval(()=>{if(document.visibilityState==='visible')void load();},60000);return ()=>clearInterval(t);},[agent,load]);

 if(agent===undefined)return <p className="nh-exc-none">Loading…</p>;
 if(!agent)return <p className="nh-error" role="alert">{loadError||'Excursion bookings are not enabled for your account.'}</p>;
 const open=bookings.filter(b=>b.status==='Pending'||b.cancelRequested).length;
 return <div className="nh-agent-wrap">
  <p className="nh-agent-terms">{agent.discountPercent?`Your partner rate: ${agent.discountPercent}% off public prices`:'Public prices apply'} · {agent.autoConfirm?'Trips with free seats confirm instantly':'Every booking is confirmed by Nirili'}</p>
  <div className="nh-agent-tabs" role="group" aria-label="Excursions">
   <button type="button" aria-pressed={tab==='book'} onClick={()=>setTab('book')}><Plus size={16}/>New booking</button>
   <button type="button" aria-pressed={tab==='bookings'} onClick={()=>{setTab('bookings');void load();}}><ClipboardList size={16}/>My bookings{open>0&&<b>{open}</b>}</button>
   <button type="button" aria-pressed={tab==='schedules'} onClick={()=>setTab('schedules')}><CalendarDays size={16}/>Schedules</button>
  </div>
  {loadError&&<p className="nh-error" role="alert">{loadError}</p>}
  {tab==='book'
   ?<BookingForm key={scheduleChoice?.id||'new'} scheduleChoice={scheduleChoice} agent={agent} items={items} today={today} surcharge={surcharge} onBooked={()=>void load()} onViewBookings={()=>setTab('bookings')}/>
   :tab==='schedules'?<PartnerSchedules onBook={choice=>{setScheduleChoice(choice);setTab('book');}}/>
   :<Bookings agent={agent} bookings={bookings} today={today} onChanged={list=>setBookings(list)} payments={payments} onPayments={setPayments}/>}
 </div>;
}

function PartnerSchedules({onBook}:{onBook:(choice:{id:string;date:string;itemId:string})=>void}){
 const [schedules,setSchedules]=useState<AvailableSchedule[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const refresh=useCallback(async()=>{setLoading(true);setError('');
  try{const response=await fetch('/api/agent-portal/bookings?view=schedules',{cache:'no-store'});
   const type=response.headers.get('content-type')||'';
   if(!type.includes('application/json'))throw Error('Schedules service is temporarily unavailable. Please refresh or try again later.');
   const data=await response.json();
   if(!response.ok)throw Error(data.error||'Could not load schedules.');
   setSchedules(Array.isArray(data.schedules)?data.schedules:[]);
  }catch(e){setError((e as Error).message);}finally{setLoading(false);}
 },[]);
 useEffect(()=>{void refresh();},[refresh]);
 return <section className="nh-transfer nh-partner-schedules" aria-label="Available excursion schedules">
  <div className="nh-schedules-header"><h3>Available excursion schedules</h3><button type="button" className="nh-btn nh-btn-outline nh-schedules-refresh" onClick={()=>void refresh()}>Refresh seats</button></div>
  <p className="nh-hint nh-schedules-hint">Upcoming seven days · Maldives time. Only trips with available seats are shown. Other guests’ details are private.</p>
  {error&&<p className="nh-error" role="alert">{error}</p>}
  {loading?<p>Checking available seats…</p>:error?null:!schedules.length?<p>No available excursions at the moment. Please check again later.</p>:<div className="nh-schedules-list">{schedules.map(s=><article key={s.id} className="nh-step nh-schedule-card">
   <h3>{s.name}</h3><p className="nh-schedule-meta"><span>{niceDate(s.date)} · {s.time}{s.endTime?'–'+s.endTime:''}</span><strong>{s.remaining} seat{s.remaining===1?'':'s'} available</strong></p>
   <div className="nh-schedule-actions">{s.items.map(i=><button key={i.id} type="button" className="nh-btn nh-btn-primary" onClick={()=>onBook({id:s.id,date:s.date,itemId:i.id})}>Book {i.name}</button>)}</div>
  </article>)}</div>}
 </section>;
}

function BookingForm({agent,items,today,surcharge,onBooked,onViewBookings,scheduleChoice}:{agent:Agent;items:Item[];today:string;surcharge:number;onBooked:()=>void;onViewBookings:()=>void;scheduleChoice:{id:string;date:string;itemId:string}|null}){
 const [itemIds,setItemIds]=useState<string[]>(scheduleChoice?[scheduleChoice.itemId]:[]),[dates,setDates]=useState<Record<string,string>>(scheduleChoice?{[scheduleChoice.itemId]:scheduleChoice.date}:{}),[guests,setGuests]=useState<Guest[]>([newGuest()]);
 const [pickup,setPickup]=useState(agent.pickup),[email,setEmail]=useState(''),[room,setRoom]=useState(''),[phone,setPhone]=useState(''),[guestDiscount,setGuestDiscount]=useState(''),[notes,setNotes]=useState('');
 const [privateBoat,setPrivateBoat]=useState(false),[buggy,setBuggy]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[done,setDone]=useState<any>(null);
 const [shareUrl,setShareUrl]=useState(''),[sharing,setSharing]=useState(false);
 const token=useRef('');
 useEffect(()=>{token.current=crypto.randomUUID();},[]);
 const selected=items.filter(i=>itemIds.includes(i.id));
 const [packageDates,setPackageDates]=useState<PackageDates>({});
 useEffect(()=>{setShareUrl('')},[dates,itemIds,packageDates,pickup,guestDiscount]);
 const itinerary=selected.flatMap(i=>i.id==='special-package'
  ?packageItinerary(packageDates).map(t=>({key:i.id+':'+t.key,name:t.name,date:t.date}))
  :[{key:i.id,name:i.name,date:dates[i.id]}]);
 const selection=(i:Item)=>i.id==='special-package'?packageSelection(packageDates):{
  date:dates[i.id],...(scheduleChoice&&i.id===scheduleChoice.itemId&&dates[i.id]===scheduleChoice.date?{scheduleId:scheduleChoice.id}:{})
 };
 const needsFootSizes=selected.some(i=>i.needsFootSizes);
 const item=selected[0];
 const groups=useMemo(()=>[...new Set(items.map(i=>i.group||'Excursions'))],[items]);
 const canPrivate=guests.length>=4;
 const extra=privateBoat&&canPrivate?surcharge:0;
 const quotes=selected.map(i=>priceFor(i.cents,i.pricingUnit,guests)+extra);
 const publicTotal=quotes.reduce((sum,cents)=>sum+cents,0);
 const netTotal=quotes.reduce((sum,cents)=>sum+Math.round(cents*(100-agent.discountPercent)/100),0);
 const guestDiscountPercent=parseDiscount(guestDiscount);
 const guestPrice=quotes.reduce((sum,cents)=>sum+guestPriceCents(cents,guestDiscountPercent??0),0);
 const pricing={value:guestDiscount,change:setGuestDiscount,price:money(guestPrice),invalid:guestDiscountPercent===null,disabled:busy||sharing};
 const setGuest=(i:number,patch:Partial<Guest>)=>setGuests(list=>list.map((g,n)=>n===i?{...g,...patch}:g));

 async function shareGuestForm(){
  if(sharing||busy||pricing.invalid)return;setSharing(true);setError('');setShareUrl('');
  try{
   if(!selected.length||itinerary.some(t=>!t.date||t.date<today))throw Error('Select excursions and a valid date for each.');
   const r=await fetch('/api/agent-portal/bookings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'create-invite',pickup,guestDiscountPercent,trips:selected.map(i=>({id:i.id,...selection(i)}))})});
   const d=await r.json();if(!r.ok)throw Error(d.error);setShareUrl(d.url);
   if(navigator.share)try{await navigator.share({title:'Nirili Tours guest booking',text:'Please fill in your excursion booking details.',url:d.url});}catch{}
  }catch(e){setError((e as Error).message);}finally{setSharing(false);}
 }
 async function submit(e:React.FormEvent){
  e.preventDefault();if(busy||sharing||pricing.invalid)return;setBusy(true);setError('');
  try{
   if(!selected.length)throw Error('Select at least one published excursion.');
   if(itinerary.some(t=>!t.date||t.date<today))throw Error('Choose a valid date for every selected excursion.');
   let emailFailed=false;
   const references:string[]=[];
   const statuses:string[]=[];
   const tripDates:{name:string;date:string;time?:string;status?:string}[]=[];
   for(const [index,chosen] of selected.entries()){
    // Each trip is independently scheduled and retains its own cancellation and payment record.
    // A stable token per selection prevents duplicate orders when the request is retried.
    const body={token:index===0?token.current:token.current.slice(0,25)+'-'+String(index).padStart(3,'0'),
     menuItemId:chosen.id,...selection(chosen),guest:guests[0]?.name||'',guestNames:guests.map(g=>g.name),
     guestCategories:guests.map(g=>g.age),footSizes:chosen.needsFootSizes?guests.map(g=>g.feet.trim()===''?null:Number(g.feet)):[],
     phone,email,hotel:pickup,externalRoom:room,guestDiscountPercent,notes,
     privateBoatRequested:privateBoat&&canPrivate,buggyRequested:buggy};
    const r=await fetch('/api/agent-portal/bookings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const d:any=await r.json().catch(()=>({}));
    if(!r.ok)throw Error((references.length?references.length+' excursion(s) saved ('+references.join(', ')+'). ':'')+(d.error||'Could not book '+chosen.name+'.'));
    if(d.booking.email?.sent===false)emailFailed=true;
    references.push(d.booking.id);
    statuses.push(d.booking.status);
    if(d.booking.packageSegments?.length)tripDates.push(...d.booking.packageSegments);
    else tripDates.push({name:chosen.name,date:d.booking.date||dates[chosen.id],time:d.booking.time,status:d.booking.status});
   }
   setDone({emailFailed,id:references.join(', '),refs:references,status:statuses.every(s=>s==='Confirmed')?'Confirmed':'Pending',excursion:selected.map(i=>i.name).join(' + '),date:tripDates[0]?.date||'',time:tripDates[0]?.time,tripDates,guests:guests.length,pickup,phone});
   onBooked();
   document.getElementById('book')?.scrollIntoView({behavior:'smooth'});
  }catch(err){setError((err as Error).message);void onBooked();}finally{setBusy(false);}
 }
 function again(){setDone(null);token.current=crypto.randomUUID();setItemIds([]);setDates({});setPackageDates({});setGuests([newGuest()]);setRoom('');setPhone('');setEmail('');setGuestDiscount('');setNotes('');setPrivateBoat(false);setBuggy(false);}

 if(done){
  const confirmed=done.status==='Confirmed',message=voucher({ref:done.id,excursion:done.excursion,date:done.date,time:done.time,segments:done.tripDates.length>1?done.tripDates:undefined,pickup:done.pickup,guests:done.guests},agent);
  return <div className="nh-transfer-done nh-agent-done">
   <CheckCircle2/>
   <p className="nh-kicker">{confirmed?'Booking confirmed':'Booking received'}</p>
   <h2>{confirmed?<>Your guests are <em>on board.</em></>:<>We&rsquo;re <em>on it.</em></>}</h2>
   <p>{confirmed?'Your selected excursions are confirmed.':'Your excursion requests were received. Check My bookings for scheduling updates.'}</p><ul>{(done.tripDates||[]).map((trip:{name:string;date:string;time?:string;status?:string},index:number)=><li key={index}>{trip.name} — {niceDate(trip.date)}{trip.time?' · '+trip.time:''}{trip.status?' · '+trip.status:''}</li>)}</ul>
   <strong>{done.id}</strong>
   {done.emailFailed&&<GuestEmailWarning/>}
   <div className="nh-hero-actions">
    <a className="nh-btn nh-btn-outline" href={done.phone?waLink(done.phone,message):'https://wa.me/?text='+encodeURIComponent(message)} target="_blank" rel="noopener noreferrer"><MessageCircle size={16}/> Send to guest</a>
    <button type="button" className="nh-btn nh-btn-outline" onClick={onViewBookings}>My bookings</button>
    <button type="button" className="nh-btn nh-btn-primary" onClick={again}>New booking <ArrowRight/></button>
   </div>
  </div>;
 }

 return <div className="nh-transfer">
  <form className="nh-transfer-form" onSubmit={submit}>
   <div className="nh-step">
    <h3>Excursion</h3>
    <p className="nh-hint">Select one or more excursions published on the Nirili website.</p>
    {groups.map(group=><details key={group} className="nh-agent-excursion-group" style={{border:'1px solid #d7deda',borderRadius:14,padding:'12px 14px',marginBottom:12}}>
     <summary style={{fontWeight:700,cursor:'pointer',padding:'6px 2px',listStyle:'revert'}}>{group} ({items.filter(i=>(i.group||'Excursions')===group&&itemIds.includes(i.id)).length} selected)</summary>
     <div style={{paddingTop:12}}>
     {items.filter(i=>(i.group||'Excursions')===group).map(i=><label key={i.id} className="nh-agent-check" style={{display:'flex',gap:10,margin:'8px 0'}}>
      <input type="checkbox" checked={itemIds.includes(i.id)} onChange={e=>setItemIds(current=>e.target.checked?[...current,i.id]:current.filter(id=>id!==i.id))}/>
      <span>{i.name}<small style={{display:'block'}}>{money(i.netCents)} per {i.pricingUnit==='couple'?'couple':'adult'}{i.detail?' · '+i.detail:''}</small></span>
     </label>)}
     </div>
    </details>)}
    {!items.length&&<p className="nh-hint">No published excursions are available.</p>}
    <p className="nh-hint">{itinerary.length} excursion{itinerary.length===1?'':'s'} selected. Each trip is scheduled separately for the same guests.</p>
    {selected.length>0&&<div className="nh-agent-trip-dates"><h3>Choose a date for each excursion</h3>{selected.map(i=>i.id==='special-package'
     ?<PackageTripDates key={i.id} value={packageDates} change={setPackageDates} minimum={today} disabled={busy||sharing}/>
     :<label key={i.id} className="nh-agent-trip-date"><span>{i.name}</span><input required type="date" min={today||undefined} value={dates[i.id]||''} onChange={e=>setDates(current=>({...current,[i.id]:e.target.value}))}/></label>)}</div>}
    {selected.length>0&&<PartnerGuestPrice {...pricing}/>}
    {selected.length>0&&<div style={{margin:'12px 0'}}><button type="button" className="nh-btn nh-btn-outline" disabled={sharing||busy||pricing.invalid} onClick={()=>void shareGuestForm()}>{sharing?'Creating link…':'Share guest booking form'}</button><p className="nh-hint">Let your guest enter their own details and submit the booking. Link valid for 7 days.</p>{shareUrl&&<div style={{display:'grid',gap:8}}><input readOnly aria-label="Guest booking link" value={shareUrl}/><a className="nh-btn nh-btn-outline" href={'https://wa.me/?text='+encodeURIComponent('Please fill in your excursion booking: '+shareUrl)} target="_blank" rel="noopener noreferrer">Share on WhatsApp</a><button type="button" className="nh-btn nh-btn-outline" onClick={()=>navigator.clipboard.writeText(shareUrl).catch(()=>setError('Select and copy the link above.'))}>Copy link</button></div>}</div>}
    <div className="nh-fields">
     <label><span><MapPin/>Pickup point</span><input required maxLength={150} value={pickup} onChange={e=>setPickup(e.target.value)}/></label>
    </div>
   </div>
   <div className="nh-step">
    <h3>Guests</h3>
    <div className="nh-agent-guests">
     {guests.map((g,i)=><div className={'nh-agent-guest'+(needsFootSizes?'':' no-feet')} key={i}>
      <span>{i+1}</span>
      <input required maxLength={100} aria-label={'Guest '+(i+1)+' full name'} placeholder={i===0?'Lead guest full name':'Full name'} value={g.name} onChange={e=>setGuest(i,{name:e.target.value})}/>
      <select aria-label={'Guest '+(i+1)+' age'} value={g.age} onChange={e=>setGuest(i,{age:e.target.value as Guest['age']})}><option value="adult">Adult (12+)</option><option value="child">Child (3–11)</option><option value="infant">Under 3</option></select>
      {needsFootSizes&&<input className="nh-agent-feet" type="number" min={15} max={50} inputMode="numeric" aria-label={'Guest '+(i+1)+' EU foot size'} placeholder="EU foot" value={g.feet} onChange={e=>setGuest(i,{feet:e.target.value})}/>}
      <button type="button" aria-label={'Remove guest '+(i+1)} disabled={guests.length<=1} onClick={()=>setGuests(list=>list.filter((_,n)=>n!==i))}><Trash2/></button>
     </div>)}
    </div>
    <label style={{display:'block',marginTop:14}}><span>Lead guest email (required)</span><input style={{display:'block',width:'100%',marginTop:8}} required type="email" maxLength={254} autoComplete="email" placeholder="guest@example.com" value={email} onChange={e=>setEmail(e.target.value)}/></label>
    {guests.length<20&&<button type="button" className="nh-agent-add" onClick={()=>setGuests(list=>[...list,newGuest()])}><Plus/>Add guest</button>}
    {needsFootSizes&&<p className="nh-hint">EU foot sizes let the crew prepare snorkeling fins before departure.</p>}
   </div>
   <div className="nh-step">
    <h3>Booking details</h3>
    <div className="nh-fields">
     <label><span>Guest room (optional)</span><input maxLength={50} value={room} onChange={e=>setRoom(e.target.value)}/></label>
     <label><span>Guest WhatsApp (optional)</span><input maxLength={30} inputMode="tel" value={phone} onChange={e=>setPhone(e.target.value)} placeholder="+44 7XXX XXXXXX"/></label>
    </div>
    {canPrivate&&<label className="nh-agent-check"><input type="checkbox" checked={privateBoat} onChange={e=>setPrivateBoat(e.target.checked)}/><span>Private boat for this group<small>Adds {money(surcharge)} before your discount. Our team confirms the time.</small></span></label>}
    <label className="nh-agent-check"><input type="checkbox" checked={buggy} onChange={e=>setBuggy(e.target.checked)}/><span>Buggy pickup from the guest house<small>We collect the group from the pickup point.</small></span></label>
    <label><span>Notes (optional)</span><textarea rows={3} maxLength={1000} value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Swimming ability, special requests, anything the crew should know"/></label>
   </div>
   {error&&<p className="nh-error" role="alert">{error}</p>}
   <p className="nh-fare-inline"><span>You pay Nirili</span><strong>{selected.length?money(netTotal):'—'}</strong></p>
   <button className="nh-btn nh-btn-primary nh-transfer-submit" disabled={busy||sharing||!selected.length||pricing.invalid}>{busy?'Sending…':agent.autoConfirm?'Book excursions':'Send booking requests'} <ArrowRight/></button>
  </form>
  <aside className="nh-fare">
   <p className="nh-kicker">Booking summary</p>
   <dl>
    <div><dt>Excursion</dt><dd>{selected.length?selected.map(i=>i.name).join(', '):'Choose excursions'}</dd></div>
    {itinerary.map(i=><div key={i.key}><dt>{i.name} date</dt><dd>{niceDate(i.date)||'Choose a day'}</dd></div>)}
    <div><dt>Guests</dt><dd>{guests.length}</dd></div>
    {selected.length>0&&<>
     <div className={guestDiscountPercent&&guestPrice<publicTotal?'nh-agent-public':''}><dt>Public price</dt><dd>{money(publicTotal)}</dd></div>
     <PartnerGuestPrice {...pricing} summary/>
    </>}
   </dl>
   <div className="nh-fare-total"><span>You pay Nirili{agent.discountPercent?` (${agent.discountPercent}% partner rate)`:''}</span><strong>{selected.length?money(netTotal):'—'}</strong></div>
   <small>Children under 3 travel free; ages 3–11 pay half. Your guest pays you and you settle with Nirili Tours each month.</small>
  </aside>
 </div>;
}

function Bookings({agent,bookings,today,onChanged,payments,onPayments}:{agent:Agent;bookings:Booking[];today:string;onChanged:(list:Booking[])=>void;payments:any[];onPayments:(list:any[])=>void}){
 const [view,setView]=useState<'upcoming'|'past'|'cancelled'>('upcoming'),[query,setQuery]=useState('');
 const [busy,setBusy]=useState(''),[error,setError]=useState(''),[cancelling,setCancelling]=useState<Booking|null>(null),[reason,setReason]=useState('');
 const [editing,setEditing]=useState<EditableTrip|null>(null);
 const [payOpen,setPayOpen]=useState(false),[payAmount,setPayAmount]=useState(''),[payFile,setPayFile]=useState<File|null>(null),[payRef,setPayRef]=useState(''),[payId,setPayId]=useState(''),[payMethod,setPayMethod]=useState<'Cash'|'Bank transfer'>('Bank transfer');
 const month=today.slice(0,7);
 const thisMonth=bookings.filter(b=>b.date.startsWith(month)&&b.status!=='Cancelled'&&b.status!=='Declined');
 const owed=thisMonth.filter(b=>b.status==='Confirmed').reduce((s,b)=>s+b.netCents,0),paid=thisMonth.filter(b=>b.status==='Confirmed').reduce((s,b)=>s+b.paidCents,0);
 const pendingPayment=payments.filter(p=>p.month===month&&p.status==='Pending').reduce((n,p)=>n+p.amountCents,0);
 const payable=Math.max(0,owed-paid-pendingPayment);
 async function requestPayment(e:React.FormEvent){
  e.preventDefault();if(busy)return;
  const cents=Math.round(Number(payAmount)*100);
  if(!Number.isSafeInteger(cents)||cents<=0||cents>payable||(payMethod==='Bank transfer'&&(!payFile||payFile.size>1048576))){setError('Choose a valid amount and slip up to 1 MB.');return;}
  setBusy('payment');setError('');
  try{
   let binary='';if(payMethod==='Bank transfer'&&payFile){const bytes=new Uint8Array(await payFile.arrayBuffer());for(const b of bytes)binary+=String.fromCharCode(b);}
   const r=await fetch('/api/agent-portal/bookings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'request-payment',id:payId,amountCents:cents,month,method:payMethod,receipt:btoa(binary),receiptType:payMethod==='Bank transfer'?payFile?.type||'':'',receiptName:payMethod==='Bank transfer'?payFile?.name||'':'',reference:payRef})});
   const d=await r.json();if(!r.ok)throw Error(d.error||'Could not submit payment.');
   onPayments(d.paymentRequests||[]);onChanged(d.bookings||[]);setPayOpen(false);
  }catch(e){setError((e as Error).message);}finally{setBusy('');}
 }
 const q=query.trim().toLowerCase();
 const shown=bookings.filter(b=>{
  const dead=b.status==='Cancelled'||b.status==='Declined';
  const upcoming=b.segments.length?b.segments.some(t=>t.date>=today&&t.status!=='Cancelled'&&t.status!=='Declined'):b.date>=today;
  if(view==='cancelled'?!dead:dead||(view==='upcoming'?!upcoming:upcoming))return false;
  return matches(q,b.ref,b.excursion,b.leadGuest,b.agentReference,b.date,b.time,...b.guestNames,...b.segments.flatMap(t=>[t.name,t.date,t.time]));
 });
 if(view==='upcoming')shown.sort((a,b)=>a.date.localeCompare(b.date)||a.time.localeCompare(b.time));

 async function saveEdit(e:React.FormEvent){
  e.preventDefault();if(!editing||busy)return;setBusy(editing.id);setError('');
  try{const r=await fetch('/api/agent-portal/bookings',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({...editing,action:'edit',ref:editing.id})});const d=await r.json();if(!r.ok)throw Error(d.error||'Could not update booking.');onChanged(d.bookings||[]);setEditing(null);}catch(e){setError((e as Error).message);}finally{setBusy('');}
 }
 async function cancel(){
  if(!cancelling||busy)return;setBusy(cancelling.ref);setError('');
  try{
   const r=await fetch('/api/agent-portal/bookings',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'cancel',ref:cancelling.ref,reason})});
   const d:any=await r.json();if(!r.ok)throw Error(d.error||'Could not cancel.');
   onChanged(d.bookings||[]);setCancelling(null);setReason('');
  }catch(e){setError((e as Error).message);}finally{setBusy('');}
 }

 return <>
  <div className="nh-agent-summary">
   <div><span>Bookings this month</span><strong>{new Set(thisMonth.map(b=>b.ref)).size}</strong></div>
   <div><span>Guests this month</span><strong>{thisMonth.reduce((s,b)=>s+b.guests,0)}</strong></div>
   <div><span>Owed to Nirili (confirmed)</span><strong>{money(owed)}</strong></div>
   <div><span>Still to settle</span><strong>{money(Math.max(0,owed-paid))}</strong></div>
  </div>
  <div className="nh-step" style={{margin:'12px 0'}}><button type="button" className="nh-btn nh-btn-primary" disabled={payable<=0} onClick={()=>{setPayAmount('');setPayMethod('Bank transfer');setPayFile(null);setPayRef('');setPayId(crypto.randomUUID());setError('');setPayOpen(true);}}>Make payment</button><p>Pending verification: {money(pendingPayment)} · Available to request: {money(payable)}</p>{payments.length>0&&<details><summary>Payment request history</summary>{payments.map(p=><p key={p.id}>{p.month} · {money(p.amountCents)} · {p.method||'Bank transfer'} · {p.status}{p.reason?' — '+p.reason:''}</p>)}</details>}</div>
  {payOpen&&<div className="nh-agent-dialog" role="dialog" aria-modal="true" aria-label="Make payment"><div style={{maxHeight:'90vh',overflowY:'auto'}}><h3>Make payment</h3><p>Outstanding {money(Math.max(0,owed-paid))} · Pending {money(pendingPayment)}</p><form className="nh-transfer-form" onSubmit={requestPayment}><label>Amount paid (USD)<input required type="number" min="0.01" max={(payable/100).toFixed(2)} step="0.01" value={payAmount} onChange={e=>setPayAmount(e.target.value)}/></label><button type="button" onClick={()=>setPayAmount((payable/100).toFixed(2))}>Pay full available balance</button><fieldset><legend>Payment method</legend><label className="nh-agent-check"><input type="radio" name="payMethod" checked={payMethod==='Bank transfer'} onChange={()=>setPayMethod('Bank transfer')}/> Bank transfer</label><label className="nh-agent-check"><input type="radio" name="payMethod" checked={payMethod==='Cash'} onChange={()=>{setPayMethod('Cash');setPayFile(null);}}/> Paid in cash</label></fieldset>{payMethod==='Bank transfer'?<label>Bank transfer slip (JPG, PNG, PDF; max 1 MB)<input required type="file" accept="image/jpeg,image/png,application/pdf" onChange={e=>setPayFile(e.target.files?.[0]||null)}/></label>:<p className="nh-hint">No slip required. Nirili will confirm receipt of cash before updating your balance.</p>}<label>{payMethod==='Cash'?'Cash payment note (optional)':'Transfer reference (optional)'}<input maxLength={120} value={payRef} onChange={e=>setPayRef(e.target.value)}/></label><p>Balance is reduced only after Nirili verifies your payment.</p>{error&&<p role="alert">{error}</p>}<footer><button type="button" disabled={!!busy} onClick={()=>setPayOpen(false)}>Close</button><button type="submit" disabled={!!busy}>{busy?'Sending…':'Send payment request'}</button></footer></form></div></div>}
  <div className="nh-agent-filters">
   <div role="group" aria-label="Show bookings">
    {(['upcoming','past','cancelled'] as const).map(v=><button type="button" key={v} aria-pressed={view===v} onClick={()=>setView(v)}>{v[0].toUpperCase()+v.slice(1)}</button>)}
   </div>
   <input type="search" aria-label="Search guest, reference or excursion" placeholder="Search guest, reference or excursion" value={query} onChange={e=>setQuery(e.target.value)}/>
   {query&&<button className="nh-btn" type="button" onClick={()=>setQuery('')}>All</button>}
  </div>
  {error&&<p className="nh-error" role="alert">{error}</p>}
  {shown.length?<div className="nh-agent-list">{shown.map(b=><article className="nh-agent-card" key={b.ref}>
   <header><div><small>{b.ref}{b.agentReference?' · '+b.agentReference:''}</small><h3>{b.excursion}</h3></div><span className={'nh-agent-pill '+statusClass(b)}>{statusLabel(b)}</span></header>
   <dl>
    <div><dt>Date</dt><dd>{niceDate(b.date)}</dd></div>
    <div><dt>Departure</dt><dd>{b.time?b.time+(b.endTime?'–'+b.endTime:''):'To be confirmed'}</dd></div>
    <div><dt>Guests</dt><dd>{b.guests} · {b.adults} adult{b.adults===1?'':'s'}{b.children?` · ${b.children} child${b.children===1?'':'ren'}`:''}{b.infants?` · ${b.infants} under 3`:''}</dd></div>
    <div><dt>Pickup</dt><dd>{b.pickup||agent.pickup}{b.room?' · room '+b.room:''}</dd></div>
    {b.guestCents!==undefined&&<>
     <div><dt>Guest discount</dt><dd>{b.guestDiscountPercent}%</dd></div>
     <div><dt>Guest price</dt><dd>{money(b.guestCents)}</dd></div>
    </>}
    <div><dt>You pay Nirili</dt><dd>{b.status==='Cancelled'||b.status==='Declined'?'—':money(b.netCents)}</dd></div>
    <div><dt>Settled</dt><dd>{b.status==='Confirmed'?(b.balanceCents===0&&b.netCents>0?'Paid':money(b.paidCents)+' paid'):'—'}</dd></div>
   </dl>
   {b.segments.length>0&&<ol>{b.segments.map(s=><li key={s.id}>{s.name} · {niceDate(s.date)}{s.time?' · '+s.time:''} · {s.status}</li>)}</ol>}
   {b.guestNames.length>0&&<details><summary>Guest names</summary><ol>{b.guestNames.map((n,i)=><li key={i}>{n}</li>)}</ol></details>}
   {b.cancelRequested&&<p className="nh-agent-note">You asked us to cancel this booking. Our team will confirm shortly.</p>}
   {b.status!=='Cancelled'&&b.status!=='Declined'&&<div className="nh-agent-actions">
    <a href={b.phone?waLink(b.phone,voucher(b,agent)):'https://wa.me/?text='+encodeURIComponent(voucher(b,agent))} target="_blank" rel="noopener noreferrer"><MessageCircle/>Send to guest</a>
    {(b.editableTrips||[]).map(t=><button key={t.id} type="button" onClick={()=>{setEditing(t);setError('');}}>Edit booking{b.segments.length?' · '+t.name:''}</button>)}
    {!b.cancelRequested&&b.date>=today&&<button type="button" className="is-danger" onClick={()=>{setCancelling(b);setReason('');setError('');}}><X/>{b.status==='Pending'?'Cancel':'Request cancellation'}</button>}
   </div>}
  </article>)}</div>:<div className="nh-agent-empty">{view==='upcoming'?'No upcoming bookings. Use New booking to send your first guests.':view==='past'?'No past trips yet.':'No cancelled bookings.'}</div>}
  {editing&&<div className="nh-agent-dialog" role="dialog" aria-modal="true" aria-labelledby="agent-edit-title"><div style={{maxHeight:'90vh',overflowY:'auto'}}><h3 id="agent-edit-title">Edit booking</h3><p>{editing.name}</p><form onSubmit={saveEdit} className="nh-transfer-form">
  <label>Excursion date<input type="date" required min={today} value={editing.date} onChange={e=>setEditing({...editing,date:e.target.value})}/></label>
  {editing.guestNames.map((name,i)=><div key={i} style={{display:'grid',gap:8}}><label>Guest {i+1} name<input required maxLength={100} value={name} onChange={e=>setEditing({...editing,guestNames:editing.guestNames.map((n,j)=>i===j?e.target.value:n)})}/></label><label>Age category<select disabled={editing.fixedCount} value={editing.guestCategories[i]||'adult'} onChange={e=>setEditing({...editing,guestCategories:editing.guestCategories.map((n,j)=>i===j?e.target.value:n)})}><option value="adult">Adult (12+)</option><option value="child">Child (3–11)</option><option value="infant">Under 3</option></select></label><label>EU foot size (optional)<input type="number" min={15} max={50} value={editing.footSizes[i]??''} onChange={e=>{const feet=Array.from({length:editing.guestNames.length},(_,j)=>editing.footSizes[j]??null);feet[i]=e.target.value?Number(e.target.value):null;setEditing({...editing,footSizes:feet});}}/></label>{!editing.fixedCount&&editing.guestNames.length>1&&<button type="button" onClick={()=>setEditing({...editing,guestNames:editing.guestNames.filter((_,j)=>j!==i),guestCategories:editing.guestCategories.filter((_,j)=>j!==i),footSizes:Array.from({length:editing.guestNames.length},(_,j)=>editing.footSizes[j]??null).filter((_,j)=>j!==i)})}>Remove guest</button>}</div>)}
  {!editing.fixedCount&&editing.guestNames.length<20&&<button type="button" onClick={()=>setEditing({...editing,guestNames:[...editing.guestNames,''],guestCategories:[...editing.guestCategories,'adult'],footSizes:[...Array.from({length:editing.guestNames.length},(_,j)=>editing.footSizes[j]??null),null]})}>+ Add guest</button>}
  <label>Guest email<input required type="email" value={editing.email} onChange={e=>setEditing({...editing,email:e.target.value})}/></label><label>WhatsApp<input type="tel" value={editing.phone} onChange={e=>setEditing({...editing,phone:e.target.value})}/></label><label>Pickup point<input required value={editing.pickup} onChange={e=>setEditing({...editing,pickup:e.target.value})}/></label><label>Room<input value={editing.room} onChange={e=>setEditing({...editing,room:e.target.value})}/></label><label>Notes<textarea value={editing.notes} onChange={e=>setEditing({...editing,notes:e.target.value})}/></label>
  <p className="nh-hint">Changing the date sends the excursion back to Nirili for manual scheduling. Passenger changes depend on available seats and may change your bill.</p>{error&&<p className="nh-error" role="alert">{error}</p>}<footer><button type="button" disabled={!!busy} onClick={()=>setEditing(null)}>Close</button><button type="submit" disabled={!!busy}>{busy?'Saving…':'Save changes'}</button></footer></form></div></div>}
  {cancelling&&<div className="nh-agent-dialog" role="dialog" aria-modal="true" aria-labelledby="agent-cancel-title">
   <div>
    <h3 id="agent-cancel-title">{cancelling.status==='Pending'?'Cancel this booking?':'Ask Nirili to cancel?'}</h3>
    <p>{cancelling.excursion} · {niceDate(cancelling.date)} · {cancelling.guests} guest{cancelling.guests===1?'':'s'} · {cancelling.ref}</p>
    <p>{cancelling.status==='Pending'?'The request is withdrawn straight away.':'Seats and crew are already assigned, so our team reviews the cancellation and confirms it here.'}</p>
    <label>Reason (optional)<textarea rows={3} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label>
    {error&&<p className="nh-error" role="alert">{error}</p>}
    <footer><button type="button" onClick={()=>setCancelling(null)} disabled={!!busy}>Keep booking</button><button type="button" className="is-danger" onClick={()=>void cancel()} disabled={!!busy}>{busy?'Sending…':cancelling.status==='Pending'?'Cancel booking':'Send request'}</button></footer>
   </div>
  </div>}
 </>;
}
