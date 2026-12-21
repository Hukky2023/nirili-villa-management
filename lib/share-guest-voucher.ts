import {createBookingConfirmationPdf} from './booking-confirmation-pdf';
import {downloadBill} from './bill-pdf';
import type {GuestVoucher} from './stay-voucher';

// Keep file creation and sharing in the button gesture. The device chooses
// the recipient and app. No upload, public URL or background delivery.
export async function shareGuestVoucher(booking:GuestVoucher,saveOnly=false){
 const file=createBookingConfirmationPdf(booking);
 const payload={title:'Booking Confirmation',files:[file]};
 if(!saveOnly&&typeof navigator.share==='function'){
  try{
   if(navigator.canShare?.(payload)){
    await navigator.share(payload);
    return 'shared';
   }
  }catch(error){
   if((error as Error)?.name==='AbortError')return 'cancelled';
   // Some embedded browsers advertise sharing but reject PDF attachments.
  }
 }
 downloadBill(file);
 return 'download';
}
