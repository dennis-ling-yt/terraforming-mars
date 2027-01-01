"""Prepare an isolated Expo project. The checked-in OTA identity never changes."""
from pathlib import Path
import json
import os
import re
import shutil
import sys

BUNDLE = 'com.dennisling.marstable'
ORIGIN = 'https://mars-table-beta.dennislingyt.workers.dev'
DOMAINS = ['applinks:' + ORIGIN.split('//')[1]]


def require(ok, message):
    if not ok:
        raise ValueError(message)


def stage(src, dest, number, signed):
    require(re.fullmatch(r'[1-9][0-9]{0,3}', number), 'Invalid build number')
    app = json.loads((src / 'app.json').read_text())
    expo = app['expo']
    ios = expo['ios']
    require(expo['name'] == 'Terraformars' and ios['bundleIdentifier'] == BUNDLE, 'Unexpected app')
    require(ios['config']['usesNonExemptEncryption'] is False, 'Review export compliance')
    require(int(number) > int(ios['buildNumber']), 'Build number must advance')
    require(re.fullmatch(r'\d+\.\d+\.\d+', expo['version']), 'Check marketing version')
    dest.mkdir(mode=0o700)
    for name in ('app.config.js', 'index.ts', 'icon.png', 'package.json', 'package-lock.json', 'tsconfig.json'):
        shutil.copyfile(src / name, dest / name)
    shutil.copytree(src / 'src', dest / 'src')
    ios['buildNumber'] = number
    ios.setdefault('entitlements', {})['aps-environment'] = 'production'
    if signed:
        # Apply manual signing to the application target only, never to Pod targets.
        plugin = Path(__file__).with_name('signing.cjs')
        shutil.copyfile(plugin, dest / plugin.name)
        expo['plugins'].append('./signing.cjs')
    (dest / 'app.json').write_text(json.dumps(app, indent=2))


if __name__ == '__main__':
    require(sys.argv[1] in ('unsigned', 'signed'), 'Unknown build mode')
    stage(Path('mobile'), Path(os.environ['RUNNER_TEMP']) / 'tf-mobile',
          os.environ['TF_BUILD'], sys.argv[1] == 'signed')
