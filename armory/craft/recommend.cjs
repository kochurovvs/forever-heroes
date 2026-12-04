const catalog = require('./recipes.json');
const {classes} = require('./weights.json');
const project = require('./effects.cjs');
const armoryHero = require('./character.cjs');
const {staminaUnits} = require('./resources.cjs');

const {canWearArmor, comparableRanged, meetsProfession} = require('./equipment.cjs');
const minimumGainToLoss = 1.25;
// Catalog chances are percentage points. Armory stats and the project's scales use rating points.
const perPercent = {Hit:10, 'Critical Strike':14, Dodge:12, Parry:15, Block:5};

// Pawn screens mixed trades and breaks ties. The action profile determines the verdict.
function fallbackWeights(h) {
  const entries = Object.entries(h.talents.trees).filter(([,points])=>points>0);
  const total = entries.reduce((sum,[,points])=>sum+points,0);
  const scale = {};
  for (const [tree,points] of entries) {
    const weights = classes[h.cls]?.[tree]?.[h.level<60?'leveling':'max'];
    if (!weights) return {};
    for (const [stat,weight] of Object.entries(weights)) scale[stat]=(scale[stat]||0)+weight*points/total;
  }
  return scale;
}
function wearable(h,r) {
  if (h.level<r.level || !r.slot || !meetsProfession(h,r)) return false;
  if (r.slot==='back') return true;
  if (r.slot==='ranged') return comparableRanged(h,r);
  return canWearArmor(h,r.type);
}
function statsPair(old,r) {
  const before={...old?.stats}, after={...r.stats};
  for (const [stat, rating] of Object.entries(perPercent)) {
    if (before[stat]) before[stat]/=rating;
  }
  if (before['Spell Damage'] || after['Spell Damage'] || before['Spell Healing'] || after['Spell Healing']) {
    for (const stats of [before,after]) {
      if (stats['Spell Healing'] && stats['Spell Damage']===undefined) stats['Spell Damage']=Math.round(stats['Spell Healing']/3);
      if (stats['Spell Power']) {
        for (const key of ['Spell Damage','Spell Healing']) stats[key]=(stats[key]||0)+stats['Spell Power'];
        delete stats['Spell Power'];
      }
    }
  }
  return [before,after];
}

const spellSchools = {Mage:['Fire','Frost','Arcane'],Warlock:['Fire','Shadow'],Priest:['Holy','Shadow'],
  Druid:['Nature','Arcane'],Shaman:['Nature','Fire','Frost'],Paladin:['Holy']};
const projectedLossAxes = {
  Strength:['melee','cat'], Agility:['armor','physicalCrit','melee','ranged','cat'],
  Stamina:['hp'], Intellect:['mana','spellCrit','melee'], Spirit:['spirit'],
  Health:['hp'], Mana:['mana'], Armor:['armor'], 'Bonus Armor':['armor'],
  'Attack Power':['melee','ranged','cat'], 'Ranged Attack Power':['ranged'],
  'Critical Strike':['physicalCrit','spellCrit'], 'Spell Power':['damage','healing'],
  'Spell Damage':['damage'], 'Spell Healing':['healing'], Hit:['hit'], DPS:['weapon'],
  'Mana Regeneration per 5 sec':['mp5'], 'Health Per 5 Sec.':['hp5'],
  Dodge:['dodge'], Block:['block'], 'Shield Block':['blockValue'], Parry:['parry'], Defense:['defense']
};
const weightKey = (stat,r) => stat==='DPS' ? (r.slot==='ranged'?'Ranged DPS':'Melee DPS') : stat;
function hasUnpricedLoss(h,r,changes,scale) {
  return changes.some(change=>{
    const {stat,diff}=change, key=weightKey(stat,r);
    if (diff>=0 || (Object.hasOwn(scale,key) && Number.isFinite(scale[key]))) return false;
    // Splitting Spell Power must preserve a scale's explicit decision to give it zero value.
    if (['Spell Damage','Spell Healing'].includes(stat) &&
        Object.hasOwn(scale,'Spell Power') && scale['Spell Power']===0) return false;
    let axes=Object.hasOwn(projectedLossAxes,stat) ? projectedLossAxes[stat] : null;
    const school=/^(Fire|Frost|Arcane|Nature|Shadow|Holy) Damage$/.exec(stat)?.[1];
    if (school && Object.hasOwn(classes,h.cls))
      axes=spellSchools[h.cls]?.includes(school) ? [school] : [];
    // A missing price is safe only when this model can establish no applicable loss.
    // Use its class, resource, weapon and shield projections; do not infer a new weight.
    // School bonuses affect the class's spell schools, not a wand's base DPS here.
    // Unrecognized stats and incomplete projections remain unknown costs, not free losses.
    if (!axes) return true;
    const {values}=project(h,r,[change]);
    return axes.some(axis=>!Number.isFinite(values[axis]) || values[axis]<-1e-8);
  });
}
// Each scenario compares the direction of all its action metrics. Do not add AP, crit and mana together.
function actionProfiles(h,r) {
  const t=h.talents.trees, learned=h.talents.learned, profiles=[];
  const add=(label,axes)=>profiles.push({label,axes});
  if (!Object.keys(learned).length) return profiles;
  if (h.cls==='Hunter' && (h.gear.ranged || r.slot==='ranged'))
    add('Для дальних атак',r.slot==='ranged' ? ['ranged','physicalCrit','hit','weapon'] : ['ranged','physicalCrit','hit']);
  if (r.type==='Wand') add('Для стрельбы жезлом',['weapon','hit','wandCrit']);
  if (h.cls==='Druid' && t['Feral Combat']) add('Для ударов в облике кошки',['cat','physicalCrit','hit']);
  if (['Warrior','Rogue'].includes(h.cls) || t.Enhancement || t.Retribution)
    add('Для ближних ударов',['melee','physicalCrit','hit']);
  if (spellSchools[h.cls] && (['Mage','Priest','Warlock'].includes(h.cls) || t.Elemental || t.Balance || t.Holy))
    add('Для урона заклинаниями',[...spellSchools[h.cls],'spellCrit','hit']);
  if (t.Holy || t.Restoration || learned.Meditation)
    add('Для долгого лечения',['healing','mana','mp5','spirit','spellCrit']);
  if (h.gear.offhand?.type==='Shield' && (t.Protection || learned['Shield Specialization']))
    add('Для защиты со щитом',['hp','armor','defense','block','blockValue','parry','dodge','avoidance']);
  // Overlapping roles stay separate. Prefer the role suggested by the current investment.
  const relevance = {
    'Для долгого лечения':Math.max(t.Holy||0,t.Restoration||0,learned.Meditation ? t.Discipline||0 : 0),
    'Для ближних ударов':Math.max(t.Enhancement||0,t.Arms||0,t.Fury||0,t.Retribution||0,t.Combat||0,t.Assassination||0),
    'Для защиты со щитом':t.Protection||0, 'Для ударов в облике кошки':t['Feral Combat']||0,
    'Для урона заклинаниями':Math.max(t.Elemental||0,t.Shadow||0,t.Fire||0,t.Frost||0,t.Arcane||0,t.Destruction||0,t.Affliction||0,t.Balance||0),
    'Для стрельбы жезлом':learned['Wand Specialization']||0,
    'Для дальних атак':Math.max(t.Marksmanship||0,t['Beast Mastery']||0,t.Survival||0)
  };
  return profiles.sort((a,b)=>relevance[b.label]-relevance[a.label]);
}
function talentContext(h,r,raw) {
  const learned=h.talents.learned;
  if (r.type==='Wand' && learned['Wand Specialization'] && raw.DPS)
    return 'Wand Specialization '+learned['Wand Specialization']+' · урон жезла +'+Math.round((h.modifiers.wand-1)*100)+'% во время стрельбы.';
  if (raw.Intellect && learned['Mental Dexterity'])
    return 'Mental Dexterity '+learned['Mental Dexterity']+' · '+Math.round(h.modifiers.apFromInt*100)+'% итогового Intellect переходит в силу атаки.';
  if (raw.Spirit && learned.Meditation)
    return 'Meditation '+learned.Meditation+' · во время каста сохраняется '+Math.round(h.modifiers.meditation*100)+'% регенерации маны.';
  if (raw.Spirit && learned['Spirit Tap']) return 'Spirit Tap '+learned['Spirit Tap']+' · дополнительная отдача от Spirit зависит от убийств.';
  if (raw.Intellect && learned['Fel Vitality']) return 'Fel Vitality '+learned['Fel Vitality']+' · учтён бонус к запасу маны.';
  if (raw.Hit && learned.Precision) return 'Precision '+learned.Precision+' уже действует. Остаток до порога зависит от цели и вида атаки.';
  if ((raw.Intellect || raw['Critical Strike']) && learned['Elemental Devastation'])
    return 'Elemental Devastation '+learned['Elemental Devastation']+' · дополнительный эффект зависит от ближних ударов после крита заклинанием.';
  return '';
}
function missingContext(raw,h,r,p) {
  if (h.cls==='Hunter' && r.slot==='ranged' && raw.DPS>0 && raw.Agility<0 && p.ranged<0 && p.physicalCrit<0)
    return 'Урон самого оружия выше. Потеря Agility снижает силу дальних атак и шанс критического удара.';
  if (raw.DPS) return r.slot==='ranged' ? 'Выигрыш зависит от того, как часто герой стреляет.' :
    'Выигрыш зависит от доли ударов этим оружием в ближнем бою.';
  if (raw.Spirit && h.talents.learned.Meditation) return 'Знак зависит от длительности лечения и времени между пулами.';
  if (raw.Spirit) return 'Знак зависит от того, как часто герой останавливается для восстановления.';
  if (raw.Intellect && raw['Spell Power']) return 'Знак зависит от используемых заклинаний и от того, заканчивается ли мана.';
  return 'Итог зависит от длительности боя и доли атак или заклинаний.';
}
function compare(h,r,scale) {
  const old=h.gear[r.slot], [before,after]=statsPair(old,r);
  const changes=[];
  const weightedChanges=new Map();
  for (const stat of new Set([...Object.keys(before),...Object.keys(after)])) {
    const diff=(after[stat]||0)-(before[stat]||0);
    if (Math.abs(diff)<1e-8) continue;
    const key=weightKey(stat,r);
    let units = diff;
    if (stat === 'Stamina') units = staminaUnits(h.health, diff) ?? diff;
    if (stat === 'Health') units *= h.health.healthMultiplier;
    if (perPercent[stat]) units *= perPercent[stat];
    const value = units * (scale[key] || 0);
    // Base and bonus armor contribute to the same armor total in this model.
    const metric=stat==='Bonus Armor'?'Armor':stat==='Stamina'?'Health':stat;
    weightedChanges.set(metric,(weightedChanges.get(metric)||0)+value);
    changes.push({stat,diff});
  }
  if (!changes.some(c=>c.diff>0)) return null;
  let gain=0,loss=0;
  for (const value of weightedChanges.values()) {
    if (value>0) gain+=value;
    else loss-=value;
  }
  const direct=changes.every(c=>c.diff>0);
  if (!direct && hasUnpricedLoss(h,r,changes,scale)) return null;
  // A single action can improve even when the whole item is a poor trade.
  // Require a margin on priced stats before assigning a role or an uncertainty label.
  if (!direct && (gain<=0 || gain+1e-8<minimumGainToLoss*loss)) return null;
  // Losing an unpriced equipped effect on top of priced stats leaves the cost open-ended.
  if (loss>0 && old?.flags.length) return null;
  const score=gain-loss;
  const raw=Object.fromEntries(changes.map(c=>[c.stat,c.diff]));
  const {values:p,effects}=project(h,r,changes);
  p.avoidance=raw.Agility||0; // Direction of the Agility component of dodge; no invented percentage.
  p.wandCrit=raw['Critical Strike']||0;
  const positive=v=>Number.isFinite(v) && v>1e-8;
  const contexts=actionProfiles(h,r);
  const good=contexts.find(role=>{
    const values=role.axes.map(k=>p[k]);
    return values.every(v=>Number.isFinite(v) && v>=0) && role.axes.some(k=>k!=='hit' && positive(p[k]));
  });
  const useful=positive(p.hp) || positive(p.armor) || positive(p.mana) || positive(p.mp5) ||
    positive(p.hp5) || positive(p.spirit) || positive(p.weapon) ||
    contexts.some(role=>role.axes.some(k=>k!=='hit' && positive(p[k]))) ||
    (!contexts.length && (positive(p.melee) || positive(p.damage) || positive(p.healing) || positive(p.physicalCrit)));
  const warnings=[...(old?.flags||[])];
  if (raw['Attack Power Vs Beasts']) warnings.push('нужно знать, какая часть боёв проходит против зверей');
  if (raw.Hit && !(direct && useful)) warnings.push('нужны уровень цели и остаток до порога меткости для этой атаки');
  if (raw.Parry && p.parry===null) warnings.push('нет исходного шанса парирования');
  if ([old,r].some(item=>item?.stats['Spell Healing'] && item.stats['Spell Damage']===undefined))
    warnings.push('бонус к урону от лечения оценён как треть, точное значение отсутствует');
  if ((p.hp===null && raw.Stamina) || (p.mana===null && raw.Intellect))
    warnings.push('в оружейной не хватает исходных характеристик для расчёта ресурсов');
  if (!direct && !Object.keys(h.talents.learned).length) warnings.push('в оружейной отсутствуют изученные таланты');
  const candidateSchool=['PHYSICAL','HOLY','FIRE','NATURE','FROST','SHADOW','ARCANE'][r.damage?.school];
  const differentSchool=old && r.type==='Wand' && candidateSchool!==old.school;
  if (differentSchool) warnings.push('нужно знать сопротивление цели школам двух жезлов');
  if (!useful && !(raw.Hit>0 || score>0)) return null;
  const notes=[talentContext(h,r,raw)];
  if (r.setName) notes.push('Комплект '+r.setName+'. В сравнении учтены характеристики вещи. Новый бонус за несколько частей оценивается отдельно в игре.');

  if (r.slot==='ranged' && old && old.type!==r.type)
    notes.push('Сравнение предполагает сопоставимый навык стрельбы из обоих видов оружия.');
  const meleeSwap = ['weapon','offhand'].includes(r.slot) && r.stats.DPS > 0 && old?.stats.DPS > 0 &&
    (r.type !== old.type || (r.inventory === 'Two-Hand') !== (old.inventory === 'Two-Hand'));
  if (meleeSwap) notes.push('Сравнение предполагает освоенный тип оружия и сопоставимый навык. Учитывайте требования ваших способностей к оружию.');
  const hpCost = p.hp < 0 && Number.isFinite(h.health.maximum) && h.health.maximum > 0 ? -p.hp / h.health.maximum : 0;
  if (hpCost > 0) {
    const percent = hpCost < 0.10 && hpCost >= 0.0995 ? 'менее 10' :
      (100*hpCost).toLocaleString('ru-RU',{maximumFractionDigits:1});
    notes.push('Потеря '+percent+'% от запаса HP в оружейной.');
  }
  if (h.cls==='Shaman' && h.talents.trees.Enhancement && ['weapon','offhand'].includes(r.slot) &&
      (raw.DPS || p.melee)) notes.push('При активном Windfury Totem дополнительный удар получает бонус к силе атаки. Его вклад зависит от времени действия тотема.');
  const note=notes.filter(Boolean).join(' ');
  let kind,label,why;
  if (warnings.length) {
    kind='unknown';label='Нужны данные';why=warnings.join(' · ').replace(/^./,c=>c.toUpperCase())+'.';
  } else if (direct && useful) {
    kind='direct';label='Уверенная замена';why='Есть полезный прирост, потерь по сравниваемым характеристикам нет.';
  } else if (good) {
    kind='role';label=good.label;
    why=({ 'Для ближних ударов':'Сравнены сила атаки, крит и меткость вблизи.',
      'Для дальних атак':'Сравнены сила дальних атак, крит, меткость и урон оружия.',
      'Для стрельбы жезлом':'Сравнение для непрерывной стрельбы при равном сопротивлении цели.',
      'Для ударов в облике кошки':'Сравнены сила атаки кошки, крит и меткость.',
      'Для урона заклинаниями':'Сравнены бонусы урона по школам класса, крит и меткость.',
      'Для долгого лечения':'Сравнены сила лечения, крит, запас маны и восстановление.',
      'Для защиты со щитом':'Сравнены здоровье, броня, защита и блок с текущим щитом.' })[label];
  } else {
    if (score<=0) return null;
    const gross=gain+loss;
    const narrow=gross>0 && score/gross<=0.15;
    kind='marginal';label=narrow?'Малый перевес':'Зависит от боя';
    why=(narrow?'По весам веток выигрыш близок к потерям. ':'Ориентир по весам веток. ')+missingContext(raw,h,r,p);
  }
  if (meleeSwap && old.type!=='Fishing Pole' && (score>0 || good) && ['direct','role'].includes(kind)) {
    kind='marginal'; label='Зависит от боя';
  }
  // A role-specific improvement can still cost a large part of the player's health pool.
  if (hpCost >= 0.10 && (kind === 'role' || kind === 'marginal')) {
    if (kind === 'role') why = label + '. ' + why;
    kind='marginal';
    label='Зависит от боя';
  }
  const rankedRole = kind === 'marginal' ? undefined : good;
  return {old,changes,effects,score,kind,label,why,note,scope:rankedRole?.label,
    roleOrder:rankedRole ? contexts.indexOf(rankedRole) : Infinity,
    actionValues:rankedRole ? rankedRole.axes.map(key=>p[key]) : []};
}
function chooseForSlot(options) {
  const priority={direct:3,role:2,marginal:1,unknown:0};
  const ordered=options.sort((a,b)=>priority[b.kind]-priority[a.kind] || a.roleOrder-b.roleOrder ||
    b.score-a.score || b.r.ilvl-a.r.ilvl || a.r.id-b.r.id);
  // Discard a weaker choice for the same action before using generic stat weights.
  return ordered.find(candidate=>!ordered.some(other=>
    candidate.kind==='role' && other.kind==='role' && candidate.scope===other.scope &&
    other.actionValues.every((value,i)=>value>=candidate.actionValues[i]) &&
    other.actionValues.some((value,i)=>value>candidate.actionValues[i])));

}
function recommend(entries,known) {
  const heroes=entries.map(armoryHero).filter(Boolean);
  const options=new Map();
  for (const h of heroes) {
    const scale=fallbackWeights(h);
    for (const r of catalog) {
      if (!['BoE','unbound'].includes(r.bind) || !wearable(h,r)) continue;
      const old=h.gear[r.slot];
      if (old?.id===r.id) continue;
      const makers=heroes.filter(p=>p.owner!==h.owner && known[p.key]?.[r.profession]?.includes(r.id));
      if (!makers.length) continue;
      const comparison=compare(h,r,scale);
      if (!comparison) continue;
      const key=h.key+'/'+r.slot;
      if (!options.has(key)) options.set(key,[]);
      options.get(key).push({id:h.key+'/'+r.id,h,r,makers,...comparison});
    }
  }
  return [...options.values()].map(chooseForSlot);
}

module.exports = recommend;
module.exports.compare = compare;
module.exports.comparableRanged = comparableRanged;
module.exports.fallbackWeights = fallbackWeights;
