// Display helpers only. Callers pass fields already available to this user.
function normalize(value:unknown){
  return String(value??'').normalize('NFD').replace(/([a-z])[\u0300-\u036f]+/gi,'$1').toLowerCase();
}
export function matches(query:string,...fields:unknown[]){
  if(!query.trim())return true;
  const text=normalize(fields.join(' '));
  return normalize(query).trim().split(/\s+/).every(word=>text.includes(word));
}

export function nextDate(iso:string){
  const day=new Date(iso+'T00:00:00Z');
  day.setUTCDate(day.getUTCDate()+1);
  return day.toISOString().slice(0,10);
}

export type StayFilter='All'|'Arrivals'|'Departures'|'In house'|'Balance due';
type Stay={
  id:string; guest?:string; name?:string; room:string; source?:string; status:string;
  checkIn:string; checkOut:string; folio?:{balanceCents:number};
};
export function stayMatches(stay:Stay,query:string,source:string,status:string,filter:StayFilter,today:string){
  if(source&&stay.source!==source||status&&stay.status!==status)return false;
  if(filter==='Arrivals'&&!(stay.status==='Confirmed'&&stay.checkIn===today))return false;
  if(filter==='Departures'&&!(stay.status==='In House'&&stay.checkOut===today))return false;
  if(filter==='In house'&&stay.status!=='In House')return false;
  if(filter==='Balance due'&&!((stay.folio?.balanceCents??0)>0))return false;
  return matches(query,stay.id,stay.guest,stay.name,'Room '+stay.room,stay.source,stay.checkIn,stay.checkOut);
}
export function roomStays<T extends Stay>(stays:T[]){
  // Show the current occupant in preference to the next confirmed arrival.
  const visible=new Map<string,T>();
  for(const stay of stays){
    const prior=visible.get(stay.room);
    if(prior?.status==='In House')continue;
    if(stay.status==='In House'||(stay.status==='Confirmed'&&(!prior||prior.checkIn>stay.checkIn))){
      visible.set(stay.room,stay);
    }
  }
  return visible;
}

export function revisionMessage(result:{reachable?:boolean;hotel?:{aligned:boolean;primary:number|null;d1:number|null}|null}){
  const h=result?.hotel;
  if(!result?.reachable||!h||!Number.isSafeInteger(h.primary)||!Number.isSafeInteger(h.d1)||!h.primary||h.primary<1||h.d1===null||h.d1<0)
    return 'Booking revisions unavailable. Try again.';
  if(h.aligned&&h.primary===h.d1)return 'Booking revisions match · '+h.primary;
  return 'Revisions differ · Supabase '+h.primary+' · D1 '+h.d1+'. Recheck after sync.';
}
