(() => {
  const toggle=document.querySelector('#reagent-demo-toggle');
  const rows=DATA.reagentHelp || [];
  function updatePreviewCounts() {
    const visible=rows.filter(r=>toggle.checked || r.evidence.status!=='demo');
    const count=new Set(visible.map(r=>r.reagent.itemId)).size;
    document.querySelector('#reagent-preview-count').textContent='Виды реагентов: '+count+' · накладки на броню'+(toggle.checked?' · пример сумок':'');
    document.querySelectorAll('[data-demo-case]').forEach(button=>{button.hidden=!toggle.checked;});
  }
  function expandHelpPanels(root=document) {
    root.querySelectorAll('[data-reagent-offers],[data-utility-received]').forEach(panel=>{panel.open=true;});
  }
  function openExample(slug,mode) {
    const index=DATA.heroes.findIndex(h=>h.character?.slug===slug);
    if (index<0) return;
    document.querySelector('#search').value='';
    document.querySelector('#owner').selectedIndex=0;
    document.querySelector('#profession').selectedIndex=0;
    location.hash='heroes';
    opened.clear();
    opened.add(index);
    render();
    const sheet=document.getElementById('armory-'+slug);
    if (!sheet) return;
    expandHelpPanels(sheet);
    const focus=sheet.querySelector(mode==='utility'?'[data-utility-received]':'[data-reagent-offers]') || sheet;
    requestAnimationFrame(()=>{
      focus.scrollIntoView({block:'start',behavior:'instant'});
      focus.querySelector('summary')?.focus({preventScroll:true});
    });
  }
  document.querySelectorAll('[data-reagent-example]').forEach(button=>{
    button.addEventListener('click',()=>openExample(button.dataset.reagentExample,button.dataset.reagentMode));
  });
  toggle.addEventListener('change',()=>{
    guildCraft.setShowUnverified(toggle.checked);
    render();
    expandHelpPanels();
    updatePreviewCounts();
  });
  document.addEventListener('click',event=>{
    const link=event.target.closest('.wc-person-link');
    if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const slug=decodeURIComponent(link.hash.slice('#gear-'.length));
    openExample(slug,link.closest('[data-utility-received]')?'offer':'utility');
  });
  updatePreviewCounts();
})();
