'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const recommend = require('./recommend.cjs');

// Dark Leather Tunic has 6 Agility and 78 Armor. For a leveling Combat rogue,
// the weights per point are 1 for Agility, 0.45 for Stamina above 20 and 0.01 for Armor.
function tunicOffers({agility, stamina, armor = 78, bonusArmor = 0, proc = false, trained = true}) {
  const recipient = {name:'Rogue', owner:'rogue', status:'ok', character:{
    slug:'rogue', level:25, class:{name:'Rogue'},
    stats:{overview:[{enum:'STAMINA', value:{value:40}}]},
    specs:trained ? [{name:'Combat', spentPoints:3, talents:[{name:'Precision', rank:3}]}] : [],
    gear:{chest:{name:'Equipped tunic', armor:{value:armor},
      stats:[['Agility',agility], ['Stamina',stamina], ['Bonus Armor',bonusArmor]]
        .map(([name,value])=>({type:{name},value})),
      spells:proc ? [{spell:{name:'Equipped effect'}}] : []}}
  }};
  const maker = {name:'Leatherworker', owner:'maker', status:'ok', character:{slug:'maker'}};
  return recommend([recipient,maker], {maker:{Leatherworking:[2317]}});
}

test('a gain for one action must also cover the whole trade with a 25% margin', () => {
  // +3 Agility covers five points at 0.45 each with a 25% margin. At six
  // points the raw score is still positive but the margin no longer holds.
  assert.equal(tunicOffers({agility:3, stamina:5})[0]?.kind, 'role');
  assert.equal(tunicOffers({agility:3, stamina:6}).length, 0);
  assert.equal(tunicOffers({agility:5, stamina:12}).length, 0);
});

test('equipped effects with unknown value can still flag an otherwise lossless upgrade', () => {
  assert.equal(tunicOffers({agility:2, stamina:1, proc:true}).length, 0);
  assert.equal(tunicOffers({agility:2, stamina:0, proc:true})[0]?.kind, 'unknown');
});

test('moving the same amount between base and bonus armor incurs no trade cost', () => {
  assert.equal(tunicOffers({agility:3, stamina:5, armor:48, bonusArmor:30})[0]?.kind, 'role');
});

test('a hero without a talent scale can receive a direct upgrade', () => {
  assert.equal(tunicOffers({agility:2, stamina:0, trained:false})[0]?.kind, 'direct');
  assert.equal(tunicOffers({agility:2, stamina:1, trained:false}).length, 0);
});

const catalog = require('./recipes.json');
const elemental = [{name:'Elemental Combat', spentPoints:18, talents:[{name:'Concussion', rank:5}]}];
function equipped(stats, armor, extra = {}) {
  return {name:'Equipped item',
    stats:Object.entries(stats).map(([name,value])=>({type:{name}, value})),
    ...(armor===undefined ? {} : {armor:{value:armor}}), ...extra};
}
function offers({recipeId=4242, old, cls='Shaman', level=27, specs=elemental,
  extraGear={}, parry=0}) {
  const recipe=catalog.find(item=>item.id===recipeId);
  const recipient={name:'Recipient', owner:'recipient', status:'ok', character:{
    slug:'recipient', level, class:{name:cls}, specs,
    stats:{overview:Object.entries({STAMINA:96, INTELLECT:50, AGILITY:45})
      .map(([enumName,value])=>({enum:enumName, value:{value}})),
    groups:[{stats:[{enum:'PARRY', value:{value:parry}}]}]},
    gear:{[recipe.slot]:old, ...extraGear}
  }};
  const maker={name:'Maker', owner:'maker', status:'ok', character:{slug:'maker'}};
  return recommend([recipient,maker], {maker:{[recipe.profession]:[recipe.id]}});
}

test('Dargor pants cannot trade unpriced Agility for Spell Power, including the installed kit', () => {
  const old=equipped({Agility:8},72,{id:5961, name:'Dark Leather Pants',
    enchantments:[{display_string:'Enchanted: Stamina +2 and Armor +16',
      source_item:{id:2313, name:'Medium Armor Kit'}}]});
  assert.equal(offers({old}).length,0);
  // The same unpriced loss must also be caught when priced losses happen to be zero.
  assert.equal(offers({old:equipped({Agility:8, Stamina:2},61)}).length,0);
  // Prices and the existing trade margin are unchanged when every actual loss is priced.
  assert.equal(offers({old:equipped({Stamina:2},88)})[0]?.score,2.73);
});

test('Dargor cloak cannot lose unpriced melee or conditional beast attack power for caster stats', () => {
  const args={recipeId:5542, old:equipped({Stamina:3, 'Attack Power':10, 'Attack Power Vs Beasts':9},22,
    {id:6314, name:'Wolfmaster Cape'})};
  assert.equal(offers(args).length,0);
  assert.equal(offers({...args,old:equipped({Stamina:3, 'Attack Power Vs Beasts':9},22)}).length,0);
  assert.equal(offers({...args,old:equipped({Stamina:3},22)}).length,1);
});

test('Saar chest cannot treat unpriced Spirit and its health regeneration as worthless for a warrior', () => {
  const args={recipeId:2866, cls:'Warrior', level:25, specs:[
    {name:'Arms', spentPoints:7, talents:[{name:'Deflection', rank:2}]},
    {name:'Protection', spentPoints:9, talents:[{name:'Shield Specialization', rank:5}]}],
    old:equipped({Strength:5, Stamina:5, Spirit:4},186,{id:2869, name:'Silvered Bronze Breastplate'})};
  assert.equal(offers(args).length,0);
  const gain = offers({...args,old:equipped({Strength:5, Stamina:5},186)})[0];
  assert.ok(Math.abs(gain.score - 5.4146875) < 1e-8);
});

test('explicit zero spell weight remains zero for a hunter, including normalized split spell stats', () => {
  const args={recipeId:5961, cls:'Hunter', level:30, specs:[
    {name:'Beast Mastery', spentPoints:4, talents:[{name:'Improved Aspect of the Hawk', rank:4}]},
    {name:'Marksmanship', spentPoints:16, talents:[{name:'Aimed Shot', rank:1}]},
    {name:'Survival', spentPoints:1, talents:[{name:'Humanoid Slaying', rank:1}]}]};
  for (const spellStats of [{'Spell Power':5},{'Spell Damage':5,'Spell Healing':5}]) {
    const rows=offers({...args,old:equipped({Strength:5, Stamina:10, ...spellStats},87)});
    assert.equal(rows.length,1);
    assert.ok(Math.abs(rows[0].score-3.183333333333334)<1e-8);
  }
});

test('a mage losing an irrelevant school bonus can still upgrade a wand, with its school warning retained', () => {
  const rows=offers({recipeId:11288, cls:'Mage', level:18, specs:[
    {name:'Fire', spentPoints:8, talents:[{name:'Ignite', rank:3}]},
    {name:'Frost', spentPoints:1, talents:[{name:'Precision', rank:1}]}],
    old:equipped({'Holy Damage':3},undefined,{id:5207, name:'Opaque Wand',
      item_subclass:{name:'Wand'}, weapon:{dps:{value:14.999999}, damage:{damage_class:{type:'SHADOW'}}}})});
  assert.equal(rows.length,1);
  assert.equal(rows[0].r.id,11288);
  assert.equal(rows[0].kind,'unknown');
  assert.match(rows[0].why,/сопротивление цели школам двух жезлов/);
});

test('unpriced mana-only bonuses have no projected combat cost for a rogue', () => {
  const rows=offers({recipeId:2317, cls:'Rogue', level:25,
    specs:[{name:'Combat', spentPoints:3, talents:[{name:'Precision', rank:3}]}],
    old:equipped({Agility:3, Intellect:15, Mana:100, 'Mana Regeneration per 5 sec':5},78)});
  assert.equal(rows[0]?.kind,'role');
});

test('unpriced block bonuses matter with a shield and are inactive without one', () => {
  const args={recipeId:5542, old:equipped({Block:5,'Shield Block':10},16)};
  assert.equal(offers(args).length,1);
  assert.equal(offers({...args,extraGear:{offhand:equipped({},50,{item_subclass:{name:'Shield'}})}}).length,0);
});

test('an unsupported loss or an unknown projected effect cannot become a free trade', () => {
  assert.equal(offers({old:equipped({Stamina:2,'Unmodeled Bonus':5},61)}).length,0);
  const args={recipeId:5542, cls:'Mage', specs:[{name:'Fire', spentPoints:8, talents:[{name:'Ignite', rank:3}]}],
    old:equipped({Parry:5},16)};
  assert.equal(offers({...args,parry:null}).length,0);
  assert.equal(offers({...args,parry:0}).length,1);
});

test('unpriced gains and unchanged unpriced stats do not veto direct upgrades', () => {
  assert.equal(offers({recipeId:5961,old:equipped({},72)})[0]?.kind,'direct');
  assert.equal(offers({recipeId:5961,old:equipped({Agility:8},60)})[0]?.kind,'direct');
});

test('a hunter with a bow can consider a crafted gun when both weapon DPS values are known', () => {
  const bow = equipped({},undefined,{item_subclass:{name:'Bow'},weapon:{dps:{value:6}}});
  const args = {recipeId:4369, cls:'Hunter', level:25, old:bow, specs:[
    {name:'Beast Mastery', spentPoints:4, talents:[{name:'Improved Aspect of the Hawk', rank:4}]}]};
  const result = offers(args);
  assert.equal(result[0]?.r.id,4369);
  assert.match(result[0].note, /сопоставимый навык/);
  delete bow.weapon;
  assert.equal(offers(args).length,0);
});

test('a warrior can wear crafted leather and the comparison includes the armor he gives up', () => {
  const args={recipeId:2317,cls:'Warrior',level:40,
    specs:[{name:'Arms',spentPoints:5,talents:[{name:'Deflection',rank:5}]}]};
  assert.equal(offers({...args,old:equipped({},40)})[0]?.kind,'direct');
  assert.equal(offers({...args,old:equipped({Agility:10},200)}).length,0);
});

test('an equipped crit rating and an equal tooltip percentage cancel before scoring', () => {
  const hero=require('./character.cjs')({status:'ok',character:{class:{name:'Warrior'},level:30,
    gear:{chest:equipped({'Critical Strike':14,Hit:10,Block:5,Dodge:12,Parry:15},50)}}});
  const result=recommend.compare(hero,{slot:'chest',stats:{'Critical Strike':1,Hit:1,Block:1,Dodge:1,Parry:1,Armor:51}},{Armor:1});
  assert.deepEqual(result.changes,[{stat:'Armor',diff:1}]);
  const higher=recommend.compare(hero,{slot:'chest',stats:{'Critical Strike':2,Hit:1,Block:1,Dodge:1,Parry:1,Armor:50}},{'Critical Strike':0.6});
  assert.equal(higher.score,14*0.6);
});
