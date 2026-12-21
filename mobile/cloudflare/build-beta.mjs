import {resolve} from 'node:path';
import {bundle, root} from './build.mjs';
await bundle(resolve(root, '../.local/beta'));
