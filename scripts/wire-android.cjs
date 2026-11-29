const fs = require('node:fs');
const path = require('node:path');
function patch(file, marker, needle, replacement) {
  const original = fs.readFileSync(file, 'utf8');
  if (original.includes(marker)) return;
  if (!original.includes(needle)) throw new Error('Missing anchor: ' + file + ': ' + needle);
  fs.writeFileSync(file, original.replace(needle, replacement));
}
const gradle = 'android/app/build.gradle';
patch(gradle, 'path "src/main/cpp/CMakeLists.txt"', 'android {', `android {
    buildFeatures { prefab true }
    externalNativeBuild {
        cmake {
            path "src/main/cpp/CMakeLists.txt"
            version "3.22.1"
        }
    }`);
patch(gradle, 'com.google.oboe:oboe:', 'dependencies {', `dependencies {
    implementation "com.google.oboe:oboe:1.9.3"`);
const app = 'android/app/src/main/java/com/auragrid/launchpad/MainApplication.kt';
patch(app, 'add(AuraGridPackage())', 'PackageList(this).packages.apply {', 'PackageList(this).packages.apply {\n              add(AuraGridPackage())');
const manifest = 'android/app/src/main/AndroidManifest.xml';
patch(manifest, 'android.hardware.usb.host', '<application', '<uses-feature android:name="android.hardware.usb.host" android:required="false" />\n  <application');
console.log('Native Android wiring applied');
