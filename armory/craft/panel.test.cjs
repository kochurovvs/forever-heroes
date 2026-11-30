'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {execFileSync} = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const source = fs.readFileSync(path.join(root, 'armory/craft/panel.js'), 'utf8');
const esc = value => String(value).replace(/[&<>"']/g, character =>
  ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[character]));
const factory = script => vm.runInNewContext(script + ';createGuildCraft;', {qualityColors: {COMMON: '#cccccc'}});
const panel = (materials = [], utilities = [], matches = []) => factory(source)(matches, {icons: {}}, esc, materials, utilities);
const entry = key => ({name: key, character: {slug: key}});
const occurrences = (markup, text) => markup.split(text).length - 1;
const materialUses = markup => [...markup.matchAll(/<div class="wc-material-use" role="listitem">([\s\S]*?)<\/div>/g)].map(match => match[1]);

function material({itemId = 200, targetId = 100, recipient = 'SECRET_RECIPIENT_A',
  maker = 'SECRET_CRAFTER_A', quantity = 2, status = 'verified'} = {}) {
  return {
    id: recipient + '/' + targetId + '/' + itemId,
    reagent: {itemId, name: 'Reagent ' + itemId, profession: 'Leatherworking', quantity,
      recipeUrl: 'https://example.test/reagent/' + itemId, icon: ''},
    target: {h: {key: recipient, name: recipient},
      r: {id: targetId, name: 'Final item ' + targetId, recipeUrl: 'https://example.test/item/' + targetId, icon: ''}},
    makers: [{key: maker, name: maker}], helpers: [{key: 'helper', name: 'Helper'}],
    evidence: {status, basis: status === 'verified' ? 'profession-auto' : 'illustrative-unverified-recipe'}
  };
}

function utilities() {
  const shared = {h: {key: 'utility-recipient', name: 'Utility Recipient'}, makers: [{key: 'helper', name: 'Helper'}]};
  return [
    {...shared, id: 'kit-one', type: 'armor-kit',
      r: {itemId: 2304, name: 'Light Armor Kit', recipeUrl: 'https://example.test/kit', icon: ''},
      perItemEffects: {Stamina: 1, Armor: 8}, targets: [{slot: 'chest', item: {id: 99, name: 'Equipped armor'}}],
      maxUsefulQuantity: 1, evidence: {status: 'needs-check'}},
    {...shared, id: 'bag-demo', type: 'bag',
      r: {itemId: 4245, name: 'Small Silk Pack', capacity: 10, recipeUrl: 'https://example.test/bag', icon: ''},
      replacements: [{slot: 1, old: {capacity: 8}, delta: 2}], maxUsefulQuantity: 1, totalCapacityGain: 2,
      evidence: {status: 'demo'}}
  ];
}

function gearMatch() {
  return {h: {key: 'gear-recipient', name: 'Gear Recipient'},
    r: {id: 900, name: 'Original equipment recommendation', slot: 'chest', quality: 'Common',
      recipeUrl: 'https://example.test/equipment', icon: ''}, makers: [{key: 'helper', name: 'Helper'}],
    old: {name: 'Old vest'}, kind: 'direct', label: 'Уверенная замена', why: 'Useful stat gain.',
    changes: [{stat: 'Stamina', diff: 1}], effects: [], note: ''};
}

test('one reagent card keeps the actual final-item makers and deduplicates alternatives without summing quantities', () => {
  const first = material();
  const markup = panel([first, first, material({recipient: 'SECRET_RECIPIENT_B', maker: 'SECRET_CRAFTER_B'}),
    material({targetId: 101, recipient: 'SECRET_RECIPIENT_C', quantity: 1})]).renderPanel(entry('helper'));
  assert.equal(occurrences(markup, 'data-reagent-item="200"'), 1);
  assert.equal(occurrences(markup, 'class="wc-material-use"'), 2);
  assert.equal(occurrences(markup, '>Final item 100</a>'), 1);
  assert.equal(occurrences(markup, '>Final item 101</a>'), 1);
  assert.equal(occurrences(markup, 'class="wc-use-quantity">2 шт.</span>'), 1);
  assert.equal(occurrences(markup, 'class="wc-use-quantity">1 шт.</span>'), 1);
  const uses = materialUses(markup);
  const firstUse = uses.find(use => use.includes('>Final item 100</a>'));
  const secondUse = uses.find(use => use.includes('>Final item 101</a>'));
  assert.match(firstUse, /Передать:/);
  assert.equal(occurrences(firstUse, 'href="#gear-SECRET_CRAFTER_A"'), 1);
  assert.equal(occurrences(firstUse, 'href="#gear-SECRET_CRAFTER_B"'), 1);
  assert.match(firstUse, /class="wc-or">или<\/span>/);
  assert.match(secondUse, /href="#gear-SECRET_CRAFTER_A"/);
  assert.doesNotMatch(secondUse, /SECRET_CRAFTER_B/);
  assert.doesNotMatch(markup, /SECRET_RECIPIENT|Вещь для/);
  assert.doesNotMatch(markup, /class="wc-use-quantity">(?:4|6|7) шт\./);
  assert.equal(occurrences(markup, 'Количество на одну вещь'), 1);
  assert.equal(occurrences(markup, 'Запасы неизвестны'), 1);
});

test('different final recipes and quantities retain their own destinations without a cross-product', () => {
  const markup = panel([
    material({targetId: 100, quantity: 2, maker: 'Maker A'}),
    material({targetId: 100, quantity: 3, maker: 'Maker B'}),
    material({targetId: 101, quantity: 2, maker: 'Maker C'})
  ]).renderPanel(entry('helper'));
  assert.equal(occurrences(markup, 'data-reagent-item="200"'), 1);
  const uses = materialUses(markup);
  assert.equal(uses.length, 3);
  const expected = [
    {item: 100, quantity: 2, maker: 'Maker A', absent: /Maker B|Maker C/},
    {item: 100, quantity: 3, maker: 'Maker B', absent: /Maker A|Maker C/},
    {item: 101, quantity: 2, maker: 'Maker C', absent: /Maker A|Maker B/}
  ];
  for (const row of expected) {
    const use = uses.find(use => use.includes('>Final item ' + row.item + '</a>') &&
      use.includes('class="wc-use-quantity">' + row.quantity + ' шт.</span>'));
    assert.ok(use, 'expected a distinct item/quantity row');
    assert.ok(use.includes('href="#gear-' + encodeURIComponent(row.maker) + '"'));
    assert.doesNotMatch(use, row.absent);
  }
});

test('compact reagent cards share one explanation and escape linked makers', () => {
  const markup = panel([material({maker: 'Maker <A> & B'}), material({itemId: 201})]).renderPanel(entry('helper'));
  assert.equal(occurrences(markup, 'data-reagent-item='), 2);
  assert.equal(occurrences(markup, 'Количество на одну вещь'), 1);
  assert.equal(occurrences(markup, 'Запасы неизвестны'), 1);
  assert.match(markup, /href="#gear-Maker%20%3CA%3E%20%26%20B">Maker &lt;A&gt; &amp; B<\/a>/);
  assert.doesNotMatch(markup, /wc-material-reason|wc-material-proof|wc-material-tag|Пригодится для изготовления/);
});

test('a reagent use without an actual final-item maker is omitted', () => {
  const row = {...material(), makers: []};
  assert.equal(panel([row]).renderPanel(entry('helper')), '');
});

test('the toggle filters demo uses before grouping, hides demo bags and keeps needs-check kits on both sides', () => {
  const instance = panel([material(), material({maker: 'DEMO_CRAFTER', status: 'demo'}), material({targetId: 101, status: 'demo'}),
    material({itemId: 201, targetId: 102, status: 'demo'})], utilities());
  const initial = instance.renderPanel(entry('helper'));
  assert.match(initial, /data-reagent-item="201"/);
  assert.match(initial, /data-utility-id="bag-demo"/);
  assert.match(initial, /href="#gear-DEMO_CRAFTER">DEMO_CRAFTER<\/a><span class="wc-use-demo">Тестовый пример<\/span>/);
  instance.setShowUnverified(false);
  const filtered = instance.renderPanel(entry('helper'));
  assert.equal(occurrences(filtered, 'data-reagent-item="200"'), 1);
  assert.equal(occurrences(filtered, 'class="wc-material-use"'), 1);
  assert.doesNotMatch(filtered, /data-reagent-item="201"|Final item 101|Final item 102|DEMO_CRAFTER|bag-demo|Small Silk Pack|Тестовый пример/);
  assert.match(filtered, /data-utility-id="kit-one"/);
  assert.match(filtered, /data-utility-evidence="needs-check"/);
  const received = instance.renderPanel(entry('utility-recipient'));
  assert.match(received, /data-utility-id="kit-one"/);
  assert.doesNotMatch(received, /bag-demo|Small Silk Pack/);
  instance.setShowUnverified(true);
  const restored = instance.renderPanel(entry('helper'));
  assert.equal(occurrences(restored, 'data-reagent-item="200"'), 1);
  assert.match(restored, /data-utility-id="bag-demo"/);
  assert.match(restored, /href="#gear-DEMO_CRAFTER"/);
});

test('adding reagent and utility sections retains the existing equipment recommendation', () => {
  const markup = panel([material()], utilities(), [gearMatch()]).renderPanel(entry('helper'));
  assert.match(markup, /data-reagent-item="200"/);
  assert.match(markup, /data-utility-id="kit-one"/);
  assert.match(markup, />Original equipment recommendation<\/a>/);
  assert.match(markup, /Gear Recipient · Chest · вместо Old vest/);
  assert.match(markup, /Useful stat gain\./);
});

test('a kit replacement shows its actual gains and losses separately from the full kit bonus', () => {
  const help={...utilities()[0],r:{itemId:252436,name:'Mystic Medium Armor Kit',recipeUrl:'https://example.test/mystic',icon:''},
    perItemEffects:{'Spell Power':2,Armor:16},maxUsefulQuantity:2,
    selection:{className:'Priest',level:25,trees:{Discipline:2,Shadow:14},reason:'По текущим талантам для прокачки.'},
    targets:[{slot:'chest',item:{id:100,name:'Equipped robe'},evidence:'known-kit',comparison:'tradeoff',
      previous:{itemId:2313,name:'Medium Armor Kit',effects:{Stamina:2,Armor:16}},
      changes:[{stat:'Spell Power',diff:2},{stat:'Stamina',diff:-2}]},
      {slot:'hand',item:{id:101,name:'Equipped gloves'},evidence:'not-reported',comparison:'needs-check',previous:null,
        changes:[{stat:'Spell Power',diff:2},{stat:'Armor',diff:16}]}]};
  const markup=panel([], [help]).renderPanel(entry('utility-recipient'));
  assert.match(markup,/На накладке:/);
  assert.match(markup,/Вместо Medium Armor Kit:/);
  assert.match(markup,/wc-down">−2<\/span> выносливости/);
  assert.match(markup,/wc-up">\+2<\/span> силы заклинаний/);
  assert.doesNotMatch(markup,/wc-up">\+16<\/span> брони/);
  assert.match(markup,/Priest · 25 ур\. · Discipline 2 \/ Shadow 14/);
  assert.match(markup,/Обмен характеристик — учтите потери/);
  assert.match(markup,/На отмеченных вещах улучшение не указано/);
  assert.match(markup,/Помощь от персонажей других владельцев/);
  assert.doesNotMatch(markup,/свободное улучшение подтверждены|Постоянного улучшения нет/);
});

test('a confirmed kit upgrade is not described as a missing enchantment and escapes context and old kit names', () => {
  const help={...utilities()[0],r:{itemId:2313,name:'Medium Armor Kit',recipeUrl:'https://example.test/medium',icon:''},
    perItemEffects:{Stamina:2,Armor:16},evidence:{status:'verified'},
    selection:{className:'<Mage>',level:20,trees:{Fire:11},reason:'A & B'},
    targets:[{slot:'chest',item:{id:100,name:'Robe'},evidence:'known-kit',comparison:'direct',
      previous:{itemId:2304,name:'Light <Armor> Kit',effects:{Stamina:1,Armor:8}},
      changes:[{stat:'Stamina',diff:1},{stat:'Armor',diff:8}]}]};
  const markup=panel([], [help]).renderPanel(entry('utility-recipient'));
  assert.match(markup,/Вместо Light &lt;Armor&gt; Kit/);
  assert.match(markup,/&lt;Mage&gt;/);
  assert.match(markup,/A &amp; B/);
  assert.match(markup,/Прирост без потерь по характеристикам накладки/);
  assert.doesNotMatch(markup,/улучшение не указано|Проверить текущее улучшение|Постоянного улучшения нет|Обмен характеристик/);
});

test('empty optional lists preserve production equipment panels, badges and slot replacements', () => {
  let baselineSource;
  for (const ref of ['origin/main', 'HEAD']) {
    try {
      baselineSource = execFileSync('git', ['show', ref + ':armory/craft/panel.js'],
        {cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']});
      break;
    } catch (_) { /* A source-only checkout may lack the remote-tracking ref. */ }
  }
  assert.ok(baselineSource, 'expected an existing committed equipment panel to compare');
  const match = gearMatch();
  const baseline = factory(baselineSource)([match], {icons: {}}, esc);
  const current = panel([], [], [match]);
  for (const key of ['helper', 'gear-recipient', 'unrelated']) {
    assert.equal(current.renderPanel(entry(key)), baseline.renderPanel(entry(key)));
    assert.equal(current.renderColorKey(key), baseline.renderColorKey(key));
    const equipped = '<span>Existing icon</span>';
    const pair = current.renderSlotPair(key, 'chest', equipped);
    if (key === 'gear-recipient') {
      assert.ok(pair.includes(equipped));
      assert.match(pair, /class="wc-candidate /);
      assert.match(pair, /class="item-tip-name" data-quality="COMMON">Original equipment recommendation</);
      assert.match(pair, /Сейчас надето<\/span> Old vest/);
      assert.match(pair, /Мастер ·<\/span> Helper/);
      assert.match(pair, /Useful stat gain\./);
    } else {
      assert.equal(pair, equipped);
    }
  }
  assert.strictEqual(current.best('gear-recipient'), match);
});
