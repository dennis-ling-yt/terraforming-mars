"""Install a single distribution identity in a temporary GitHub-hosted runner keychain."""
import base64
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import plistlib
import re
import secrets
import shlex
import sys
from verify import BUNDLE, DOMAINS, entitlements, require, run


def check_profile(profile, app_id):
    require('ProvisionedDevices' not in profile and not profile.get('ProvisionsAllDevices'),
            'Use an App Store distribution profile')
    require(profile['ExpirationDate'].replace(tzinfo=timezone.utc) > datetime.now(timezone.utc),
            'Renew the App Store distribution profile')
    require(re.fullmatch(r'[a-fA-F0-9-]{36}', profile['UUID']), 'Invalid profile UUID')
    require(len(profile['TeamIdentifier']) == 1, 'Unexpected team')
    team = profile['TeamIdentifier'][0]
    require(re.fullmatch('[A-Z0-9]{10}', team) and app_id == team + '.' + BUNDLE, 'Wrong team')
    rights = profile['Entitlements']
    entitlements(rights, app_id)
    links = rights.get('com.apple.developer.associated-domains', [])
    require(links == '*' or '*' in links or DOMAINS[0] in links, 'Enable associated domains')
    return team, profile['UUID']


def install(tmp):
    os.umask(0o077)
    require(os.getenv('TF_RUNNER') == 'github-hosted' and os.getenv('RUNNER_OS') == 'macOS',
            'Use a disposable GitHub-hosted Mac')
    raw = base64.b64decode(os.environ.pop('TF_PROFILE_BASE64'), validate=True)
    source = tmp / 'profile.mobileprovision'
    source.write_bytes(raw)
    profile = plistlib.loads(run('security', 'cms', '-D', '-i', source))
    app_id = json.loads(Path('mobile/cloudflare/wrangler.beta.jsonc').read_text())['vars']['MARS_APP_ID']
    team, uuid = check_profile(profile, app_id)
    target = Path.home() / 'Library/Developer/Xcode/UserData/Provisioning Profiles' / (uuid + '.mobileprovision')
    target.parent.mkdir(parents=True, exist_ok=True)
    require(not target.exists(), 'Expected a clean signing runner')
    (tmp / 'profile-path').write_text(str(target))
    target.write_bytes(raw)
    cert = tmp / 'tf.p12'
    cert.write_bytes(base64.b64decode(os.environ.pop('TF_P12_BASE64'), validate=True))
    keychain = str(tmp / 'tf.keychain-db')
    password = secrets.token_hex(32)
    previous = shlex.split(run('security', 'list-keychains', '-d', 'user').decode())
    (tmp / 'keychains.json').write_text(json.dumps(previous))
    run('security', 'create-keychain', '-p', password, keychain)
    run('security', 'set-keychain-settings', '-lut', '7200', keychain)
    run('security', 'unlock-keychain', '-p', password, keychain)
    run('security', 'import', cert, '-P', os.environ.pop('TF_P12_PASSWORD'), '-k', keychain,
        '-T', '/usr/bin/codesign', '-T', '/usr/bin/security')
    cert.unlink()
    run('security', 'set-key-partition-list', '-S', 'apple-tool:,apple:,codesign:', '-s', '-k', password, keychain)
    run('security', 'list-keychains', '-d', 'user', '-s', keychain, *previous)
    ids = run('security', 'find-identity', '-v', '-p', 'codesigning', keychain)
    require(ids.count(b'Apple Distribution:') == 1 and team.encode() in ids, 'Missing Apple Distribution identity')
    (tmp / 'export.plist').write_bytes(plistlib.dumps({
        'method': 'app-store-connect', 'destination': 'export', 'signingStyle': 'manual',
        'teamID': team, 'provisioningProfiles': {BUNDLE: uuid}, 'signingCertificate': 'Apple Distribution',
        'manageAppVersionAndBuildNumber': False, 'uploadSymbols': False,
    }))
    with open(os.environ['GITHUB_ENV'], 'a') as f:
        print('TF_TEAM=' + team, 'TF_PROFILE=' + uuid, sep='\n', file=f)


def clean(tmp):
    for name in ('tf.p12', 'profile.mobileprovision'):
        (tmp / name).unlink(missing_ok=True)
    if (tmp / 'profile-path').exists():
        target = Path((tmp / 'profile-path').read_text())
        require(target.parent == Path.home() / 'Library/Developer/Xcode/UserData/Provisioning Profiles'
                and target.suffix == '.mobileprovision', 'Unexpected profile location')
        target.unlink(missing_ok=True)
    if (tmp / 'keychains.json').exists():
        run('security', 'list-keychains', '-d', 'user', '-s', *json.loads((tmp / 'keychains.json').read_text()))
    if (tmp / 'tf.keychain-db').exists():
        run('security', 'delete-keychain', tmp / 'tf.keychain-db')


if __name__ == '__main__':
    {'install': install, 'clean': clean}[sys.argv[1]](Path(os.environ['RUNNER_TEMP']))
