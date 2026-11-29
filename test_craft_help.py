"""Offline publication must not promote a prototype or another roster's rows."""
import copy
import unittest
from update import cached_craft_help


class CachedCraftHelpTests(unittest.TestCase):
    def setUp(self):
        self.heroes = [{'status': 'ok', 'character': {'slug': key}} for key in ('recipient', 'maker', 'helper')]
        identity = lambda key: {'key': key, 'name': key}
        self.data = {
            'craftHelpVersion': 1,
            'craft': [{'h': identity('recipient'), 'makers': [identity('maker')]}],
            'reagentHelp': [{'target': {'h': identity('recipient')}, 'makers': [identity('maker')],
                             'helpers': [identity('helper')], 'evidence': {'status': 'verified'}}],
            'utilityHelp': [{'h': identity('recipient'), 'makers': [identity('maker')],
                             'evidence': {'status': 'needs-check'}}]}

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


if __name__ == '__main__':
    unittest.main()
