(() => {
  const db = DATA.dungeonLoot;
  const byHero = new Map(DATA.heroes.filter(h => h.character).map(h => [h.character.slug,h]));
  const tabsByMember = new WeakMap();
  const slotNames = Object.fromEntries([...leftSlots,...rightSlots,...weaponSlots]);
  const fmt = number => new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(number);
  const sources = list => list.map(s => {
    const n = {'Regular enemies':'Обычные противники','Trash mobs':'Обычные противники','Various enemies':'Разные противники'}[s.name] || s.name;
    return n+(s.partyLoot?' · добыча для группы':'')+(Number.isFinite(s.pct)?' · ≈'+fmt(s.pct)+'%':' · шанс неизвестен');
  }).join(' / ');
  const qualityNames = ['POOR','COMMON','UNCOMMON','RARE','EPIC','LEGENDARY','ARTIFACT','HEIRLOOM'];
  const itemLink = id => 'https://www.wowhead.com/forever/item='+Number(id);
  function candidate(opt,gear){
    const it=db.items[opt.id];
    return guildCraft.renderCandidate({...opt,old:gear[opt.slot],sourceText:sources(opt.src),itemUrl:itemLink(opt.id),
      r:{name:it.name,icon:it.icon,quality:qualityNames[it.quality],slot:opt.slot,slotLabel:slotNames[opt.slot]}});
  }
  function gear(state) {
    const {view,hero,rec,dungeon}=state;
    if(!state.hasCatalog){view.textContent='Для этого подземелья пока нет таблицы добычи.';return;}
    if(!hero || !rec){view.innerHTML='<p class="drop-empty">Для сравнения нужен свежий снимок экипировки героя.</p>';return;}
    const c=hero.character, gear=c.gear||{};
    const recommendations=Object.values(rec.opts).flat(), worn=Object.keys(rec.owned).length;
    const portrait=c.render?.foreground?.url || c.media?.['main-raw']?.url || c.avatar?.url;
    const full=armoryAssets.heroes[portrait]||portrait, bg=armoryAssets.backgrounds[c.render?.background?.url];
    const trees=(c.specs||[]).filter(s=>s.spentPoints>0).sort((a,b)=>b.spentPoints-a.spentPoints);
    const sub=[c.class?.name,trees[0]?.name,c.level+' ур.'].filter(Boolean).join(' · ');
    function slotHtml(pair){
      const [key,label]=pair;
      const owned=rec.owned[key], opts=rec.opts[key]||[];
      const source=owned ? 'В добыче '+dungeon+' · '+sources(owned.src) : '';
      const equipped=renderSlot(gear,pair,source);
      const alternatives=opts.length?'<div class="drop-choices">'+opts.map(opt=>candidate(opt,gear)).join('')+'</div>':'';
      return '<div class="wc-slot-pair">'+equipped+alternatives+'</div>';
    }
    const cols=(side,slots)=>{
      const count=Math.max(1,...slots.map(([key])=>rec.opts[key]?.length||0));
      return '<div class="paper-'+side+'" style="--drop-count:'+Math.min(2,count)+'">'+slots.map(slotHtml).join('')+'</div>';
    };
    const wornList=Object.entries(rec.owned).map(([k,o])=>'<li><a target="_blank" rel="noopener noreferrer" href="'+itemLink(o.id)+'">'+esc(gear[k]?.name||slotNames[k])+'</a><span>'+esc(sources(o.src))+'</span></li>').join('');
    const count=Object.keys(rec.opts).length;
    view.innerHTML='<section class="armory-sheet drop-sheet"><div class="sheet-top"><div><div class="sheet-kicker">'+esc(dungeon)+'</div><h3>'+esc(hero.name)+'</h3><p>'+esc(sub)+'</p></div><div class="drop-tally"><b>'+count+'</b><span>'+(['слот с заменой','слота с заменой','слотов с заменой'][count===1?0:count>1&&count<5?1:2])+'</span></div></div>'+
      guildCraft.renderVerdictKey(recommendations)+(worn?'<div class="drop-key"><span><b>✓</b> Надето из добычи данжа · '+worn+'</span></div>':'')+
      '<div class="paper-stage"'+(bg?' style="--backdrop:url('+esc(bg)+')"':'')+'>'+cols('left',leftSlots)+'<div class="paper-figure">'+(full?'<img class="paper-hero" loading="lazy" src="'+esc(full)+'" alt="'+esc(hero.name)+'">':'')+'</div>'+cols('right',rightSlots)+cols('weapons',c.showRangedSlot||gear.ranged||rec.opts.ranged?weaponSlots:weaponSlots.slice(0,2))+'</div>'+
      (recommendations.length?'':'<p class="drop-empty">Среди предметов, которые удалось сопоставить на этом уровне, улучшений не найдено.</p>')+
      (wornList?'<details class="drop-equipped"><summary>Уже надето из добычи · '+worn+'</summary><ul>'+wornList+'</ul></details>':'')+
      '<details class="drop-method"><summary>Как посчитано</summary><p>Добыча и источники — Dungeon Guide Forever 2.0.28. Характеристики и требуемый уровень — Wowhead Forever. Если шанс известен, он указан рядом с источником. Отметка на надетой вещи означает совпадение ID с таблицей добычи.</p><p>Сравнение учитывает уровень, доступный тип брони, таланты и обе стороны обмена. Вклад Stamina в оценку зависит от изменения HP. Первые 20 очков дают по 1 HP, каждое следующее — по 15 HP до расового бонуса. При смешанном обмене выигрыш по весам должен превышать потери минимум на 25%. Потеря от 10% запаса HP переводит подходящую замену в «По ситуации». Оружие подбирается по навыкам, доступным классу на этом уровне. При смене типа сравнение предполагает сопоставимый навык. Если для двуручного оружия придётся снять ещё и предмет из второй руки, такая замена требует сравнения двух предметов сразу и в подбор не входит. Если предмет проходит сравнение по базовым характеристикам, известный дополнительный эффект может быть указан отдельно. Награды за квесты в подборе добычи не участвуют. С 1 декабря урон противников вырос на 20% в открытом мире и на 10% в данжах 50+. В данжах ниже 50 он остался прежним. Лечение от бинтов, еды и лечебных зелий, а также мана от напитков выросли на 25%. <a href="https://worldofwarcraft.blizzard.com/en-us/news/24315281/" target="_blank" rel="noopener noreferrer">Хотфикс Blizzard от 1 декабря</a></p></details></section>';
    // A normal tap or click uses the same item tooltip as Heroes. The anchor
    // also keeps the item page available through the browser's link actions.
    view.addEventListener('click',event=>{
      if(event.target.closest('a.wc-candidate') && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey)event.preventDefault();
    });
  }
  function switchPane(state,target){
    const showGear=target==='gear';
    state.quests.hidden=showGear;state.view.hidden=!showGear;
    for(const b of state.bar.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.pane===target));
    if(showGear && !state.loaded){state.loaded=true;gear(state);}
  }
  function setup(member) {
    if(tabsByMember.has(member))return tabsByMember.get(member);
    const report=member.closest('.dg-report'), dungeon=report.querySelector('h2').textContent;
    const slug=member.dataset.member, hero=byHero.get(slug)||DATA.heroes.find(h=>h.name===member.querySelector('.dg-name').textContent);
    const rec=db.dungeons[report.dataset.report]?.[hero?.character?.slug];
    const body=member.querySelector('.dg-body'),quests=document.createElement('div'),view=document.createElement('div');
    quests.className='drop-quests';
    while(body.firstChild)quests.appendChild(body.firstChild);
    const bar=document.createElement('div');bar.className='drop-tabs';bar.setAttribute('role','group');bar.setAttribute('aria-label','Разделы героя');
    const cnt=Object.keys(rec?.opts||{}).length;
    bar.innerHTML='<button type="button" data-pane="quests"><span>Квесты</span></button><button type="button" data-pane="gear"><span>Экипировка</span><small>'+cnt+'</small></button>';
    view.className='drop-view';body.append(bar,quests,view);
    const state={view,quests,bar,hero,rec,dungeon,hasCatalog:Boolean(db.dungeons[report.dataset.report]),loaded:false};
    tabsByMember.set(member,state);
    bar.addEventListener('click',e=>{const b=e.target.closest('button');if(b)switchPane(state,b.dataset.pane);});
    switchPane(state,'quests');return state;
  }
  document.querySelectorAll('.dg-member').forEach(member=>member.addEventListener('toggle',()=>{if(member.open)setup(member);}));
})();
