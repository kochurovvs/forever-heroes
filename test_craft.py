import json
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch
from urllib.parse import unquote, urlparse

from armory.craft import collect as craft


def crafter(slug, profession, **flags):
    return {'owner': slug, 'name': slug, 'status': 'ok', 'character': {
        'slug': slug, 'level': 20, 'class': {'name': 'Mage'},
        'professions': {'primaries': [{'name': profession, 'tiers': [{'skillPoints': 300}]}]}}, **flags}


def empty_bundle():
    return {'craft': [], 'reagentHelp': [], 'utilityHelp': []}


@contextmanager
def small_catalog():
    """Isolate collector tests from catalog growth and JavaScript implementation."""
    with TemporaryDirectory() as directory:
        root = Path(directory)
        (root / 'recipes.json').write_text(json.dumps([{'id': 2570, 'profession': 'Tailoring'}]))
        (root / 'help-recipes.json').write_text(json.dumps({
            'reagents': [{'itemId': 3383, 'profession': 'Alchemy'},
                         {'itemId': 2318, 'profession': 'Leatherworking',
                          'source': {'learning': 'with-profession'}}],
            'armorKits': [{'itemId': 2304, 'profession': 'Leatherworking',
                          'source': {'learning': 'with-profession'}}],
            'bags': [{'itemId': 4245, 'profession': 'Tailoring'}]
        }))
        (root / 'recipe-outputs.json').write_text(json.dumps({
            '11': 3383, '12': 2304, '13': 4245, '14': 2570, '15': 2318, '16': 999999
        }))
        with patch.object(craft, 'ROOT', root):
            yield


class GuildCraftTests(TestCase):
    def test_recipe_id_is_resolved_to_output_for_the_current_maker_only(self):
        def hero(slug, maker=False):
            skills = [{'name': 'Tailoring'}] if maker else []
            return {'owner': slug, 'name': slug, 'status': 'ok', 'character': {
                'slug': slug, 'level': 20, 'class': {'name': 'Mage'}, 'professions': {'primaries': skills}}}

        # A new Blizzard recipe ID for the existing Linen Cloak item.
        rid = 987654321
        def api(req):
            if '/professions?' in req.full_url:
                return {'primaries': [{'profession': {'name': 'Tailoring'},
                                       'tiers': [{'known_recipes': [{'id': rid}]}]}]}
            self.assertIn('/recipe/' + str(rid) + '?', req.full_url)
            return {'crafted_item': {'id': 2570}}

        with patch.object(craft, 'access_token', return_value='test'), patch.object(craft, 'request_json', api):
            rows = craft.collect('eu', [hero('мастер', True), hero('recipient')])
            self.assertEqual([(m['r']['id'], m['h']['key'], [v['key'] for v in m['makers']]) for m in rows],
                             [(2570, 'recipient', ['мастер'])])
            self.assertNotIn(str(rid), json.dumps(rows))
            self.assertEqual(craft.collect('eu', [hero('alone')]), [])

    def test_inaccessible_book_confers_no_recipes(self):
        profile = {'primaries': [{'profession': {'name': 'Leatherworking'}, 'tiers': [{'skill_points': 300}]}]}
        self.assertEqual(craft.recipe_ids(profile, {'Leatherworking'}), {'Leatherworking': set()})

    def test_extra_professions_are_queried_and_only_learned_supported_outputs_reach_all_builder(self):
        heroes = [crafter('alchemist', 'Alchemy'), crafter('leatherworker', 'Leatherworking'),
                  crafter('tailor', 'Tailoring'), crafter('herbalist', 'Herbalism')]
        learned_id = 987654321
        books = {
            'alchemist': {'primaries': [{'profession': {'name': 'Alchemy'},
                                        'tiers': [{'known_recipes': [{'id': learned_id}, {'id': 16}]}]}]},
            # A maximum profession level and an automatic catalog rule do not
            # grant either the kit or the material without an actual book entry.
            'leatherworker': {'primaries': [{'profession': {'name': 'Leatherworking'},
                                            'tiers': [{'skill_points': 300}]}]},
            'tailor': {'primaries': [{'profession': {'name': 'Tailoring'},
                                     'tiers': [{'known_recipes': [{'id': 13}]}]}]}
        }
        queried_books, queried_outputs, captured = [], [], {}

        def api(request):
            api_path = urlparse(request.full_url).path
            if api_path.endswith('/professions'):
                slug = unquote(api_path.split('/')[-2])
                queried_books.append(slug)
                return books[slug]
            queried_outputs.append(int(api_path.split('/')[-1]))
            return {'crafted_item': {'id': 3383}}

        def build(command, **kwargs):
            self.assertEqual(command[-1], '--all')
            self.assertTrue(kwargs['check'])
            captured.update(json.loads(kwargs['input']))
            return SimpleNamespace(stdout=json.dumps(empty_bundle()))

        with small_catalog(), patch.object(craft, 'access_token', return_value='test'), \
                patch.object(craft, 'request_json', side_effect=api), \
                patch.object(craft.subprocess, 'run', side_effect=build):
            result = craft.collect_all('eu', heroes)
        self.assertEqual(result, empty_bundle())
        self.assertEqual(sorted(queried_books), ['alchemist', 'leatherworker', 'tailor'])
        self.assertEqual(queried_outputs, [learned_id])
        self.assertEqual(captured['known'], {
            'alchemist': {'Alchemy': [3383]}, 'leatherworker': {'Leatherworking': []},
            'tailor': {'Tailoring': [4245]}})
        self.assertEqual(set(captured), {'heroes', 'known'})
        self.assertNotIn(str(learned_id), json.dumps(captured['known']))
        self.assertNotIn('demo', json.dumps(captured))

    def test_real_known_armor_kit_and_material_outputs_are_retained(self):
        captured = {}
        profile = {'primaries': [{'profession': {'name': 'Leatherworking'},
                                  'tiers': [{'known_recipes': [{'id': 12}, {'id': 15}]}]}]}

        def build(command, **kwargs):
            captured.update(json.loads(kwargs['input']))
            return SimpleNamespace(stdout=json.dumps(empty_bundle()))

        with small_catalog(), patch.object(craft, 'access_token', return_value='test'), \
                patch.object(craft, 'request_json', return_value=profile) as api, \
                patch.object(craft.subprocess, 'run', side_effect=build):
            craft.collect_all('eu', [crafter('leatherworker', 'Leatherworking')])
        self.assertEqual(api.call_count, 1, 'verified seed mappings require no recipe lookup')
        self.assertEqual(captured['known'], {'leatherworker': {'Leatherworking': [2304, 2318]}})

    def test_book_or_recipe_404_confers_no_fallback_knowledge(self):
        for missing_resource in ('book', 'recipe'):
            with self.subTest(missing_resource=missing_resource):
                captured = {}

                def api(request):
                    if missing_resource == 'book' or '/data/wow/recipe/' in request.full_url:
                        raise craft.JournalNotFound('HTTP 404')
                    return {'primaries': [{'profession': {'name': 'Alchemy'},
                                          'tiers': [{'known_recipes': [{'id': 987654321}]}]}]}

                def build(command, **kwargs):
                    captured.update(json.loads(kwargs['input']))
                    return SimpleNamespace(stdout=json.dumps(empty_bundle()))

                with small_catalog(), patch.object(craft, 'access_token', return_value='test'), \
                        patch.object(craft, 'request_json', side_effect=api), \
                        patch.object(craft.subprocess, 'run', side_effect=build):
                    self.assertEqual(craft.collect_all('eu', [crafter('alchemist', 'Alchemy')]), empty_bundle())
                expected = {} if missing_resource == 'book' else {'Alchemy': []}
                self.assertEqual(captured['known'], {'alchemist': expected})

    def test_non_404_api_error_stops_before_building(self):
        with small_catalog(), patch.object(craft, 'access_token', return_value='test'), \
                patch.object(craft, 'request_json', side_effect=RuntimeError('HTTP 503')), \
                patch.object(craft.subprocess, 'run') as build:
            with self.assertRaisesRegex(RuntimeError, 'HTTP 503'):
                craft.collect_all('eu', [crafter('alchemist', 'Alchemy')])
            build.assert_not_called()

    def test_no_active_supported_crafter_returns_all_empty_lists_without_token_or_builder(self):
        heroes = [crafter('stale', 'Alchemy', stale=True), crafter('missing', 'Tailoring', status='HTTP Error 404'),
                  crafter('herbalist', 'Herbalism')]
        with small_catalog(), patch.object(craft, 'access_token') as token, \
                patch.object(craft.subprocess, 'run') as build:
            self.assertEqual(craft.collect_all('eu', heroes), empty_bundle())
            token.assert_not_called()
            build.assert_not_called()

    def test_production_collector_rejects_demo_output_or_legacy_build_shape(self):
        demonstration = empty_bundle()
        demonstration['utilityHelp'] = [{'evidence': {'status': 'demo'}}]
        for invalid in (demonstration, []):
            with self.subTest(invalid=invalid), small_catalog(), \
                    patch.object(craft, 'access_token', return_value='test'), \
                    patch.object(craft, 'request_json', return_value={'primaries': []}), \
                    patch.object(craft.subprocess, 'run', return_value=SimpleNamespace(stdout=json.dumps(invalid))):
                with self.assertRaises(ValueError):
                    craft.collect_all('eu', [crafter('alchemist', 'Alchemy')])

    def test_recipe_ids_merge_actual_primary_and_secondary_books_without_inference(self):
        profile = {
            'primaries': [{'profession': {'name': 'Tailoring'}, 'known_recipes': [{'id': 13}]}],
            'secondaries': [{'profession': {'name': 'Cooking'}, 'tiers': [
                {'known_recipes': [{'id': 90}]}, {'known_recipes': [{'id': 91}]}]},
                {'profession': {'name': 'First Aid'}, 'skill_points': 300}]
        }
        self.assertEqual(craft.recipe_ids(profile, {'Tailoring', 'Cooking', 'First Aid'}),
                         {'Tailoring': {13}, 'Cooking': {90, 91}, 'First Aid': set()})

    def test_compatibility_wrapper_returns_only_equipment_recommendations(self):
        bundle = {'craft': [{'r': {'id': 2570}}], 'reagentHelp': [{'id': 'material'}], 'utilityHelp': [{'id': 'kit'}]}
        with patch.object(craft, 'collect_all', return_value=bundle) as collect_all:
            self.assertIs(craft.collect('eu', []), bundle['craft'])
            collect_all.assert_called_once_with('eu', [])
