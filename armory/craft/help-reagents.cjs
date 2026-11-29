'use strict';

/**
 * A recipe describes a crafted output, not an API recipe ID:
 * { itemId, name, profession, outputQuantity, transferable,
 *   reagents: [{ itemId, quantity }], recipeUrl?, icon?, source? }
 *
 * outputQuantity is a guaranteed positive integer per craft. `known` has the
 * collect.py shape { characterSlug: { profession: [outputItemId] } }. Its caller
 * must supply verified knowledge; profession levels never imply a known recipe.
 *
 * `matches` are the existing, already selected gear or utility recommendations. Each result
 * concerns ONE requested final item. Makers and helpers are alternatives, not
 * additional orders. For a recipe yielding multiple final items, one complete
 * craft is still necessary; target.outputQuantity exposes that surplus.
 */
const secondaryProfessions = new Set(['Cooking', 'First Aid', 'Fishing', 'Archaeology']);
const positiveInteger = value => Number.isSafeInteger(value) && value > 0;
const identity = hero => ({key: hero.key, name: hero.name});

function activeHero(entry) {
  const character = entry?.character;
  if (entry?.status !== 'ok' || entry.stale || !character?.slug) return null;
  const professions = character.professions || {};
  const names = new Set(['primaries', 'secondaries'].flatMap(category =>
    (Array.isArray(professions[category]) ? professions[category] : [])
      .map(profession => profession?.name).filter(name => typeof name === 'string')));
  return {key: character.slug, name: entry.name || character.slug, professions, names};
}

function lacksAllProfessions(hero, names) {
  for (const profession of names) {
    const category = secondaryProfessions.has(profession) ? 'secondaries' : 'primaries';
    // Missing data is not evidence that the character lacks a profession.
    if (!Array.isArray(hero.professions[category]) || hero.names.has(profession)) return false;
  }
  return true;
}

function hasKnownOutput(known, hero, profession, itemId) {
  const outputs = known?.[hero.key]?.[profession];
  return hero.names.has(profession) && Array.isArray(outputs) && outputs.includes(itemId);
}

function usableRecipe(recipe) {
  return positiveInteger(recipe?.itemId) && typeof recipe.profession === 'string' &&
    recipe.profession.length > 0 && positiveInteger(recipe.outputQuantity);
}

function recommendReagentHelp({heroes = [], matches = [], recipes = [], known = {}} = {}) {
  if (![heroes, matches, recipes].every(Array.isArray)) return [];
  const active = new Map(heroes.map(activeHero).filter(Boolean).map(hero => [hero.key, hero]));
  const byItem = new Map();
  for (const recipe of recipes) {
    if (!positiveInteger(recipe?.itemId) || typeof recipe.profession !== 'string' || !recipe.profession) continue;
    if (!byItem.has(recipe.itemId)) byItem.set(recipe.itemId, []);
    byItem.get(recipe.itemId).push(recipe);
  }

  const groups = new Map();
  const ambiguous = new Set();
  for (const match of matches) {
    if (!active.has(match?.h?.key) || !positiveInteger(match?.r?.id) || !Array.isArray(match.makers)) continue;
    const targetRecipes = byItem.get(match.r.id) || [];
    for (const targetRecipe of targetRecipes) {
      if (!usableRecipe(targetRecipe) || targetRecipe.transferable !== true || !Array.isArray(targetRecipe.reagents)) continue;
      const candidates = [...new Set(match.makers.map(maker => maker?.key))]
        .map(key => active.get(key)).filter(hero => hero?.names.has(targetRecipe.profession));
      if (!candidates.length) continue;

      // Duplicate ingredient rows make the quantity ambiguous. Do not silently
      // double a scraped quantity, or merge two alternative final recipes.
      const ingredientCounts = new Map();
      for (const reagent of targetRecipe.reagents) {
        if (positiveInteger(reagent?.itemId))
          ingredientCounts.set(reagent.itemId, (ingredientCounts.get(reagent.itemId) || 0) + 1);
      }
      for (const ingredient of targetRecipe.reagents) {
        if (!positiveInteger(ingredient?.itemId) || !positiveInteger(ingredient.quantity) ||
            ingredientCounts.get(ingredient.itemId) !== 1 || ingredient.itemId === match.r.id) continue;
        const producerRecipes = byItem.get(ingredient.itemId) || [];
        const allProfessions = new Set(producerRecipes.map(recipe => recipe.profession));
        if (!allProfessions.size) continue;
        const makers = candidates.filter(hero => lacksAllProfessions(hero, allProfessions));
        if (!makers.length) continue;

        for (const recipe of producerRecipes) {
          if (!usableRecipe(recipe) || recipe.transferable !== true) continue;
          const helpers = [...active.values()].filter(hero =>
            hasKnownOutput(known, hero, recipe.profession, recipe.itemId));
          if (!helpers.length) continue;

          const quantity = ingredient.quantity;
          const craftCount = Math.ceil(quantity / recipe.outputQuantity);
          const producedQuantity = craftCount * recipe.outputQuantity;
          if (!positiveInteger(craftCount) || !positiveInteger(producedQuantity)) continue;
          const id = [match.h.key, match.r.id, ingredient.itemId, recipe.profession].join('/');
          if (ambiguous.has(id)) continue;
          const existing = groups.get(id);
          if (existing && (existing.reagent.quantity !== quantity ||
              existing.reagent.outputQuantity !== recipe.outputQuantity ||
              existing.target.outputQuantity !== targetRecipe.outputQuantity)) {
            // `known` identifies outputs, not exact recipe variants. Conflicting
            // yields or input amounts cannot support an exact craft count.
            groups.delete(id);
            ambiguous.add(id);
            continue;
          }
          if (!existing) {
            const verdict = Object.fromEntries(['kind', 'label', 'why', 'changes', 'effects', 'note']
              .filter(key => match[key] !== undefined).map(key => [key, match[key]]));
            groups.set(id, {
              id,
              target: {h: match.h, r: match.r, verdict, quantity: 1, outputQuantity: targetRecipe.outputQuantity},
              reagent: {
                itemId: recipe.itemId, name: recipe.name || String(recipe.itemId), profession: recipe.profession,
                quantity, outputQuantity: recipe.outputQuantity, craftCount, producedQuantity,
                recipeUrl: recipe.recipeUrl || '', icon: recipe.icon || ''
              },
              evidence: {status: 'verified', basis: 'known-output-and-missing-profession',
                outputItemId: recipe.itemId, source: recipe.source || null,
                targetSource: targetRecipe.source || null},
              makerMap: new Map(), helperMap: new Map()
            });
          }
          const group = groups.get(id);
          for (const maker of makers) group.makerMap.set(maker.key, identity(maker));
          for (const helper of helpers) group.helperMap.set(helper.key, identity(helper));
        }
      }
    }
  }
  return [...groups.values()].map(({makerMap, helperMap, ...group}) => ({
    ...group,
    makers: [...makerMap.values()].sort((a, b) => a.name.localeCompare(b.name)),
    helpers: [...helperMap.values()].sort((a, b) => a.name.localeCompare(b.name))
  }));
}

module.exports = recommendReagentHelp;
