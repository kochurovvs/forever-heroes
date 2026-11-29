'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const build=require('./build.cjs');
const hero=(key,profession)=>({name:key,owner:key,status:'ok',character:{slug:key,level:20,class:{name:'Mage'},
  professions:{primaries:profession?[{name:profession}]:[]},gear:{hand:{id:111,name:'Cloth gloves',item_subclass:{name:'Cloth'}}}}});

test('production builder requires learned outputs and never guesses bags or profession starter recipes',()=>{
  const heroes=[hero('leatherworker','Leatherworking'),hero('tailor','Tailoring'),hero('recipient')];
  const unknown=build({heroes,known:{}});
  assert.deepEqual(unknown,{craft:[],reagentHelp:[],utilityHelp:[]});
  const learned=build({heroes,known:{leatherworker:{Leatherworking:[2304]},tailor:{Tailoring:[4245]}}});
  assert.equal(learned.utilityHelp.length,2);
  assert.ok(learned.utilityHelp.every(row=>row.type==='armor-kit' && row.evidence.status==='needs-check'));
  assert.ok(learned.utilityHelp.every(row=>row.makers[0].key==='leatherworker'));
  assert.equal(learned.utilityHelp.filter(row=>row.type==='bag').length,0);
  assert.equal(JSON.stringify(learned).includes('"demo"'),false);
});
