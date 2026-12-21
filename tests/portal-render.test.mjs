import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {createElement as h} from 'react';
import {renderToStaticMarkup as render} from 'react-dom/server';
import * as guestFields from '../lib/partner-excursion-guests.ts';
import * as packages from '../lib/special-package-booking.ts';
import * as filters from '../lib/portal-filters.ts';

const require=createRequire(import.meta.url),ts=require('typescript');
function components(name,lang='en'){
  const fileName='app/'+name+'.tsx';
  const result=ts.transpileModule(readFileSync(fileName,'utf8'),{
    fileName,reportDiagnostics:true,compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
  });
  assert.deepEqual(result.diagnostics.map(d=>d.messageText),[]);
  const mod={exports:{}};
  new Function('require','module','exports',result.outputText)(id=>{
    if(id==='../lib/partner-excursion-guests')return guestFields;
    if(id==='../lib/special-package-booking')return packages;
    if(id==='./package-trip-dates.css'||id==='./stay-voucher-actions.css')return {};
    if(id==='../lib/share-guest-voucher')return {shareGuestVoucher:()=>assert.fail()};
    if(id==='../lib/portal-filters')return filters;
    if(id==='./ui-language')return {useLanguage:()=>lang};
    return require(id);
  },mod,mod.exports);
  return mod.exports;
}
test('staff shortcuts only render destinations provided by the permission filter',()=>{
  const {StaffShortcuts}=components('staff-tools');
  const markup=render(h(StaffShortcuts,{items:[{id:'Excursions',label:'Nirili Excursions',group:'Tours'}],current:'Excursions',open:()=>assert.fail()}));
  assert.match(markup,/Nirili Excursions/);
  assert.match(markup,/aria-current="page"/);
  assert.doesNotMatch(markup,/Dashboard|Bookings|Reports|Rooms|Users|Connected Apps/);
});
test('empty search shows a result message and a non-submitting reset',()=>{
  const {ListSearch}=components('portal-tools');
  const markup=render(h(ListSearch,{total:7,count:0,value:'test',change:()=>assert.fail()}));
  assert.match(markup,/No matches/);
  assert.match(markup,/type="button">All/);
  assert.match(markup,/type="search"/);
});
test('guest copy controls render in every supported language and omit empty references',()=>{
  for(const lang of ['en','zh','it','es','bn','ru','de','fr']){
    const {CopyReference,PortalTools}=components('portal-tools',lang);
    assert.equal(render(h(CopyReference,{value:''})),'');
    const markup=render(h(CopyReference,{value:'SAMPLE'}));
    assert.match(markup,/type="button"/);
    assert.match(markup,/role="status">[^<]+</);
    assert.match(render(h(PortalTools)),/nv-skip/);
  }
});
test('Special Package renders three labelled, required dates with stay limits',()=>{
 const Fields=components('package-trip-dates').default;
 const markup=render(h(Fields,{minimum:'2030-01-01',checkout:'2030-01-09',change:()=>assert.fail(),
  value:{'shark-turtle':'2030-01-07','sandbank-coral':'2030-01-03','dolphin-fishing':'2030-01-06'}}));
 assert.equal(markup.match(/type="date"/g)?.length,3);
 assert.equal(markup.match(/required=""/g)?.length,3);
 assert.equal(markup.match(/min="2030-01-01"/g)?.length,3);
 assert.equal(markup.match(/max="2030-01-08"/g)?.length,3);
 assert.match(markup,/Shark Snorkeling.*Turtle Snorkeling.*2030-01-07.*Sandbank.*Coral Garden.*2030-01-03.*Dolphin Watching.*Fishing with Dinner.*2030-01-06/);
});

test('partner discount inputs and live guest prices render in both locations in all portal languages',()=>{
 for(const lang of ['en','zh','it','es','bn','ru','de','fr']){
  const {PartnerGuestPrice,GuestEmailWarning}=components('partner-guest-price',lang);
  for(const summary of [true,false]){
   const props={summary,price:'$198',value:'10',invalid:false,disabled:false,change:()=>assert.fail()};
   const markup=render(h(PartnerGuestPrice,props));
   assert.match(markup,/inputMode="decimal"/i);
   assert.match(markup,/value="10"/);
   assert.match(markup,/aria-live="polite"/);
   assert.match(markup,/\$198/);
   assert.match(markup,/<label for=/);
   const invalid=render(h(PartnerGuestPrice,{...props,invalid:true,value:'101'}));
   assert.match(invalid,/aria-invalid="true"/);
   assert.doesNotMatch(invalid,/\$198/);
  }
  assert.match(render(h(GuestEmailWarning)),/role="alert"/);
 }
});

test('partner guest dropdowns produce one name per guest, a required age per child and a single lead contact',()=>{
 const {newGuest,resizeGuests}=guestFields;
 const guests=resizeGuests(resizeGuests([newGuest()],'adult',3),'child',2);
 for(const lang of ['en','zh','it','es','bn','ru','de','fr']){
  const {default:Fields}=components('partner-guest-fields',lang);
  const props={guests,phone:'',email:'',change:()=>assert.fail(),setPhone:()=>assert.fail(),setEmail:()=>assert.fail(),showPriceHint:true};
  const markup=render(h(Fields,props));
  assert.equal((markup.match(/<select\b/g)||[]).length,4);
  assert.equal((markup.match(/<select[^>]*required/g)||[]).length,2);
  assert.equal((markup.match(/maxLength="100"/gi)||[]).length,5);
  assert.equal((markup.match(/type="tel"/g)||[]).length,1);
  assert.equal((markup.match(/type="email"/g)||[]).length,1);
  assert.equal((markup.match(/<input[^>]*required/g)||[]).length,7);
  assert.match(markup,/role="status"/);
  assert.doesNotMatch(markup,/<button|Age category|<details/);
  if(lang==='en'){
   assert.match(markup,/Adults \(12\+\)/);
   assert.match(markup,/Children \(0–11\)/);
   assert.match(markup,/Under 1/);
  }
  const single=render(h(Fields,{...props,guests:[newGuest()],needsFootSizes:true}));
  assert.equal((single.match(/<select\b/g)||[]).length,2);
  assert.equal((single.match(/maxLength="100"/gi)||[]).length,1);
  assert.match(single,/<details[^>]*><summary>/);
  assert.doesNotMatch(single,/<details[^>]*\bopen|role="status"/);
 }
});

test('adults and children resize independently and preserve infant ages, names and optional fins',()=>{
 const {resizeGuests,newGuest,guestsForEdit,partnerGuestFields}=guestFields;
 const lead={...newGuest(),name:'Lead',feet:'42'};
 const infant={...newGuest('child'),name:'Baby',age:'infant',years:0};
 const child={...newGuest('child'),name:'Young',years:11,feet:'32'};
 const rows=[lead,infant,child];
 const more=resizeGuests(rows,'adult',3);
 assert.deepEqual(more,[lead,newGuest(),newGuest(),infant,child]);
 assert.deepEqual(resizeGuests(more,'adult',1),rows);
 assert.deepEqual(resizeGuests(more,'child',1),[lead,newGuest(),newGuest(),infant]);
 assert.deepEqual(resizeGuests(rows,'child',0),[lead]);
 assert.equal(resizeGuests(rows,'adult',18).length,20);
 assert.equal(resizeGuests(rows,'adult',19),rows);
 assert.equal(resizeGuests([lead],'adult',0).length,1);
 const wire=partnerGuestFields(rows);
 assert.deepEqual(wire.guestAges,[null,0,11]);
 assert.deepEqual(wire.footSizes,[42,null,32]);
 assert.deepEqual(guestsForEdit(wire),rows);
 assert.deepEqual(partnerGuestFields(rows,false).footSizes,[]);
 const {default:Fields}=components('partner-guest-fields');
 const edit=render(h(Fields,{guests:rows,phone:'',email:'',fixedCount:true}));
 assert.equal((edit.match(/<select[^>]*disabled/g)||[]).length,2);
 const ages=edit.match(/<select[^>]*required.*?<\/select>/g);
 assert.doesNotMatch(ages[0],/value="3"/);
 assert.doesNotMatch(ages[1],/value="2"/);
 assert.match(ages[1],/value="11"/);
});

test('room booking sheet exposes PDF sharing and saving next to printing, with no voucher link',()=>{
 const {default:Actions}=components('stay-voucher-actions');
 const markup=render(h(Actions,{booking:{id:'NV-TEST',guest:'Guest'}}));
 assert.match(markup,/Share Booking Voucher/);
 assert.match(markup,/WhatsApp or an email app/);
 assert.match(markup,/Save PDF/);
 assert.doesNotMatch(markup,/<a\b|href=|voucher link/i);
 const sheet=readFileSync('app/management.tsx','utf8');
 assert.match(sheet,/<VoucherButton bookingId=\{selected.id\}\/>\{shareVoucher&&<StayVoucherActions/);
 assert.match(sheet,/const shareVoucher=\(isAdmin\|\|canManageStays\)&&listState==="ready"/);
});
