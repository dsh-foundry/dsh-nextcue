import { defineConfig } from 'tsdown'

export default defineConfig([
  {
    name: 'host',
    entry: ['src/host/index.ts', 'src/host/engine.ts', 'src/host/intent.ts', 'src/host/projection.ts', 'src/host/safety.ts'],
    root: 'src/host',
    outDir: 'lib/host',
    platform: 'node',
    target: 'es2022',
    format: 'esm',
    fixedExtension: false,
    unbundle: true,
    dts: false,
    clean: true,
  },
  {
    name: 'client',
    entry: { index: 'src/client/index.ts' },
    outDir: 'lib/client',
    platform: 'browser',
    target: 'es2022',
    format: 'cjs',
    dts: false,
    clean: true,
    deps: { neverBundle: ['react'] },
    // Harness owns React. Each activation gets its own stores and subscriptions.
    outputOptions: {
      entryFileNames: 'index.js',
      exports: 'default',
      banner: 'window.__ModuleLoader__.load({ id: "@dsh-foundry/dsh-nextcue", factory: (require) => {',
      intro: 'const module = { exports: {} };',
      footer: 'return module.exports; } });',
    },
  },
])
