const test = require('node:test');
const assert = require('node:assert/strict');
const project = require('./effects.cjs');

function health(stamina, change, healthMultiplier = 1, flat = 0) {
  const shaman = {cls:'Shaman', level:30, gear:{}, attributes:{STAMINA:stamina},
    health:{stamina,staminaMultiplier:1,healthMultiplier},
    modifiers:{mana:1, intellect:1, apFromInt:0}};
  const changes = [{stat:'Stamina',diff:change}, {stat:'Health',diff:flat}];
  return project(shaman, {}, changes).values.hp;
}

test('December hotfix applies 15 health only to Stamina above 20, including swaps crossing 20', () => {
  assert.equal(health(18, 2), 2);
  assert.equal(health(20, 1), 15);
  assert.equal(health(18, 5), 47);
  assert.equal(health(23, -5), -47);
});

test('direct Health, missing attributes and the Tauren health modifier retain their semantics', () => {
  assert.equal(health(112, 4, 1.05), 63);
  assert.equal(health(112, -9, 1.05), -142);
  assert.equal(health(112, 2, 1, 8), 38);
  assert.equal(health(undefined, 0, 1, 8), 8);
  assert.equal(health(undefined, 2), null);
});

const armoryHero = require('./character.cjs');
const {compare, fallbackWeights} = require('./recommend.cjs');
const {displayedHealth, healthProfile, staminaUnits} = require('./resources.cjs');

test('Toughness uses the observed, already-buffed Stamina and the Tauren health bonus once', () => {
  const c = {race:{name:'Tauren'},stats:{overview:[{enum:'STAMINA',value:{value:26}}]},
    specs:[{talents:[{name:'Toughness',rank:2,description:'Increases your Stamina by 4%.'}]}]};
  const health = healthProfile(c);
  // 25 raw -> 26 buffed. Losing a point takes the character to 24 buffed.
  assert.equal(displayedHealth(health, -1), -32);
  assert.equal(staminaUnits(health, -1), -3.15);
  assert.equal(staminaUnits({...health,stamina:18,staminaMultiplier:1,healthMultiplier:1},5),4.7);
});

test('a spell upgrade at a cost of 10% health is conditional in both comparison engines', () => {
  const entry = {status:'ok',character:{slug:'caster', level:28, class:{name:'Shaman'},
    stats:{overview:[{enum:'STAMINA',value:{value:40}}, {enum:'HEALTH',value:{value:750}}]},
    specs:[{name:'Elemental Combat',spentPoints:10,talents:[{name:'Concussion',rank:5}]}],
    gear:{foot:{name:'Old boots',stats:[{type:{name:'Stamina'},value:5}]}}}};
  const h=armoryHero(entry), r={slot:'foot',stats:{'Spell Power':10}};
  const scale=fallbackWeights(h);
  const match=compare(h,r,scale);
  assert.equal(match.kind,'marginal');
  assert.match(match.note,/10%/);
  assert.match(match.why,/урона заклинаниями/);
  h.health.maximum=751;
  assert.equal(compare(h,r,scale).kind,'role');
  assert.equal(compare(h,{slot:'foot',stats:{'Spell Power':2}},scale),null);
});
