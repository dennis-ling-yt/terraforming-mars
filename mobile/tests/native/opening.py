"""Run the opening against one selected QA destination with a direct reopen."""
import argparse
import os
from pathlib import Path
import re
import subprocess
import sys

parser = argparse.ArgumentParser()
dest = parser.add_mutually_exclusive_group(required=True)
dest.add_argument('--simulator')
dest.add_argument('--approved-device', help='Paired UDID for one authorized run')
parser.add_argument('spec', type=Path)
parser.add_argument('result', type=Path)
args = parser.parse_args()
device = args.approved_device
target = device or args.simulator
scheme = 'MarsDeviceQA' if device else 'MarsQA'
if not re.fullmatch('[0-9a-fA-F-]+', target) or not args.spec.match(scheme + '_*.xctestrun'):
    parser.error('Expected a QA test plan and a single destination ID')

app = 'com.dennisling.marstable.qa'
launch = (['xcrun', 'devicectl', 'device', 'process', 'launch', '--device', target, '--timeout', '20']
          if device else ['xcrun', 'simctl', 'launch', target])
command = ['xcodebuild', 'test-without-building', '-xctestrun', str(args.spec),
           '-destination', ('platform=iOS,id=' if device else 'platform=iOS Simulator,id=') + target,
           '-parallel-testing-enabled', 'NO', '-collect-test-diagnostics', 'never',
           '-only-testing:MarsUITests/MarsUITests/testWiFiOpening', '-resultBundlePath', str(args.result)]

# Stream activities as they happen. Never launch twice for a repeated log line.
reopened = False
with subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                      errors='replace', env={**os.environ, 'NSUnbufferedIO': 'YES'}) as process:
    for line in process.stdout:
        print(line, end='', flush=True)
        if not reopened and re.match(r'\s*t =\s*[\d.]+s\s+Mars QA ready for direct reopen\s*$', line):
            reopened = True
            result = subprocess.run([*launch, app], capture_output=True)
            if result.returncode:
                print('Direct reopen failed.', flush=True)
            else:
                print('Direct reopen completed.', flush=True)
    status = process.wait()
sys.exit(status if reopened else 1)
