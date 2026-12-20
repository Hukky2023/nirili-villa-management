export const maxPartnerGuests=20;

export type PartnerGuest={
 name:string;
 age:'adult'|'child'|'infant';
 years:number|null;
 feet:string;
};

export function newGuest(age:'adult'|'child'='adult'):PartnerGuest{
 return {name:'',age,years:null,feet:''};
}

export function childCategory(years:number){
 return years<3?'infant':'child';
}

// Resize only the requested group. Changing the adult count must not shift
// children's names, ages or equipment into adult slots or vice versa.
export function resizeGuests(rows:PartnerGuest[],group:'adult'|'child',count:number){
 const matches=(g:PartnerGuest)=>group==='adult'?g.age==='adult':g.age!=='adult';
 const current=rows.filter(matches).length;
 const total=rows.length-current+count;
 if(!Number.isInteger(count)||count<0||total<1||total>maxPartnerGuests||current===count)return rows;
 if(count<current){
  let kept=0;
  return rows.filter(g=>!matches(g)||++kept<=count);
 }
 const next=rows.slice();
 const firstChild=next.findIndex(g=>g.age!=='adult');
 next.splice(group==='adult'&&firstChild>=0?firstChild:next.length,0,
  ...Array.from({length:count-current},()=>newGuest(group)));
 return next;
}

export function guestsForEdit(trip:{
 guestNames:string[];guestCategories:string[];guestAges?:(number|null)[];footSizes:(number|null)[];
}):PartnerGuest[]{
 return trip.guestNames.map((name,i)=>{
  const category=trip.guestCategories[i];
  return {name,age:category==='child'||category==='infant'?category:'adult',
   years:trip.guestAges?.[i]??null,feet:String(trip.footSizes[i]??'')};
 });
}

export function partnerGuestFields(rows:PartnerGuest[],includeFeet=true){
 return {
  guestNames:rows.map(g=>g.name.trim()),
  guestCategories:rows.map(g=>g.age),
  guestAges:rows.map(g=>g.age==='adult'?null:g.years),
  footSizes:includeFeet?rows.map(g=>g.feet.trim()===''?null:Number(g.feet)):[]
 };
}

// The new count-based forms send one entry per person, including a null
// placeholder for every adult. Older clients only sent the fare categories.
export function checkedPartnerAges(value:unknown,categories:string[],phone:string):(number|null)[]|undefined{
 if(value===undefined)return undefined;
 if(!/^\+[1-9]\d{7,14}$/.test(phone.replace(/[\s()-]/g,'')))throw Error('Enter the lead guest phone number with country code, starting with +.');
 if(!Array.isArray(value)||value.length!==categories.length)throw Error('Select an age for each child.');
 return categories.map((category,i)=>{
  const years=value[i];
  if(category==='adult'&&years===null)return null;
  if(!Number.isInteger(years)||years<0||years>11||category!==childCategory(years)){
   throw Error('Check each child’s age. Guests aged 12 or older count as adults.');
  }
  return years;
 });
}
