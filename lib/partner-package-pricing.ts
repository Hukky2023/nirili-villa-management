import {roomRates, type RoomRates} from './room-rates.ts';

export const childAges = Array.from({length: 13}, (_, age) => age);

export function childAge(value: unknown): number | null {
 const age = typeof value === 'string' && /^\d{1,2}$/.test(value) ? Number(value) : value;
 return typeof age === 'number' && childAges.includes(age) ? age : null;
}

type Excursion = {cents: number; pricingUnit?: string};
type Commission = {roomDiscountPercent: number; excursionDiscountPercent: number; transferDiscountPercent: number};
type QuoteInput = {
 adults: number;
 childAges: number[];
 nights: number;
 meal: string;
 rates?: RoomRates;
 excursions: Excursion[];
 transfer: string;
 commission: Commission;
};

export function discountedCents(cents:number, percent:number) {
 return Math.max(0,Math.round(Math.max(0,Number(cents)||0)*(100-Math.max(0,Math.min(100,Number(percent)||0)))/100));
}

// Occupancy prices are whole-room tariffs. Children under three add nothing.
// For older children, halve the extra charge after applying the agent commission.
function familyCharge(adultsCost: number, withChildrenCost: number, percent: number) {
 return Math.round((discountedCents(adultsCost, percent) + discountedCents(withChildrenCost, percent)) / 2);
}

export const airportTransferCents = 3000;

export function partnerPackagePrice(input: QuoteInput) {
 const {adults, childAges: ages, nights, meal, excursions, commission} = input;
 const chargeableGuests = adults + ages.filter(age => age >= 3).length;
 const nightly = roomRates(input.rates)[meal] || [];
 const roomFor = (count: number) => (nightly[count - 1] ?? 0) * nights;
 const excursionsFor = (count: number) => excursions.reduce((sum, item) =>
  sum + item.cents * (item.pricingUnit === 'couple' ? Math.ceil(count / 2) : count), 0);
 const adultRoom = roomFor(adults), fullRoom = roomFor(chargeableGuests);
 const adultTrips = excursionsFor(adults), fullTrips = excursionsFor(chargeableGuests);
 const roomCents = familyCharge(adultRoom, fullRoom, commission.roomDiscountPercent);
 const excursionCents = familyCharge(adultTrips, fullTrips, commission.excursionDiscountPercent);
 const legs = input.transfer === 'return' ? 2 : input.transfer === 'arrival' ? 1 : 0;
 const publicTransferCents = airportTransferCents * chargeableGuests * legs;
 const transferCents = discountedCents(publicTransferCents, commission.transferDiscountPercent);
 return {
  publicRoomCents: familyCharge(adultRoom, fullRoom, 0), roomCents, roomDiscountPercent: commission.roomDiscountPercent,
  publicExcursionCents: familyCharge(adultTrips, fullTrips, 0), excursionCents, excursionDiscountPercent: commission.excursionDiscountPercent,
  publicTransferCents, transferCents, transferDiscountPercent: commission.transferDiscountPercent,
  totalCents: roomCents + excursionCents + transferCents,
 };
}

/** Use the booked transfer choice, not the current catalogue or net commission amount.
 * Older partner bookings can recover a missing inclusion flag from the original public quote.
 */
export function bookedPartnerTransfer(booking:any,stay?:any):'none'|'arrival'|'return' {
 const valid=(v:any):v is 'none'|'arrival'|'return'=>['none','arrival','return'].includes(v);
 if(valid(booking?.packageTransferOption))return booking.packageTransferOption;
 const legacy=(row:any):'arrival'|'return'|null=>{
  const label=String(row?.packageTransferLabel||'').toLowerCase();
  if(row?.packageIncludeTransfer===true)return label.includes('return')?'return':'arrival';
  return null;
 };
 const pricing=booking?.tourOperatorPricing;
 const publicCents=Number(pricing?.publicTransferCents);
 const adults=Number(booking?.adults),children=Number(booking?.children??0);
 const guests=Array.isArray(booking?.guests)?booking.guests:[];
 const childRows=guests.slice(adults,adults+children);
 if(Number.isSafeInteger(adults)&&adults>=1&&Number.isSafeInteger(children)&&children>=0&&childRows.length===children&&childRows.every((g:any)=>childAge(g.age)!==null)){
  const chargeable=adults+childRows.filter((g:any)=>Number(g.age)>=3).length;
  const oneWay=airportTransferCents*chargeable;
  if(publicCents===oneWay*2)return 'return';
  if(publicCents===oneWay)return 'arrival';
  if(publicCents===0&&pricing?.publicTransferCents!=null)return 'none';
 }
 if(legacy(booking))return legacy(booking)!;
 if(valid(booking?.transfer))return booking.transfer;
 if(booking?.packageIncludeTransfer===false)return 'none';
 if(valid(stay?.packageTransferOption))return stay.packageTransferOption;
 return legacy(stay)||'none';
}
