// A trip ID can recur on different days. Validate the whole response before
// exposing any bookings or shared boat totals for the date on screen.
export type ExcursionDay = {
 date:string;
 schedules:any[];
 sharedBoatGroups:Record<string,any>;
 unscheduledRequests:any[];
 warning?:string;
};
export function createExcursionDayReader(){
 let active:AbortController|null=null;
 function cancel(){
  const prior=active;
  active=null;
  prior?.abort();
 }
 async function read(date:string):Promise<ExcursionDay|null>{
  cancel();
  const controller=new AbortController();
  active=controller;
  const timer=setTimeout(()=>controller.abort(),20000);
  try{
   const response=await fetch('/api/excursion-schedules?date='+encodeURIComponent(date),{
    cache:'no-store',signal:controller.signal
   });
   if(active!==controller)return null;
   if(!response.ok){
    if(response.status===401||response.status===403)throw Error('Please check your sign-in and excursion permissions.');
    throw Error('The schedule service is unavailable. Please try again.');
   }
   const day=await response.json() as ExcursionDay;
   if(active!==controller)return null;
   if(day?.date!==date||!Array.isArray(day.schedules)||!Array.isArray(day.unscheduledRequests)||
      day.schedules.some(item=>item?.date!==date)||day.unscheduledRequests.some(item=>item?.date!==date)){
    throw Error('The schedule did not match the selected date. Please reload.');
   }
   return day;
  }catch(error){
   // A later selection owns the screen, including its loading and error state.
   if(active!==controller)return null;
   if(controller.signal.aborted)throw Error('The schedule took too long to load. Please try again.');
   throw error;
  }finally{
   clearTimeout(timer);
   if(active===controller)active=null;
  }
 }
 return {read,cancel,busy:()=>active!==null};
}
