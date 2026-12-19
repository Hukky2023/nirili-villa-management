// Partner-funded guest discounts are independent of the contracted partner rate.
export function guestDiscountPercent(value:unknown):number|null{
 if(value===undefined||value==='')return 0;
 if(typeof value!=='number'&&typeof value!=='string')return null;
 const raw=String(value).trim().replace(',','.');
 if(!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(raw))return null;
 const percent=Number(raw);
 return percent<=100?percent:null;
}

export function checkedGuestDiscount(value:unknown){
 const percent=guestDiscountPercent(value);
 if(percent===null)throw Error('Enter a guest discount from 0 to 100% with up to two decimal places.');
 return percent;
}

// Round once per booking reference, including a package booked on multiple dates.
export function guestPriceCents(publicCents:number,percent:number){
 const basisPoints=Math.round(percent*100);
 return Math.round(publicCents*(10000-basisPoints)/10000);
}

// Dated package orders split the public quote. One-date clients store the
// whole public quote on each leg. Never substitute a partner settlement.
export function savedGuestQuote(parts:any[]){
 const first=parts[0];
 if(!first||first.guestDiscountPercent===undefined)return null;
 const percent=guestDiscountPercent(first.guestDiscountPercent);
 if(percent===null||(first.packageGroupId&&parts.length!==first.packageParts))return null;
 if(parts.some(o=>o.partnerGuestConfirmation!==true||o.guestDiscountPercent!==percent||
  !Number.isSafeInteger(o.publicQuotedCents)||o.publicQuotedCents<0))return null;
 const total=first.packageTripKey?parts.reduce((sum,o)=>sum+o.publicQuotedCents,0):first.publicQuotedCents;
 return {guestDiscountPercent:percent,guestCents:guestPriceCents(total,percent)};
}
