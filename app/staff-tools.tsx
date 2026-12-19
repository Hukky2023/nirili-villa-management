'use client';
import {useEffect,useRef,useState} from 'react';
import {ArrowRight,Database,Search,X} from 'lucide-react';
import {matches,revisionMessage} from '../lib/portal-filters';

type Destination<T extends string>={id:T;label:string;group:string};
const keywords:Record<string,string>={
  Dashboard:'overview home today',Bookings:'arrivals departures calendar reservations check in check out',
  Rooms:'housekeeping cleaning room status',Guests:'guest folio contact directory',Excursions:'trips tours schedule boat',
  POS:'cashier food menu till orders',Transfers:'speedboat tickets manifest airport',Buggy:'driver buggy taxi',
  Bills:'invoices balances payments agents',Users:'staff accounts permissions',Partners:'agents operators',
  Channels:'channel manager booking.com',Reports:'revenue',ConnectedApps:'mobile'
};
export function StaffShortcuts<T extends string>({items,current,open}:{items:Destination<T>[];current:T;open:(id:T)=>void}){
  const dialog=useRef<HTMLDialogElement>(null),field=useRef<HTMLInputElement>(null);
  const [query,setQuery]=useState('');
  function show(){
    if(!dialog.current||dialog.current.open)return;
    setQuery('');
    dialog.current.querySelector('.nv-found')?.scrollTo(0,0);
    dialog.current.showModal();
    field.current?.focus();
  }
  useEffect(()=>{
    function shortcut(e:KeyboardEvent){
      if(e.defaultPrevented||e.isComposing||e.repeat||e.altKey||!(e.ctrlKey||e.metaKey)||e.key.toLowerCase()!=='k')return;
      if((e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable]'))return;
      if(document.querySelector('dialog[open], [aria-modal="true"], .booking-sheet, .phone-navigation'))return;
      e.preventDefault();
      show();
    }
    window.addEventListener('keydown',shortcut);
    return ()=>window.removeEventListener('keydown',shortcut);
  },[]);
  const found=items.filter(item=>matches(query,item.label,item.group,keywords[item.id]));
  const frequent=['Bookings','Rooms','Excursions','Transfers','Guests','POS','Dashboard','Partners','Buggy','Bills'];
  const quick=frequent.map(id=>items.find(item=>item.id===id)).filter((item):item is Destination<T>=>!!item).slice(0,4);
  function choose(id:T){
    dialog.current?.close();
    open(id);
  }
  return <div className="nv-shortcuts">
    <button className="nv-find" type="button" aria-haspopup="dialog" aria-keyshortcuts="Control+k Meta+k" onClick={show}>
      <Search size={17}/>Find a page<kbd>Ctrl K</kbd>
    </button>
    <nav aria-label="Frequent pages">{quick.map(item=><button type="button" key={item.id} aria-current={current===item.id?'page':undefined}
      onClick={()=>choose(item.id)}>{item.label.replace(/^Nirili /,'')}</button>)}</nav>
    <dialog ref={dialog} aria-labelledby="nv-find-title" onClick={e=>{if(e.target===e.currentTarget)dialog.current?.close()}}>
      <section>
        <header><strong id="nv-find-title">Find a page</strong><button type="button" aria-label="Close page search" onClick={()=>dialog.current?.close()}><X size={20}/></button></header>
        <input type="search" ref={field} aria-label="Find a page" placeholder="Try check in, trips or cashier" autoComplete="off"
          value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{
            if(e.key==='Enter'&&!e.nativeEvent.isComposing&&found.length){e.preventDefault();choose(found[0].id)}
          }}/>
        <div className="nv-found">{found.map(item=><button type="button" key={item.id} aria-current={current===item.id?'page':undefined} onClick={()=>choose(item.id)}>
          <span><small>{item.group}</small>{item.label}</span><ArrowRight size={17}/>
        </button>)}
        {!found.length&&<p role="status">No matching pages. Try another name.</p>}</div>
      </section>
    </dialog>
  </div>;
}

// A manual, read-only comparison. The existing automatic sync remains separate.
export function RevisionCheck(){
  const [message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  const request=useRef<AbortController|null>(null);
  useEffect(()=>()=>request.current?.abort(),[]);
  async function check(){
    if(request.current)return;
    const controller=new AbortController();
    request.current=controller;
    setBusy(true);setMessage('');
    const timeout=window.setTimeout(()=>controller.abort(),12000);
    try{
      const response=await fetch('/api/supabase-sync',{method:'GET',cache:'no-store',signal:controller.signal});
      if(!response.ok)throw Error();
      const text=revisionMessage(await response.json());
      const stamp=new Date().toLocaleTimeString('en-GB',{timeZone:'Indian/Maldives',hour12:false});
      setMessage(text+' · '+stamp+' Maldives');
    }catch{setMessage('Could not check revisions. Try again.')}
    finally{clearTimeout(timeout);request.current=null;setBusy(false)}
  }
  return <div className="nv-revision">
    <button type="button" disabled={busy} onClick={check}><Database size={17}/>{busy?'Checking…':'Check booking sync'}</button>
    <span role="status">{message}</span>
  </div>;
}
