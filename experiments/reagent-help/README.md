# Team help preview · v2

This isolated experiment extends “Кому может помочь” with craftable reagents and
useful items outside equipment replacement: larger bags and armor kits. It is
not connected to the scheduled production collector or deployment workflow.

## Reagents: one card per helper and item

The dependency matcher still starts from selected equipment recommendations.
Their maker must lack the profession needed to manufacture the reagent; a helper
must have an active profile, that profession, and confirmed recipe knowledge.
Missing profession data or a high skill value does not prove either condition.
Only direct, transferable crafted ingredients are considered.

The interface groups those dependency rows by **helper and reagent item ID**.
Each reagent appears once in a helper's panel, with the distinct useful items
that require it and the amount for one item. Reagent cards do not show final
recipients, transfer chains, or a reverse “У кого попросить реагенты” panel.
Alternatives and repeated recipients never multiply an amount into an order.

The original snapshot, dated 2026-11-29T12:39:38.651352+00:00, contains 13 heroes
and 47 equipment recommendations. Its original **six dependency rows remain
internal data**: three Light Leather uses and three unverified illustrations.
For each relevant leatherworker, the first three become **one Light Leather
card with three uses**: Woolen Boots (2), Barbaric Linen Vest (1), and Linen Boots
(1). The other examples use Elixir of Lesser Defense, Elixir of Wisdom, and
Medium Leather.

[Light Leather](https://theforeverera.com/en/recipes/leatherworking/light-leather/)
is explicitly learned with Leatherworking at skill 1. The preview uses that
automatic-learning rule, not a new Battle.net recipe-book response. The elixirs
and Medium Leather remain separate `evidence.status = "demo"` examples because
the selected helpers' learned recipes have not been confirmed. The demo toggle
removes these examples before grouping. Quantities describe recipe requirements,
not bag/bank shortages; skinning can be another way to obtain leather.

## Utility items

- **Bags:** `utility.cjs` compares known general-purpose bag slots with a learned,
  transferable recipe. Missing inventory or omitted slots are unknown. The
  preview deliberately gives Graag two 8-slot bags, one 10-slot bag, and one
  12-slot bag, and assumes Classic knows Small Silk Pack. This is an explicitly
  labelled demo: **two replacements from 8 to 10 slots, +4 places in total**.
  The 10- and 12-slot bags are not replaced. Neither these bag contents nor the
  learned recipe are claimed as observed data.
- **Armor kits:** `armor-kits.cjs` checks actual equipped chest, leg, hand, and
  foot items. [Light Armor Kit](https://theforeverera.com/en/recipes/leatherworking/light-armor-kit/)
  supplies +1 Stamina and +8 Armor per item and is an automatic Leatherworking
  ability. Existing permanent improvements and unclassified enchantment entries
  exclude the item. Only an explicit `enchantments: []` establishes a verified
  empty slot; an absent field or temporary-only entries remain `needs-check`.
  The player must check the item before applying a kit. The quantity is the
  maximum number of eligible items, not a confirmed material shortage.

Utility suggestions can appear for both their makers and recipients. They do
not alter the equipment-comparison verdicts. The renderer accepts optional
fourth and fifth arguments:

```js
createGuildCraft(matches, assets, escape, reagentHelp = [], utilityHelp = [])
```

Omitting the new inputs retains the existing equipment behavior. `recommend.cjs`
documents the reagent contracts; its recipe identifiers are crafted item IDs,
not Blizzard API recipe IDs. Recipe `source.url` fields retain the inspected
Forever pages. This small reviewed catalog is not a complete profession database.

## Build an isolated preview

Use a saved published HTML snapshot and its extracted `DATA` JSON. The packager
embeds the snapshot's CSS, scripts, and images. It does not update profiles or
write the repository's live `cache.json` or `index.html`.

```sh
node experiments/reagent-help/prepare_v2.cjs snapshot-data.json help-v2.json
python experiments/reagent-help/package_snapshot.py \
  --input-html snapshot.html --output-html help-base.html \
  --panel-js armory/craft/panel.js \
  --reagent-data help-v2.json \
  --extra-css armory/craft/styles.css \
  --extra-css experiments/reagent-help/preview.css
python experiments/reagent-help/decorate_preview.py help-base.html help-preview.html
```

`prepare_v2.cjs` produces `{reagentHelp, utilityHelp}` and keeps assumed bag data
separate from actual armor data. The packager also accepts the original reagent
array or v1 `{reagentHelp}` object. `preview-header.html`, `preview.js`, and
`preview.css` provide navigation only for this experiment.

## Checks

```sh
node --test experiments/reagent-help/*.test.cjs
python -m unittest test_craft
node --check armory/craft/panel.js
```

Keep regression coverage for reagent grouping and filtering, utility bag
capacity gains and unknown inventory, armor-kit evidence and permanent-enchant
protection, and panel rendering/demo visibility. Browser observations should be
recorded for the actual generated version rather than carried over from v1.

## Production remains excluded

No demo fixtures or assumed knowledge may enter a production build. Before
automatic collection, extend `armory/craft/collect.py` to retain component
outputs and query their professions, including Alchemy and Mining. Its current
equipment-only filter cannot establish that a hero lacks an ingredient recipe.
Use actual learned recipes or documented automatic abilities, verified recipe
metadata, explicit bag inventory, and conservative enchantment evidence. Pass
computed rows as `DATA.reagentHelp` and `DATA.utilityHelp` only after those data
sources are available. This preview does not change the production schedule or
publish any version.

## V2 verification record

The final v2 artifact was exercised in the local Sites preview in a desktop
browser and in a 390px iframe (375px content width). Light Leather appeared
once with three distinct useful outputs. The demo switch removed demo reagents
and bags while retaining conditional armor-kit suggestions. The bag fixture
showed two 8-to-10 replacements and four extra slots. Hehehehe's kit list
contained only hands and feet; the already improved chest and legs were absent.
New item icons loaded, and the narrow layout had no horizontal page overflow.
All 37 experiment tests and both existing Python craft tests passed. The empty
optional-data rendering was checked against the production renderer. No remote
branch or production deployment was created for this revision.
