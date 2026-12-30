import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, renameSync, writeFileSync} from 'node:fs';
import {createRequire, enableCompileCache} from 'node:module';
import {fileURLToPath} from 'node:url';
import type ts from 'typescript';

// Every test file runs in its own process. Share the compiled output between them, since loading
// TypeScript and compiling the same screens took longer than most of the tests.
const require = createRequire(import.meta.url);
const cache = fileURLToPath(new URL('../node_modules/.cache/tests/', import.meta.url));
const {version} = require('typescript/package.json');
mkdirSync(cache, {recursive: true});
enableCompileCache(cache + 'v8');

// Compiles a .tsx file, reusing the output for as long as its source and the TypeScript version match.
export function transpile(url: string): string {
  const source = readFileSync(new URL(url), 'utf8');
  const path = cache + createHash('sha256').update(version + '\0' + source).digest('hex') + '.js';
  try {
    return readFileSync(path, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }
  const {JsxEmit, ModuleKind, ScriptTarget, transpileModule}: typeof ts = require('typescript');
  const {outputText} = transpileModule(source, {
    compilerOptions: {jsx: JsxEmit.ReactJSX, module: ModuleKind.ESNext, target: ScriptTarget.ES2022},
  });
  // Another test may be reading this path, so never leave it partly written.
  const partial = path + '.' + process.pid;
  writeFileSync(partial, outputText);
  renameSync(partial, path);
  return outputText;
}
