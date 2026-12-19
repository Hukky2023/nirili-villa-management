import {test} from 'node:test';
import assert from 'node:assert/strict';
import {matches,roomStays,stayMatches,nextDate,revisionMessage} from '../lib/portal-filters.ts';

const today='2026-12-31';
const stay=Object.freeze({id:'ST-01',guest:'Eléna Test',room:'101',source:'Direct',status:'Confirmed',checkIn:today,checkOut:'2027-01-04',folio:{balanceCents:200}});
const filter=(s,f)=>stayMatches(s,'','','',f,today);

test('search combines terms in any order across visible fields',()=>{
  assert.ok(matches('  TURTLE  elena ','Eléna','Turtle reef'));
  assert.ok(matches('reef 204','204','Reef trip'));
  assert.ok(matches('кафе','Кафе'));
  assert.ok(matches('  ',null,undefined));
  assert.equal(matches('Turtle coral','Turtle reef'),false);
  assert.equal(matches('.*','Room 101'),false);
});
test('source and status narrow the same booking search',()=>{
  assert.ok(stayMatches(stay,'101 elena st-01','Direct','Confirmed','All',today));
  assert.equal(stayMatches(stay,'101','Walk-in','','All',today),false);
  assert.equal(stayMatches(stay,'Elena','','Checked Out','All',today),false);
  assert.equal(stayMatches(stay,'Unknown','','','All',today),false);
});
test('due lists exclude cancelled and already completed check-ins and check-outs',()=>{
  assert.ok(filter(stay,'Arrivals'));
  for(const status of ['Cancelled','Checked Out','In House'])assert.equal(filter({...stay,status},'Arrivals'),false);
  for(const status of ['Confirmed','Cancelled','Checked Out'])assert.equal(filter({...stay,status,checkOut:today},'Departures'),false);
  const departing={...stay,status:'In House',checkOut:today};
  assert.ok(filter(departing,'Departures'));
  assert.ok(filter(departing,'In house'));
  assert.equal(filter({...departing,checkOut:nextDate(today)},'Departures'),false);
});
test('outstanding stays only include positive balances',()=>{
  assert.ok(filter(stay,'Balance due'));
  for(const balanceCents of [-100,0])assert.equal(filter({...stay,folio:{balanceCents}},'Balance due'),false);
});
test('current occupant wins over future arrivals whatever the list order',()=>{
  const current={...stay,id:'ST-02',status:'In House'};
  for(const rows of [[current,stay],[stay,current]])assert.equal(roomStays(rows).get('101'),current);
});
test('vacant rooms use earliest confirmed arrival without sorting the source records',()=>{
  const future={...stay,checkIn:'2027-01-02'};
  const rows=Object.freeze([future,{...stay,status:'Checked Out',room:'102'},stay]);
  const visible=roomStays(rows);
  assert.equal(visible.get('101'),stay);
  assert.equal(visible.has('102'),false);
  assert.equal(rows[0],future);
});
test('tomorrow uses the supplied island calendar day, including leap years',()=>{
  assert.equal(nextDate(today),'2027-01-01');
  assert.equal(nextDate('2028-02-28'),'2028-02-29');
});
test('revision check reports equal, available revisions only',()=>{
  const healthy={reachable:true,hotel:{primary:20,d1:20,aligned:true}};
  assert.match(revisionMessage(healthy),/match · 20/);
  assert.match(revisionMessage({...healthy,hotel:{...healthy.hotel,d1:19}}),/differ/);
  for(const response of [{},{reachable:false},{reachable:true,hotel:null},{reachable:true,hotel:{primary:null,d1:null,aligned:true}}])
    assert.match(revisionMessage(response),/unavailable/);
});
