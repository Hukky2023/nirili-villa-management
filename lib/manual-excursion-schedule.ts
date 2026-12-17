// Legacy generated rows are retained for booking history, but cannot accept new bookings.
export function isManualExcursionSchedule(schedule:any):boolean {
 if(schedule?.manualSchedule===true||schedule?.createdFromRequest)return true;
 if(/^std(?:-|_)/i.test(String(schedule?.id||'')))return false;
 return schedule?.standardDaily!==true||!!schedule?.vesselId;
}
