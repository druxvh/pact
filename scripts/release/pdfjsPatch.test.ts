// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { neutralizeFunctionGlobal, pdfjsNoFunctionConstructor } from './pdfjsPatch';

describe('neutralizeFunctionGlobal', () => {
  it('replaces the core-js `Function("return this")()` fallback in any quote style, and nothing else', () => {
    const chain = (q: string) => `check(globalThis)||function(){return this}()||Function(${q}return this${q})()`;
    for (const q of ['"', "'", '`']) {
      const { code, count } = neutralizeFunctionGlobal(chain(q));
      expect(count).toBe(1);
      expect(code).toBe('check(globalThis)||function(){return this}()||globalThis');
    }
  });

  it('leaves other uses of Function alone', () => {
    const text = 'new FunctionBasedShading(a); const f = new Function("a", "return a"); Function.prototype.call.bind(x);';
    expect(neutralizeFunctionGlobal(text)).toEqual({ code: text, count: 0 });
  });
});

describe('plugin', () => {
  const plugin = pdfjsNoFunctionConstructor() as unknown as {
    transform(code: string, id: string): { code: string } | null;
    generateBundle(o: unknown, bundle: Record<string, unknown>): void;
  };

  it('transforms only pdfjs-dist modules', () => {
    const src = 'x||Function("return this")()';
    expect(plugin.transform(src, '/p/node_modules/pdfjs-dist/legacy/build/pdf.mjs')?.code).toBe('x||globalThis');
    expect(plugin.transform(src, '/p/node_modules/pdfjs-dist/legacy/build/pdf.mjs?v=1')?.code).toBe('x||globalThis');
    expect(plugin.transform(src, '/p/src/features/other.ts')).toBeNull();
  });

  it('rewrites the worker asset Vite copies verbatim', () => {
    const bundle = {
      'assets/pdf.worker.min-abc.mjs': {
        type: 'asset',
        fileName: 'assets/pdf.worker.min-abc.mjs',
        source: new TextEncoder().encode('a||Function("return this")()'),
      },
      'assets/other.mjs': { type: 'asset', fileName: 'assets/other.mjs', source: 'Function("return this")()' },
    };
    plugin.generateBundle({}, bundle);
    expect(bundle['assets/pdf.worker.min-abc.mjs'].source).toBe('a||globalThis');
    expect(bundle['assets/other.mjs'].source).toBe('Function("return this")()');
  });
});
