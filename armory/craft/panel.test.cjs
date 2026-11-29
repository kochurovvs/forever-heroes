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

test('one reagent card and one use per final item, without recipient/crafter details or summed orders', () => {
  const first = material();
  const markup = panel([first, first, material({recipient: 'SECRET_RECIPIENT_B', maker: 'SECRET_CRAFTER_B'}),
    material({targetId: 101, recipient: 'SECRET_RECIPIENT_C', quantity: 1})]).renderPanel(entry('helper'));
  assert.equal(occurrences(markup, 'data-reagent-item="200"'), 1);
  assert.equal(occurrences(markup, 'class="wc-material-use"'), 2);
  assert.equal(occurrences(markup, '>Final item 100</a>'), 1);
  assert.equal(occurrences(markup, '>Final item 101</a>'), 1);
  assert.equal(occurrences(markup, 'class="wc-use-quantity">2 шт.</span>'), 1);
  assert.equal(occurrences(markup, 'class="wc-use-quantity">1 шт.</span>'), 1);
  assert.doesNotMatch(markup, /SECRET_RECIPIENT|SECRET_CRAFTER|Передать мастеру|Можно попросить у|Вещь для/);
  assert.doesNotMatch(markup, /class="wc-use-quantity">(?:4|6|7) шт\./);
  assert.match(markup, /Количество на одну вещь/);
});

test('the toggle filters demo uses before grouping, hides demo bags and keeps needs-check kits on both sides', () => {
  const instance = panel([material(), material({targetId: 101, status: 'demo'}),
    material({itemId: 201, targetId: 102, status: 'demo'})], utilities());
  const initial = instance.renderPanel(entry('helper'));
  assert.match(initial, /data-reagent-item="201"/);
  assert.match(initial, /data-utility-id="bag-demo"/);
  instance.setShowUnverified(false);
  const filtered = instance.renderPanel(entry('helper'));
  assert.equal(occurrences(filtered, 'data-reagent-item="200"'), 1);
  assert.equal(occurrences(filtered, 'class="wc-material-use"'), 1);
  assert.doesNotMatch(filtered, /data-reagent-item="201"|Final item 101|Final item 102|bag-demo|Small Silk Pack/);
  assert.match(filtered, /data-utility-id="kit-one"/);
  assert.match(filtered, /data-utility-evidence="needs-check"/);
  const received = instance.renderPanel(entry('utility-recipient'));
  assert.match(received, /data-utility-id="kit-one"/);
  assert.doesNotMatch(received, /bag-demo|Small Silk Pack/);
  instance.setShowUnverified(true);
  const restored = instance.renderPanel(entry('helper'));
  assert.equal(occurrences(restored, 'data-reagent-item="200"'), 1);
  assert.match(restored, /data-utility-id="bag-demo"/);
});

test('adding reagent and utility sections retains the existing equipment recommendation', () => {
  const markup = panel([material()], utilities(), [gearMatch()]).renderPanel(entry('helper'));
  assert.match(markup, /data-reagent-item="200"/);
  assert.match(markup, /data-utility-id="kit-one"/);
  assert.match(markup, />Original equipment recommendation<\/a>/);
  assert.match(markup, /Gear Recipient · Chest · вместо Old vest/);
  assert.match(markup, /Useful stat gain\./);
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
    assert.equal(current.renderSlotPair(key, 'chest', '<span>Existing icon</span>'),
      baseline.renderSlotPair(key, 'chest', '<span>Existing icon</span>'));
  }
  assert.strictEqual(current.best('gear-recipient'), match);
});
