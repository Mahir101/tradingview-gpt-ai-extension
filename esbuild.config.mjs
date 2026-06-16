import * as esbuild from 'esbuild';

const isWatch = process.argv.includes('--watch');

const ctx = await esbuild.context({
  entryPoints: {
    'background': 'src/background/background.ts',
    'content/tradingview': 'src/content/tradingview.ts',
    'content/chatgpt': 'src/content/chatgpt.ts',
    'popup/popup': 'src/popup/popup.ts',
  },
  bundle: true,
  outdir: 'dist',
  platform: 'browser',
  target: 'es2022',
  format: 'esm',
  sourcemap: isWatch ? 'inline' : false,
  minify: !isWatch,
  tsconfig: 'tsconfig.json',
});

if (isWatch) {
  await ctx.watch();
  console.log('Watching for changes...');
} else {
  await ctx.rebuild();
  await ctx.dispose();
  console.log('Build complete.');
}
