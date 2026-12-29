#!/bin/sh
# DMG do app do Safari para distribuir fora da App Store: exporta o Archive com Developer ID, monta o DMG,
# notariza e grampeia o tíquete. Rode com `npm run safari:dmg`, que faz o Archive antes.
# Pede o certificado "Developer ID Application" no Keychain e o `asc` autenticado.
set -eu
cd "$(dirname "$0")/.."

ID="Developer ID Application"
OUT=safari/build/dmg
DMG="safari/build/fala-ai-$npm_package_version-safari.dmg"

rm -rf "$OUT" "$DMG"
mkdir -p "$OUT/raiz"
xcodebuild -quiet -exportArchive -archivePath safari/build/FalaAi.xcarchive \
  -exportOptionsPlist safari/developer-id.plist -exportPath "$OUT"

ditto "$OUT/FalaAi.app" "$OUT/raiz/Fala Aí.app"
# A GPL pede a licença junto do binário.
cp LICENSE THIRD_PARTY_NOTICES.md "$OUT/raiz/"
ln -s /Applications "$OUT/raiz/Applications"
hdiutil create -quiet -volname "Fala Aí" -srcfolder "$OUT/raiz" -format UDZO "$DMG"
codesign --sign "$ID" --timestamp "$DMG"

asc notarization submit --file "$DMG" --wait
# Falha aqui se a Apple recusou; o motivo sai em `asc notarization log --id <id>`.
xcrun stapler staple "$DMG"
spctl --assess --type open --context context:primary-signature --verbose "$DMG"
spctl --assess --type execute --verbose "$OUT/raiz/Fala Aí.app"
echo "Pronto: $DMG"
