'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const bags=require('./help-bags.cjs');
const hero=(key,owner,profession)=>({name:key,owner,status:'ok',character:{slug:key,level:20,
  professions:{primaries:profession?[{name:profession,tiers:[{skillPoints:300}]}]:[]}}});
const recipe=(itemId,capacity,extra={})=>({itemId,name:capacity+'-slot bag',profession:'Tailoring',
  kind:'general',capacity,requiredLevel:0,transferable:true,...extra});
const input=()=>({heroes:[hero('friend','one'),hero('tailor','two','Tailoring')],
  recipes:[recipe(100,6),recipe(101,10),recipe(102,14)],known:{tailor:{Tailoring:[100,101]}}});

test('an unknown inventory allows a learned bag offer without inventing a recipient or upgrade',()=>{
  const data=input(), original=structuredClone(data);
  assert.deepEqual(bags(data),[]);
  const [offer]=bags.offers(data);
  assert.equal(offer.r.itemId,101);
  assert.equal(offer.type,'bag-offer');
  assert.deepEqual(offer.makers,[{key:'tailor',name:'tailor'}]);
  assert.equal(offer.evidence.status,'needs-check');
  for(const key of ['h','replacements','maxUsefulQuantity','totalCapacityGain']) assert.equal(key in offer,false,key);
  assert.deepEqual(data,original);
});

test('one largest learned bag per maker is grouped with alternative makers without summing demand',()=>{
  const data=input();
  data.heroes.push(hero('second','three','Tailoring'),hero('beginner','four','Tailoring'));
  data.known.second={Tailoring:[100,101]};data.known.beginner={Tailoring:[100]};
  const offers=bags.offers(data);
  assert.equal(offers.length,2);
  assert.deepEqual(offers.find(row=>row.r.itemId===101).makers.map(m=>m.key),['second','tailor']);
  assert.deepEqual(offers.find(row=>row.r.itemId===100).makers.map(m=>m.key),['beginner']);
});

test('a skill level, unknown use restrictions, stale heroes and the same owner cannot establish an offer',()=>{
  const data=input();
  assert.deepEqual(bags.offers({...data,known:{}}),[]);
  assert.deepEqual(bags.offers({...data,recipes:data.recipes.map(r=>({...r,requiredLevel:null}))}),[]);
  data.heroes[1].character.professions.primaries=[];
  assert.deepEqual(bags.offers(data),[]);
  data.heroes[1]=hero('tailor','one','Tailoring');
  assert.deepEqual(bags.offers(data),[]);
  data.heroes[1]=hero('tailor','two','Tailoring');data.heroes[1].stale=true;
  assert.deepEqual(bags.offers(data),[]);
});

test('complete observed inventories stay in the exact comparison instead of an unknown-inventory offer',()=>{
  const data=input();
  data.bagState={friend:{status:'known',bags:[1,2,3,4].map(slot=>({slot,itemId:200+slot,
    name:'Known bag',capacity:12,kind:'general'}))}};
  assert.deepEqual(bags.offers(data),[]);
  assert.deepEqual(bags(data),[]);
  data.bagState.friend.bags[0].capacity=8;
  assert.equal(bags(data)[0].totalCapacityGain,2);
  assert.deepEqual(bags.offers(data),[]);
});
