import {readExcursionSchedulesPrimary} from './supabase-bridge';
import {authDb} from './auth';
import {buildExcursionManifest} from './excursion-manifest';
import {excursionDeparturePassed} from './guest-catalog';
import {excursionComponents,fridayExcursionBlackout,inferTripEndTime,timeRangesOverlap,validClockTime} from './excursion-operations';
import {isManualExcursionSchedule} from './manual-excursion-schedule';
import {packageItinerary,type PackageDates} from './special-package-booking';

const prefix='excursion-schedule:';
export async function schedulesForDate(date:string){
 const primary=await readExcursionSchedulesPrimary(date);
 if(primary.length)return primary.sort((a:any,b:any)=>String(a.time).localeCompare(String(b.time))||String(a.name).localeCompare(String(b.name)));
 const rows=await authDb().prepare('SELECT payload FROM operation_records WHERE key LIKE ?').bind(prefix+date+':%').all<any>();
 return (rows.results||[]).map((row:any)=>JSON.parse(row.payload)).sort((a:any,b:any)=>String(a.time).localeCompare(String(b.time))||String(a.name).localeCompare(String(b.name)));
}

// Only match the exact combination on its requested day. A full boat, a private
// departure or a missing combination leaves that pair for staff to schedule.
export async function planDatedPackage(dates:PackageDates,pax:number,state:any,resources:any){
 const trips=packageItinerary(dates);
 const days=new Map(await Promise.all([...new Set(trips.map(t=>t.date))].map(async date=>
  [date,await schedulesForDate(date)] as const
 )));
 const choices=trips.map(trip=>{
  const schedules=days.get(trip.date)||[];
  const available=[];
  for(const s of schedules){
   if(s.date!==trip.date||!isManualExcursionSchedule(s)||s.status!=='Open'||s.privateTrip||
    ['Guests boarded','Departed','Guests boarded & Departed','Arrived','Completed','Arrived & Completed','Cancelled','Canceled'].includes(s.tripStatus))continue;
   const parts=excursionComponents(s.name);
   if(parts.length!==trip.coverage.length||!trip.coverage.every(c=>parts.includes(c)))continue;
   const endTime=s.endTime||inferTripEndTime(s.name,s.time);
   if(!validClockTime(s.time)||!validClockTime(endTime)||endTime<=s.time||
    excursionDeparturePassed(s.date,s.time)||fridayExcursionBlackout(s.date,s.time,endTime))continue;
   const {totals}=buildExcursionManifest(s,schedules,state,resources,()=>false);
   if(totals.capacity-totals.boatPax<pax)continue;
   available.push({...s,endTime,coverage:[...trip.coverage],packageTripKey:trip.key});
  }
  return available;
 });
 // Two or three pairs can be requested for the same day. Try other times
 // before leaving a pair pending. Prefer the earliest feasible departures.
 let best:any[]=[];
 function visit(index:number,chosen:any[]){
  if(chosen.length+choices.length-index<=best.length)return;
  if(index===choices.length){best=chosen;return}
  for(const candidate of choices[index]){
   if(chosen.some(s=>s.date===candidate.date&&(s.id===candidate.id||timeRangesOverlap(s.time,s.endTime,candidate.time,candidate.endTime))))continue;
   visit(index+1,[...chosen,candidate]);
   if(best.length===choices.length)return;
  }
  visit(index+1,chosen);
 }
 visit(0,[]);
 return best;
}
