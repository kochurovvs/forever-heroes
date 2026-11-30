'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(__dirname+'/panel.js','utf8');
const factory=vm.runInNewContext(source+';createGuildCraft;',{qualityColors:{}});
const escape=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

test('a targetless bag offer appears only for actual makers and does not claim an inventory upgrade',()=>{
  const offer={id:'bag-offer/4241',type:'bag-offer',r:{itemId:4241,name:'Green Woolen Bag',capacity:10,
    recipeUrl:'https://example.test/bag',icon:''},makers:[{key:'tailor',name:'Tailor'}],
    evidence:{status:'needs-check',basis:'known-recipe-and-unreported-bag-inventory'}};
  const panel=factory([],{icons:{}},escape,[],[offer]);
  const html=panel.renderPanel({name:'Tailor',character:{slug:'tailor'}});
  assert.match(html,/data-utility-type="bag-offer"/);
  assert.match(html,/10 слотов/);
  assert.match(html,/Может сшить по изученному рецепту/);
  assert.match(html,/Размеры надетых сумок неизвестны/);
  assert.doesNotMatch(html,/Заменить сумок|места всего|data-utility-received|undefined|NaN/);
  assert.equal(panel.renderPanel({name:'Friend',character:{slug:'friend'}}),'');
});
