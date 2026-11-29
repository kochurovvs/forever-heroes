'use strict';

// Preview-only preparation. The existing reagent pass is reused unchanged;
// assumed bag contents/recipes live in a separate, explicitly labelled fixture.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const recommendBagUpgrades = require('./utility.cjs');
const recommendArmorKits = require('./armor-kits.cjs');

const [snapshotPath, outputPath] = process.argv.slice(2);
if (!snapshotPath || !outputPath) throw Error('Usage: node prepare_v2.cjs SNAPSHOT.json OUTPUT.json');
const snapshotFile = path.resolve(snapshotPath), outputFile = path.resolve(outputPath);
if (snapshotFile === outputFile) throw Error('The preview output must not overwrite its source snapshot');
const snapshot = JSON.parse(fs.readFileSync(snapshotFile, 'utf8'));
const heroes = snapshot.heroes;
if (!Array.isArray(heroes) || !Array.isArray(snapshot.craft)) throw Error('Expected dashboard DATA with heroes and craft');

let reagentHelp;
const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'reagent-help-v2-'));
try {
  const temporaryOutput = path.join(temporaryDirectory, 'reagents.json');
  execFileSync(process.execPath, [path.join(__dirname, 'prepare_data.cjs'), snapshotFile, temporaryOutput],
    {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']});
  ({reagentHelp} = JSON.parse(fs.readFileSync(temporaryOutput, 'utf8')));
} finally {
  fs.rmSync(temporaryDirectory, {recursive: true, force: true});
}

const armorKit = {
  itemId: 2304,
  name: 'Light Armor Kit',
  profession: 'Leatherworking',
  transferable: true,
  requiredLevel: 0,
  slots: ['chest', 'leg', 'hand', 'foot'],
  effects: {Stamina: 1, Armor: 8},
  recipeUrl: 'https://theforeverera.com/en/recipes/leatherworking/light-armor-kit/',
  icon: 'https://wow.zamimg.com/images/wow/icons/large/inv_misc_armorkit_17.jpg',
  source: {
    url: 'https://theforeverera.com/en/recipes/leatherworking/light-armor-kit/',
    learning: 'with-profession'
  }
};
const automaticKitKnowledge = {};
for (const hero of heroes) {
  const character = hero.character;
  if (hero.status !== 'ok' || hero.stale || !character?.slug) continue;
  if (character.professions?.primaries?.some(profession => profession.name === armorKit.profession))
    automaticKitKnowledge[character.slug] = {[armorKit.profession]: [armorKit.itemId]};
}
const armorKits = recommendArmorKits({heroes, recipes: [armorKit], known: automaticKitKnowledge});
for (const row of armorKits) {
  // In particular, an unreported permanent enchant remains `needs-check`.
  row.evidence.recipeKnowledge = 'profession-auto';
  row.evidence.snapshotAt = snapshot.fetchedAt;
}

const bagRecipe = {
  itemId: 4245,
  name: 'Small Silk Pack',
  capacity: 10,
  kind: 'general',
  requiredLevel: 0,
  profession: 'Tailoring',
  transferable: true,
  recipeUrl: 'https://theforeverera.com/en/recipes/tailoring/small-silk-pack/',
  icon: 'https://wow.zamimg.com/images/wow/icons/large/inv_misc_bag_07.jpg',
  source: {url: 'https://theforeverera.com/en/recipes/tailoring/small-silk-pack/'}
};
const demoBags = [];
const bagRecipient = heroes.find(hero => hero.name === 'Graag Gogkhilghak');
const bagMaker = heroes.find(hero => hero.name === 'Classic Schmosby');
if (bagRecipient?.character?.slug && bagMaker?.character?.slug) {
  const recipientKey = bagRecipient.character.slug, makerKey = bagMaker.character.slug;
  const note = 'Демонстрационный пример: состав сумок Graag и изучение Small Silk Pack у Classic заданы условно. Реальные сумки и изученный рецепт не проверены.';
  // Every entry below is a fixture, including the occupied slots that do not
  // improve. The synthetic ID on the 12-slot example is not an observed item.
  const assumedBagState = {[recipientKey]: {status: 'known', source: {type: 'illustrative-fixture', note}, bags: [
    {slot: 1, itemId: 4240, name: 'Woolen Bag', capacity: 8, kind: 'general'},
    {slot: 2, itemId: 4240, name: 'Woolen Bag', capacity: 8, kind: 'general'},
    {slot: 3, itemId: 4245, name: 'Small Silk Pack', capacity: 10, kind: 'general'},
    {slot: 4, itemId: 990000004, name: 'Условная сумка на 12 ячеек', capacity: 12, kind: 'general'}
  ]}};
  const assumedKnown = {[makerKey]: {Tailoring: [bagRecipe.itemId]}};
  const rows = recommendBagUpgrades({heroes, bagState: assumedBagState, recipes: [bagRecipe], known: assumedKnown});
  for (const row of rows) {
    if (row.maxUsefulQuantity !== 2 || row.totalCapacityGain !== 4)
      throw Error('The illustrative bag fixture must produce two replacements and four extra slots');
    row.type = 'bag';
    row.evidence.status = 'demo';
    row.evidence.basis = 'illustrative-bags-and-unverified-recipe';
    row.evidence.snapshotAt = snapshot.fetchedAt;
    row.evidence.note = note;
    demoBags.push(row);
  }
}

const utilityHelp = [...armorKits, ...demoBags];
fs.writeFileSync(outputFile, JSON.stringify({reagentHelp, utilityHelp}, null, 2) + '\n');
const countStatuses = rows => rows.reduce((counts, row) => {
  const status = row.evidence?.status || 'unknown';
  counts[status] = (counts[status] || 0) + 1;
  return counts;
}, {});
console.log(JSON.stringify({
  snapshotAt: snapshot.fetchedAt,
  reagentHelp: {total: reagentHelp.length, statuses: countStatuses(reagentHelp)},
  utilityHelp: {total: utilityHelp.length, armorKits: armorKits.length, bagDemos: demoBags.length, statuses: countStatuses(utilityHelp)},
  output: outputFile
}));
