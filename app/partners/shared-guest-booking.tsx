'use client';
import PartnerGuestFields from '../partner-guest-fields';
import {newGuest,partnerGuestFields,type PartnerGuest} from '../../lib/partner-excursion-guests';
import {packageItinerary} from '../../lib/special-package-booking';
import {useEffect,useState} from 'react';
export default function SharedGuestBooking({token}:{token:string}){
 const [data,setData]=useState<any>(null),[error,setError]=useState(''),[guests,setGuests]=useState<PartnerGuest[]>([newGuest()]),[email,setEmail]=useState(''),[phone,setPhone]=useState(''),[room,setRoom]=useState(''),[notes,setNotes]=useState(''),[buggy,setBuggy]=useState(false),[busy,setBusy]=useState(false),[done,setDone]=useState<any[]>([]);
 useEffect(()=>{fetch('/api/agent-portal/bookings?invite='+encodeURIComponent(token),{cache:'no-store',referrerPolicy:'no-referrer'}).then(async r=>{const d=await r.json();if(!r.ok)throw Error(d.error);setData(d);if(d.complete)setDone(d.results||[]);}).catch(e=>setError(e.message));},[token]);
 async function submit(e:React.FormEvent){
  e.preventDefault();if(busy)return;setBusy(true);setError('');
  try{const r=await fetch('/api/agent-portal/bookings',{method:'POST',headers:{'Content-Type':'application/json'},referrerPolicy:'no-referrer',body:JSON.stringify({action:'submit-invite',invite:token,...partnerGuestFields(guests),email,phone,externalRoom:room,notes,buggyRequested:buggy})});const d=await r.json();if(!r.ok)throw Error(d.error);setDone(d.results||[]);}catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 const itinerary=data?.trips?.map((t:any)=>t.packageDates?<div key={t.id}>
  <strong>{t.name}</strong><ol>{packageItinerary(t.packageDates).map(trip=><li key={trip.key}>{trip.name} · {trip.date}</li>)}</ol>
 </div>:<p key={t.id}><strong>{t.name}</strong> · {t.date}</p>);
 return <div className="pp-wrap" style={{maxWidth:680,margin:'auto',padding:16}}><div className="nh nh-agent-wrap"><h1>Nirili Tours</h1><h2>Guest excursion booking</h2>
 {error&&<p className="nh-error" role="alert">{error}</p>}
 {!data?!error&&<p>Loading booking…</p>:done.length?<div className="nh-step"><h3>Booking received</h3>{itinerary}{done.map((b,i)=><p key={i}>{b.id} · {b.status==='Confirmed'?'Confirmed':'Awaiting scheduling'}</p>)}<p>Thank you. Your agent and Nirili Tours will receive your booking.</p></div>:<form className="nh-transfer-form" onSubmit={submit}>
 <div className="nh-step"><h3>Booked through {data.agentName}</h3>{itinerary}<p>Pickup: {data.pickup}</p></div>
 <div className="nh-step"><h3>Guest details</h3>
 <PartnerGuestFields guests={guests} change={setGuests} phone={phone} setPhone={setPhone}
  email={email} setEmail={setEmail} needsFootSizes={data.trips.some((t:any)=>t.needsFootSizes)} disabled={busy}/>
 <label>Room (optional)<input maxLength={50} value={room} onChange={e=>setRoom(e.target.value)}/></label><label>Notes (optional)<textarea maxLength={1000} value={notes} onChange={e=>setNotes(e.target.value)}/></label><label className="nh-agent-check"><input type="checkbox" checked={buggy} onChange={e=>setBuggy(e.target.checked)}/> Buggy pickup</label></div>
 <button className="nh-btn nh-btn-primary" disabled={busy}>{busy?'Submitting…':'Confirm excursion booking'}</button></form>}
 </div></div>;
}
