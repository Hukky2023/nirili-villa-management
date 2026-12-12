import {validatePackageChange} from './stay-package';
import {createDirectBooking} from './direct-booking';
import {mergeTransportPlanInternal,syncTransportBuggy} from './transport-plan';
import {staleTransportBookingIds} from './linked-transport-bookings';
import {cancelTransportPlanBills} from './transport-plan-billing';
export function moveLinkedRoomReferences(state:any,stayId:string,fromRoom:string,toRoom:string){
 if(!stayId||!toRoom||fromRoom===toRoom)return;
 const collections=['orders','posOrders','buggyBookings'];
 for(const name of collections){
  for(const row of Array.isArray(state?.[name])?state[name]:[]){
   if(String(row?.stayId||'')!==String(stayId))continue;
   row.room=toRoom;
   if(row.billRoom!==undefined&&String(row.billRoom)===String(fromRoom))row.billRoom=toRoom;
   if(row.hotelRoom!==undefined&&String(row.hotelRoom)===String(fromRoom))row.hotelRoom=toRoom;
  }
 }
 for(const request of Array.isArray(state?.requests)?state.requests:[]){
  if(String(request?.stayId||'')===String(stayId))request.room=toRoom;
 }
}

export function editBooking(state:any,s:any,b:any,by:string){
 if(['Checked Out','Cancelled'].includes(s.status))throw Error('This stay is closed. Its booking details cannot be edited.');
 if(s.extensions?.length&&(b.checkIn!==s.checkIn||b.checkOut!==s.checkOut||b.rateCents!==(s.rateCents??Math.round(s.base/((Date.parse(s.checkOut)-Date.parse(s.checkIn))/86400000)))))throw Error('This booking has stay extensions. Use Extend Stay to change its dates; other details can still be edited.');
 validatePackageChange(s,b);
 const trial={...state,stays:state.stays.filter((x:any)=>x.id!==s.id)};
 const validated=createDirectBooking(trial,{...b,requestId:crypto.randomUUID()},by,{allowClosedDates:b.checkIn===s.checkIn&&b.checkOut===s.checkOut});
 if(s.status==='In House'&&b.room!==s.room){const target=state.rooms.find((r:any)=>r.number===b.room);if(target.status!=='Available'||state.stays.some((x:any)=>x.id!==s.id&&x.room===b.room&&x.status==='In House'))throw Error('The destination room must be available before moving an in-house guest.');}
 const previous={guest:s.guest,room:s.room,checkIn:s.checkIn,checkOut:s.checkOut,pax:s.pax,meal:s.meal,source:s.source,base:s.base,rateCents:s.rateCents};
 if(s.status==='In House'&&b.room!==s.room){state.rooms.find((r:any)=>r.number===s.room).status='Cleaning';state.rooms.find((r:any)=>r.number===b.room).status='Occupied';}
 const transportPlan=b.transportPlan?mergeTransportPlanInternal(s.transportPlan,validated.transportPlan):s.transportPlan;
 Object.assign(s,{guest:validated.guest,room:validated.room,checkIn:validated.checkIn,checkOut:validated.checkOut,pax:validated.pax,meal:validated.meal,source:validated.source,transportPlan,rateCents:validated.rateCents,base:s.packageId||s.extensions?.length?s.base:validated.base});
 if(previous.room!==s.room)moveLinkedRoomReferences(state,String(s.id||''),String(previous.room||''),String(s.room||''));
 if(b.transportPlan){cancelTransportPlanBills(state,staleTransportBookingIds(transportPlan),by);syncTransportBuggy(state,s,'arrival',transportPlan?.arrival?.launch);syncTransportBuggy(state,s,'departure',transportPlan?.departure?.launch);}
 s.history.unshift({date:new Date().toISOString(),by,detail:previous.room!==s.room?'Booking details edited · Room '+previous.room+' → '+s.room+' · Linked bills moved':'Booking details edited',previous});
 return previous;
}
export function deleteBooking(state:any,s:any,by:string){
 const orders=(state.orders||[]).filter((o:any)=>o.stayId===s.id),posOrders=(state.posOrders||[]).filter((o:any)=>o.stayId===s.id);
 state.deletedBookings??=[];
 state.deletedBookings.push({stay:s,orders,posOrders,deletedAt:new Date().toISOString(),deletedBy:by});
 state.stays=state.stays.filter((x:any)=>x.id!==s.id);
 state.orders=(state.orders||[]).filter((o:any)=>o.stayId!==s.id);
 state.posOrders=(state.posOrders||[]).filter((o:any)=>o.stayId!==s.id);
 for(const ride of state.buggyBookings||[])if(ride.stayId===s.id&&ride.bookingType==='stay-transfer'&&!['Completed','Cancelled'].includes(String(ride.buggyStatus||''))){ride.cancelled=true;ride.cancelledAt=new Date().toISOString();ride.cancelledBy=by;ride.buggyStatus='Cancelled';}
 for(const q of state.requests||[])if(q.stayId===s.id)q.status='Deleted';
 if(s.status==='In House'&&!state.stays.some((x:any)=>x.room===s.room&&x.status==='In House'))state.rooms.find((r:any)=>r.number===s.room).status='Cleaning';
}

