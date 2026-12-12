import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source=readFileSync(new URL('../lib/rooms.ts',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const exports={};
new Function('exports',compiled)(exports);
const {stayBlocksRoomAvailability}=exports;

test('active confirmed and in-house stays block overlapping room dates',()=>{
 const base={id:'stay-1',room:'204',checkIn:'2026-12-10',checkOut:'2026-12-14'};
 assert.equal(stayBlocksRoomAvailability({...base,status:'Confirmed'},'204','2026-12-12','2026-12-13'),true);
 assert.equal(stayBlocksRoomAvailability({...base,status:'In House'},'204','2026-12-12','2026-12-13'),true);
});

test('cancelled and checked-out stays never block room dates',()=>{
 const base={id:'stay-1',room:'204',checkIn:'2026-12-10',checkOut:'2026-12-14'};
 assert.equal(stayBlocksRoomAvailability({...base,status:'Cancelled'},'204','2026-12-12','2026-12-13'),false);
 assert.equal(stayBlocksRoomAvailability({...base,status:'Checked Out'},'204','2026-12-12','2026-12-13'),false);
});

test('adjacent dates and other rooms do not create false conflicts',()=>{
 const base={id:'stay-1',room:'204',status:'Confirmed',checkIn:'2026-12-10',checkOut:'2026-12-14'};
 assert.equal(stayBlocksRoomAvailability(base,'204','2026-12-14','2026-12-16'),false);
 assert.equal(stayBlocksRoomAvailability(base,'203','2026-12-12','2026-12-13'),false);
});

test('editing a stay excludes its own existing room reservation',()=>{
 const stay={id:'stay-1',room:'204',status:'Confirmed',checkIn:'2026-12-10',checkOut:'2026-12-14'};
 assert.equal(stayBlocksRoomAvailability(stay,'204','2026-12-12','2026-12-13','stay-1'),false);
});
