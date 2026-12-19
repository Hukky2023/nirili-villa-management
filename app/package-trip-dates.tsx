'use client';

import {packageItinerary,type PackageDates} from '../lib/special-package-booking';
import './package-trip-dates.css';

export default function PackageTripDates({value,change,minimum,checkout,disabled=false}:{
 value:PackageDates;change:(value:PackageDates)=>void;minimum?:string;checkout?:string;disabled?:boolean;
}){
 const last=checkout?Date.parse(checkout)-86400000:NaN;
 const maximum=Number.isFinite(last)?new Date(last).toISOString().slice(0,10):undefined;
 return <fieldset className="nv-package-dates full" disabled={disabled}>
  <legend>Special Package</legend>
  {packageItinerary(value).map(({key,name,date},index)=>{
   const [first,second]=name.split(' + ');
   return <label key={key}>
    <span><b aria-hidden="true">{index+1}</b><span>{first} + {second}</span></span>
    <input type="date" required min={minimum||undefined} max={maximum} value={date}
     onChange={e=>change({...value,[key]:e.currentTarget.value})}/>
   </label>;
  })}
 </fieldset>;
}
