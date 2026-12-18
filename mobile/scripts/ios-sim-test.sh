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
touch /tmp/marker
# Run the app with its own output shown, so any "Fatal error" or missing-library message prints here.
xcrun simctl launch --console --terminate-running-process "$UDID" "$BID" > /tmp/console.log 2>&1 &
LPID=$!
sleep 45
kill $LPID 2>/dev/null
echo "=============== APP OUTPUT ==============="; grep -v "^\s*$" /tmp/console.log | tail -60
echo "=============== STILL RUNNING? ==============="
xcrun simctl spawn "$UDID" launchctl list | grep -i "trustihost" || echo "NO - the app is not running (it crashed or quit)"
xcrun simctl io "$UDID" screenshot --display=1 "$HOME/sim-screen.png" 2>/dev/null || xcrun simctl io "$UDID" screenshot "$HOME/sim-screen.png" || true
echo "=============== CRASH REPORTS ==============="
sleep 15
find "$HOME/Library/Logs/DiagnosticReports" "$HOME/Library/Developer/CoreSimulator/Devices/$UDID/data/Library/Logs/CrashReporter" -type f -newer /tmp/marker 2>/dev/null | while read f; do
  echo "## $f"
  python3 - "$f" <<'PYX'
import json,sys
t=open(sys.argv[1],errors='replace').read()
parts=t.split('\n',1)
try:
    d=json.loads(parts[1])
    print('procName:',d.get('procName'))
    print('exception:',d.get('exception'))
    print('termination:',d.get('termination'))
    print('asi:',d.get('asi'))
    imgs=d.get('usedImages',[])
    ft=d.get('faultingThread',0)
    for fr in d['threads'][ft]['frames'][:25]:
        im=imgs[fr['imageIndex']] if fr.get('imageIndex') is not None and fr['imageIndex']<len(imgs) else {}
        print('  ',im.get('name','?'),fr.get('symbol',''),fr.get('sourceFile',''),fr.get('sourceLine',''))
except Exception as e:
    print(t[:6000])
PYX
done
echo "=============== SYSTEM LOG (app) ==============="
xcrun simctl spawn "$UDID" log show --last 3m --style compact --predicate 'process == "App" OR eventMessage CONTAINS[c] "trustihost" OR eventMessage CONTAINS "App.app"' 2>/dev/null | grep -iE "fatal|error|exception|terminat|dyld|crash|abort|Library not loaded" | tail -40
exit 0
