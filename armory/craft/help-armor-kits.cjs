'use strict';

/**
 * Choose one available armor kit per equipped slot, then group by hero/kit.
 * `known` contains output IDs resolved from actual learned recipes. Learning
 * metadata and profession levels never confer knowledge. Owners must differ.
 *
 * Weights guide the choice; a mixed replacement is explicitly conditional.
 * Unknown enchantments stay needs-check. Only a permanent kit identified by
 * source_item.id in this complete catalogue can be compared for replacement.
 */
const {classes} = require('./weights.json');
const {healthProfile, displayedHealth, staminaUnits} = require('./resources.cjs');
const supportedSlots = {
  chest: {slot: new Set(['CHEST']), inventory: new Set(['CHEST', 'ROBE'])},
  leg: {slot: new Set(['LEGS']), inventory: new Set(['LEGS'])},
  hand: {slot: new Set(['HANDS']), inventory: new Set(['HAND'])},
  foot: {slot: new Set(['FEET']), inventory: new Set(['FEET'])}
};
const bodyArmorNames = new Set(['Cloth', 'Leather', 'Mail', 'Plate']);
const stats = ['Stamina', 'Armor', 'Attack Power', 'Spell Power'];
const treeAliases = {'Elemental Combat': 'Elemental', 'Shadow Magic': 'Shadow', 'Holy Combat': 'Holy', Feral: 'Feral Combat'};
const classTrees = {
  Warrior: ['Arms', 'Fury', 'Protection'], Paladin: ['Holy', 'Protection', 'Retribution'],
  Hunter: ['Beast Mastery', 'Marksmanship', 'Survival'], Rogue: ['Assassination', 'Combat', 'Subtlety'],
  Priest: ['Discipline', 'Holy', 'Shadow'], Shaman: ['Elemental', 'Enhancement', 'Restoration'],
  Mage: ['Arcane', 'Fire', 'Frost'], Warlock: ['Affliction', 'Demonology', 'Destruction'],
  Druid: ['Balance', 'Feral Combat', 'Restoration']
};
const hybridClasses = new Set(['Paladin', 'Shaman', 'Druid']);
const positiveInteger = value => Number.isSafeInteger(value) && value > 0;
const nonNegativeInteger = value => Number.isSafeInteger(value) && value >= 0;
const hasOwn = (object, property) => Object.prototype.hasOwnProperty.call(object, property);
const epsilon = 1e-8;
const minimumGainToLoss = 1.25;

function activeHero(entry) {
  const c = entry?.character;
  if (entry?.status !== 'ok' || entry.stale || typeof c?.slug !== 'string' || !c.slug ||
      typeof entry.owner !== 'string' || !entry.owner.trim()) return null;
  const professions = Array.isArray(c.professions?.primaries) ? c.professions.primaries : [];
  return {key: c.slug, name: entry.name || c.slug, owner: entry.owner, level: c.level,
    className: c.class?.name || null, specs: c.specs, gear: c.gear || {}, health: healthProfile(c),
    professions: new Set(professions.map(profession => profession?.name))};
}

function validEffects(effects) {
  return effects && typeof effects === 'object' && !Array.isArray(effects) &&
    Object.keys(effects).length > 0 && Object.entries(effects).every(([stat, value]) =>
      stats.includes(stat) && Number.isFinite(value) && value >= 0) &&
    Object.values(effects).some(value => value > 0);
}

function requiredItemLevel(recipe) {
  // Original lower-rank records predate this field. Explicit null is unknown;
  // the current production catalogue supplies the restriction on every rank.
  return hasOwn(recipe, 'requiredItemLevel') ? recipe.requiredItemLevel : 0;
}

function validRecipe(recipe) {
  return positiveInteger(recipe?.itemId) && typeof recipe.name === 'string' && recipe.name.trim() &&
    recipe.profession === 'Leatherworking' && recipe.transferable === true &&
    nonNegativeInteger(recipe.requiredLevel) && nonNegativeInteger(requiredItemLevel(recipe)) &&
    Array.isArray(recipe.slots) && recipe.slots.some(slot => hasOwn(supportedSlots, slot)) &&
    validEffects(recipe.effects);
}

function effectSignature(recipe) {
  return JSON.stringify(stats.map(stat => recipe.effects[stat] || 0));
}

function recipeSignature(recipe) {
  return JSON.stringify([recipe.profession, recipe.transferable, recipe.requiredLevel,
    requiredItemLevel(recipe), [...new Set(recipe.slots)].filter(slot => hasOwn(supportedSlots, slot)).sort(),
    effectSignature(recipe)]);
}

function reviewedCatalog(recipes) {
  const grouped = new Map(), previous = new Map(), available = [];
  for (const recipe of recipes) {
    if (!positiveInteger(recipe?.itemId)) continue;
    if (!grouped.has(recipe.itemId)) grouped.set(recipe.itemId, []);
    grouped.get(recipe.itemId).push(recipe);
  }
  for (const [itemId, routes] of grouped) {
    if (routes.some(recipe => !validEffects(recipe.effects) || !Array.isArray(recipe.slots)) ||
        routes.some(recipe => effectSignature(recipe) !== effectSignature(routes[0]))) continue;
    // The previous kit need not be known by any current maker. Its effect must
    // nevertheless have one unambiguous reviewed definition.
    previous.set(itemId, routes[0]);
    if (routes.every(validRecipe) && routes.every(recipe => recipeSignature(recipe) === recipeSignature(routes[0])))
      available.push(routes[0]);
  }
  return {previous, available};
}

function eligibleArmor(item, slot) {
  if (!positiveInteger(item?.id) || typeof item.name !== 'string' || !item.name.trim()) return false;
  const expected = supportedSlots[slot];
  if (!expected) return false;
  if (item.item_class?.id !== undefined && item.item_class.id !== 4) return false;
  if (item.item_class?.name !== undefined && item.item_class.name !== 'Armor') return false;
  if (item.item_subclass?.id !== undefined && ![1, 2, 3, 4].includes(item.item_subclass.id)) return false;
  if (item.item_subclass?.name !== undefined && !bodyArmorNames.has(item.item_subclass.name)) return false;
  if (item.slot?.type !== undefined && !expected.slot.has(item.slot.type)) return false;
  if (item.inventory_type?.type !== undefined && !expected.inventory.has(item.inventory_type.type)) return false;
  return true;
}

function itemLevelOf(item) {
  const levels = [item.item_level, item.itemLevel, item.level]
    .map(value => typeof value === 'object' && value !== null ? value.value : value)
    .filter(positiveInteger);
  return levels.length && levels.every(value => value === levels[0]) ? levels[0] : null;
}

function enchantmentState(item, slot, previousCatalog) {
  if (!hasOwn(item, 'enchantments')) return {evidence: 'not-reported', previous: null};
  if (!Array.isArray(item.enchantments)) return null;
  if (!item.enchantments.length) return {evidence: 'empty', previous: null};
  const permanent = [];
  for (const enchantment of item.enchantments) {
    const type = enchantment?.enchantment_slot?.type;
    if (type === 'TEMPORARY') {
      // A known permanent kit labelled temporary is contradictory evidence.
      if (previousCatalog.has(enchantment.source_item?.id)) return null;
    } else if (type === 'PERMANENT') permanent.push(enchantment);
    else return null;
  }
  if (!permanent.length) return {evidence: 'not-reported', previous: null};
  if (permanent.length !== 1) return null;
  const recipe = previousCatalog.get(permanent[0].source_item?.id);
  if (!recipe || !recipe.slots.includes(slot)) return null;
  return {evidence: 'known-kit', previous: {
    itemId: recipe.itemId, name: recipe.name, effects: {...recipe.effects}
  }};
}

function actualTrees(hero) {
  const trees = {};
  let valid = hero.specs === undefined || Array.isArray(hero.specs);
  for (const spec of Array.isArray(hero.specs) ? hero.specs : []) {
    const name = treeAliases[spec?.name] || spec?.name;
    const points = spec?.spentPoints;
    if (typeof name !== 'string' || !nonNegativeInteger(points)) {valid = false; continue;}
    if (hasOwn(trees, name) && trees[name] !== points) valid = false;
    else trees[name] = points;
  }
  return {trees, valid};
}

function averageScales(className, tier, entries) {
  const total = entries.reduce((sum, [, points]) => sum + points, 0), result = {};
  if (!(total > 0)) return null;
  for (const [tree, points] of entries) {
    const scale = classes[className]?.[tree]?.[tier];
    if (!scale) return null;
    for (const [stat, weight] of Object.entries(scale)) {
      if (!Number.isFinite(weight) || weight < 0) return null;
      result[stat] = (result[stat] || 0) + weight * points / total;
    }
  }
  return result;
}

function selectionContext(hero) {
  const {trees, valid} = actualTrees(hero);
  const weightTier = hero.level < 60 ? 'leveling' : 'max';
  const invested = Object.entries(trees).filter(([, points]) => points > 0);
  const baselineTrees = classTrees[hero.className] || [];
  const stage = weightTier === 'leveling' ? 'для прокачки' : 'для максимального уровня';
  let basis, scale, reason;
  if (valid && invested.length && invested.every(([tree]) => baselineTrees.includes(tree))) {
    scale = averageScales(hero.className, weightTier, invested);
    if (scale) {basis = 'talent-weights'; reason = 'По текущим веткам талантов и весам ' + stage + '.';}
  }
  if (!scale && valid && !invested.length && baselineTrees.length && !hybridClasses.has(hero.className)) {
    scale = averageScales(hero.className, weightTier, baselineTrees.map(tree => [tree, 1]));
    if (scale) {basis = 'class-fallback'; reason = 'Таланты не указаны: ориентир по средним весам класса ' + stage + '.';}
  }
  if (!scale) {
    const baseline = averageScales(hero.className, weightTier, baselineTrees.map(tree => [tree, 1]));
    // No offensive role is guessed. For an unsupported class, unit weights are
    // only a deterministic ordering of strictly defensive, dominating ranks;
    // no mixed replacement is allowed under this fallback.
    scale = {Stamina: baseline?.Stamina || 1, Armor: baseline?.Armor || 1};
    basis = 'defensive-fallback';
    reason = 'Недостаточно данных о талантах: рассматриваются только защитные накладки со Stamina и Armor.';
  }
  const weights = Object.fromEntries(stats.map(stat => [stat, scale[stat] || 0]));
  if (hero.className === 'Hunter')
    weights['Attack Power'] = Math.max(scale['Attack Power'] || 0, scale['Ranged Attack Power'] || 0);
  return {basis, className: hero.className, level: hero.level, weightTier, trees, weights, reason,
    ...(hero.className === 'Hunter' ? {note: 'Сила атаки применима и к дальним атакам; веса AP и RAP не складываются.'} : {})};
}

function roleAppropriate(recipe, context) {
  const offensive = ['Attack Power', 'Spell Power'].filter(stat => recipe.effects[stat] > 0);
  if (context.basis === 'defensive-fallback') return offensive.length === 0;
  return !offensive.length || offensive.some(stat => context.weights[stat] > epsilon);
}

function compareKit(recipe, state, context, health) {
  if (state.previous?.itemId === recipe.itemId) return null;
  const before = state.previous?.effects || {};
  const changes = stats.map(stat => ({stat, diff: (recipe.effects[stat] || 0) - (before[stat] || 0)}))
    .filter(change => Math.abs(change.diff) > epsilon);
  if (!changes.some(change => change.diff > 0)) return null;
  const direct = changes.every(change => change.diff > 0);
  const stamina = changes.find(change => change.stat === 'Stamina')?.diff || 0;
  const units = staminaUnits(health, stamina);
  if (!direct && units === null) return null;
  let gain = 0, loss = 0;
  for (const {stat, diff} of changes) {
    const value = (stat === 'Stamina' ? units ?? diff : diff) * context.weights[stat];
    if (value > 0) gain += value;
    else loss -= value;
  }
  const net = gain - loss, gross = gain + loss;
  if (!(net > epsilon) || !Number.isFinite(gross)) return null;
  if (!direct && (context.basis === 'defensive-fallback' || gain + epsilon < minimumGainToLoss * loss)) return null;
  const hp = displayedHealth(health, stamina);
  return {changes, ...(hp && state.evidence !== 'not-reported' ? {hpChange:hp} : {}), comparison: state.evidence === 'not-reported' ? 'needs-check' : direct ? 'direct' : 'tradeoff',
    weighted: {gain, loss, net, gross, ratio: gross > 0 ? net / gross : 0}};
}

function dominates(a, b) {
  return stats.every(stat => (a.effects[stat] || 0) >= (b.effects[stat] || 0)) &&
    stats.some(stat => (a.effects[stat] || 0) > (b.effects[stat] || 0));
}

function chooseCandidate(candidates) {
  return candidates.sort((a, b) => {
    const difference = b.comparison.weighted.net - a.comparison.weighted.net;
    if (Math.abs(difference) > epsilon) return difference;
    if (dominates(a.recipe, b.recipe)) return -1;
    if (dominates(b.recipe, a.recipe)) return 1;
    if (a.comparison.comparison === 'direct' && b.comparison.comparison !== 'direct') return -1;
    if (b.comparison.comparison === 'direct' && a.comparison.comparison !== 'direct') return 1;
    return a.recipe.requiredLevel - b.recipe.requiredLevel || a.recipe.itemId - b.recipe.itemId;
  })[0];
}

function recommendArmorKits({heroes = [], recipes = [], known = {}, recipientKeys} = {}) {
  if (!Array.isArray(heroes)) return [];
  const catalog = reviewedCatalog(Array.isArray(recipes) ? recipes : [recipes]);
  const active = [...new Map(heroes.map(activeHero).filter(Boolean).map(hero => [hero.key, hero])).values()];
  const recipients = recipientKeys === undefined ? null :
    new Set(Array.isArray(recipientKeys) || recipientKeys instanceof Set ? recipientKeys : []);
  const results = [];
  for (const hero of active) {
    if ((recipients && !recipients.has(hero.key)) || !positiveInteger(hero.level)) continue;
    const context = selectionContext(hero);
    const choices = catalog.available.filter(recipe => hero.level >= recipe.requiredLevel && roleAppropriate(recipe, context))
      .map(recipe => ({recipe, makers: active.filter(maker => maker.owner !== hero.owner &&
        maker.professions.has(recipe.profession) && Array.isArray(known?.[maker.key]?.[recipe.profession]) &&
        known[maker.key][recipe.profession].includes(recipe.itemId))
        .map(({key, name}) => ({key, name})).sort((a, b) => a.name.localeCompare(b.name))}))
      .filter(choice => choice.makers.length);
    const groups = new Map();
    for (const slot of Object.keys(supportedSlots)) {
      const item = hero.gear[slot];
      if (!eligibleArmor(item, slot)) continue;
      const state = enchantmentState(item, slot, catalog.previous);
      if (!state) continue;
      const itemLevel = itemLevelOf(item);
      const candidates = choices.filter(({recipe}) => recipe.slots.includes(slot) &&
        (requiredItemLevel(recipe) === 0 || itemLevel !== null && itemLevel >= requiredItemLevel(recipe)))
        .map(choice => ({...choice, comparison: compareKit(choice.recipe, state, context, hero.health)}))
        .filter(choice => choice.comparison);
      if (!candidates.length) continue;
      const best = chooseCandidate(candidates), recipe = best.recipe;
      if (!groups.has(recipe.itemId)) groups.set(recipe.itemId, {recipe, makers: best.makers, targets: []});
      groups.get(recipe.itemId).targets.push({
        slot, item: {id: item.id, name: item.name, itemLevel,
          ...(typeof item.item_level_source === 'string' ? {itemLevelSource: item.item_level_source} : {})},
        evidence: state.evidence, previous: state.previous, ...best.comparison
      });
    }
    for (const {recipe, makers, targets} of groups.values()) {
      const unreported = targets.some(target => target.evidence === 'not-reported');
      const tradeoff = targets.some(target => target.comparison === 'tradeoff');
      const oldKit = targets.some(target => target.evidence === 'known-kit');
      const conditional = unreported || tradeoff;
      let note = context.note || '';
      if (hero.className === 'Druid' && context.trees['Feral Combat'] > 0 && recipe.effects['Attack Power'] > 0)
        note = 'Для физических атак; роль танка по одной ветке не определяется.';
      results.push({
        id: ['armor-kit', hero.key, recipe.itemId].join('/'), type: 'armor-kit',
        h: {key: hero.key, name: hero.name}, r: recipe, makers, targets,
        perItemEffects: {...recipe.effects}, maxUsefulQuantity: targets.length,
        selection: {...context, conditional, ...(note ? {note} : {})},
        evidence: {
          status: conditional ? 'needs-check' : 'verified',
          basis: unreported ? 'known-recipe-and-unreported-permanent-enchantments' :
            tradeoff ? 'known-recipe-and-weighted-tradeoff' :
              oldKit ? 'known-recipe-and-direct-upgrade' : 'known-recipe-and-explicit-empty-enchantments',
          source: recipe.source || null
        }
      });
    }
  }
  return results;
}

module.exports = recommendArmorKits;
