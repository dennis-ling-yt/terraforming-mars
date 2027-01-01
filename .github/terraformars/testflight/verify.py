"""Inspect the exact app being sent to TestFlight. Never print certificate or profile data."""
from pathlib import Path
import json
import os
import plistlib
import subprocess
import sys
from stage import BUNDLE, DOMAINS, ORIGIN, require


def run(*args):
    result = subprocess.run(args, capture_output=True)
    require(result.returncode == 0, str(args[0]) + ' failed')
    return result.stdout


def entitlements(values, app_id):
    require(values['application-identifier'] == app_id, 'Wrong signing team or app')
    require(values.get('get-task-allow') is False, 'Debugging must be disabled')
    require(values.get('aps-environment') == 'production', 'Missing production push entitlement')
    require(values.get('beta-reports-active') is True, 'Not a TestFlight distribution identity')


def verify(app, build, version):
    info = plistlib.loads((app / 'Info.plist').read_bytes())
    require(info['CFBundleIdentifier'] == BUNDLE and info['CFBundleDisplayName'] == 'Terraformars',
            'Wrong bundle')
    require(info['CFBundleShortVersionString'] == version and info['CFBundleVersion'] == build,
            'Unexpected version or build')
    require(info['DTPlatformName'] == 'iphoneos' and info['ITSAppUsesNonExemptEncryption'] is False,
            'Check platform and compliance')
    require(plistlib.loads((app / 'Expo.plist').read_bytes())['EXUpdatesEnabled'] is False,
            'This channel must launch the embedded bundle')
    js = (app / 'main.jsbundle').read_bytes()
    require(ORIGIN.encode() in js and b'mars.table.beta.session.v1.' in js and b'Offline QA' not in js,
            'Unexpected service or QA bundle')
    require((app / 'Terraformars').stat().st_size > 0, 'Missing executable')
    return js


def inspect(mode):
    tmp = Path(os.environ['RUNNER_TEMP'])
    version = json.loads((tmp / 'tf-mobile/app.json').read_text())['expo']['version']
    build = os.environ['TF_BUILD']
    archive = tmp / 'Terraformars.xcarchive/Products/Applications/Terraformars.app'
    js = verify(archive, build, version)
    if mode == 'ipa':
        ipa = tmp / 'export/Terraformars.ipa'
        unpacked = tmp / 'inspect-ipa'
        require(not unpacked.exists(), 'Use a clean runner')
        run('ditto', '-x', '-k', ipa, unpacked)
        app = unpacked / 'Payload/Terraformars.app'
        require(js == verify(app, build, version), 'Exported client differs from archive')
        run('codesign', '--verify', '--deep', '--strict', app)
        signed = plistlib.loads(run('codesign', '-d', '--entitlements', '-', '--xml', app))
        entitlements(signed, os.environ['TF_TEAM'] + '.' + BUNDLE)
        require(signed['com.apple.developer.associated-domains'] == DOMAINS, 'Missing universal links')
        profile = plistlib.loads(run('security', 'cms', '-D', '-i', app / 'embedded.mobileprovision'))
        require(profile['UUID'] == os.environ['TF_PROFILE'], 'Wrong distribution profile')
    print(f'Verified Terraformars {version} ({build}) {mode}')


if __name__ == '__main__':
    require(sys.argv[1] in ('archive', 'ipa'), 'Unexpected mode')
    inspect(sys.argv[1])
