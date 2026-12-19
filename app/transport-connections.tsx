'use client';
import {useEffect,useState} from 'react';
import {RefreshCw,ExternalLink,Ship,CalendarDays,Users,TicketCheck,Link2} from 'lucide-react';
import './transport-connections.css';
type Status={status:string;ledger:string;revision:number;checkedAt:string;totals:{boats:number;operators:number;schedules:number;upcomingJourneys:number;reservedSeats:number};apps:{id:string;name:string;role:string;url:string;availability?:'development';downloadUrl?:string;downloadLabel?:string}[];note:string};
export default function TransportConnections(){
 const [data,setData]=useState<Status|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function refresh(){setBusy(true);setError('');try{const r=await fetch('/api/transport/connections',{cache:'no-store',credentials:'same-origin'});const j=await r.json();if(!r.ok)throw Error(j.error||'Unable to read transport integration');setData(j)}catch(e){setError(e instanceof Error?e.message:'Unable to check connected apps')}finally{setBusy(false)}}
 useEffect(()=>{void refresh()},[]);
 return <section className="nt-connect">
  <div className="nt-connect-head"><div><span>ONE SHARED TRANSPORT SYSTEM</span><h2>Connected Apps</h2><p>Nirili Connect and NTadmin share the management transport ledger. PT-nirili uses the existing partner portal and permissions. Nirili Villa Management is the official Android staff and admin app using the same management website.</p></div><button type="button" onClick={()=>void refresh()} disabled={busy}><RefreshCw size={17}/>{busy?'Checking…':'Refresh'}</button></div>
  {error&&<p role="alert" className="nt-connect-error">{error}</p>}
  {data&&<><p className="nt-connect-status"><Link2 size={17}/> Management ledger connected · Revision {data.revision}</p>
    <div className="nt-connect-stats">{[
     ['Active boats',data.totals.boats,Ship],
     ['Operators',data.totals.operators,Users],
     ['Active schedules',data.totals.schedules,CalendarDays],
     ['Reserved future seats',data.totals.reservedSeats,TicketCheck]
    ].map(([name,value,Icon]:any)=><div key={name}><Icon size={20}/><strong>{value}</strong><small>{name}</small></div>)}</div>
    <div className="nt-connect-apps">{data.apps.map(a=><article key={a.id}><div><h3>{a.name}</h3><p>{a.role}</p></div><div style={{display:'flex',gap:8,flexWrap:'wrap'}}>{a.url?<a href={a.url} target="_blank" rel="noopener noreferrer">{a.id==='nirili-management-mobile'?'Open management website':'Open app'} <ExternalLink size={16}/></a>:<span className="nt-connect-pending">In development</span>}{a.downloadUrl&&<a href={a.downloadUrl} target="_blank" rel="noopener noreferrer">{a.downloadLabel||'Download APK'} <ExternalLink size={16}/></a>}</div></article>)}</div>
    <p className="nt-connect-note">Live transport source: {data.ledger}. {data.note}</p>
    <p className="nt-connect-note">Last checked: {new Intl.DateTimeFormat('en-GB',{timeZone:'Indian/Maldives',dateStyle:'medium',timeStyle:'short'}).format(new Date(data.checkedAt))}</p>
  </>}
  {!data&&!error&&<p>Checking the shared transport system…</p>}
 </section>;
}
