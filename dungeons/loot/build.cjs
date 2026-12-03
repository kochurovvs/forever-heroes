// Drop sources are from Dungeon Guide Forever 2.0.28 (CurseForge file 9967601).
// items.json contains verified equipment stats from Wowhead Forever. Optional
// onHitBonus text describes a known benefit without assigning a proc rate.
// Keep the two separate: an equipped item can match a source even without stat data.
const fs = require('node:fs');
const sources = require('./sources.json');
const items = require('./items.json');
const armoryHero = require('../../armory/craft/character.cjs');
const {compare, comparableRanged, fallbackWeights} = require('../../armory/craft/recommend.cjs');

const armor = {Cloth:1, Leather:2, Mail:3, Plate:4};
const armorLimit = {Mage:1, Priest:1, Warlock:1, Druid:2, Hunter:2, Rogue:2, Shaman:2, Paladin:3, Warrior:3};
const newArmorAt40 = new Set(['Hunter', 'Shaman', 'Paladin', 'Warrior']);
const priority = {direct:3, role:2, marginal:1};

const donRodrigosBand = 21563;
const bandsOfDon = new Set([19325, donRodrigosBand]); // Shared Unique-Equipped group since December 1.

function targetSlots(hero, gear, item, id) {
  if (item.level > hero.level) return [];
  if (id !== donRodrigosBand && item.classes && !item.classes.includes(hero.cls)) return [];
  switch (item.slot) {
    case 'ring': {
      const fingers = ['leftFinger', 'rightFinger'];
      if (!bandsOfDon.has(id)) return fingers;
      return fingers.filter(slot => !fingers.some(other => other !== slot && bandsOfDon.has(gear[other]?.id)));
    }
    case 'trinket': return ['leftTrinket', 'rightTrinket'];
    case 'back': case 'neck': return [item.slot];
    case 'weapon': {
      const slots = [];
      const currentHand = gear.weapon?.inventory_type?.name;
      if (currentHand && hero.gear.weapon?.type === item.type &&
          (currentHand === 'Two-Hand') === (item.inventory === 'Two-Hand')) slots.push('weapon');
      if (item.inventory === 'One-Hand' && hero.gear.offhand?.type === item.type) slots.push('offhand');
      return slots;
    }
    case 'offhand':
      if (gear.weapon?.inventory_type?.name === 'Two-Hand') return [];
      if (item.type === 'Shield' && ['Paladin', 'Warrior', 'Shaman'].includes(hero.cls)) return ['offhand'];
      return hero.gear.offhand?.type === item.type && (item.type || gear.offhand?.inventory_type?.name === item.inventory)
        ? ['offhand'] : [];
    case 'ranged': return comparableRanged(hero, item) ? ['ranged'] : [];
    default: {
      const limit = (armorLimit[hero.cls] || 0) + Number(hero.level >= 40 && newArmorAt40.has(hero.cls));
      return armor[item.type] <= limit ? [item.slot] : [];
    }
  }
}

function rank(a, b) {
  return priority[b.kind] - priority[a.kind] || b.score - a.score || a.id - b.id;
}

function build(heroes, dungeonIds) {
  const result = {dungeons:{}, items:{}};
  for (const dungeon of dungeonIds) {
    if (sources[dungeon]) result.dungeons[dungeon] = {};
  }
  for (const entry of heroes) {
    const hero = armoryHero(entry);
    if (!hero?.key || !hero.cls || !(hero.level > 0) || !Object.keys(hero.gear).length) continue;
    const equipped = new Set(Object.values(hero.gear).map(item => item.id));
    const scale = fallbackWeights(hero);
    for (const [dungeon, members] of Object.entries(result.dungeons)) {
      const opts = {}, owned = {};
      for (const [slot, old] of Object.entries(hero.gear)) {
        const src = sources[dungeon][old.id];
        if (src) owned[slot] = {id:old.id, src};
      }
      for (const [key, src] of Object.entries(sources[dungeon])) {
        const id = Number(key), item = items[key];
        if (!item || equipped.has(id)) continue;
        const plans = [];
        for (const slot of targetSlots(hero, entry.character.gear, item, id)) {
          const match = compare(hero, {...item, slot}, scale);
          if (!match || !priority[match.kind]) continue;
          if (match.kind === 'direct' && match.score <= 0 && !match.scope &&
              !match.effects.some(e => ['HP','брони','брони вне формы'].includes(e.label) && e.value > 0)) continue;
          const {kind, label, why, changes, effects, score} = match;
          const note = [match.note, item.onHitBonus].filter(Boolean).join(' ');
          plans.push({id, slot, src, kind, label, why, note, changes, effects, score});
        }
        const best = plans.sort(rank)[0];
        if (!best) continue;
        (opts[best.slot] ??= []).push(best);
        result.items[id] = {name:item.name, quality:item.quality,
          icon:'https://wow.zamimg.com/images/wow/icons/large/'+item.icon+'.jpg'};
      }
      for (const choices of Object.values(opts)) choices.sort(rank);
      members[hero.key] = {owned, opts};
    }
  }
  return result;
}

if (require.main === module) {
  const {heroes, dungeonIds} = JSON.parse(fs.readFileSync(0, 'utf8'));
  process.stdout.write(JSON.stringify(build(heroes, dungeonIds)));
}
module.exports = build;
module.exports.targetSlots = targetSlots;
