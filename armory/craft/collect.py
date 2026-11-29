"""Resolve actual learned recipes for equipment, materials and utility items."""
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import subprocess
from urllib.parse import quote, unquote, urlencode
from urllib.request import Request

from dungeons.quests import JournalNotFound, access_token, request_json

ROOT = Path(__file__).resolve().parent
BUNDLE_KEYS = ('craft', 'reagentHelp', 'utilityHelp')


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
    proc = subprocess.run(['node', str(ROOT / 'build.cjs'), '--all'], check=True, text=True, stdout=subprocess.PIPE,
                          input=json.dumps({'heroes': heroes, 'known': known}, ensure_ascii=False))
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
