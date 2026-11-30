import { build, context } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';

mkdirSync('out', { recursive: true });

/** 构建配置：extension 走 bundle，upstream.mjs 原样拷贝。 */
const buildOptions = {
  entryPoints: ['src/extension.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  outfile: 'out/extension.js',
  external: ['vscode'],
};

const copyUpstream = () => {
  copyFileSync('src/upstream.mjs', 'out/upstream.mjs');
};

if (process.argv.includes('--watch')) {
  const ctx = await context(buildOptions);
  await ctx.watch();
  copyUpstream();
  console.log('watching out/extension.js ...');
} else {
  await build(buildOptions);
  copyUpstream();
  console.log('built out/extension.js + out/upstream.mjs');
}
