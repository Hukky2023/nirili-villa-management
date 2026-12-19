'use client';
import {useId} from 'react';
import {useLanguage} from './ui-language';

const labels={
 en:['Guest discount','Guest price','We’ll email the guest price to the lead guest when the booking is confirmed. Your partner rate stays the same.','Enter 0–100% with up to two decimal places.','Booking saved. A guest email could not be sent. Please contact the guest directly.'],
 zh:['客人折扣','客人价格','预订确认后，我们会通过邮件将客人价格发送给主要客人。您的合作伙伴结算价不变。','请输入 0–100%，最多两位小数。','预订已保存。邮件发送失败，请直接联系客人。'],
 it:['Sconto ospite','Prezzo ospite','Alla conferma invieremo il prezzo via email all’ospite principale. La tua tariffa partner resta invariata.','Inserisci da 0 a 100% con massimo due decimali.','Prenotazione salvata. Invio email non riuscito. Contatta direttamente l’ospite.'],
 es:['Descuento al huésped','Precio del huésped','Al confirmar la reserva, enviaremos el precio por correo al huésped principal. Tu tarifa de socio no cambia.','Introduce un valor del 0 al 100% con hasta dos decimales.','Reserva guardada. No se pudo enviar un correo. Contacta directamente con el huésped.'],
 bn:['অতিথির ছাড়','অতিথির মূল্য','বুকিং নিশ্চিত হলে প্রধান অতিথিকে ইমেলে মূল্য জানানো হবে। আপনার পার্টনার রেট একই থাকবে।','০–১০০% লিখুন, দশমিকের পর সর্বোচ্চ দুই অঙ্ক।','বুকিং সংরক্ষিত হয়েছে। ইমেল পাঠানো যায়নি। অতিথির সঙ্গে সরাসরি যোগাযোগ করুন।'],
 ru:['Скидка гостю','Цена для гостя','При подтверждении мы отправим цену основному гостю по электронной почте. Ваш партнёрский тариф не изменится.','Введите от 0 до 100% с точностью до сотых.','Бронирование сохранено. Не удалось отправить письмо. Свяжитесь с гостем напрямую.'],
 de:['Gästerabatt','Gästepreis','Bei Bestätigung senden wir dem Hauptgast den Gästepreis per E-Mail. Ihr Partnertarif bleibt gleich.','0–100 % mit bis zu zwei Nachkommastellen eingeben.','Buchung gespeichert. Die E-Mail konnte nicht gesendet werden. Bitte kontaktieren Sie den Gast direkt.'],
 fr:['Réduction client','Prix client','À la confirmation, nous enverrons le prix par e-mail au client principal. Votre tarif partenaire reste inchangé.','Saisissez de 0 à 100 % avec deux décimales au maximum.','Réservation enregistrée. Échec de l’envoi de l’e-mail. Veuillez contacter le client directement.']
};

type Props={value:string;change:(value:string)=>void;price:string;invalid:boolean;disabled:boolean;summary?:boolean};

export function PartnerGuestPrice({value,change,price,invalid,disabled,summary}:Props){
 const [label,total,hint,error]=labels[useLanguage()];
 const id=useId();
 const field=<span className="nh-guest-percent">
  <input id={id} type="text" inputMode="decimal" autoComplete="off" placeholder="0"
   value={value} onFocus={e=>e.currentTarget.select()} onChange={e=>change(e.currentTarget.value)}
   aria-invalid={invalid} aria-describedby={id+'-hint'} disabled={disabled}/>
  <span aria-hidden="true">%</span>
 </span>;
 const amount=<strong aria-live="polite" aria-atomic="true">{invalid?'—':price}</strong>;
 const help=<small id={id+'-hint'} className={invalid?'is-error':''} role={invalid?'alert':undefined}>{invalid?error:hint}</small>;
 if(summary)return <>
  <div className="nh-guest-discount" translate="no"><dt><label htmlFor={id}>{label}</label></dt><dd>{field}</dd></div>
  <div className="nh-guest-price" translate="no"><dt>{total}</dt><dd>{amount}{help}</dd></div>
 </>;
 return <div className="nh-guest-quote" translate="no">
  <label htmlFor={id}>{label}</label>{field}
  <span>{total}</span>{amount}
  {help}
 </div>;
}

export function GuestEmailWarning(){
 const message=labels[useLanguage()][4];
 return <p className="nh-error" role="alert" translate="no">{message}</p>;
}
