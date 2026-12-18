#!/bin/bash
# Archives and exports the App Store build. Signing is already set on the App target only (ios-signing.sh),
# so nothing is forced on the Swift packages. Real Xcode errors are printed in full if it fails.
set -uo pipefail
mkdir -p build/ios/ipa
xcodebuild -project mobile/ios/App/App.xcodeproj -scheme App -configuration Release \
  -destination 'generic/platform=iOS' -archivePath build/ios/App.xcarchive archive > /tmp/archive.log 2>&1
if [ $? -ne 0 ]; then
  echo "---- Xcode errors ----"; grep -n -B3 -A8 -E "error:|\*\* ARCHIVE FAILED" /tmp/archive.log | head -150
  echo "---- last lines ----"; tail -40 /tmp/archive.log; exit 1
fi
echo "Archive OK"
xcodebuild -exportArchive -archivePath build/ios/App.xcarchive -exportOptionsPlist "$HOME/export_options.plist" -exportPath build/ios/ipa > /tmp/export.log 2>&1
if [ $? -ne 0 ]; then echo "---- Export errors ----"; grep -n -B3 -A8 "error" /tmp/export.log | head -80; tail -30 /tmp/export.log; exit 1; fi
ls -la build/ios/ipa
