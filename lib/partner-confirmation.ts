import {savedGuestQuote} from './guest-excursion-price';
import {sendExternalExcursionBookedEmail,type ExcursionMail} from './excursion-email';
import {AGENT_SOURCE} from './excursion-agents';

// Called only after saving a pending -> approved transition. Existing bookings
// and staff-entered orders have no opt-in to these guest confirmations.
export function partnerConfirmation(orders:any[],order:any):ExcursionMail|null{
 if(order.source!==AGENT_SOURCE||order.partnerGuestConfirmation!==true||!order.agentId||!order.email||order.adminCreated)return null;
 const group=order.packageGroupId;
 const parts=group?orders.filter(o=>o.packageGroupId===group).sort((a,b)=>a.packagePart-b.packagePart):[order];
 const quote=savedGuestQuote(parts);
 if(!quote||parts.some(o=>o.kind!=='excursion'||o.approvalStatus!=='Approved'||o.status==='Cancelled'||
  o.source!==AGENT_SOURCE||o.agentId!==order.agentId||o.email!==order.email||o.adminCreated))return null;
 const first=parts[0];
 return {
  email:first.email,guest:first.leadGuestName||first.guestNames?.[0]||first.guest,
  reference:group||first.id,excursion:first.packageName||first.name,
  date:first.date,time:first.time||first.schedule?.time||'',quantity:first.quantity,
  quotedCents:quote.guestCents,guestDiscountPercent:quote.guestDiscountPercent,status:'Confirmed',
  ...(group?{packageSegments:parts.map(o=>({name:o.packageSegmentName||o.name,date:o.date,time:o.time||o.schedule?.time||'',endTime:o.endTime||o.schedule?.endTime||''}))}:{})
 };
}

export async function sendPartnerConfirmation(orders:any[],order:any){
 try{
  const mail=partnerConfirmation(orders,order);
  if(!mail)return;
  const result=await sendExternalExcursionBookedEmail(mail);
  if(!result.sent)console.warn('Partner guest confirmation email was not accepted.');
 }catch{
  // The booking was already saved. Do not prompt a second booking attempt.
  console.warn('Could not send partner guest confirmation email.');
 }
}
