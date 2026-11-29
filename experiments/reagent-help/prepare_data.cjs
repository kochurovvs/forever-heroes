'use strict';

// Preview-only bridge. It never contacts the API, writes the live cache, or
// treats a profession's skill level as evidence of a trained recipe.
const fs=require('node:fs');
const recommend=require('./recommend.cjs');
const recipes=require('./recipes.json');
const demoCases=require('./demo-cases.json');
const [snapshotPath,outputPath]=process.argv.slice(2);
if (!snapshotPath || !outputPath) throw Error('Usage: node prepare_data.cjs SNAPSHOT.json OUTPUT.json');
const snapshot=JSON.parse(fs.readFileSync(snapshotPath,'utf8'));
const heroes=snapshot.heroes;
if (!Array.isArray(heroes) || !Array.isArray(snapshot.craft)) throw Error('Expected dashboard DATA with heroes and craft');

const automaticKnown={};
for (const hero of heroes) {
  const c=hero.character;
  if (hero.status!=='ok' || hero.stale || !c?.slug) continue;
  for (const recipe of recipes.filter(r=>r.source?.learning==='with-profession')) {
    const profession=c.professions?.primaries?.find(p=>p.name===recipe.profession);
    if (!profession) continue;
    (automaticKnown[c.slug]??={})[recipe.profession]??=[];
    automaticKnown[c.slug][recipe.profession].push(recipe.itemId);
  }
}
const verified=recommend({heroes,matches:snapshot.craft,recipes,known:automaticKnown});
for (const row of verified) {
  row.evidence.basis='profession-auto';
  row.evidence.snapshotAt=snapshot.fetchedAt;
  row.evidence.materialNote=row.evidence.source?.materialNote || '';
}

// A different pass makes these illustrative assumptions impossible to leak into
// the verified list. Training these spells has NOT been established for heroes.
const demos=[];
for (const fixture of demoCases) {
  const match=snapshot.craft.find(m=>m.h.key===fixture.recipient && m.r.id===fixture.targetItemId);
  const recipe=recipes.find(r=>r.itemId===fixture.reagentItemId);
  if (!match || !recipe) continue;
  const assumedKnown={[fixture.helper]:{[recipe.profession]:[fixture.reagentItemId]}};
  const rows=recommend({heroes,matches:[match],recipes,known:assumedKnown});
  for (const row of rows) {
    if (row.reagent.itemId!==fixture.reagentItemId) continue;
    row.evidence.status='demo';
    row.evidence.basis='illustrative-unverified-recipe';
    row.evidence.snapshotAt=snapshot.fetchedAt;
    row.evidence.materialNote=recipe.source?.materialNote || '';
    demos.push(row);
  }
}
fs.writeFileSync(outputPath,JSON.stringify({reagentHelp:[...verified,...demos]},null,2)+'\n');
console.log(JSON.stringify({snapshotAt:snapshot.fetchedAt,verified:verified.length,demo:demos.length,output:outputPath}));
