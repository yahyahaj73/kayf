/**
 * Obfuscates the JavaScript of the web/PWA build in ./dist so it is much
 * harder to read, copy, or modify.
 *
 * Note: no client-side code can be made impossible to copy. Real protection
 * lives on the server (auth, approval, rate limits, encryption keys that never
 * leave the device). This raises the cost of cloning the app's UI and logic.
 */
const fs = require('fs');
const path = require('path');
const JavaScriptObfuscator = require('javascript-obfuscator');

const DIST = path.join(__dirname, '..', 'dist');

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    // The service worker runs without `window`, which the self-defending code
    // needs; it's a few lines that only show notifications, so it stays plain.
    else if (entry.name.endsWith('.js') && full !== path.join(DIST, 'sw.js')) yield full;
  }
}

if (!fs.existsSync(DIST)) {
  console.error('dist/ not found. Run `expo export --platform web` first.');
  process.exit(1);
}

let count = 0;
for (const file of walk(DIST)) {
  const source = fs.readFileSync(file, 'utf8');
  const result = JavaScriptObfuscator.obfuscate(source, {
    compact: true,
    controlFlowFlattening: false, // keeps the app fast on phones
    deadCodeInjection: false,
    identifierNamesGenerator: 'hexadecimal',
    renameGlobals: false,
    selfDefending: true,
    stringArray: true,
    stringArrayEncoding: ['base64'],
    stringArrayThreshold: 0.75,
    splitStrings: true,
    splitStringsChunkLength: 8,
    transformObjectKeys: false,
    disableConsoleOutput: true,
    sourceMap: false,
  });
  fs.writeFileSync(file, result.getObfuscatedCode());
  count += 1;
}

// Never ship source maps.
for (const file of fs.readdirSync(DIST, { recursive: true })) {
  if (String(file).endsWith('.map')) fs.rmSync(path.join(DIST, String(file)));
}

console.log(`Obfuscated ${count} JavaScript file(s) in dist/.`);
