// Drop sources are from Dungeon Guide Forever 2.0.28 (CurseForge file 9967601).
// items.json contains verified equipment stats from Wowhead Forever. Optional
// bonusNote text describes a known benefit without assigning a proc rate.
// Keep the two separate: an equipped item can match a source even without stat data.
const fs = require('node:fs');
const sources = require('./sources.json');
const items = require('./items.json');
const armoryHero = require('../../armory/craft/character.cjs');
const {compare, fallbackWeights} = require('../../armory/craft/recommend.cjs');

const {canWearArmor, comparableRanged, meetsProfession, weaponSlots} = require('../../armory/craft/equipment.cjs');
const priority = {direct:3, role:2, marginal:1};

const donRodrigosBand = 21563;
const bandsOfDon = new Set([19325, donRodrigosBand]); // Shared Unique-Equipped group since December 1.

function targetSlots(hero, gear, item, id) {
  if (item.level > hero.level || !meetsProfession(hero,item)) return [];
  if (id !== donRodrigosBand && item.classes && !item.classes.includes(hero.cls)) return [];
  switch (item.slot) {
    case 'ring': {
      const fingers = ['leftFinger', 'rightFinger'];
      if (!bandsOfDon.has(id)) return fingers;
      return fingers.filter(slot => !fingers.some(other => other !== slot && bandsOfDon.has(gear[other]?.id)));
    }
    case 'trinket': return ['leftTrinket', 'rightTrinket'];
    case 'back': case 'neck': return [item.slot];
    case 'weapon': return weaponSlots(hero,item);
    case 'offhand': {
      const main = gear.weapon, old = gear.offhand;
      if (main && !['One-Hand','Main Hand'].includes(main.inventory_type?.name)) return [];
      if (old?.weapon) return []; // Replacing a dual-wield weapon changes the whole attack setup.
      if (item.type === 'Shield') return ['Paladin','Warrior','Shaman'].includes(hero.cls) ? ['offhand'] : [];
      if (item.inventory === 'Held In Off-hand' && (!old || old.inventory_type?.name === 'Held In Off-hand')) return ['offhand'];
      return [];
    }
    case 'ranged':
      if (item.inventory === 'Relic') return !gear.ranged && item.classes?.includes(hero.cls) ? ['ranged'] : [];
      return comparableRanged(hero, item) ? ['ranged'] : [];
    default: return canWearArmor(hero,item.type) ? [item.slot] : [];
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
        if (!item || (equipped.has(id) && !item.allowSecond)) continue;
        const plans = [];
        for (const slot of targetSlots(hero, entry.character.gear, item, id)) {
          if (hero.gear[slot]?.id === id) continue;
          let match = compare(hero, {...item, slot}, scale);
          if (!match && !hero.gear[slot] && item.emptySlotBenefit) {
            match = {kind:'marginal', label:'Зависит от боя', score:0, effects:[], changes:[],
              why:'Слот пуст. Эффект пригодится в описанных условиях.'};
          }
          if (!match || !priority[match.kind]) continue;
          if (match.kind === 'direct' && match.score <= 0 && !match.scope &&
              !match.effects.some(e => ['HP','брони','брони вне формы'].includes(e.label) && e.value > 0)) continue;
          const {kind, label, why, changes, effects, score} = match;
          const note = [match.note, item.bonusNote].filter(Boolean).join(' ');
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
