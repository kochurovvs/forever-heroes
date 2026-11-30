'use strict';

const fs = require('node:fs');
const recommend = require('./recommend.cjs');
const recommendReagents = require('./help-reagents.cjs');
const recommendArmorKits = require('./help-armor-kits.cjs');
const recommendBags = require('./help-bags.cjs');
const helpCatalog = require('./help-recipes.json');

const identity = ({key,name}) => ({key,name});

function buildCraftHelp({heroes = [], known = {}, bagState = {}} = {}) {
  const craft = recommend(heroes, known).map(m => ({
    h: identity(m.h),
    r: {id:m.r.id, name:m.r.name, quality:m.r.quality, slot:m.r.slot, recipeUrl:m.r.recipeUrl, icon:m.r.icon},
    makers: m.makers.map(identity),
    old: m.old ? {name:m.old.name, setBonus:m.old.setBonus} : null,
    kind:m.kind, label:m.label, why:m.why, changes:m.changes, effects:m.effects, note:m.note
  }));
  const armorKits = recommendArmorKits({heroes, recipes:helpCatalog.armorKits, known});
  // Inventory-backed upgrades and recipe-backed offers have different evidence.
  // The latter advertise a maker's capability without inventing a recipient.
  const bags = recommendBags({heroes, bagState, recipes:helpCatalog.bags, known})
    .map(help => ({...help,type:'bag'}));
  const bagOffers = recommendBags.offers({heroes, bagState, recipes:helpCatalog.bags, known});
  const utilityHelp = [...armorKits,...bags,...bagOffers];
  // Selected utility recipes can also need another profession's materials.
  // Quantities stay per finished item, regardless of how many slots could use it.
  const utilityMatches = utilityHelp.filter(help => help.h).map(help => ({h:help.h,
    r:{id:help.r.itemId,name:help.r.name,recipeUrl:help.r.recipeUrl,icon:help.r.icon},
    makers:help.makers}));
  // Knowledge comes from the current character recipe books. This production
  // entry point never imports preview fixtures or infers training from skill.
  const reagentHelp = recommendReagents({heroes, matches:[...craft,...utilityMatches], recipes:helpCatalog.reagents, known});
  for (const help of reagentHelp) {
    help.evidence.materialNote = help.evidence.source?.materialNote || '';
  }
  return {craft, reagentHelp, utilityHelp};
}

if (require.main === module) {
  const result = buildCraftHelp(JSON.parse(fs.readFileSync(0, 'utf8')));
  process.stdout.write(JSON.stringify(process.argv.includes('--all') ? result : result.craft));
}
module.exports = buildCraftHelp;
