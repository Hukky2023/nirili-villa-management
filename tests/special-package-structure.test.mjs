import test from 'node:test';
import assert from 'node:assert/strict';
import {buildSpecialPackageOrders} from '../lib/special-package-booking.ts';

const base={
 token:'token',kind:'excursion',quantity:2,guest:'Guest',guestNames:['Guest','Guest 2'],
 guestCategories:['adult','adult'],date:'2026-09-24',createdAt:'2026-09-23T18:00:00Z'
};

test('unmatched Special Package is always six operational legs under one package reference',()=>{
 const built=buildSpecialPackageOrders({base,totalCents:44000,plan:null,sourceDate:'2026-09-24'});
 assert.match(built.packageGroupId,/^PKG-/);
 assert.equal(built.orders.length,6);
 assert.equal(new Set(built.orders.map(o=>o.packageGroupId)).size,1);
 assert.equal(built.orders.some(o=>o.name==='Special Package'),false);
 assert.deepEqual(new Set(built.orders.flatMap(o=>o.packageCoverage)),new Set(['turtle','shark','sandbank','coral garden','dolphin','fishing']));
 assert.equal(built.orders.every(o=>o.status==='Awaiting scheduling'&&o.approvalStatus==='Pending'),true);
 assert.equal(built.orders.reduce((sum,o)=>sum+o.quotedCents,0),44000);
});

test('matched Special Package uses real scheduled legs instead of one package trip',()=>{
 const plan=[
  {id:'trip-a',date:'2026-09-24',time:'08:00',endTime:'09:30',name:'Turtle Snorkeling + Coral Garden Snorkeling',coverage:['turtle','coral garden'],vesselId:'v1',crewIds:['c1']},
  {id:'trip-b',date:'2026-09-24',time:'10:30',endTime:'12:30',name:'Sandbank Trip',coverage:['sandbank'],vesselId:'v1',crewIds:['c1']},
  {id:'trip-c',date:'2026-09-25',time:'11:00',endTime:'14:30',name:'Shark Snorkeling',coverage:['shark'],vesselId:'v2',crewIds:['c2']},
  {id:'trip-d',date:'2026-09-25',time:'16:30',endTime:'19:30',name:'Dolphin Watching + Fishing with Dinner',coverage:['dolphin','fishing'],vesselId:'v2',crewIds:['c2']}
 ];
 const resources={vessels:[{id:'v1',name:'Boat 1'},{id:'v2',name:'Boat 2'}],crew:[{id:'c1',name:'Crew 1'},{id:'c2',name:'Crew 2'}]};
 const built=buildSpecialPackageOrders({base,totalCents:44000,plan,resources,sourceDate:'2026-09-24'});
 assert.equal(built.orders.length,4);
 assert.equal(built.orders.some(o=>o.name==='Special Package'),false);
 assert.equal(built.orders.every(o=>o.status==='Scheduled'&&o.approvalStatus==='Approved'),true);
 assert.deepEqual(built.orders.map(o=>o.scheduleId),['trip-a','trip-b','trip-c','trip-d']);
 assert.equal(built.orders.reduce((sum,o)=>sum+o.quotedCents,0),44000);
});

test('partial plan produces scheduled legs plus separate pending uncovered activities',()=>{
 const plan=[
  {id:'trip-a',date:'2026-09-24',time:'08:00',endTime:'09:30',name:'Turtle + Coral Garden',coverage:['turtle','coral garden'],vesselId:'',crewIds:[]}
 ];
 const built=buildSpecialPackageOrders({base,totalCents:44000,plan,sourceDate:'2026-09-24'});
 assert.equal(built.orders.length,5);
 assert.equal(built.orders.filter(o=>o.status==='Scheduled').length,1);
 assert.equal(built.orders.filter(o=>o.status==='Awaiting scheduling').length,4);
 assert.equal(built.orders.some(o=>o.name==='Special Package'),false);
});

test('private Special Package is still split into separate pending legs',()=>{
 const built=buildSpecialPackageOrders({base:{...base,privateBoatRequested:true},totalCents:49000,plan:null,sourceDate:'2026-09-24',pendingPrivateBoat:true});
 assert.equal(built.orders.length,6);
 assert.equal(built.orders.every(o=>o.privateBoatRequested===true),true);
 assert.equal(built.orders.some(o=>o.name==='Special Package'),false);
});

import {checkedPackageDates,packageSelection,packageItinerary} from '../lib/special-package-booking.ts';
const dates={'shark-turtle':'2026-10-12','sandbank-coral':'2026-10-01','dolphin-fishing':'2026-10-08'};
test('the three dates remain attached to their own pairs, even out of order',()=>{
 const input=checkedPackageDates(dates,'2026-10-01');
 assert.equal(packageSelection(input).date,'2026-10-01');
 const {orders}=buildSpecialPackageOrders({base:{...base,publicQuotedCents:44000},packageDates:input,sourceDate:'2026-10-01',totalCents:39600});
 assert.equal(orders.length,3);
 assert.equal(new Set(orders.map(o=>o.packageGroupId)).size,1);
 assert.deepEqual(orders.map(o=>o.date),Object.values(dates));
 assert.deepEqual(orders.map(o=>o.packageCoverage),[['shark','turtle'],['sandbank','coral garden'],['dolphin','fishing']]);
 assert.deepEqual(orders.map(o=>o.scheduleName),packageItinerary(input).map(t=>t.name));
 assert.ok(orders.every(o=>o.approvalStatus==='Pending'&&o.cents===0));
 assert.equal(orders.reduce((sum,o)=>sum+o.publicQuotedCents,0),44000);
 assert.equal(orders.reduce((sum,o)=>sum+o.quotedCents,0),39600);
});
test('a missing, impossible, past or checkout date cannot create a package',()=>{
 for(const input of [null,[],{}, {...dates,other:'2026-10-02'},...['','2026-09-30','2026-02-30','2026-10-13','2026-11-01',null,1].map(d=>({...dates,'sandbank-coral':d}))])
  assert.throws(()=>checkedPackageDates(input,'2026-10-01','2026-10-13'));
 assert.throws(()=>checkedPackageDates({...dates,'sandbank-coral':'2026-11-31'},'2026-10-01'));
});
