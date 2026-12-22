// Run in a fresh credential-free builder, isolated from the signing host.
import {execFileSync} from 'node:child_process';
import {createHash, X509Certificate} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

export function source({origin, branch, sha, main, status, build}) {
  if (!/^https:\/\/github\.com\/dennis-ling-yt\/terraforming-mars(\.git)?$/.test(origin) ||
      branch !== 'main' || !/^[a-f0-9]{40}$/.test(sha) || sha !== main || status ||
      !/^[1-9]\d{0,9}$/.test(build) || Number(build) <= 6) {
    throw Error('Use a clean checkout of the friend fork main and a new native build.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const git = (...args) => execFileSync('git', args, {encoding: 'utf8'}).trim();
  const commit = git('rev-parse', 'HEAD');
  const build = JSON.parse(readFileSync('app.json')).expo.ios.buildNumber;
  const verify = () => source({build, sha: git('rev-parse', 'HEAD') === commit ? commit : '', origin: git('remote', 'get-url', 'origin'),
    branch: git('branch', '--show-current'), status: git('status', '--porcelain'),
    main: git('ls-remote', 'origin', 'refs/heads/main').split(/\s/)[0]});
  verify();
  const certificate = new X509Certificate(readFileSync('ios-updates.pem')).fingerprint256;
  const fingerprint = createHash('sha256').update(git('ls-tree', 'HEAD', '--', 'app.json', 'app.config.js',
    'package.json', 'package-lock.json', 'icon.png', 'index.ts', 'tsconfig.json')).digest('hex');
  const dir = '.local/ios-update';
  execFileSync('node_modules/.bin/expo', ['export', '--platform', 'ios', '--output-dir', dir], {
    stdio: 'inherit',
    env: {PATH: process.env.PATH, HOME: process.env.HOME, CI: '1', NODE_ENV: 'production', EXPO_NO_DOTENV: '1',
      EXPO_NO_TELEMETRY: '1', MARS_IOS_UPDATES: '1', EXPO_PUBLIC_MARS_BETA: '1', EXPO_PUBLIC_APNS_ENVIRONMENT: 'production',
      EXPO_PUBLIC_TABLE_URL: 'https://mars-table-beta.dennislingyt.workers.dev'},
  });
  verify();
  writeFileSync(dir + '/candidate.json', JSON.stringify({
    commit, build, runtimeVersion: 'terraformars-ios-' + build, fingerprint, certificate,
  }));
}
