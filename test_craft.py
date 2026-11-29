import json
from contextlib import contextmanager
from copy import deepcopy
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
def small_catalog(senior_kits=False):
    """Isolate collector tests from catalog growth and JavaScript implementation."""
    with TemporaryDirectory() as directory:
        root = Path(directory)
        (root / 'recipes.json').write_text(json.dumps([{'id': 2570, 'profession': 'Tailoring'}]))
        help_catalog = {
            'reagents': [{'itemId': 3383, 'profession': 'Alchemy'},
                         {'itemId': 2318, 'profession': 'Leatherworking',
                          'source': {'learning': 'with-profession'}}],
            'armorKits': [{'itemId': 2304, 'profession': 'Leatherworking',
                          'source': {'learning': 'with-profession'}}],
            'bags': [{'itemId': 4245, 'profession': 'Tailoring'}]
        }
        if senior_kits:
            help_catalog['armorKits'].extend([
                {'itemId': 2313, 'profession': 'Leatherworking', 'requiredLevel': 0, 'requiredItemLevel': 0},
                {'itemId': 4265, 'profession': 'Leatherworking', 'requiredLevel': 20, 'requiredItemLevel': 15}
            ])
        (root / 'help-recipes.json').write_text(json.dumps(help_catalog))
        (root / 'recipe-outputs.json').write_text(json.dumps({
            '11': 3383, '12': 2304, '13': 4245, '14': 2570, '15': 2318, '16': 999999,
            '17': 2313, '18': 4265
        }))
        with patch.object(craft, 'ROOT', root):
            yield


class GuildCraftTests(TestCase):
    def _collect_with_item_levels(self, heroes, learned_ids, item_response, captured=None):
        captured = {} if captured is None else captured
        captured['item_requests'] = []

        def api(request):
            api_path = urlparse(request.full_url).path
            if api_path.endswith('/professions'):
                self.assertIn('/maker/', api_path)
                return {'primaries': [{'profession': {'name': 'Leatherworking'},
                                      'tiers': [{'skill_points': 300,
                                                 'known_recipes': [{'id': rid} for rid in learned_ids]}]}]}
            self.assertTrue(api_path.startswith('/data/wow/item/'))
            self.assertEqual(request.get_header('Authorization'), 'Bearer test')
            self.assertIn('namespace=static-forever-eu', request.full_url)
            captured['item_requests'].append(api_path)
            if isinstance(item_response, Exception):
                raise item_response
            return item_response

        def build(command, **kwargs):
            captured['build'] = json.loads(kwargs['input'])
            return SimpleNamespace(stdout=json.dumps(empty_bundle()))

        with small_catalog(senior_kits=True), patch.object(craft, 'access_token', return_value='test'), \
                patch.object(craft, 'request_json', side_effect=api), \
                patch.object(craft.subprocess, 'run', side_effect=build):
            craft.collect_all('eu', heroes)
        return captured

    @staticmethod
    def _item_level_heroes():
        maker = crafter('maker', 'Leatherworking')
        recipient = crafter('recipient', 'Herbalism')
        recipient['character']['gear'] = {
            'chest': {'id': 90001, 'name': 'Armor', 'requirements': {'level': {'value': 99}}},
            'leg': {'id': 90001, 'name': 'The same item ID'},
            'hand': {'id': 90002, 'name': 'Known level', 'item_level': 10},
            'foot': {'id': 90003, 'name': 'Legacy known level', 'level': {'value': 12}},
            'head': {'id': 90004, 'name': 'Not a kit slot'}
        }
        return [maker, recipient]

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

    def test_item_api_level_is_deduplicated_and_enriches_only_the_builder_copy(self):
        heroes = self._item_level_heroes()
        second = deepcopy(heroes[1])
        second.update(owner='another', name='another')
        second['character']['slug'] = 'another'
        heroes.append(second)
        original = deepcopy(heroes)
        captured = self._collect_with_item_levels(heroes, [18], {'level': 18, 'requirements': {'level': 99}})
        self.assertEqual(captured['item_requests'], ['/data/wow/item/90001'])
        for hero in captured['build']['heroes'][1:]:
            self.assertEqual(hero['character']['gear']['chest']['item_level'], 18)
            self.assertEqual(hero['character']['gear']['leg']['item_level'], 18)
            self.assertEqual(hero['character']['gear']['chest']['item_level_source'], 'static-item-api')
            self.assertEqual(hero['character']['gear']['hand']['item_level'], 10)
            self.assertEqual(hero['character']['gear']['foot']['level']['value'], 12)
            self.assertNotIn('item_level', hero['character']['gear']['head'])
        self.assertEqual(heroes, original)

    def test_item_levels_are_not_fetched_without_a_learned_usable_kit_from_another_owner(self):
        for case in ('only-medium', 'unlearned', 'same-owner', 'below-character-level'):
            with self.subTest(case=case):
                heroes = self._item_level_heroes()
                learned = [18]
                if case == 'only-medium':
                    learned = [17]
                elif case == 'unlearned':
                    learned = []
                elif case == 'same-owner':
                    heroes[1]['owner'] = heroes[0]['owner']
                else:
                    heroes[1]['character']['level'] = 19
                captured = self._collect_with_item_levels(heroes, learned, {'level': 18})
                self.assertEqual(captured['item_requests'], [])
                self.assertEqual(captured['build']['heroes'], heroes)

    def test_missing_or_malformed_item_levels_never_fall_back_to_required_character_level(self):
        for response in (craft.JournalNotFound('HTTP 404'), {}, {'requirements': {'level': 99}},
                         {'level': '18'}, {'level': True}, {'level': 0}, {'level': 18.5}):
            with self.subTest(response=response):
                heroes = self._item_level_heroes()
                captured = self._collect_with_item_levels(heroes, [18], response)
                self.assertEqual(captured['item_requests'], ['/data/wow/item/90001'])
                self.assertEqual(captured['build']['heroes'], heroes)
                self.assertNotIn('item_level', captured['build']['heroes'][1]['character']['gear']['chest'])

    def test_non_404_item_metadata_error_stops_before_node_build(self):
        captured = {}
        with self.assertRaisesRegex(RuntimeError, 'HTTP 503'):
            self._collect_with_item_levels(self._item_level_heroes(), [18], RuntimeError('HTTP 503'), captured)
        self.assertNotIn('build', captured)
