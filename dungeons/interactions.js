const mapDialog = document.querySelector('#map-dialog');
let lastMapTrigger;
function displayMap(link) {
  const {zone, x, y, place, who, quest} = link.dataset;
  const zoneMap = armoryAssets.maps[link.dataset.map];
  if (!zoneMap || !mapDialog.showModal) return false;
  lastMapTrigger = link;
  mapDialog.querySelector('h2').textContent = who;
  mapDialog.querySelector('.map-heading small').textContent = quest;
  const art = mapDialog.querySelector('img');
  art.src = zoneMap;
  art.alt = 'Карта '+zone+' с отметкой в точке '+x+', '+y;
  const marker = mapDialog.querySelector('.map-marker');
  marker.style.left = x+'%';
  marker.style.top = y+'%';
  mapDialog.querySelector('.map-caption b').textContent = zone+' · '+x+', '+y;
  mapDialog.querySelector('.map-caption span').textContent = place;
  mapDialog.querySelector('.map-atlas').href = link.href;
  if (!mapDialog.open) mapDialog.showModal();
  return true;
}
document.addEventListener('click', event => {
  const link = event.target.closest('.map-point');
  if (link && !event.metaKey && !event.ctrlKey && !event.shiftKey && displayMap(link)) event.preventDefault();
  if (event.target.closest('.metric-help')) event.preventDefault();
});
mapDialog.querySelector('.map-close').addEventListener('click', () => mapDialog.close());
mapDialog.addEventListener('click', event => {
  if (event.target !== mapDialog) return;
  const r = mapDialog.getBoundingClientRect();
  if (event.clientX<r.left || event.clientX>r.right || event.clientY<r.top || event.clientY>r.bottom) mapDialog.close();
});
mapDialog.addEventListener('close', () => lastMapTrigger?.focus({preventScroll:true}));
function selectExample() {
  if (!location.hash.startsWith('#gear-')) return;
  let slug;
  try { slug = decodeURIComponent(location.hash.slice(6)); } catch (_) { return; }
  if (!slug) return;
  const index = DATA.heroes.findIndex(h => h.character?.slug === slug);
  if (index < 0) return;
  // A helper link must still reach a hero hidden by a search or profession filter.
  document.querySelector('#search').value = '';
  document.querySelector('#owner').selectedIndex = 0;
  document.querySelector('#profession').selectedIndex = 0;
  opened.add(index);
  render();
  requestAnimationFrame(() => matrix.querySelector('[data-hero="'+index+'"]')?.closest('tr').scrollIntoView({block:'start'}));
}
selectExample();
window.addEventListener('hashchange',selectExample);

function watchDungeonUpdates() {
  if (!DATA.snapshotUrl || !['http:', 'https:'].includes(location.protocol)) return;
  const url = new URL(location.href);
  const fromUpdate = url.searchParams.has('rosterSnapshot');
  if (fromUpdate) {
    const selected = document.getElementById(url.searchParams.get('dungeon'));
    if (selected?.matches('.dg-radio')) selected.checked = true;
    url.searchParams.delete('dungeon');
    url.searchParams.delete('rosterSnapshot');
    history.replaceState(history.state, '', url);
  }

  let checking = false;
  const viewingDungeons = () => !document.hidden && location.hash === '#dungeons';
  async function check() {
    if (checking || !viewingDungeons()) return;
    checking = true;
    try {
      const versionUrl = new URL(DATA.snapshotUrl, location.href);
      versionUrl.searchParams.set('minute', String(Math.floor(Date.now() / 60000)));
      const response = await fetch(versionUrl, {cache: 'no-store'});
      if (!response.ok) return;
      const {fetchedAt} = await response.json();
      if (!(Date.parse(fetchedAt) > Date.parse(DATA.fetchedAt)) || !viewingDungeons()) return;
      const next = new URL(location.href);
      next.searchParams.set('rosterSnapshot', fetchedAt);
      const selected = document.querySelector('.dg-radio:checked');
      if (selected) next.searchParams.set('dungeon', selected.id);
      location.replace(next);
    } catch {
      // Keep the last published page available if the network is offline.
    } finally {
      checking = false;
    }
  }
  document.addEventListener('visibilitychange', check);
  window.addEventListener('hashchange', check);
  window.setInterval(check, 60000);
  if (!fromUpdate) check();
}
watchDungeonUpdates();

document.addEventListener('click', event => {
  const link = event.target.closest('.wc-person-link');
  if (link && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && link.hash === location.hash) {
    event.preventDefault();
    selectExample();
  }
});
