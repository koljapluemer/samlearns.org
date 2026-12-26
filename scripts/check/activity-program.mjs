import ts from 'typescript';
import { dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { allowsLibraryImport, sharedLibraries, sharedLibraryOf } from '../build/activity-libraries.mjs';

const runtime = fileURLToPath(new URL('../../src/runtime/index.js', import.meta.url));
// Packages that only provide types, so a view may import types from them.
const typeOnly = ['geojson'];

const options = {
  allowJs: true,
  checkJs: true,
  noEmit: true,
  strict: true,
  target: ts.ScriptTarget.ES2022,
  lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
  types: [],
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  allowImportingTsExtensions: true,
};

// The same imports the bundler allows: the runtime, declared libraries, and
// modules inside the view's own folder. A shared library may import the
// runtime, its own folder and the packages it requires.
function resolver(filename, libraries, settings, host) {
  const anchor = fileURLToPath(new URL('../../package.json', import.meta.url));
  const viewFolder = dirname(filename) + sep;
  const js = (/** @type {string} */ file) => ({ resolvedFileName: file, extension: ts.Extension.Js, isExternalLibraryImport: false });
  return (imports, containingFile) => {
    const shared = sharedLibraryOf(containingFile);
    const scope = containingFile === filename || containingFile.startsWith(viewFolder) ? { folder: viewFolder, allowed: libraries }
      : shared ? { folder: dirname(shared.entry) + sep, allowed: shared.requires } : undefined;
    return imports.map(name => {
      if (!scope) return ts.resolveModuleName(name, containingFile, settings, host).resolvedModule;
      if (name === 'theadoc') return js(runtime);
      if (name.startsWith('.')) {
        const resolved = ts.resolveModuleName(name, containingFile, settings, host).resolvedModule;
        return resolved?.resolvedFileName.startsWith(scope.folder) ? resolved : undefined;
      }
      if (!allowsLibraryImport(scope.allowed, name) && !typeOnly.includes(name)) return undefined;
      if (Object.hasOwn(sharedLibraries, name)) return js(sharedLibraries[name].entry);
      return ts.resolveModuleName(name, anchor, settings, host).resolvedModule;
    });
  };
}

export function activityProgram(filename, source, libraries = []) {
  const settings = options;
  const host = ts.createCompilerHost(settings);
  host.resolveModuleNames = resolver(filename, libraries, settings, host);
  const getSourceFile = host.getSourceFile;
  host.getSourceFile = (file, ...args) => file === filename
    ? ts.createSourceFile(file, source, options.target)
    : getSourceFile(file, ...args);
  // Each activity runs in its own frame with its own global scope.
  return ts.createProgram([filename], settings, host);
}
