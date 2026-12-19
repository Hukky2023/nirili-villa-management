import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {createElement as h} from 'react';
import {renderToStaticMarkup as render} from 'react-dom/server';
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
    if(id==='../lib/special-package-booking')return packages;
    if(id==='./package-trip-dates.css')return {};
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
