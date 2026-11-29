"""Resolve actual learned recipes for equipment, materials and utility items."""
import json
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from pathlib import Path
import subprocess
from urllib.parse import quote, unquote, urlencode
from urllib.request import Request

from dungeons.quests import JournalNotFound, access_token, request_json

ROOT = Path(__file__).resolve().parent
BUNDLE_KEYS = ('craft', 'reagentHelp', 'utilityHelp')
ARMOR_KIT_SLOTS = ('chest', 'leg', 'hand', 'foot')


def recipe_ids(profile, professions):
    if not isinstance(profile, dict) or not any(key in profile for key in ('character', 'primaries', 'secondaries')):
        raise ValueError('Неизвестный формат профиля профессий')
    result = {}
    for category in ('primaries', 'secondaries'):
        for skill in profile.get(category) or []:
            name = skill['profession']['name']
            if name not in professions:
                continue
            tiers = skill.get('tiers') or [skill]
            # Only an entry in the actual book proves knowledge. Neither the
            # skill level nor a catalog's learning rule can add recipes here.
            result.setdefault(name, set()).update(
                r['id'] for tier in tiers for r in tier.get('known_recipes') or [])
    return result


def _positive_integer(value):
    return type(value) is int and value > 0


def _has_item_level(item):
    level = item.get('level')
    return any(_positive_integer(value) for value in (
        item.get('item_level'), item.get('itemLevel'),
        level.get('value') if isinstance(level, dict) else None))


def _enrich_armor_item_levels(heroes, known, recipes, get):
    """Fetch missing item levels only when a learned senior kit can help another owner."""
    active = [(index, hero) for index, hero in enumerate(heroes)
              if hero.get('status') == 'ok' and not hero.get('stale')
              and isinstance(hero.get('owner'), str) and hero['owner'].strip()
              and (hero.get('character') or {}).get('slug')]
    available = []
    for recipe in recipes:
        if not _positive_integer(recipe.get('requiredItemLevel')) or \
                type(recipe.get('requiredLevel')) is not int or recipe['requiredLevel'] < 0:
            continue
        makers = {hero['owner'] for _, hero in active
                  if recipe['itemId'] in known.get(hero['character']['slug'], {}).get(recipe['profession'], [])
                  and any(skill.get('name') == recipe['profession']
                          for skill in (hero['character'].get('professions') or {}).get('primaries') or [])}
        if makers:
            available.append((recipe, makers))
    if not available:
        return heroes

    pending = []
    for index, hero in active:
        character = hero['character']
        level = character.get('level')
        if not _positive_integer(level) or not any(level >= recipe['requiredLevel']
                and any(owner != hero['owner'] for owner in makers) for recipe, makers in available):
            continue
        for slot in ARMOR_KIT_SLOTS:
            item = (character.get('gear') or {}).get(slot)
            if isinstance(item, dict) and _positive_integer(item.get('id')) and not _has_item_level(item):
                pending.append((index, slot, item['id']))
    if not pending:
        return heroes

    def item_level(item_id):
        try:
            details = get('/data/wow/item/' + str(item_id), 'static')
        except JournalNotFound:
            return item_id, None
        # Item API `level` is the actual item level. `requirements.level` is a
        # different restriction and must never substitute for missing metadata.
        level = details.get('level') if isinstance(details, dict) else None
        return item_id, level if _positive_integer(level) else None

    with ThreadPoolExecutor(max_workers=4) as pool:
        levels = dict(pool.map(item_level, sorted({item_id for _, _, item_id in pending})))
    if not any(level is not None for level in levels.values()):
        return heroes
    enriched = deepcopy(heroes)
    for index, slot, item_id in pending:
        if levels[item_id] is not None:
            item = enriched[index]['character']['gear'][slot]
            item['item_level'] = levels[item_id]
            item['item_level_source'] = 'static-item-api'
    return enriched


def collect_all(region, heroes):
    catalog = json.loads((ROOT / 'recipes.json').read_text())
    help_catalog = json.loads((ROOT / 'help-recipes.json').read_text())
    extra_recipes = [recipe for category in ('reagents', 'armorKits', 'bags')
                     for recipe in help_catalog.get(category, [])]
    professions = {r['profession'] for r in catalog + extra_recipes}
    supported = {r['id'] for r in catalog} | {r['itemId'] for r in extra_recipes}
    slugs = []
    for hero in heroes:
        character = hero.get('character') or {}
        skills = [skill for category in ('primaries', 'secondaries')
                  for skill in (character.get('professions') or {}).get(category) or []]
        if hero.get('status') == 'ok' and not hero.get('stale') and character.get('slug'):
            if any(skill.get('name') in professions for skill in skills):
                slugs.append(character['slug'])
    slugs = list(dict.fromkeys(slugs))
    if not slugs:
        return {key: [] for key in BUNDLE_KEYS}
    token = access_token()

    def get(path, namespace):
        query = urlencode({'namespace': f'{namespace}-forever-{region}', 'locale': 'en_GB'})
        url = f'https://{region}.api.blizzard.com{path}?{query}'
        return request_json(Request(url, headers={'Authorization': 'Bearer ' + token}))

    def learned(slug):
        try:
            profile = get('/profile/wow/character/' + quote(unquote(slug), safe='-') + '/professions', 'profile')
        except JournalNotFound:
            print(f'{slug}: список изученных рецептов недоступен (404)', flush=True)
            return slug, {}
        return slug, recipe_ids(profile, professions)

    # API recipe IDs and spell IDs are distinct. Seed with verified static API results;
    # also resolve newly encountered recipes so training another recipe takes effect.
    outputs = {int(k): v for k, v in json.loads((ROOT / 'recipe-outputs.json').read_text()).items()}

    def output(recipe_id):
        try:
            details = get('/data/wow/recipe/' + str(recipe_id), 'static')
        except JournalNotFound:
            return recipe_id, None
        return recipe_id, (details.get('crafted_item') or {}).get('id')

    with ThreadPoolExecutor(max_workers=4) as pool:
        books = dict(pool.map(learned, slugs))
        missing = {r for skills in books.values() for ids in skills.values() for r in ids} - outputs.keys()
        outputs.update(pool.map(output, sorted(missing)))
    known = {slug: {p: sorted({outputs[r] for r in ids} & supported) for p, ids in skills.items()}
             for slug, skills in books.items()}
    build_heroes = _enrich_armor_item_levels(heroes, known, help_catalog.get('armorKits', []), get)
    proc = subprocess.run(['node', str(ROOT / 'build.cjs'), '--all'], check=True, text=True, stdout=subprocess.PIPE,
                          input=json.dumps({'heroes': build_heroes, 'known': known}, ensure_ascii=False))
    bundle = json.loads(proc.stdout)
    if not isinstance(bundle, dict) or any(not isinstance(bundle.get(key), list) for key in BUNDLE_KEYS):
        raise ValueError('Неизвестный формат результатов рекомендаций крафта')
    if any(row.get('evidence', {}).get('status') == 'demo'
           for key in ('reagentHelp', 'utilityHelp') for row in bundle[key]):
        raise ValueError('Демонстрационные рекомендации запрещены в рабочей сборке')
    result = {key: bundle[key] for key in BUNDLE_KEYS}
    print(f'Крафт: доступных замен {len(result["craft"])}, '
          f'помощь с реагентами {len(result["reagentHelp"])}, '
          f'полезные предметы {len(result["utilityHelp"])}.', flush=True)
    return result


def collect(region, heroes):
    """Keep the equipment-only return value for existing callers."""
    return collect_all(region, heroes)['craft']
