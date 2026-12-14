// Entitlements that macOS honours only with the vendor's Apple certificate and provisioning profile.
// An ad-hoc signed app that keeps them is refused at launch (launchd spawn error 163), which affects the
// Mac App Store build of NIIMBOT. The adapted app drops them: Bluetooth, sandbox, files, network and print stay.
// Without them, Sign in with Apple is unavailable in the adapted app.
const restricted = ["com.apple.application-identifier", "com.apple.developer.team-identifier", "com.apple.developer.applesignin", "com.apple.developer.associated-domains", "keychain-access-groups", "com.apple.developer.icloud-container-identifiers", "com.apple.developer.icloud-services", "com.apple.developer.ubiquity-kvstore-identifier", "com.apple.developer.aps-environment", "com.apple.developer.usernotifications.time-sensitive"];

export function adHocEntitlements(plist: string) {
  let output = plist;
  for (const key of restricted) {
    const escaped = key.replace(/\./g, "\\.");
    output = output.replace(new RegExp(`<key>${escaped}</key>\\s*(<string>[^<]*</string>|<array>[\\s\\S]*?</array>|<array/>|<true/>|<false/>|<dict>[\\s\\S]*?</dict>)`, "g"), "");
  }
  if (/<key>com\.apple\.(developer\.|application-identifier)/.test(output) || output.includes("<key>keychain-access-groups</key>")) throw new Error("Unexpected restricted entitlement left in the app signature");
  return output;
}
