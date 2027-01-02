import fs from 'node:fs';
import path from 'node:path';

const publicDir = path.resolve(process.cwd(), 'public');
const html = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(publicDir, 'css/styles.css'), 'utf8');
const engineJs = fs.readFileSync(path.join(publicDir, 'js/clientEngine.js'), 'utf8');
const visualsJs = fs.readFileSync(path.join(publicDir, 'js/studioVisuals.js'), 'utf8');
const liquid3dJs = fs.readFileSync(path.join(publicDir, 'js/liquid3dBackground.js'), 'utf8');
const chartsJs = fs.readFileSync(path.join(publicDir, 'js/charts.js'), 'utf8');
const viewsJs = fs.readFileSync(path.join(publicDir, 'js/renderViews.js'), 'utf8');
const appJs = fs.readFileSync(path.join(publicDir, 'js/app.js'), 'utf8');

function stripModuleSyntax(code) {
  return code
    .replace(/^import\s+[\s\S]*?from\s+['"][^'"]+['"];\s*/gm, '')
    .replace(/^export\s+(async\s+)?(function|const|let|var|class)\s+/gm, '$1$2 ');
}

const bundledJs = [
  '(function () {',
  '"use strict";',
  stripModuleSyntax(engineJs),
  stripModuleSyntax(visualsJs),
  stripModuleSyntax(liquid3dJs),
  stripModuleSyntax(chartsJs),
  stripModuleSyntax(viewsJs),
  stripModuleSyntax(appJs),
  '})();'
].join('\n\n');

// Validate standalone JS syntax before writing so $-patterns or strip errors never ship
// eslint-disable-next-line no-new-func
new Function(bundledJs);

const standaloneHtml = html
  .replace(/<link rel="stylesheet" href="\/css\/styles\.css(?:\?[^"]*)?"\s*\/>/, () => `<style>\n${css}\n</style>`)
  .replace(/<script type="module" src="\/js\/app\.js(?:\?[^"]*)?"><\/script>/, () => `<script>\n${bundledJs}\n</script>`);

const outPath = path.join(publicDir, 'content-studio-standalone.html');
fs.writeFileSync(outPath, standaloneHtml, 'utf8');

const sizeKb = (Buffer.byteLength(standaloneHtml, 'utf8') / 1024).toFixed(1);
console.log(`Built standalone offline HTML fallback: ${outPath} (${sizeKb} KB) — JS syntax verified ✓`);

