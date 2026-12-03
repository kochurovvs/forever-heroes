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
