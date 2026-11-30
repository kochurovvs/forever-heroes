'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const build=require('./build.cjs');
const hero=(key,profession)=>({name:key,owner:key,status:'ok',character:{slug:key,level:20,class:{name:'Mage'},
  professions:{primaries:profession?[{name:profession}]:[]},gear:{hand:{id:111,name:'Cloth gloves',item_subclass:{name:'Cloth'}}}}});

test('production builder requires learned outputs and separates a bag offer from an inventory-backed upgrade',()=>{
  const heroes=[hero('leatherworker','Leatherworking'),hero('tailor','Tailoring'),hero('recipient')];
  const unknown=build({heroes,known:{}});
  assert.deepEqual(unknown,{craft:[],reagentHelp:[],utilityHelp:[]});
  const learned=build({heroes,known:{leatherworker:{Leatherworking:[2304]},tailor:{Tailoring:[4245]}}});
  const kits=learned.utilityHelp.filter(row=>row.type==='armor-kit');
  assert.equal(kits.length,2);
  assert.ok(kits.every(row=>row.evidence.status==='needs-check'));
  assert.ok(kits.every(row=>row.makers[0].key==='leatherworker'));
  const offers=learned.utilityHelp.filter(row=>row.type==='bag-offer');
  assert.equal(offers.length,1);
  assert.equal(offers[0].r.itemId,4245);
  assert.equal(offers[0].h,undefined);
  assert.equal(offers[0].maxUsefulQuantity,undefined);
  assert.equal(learned.utilityHelp.filter(row=>row.type==='bag').length,0);
  assert.equal(JSON.stringify(learned).includes('"demo"'),false);
});

test('a selected specialist kit creates direct alchemy help only with an actually learned potion',()=>{
  const heroes=[hero('leatherworker','Leatherworking'),hero('alchemist','Alchemy'),hero('recipient')];
  const known={leatherworker:{Leatherworking:[2304,2313,252436]},alchemist:{Alchemy:[2455]}};
  const result=build({heroes,known});
  const kit=result.utilityHelp.find(row=>row.h.key==='recipient');
  assert.equal(kit.r.itemId,252436);
  const reagent=result.reagentHelp.find(row=>row.target.h.key==='recipient' && row.target.r.id===252436);
  assert.equal(reagent.reagent.itemId,2455);
  assert.equal(reagent.reagent.quantity,2);
  assert.deepEqual(reagent.helpers,[{key:'alchemist',name:'alchemist'}]);
  assert.equal(build({heroes,known:{leatherworker:known.leatherworker}}).reagentHelp.length,0);
  heroes[0].character.professions.primaries.push({name:'Alchemy'});
  assert.equal(build({heroes,known}).reagentHelp.length,0,'no help when the kit maker already has the reagent profession');
});
