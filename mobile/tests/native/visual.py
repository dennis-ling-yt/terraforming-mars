"""Compare only named QA attachments, excluding the changing iOS status bar."""
import argparse
import json
from pathlib import Path
import subprocess
import tempfile

from PIL import Image, ImageChops

SCREENS = {
    'Host': ['Invitation sent', 'Restored Asteroid payment', 'Confirm removal',
             'Space Elevator payment', 'Returning turn'],
    'Guest': ['Hired Raiders target'],
}
BASE = Path(__file__).resolve().parent / 'baselines'


def frame(image, small):
    size, top = ((750, 1334), 40) if small else ((1178, 2556), 177)
    if image.size != size:
        raise ValueError(f'Expected {size}, got {image.size}. Check the simulator model.')
    return image.crop((0, top, *size)).convert('RGB')


def check(actual, baseline, output):
    with Image.open(baseline) as expected:
        if expected.size != actual.size:
            raise ValueError(f'Unexpected size for {baseline.name}')
        diff = ImageChops.difference(expected.convert('RGB'), actual)
    bounds = diff.getbbox()
    if bounds is None:
        return True
    output.mkdir(parents=True, exist_ok=True)
    actual.save(output / baseline.name)
    diff.save(output / ('diff-' + baseline.name))
    print(f'{baseline.name} changed at {bounds}. See {output}')
    return False


def capture(run, seat, small):
    if f"testProjects{seat}]' passed" not in (run / f'{seat}.log').read_text():
        raise ValueError(f'{seat} did not pass the project test')
    with tempfile.TemporaryDirectory() as directory:
        shots = Path(directory) / 'shots'
        subprocess.run(['xcrun', 'xcresulttool', 'export', 'attachments',
                        '--path', str(run / f'{seat}.xcresult'), '--output-path', str(shots)],
                       check=True, stdout=subprocess.DEVNULL)
        tests = json.loads((shots / 'manifest.json').read_text())
        if len(tests) != 1 or tests[0]['testIdentifier'] != f'MarsUITests/testProjects{seat}()':
            raise ValueError(f'Unexpected test results for {seat}')
        for title in SCREENS[seat]:
            matches = [a for a in tests[0]['attachments']
                       if a['suggestedHumanReadableName'].startswith(title + '_')
                       and a['exportedFileName'].endswith('.png') and not a['isAssociatedWithFailure']]
            if len(matches) != 1:
                raise ValueError(f'Expected one {seat} screenshot for {title}, found {len(matches)}')
            with Image.open(shots / matches[0]['exportedFileName']) as image:
                yield title.lower().replace(' ', '-') + '.png', frame(image, small)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('profile', choices=['projects', 'compact'])
    parser.add_argument('run', type=Path)
    parser.add_argument('--record', action='store_true', help='Regenerate references from a reviewed run')
    args = parser.parse_args()
    images = {name: image for seat in SCREENS
              for name, image in capture(args.run, seat, args.profile == 'compact' and seat == 'Host')}
    folder = BASE / args.profile
    if args.record:
        folder.mkdir(parents=True, exist_ok=True)
        for name, image in images.items():
            image.save(folder / name)
        print(f'Recorded {len(images)} references for {args.profile}')
        return
    passed = sum(check(image, folder / name, args.run / 'visual') for name, image in images.items())
    print(f'{args.profile} visual checks passed {passed}/{len(images)}')
    if passed != len(images):
        raise SystemExit(1)


if __name__ == '__main__':
    main()
