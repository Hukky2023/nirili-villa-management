'use client';
import {useEffect,useState} from 'react';
import {Check,Copy,Search,WifiOff} from 'lucide-react';
import {useLanguage} from './ui-language';

// These messages are also used outside the translated booking layouts.
const messages={
  en:['Copy reference','Copied','Select and copy the reference','Offline. Check your connection before submitting.','No matches','Skip to content'],
  zh:['复制编号','已复制','请选择并复制编号','已离线。提交前请检查网络连接。','没有匹配结果','跳至内容'],
  it:['Copia il codice','Copiato','Seleziona e copia il codice','Sei offline. Controlla la connessione prima di inviare.','Nessun risultato','Vai al contenuto'],
  es:['Copiar referencia','Copiada','Selecciona y copia la referencia','Sin conexión. Comprueba la conexión antes de enviar.','Sin resultados','Saltar al contenido'],
  bn:['রেফারেন্স কপি করুন','কপি হয়েছে','রেফারেন্স বেছে কপি করুন','অফলাইন। জমা দেওয়ার আগে সংযোগ পরীক্ষা করুন।','কোনো ফলাফল নেই','মূল বিষয়বস্তুতে যান'],
  ru:['Копировать номер','Скопировано','Выделите и скопируйте номер','Вы не в сети. Проверьте подключение перед отправкой.','Совпадений нет','К содержимому'],
  de:['Referenz kopieren','Kopiert','Referenz markieren und kopieren','Offline. Bitte vor dem Absenden die Verbindung prüfen.','Keine Treffer','Zum Inhalt'],
  fr:['Copier la référence','Référence copiée','Sélectionnez et copiez la référence','Hors ligne. Vérifiez la connexion avant l’envoi.','Aucun résultat','Aller au contenu']
};

export function CopyReference({value}:{value:string}){
  const [state,setState]=useState(0);
  const labels=messages[useLanguage()];
  useEffect(()=>{setState(0)},[value]);
  if(!value)return null;
  async function copy(){
    try{await navigator.clipboard.writeText(String(value));setState(1)}
    catch{setState(2)}
  }
  return <div className="nv-copy" translate="no">
    <button type="button" onClick={copy}>{state===1?<Check size={16}/>:<Copy size={16}/>}<span role="status">{labels[state]}</span></button>
    {state===2&&<input readOnly value={value} aria-label={labels[2]} onFocus={e=>e.target.select()} onClick={e=>e.currentTarget.select()}/>}
  </div>;
}

export function ListSearch({value,change,count,total,label='Search'}:{
  value:string;change:(value:string)=>void;count:number;total:number;label?:string;
}){
  const labels=messages[useLanguage()];
  if(!total&&!value)return null;
  return <div className="nv-list-search">
    <label><Search size={18} aria-hidden="true"/><input type="search" value={value} autoComplete="off" aria-label={label}
      placeholder={label} onChange={e=>change(e.target.value)}/></label>
    <span role="status" translate="no">{count?count+' / '+total:labels[4]}</span>
    {value&&<button type="button" onClick={()=>change('')}>All</button>}
  </div>;
}

export function PortalTools(){
  const [offline,setOffline]=useState(false);
  const labels=messages[useLanguage()];
  useEffect(()=>{
    const update=()=>setOffline(!navigator.onLine);
    update();
    window.addEventListener('offline',update);
    window.addEventListener('online',update);
    return ()=>{window.removeEventListener('offline',update);window.removeEventListener('online',update)};
  },[]);
  function skip(){
    const target=document.querySelector<HTMLElement>('main h1')??document.querySelector<HTMLElement>('main, [role="main"], h1, form, h2');
    if(!target)return;
    if(!target.hasAttribute('tabindex')){
      target.tabIndex=-1;
      target.addEventListener('blur',()=>target.removeAttribute('tabindex'),{once:true});
    }
    target.focus();
    target.scrollIntoView({block:'start'});
  }
  return <>
    <button translate="no" className="nv-skip" type="button" onClick={skip}>{labels[5]}</button>
    {offline&&<div translate="no" className="nv-offline" role="status"><WifiOff size={18}/>{labels[3]}</div>}
  </>;
}
