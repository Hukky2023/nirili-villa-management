import {bookedPartnerTransfer} from './partner-package-pricing';

const text=(value:unknown)=>typeof value==='string'?value.trim():'';

// Allow only guest-facing fields into the confirmation PDF. Resolve the
// accepted package by stay ID, never by room, name or email.
export function voucherForStays(state:any){
 const requests=new Map<string,any>();
 const rooms=new Map<string,string>();
 for(const q of state.requests||[])if(q.stayId&&q.status==='Confirmed')requests.set(q.stayId,q);
 for(const r of state.rooms||[])rooms.set(String(r.number),text(r.type));
 return (stay:any)=>{
  if(!stay?.id||!['Confirmed','In House'].includes(stay.status))return null;
  const request=requests.get(stay.id);
  const guests=Array.isArray(stay.guests)?stay.guests:[];
  const name=text(stay.guest);
  // A previous occupant's roster must never accompany a changed lead guest.
  const names=guests.length&&text(guests[0]?.name)===name?guests:[];
  const services=Array.isArray(stay.packageExcursions)?stay.packageExcursions:request?.packageExcursions;
  const pax=Number(stay.pax)||1,children=Number(stay.children)||0;
  return {
   id:text(stay.id),guest:name,status:text(stay.status),
   checkIn:text(stay.checkIn),checkOut:text(stay.checkOut),meal:text(stay.meal),
   roomType:rooms.get(String(stay.room))||text(request?.tourOperatorRoomType)||text(stay.roomType),
   pax,adults:Number(stay.adults??(pax-children)),children,
   guests:names.slice(0,pax).map((g:any)=>({name:text(g?.name),kind:g?.kind==='child'?'child':'adult'})).filter((g:{name:string})=>g.name),
   packageName:text(stay.packageName)||text(request?.packageName),
   transfer:bookedPartnerTransfer(request||stay,stay),
   excursions:(Array.isArray(services)?services:[]).map((s:any)=>text(s?.name)||text(s)).filter(Boolean)
  };
 };
}

export type GuestVoucher=NonNullable<ReturnType<ReturnType<typeof voucherForStays>>>;
