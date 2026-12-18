#!/bin/bash
# Points the App target straight at the App Store profile Codemagic installed (no guessing), and writes the export options.
# Also prints what it finds, so a signing problem shows plainly in the build log.
set -euo pipefail
PROJ=mobile/ios/App/App.xcodeproj/project.pbxproj
DIR="$HOME/Library/MobileDevice/Provisioning Profiles"
echo "Signing identities on this machine:"; security find-identity -v -p codesigning || true
PROFILE=""; BUNDLE=""
for f in "$DIR"/*.mobileprovision; do
  security cms -D -i "$f" > /tmp/p.plist 2>/dev/null || continue
  APP=$(/usr/libexec/PlistBuddy -c 'Print Entitlements:application-identifier' /tmp/p.plist)
  echo "Profile: $(/usr/libexec/PlistBuddy -c 'Print Name' /tmp/p.plist) for $APP"
  # Bundle IDs are case-sensitive; the App ID was registered as Com.trustihost.com.
  case "$APP" in *.Com.trustihost.com|*.com.trustihost.com) PROFILE="$f"; BUNDLE="${APP#*.}";; esac
done
[ -n "$PROFILE" ] || { echo "No profile for com.trustihost.com was installed. Check Codemagic → Code signing identities."; exit 1; }
security cms -D -i "$PROFILE" > /tmp/p.plist
UUID=$(/usr/libexec/PlistBuddy -c 'Print UUID' /tmp/p.plist)
TEAM=$(/usr/libexec/PlistBuddy -c 'Print TeamIdentifier:0' /tmp/p.plist)
echo "Using profile $UUID (team $TEAM). Push in profile: $(/usr/libexec/PlistBuddy -c 'Print Entitlements:aps-environment' /tmp/p.plist 2>/dev/null || echo no)"
# The certificate inside the profile must be the one in the keychain.
/usr/libexec/PlistBuddy -c 'Print DeveloperCertificates:0' /tmp/p.plist > /tmp/cert.der 2>/dev/null || true
echo "Profile's certificate SHA-1: $(openssl x509 -inform der -in /tmp/cert.der -noout -fingerprint -sha1 2>/dev/null | cut -d= -f2 | tr -d : || echo unknown)"
# App target only (its build settings are the ones with the bundle ID), so the Swift packages aren't touched.
python3 - "$PROJ" "$UUID" "$TEAM" <<'PY'
import re, sys
p, uuid, team = sys.argv[1:]
s = open(p).read()
def fix(m):
    b = m.group(0)
    if 'PRODUCT_BUNDLE_IDENTIFIER' not in b: return b
    b = re.sub(r'\n\s*(CODE_SIGN_STYLE|DEVELOPMENT_TEAM|PROVISIONING_PROFILE_SPECIFIER|CODE_SIGN_IDENTITY|"CODE_SIGN_IDENTITY\[sdk=iphoneos\*\]") = [^;]*;', '', b)
    return b.replace('buildSettings = {', f'buildSettings = {{\n\t\t\t\tCODE_SIGN_STYLE = Manual;\n\t\t\t\tDEVELOPMENT_TEAM = {team};\n\t\t\t\tPROVISIONING_PROFILE_SPECIFIER = "{uuid}";\n\t\t\t\tCODE_SIGN_IDENTITY = "Apple Distribution";', 1)
s = re.sub(r'buildSettings = \{.*?\n\t\t\t\};', fix, s, flags=re.S)
open(p, 'w').write(s)
PY
cat > "$HOME/export_options.plist" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>method</key><string>app-store</string>
  <key>teamID</key><string>$TEAM</string>
  <key>signingStyle</key><string>manual</string>
  <key>signingCertificate</key><string>Apple Distribution</string>
  <key>provisioningProfiles</key><dict><key>$BUNDLE</key><string>$UUID</string></dict>
</dict></plist>
PL
# The app's bundle ID must match the App ID exactly (capital letters included).
sed -i '' "s/PRODUCT_BUNDLE_IDENTIFIER = [^;]*;/PRODUCT_BUNDLE_IDENTIFIER = $BUNDLE;/" "$PROJ"
plutil -lint "$HOME/export_options.plist"; cat "$HOME/export_options.plist"
echo "Signing set for the App target ($BUNDLE)."
