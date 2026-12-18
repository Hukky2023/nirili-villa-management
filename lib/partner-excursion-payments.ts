import {agentOrders} from './excursion-agents';
import {walkInExcursionPaidCents} from './walkin-excursion-access';
import {readRecord,saveRecord} from './operation-records';
import {digest} from './auth';

type PaymentRequest={id:string;agentId:string;agentName:string;amountCents:number;month:string;method?:'Cash'|'Bank transfer';status:'Pending'|'Approved'|'Rejected';createdAt:string;receiptName:string;receiptType:string;receiptHash:string;reference:string;reviewedAt?:string;reviewedBy?:string;reason?:string;allocations?:{orderId:string;cents:number}[]};
const rows=(state:any):PaymentRequest[]=>state.agentExcursionPaymentRequests||[];
const eligible=(state:any,id:string,month:string)=>agentOrders(state,id).filter(o=>o.approvalStatus==='Approved'&&o.status!=='Cancelled'&&String(o.date||'').startsWith(month)).sort((a,b)=>String(a.date).localeCompare(String(b.date))||String(a.id).localeCompare(String(b.id)));
const balance=(o:any)=>Math.max(0,Math.round(Number(o.cents)||0)-walkInExcursionPaidCents(o));
export function paymentRequests(state:any,agentId?:string){return rows(state).filter(p=>!agentId||p.agentId===agentId).map(({receiptHash,...p})=>p).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));}
export function paymentBalance(state:any,id:string,month:string){
 const outstanding=eligible(state,id,month).reduce((n,o)=>n+balance(o),0);
 const pending=rows(state).filter(p=>p.agentId===id&&p.month===month&&p.status==='Pending').reduce((n,p)=>n+p.amountCents,0);
 return {outstanding,pending,available:Math.max(0,outstanding-pending)};
}
export async function submitPartnerPayment(state:any,agent:{id:string;name:string},body:any){
 const amountCents=Number(body.amountCents),month=String(body.month||''),id=String(body.id||'');
 if(!/^[a-f0-9-]{36}$/.test(id)||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||!Number.isSafeInteger(amountCents)||amountCents<=0)throw Error('Enter a valid payment amount and month.');
 const old=rows(state).find(p=>p.id===id);
 if(old){if(old.agentId!==agent.id)throw Error('Invalid request.');return old;}
 if(amountCents>paymentBalance(state,agent.id,month).available)throw Error('Amount exceeds the available balance after pending requests.');
 const method=body.method??'Bank transfer';
 if(method!=='Cash'&&method!=='Bank transfer')throw Error('Choose a valid payment method.');
 const receipt=String(body.receipt||''),type=String(body.receiptType||'');
 let receiptHash='';
 if(method==='Cash'&&(receipt||type))throw Error('Cash payments do not require a transfer slip.');
 if(method==='Bank transfer'){
 if(receipt.length>1400000||!['image/jpeg','image/png','application/pdf'].includes(type)||! /^[A-Za-z0-9+/]+={0,2}$/.test(receipt))throw Error('Attach a JPG, PNG or PDF slip up to 1 MB.');
 let bytes:string;try{bytes=atob(receipt);}catch{throw Error('Invalid receipt file.');}
 if(bytes.length>1048576||!(type==='application/pdf'?bytes.startsWith('%PDF-'):type==='image/png'?bytes.startsWith('\x89PNG\r\n\x1a\n'):bytes.startsWith('\xff\xd8\xff')))throw Error('Invalid receipt file.');
 receiptHash=await digest(receipt);
 if(rows(state).some(p=>p.receiptHash===receiptHash&&p.status!=='Rejected'))throw Error('This payment slip has already been submitted.');
 const key='agent-payment-slip:'+id;
 const stored=await readRecord<{agentId:string;receipt:string;type:string}>(key);
 if(stored){if(stored.value.agentId!==agent.id||stored.value.receipt!==receipt||stored.value.type!==type)throw Error('Invalid receipt request.');}
 else if(!await saveRecord(key,{agentId:agent.id,receipt,type},0,'agent:'+agent.id))throw Error('Receipt upload conflict. Retry.');
 }
 const request:PaymentRequest={id,agentId:agent.id,agentName:agent.name,amountCents,month,method,status:'Pending',createdAt:new Date().toISOString(),receiptName:method==='Cash'?'':String(body.receiptName||'Payment slip').slice(0,120),receiptType:type,receiptHash,reference:String(body.reference||'').trim().slice(0,120)};
 state.agentExcursionPaymentRequests=[...rows(state),request];return request;
}
export function resolvePartnerPayment(state:any,id:string,approve:boolean,by:string,reason:string){
 const p=rows(state).find(x=>x.id===id);
 if(!p)throw Error('Payment request not found.');
 if(p.status!=='Pending')return p;
 if(approve){
  const orders=eligible(state,p.agentId,p.month);
  if(orders.reduce((n,o)=>n+balance(o),0)<p.amountCents)throw Error('Outstanding balance has changed. Reject the request or review existing payments.');
  let remaining=p.amountCents;const allocations:{orderId:string;cents:number}[]=[];
  for(const o of orders){const cents=Math.min(remaining,balance(o));if(!cents)continue;
   o.excursionPayments=[...(o.excursionPayments||[]),{id:p.id+':'+o.id,cents,method:p.method||'Bank transfer',reference:p.reference||p.id,date:new Date().toISOString(),by,agentPaymentRequestId:p.id}];
   allocations.push({orderId:o.id,cents});remaining-=cents;if(!remaining)break;
  }
  p.allocations=allocations;
 }
 p.status=approve?'Approved':'Rejected';p.reviewedAt=new Date().toISOString();p.reviewedBy=by;p.reason=String(reason||'').slice(0,300);return p;
}
export async function paymentSlip(state:any,id:string){
 const p=rows(state).find(x=>x.id===id);if(!p||p.method==='Cash')return null;
 const receipt=await readRecord<{agentId:string;receipt:string;type:string}>('agent-payment-slip:'+id);
 if(!receipt||receipt.value.agentId!==p.agentId)return null;
 return receipt.value;
}
