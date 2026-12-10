/**
 * Legt release/zenmode-chrome-extension.zip für den Chrome Web Store an.
 * Voraussetzung: Icons (npm run extension:icons).
 */
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const extDir = path.join(root, 'browser-extension');
const outDir = path.join(root, 'release');
const zipPath = path.join(outDir, 'zenmode-chrome-extension.zip');

function main() {
  const manifestPath = path.join(extDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    console.error('Nicht gefunden:', manifestPath);
    process.exit(1);
  }
  for (const s of [16, 48, 128]) {
    const icon = path.join(extDir, 'icons', `icon${s}.png`);
    if (!fs.existsSync(icon)) {
      console.error('Icon fehlt:', icon, '→ zuerst: npm run extension:icons');
      process.exit(1);
    }
  }

  fs.mkdirSync(outDir, { recursive: true });
  if (fs.existsSync(zipPath)) {
    fs.unlinkSync(zipPath);
  }

  try {
    execSync(
      `zip -r "${zipPath}" . -x "CHROME-STORE-HINWEISE.txt" -x "STORE-BESCHREIBUNG.txt" -x "store-assets/*" -x ".DS_Store"`,
      {
        cwd: extDir,
        stdio: 'inherit'
      }
    );
  } catch (e) {
    console.error(
      'zip fehlgeschlagen. Auf macOS/Linux: zip installiert? Alternativ Ordner browser-extension manuell zippen.'
    );
    process.exit(1);
  }

  console.log('Fertig:', zipPath);
}

main();
