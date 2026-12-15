/**
 * pdf.js (the PDF tools' reader, `pdfjs-dist` legacy build) ships core-js's `globalThis` lookup, which ends in
 *
 *     check(globalThis) || check(window) || check(self) || check(global) || check(this) || function(){return this}() || Function("return this")()
 *
 * `globalThis` exists in every browser pact supports, so that last branch can never run — but a scanner (addons-linter's
 * DANGEROUS_EVAL, Chrome's remote-code heuristics, a human skimming the bundle) sees "the Function constructor" and stops. This build
 * step replaces exactly that expression with `globalThis`, the value the chain has already produced by then. Nothing else is touched.
 *
 * It applies to both places the text lives: pdf.js's main bundle (a normal module, transformed) and its worker (`pdf.worker.min.mjs`,
 * which Vite copies as a ready-made asset via `?url`, so it is rewritten when the bundle is generated). The build is still
 * reproducible: same input, same output — see BUILD.md.
 */
import type { Plugin } from 'vite';

// `Function("return this")()` in any quoting style a minifier might leave it in.
const FUNCTION_GLOBAL = /Function\((["'`])return this\1\)\(\)/g;

export function neutralizeFunctionGlobal(code: string): { code: string; count: number } {
  let count = 0;
  const out = code.replace(FUNCTION_GLOBAL, () => {
    count++;
    return 'globalThis';
  });
  return { code: out, count };
}

const isPdfjs = (id: string): boolean => /[\\/]pdfjs-dist[\\/]/.test(id);

export function pdfjsNoFunctionConstructor(): Plugin {
  return {
    name: 'pact:pdfjs-no-function-constructor',
    enforce: 'pre',
    transform(code, id) {
      if (!isPdfjs(id.split('?')[0] ?? id)) return null;
      const { code: next, count } = neutralizeFunctionGlobal(code);
      return count > 0 ? { code: next, map: null } : null;
    },
    generateBundle(_options, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type !== 'asset' || !/pdf\.worker/.test(file.fileName)) continue;
        const text = typeof file.source === 'string' ? file.source : new TextDecoder().decode(file.source);
        const { code, count } = neutralizeFunctionGlobal(text);
        if (count > 0) file.source = code;
      }
    },
  };
}
