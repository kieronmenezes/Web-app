#!/bin/bash
# Builds the app for the iPhone simulator, opens it, and prints why it crashes (if it does).
set -u
cd mobile/ios/App
xcodebuild build -project App.xcodeproj -scheme App -configuration Release \
  -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath "$HOME/simbuild" CODE_SIGNING_ALLOWED=NO > /tmp/simbuild.log 2>&1
RC=$?
grep -E "error:|BUILD (SUCCEEDED|FAILED)" /tmp/simbuild.log | tail -30
[ $RC -ne 0 ] && { tail -60 /tmp/simbuild.log; exit 1; }
APP=$(find "$HOME/simbuild/Build/Products" -maxdepth 2 -name "App.app" | head -1)
echo "Built: $APP"
BID=$(/usr/libexec/PlistBuddy -c "Print CFBundleIdentifier" "$APP/Info.plist")
echo "Bundle ID: $BID"
echo "--- Frameworks inside the app:"; ls "$APP/Frameworks" 2>&1
echo "--- public folder:"; ls "$APP/public" 2>&1 | head
echo "--- capacitor.config.json:"; cat "$APP/capacitor.config.json" 2>&1 | head -40
UDID=$(xcrun simctl list devices available -j | python3 -c "
import json,sys
d=json.load(sys.stdin)['devices']
for rt,devs in sorted(d.items(), reverse=True):
    if 'iOS' in rt:
        for x in devs:
            if x['name'].startswith('iPhone'): print(x['udid']); sys.exit()")
echo "Simulator: $UDID"
xcrun simctl boot "$UDID"; xcrun simctl bootstatus "$UDID" -b
xcrun simctl install "$UDID" "$APP"
rm -rf "$HOME/Library/Logs/DiagnosticReports/"App* 2>/dev/null
xcrun simctl launch --console-pty --terminate-running-process "$UDID" "$BID" > /tmp/console.log 2>&1 &
sleep 30
echo "=============== APP OUTPUT ==============="; cat /tmp/console.log | tail -80
echo "=============== STILL RUNNING? ==============="
xcrun simctl spawn "$UDID" launchctl list | grep -i "$BID" || echo "NO - the app is not running (it crashed or quit)"
xcrun simctl io "$UDID" screenshot "$HOME/sim-screen.png" || true
echo "=============== CRASH REPORTS ==============="
for f in $(ls -t "$HOME/Library/Logs/DiagnosticReports/"App* 2>/dev/null | head -2); do echo "## $f"; head -120 "$f"; done
xcrun simctl spawn "$UDID" log show --last 2m --style compact --predicate 'process == "App"' 2>/dev/null | grep -iE "fatal|error|exception|terminat|dyld" | tail -40
exit 0
