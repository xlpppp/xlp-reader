import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const pkg = JSON.parse(readFileSync(resolve('package.json'), 'utf8'));
const version = String(pkg.version || '1.0.0').trim();
const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
if (!match) {
  throw new Error(`Invalid semver in package.json: ${version}`);
}
const versionCode = Number(match[1]) * 10000 + Number(match[2]) * 100 + Number(match[3]);

// 1. Sync iOS project.pbxproj
const pbxPath = resolve('ios/App/App.xcodeproj/project.pbxproj');
let pbx = readFileSync(pbxPath, 'utf8');
pbx = pbx
  .replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${version};`)
  .replace(/CURRENT_PROJECT_VERSION = [^;]+;/g, `CURRENT_PROJECT_VERSION = ${versionCode};`);
writeFileSync(pbxPath, pbx, 'utf8');

// 2. Sync Android build.gradle
const gradlePath = resolve('android/app/build.gradle');
let gradle = readFileSync(gradlePath, 'utf8');
gradle = gradle
  .replace(/versionCode\s+\d+/g, `versionCode ${versionCode}`)
  .replace(/versionName\s+"[^"]*"/g, `versionName "${version}"`);
writeFileSync(gradlePath, gradle, 'utf8');

console.log(`Synced native version: versionName=${version}, versionCode=${versionCode}`);
