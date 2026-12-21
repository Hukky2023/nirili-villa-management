'use client';

import {useState} from 'react';
import {Download,Share2} from 'lucide-react';
import {shareGuestVoucher} from '../lib/share-guest-voucher';
import type {GuestVoucher} from '../lib/stay-voucher';
import './stay-voucher-actions.css';

export default function StayVoucherActions({booking}:{booking:GuestVoucher}){
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
 async function prepare(saveOnly:boolean){
  if(busy)return;
  setBusy(true);setMessage('');
  try{
   const result=await shareGuestVoucher(booking,saveOnly);
   if(result==='download')setMessage('Attach Booking Confirmation.pdf from your downloads in WhatsApp or email.');
   if(result==='shared')setMessage('PDF handed to the sharing app. Check the recipient before sending.');
  }catch{setMessage('Could not prepare the guest PDF. Please try again.');}
  finally{setBusy(false);}
 }
 return <div className="nv-voucher-actions">
  <button type="button" disabled={busy} onClick={()=>void prepare(false)}>
   <Share2 aria-hidden="true"/>{busy?'Preparing PDF…':'Share Booking Voucher'}
  </button>
  <div>
   <small role="status">{message||'Choose WhatsApp or an email app to share the PDF.'}</small>
   <button type="button" disabled={busy} onClick={()=>void prepare(true)}>
    <Download aria-hidden="true"/>Save PDF
   </button>
  </div>
 </div>;
}
