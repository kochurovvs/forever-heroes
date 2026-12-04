const leftSlots = [['head','Head'],['neck','Neck'],['shoulder','Shoulders'],['back','Back'],['chest','Chest'],['shirt','Shirt'],['tabard','Tabard'],['wrist','Wrist']];
const rightSlots = [['hand','Hands'],['waist','Waist'],['leg','Legs'],['foot','Feet'],['leftFinger','Ring 1'],['rightFinger','Ring 2'],['leftTrinket','Trinket 1'],['rightTrinket','Trinket 2']];
const weaponSlots = [['weapon','Main Hand'],['offhand','Off Hand'],['ranged','Ranged']];

function itemTipLine(text, className = '') {
  return text ? '<div class="' + className + '">' + esc(text) + '</div>' : '';
}

function itemTipRow(left, right) {
  return '<div class="item-tip-row"><span>' + esc(left) + '</span><span>' + esc(right) + '</span></div>';
}

function sellPrice(price) {
  if (!Number.isSafeInteger(price?.value) || price.value <= 0) return '';
  const copper = price.value;
  const coins = [['gold', Math.floor(copper / 10000)], ['silver', Math.floor(copper / 100) % 100], ['copper', copper % 100]];
  return '<div class="item-tip-price">Sell Price: ' + coins.filter(([,count]) => count).map(([metal,count]) =>
    '<span class="item-tip-coin">' + count + '<i class="coin-' + metal + '" aria-hidden="true"></i><span class="sr">' + metal + '</span></span>'
  ).join(' ') + '</div>';
}

function equippedTooltip(item, slot, source) {
  const valueText = (field, format) => field?.display_string || (Number.isFinite(field?.value) ? format(field.value) : '');
  const weapon = item.weapon;
  const damage = weapon?.damage;
  const damageText = damage?.display_string || (Number.isFinite(damage?.min_value) && Number.isFinite(damage?.max_value)
    ? damage.min_value + ' - ' + damage.max_value + ' Damage' : '');
  const speed = valueText(weapon?.attack_speed, value => 'Speed ' + (value / 1000).toFixed(2));
  const lines = [
    '<div class="item-tip-name" data-quality="' + esc(item.quality?.type) + '">' + esc(item.name) + '</div>',
    itemTipLine(valueText(item.level, n => 'Item Level ' + n)),
    itemTipLine(item.binding?.name),
    itemTipLine(item.unique_equipped),
    itemTipRow(item.inventory_type?.name || slot, item.is_subclass_hidden ? '' : item.item_subclass?.name),
    damageText || speed ? itemTipRow(damageText, speed) : '',
    itemTipLine(valueText(weapon?.dps, n => '(' + n.toFixed(1) + ' damage per second)')),
    itemTipLine(valueText(item.armor, n => n + ' Armor')),
    itemTipLine(item.verifiedShieldBlock ? item.verifiedShieldBlock + ' Block' : '')
  ];
  for (const stat of item.stats || []) {
    const name = stat.type?.name || fieldLabels.get(stat.type?.type?.replaceAll('_', ''));
    const value = Number.isFinite(stat.value) && name ? (stat.value > 0 ? '+' : '') + stat.value + ' ' + name : '';
    const rgb = stat.display?.color;
    const color = rgb && [rgb.r, rgb.g, rgb.b].every(v => Number.isInteger(v) && v >= 0 && v <= 255)
      ? 'rgb(' + [rgb.r,rgb.g,rgb.b].join(',') + ')' : (stat.is_equip_bonus ? '#1eff00' : 'inherit');
    const text = stat.display?.display_string || value;
    if (text) lines.push('<div style="color:' + color + '">' + esc(text) + '</div>');
  }
  for (const enchant of item.enchantments || []) lines.push(itemTipLine(enchant.display_string, 'item-tip-bonus'));
  for (const spell of item.spells || []) lines.push(itemTipLine(spell.description, 'item-tip-bonus'));
  const requirements = item.requirements || {};
  const footer = [
    itemTipLine(item.durability?.display_string),
    itemTipLine(requirements.playable_classes?.display_string),
    itemTipLine(valueText(requirements.level, n => 'Requires Level ' + n)),
    sellPrice(item.sell_price)
  ].join('');
  return '<template class="item-tip"><div class="wow-item">' +
    lines.join('') + itemTipLine(source, 'drop-source') + (footer ? '<div class="item-tip-footer">' + footer + '</div>' : '') + '</div></template>';
}

function renderSlot(gear, [key, label], source = '') {
  const item = gear[key];
  const filled = Boolean(item?.name);
  const color = filled ? (qualityColors[item.quality?.type] || '#ede9db') : '#998e77';
  const asset = item?.media?.content?.assets?.find(a => a.key === 'icon')?.value;
  const iconUrl = filled ? (armoryAssets.icons[asset] || asset) : armoryAssets.slots[key];
  const icon = typeof iconUrl === 'string' && /^(https:\/\/|data:image\/|assets\/)/.test(iconUrl) ? '<img src="'+esc(iconUrl)+'" alt="">' : '';
  const caption = filled ? item.name : 'Пусто';
  const marker = source ? '<i class="drop-taken" aria-hidden="true">✓</i>' : '';
  const tip = filled ? item.name : label+' · Пустой слот';
  return '<button type="button" class="paper-slot '+(source?'drop-owned ':'')+(filled?'occupied':'vacant')+'" style="--quality:'+color+'" data-tip="'+esc(tip)+'" aria-label="'+esc([label,caption,source].filter(Boolean).join(' · '))+'">'+
    '<span class="slot-icon">'+icon+marker+'</span><span class="slot-copy"><small>'+esc(label)+'</small><span>'+esc(caption)+'</span></span></button>'+
    (filled ? equippedTooltip(item, label, source) : '');
}

function details(h) {
  const profile = '<a target="_blank" rel="noopener noreferrer" href="'+esc(h.url)+'">В оружейную ↗</a>';
  const c = h.character;
  if (!c) return '<div class="empty">Профиль недоступен. '+profile+'</div>';
  const fullBody = c.render?.foreground?.url || c.media?.['main-raw']?.url;
  const photo = armoryAssets.heroes[fullBody] || fullBody || c.avatar?.url;
  const background = armoryAssets.backgrounds[c.render?.background?.url];
  const appearance = photo ? '<img class="paper-hero" src="'+esc(photo)+'" alt="'+esc(h.name)+'">' : '<span class="no-render">Изображение недоступно</span>';
  const spec = c.specs?.find(s => s.active)?.name;
  const gear = c.gear || {};
  const column = (side, slots) => '<div class="paper-'+side+'">'+slots.map(slot => guildCraft.renderSlotPair(c.slug, slot[0], renderSlot(gear, slot))).join('')+'</div>';
  const weapons = c.showRangedSlot || gear.ranged ? weaponSlots : weaponSlots.slice(0,2);
  const subtitle = [c.race?.name,c.class?.name,spec].filter(Boolean).map(esc).join(' · ');
  const stamp = time(c.lastUpdatedTimestamp?.iso8601);
  return '<section class="armory-sheet" id="armory-'+esc(c.slug)+'" aria-label="Экипировка '+esc(h.name)+'">'+
    '<div class="sheet-top"><div><div class="sheet-kicker">Экипировка</div><h3>'+esc(h.name)+'</h3><p>'+subtitle+'</p></div>'+profile+'</div>'+
    guildCraft.renderColorKey(c.slug)+'<div class="paper-stage"'+(background?' style="--backdrop:url('+esc(background)+')"':'')+'>'+
    column('left',leftSlots)+'<div class="paper-figure">'+appearance+'</div>'+column('right',rightSlots)+column('weapons',weapons)+'</div>'+
    '<div class="sheet-foot"><span>' + (guildCraft.best(c.slug) ? 'Снаружи — крафт гильдии. Наведите или нажмите на иконку, чтобы увидеть замену и мастера.' : 'Характеристики предмета — при наведении или касании.') + '</span><span>Снимок профиля · '+stamp+' МСК</span></div>'+guildCraft.renderPanel(h)+'</section>';
}
