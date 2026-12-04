const test = require('node:test');
const assert = require('node:assert/strict');
const build = require('../../dungeons/loot/build.cjs');
const items = require('../../dungeons/loot/items.json');
const sources = require('../../dungeons/loot/sources.json');
const dungeons = [...require('../../dungeons/catalog.json'), ...require('../../dungeons/leveling.json')];

test('every configured dungeon or wing has a distinct drop table', () => {
  assert.deepEqual(Object.keys(sources).sort(), dungeons.map(d => d.id).sort());
  for (const drops of Object.values(sources)) {
    assert.ok(Object.keys(drops).length);
    for (const list of Object.values(drops)) assert.ok(list.length && list.every(s => s.name));
  }
});

test('a level change or equipping the drop updates the recommendation on the next build', () => {
  const id = 1974; // Mindthrust Bracers, Shadowfang Keep
  const bracers = items[id];
  const character = {
    slug:'test-mage', class:{name:'Mage'}, level:bracers.level - 1,
    gear:{shirt:{id:1, name:'Shirt'}},
    stats:{overview:[{enum:'INTELLECT',value:{value:40}}, {enum:'STAMINA',value:{value:40}}]},
    specs:[{name:'Frost', spentPoints:10, talents:[{name:'Ice Shards',rank:1}]}]
  };
  const entry = {status:'ok', character};
  const get = () => build([entry], ['sfk','wc']).dungeons;
  const offered = row => Object.values(row.opts).flat().some(item => item.id === id);
  assert.equal(offered(get().sfk[character.slug]), false);
  character.level = bracers.level;
  const current = get();
  assert.ok(offered(current.sfk[character.slug]));
  assert.equal(offered(current.wc[character.slug]), false);
  character.gear.wrist = {id, name:bracers.name};
  const equipped = get();
  assert.deepEqual(equipped.sfk[character.slug].owned.wrist, {id, src:sources.sfk[id]});
  assert.equal(offered(equipped.sfk[character.slug]), false);
  assert.equal(equipped.wc[character.slug].owned.wrist, undefined);
  entry.stale = true;
  assert.equal(get().sfk[character.slug], undefined);
});

test('Bands of Don can replace one another, even with an older class restriction in a tooltip', () => {
  const shaman = {level:60,cls:'Shaman'};
  const ring = {slot:'ring',level:60,classes:['Mage','Priest','Warlock']};
  const slots = (id, gear) => build.targetSlots(shaman, gear, ring, id);
  assert.deepEqual(slots(21563, {leftFinger:{id:19325}}), ['leftFinger']);
  assert.deepEqual(slots(21563, {rightFinger:{id:19325}}), ['rightFinger']);
  assert.deepEqual(slots(21563, {}), ['leftFinger','rightFinger']);
  assert.deepEqual(slots(123, {}), []);
  assert.deepEqual(build.targetSlots(shaman,{rightFinger:{id:21563}}, {slot:'ring',level:55},19325), ['rightFinger']);
});

test('Naga Heartpiercer is a BFD alternative to Privateer Musket on base stats alone', () => {
  const ranged = {id:5309, name:'Privateer Musket', item_subclass:{name:'Gun'},
    stats:[{type:{name:'Agility'},value:2}], weapon:{dps:{value:18/2.3}}};
  const character = {slug:'test-hunter', class:{name:'Hunter'}, level:25, gear:{ranged},
    specs:[{name:'Beast Mastery', spentPoints:16, talents:[{name:'Improved Aspect of the Hawk',rank:4}]}]};
  const bows = () => build([{status:'ok',character}], ['bfd']).dungeons.bfd['test-hunter'].opts.ranged || [];
  const bow = () => bows().find(opt => opt.id === 3078);
  const result = bow();
  assert.equal(result.kind, 'marginal');
  assert.ok(result.src.some(source => source.name === 'Lady Sarevess'));
  assert.equal(result.changes.find(c => c.stat === 'Agility').diff, -2);
  assert.ok(Math.abs(result.changes.find(c => c.stat === 'DPS').diff - 5.504) < 0.001);
  assert.match(result.note, /сопоставимый навык/);
  assert.match(result.note, /42 урона и оглушает наг на 2 сек/);
  ranged.item_subclass.name = 'Crossbow';
  assert.ok(bow());
  ranged.item_subclass.name = 'Bow';
  assert.doesNotMatch(bow().note, /сопоставимый навык/);
  ranged.item_subclass.name = 'Gun';
  character.level = 21;
  assert.equal(bow(), undefined);
  character.level = 25;
  character.class.name = 'Rogue';
  assert.equal(bow(), undefined);
  character.class.name = 'Hunter';
  ranged.item_subclass.name = 'Wand';
  assert.equal(bow(), undefined);
  ranged.item_subclass.name = 'Gun';
  ranged.weapon.dps.value = 20;
  assert.equal(bow(), undefined);
});

test('weapon eligibility follows Forever class skills, both hands and the polearm training level', () => {
  const {weaponSlots, comparableRanged, canWearArmor} = require('./equipment.cjs');
  const sword = {type:'Sword',inventory:'One-Hand',stats:{DPS:12}};
  const h = {cls:'Warrior',level:27,gear:{weapon:sword,offhand:sword}};
  const slots = (type,inventory) => weaponSlots(h,{type,inventory});
  assert.deepEqual(slots('Mace','One-Hand'),['weapon','offhand']);
  assert.deepEqual(slots('Mace','Main Hand'),['weapon']);
  assert.deepEqual(slots('Mace','Off Hand'),['offhand']);
  assert.deepEqual(slots('Axe','Two-Hand'),[]);
  h.gear.offhand={type:'Shield',stats:{Armor:300}};
  assert.deepEqual(slots('Mace','One-Hand'),['weapon']);
  delete h.gear.offhand;
  h.cls='Druid';h.level=19;
  assert.deepEqual(slots('Sword','Main Hand'),[]);
  assert.deepEqual(slots('Polearm','Two-Hand'),[]);
  h.level=20;
  assert.deepEqual(slots('Polearm','Two-Hand'),['weapon']);
  h.cls='Rogue';
  assert.deepEqual(slots('Axe','One-Hand'),['weapon']);
  assert.deepEqual(slots('Axe','Two-Hand'),[]);
  h.gear.ranged={type:'Thrown',stats:{DPS:5}};
  assert.ok(comparableRanged(h,{type:'Bow',stats:{DPS:6}}));
  h.cls='Hunter';h.gear.ranged={type:'Gun',stats:{DPS:5}};
  assert.equal(comparableRanged(h,{type:'Thrown',stats:{DPS:10}}),false);
  assert.ok(canWearArmor(h,'Cloth'));assert.equal(canWearArmor(h,'Mail'),false);
  h.level=40;
  assert.ok(canWearArmor(h,'Mail'));assert.equal(canWearArmor(h,'Plate'),false);
});

test('frills and effect-only loot fill valid empty slots without assigning an invented DPS', () => {
  const c={slug:'caster',class:{name:'Priest'},level:60,
    gear:{weapon:{id:123,name:'Mace',inventory_type:{name:'Main Hand'},item_subclass:{name:'Mace'},weapon:{dps:{value:8}}}}};
  const get=(dg,id)=>Object.values(build([{status:'ok',character:c}],[dg]).dungeons[dg].caster.opts).flat().find(r=>r.id===id);
  assert.deepEqual(build.targetSlots({level:60,cls:'Priest'},c.gear,{level:1,slot:'offhand',inventory:'Held In Off-hand'},1),['offhand']);
  c.gear.weapon.inventory_type.name='Two-Hand';
  assert.deepEqual(build.targetSlots({level:60,cls:'Priest'},c.gear,{level:1,slot:'offhand',inventory:'Held In Off-hand'},1),[]);
  assert.deepEqual(get('bfd',273840).changes,[]);
  c.gear.leftTrinket=c.gear.rightTrinket={name:'Existing trinket',id:9000};
  assert.equal(get('bfd',273840),undefined);
  const dungeon=Object.keys(sources).find(k=>sources[k][22395]);
  assert.equal(get(dungeon,22395),undefined);
  c.class.name='Shaman';
  assert.equal(get(dungeon,22395)?.slot,'ranged');
  c.gear.ranged={name:'Current totem',id:11};
  assert.equal(get(dungeon,22395),undefined);
});

test('only a verified repeatable item can also be offered for the other ring slot', () => {
  const c={slug:'test',class:{name:'Warrior'},level:60,gear:{},
    stats:{overview:[{enum:'STAMINA',value:{value:90}}]},
    specs:[{name:'Arms',spentPoints:5,talents:[{name:'Deflection',rank:5}]}]};
  function otherRing(id) {
    c.gear.leftFinger={id,name:items[id].name};
    const dg=Object.keys(sources).find(d=>sources[d][id]);
    const hero=build([{status:'ok',character:c}],[dg]).dungeons[dg].test;
    assert.equal(hero.owned.leftFinger.id,id);
    return hero.opts.rightFinger?.find(r=>r.id===id);
  }
  assert.equal(otherRing(13098)?.id,13098);
  assert.equal(otherRing(6463),undefined);
});

test('profession requirements, the actual amount blocked and audited catalog fields survive the pipeline', () => {
  const normalize=require('./character.cjs');
  const raw={name:'Mirror',id:271213,item_subclass:{name:'Shield'},shield_block:{value:1367}};
  const c={level:30,class:{name:'Shaman'},gear:{offhand:raw},professions:{primaries:[{name:'Engineering',tiers:[{skillPoints:74}]}]}};
  const hero=()=>normalize({status:'ok',character:c});
  assert.equal(hero().gear.offhand.stats['Shield Block'],11);
  assert.deepEqual(build.targetSlots(hero(),c.gear,items[9508],9508),[]);
  c.professions.primaries[0].tiers[0].skillPoints=75;
  assert.deepEqual(build.targetSlots(hero(),c.gear,items[9508],9508),['chest']);
  raw.id=999999;
  assert.equal(hero().gear.offhand.stats['Shield Block'],undefined);
  assert.match(hero().gear.offhand.flags.join(' '),/величина блока/);
  const blocks=require('../shield-block.json');
  for(const [id,item] of Object.entries(items)) {
    if(item.type==='Shield') assert.equal(item.stats['Shield Block'],blocks[id],item.name);
    if(item.allowSecond) assert.ok(['ring','trinket'].includes(item.slot) || item.inventory==='One-Hand');
  }
  assert.match(items[6472].bonusNote,/36 ед. урона природы/);
  assert.equal(items[10410].setName,'Embrace of the Viper');
});
