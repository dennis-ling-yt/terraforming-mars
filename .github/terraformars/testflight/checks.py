from datetime import datetime, timedelta
import json
from pathlib import Path
import tempfile
import unittest
from credentials import check_profile
from stage import BUNDLE, DOMAINS, stage
from verify import entitlements


class TestFlight(unittest.TestCase):
    def test_staging(self):
        original = Path('mobile/app.json').read_bytes()
        number = str(int(json.loads(original)['expo']['ios']['buildNumber']) + 1)
        with tempfile.TemporaryDirectory() as root:
            for mode in (True, False):
                dest = Path(root) / str(mode)
                stage(Path('mobile'), dest, number, mode)
                app = json.loads((dest / 'app.json').read_text())['expo']
                self.assertEqual(app['ios']['buildNumber'], number)
                self.assertEqual(app['ios']['entitlements']['aps-environment'], 'production')
                self.assertEqual((dest / 'signing.cjs').exists(), mode)
                self.assertFalse((dest / 'cloudflare').exists())
                self.assertEqual(Path('mobile/app.json').read_bytes(), original)
            with self.assertRaises(ValueError):
                stage(Path('mobile'), Path(root) / 'bad', '1', False)

    def test_signing(self):
        app_id = '0000000000.' + BUNDLE
        rights = {'application-identifier': app_id, 'aps-environment': 'production',
                  'beta-reports-active': True, 'get-task-allow': False,
                  'com.apple.developer.associated-domains': DOMAINS}
        profile = {'UUID': '0'*36, 'TeamIdentifier': ['0000000000'],
                   'ExpirationDate': datetime.now()+timedelta(days=3), 'Entitlements': rights}
        self.assertEqual(check_profile(profile, app_id)[0], '0000000000')
        for change in [{'ProvisionedDevices': []}, {'ProvisionsAllDevices': True}, {'TeamIdentifier':['1111111111']},
                       {'ExpirationDate': datetime.now()-timedelta(days=1)},
                       {'Entitlements': dict(rights, **{'com.apple.developer.associated-domains':[]})}]:
            with self.assertRaises(ValueError):
                check_profile({**profile, **change}, app_id)
        for change in [{'get-task-allow': True}, {'aps-environment': 'development'},
                       {'beta-reports-active': False}, {'application-identifier': 'other'}]:
            with self.assertRaises(ValueError):
                entitlements({**rights, **change}, app_id)


if __name__ == '__main__':
    unittest.main()
