"""Offline publication must not promote a prototype or another roster's rows."""
import copy
import unittest
from update import cached_craft_help


class CachedCraftHelpTests(unittest.TestCase):
    def setUp(self):
        self.heroes = [{'status': 'ok', 'owner': key + '-owner', 'character': {'slug': key, 'level': 20}}
                       for key in ('recipient', 'maker', 'helper')]
        identity = lambda key: {'key': key, 'name': key}
        self.data = {
            'craftHelpVersion': 1,
            'craft': [{'h': identity('recipient'), 'makers': [identity('maker')]}],
            'reagentHelp': [{'target': {'h': identity('recipient')}, 'makers': [identity('maker')],
                             'helpers': [identity('helper')], 'evidence': {'status': 'verified'}}],
            'utilityHelp': [{'h': identity('recipient'), 'makers': [identity('maker')],
                             'evidence': {'status': 'needs-check'}}]}

    @staticmethod
    def bag_offer(required_level=1):
        return {'id': 'bag-offer/4241', 'type': 'bag-offer',
                'r': {'itemId': 4241, 'requiredLevel': required_level},
                'makers': [{'key': 'maker', 'name': 'Maker'}],
                'evidence': {'status': 'needs-check',
                             'basis': 'known-recipe-and-unreported-bag-inventory'}}

    def test_real_snapshot_preserves_conditional_evidence_and_does_not_mutate(self):
        original = copy.deepcopy(self.data)
        result = cached_craft_help(self.data, self.heroes)
        self.assertEqual([len(result[k]) for k in ('craft', 'reagentHelp', 'utilityHelp')], [1, 1, 1])
        self.assertEqual(result['utilityHelp'][0]['evidence']['status'], 'needs-check')
        self.assertEqual(self.data, original)

    def test_unversioned_preview_and_demo_rows_are_never_promoted(self):
        del self.data['craftHelpVersion']
        result = cached_craft_help(self.data, self.heroes)
        self.assertEqual(result['reagentHelp'], [])
        self.assertEqual(result['utilityHelp'], [])
        self.data['craftHelpVersion'] = 1
        self.data['reagentHelp'][0]['evidence']['status'] = 'demo'
        self.data['utilityHelp'][0]['evidence']['status'] = 'demo'
        result = cached_craft_help(self.data, self.heroes)
        self.assertEqual(result['reagentHelp'], [])
        self.assertEqual(result['utilityHelp'], [])
        self.assertEqual(len(result['craft']), 1)

    def test_removed_or_stale_members_cannot_help_another_roster(self):
        self.heroes[1]['stale'] = True
        result = cached_craft_help(self.data, self.heroes)
        self.assertTrue(all(rows == [] for rows in result.values()))
        self.heroes[1]['stale'] = False
        result = cached_craft_help(self.data, self.heroes[:2])
        self.assertEqual(result['reagentHelp'], [])
        self.assertEqual(len(result['utilityHelp']), 1)

    def test_targetless_bag_offer_requires_confirmed_snapshot_evidence_and_current_makers(self):
        offer = self.bag_offer()
        self.data['utilityHelp'] = [offer]
        self.assertEqual(cached_craft_help(self.data, self.heroes)['utilityHelp'], [offer])
        offer['evidence']['basis'] = 'unverified'
        self.assertEqual(cached_craft_help(self.data, self.heroes)['utilityHelp'], [])
        offer['evidence']['basis'] = 'known-recipe-and-unreported-bag-inventory'
        self.heroes[1]['stale'] = True
        self.assertEqual(cached_craft_help(self.data, self.heroes)['utilityHelp'], [])

    def test_targetless_bag_offer_requires_an_active_eligible_character_of_another_owner(self):
        offer = self.bag_offer(required_level=20)
        self.data['utilityHelp'] = [offer]
        base_heroes = self.heroes[:2]
        self.assertEqual(cached_craft_help(self.data, base_heroes)['utilityHelp'], [offer])
        cases = {
            'only maker': [copy.deepcopy(base_heroes[1])],
            'other owner stale': copy.deepcopy(base_heroes),
            'same owner': copy.deepcopy(base_heroes),
            'under level': copy.deepcopy(base_heroes),
            'unknown owner': copy.deepcopy(base_heroes),
            'unknown level': copy.deepcopy(base_heroes),
        }
        cases['other owner stale'][0]['stale'] = True
        cases['same owner'][0]['owner'] = base_heroes[1]['owner']
        cases['under level'][0]['character']['level'] = 19
        cases['unknown owner'][0]['owner'] = ' '
        cases['unknown level'][0]['character']['level'] = None
        for label, heroes in cases.items():
            with self.subTest(label=label):
                self.assertEqual(cached_craft_help(self.data, heroes)['utilityHelp'], [])

    def test_targetless_bag_offer_requires_known_restrictions_and_positive_character_levels(self):
        for required_level in (None, -1, True, '1'):
            with self.subTest(required_level=required_level):
                self.data['utilityHelp'] = [self.bag_offer(required_level)]
                self.assertEqual(cached_craft_help(self.data, self.heroes)['utilityHelp'], [])
        self.data['utilityHelp'] = [self.bag_offer(required_level=0)]
        for level in (0, -1, None, True, '20'):
            with self.subTest(recipient_level=level):
                heroes = copy.deepcopy(self.heroes[:2])
                heroes[0]['character']['level'] = level
                self.assertEqual(cached_craft_help(self.data, heroes)['utilityHelp'], [])
        self.assertEqual(len(cached_craft_help(self.data, self.heroes[:2])['utilityHelp']), 1)

    def test_every_maker_in_a_cached_bag_offer_must_still_qualify(self):
        offer = self.bag_offer()
        offer['makers'].append({'key': 'helper', 'name': 'Helper'})
        self.data['utilityHelp'] = [offer]
        self.assertEqual(cached_craft_help(self.data, self.heroes)['utilityHelp'], [offer])
        for missing_field in ('owner', 'level'):
            with self.subTest(maker_missing=missing_field):
                heroes = copy.deepcopy(self.heroes)
                if missing_field == 'owner':
                    heroes[2]['owner'] = None
                else:
                    heroes[2]['character']['level'] = None
                self.assertEqual(cached_craft_help(self.data, heroes)['utilityHelp'], [])


if __name__ == '__main__':
    unittest.main()
