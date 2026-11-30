'use strict';

/**
 * Bag-only utility recommendations, with no guessed inventory or demo knowledge.
 *
 * bagState[slug] = {status: 'known', bags: [
 *   {slot: 1, itemId: 123, name: 'Bag', capacity: 8, kind: 'general'},
 *   {slot: 2, occupied: false, capacity: 0, kind: 'general', itemId: null}
 * ]};
 *
 * Only supplied, unambiguous general-purpose slots 1..4 are compared. Missing
 * slots are unknown; an empty slot must explicitly say occupied:false/capacity:0.
 * Slot 0 is the backpack. Specialized bags are outside this comparison.
 *
 * A recipe needs {itemId,name,capacity,kind:'general',requiredLevel,profession,
 * transferable:true}; requiredLevel:0 explicitly means no level restriction.
 * known = {slug: {profession: [outputItemId]}} as in the existing craft engine.
 * outputQuantity is not needed: this reports useful bag replacements, not crafts.
 */
const positiveInteger = value => Number.isSafeInteger(value) && value > 0;
const nonNegativeInteger = value => Number.isSafeInteger(value) && value >= 0;
const text = value => typeof value === 'string' && value.trim().length > 0;
const identity = hero => ({key: hero.key, name: hero.name});

function activeHero(entry) {
  const character = entry?.character;
  if (entry?.status !== 'ok' || entry.stale || !text(character?.slug)) return null;
  const professions = character.professions || {};
  const names = new Set(['primaries', 'secondaries'].flatMap(category =>
    (Array.isArray(professions[category]) ? professions[category] : [])
      .map(profession => profession?.name).filter(text)));
  return {key: character.slug, name: entry.name || character.slug,
    owner: entry.owner, level: character.level, professions: names};
}

function knownGeneralSlots(state) {
  if (state?.status !== 'known' || state.stale || !Array.isArray(state.bags)) return [];
  const counts = new Map();
  for (const bag of state.bags) {
    if (Number.isInteger(bag?.slot) && bag.slot >= 1 && bag.slot <= 4)
      counts.set(bag.slot, (counts.get(bag.slot) || 0) + 1);
  }
  const result = [];
  for (const bag of state.bags) {
    if (!bag || counts.get(bag.slot) !== 1 || bag.kind !== 'general') continue;
    if (bag.occupied === false) {
      if (bag.capacity !== 0 || (bag.itemId !== undefined && bag.itemId !== null)) continue;
      result.push({slot: bag.slot, itemId: null, name: bag.name || 'Пустой слот', capacity: 0, occupied: false});
    } else if ((bag.occupied === undefined || bag.occupied === true) &&
        positiveInteger(bag.itemId) && positiveInteger(bag.capacity)) {
      result.push({slot: bag.slot, itemId: bag.itemId, name: bag.name || String(bag.itemId),
        capacity: bag.capacity, occupied: true});
    }
  }
  return result.sort((a, b) => a.slot - b.slot);
}

function bagCatalog(recipes) {
  const byItem = new Map();
  for (const recipe of recipes) {
    if (!positiveInteger(recipe?.itemId)) continue;
    if (!byItem.has(recipe.itemId)) byItem.set(recipe.itemId, []);
    byItem.get(recipe.itemId).push(recipe);
  }
  const catalog = [];
  for (const routes of byItem.values()) {
    const recipe = routes[0];
    // Capacity, required level and bag type are item properties. Conflicting
    // versions cannot support a reliable comparison of this output item.
    if (routes.some(route => !positiveInteger(route.capacity) || route.kind !== 'general' ||
        route.transferable !== true || !nonNegativeInteger(route.requiredLevel) ||
        route.capacity !== recipe.capacity || route.requiredLevel !== recipe.requiredLevel)) continue;
    const usableRoutes = routes.filter(route => text(route.profession));
    if (usableRoutes.length) catalog.push({recipe: usableRoutes[0], routes: usableRoutes});
  }
  return catalog.sort((a, b) => b.recipe.capacity - a.recipe.capacity || a.recipe.itemId - b.recipe.itemId);
}

function recommendBagUpgrades({heroes = [], bagState = {}, recipes = [], known = {}} = {}) {
  if (!Array.isArray(heroes) || !Array.isArray(recipes)) return [];
  const active = [...new Map(heroes.map(activeHero).filter(Boolean).map(hero => [hero.key, hero])).values()];
  const catalog = bagCatalog(recipes);
  const results = [];
  for (const hero of active) {
    if (!text(hero.owner) || !positiveInteger(hero.level)) continue;
    const state = bagState?.[hero.key];
    const bags = knownGeneralSlots(state);
    if (!bags.length) continue;
    for (const {recipe, routes} of catalog) {
      if (hero.level < recipe.requiredLevel) continue;
      const replacements = bags.filter(bag => bag.capacity < recipe.capacity && bag.itemId !== recipe.itemId)
        .map(({slot, ...old}) => ({slot, old, delta: recipe.capacity - old.capacity}));
      if (!replacements.length) continue;
      const makers = active.filter(maker => text(maker.owner) && maker.owner !== hero.owner &&
        routes.some(route => maker.professions.has(route.profession) &&
          Array.isArray(known?.[maker.key]?.[route.profession]) &&
          known[maker.key][route.profession].includes(recipe.itemId)));
      if (!makers.length) continue;
      const totalCapacityGain = replacements.reduce((sum, replacement) => sum + replacement.delta, 0);
      if (!positiveInteger(totalCapacityGain)) continue;
      results.push({
        id: hero.key + '/bag/' + recipe.itemId,
        type: 'bag',
        h: identity(hero),
        r: recipe,
        makers: makers.map(identity).sort((a, b) => a.name.localeCompare(b.name)),
        replacements,
        maxUsefulQuantity: replacements.length,
        totalCapacityGain,
        evidence: {status: 'verified', basis: 'known-bag-slots-and-known-recipe',
          scope: 'supplied-general-slots', comparedSlots: bags.map(bag => bag.slot),
          bagStateSource: state.source || null, recipeSources: routes.map(route => route.source).filter(Boolean)}
      });
      // The catalogue is ordered by capacity. Other recipes are alternatives,
      // not additional upgrades or bags that have already been requested.
      break;
    }
  }
  return results;
}

/**
 * With no observed inventory, publish a maker's capability, not an invented
 * upgrade for a recipient. One largest known usable bag per maker is enough.
 * These rows deliberately have no recipient, replacements, or order quantity.
 */
function recommendBagOffers({heroes = [], bagState = {}, recipes = [], known = {}} = {}) {
  if (!Array.isArray(heroes) || !Array.isArray(recipes)) return [];
  const active = [...new Map(heroes.map(activeHero).filter(Boolean).map(hero => [hero.key, hero])).values()]
    .filter(hero => text(hero.owner) && positiveInteger(hero.level));
  const catalog = bagCatalog(recipes), offers = new Map();
  for (const maker of active) {
    const chosen = catalog.find(({recipe, routes}) =>
      routes.some(route => maker.professions.has(route.profession) &&
        Array.isArray(known?.[maker.key]?.[route.profession]) &&
        known[maker.key][route.profession].includes(recipe.itemId)) &&
      active.some(hero => hero.owner !== maker.owner && hero.level >= recipe.requiredLevel &&
        knownGeneralSlots(bagState?.[hero.key]).length < 4));
    if (!chosen) continue;
    const {recipe, routes} = chosen;
    if (!offers.has(recipe.itemId)) offers.set(recipe.itemId, {
      id: 'bag-offer/' + recipe.itemId, type: 'bag-offer', r: recipe, makers: [],
      evidence: {status: 'needs-check', basis: 'known-recipe-and-unreported-bag-inventory',
        scope: 'maker-capability-only', recipeSources: routes.map(route => route.source).filter(Boolean)}
    });
    offers.get(recipe.itemId).makers.push(identity(maker));
  }
  return [...offers.values()].map(offer => ({...offer,
    makers: offer.makers.sort((a,b) => a.name.localeCompare(b.name))}))
    .sort((a,b) => b.r.capacity - a.r.capacity || a.r.itemId - b.r.itemId);
}

module.exports = recommendBagUpgrades;
module.exports.offers = recommendBagOffers;
