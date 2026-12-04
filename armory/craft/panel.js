function createGuildCraft(matches,armoryAssets,html,reagentHelp=[],utilityHelp=[]) {
  const slots = {head:'Head',neck:'Neck',shoulder:'Shoulders',back:'Back',chest:'Chest',wrist:'Wrist',hand:'Hands',waist:'Waist',leg:'Legs',foot:'Feet',weapon:'Main Hand',offhand:'Off Hand',ranged:'Ranged'};
  const chances = new Set(['Hit','Critical Strike','Parry','Block','Dodge']);
  const decimal=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
  const signed=n=>(n<0?'−':'+')+decimal.format(Math.abs(n));
  const icon=key=>{
    const url=armoryAssets.icons[key]||key;
    return url?'<img src="'+html(url)+'" alt="" loading="lazy">':'';
  };

  const received=new Map(), offered=new Map();
  for (const m of matches) {
    if (!received.has(m.h.key)) received.set(m.h.key,[]);
    received.get(m.h.key).push(m);
    for (const maker of m.makers) {
      if (!offered.has(maker.key)) offered.set(maker.key,[]);
      offered.get(maker.key).push(m);
    }
  }
  for (const orders of offered.values())
    orders.sort((a,b)=>a.h.name.localeCompare(b.h.name)||a.r.slot.localeCompare(b.r.slot));
  const materialsOffered=new Map(), utilitiesReceived=new Map(), utilitiesOffered=new Map();
  let showUnverified=true;
  for (const help of reagentHelp) {
    for (const helper of help.helpers || []) {
      if (!materialsOffered.has(helper.key)) materialsOffered.set(helper.key,[]);
      materialsOffered.get(helper.key).push(help);
    }
  }
  for (const help of utilityHelp) {
    if (help.h?.key) {
      if (!utilitiesReceived.has(help.h.key)) utilitiesReceived.set(help.h.key,[]);
      utilitiesReceived.get(help.h.key).push(help);
    }
    for (const maker of help.makers || []) {
      if (!utilitiesOffered.has(maker.key)) utilitiesOffered.set(maker.key,[]);
      utilitiesOffered.get(maker.key).push(help);
    }
  }
  const isDemo=help=>help.evidence?.status==='demo';
  const visibleMaterials=items=>(items||[]).filter(help=>showUnverified || !isDemo(help));
  // Group after filtering. One output appears once per helper, regardless of
  // the number of final recipients, alternative makers, or recommendation rows.
  function materialGroups(key) {
    const groups=new Map();
    for (const help of visibleMaterials(materialsOffered.get(key))) {
      const makers=(help.makers||[]).filter(maker=>maker.key && maker.name);
      if (!makers.length) continue;
      const id=help.reagent.itemId;
      if (!groups.has(id)) groups.set(id,{reagent:help.reagent,uses:new Map(),demo:true});
      const group=groups.get(id), useKey=(help.target.r.id??help.target.r.itemId)+':'+help.reagent.quantity;
      if (!group.uses.has(useKey)) group.uses.set(useKey,{item:help.target.r,quantity:help.reagent.quantity,makers:new Map(),demo:true});
      const use=group.uses.get(useKey);
      for (const maker of makers) {
        if (!use.makers.has(maker.key)) use.makers.set(maker.key,{person:maker,demo:true});
        const contact=use.makers.get(maker.key);
        contact.demo=contact.demo && isDemo(help);
      }
      use.demo=use.demo && isDemo(help);
      group.demo=group.demo && isDemo(help);
    }
    return [...groups.values()].map(group=>({...group,uses:[...group.uses.values()].map(use=>({...use,
      makers:[...use.makers.values()].sort((a,b)=>a.person.name.localeCompare(b.person.name)||a.person.key.localeCompare(b.person.key))
    })).sort((a,b)=>a.item.name.localeCompare(b.item.name)||a.quantity-b.quantity)}))
      .sort((a,b)=>Number(a.demo)-Number(b.demo)||a.reagent.name.localeCompare(b.reagent.name));
  }
  const verdictLabels={
    'Уверенная замена':{text:'Явно лучше',icon:'up',why:'Расчёт показывает преимущество перед надетой вещью.'},
    'Для ближних ударов':{text:'Ближний бой',icon:'sword',why:'Замена даёт преимущество при ударах в ближнем бою.'},
    'Для дальних атак':{text:'Дальний бой',icon:'bow',why:'Замена даёт преимущество при стрельбе из оружия.'},
    'Для урона заклинаниями':{text:'Заклинания',icon:'magic',why:'Замена усиливает урон от заклинаний.'},
    'Для ударов в облике кошки':{text:'В кошке',icon:'paw',why:'Преимущество проявляется в облике кошки.'},
    'Для защиты со щитом':{text:'Со щитом',icon:'shield',why:'Замена полезна, когда персонаж носит щит.'},
    'Для долгого лечения':{text:'Лечение',icon:'heal',why:'Замена полезна для продолжительного лечения.'},
    'Для стрельбы жезлом':{text:'Жезл',icon:'wand',why:'Преимущество относится к атакам жезлом.'},
    'Зависит от боя':{text:'По ситуации',icon:'approx',why:'Условия боя определяют, какая вещь окажется лучше.'},
    'Малый перевес':{text:'На грани',icon:'approx',tone:'narrow',why:'Выигрыш по одним характеристикам близок к потерям по другим.'},
    'Нужны данные':{text:'Неясно',icon:'unknown',tone:'unknown',why:'Для уверенного сравнения пока не хватает данных.'}
  };
  const shapes={
    up:'<path d="M6 1 11 6H7.3v5H4.7V6H1z"/>',
    sword:'<path d="m10.9.9-.65 3.45-5.1 4.95-1.45-1.5L8.7 2z"/><path d="m2.5 6.5 3.2 3.2M3.95 8.1 1.4 10.65" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round"/>',
    bow:'<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 3C5 .3 11.7 6.3 9.3 10.8" stroke-width="1.55"/><path d="m1.5 3 7.8 7.8" stroke-width=".85"/><path d="m2 10 8.2-8.2M7.8 1.8h2.4v2.4" stroke-width="1.3"/></g>',
    magic:'<path d="m4.5 1.2 1.15 3.1L8.8 5.5 5.65 6.7 4.5 10 3.3 6.7.2 5.5l3.1-1.2zM9.4.2l.65 1.7 1.7.65-1.7.7L9.4 5l-.7-1.75L7 2.55l1.7-.65zM9.6 7.7l.53 1.32 1.35.53-1.35.5-.53 1.35-.5-1.35-1.36-.5 1.36-.53z"/>',
    paw:'<ellipse cx="1.85" cy="5.1" rx="1.15" ry="1.6"/><ellipse cx="4.25" cy="2.75" rx="1.2" ry="1.7"/><ellipse cx="7.65" cy="2.75" rx="1.2" ry="1.7"/><ellipse cx="10.1" cy="5.1" rx="1.15" ry="1.6"/><path d="M6 5.4c1.45 0 2.03 1.4 3.05 2.55 1.45 1.7.55 3.15-1.15 2.88-.85-.12-1.23-.5-1.9-.5s-1.07.38-1.9.5c-1.75.26-2.6-1.25-1.14-2.88C3.96 6.82 4.55 5.4 6 5.4z"/>',
    shield:'<path fill-rule="evenodd" d="m6 .7 4.7 1.65v3.2c0 2.7-2.5 4.9-4.7 5.85-2.2-.95-4.7-3.15-4.7-5.85v-3.2zm0 1.65v7.3c1.75-1.05 3.2-2.55 3.2-4.3V3.4z"/>',
    heal:'<path d="M4.3 1h3.4v3.3H11v3.4H7.7V11H4.3V7.7H1V4.3h3.3z"/>',
    wand:'<path d="M1.4 10.6 7 5" stroke="currentColor" stroke-width="1.85" stroke-linecap="round"/><path d="m8.8.2.8 2.4 2.35.8-2.35.85-.8 2.3-.88-2.3-2.3-.85 2.3-.8zM3 1l.42 1.2 1.18.48-1.18.45L3 4.3l-.48-1.17-1.15-.45 1.15-.48z"/>'
  };
  function verdictFor(m) {
    return verdictLabels[m.label] || verdictLabels['Нужны данные'];
  }
  function verdictClass(v) {
    return 'wc-'+(v.tone || 'improvement');
  }
  function glyph(v) {
    if (v.icon==='approx' || v.icon==='unknown') return '<span class="wc-glyph wc-sign" aria-hidden="true">'+(v.icon==='approx'?'≈':'?')+'</span>';
    return '<svg class="wc-glyph" viewBox="0 0 12 12" aria-hidden="true" focusable="false" fill="currentColor">'+shapes[v.icon]+'</svg>';
  }
  function badge(v) {
    return '<span class="wc-badge" aria-hidden="true">'+glyph(v)+'</span>';
  }
  function verdictText(v) {
    return '<span class="wc-verdict '+verdictClass(v)+'">'+glyph(v)+' '+html(v.text)+'</span>';
  }
  function renderColorKey(heroKey) {
    return renderVerdictKey(received.get(heroKey)||[]);
  }
  function renderVerdictKey(matches) {
    const types=new Set(matches.map(verdictFor));
    if (!types.size) return '';
    const entries=Object.values(verdictLabels).filter(v=>types.has(v)).map(v=>
      '<button type="button" class="wc-key-entry '+verdictClass(v)+'" data-tip="'+html(v.text)+'">'+badge(v)+html(v.text)+'</button>'+
      '<template class="wc-tip"><div class="wc-craft-title">'+verdictText(v)+'</div><div class="wc-line">'+html(v.why)+'</div></template>');
    return '<div class="wc-color-key" role="group" aria-label="Типы замен"><span class="wc-key-label">Типы замен</span><div class="wc-key-items">'+entries.join('')+'</div></div>';
  }
  function best(key) {return received.get(key)?.[0];}
  function deltas(entries) {
    return entries.map(({value,direction,label,unit=''})=>{
      const n=direction??value;
      const number=direction ? (n>0?'↑':'↓') : signed(n)+unit;
      return '<span class="wc-number '+(n>0?'wc-up':'wc-down')+'">'+html(number)+'</span> '+html(label);
    }).join(' · ');
  }
  function itemTitle(m,link=false) {
    const name=html(m.r.name);
    const item=link ? '<a class="wc-item-name" href="'+html(m.r.recipeUrl)+'" target="_blank" rel="noopener noreferrer">'+name+'</a>' :
      '<span class="wc-item-name">'+name+'</span>';
    return '<span class="wc-craft-title">'+item+' '+verdictText(verdictFor(m))+'</span>';
  }
  function detailsMarkup(m,full) {
    const raw=m.changes.map(c=>({label:c.stat,value:c.diff,unit:chances.has(c.stat)?' п.п.':''}));
    const line=(label,value)=>'<div class="wc-line"><span class="wc-heading">'+label+'</span> '+value+'</div>';
    const title=full?'<div class="item-tip-name" data-quality="'+html(String(m.r.quality||'').toUpperCase())+'">'+html(m.r.name)+'</div>'+
      '<div class="wc-tip-label">Рекомендуемая замена · '+html(m.r.slotLabel || slots[m.r.slot])+'</div>'+verdictText(verdictFor(m))+
      '<div class="wc-tip-current"><span class="wc-tip-label">Сейчас надето</span> '+html(m.old?.name||'Пустой слот')+'</div>':'';
    return title+'<div class="wc-why">'+html(m.why)+'</div>'+
      (full && raw.length?line('На предмете ·',deltas(raw)):'')+
      (m.effects.length?line('На герое ·',deltas(m.effects)):(!full?line('На предмете ·',deltas(raw)):''))+
      (m.note?'<div class="wc-talent">'+html(m.note)+'</div>':'')+
      (m.old?.setBonus?line('При снятии ·',html(m.old.setBonus)):'')+
      (full && m.sourceText ? line('Добыча ·',html(m.sourceText)) : full ? line('Мастер ·',html(m.makers.map(h=>h.name).join(', '))) : '');
  }
  function renderSlotPair(heroKey,slot,equipped) {
    const incoming=received.get(heroKey);
    if (!incoming?.length) return equipped;
    const m=incoming.find(m=>m.r.slot===slot);
    return '<div class="wc-slot-pair">'+equipped+(m ? renderCandidate(m) : '')+'</div>';
  }
  function renderCandidate(m) {
    const verdict=verdictFor(m);
    const quality=qualityColors[String(m.r.quality||'').toUpperCase()]||'#998e77';
    const label='Рекомендуемая замена · '+m.r.name+' · '+(m.r.slotLabel||slots[m.r.slot])+' · '+verdict.text;
    const tag=m.itemUrl?'a':'button';
    const attrs=m.itemUrl?'href="'+html(m.itemUrl)+'" target="_blank" rel="noopener noreferrer"':'type="button"';
    return '<'+tag+' '+attrs+' class="wc-candidate '+verdictClass(verdict)+'" style="--quality:'+quality+'" data-tip="'+html(label)+'" aria-label="'+html(label)+'">'+
      '<span class="slot-icon">'+icon(m.r.icon)+'</span>'+badge(verdict)+'</'+tag+'>'+
      '<template class="wc-tip"><div class="wow-item wow-comparison">'+detailsMarkup(m,true)+'</div></template>';
  }
  function renderPanel(entry) {
    const key=entry.character?.slug;
    const orders=offered.get(key)||[];
    const materials=materialGroups(key);
    const useful=visibleMaterials(utilitiesOffered.get(key));
    const incoming=visibleMaterials(utilitiesReceived.get(key));
    if (!orders.length && !materials.length && !useful.length && !incoming.length) return '';
    const label=html('Кому может помочь '+entry.name);
    const items=orders.map(m=>'<li>'+icon(m.r.icon)+'<div class="wc-order">'+itemTitle(m,true)+'<p>'+html(m.h.name+' · '+slots[m.r.slot]+' · '+(m.old?'вместо '+m.old.name:'пустой слот'))+'</p>'+
      '<div class="wc-effects">'+detailsMarkup(m,false)+'</div></div></li>').join('');
    // With no optional evidence, preserve the original equipment-only markup.
    if (!materials.length && !useful.length && !incoming.length) return '<section class="wc-panel" aria-label="'+label+'"><details class="wc-extra"><summary>'+label+' <span>· '+orders.length+
      '</span></summary><ul>'+items+'</ul></details></section>';
    const sections=[];
    if (incoming.length) {
      sections.push('<details class="wc-extra" data-utility-received><summary>Полезные улучшения для '+html(entry.name)+' <span>· '+incoming.length+'</span></summary>'+
        '<p class="wc-material-note wc-help-scope">Помощь от персонажей других владельцев.</p>'+
        '<ul class="wc-materials">'+incoming.map(help=>utilityMarkup(help,'receive')).join('')+'</ul></details>');
    }
    if (materials.length || useful.length || orders.length) {
      const count=[materials.length?'реагенты: '+materials.length:'',useful.length?'полезные предметы: '+useful.length:'',orders.length?'экипировка: '+orders.length:''].filter(Boolean).join(' · ');
      sections.push('<details class="wc-extra" data-reagent-offers><summary>'+label+' <span>· '+html(count)+'</span></summary>'+
        (materials.length?'<h3 class="wc-list-heading">Помочь изготовлением реагента</h3><ul class="wc-materials wc-reagent-list">'+materials.map(materialMarkup).join('')+'</ul>'+
          '<p class="wc-material-note wc-materials-note">Количество на одну вещь; передать можно одному из мастеров в строке. Запасы неизвестны — согласуйте изготовление.</p>':'')+
        (useful.length?'<details class="wc-utility-offer-list"><summary>Полезные предметы <span>· '+useful.length+'</span></summary><ul class="wc-materials">'+useful.map(help=>utilityMarkup(help,'offer')).join('')+'</ul></details>':'')+
        (orders.length?'<h3 class="wc-list-heading">Готовая экипировка</h3><ul>'+items+'</ul>':'')+'</details>');
    }
    return '<section class="wc-panel wc-panel-with-materials" aria-label="'+label+'">'+sections.join('')+'</section>';
  }
  const professionNames={Alchemy:'Алхимия',Leatherworking:'Кожевничество',Tailoring:'Портняжное дело',Mining:'Горное дело',Engineering:'Инженерное дело',Blacksmithing:'Кузнечное дело',Enchanting:'Наложение чар',Cooking:'Кулинария'};
  const utilitySlots={chest:'Грудь',leg:'Ноги',hand:'Перчатки',foot:'Обувь'};
  const utilityStats={Stamina:'выносливости',Armor:'брони','Attack Power':'силы атаки','Spell Power':'силы заклинаний'};
  function kitChanges(changes) {
    return (changes||[]).filter(change=>change.diff!==0).map(({stat,diff})=>
      '<span class="wc-kit-delta"><span class="wc-number '+(diff>0?'wc-up':'wc-down')+'">'+html(signed(diff))+'</span> '+html(utilityStats[stat]||stat)+'</span>').join(' · ');
  }
  function kitSelection(selection) {
    if (!selection) return '';
    const trees=Object.entries(selection.trees||{}).filter(([,points])=>points>0).map(([name,points])=>name+' '+points);
    const context=[selection.className,selection.level?selection.level+' ур.':'',trees.join(' / ')].filter(Boolean).join(' · ');
    return '<div class="wc-kit-selection"><p>'+html(context)+'</p>'+
      (selection.reason?'<p>'+html(selection.reason)+'</p>':'')+
      (selection.note?'<p class="wc-material-note">'+html(selection.note)+'</p>':'')+'</div>';
  }
  function personLink(person) {
    return '<a class="wc-person-link" href="#gear-'+encodeURIComponent(person.key)+'">'+html(person.name)+'</a>';
  }
  function alternatives(people) {return people.map(personLink).join(' <span class="wc-or">или</span> ');}
  function recipeLink(recipe) {
    return '<a class="wc-item-name" href="'+html(recipe.recipeUrl)+'" target="_blank" rel="noopener noreferrer">'+html(recipe.name)+'</a>';
  }
  function materialMarkup(group) {
    const r=group.reagent, demo=group.demo;
    const demoMark='<span class="wc-use-demo">Тестовый пример</span>';
    const uses=group.uses.map(use=>{
      const makers=use.makers.map(contact=>personLink(contact.person)+(contact.demo && !use.demo?demoMark:''))
        .join(' <span class="wc-or">или</span> ');
      return '<div class="wc-material-use" role="listitem"><span class="wc-use-item">'+icon(use.item.icon)+recipeLink(use.item)+
        '<span class="wc-use-quantity">'+html(use.quantity)+' шт.</span></span>'+
        '<span class="wc-use-makers"><span class="wc-use-label">Передать:</span> '+makers+(use.demo && !demo?demoMark:'')+'</span></div>';
    }).join('');
    return '<li class="wc-material wc-reagent'+(demo?' wc-material-demo':'')+'" data-reagent-item="'+r.itemId+'" data-reagent-evidence="'+(demo?'demo':'verified')+'">'+
      '<span class="wc-material-icon">'+icon(r.icon)+'</span><div class="wc-order">'+
      '<div class="wc-material-title">'+recipeLink(r)+(demo?' '+demoMark:'')+'</div>'+
      '<div class="wc-material-uses" role="list">'+uses+'</div>'+
      '</div></li>';
  }
  function utilityMarkup(help,mode) {
    const r=help.r, demo=isDemo(help), check=help.evidence?.status==='needs-check';
    const bagOffer=help.type==='bag-offer', bag=help.type==='bag' || bagOffer;
    const people=bagOffer?'Может сшить по изученному рецепту':mode==='offer'?'Для '+personLink(help.h):'Изготовит '+alternatives(help.makers);
    let benefit='',body='',evidence='',kitSummary='';
    if (bagOffer) {
      benefit='<div class="wc-utility-benefit">'+r.capacity+' слотов</div>';
      body='<p class="wc-material-note">Пригодится вместо обычной сумки меньше '+r.capacity+' слотов.</p>';
    } else if (bag) {
      const capacities=[...new Set(help.replacements.map(replacement=>replacement.old.capacity))].sort((a,b)=>a-b);
      benefit='<div class="wc-utility-benefit">'+html(capacities.join(' / '))+' <span aria-hidden="true">→</span> '+r.capacity+' слотов</div>';
      body='<p class="wc-material-quantity">Заменить сумок: '+help.maxUsefulQuantity+' · <strong>+'+help.totalCapacityGain+' места всего</strong></p>'+
        '<p class="wc-material-note">Сумки такого же размера или больше не требуют замены.</p>';
    } else {
      benefit='<p class="wc-kit-benefit"><span>На накладке:</span> '+
        Object.entries(help.perItemEffects).map(([stat,value])=>signed(value)+' '+html(utilityStats[stat]||stat)).join(' · ')+'</p>';
      body=kitSelection(help.selection)+'<div class="wc-utility-targets" role="list">'+help.targets.map(target=>{
        let change='';
        if (target.previous) {
          change='<p class="wc-kit-previous">Вместо '+html(target.previous.name)+':</p><p class="wc-kit-changes">'+kitChanges(target.changes)+'</p>'+
            '<p class="wc-kit-status'+(target.comparison==='tradeoff'?' wc-proof-check':'')+'">'+
            (target.comparison==='tradeoff'?'Обмен характеристик — учтите потери.':'Прирост без потерь по характеристикам накладки.')+'</p>';
        } else if (target.evidence==='empty') {
          change='<p class="wc-kit-status">Постоянного улучшения нет.</p>';
        } else {
          change='<p class="wc-kit-status wc-proof-check">Проверить текущее улучшение в игре.</p>';
        }
        return '<div role="listitem"><div><span>'+html(utilitySlots[target.slot]||target.slot)+'</span> '+html(target.item.name)+'</div>'+change+
          (Number.isFinite(target.hpChange)?'<small class="wc-kit-changes">'+signed(target.hpChange)+' HP</small>':'')+'</div>';
      }).join('')+'</div>'+
        '<p class="wc-material-note">По одной накладке на вещь · максимум '+help.maxUsefulQuantity+'.</p>';
      const unreported=help.targets.some(target=>target.evidence==='not-reported' || (!target.evidence && !target.previous));
      const tradeoff=help.targets.some(target=>target.comparison==='tradeoff');
      const notices=[tradeoff?'Есть потери при замене':'',unreported?'Проверьте текущие улучшения':''].filter(Boolean);
      kitSummary='<p class="wc-kit-slots"><span>'+[...new Set(help.targets.map(target=>utilitySlots[target.slot]||target.slot))].map(html).join(' · ')+
        '</span><strong>до '+html(help.maxUsefulQuantity)+' шт.</strong></p>'+
        (!demo && notices.length?'<p class="wc-kit-notice wc-proof-check">'+html(notices.join(' · '))+'</p>':'');
      evidence='<div class="wc-material-proof">Изученный рецепт у мастера подтверждён.</div>'+
        (unreported?'<p class="wc-material-note wc-proof-check">На отмеченных вещах улучшение не указано. Применяйте накладку, только если постоянного улучшения действительно нет.</p>':'')+
        (tradeoff?'<p class="wc-material-note wc-proof-check">Замена с потерями подобрана по текущему развитию героя. Проверьте, подходит ли вам такой обмен характеристик.</p>':'');
    }
    if (demo) evidence='<div class="wc-material-proof">Тестовый пример</div><p class="wc-material-note">Исходные данные заданы для демонстрации.</p>';
    else if (bagOffer) evidence='<div class="wc-material-proof">Изученный рецепт подтверждён.</div>'+
      '<p class="wc-material-note wc-proof-check">Размеры надетых сумок неизвестны — сравните со своими.</p>';
    else if (bag) evidence=check?'<div class="wc-material-proof wc-proof-check">Проверьте текущие сумки.</div>':
      '<div class="wc-material-proof">Рецепт и размер текущих сумок подтверждены</div>';
    if (!bag) {
      body=kitSummary+(demo?'<p class="wc-kit-notice wc-proof-check">Тестовый пример</p>':'')+
        '<details class="wc-kit-details"><summary>Подробнее по вещам</summary>'+body+evidence+'</details>';
      evidence='';
    }
    return '<li class="wc-material wc-utility'+(!bag?' wc-kit':'')+(demo?' wc-material-demo':'')+'" data-utility-id="'+html(help.id)+'" data-utility-type="'+html(help.type)+'" data-utility-evidence="'+html(help.evidence.status)+'">'+
      '<span class="wc-material-icon">'+icon(r.icon)+'</span><div class="wc-order"><div class="wc-material-title">'+recipeLink(r)+' <span class="wc-material-tag">'+(bag?'Сумка':'Накладка')+'</span></div>'+
      '<p class="wc-material-person">'+people+'</p>'+benefit+body+evidence+'</div></li>';
  }
  function setShowUnverified(show) {showUnverified=Boolean(show);}
  return {best,renderPanel,renderSlotPair,renderColorKey,renderCandidate,renderVerdictKey,setShowUnverified};
}
