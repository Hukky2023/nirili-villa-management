'use client';
import {childCategory,maxPartnerGuests,resizeGuests,type PartnerGuest} from '../lib/partner-excursion-guests';
import {useLanguage} from './ui-language';

const messages={
 en:['Adults','Children','Lead guest full name','Adult','Child','Full name','Age','Under 1','Lead guest phone','Include the country code','Lead guest email','For booking confirmations','EU fin sizes (optional)','Select an age for each child to see the price.'],
 zh:['成人','儿童','主要客人全名','成人','儿童','全名','年龄','未满 1 岁','主要客人电话','请输入国家或地区代码','主要客人邮箱','用于接收预订确认','脚蹼欧码（可选）','请为每位儿童选择年龄以查看价格。'],
 it:['Adulti','Bambini','Nome e cognome dell’ospite principale','Adulto','Bambino','Nome e cognome','Età','Meno di 1','Telefono dell’ospite principale','Includi il prefisso internazionale','Email dell’ospite principale','Per la conferma della prenotazione','Misure pinne UE (facoltative)','Seleziona l’età di ogni bambino per vedere il prezzo.'],
 es:['Adultos','Niños','Nombre completo del huésped principal','Adulto','Niño','Nombre completo','Edad','Menos de 1','Teléfono del huésped principal','Incluye el código de país','Correo del huésped principal','Para confirmar la reserva','Tallas de aletas UE (opcional)','Selecciona la edad de cada niño para ver el precio.'],
 bn:['প্রাপ্তবয়স্ক','শিশু','প্রধান অতিথির পুরো নাম','প্রাপ্তবয়স্ক','শিশু','পুরো নাম','বয়স','১ বছরের কম','প্রধান অতিথির ফোন','দেশের কোড দিন','প্রধান অতিথির ইমেল','বুকিং নিশ্চিতকরণের জন্য','ইইউ ফিনের মাপ (ঐচ্ছিক)','মূল্য দেখতে প্রতিটি শিশুর বয়স নির্বাচন করুন।'],
 ru:['Взрослые','Дети','Полное имя основного гостя','Взрослый','Ребёнок','Полное имя','Возраст','До 1 года','Телефон основного гостя','Укажите код страны','Почта основного гостя','Для подтверждения бронирования','Размеры ласт ЕС (необязательно)','Выберите возраст каждого ребёнка, чтобы увидеть цену.'],
 de:['Erwachsene','Kinder','Vollständiger Name des Hauptgastes','Erwachsener','Kind','Vollständiger Name','Alter','Unter 1','Telefon des Hauptgastes','Mit Ländervorwahl','E-Mail des Hauptgastes','Für Buchungsbestätigungen','EU-Flossengrößen (optional)','Wählen Sie das Alter jedes Kindes, um den Preis zu sehen.'],
 fr:['Adultes','Enfants','Nom complet du client principal','Adulte','Enfant','Nom complet','Âge','Moins de 1 an','Téléphone du client principal','Avec indicatif du pays','E-mail du client principal','Pour la confirmation de réservation','Pointures de palmes UE (facultatif)','Sélectionnez l’âge de chaque enfant pour voir le tarif.']
};

type Props={
 guests:PartnerGuest[];change:(guests:PartnerGuest[])=>void;
 phone:string;setPhone:(value:string)=>void;email:string;setEmail:(value:string)=>void;
 fixedCount?:boolean;disabled?:boolean;needsFootSizes?:boolean;showPriceHint?:boolean;
};

function options(from:number,to:number){
 return Array.from({length:to-from+1},(_,i)=><option key={from+i} value={from+i}>{from+i}</option>);
}

export default function PartnerGuestFields({guests,change,phone,setPhone,email,setEmail,fixedCount,disabled,needsFootSizes,showPriceHint}:Props){
 const [adultLabel,childLabel,lead,adult,child,fullName,age,underOne,phoneLabel,code,emailLabel,confirm,fins,priceHint]=messages[useLanguage()];
 const adults=guests.filter(g=>g.age==='adult').length,children=guests.length-adults;
 const update=(i:number,patch:Partial<PartnerGuest>)=>change(guests.map((g,j)=>i===j?{...g,...patch}:g));
 let adultNumber=0,childNumber=0;
 const labels=guests.map(g=>g.age==='adult'?adult+' '+(++adultNumber):child+' '+(++childNumber));
 return <fieldset className="nh-partner-guests" disabled={disabled} translate="no">
  <div className="nh-party-counts">
   <label><span>{adultLabel} (12+)</span>
    <select value={adults} disabled={fixedCount} onChange={e=>change(resizeGuests(guests,'adult',Number(e.target.value)))}>
     {options(children?0:1,maxPartnerGuests-children)}
    </select>
   </label>
   <label><span>{childLabel} (0–11)</span>
    <select value={children} disabled={fixedCount} onChange={e=>change(resizeGuests(guests,'child',Number(e.target.value)))}>
     {options(adults?0:1,maxPartnerGuests-adults)}
    </select>
   </label>
  </div>
  {guests.map((g,i)=>{
   const minor=g.age!=='adult';
   const min=fixedCount&&g.age==='child'?3:0,max=fixedCount&&g.age==='infant'?2:11;
   return <div key={labels[i]} className="nh-party-person">
    <div className={minor?'nh-party-child':'nh-party-adult'}>
     <label><span>{i===0?lead:labels[i]}</span>
      <input required maxLength={100} pattern=".*\S.*" autoComplete="off" placeholder={fullName}
       value={g.name} onChange={e=>update(i,{name:e.target.value})}/>
     </label>
     {minor&&<label><span>{age}</span>
      <select required value={g.years??''} aria-label={labels[i]+' · '+age} onChange={e=>{
       const years=Number(e.target.value);
       update(i,{years,age:childCategory(years)});
      }}>
       <option value="" disabled>—</option>
       {min===0&&<option value={0}>{underOne}</option>}
       {options(Math.max(1,min),max)}
      </select>
     </label>}
    </div>
    {i===0&&<div className="nh-party-contacts">
     <label><span>{phoneLabel}</span>
      <input required type="tel" maxLength={30} autoComplete="tel" placeholder="+960 7XX XXXX"
       pattern="\+.*" title={code} value={phone} onChange={e=>setPhone(e.target.value)}/>
      <small>{code}</small>
     </label>
     <label><span>{emailLabel}</span>
      <input required type="email" maxLength={254} autoComplete="email" placeholder="guest@example.com"
       value={email} onChange={e=>setEmail(e.target.value)}/>
      <small>{confirm}</small>
     </label>
    </div>}
   </div>;
  })}
  {showPriceHint&&guests.some(g=>g.age!=='adult'&&g.years===null)&&<small role="status">{priceHint}</small>}
  {needsFootSizes&&<details className="nh-party-fins">
   <summary>{fins}</summary>
   <div>{guests.map((g,i)=><label key={labels[i]}><span>{labels[i]}</span>
    <input type="number" inputMode="numeric" min={15} max={50} placeholder="15–50"
     value={g.feet} onChange={e=>update(i,{feet:e.target.value})}/>
   </label>)}</div>
  </details>}
 </fieldset>;
}
