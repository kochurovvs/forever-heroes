// Forever proficiencies, including the level-20 polearm skill and level-40 armor training.
// https://forevermastery.com/en/guides/wow-forever-weapon-masters
const armorRank = {Cloth:1, Leather:2, Mail:3, Plate:4};
const armorLimit = {Mage:1, Priest:1, Warlock:1, Druid:2, Hunter:2, Rogue:2, Shaman:2, Paladin:3, Warrior:3};
const newArmorAt40 = new Set(['Hunter','Shaman','Paladin','Warrior']);
const skills = {
  Warrior: {one:['Axe','Dagger','Fist Weapon','Mace','Sword'], two:['Axe','Mace','Polearm','Staff','Sword']},
  Hunter:  {one:['Axe','Dagger','Fist Weapon','Sword'], two:['Axe','Polearm','Staff','Sword']},
  Rogue:   {one:['Axe','Dagger','Fist Weapon','Mace','Sword'], two:[]},
  Paladin: {one:['Axe','Mace','Sword'], two:['Axe','Mace','Polearm','Sword']},
  Shaman:  {one:['Axe','Dagger','Fist Weapon','Mace'], two:['Axe','Mace','Staff']},
  Druid:   {one:['Dagger','Fist Weapon','Mace'], two:['Mace','Polearm','Staff']},
  Mage:    {one:['Dagger','Sword'], two:['Staff']},
  Warlock: {one:['Dagger','Sword'], two:['Staff']},
  Priest:  {one:['Dagger','Mace'], two:['Staff']}
};
const projectile = new Set(['Bow','Crossbow','Gun','Thrown']);
const wandUsers = new Set(['Mage','Priest','Warlock']);

function meetsProfession(hero, item) {
  const skill = item.requiredProfession;
  return !skill || hero.professions?.[skill.name] >= skill.skill;
}
function canWearArmor(hero, type) {
  const max = armorLimit[hero.cls] + Number(hero.level >= 40 && newArmorAt40.has(hero.cls));
  return armorRank[type] <= max;
}
function comparableRanged(hero, item) {
  const old = hero.gear.ranged;
  if (item.type === 'Wand') return wandUsers.has(hero.cls) && (!old || old.type === 'Wand');
  if (!['Hunter','Rogue','Warrior'].includes(hero.cls) || !projectile.has(item.type)) return false;
  // Auto Shot requires a bow, gun or crossbow. A throwing weapon cannot replace them.
  if (hero.cls === 'Hunter' && item.type === 'Thrown' && old?.type !== 'Thrown') return false;
  return !old || (projectile.has(old.type) && old.stats?.DPS > 0 && item.stats?.DPS > 0);
}
function weaponSlots(hero, item) {
  if (!['Two-Hand','Main Hand','One-Hand','Off Hand'].includes(item.inventory)) return [];
  const twoHand = item.inventory === 'Two-Hand';
  if (!skills[hero.cls]?.[twoHand ? 'two' : 'one'].includes(item.type)) return [];
  if (item.type === 'Polearm' && hero.level < 20) return [];
  const {weapon,offhand} = hero.gear;
  const slots = [];
  if (item.inventory !== 'Off Hand' && !(twoHand && offhand) && (!weapon || weapon.stats.DPS > 0))
    slots.push('weapon');
  // A weapon in this hand proves dual wield is active. A shield or a frill does not.
  if (['One-Hand','Off Hand'].includes(item.inventory) && offhand?.stats.DPS > 0 &&
      weapon && ['One-Hand','Main Hand'].includes(weapon.inventory)) slots.push('offhand');
  return slots;
}
module.exports = {meetsProfession, canWearArmor, comparableRanged, weaponSlots};
