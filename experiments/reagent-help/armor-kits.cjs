'use strict';

/**
 * Recommend transferable leather armor kits for equipped body armor only.
 *
 * `known` is {slug: {profession: [outputItemId]}} and must be supplied from
 * verified recipe knowledge (including explicitly documented automatic skills).
 * Profession skill points alone never establish knowledge.
 *
 * An absent enchantments field is NOT proof of an empty permanent-enchant slot.
 * Such targets require an in-game check; no existing permanent enchant is ever
 * proposed for replacement. Quantities are upper bounds, not inventory deficits.
 */
const supportedSlots = {
  chest: {slot: new Set(['CHEST']), inventory: new Set(['CHEST', 'ROBE'])},
  leg: {slot: new Set(['LEGS']), inventory: new Set(['LEGS'])},
  hand: {slot: new Set(['HANDS']), inventory: new Set(['HAND'])},
  foot: {slot: new Set(['FEET']), inventory: new Set(['FEET'])}
};
const bodyArmorNames = new Set(['Cloth', 'Leather', 'Mail', 'Plate']);
const positiveInteger = value => Number.isSafeInteger(value) && value > 0;
const hasOwn = (object, property) => Object.prototype.hasOwnProperty.call(object, property);

function activeHero(entry) {
  const c = entry?.character;
  if (entry?.status !== 'ok' || entry.stale || typeof c?.slug !== 'string' || !c.slug ||
      typeof entry.owner !== 'string' || !entry.owner.trim()) return null;
  const professions = Array.isArray(c.professions?.primaries) ? c.professions.primaries : [];
  return {
    key: c.slug, name: entry.name || c.slug, owner: entry.owner,
    level: c.level, gear: c.gear || {},
    professions: new Set(professions.map(profession => profession?.name))
  };
}

function validRecipe(recipe) {
  return positiveInteger(recipe?.itemId) && typeof recipe.name === 'string' && recipe.name.trim() &&
    recipe.profession === 'Leatherworking' && recipe.transferable === true &&
    Number.isSafeInteger(recipe.requiredLevel) && recipe.requiredLevel >= 0 &&
    Array.isArray(recipe.slots) && recipe.slots.some(slot => hasOwn(supportedSlots, slot)) &&
    recipe.effects && typeof recipe.effects === 'object' && !Array.isArray(recipe.effects) &&
    Object.keys(recipe.effects).length > 0 && Object.entries(recipe.effects).every(([stat, value]) =>
      ['Stamina', 'Armor'].includes(stat) && Number.isFinite(value) && value >= 0) &&
    Object.values(recipe.effects).some(value => value > 0);
}

function eligibleArmor(item, slot) {
  if (!positiveInteger(item?.id) || typeof item.name !== 'string' || !item.name.trim()) return false;
  const expected = supportedSlots[slot];
  if (!expected) return false;
  // The occupied gear slot is useful evidence when optional type metadata is
  // absent. Any explicit contradictory metadata rules the item out.
  if (item.item_class?.id !== undefined && item.item_class.id !== 4) return false;
  if (item.item_class?.name !== undefined && item.item_class.name !== 'Armor') return false;
  if (item.item_subclass?.id !== undefined && ![1, 2, 3, 4].includes(item.item_subclass.id)) return false;
  if (item.item_subclass?.name !== undefined && !bodyArmorNames.has(item.item_subclass.name)) return false;
  if (item.slot?.type !== undefined && !expected.slot.has(item.slot.type)) return false;
  if (item.inventory_type?.type !== undefined && !expected.inventory.has(item.inventory_type.type)) return false;
  return true;
}

function enchantmentEvidence(item, itemId) {
  if (!hasOwn(item, 'enchantments')) return 'not-reported';
  if (!Array.isArray(item.enchantments)) return null;
  if (item.enchantments.length === 0) return 'empty';
  for (const enchantment of item.enchantments) {
    if (enchantment?.enchantment_slot?.type !== 'TEMPORARY' ||
        enchantment.source_item?.id === itemId) return null;
  }
  // Temporary-only entries do not establish that permanent-enchant information
  // is complete. They neither block the kit nor justify a verified upgrade.
  return 'not-reported';
}

function recommendArmorKits({heroes = [], recipes = [], known = {}, recipientKeys} = {}) {
  if (!Array.isArray(heroes)) return [];
  const catalog = Array.isArray(recipes) ? recipes : [recipes];
  const active = [...new Map(heroes.map(activeHero).filter(Boolean).map(hero => [hero.key, hero])).values()];
  const recipients = recipientKeys === undefined ? null :
    new Set(Array.isArray(recipientKeys) || recipientKeys instanceof Set ? recipientKeys : []);
  const results = [];
  const seen = new Set();
  for (const recipe of catalog) {
    if (!validRecipe(recipe)) continue;
    const learnedMakers = active.filter(hero => hero.professions.has(recipe.profession) &&
      Array.isArray(known?.[hero.key]?.[recipe.profession]) &&
      known[hero.key][recipe.profession].includes(recipe.itemId));
    if (!learnedMakers.length) continue;
    const slots = [...new Set(recipe.slots)].filter(slot => hasOwn(supportedSlots, slot));
    for (const hero of active) {
      if (recipients && !recipients.has(hero.key)) continue;
      if (!positiveInteger(hero.level) || hero.level < recipe.requiredLevel) continue;
      const makers = learnedMakers.filter(maker => maker.owner !== hero.owner)
        .map(({key, name}) => ({key, name}));
      if (!makers.length) continue;
      const targets = [];
      for (const slot of slots) {
        const item = hero.gear[slot];
        if (!eligibleArmor(item, slot)) continue;
        const evidence = enchantmentEvidence(item, recipe.itemId);
        if (!evidence) continue;
        targets.push({slot, item: {id: item.id, name: item.name}, evidence});
      }
      if (!targets.length) continue;
      const id = ['armor-kit', hero.key, recipe.itemId].join('/');
      if (seen.has(id)) continue;
      seen.add(id);
      const verified = targets.every(target => target.evidence === 'empty');
      results.push({
        id, type: 'armor-kit', h: {key: hero.key, name: hero.name}, r: recipe,
        makers, targets, perItemEffects: {...recipe.effects}, maxUsefulQuantity: targets.length,
        evidence: {
          status: verified ? 'verified' : 'needs-check',
          basis: verified ? 'known-recipe-and-explicit-empty-enchantments' :
            'known-recipe-and-unreported-permanent-enchantments',
          source: recipe.source || null
        }
      });
    }
  }
  return results;
}

module.exports = recommendArmorKits;
