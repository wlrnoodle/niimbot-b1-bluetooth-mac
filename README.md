# NIIMBOT B1 Bluetooth on Mac: fix for "printer not found" (NIIMBOT 4.2.8, Apple silicon)

Use the official NIIMBOT label editor with a standard B1 over Bluetooth.

## Quick start: connect your B1

After the adapter is installed (see [Use the normal NIIMBOT app](#use-the-normal-niimbot-app)):

1. Turn on the B1. Close the NIIMBOT app on your phone so the printer is free.
2. Open NIIMBOT on the Mac as usual. Nothing needs to run first; the adapter is built into the app.
3. Open the printer connection screen and choose **USB connection** / **Connect via data cable**. **Do not use the Bluetooth tab**: it still hides the standard B1.
4. Wait 5–10 seconds. Select **B1-…** from the list (the name can appear as `B1-B1-…`).
5. Print. The app says "data cable", but the connection is Bluetooth. No cable is needed, and you can unplug one if it is attached.

**Tip:** if the Bluetooth tab cannot find your printer, try the USB connection option first. In the adapted app it is the way to connect over Bluetooth. If its list is empty, close it and open it again; the first scan can come back empty.

## The problem

NIIMBOT 4.2.5 for Mac states that its Bluetooth connection option supports only the **B1 Pro**. In our test, the standard **B1** was on, but the app's Bluetooth list showed no printers. This prevented wireless printing from the official label editor.

The standard B1 can communicate with a Mac over Bluetooth. We used the printer library already included in the official app to find the B1, connect to it, and read its model ID. The app does not offer this connection for the standard B1, although its library supports it. We have not identified the exact app filter that caused the empty list. See the [investigation record](docs/investigation.md) for the verified results.

This project keeps the official label editor and changes two functions in its printer library. After installation, select **USB connection** or **Connect via data cable** in the app. The adapter uses Bluetooth through that option. **No USB cable is needed.** The original Bluetooth tab keeps its existing restrictions.

**Status:** tested with a real standard B1 on NIIMBOT 4.2.5 and 4.2.8. The official editor in a separate test copy printed a 40 × 30 mm label containing “test.” The same adapter was then installed in the normal NIIMBOT app, which also connected to the B1. This is an experimental source project for NIIMBOT 4.2.5 and 4.2.8 on Apple silicon. On 4.2.8 the adapted app connects to the B1 through the USB connection option.

## How it works

The preparation script makes a separate app copy. It replaces two entry points in the copy's printer library:

- Printer discovery: show nearby B1 Bluetooth devices in the normal printer list.
- Printer connection: use the existing NIIMBOT Bluetooth connection code and check for model 4096.

For 4.2.8 there are further changes; see [NIIMBOT 4.2.8 fix](#niimbot-428-fix).

The label editor, label rendering, and printer protocol code remain vendor-provided. `prepare` leaves `/Applications/NIIMBOT.app` unchanged. The optional `install-adapter` command applies the same adapter to that installed app and saves the unchanged original as a backup. No extra background process is needed after the app starts.

## NIIMBOT 4.2.8 fix

The Mac App Store updated NIIMBOT to 4.2.8, and the 4.2.5 adapter stopped working. Four problems were found and fixed:

1. **Moved functions.** 4.2.8 ships a different printer library. The C interface and record sizes are unchanged, but the helper functions the adapter calls moved. `src/adapter.ts` now keeps an address table per supported library, keyed by its SHA-256 hash, so 4.2.5 and 4.2.8 both work.
2. **Bluetooth connect never answered.** Even unmodified, 4.2.8 cannot connect to a standard B1: it sends the connect command five times and times out. The B1 offers two Bluetooth services, a generic serial service (`49535343-FE7D…`) listed first and NIIMBOT's own (`E7810A71…`). 4.2.8 newly accepts the serial service and takes the first match, so it writes to a characteristic that cannot send replies. A standalone Bluetooth probe showed the B1 answering at once on NIIMBOT's service. The fix changes one instruction in `-[JCBleControl peripheral:didDiscoverServices:]` (`0x1cd3bc`, `add x2, x2, #0xb88` → `#0xb48`) so that check matches NIIMBOT's service again. The script verifies the original instruction before writing. This applies to every printer used with the adapted app; B1 Pro has not been tested with it.
3. **Broken app copy.** Bun's `fs.cp` rewrote the frameworks' relative symlinks into absolute links back to `/Applications/NIIMBOT.app`, so signing failed. Both scripts now copy with `/usr/bin/ditto`.
4. **App would not open, and install was denied.** App Store installs are owned by root, so `install-adapter` now moves the app with `sudo /bin/mv` and asks for your Mac password. The App Store build also carries entitlements that only work under NIIMBOT's certificate; macOS refused to launch the ad-hoc signed app until they were removed (see [Signing and distribution](#signing-and-distribution)).

### Using it on 4.2.8

1. Turn off automatic updates in the App Store (App Store → Settings). An update replaces the adapted app.
2. Quit NIIMBOT and run `bun run install-adapter`. Enter your Mac password when asked.
3. Connect as in [Quick start](#quick-start-connect-your-b1): **USB connection**, not Bluetooth.
4. To undo, quit NIIMBOT and run `bun run restore` (also asks for your password).

If NIIMBOT updates to another version, the scripts refuse the new library until its addresses are added to `src/adapter.ts` and tested.

## Requirements

- Apple silicon Mac.
- NIIMBOT 4.2.5 or 4.2.8 installed at `/Applications/NIIMBOT.app`.
- One of the exact supported printer libraries (listed in `src/adapter.ts`). The script checks its SHA-256 hash before it makes changes.
- Bun, and the standard macOS `codesign` and `PlistBuddy` tools.
- A standard B1 with power on and Bluetooth available.

Intel Macs and other NIIMBOT models are not supported by this prototype.

## Local test

```sh
bun run prepare
bun run test
bun run check
```

The check connects to one nearby B1, reads its model, and disconnects. It does not print a label. Keep the check separate from an active editor connection.

Open `.local/NIIMBOT B1 Bluetooth.app`. In the connection window, select **Connect via data cable**. In this prototype, that list uses Bluetooth. Select the B1 if it appears. The existing Bluetooth tab still has the original app's restrictions.

The copy has its own app identity and local storage. It does not copy labels, account settings, or passwords from the installed app. macOS can ask for Bluetooth access for the separate copy.

To rebuild, close the test app first:

```sh
bun run prepare --rebuild
```

`prepare` requires the unchanged vendor app at `/Applications/NIIMBOT.app`. If you have applied `install-adapter`, restore the vendor app before using `prepare` again.

## Use the normal NIIMBOT app

After testing, quit both NIIMBOT apps and run:

```sh
bun run install-adapter
```

App Store installs are owned by root, so the command asks for your Mac password to move the app. It prepares and checks a changed copy, saves the original app under `~/Library/Application Support/NIIMBOT B1 Helper/NIIMBOT <version> Original.app`, and places the adapted app at `/Applications/NIIMBOT.app`. It retains the original app identity and its existing account and label storage. Use the **USB connection** option in that app to start the Bluetooth adapter.

To restore the vendor app, quit NIIMBOT and run:

```sh
bun run restore
```

Restore checks that the installed adapter and the backup are still the expected versions. It stops if an app update or another change occurred. It retains the removed adapter copy. No account or label data is removed.

## Updates and removal

The source contains a version-specific adapter. A NIIMBOT update can change the native interface. The script rejects a different printer library. Support for a new release requires a new test; automatic rebuild alone is not proof of compatibility.

Connect manually through **USB connection**. Automatic reconnect has not been verified. The displayed printer name can have a repeated `B1-` prefix. The prototype also retains the original library's native unwind tables; exception paths need further review before a packaged release.

If the adapter is installed in the normal app, run `bun run restore` before removing this project. To remove only the separate test copy, quit it and remove `.local/NIIMBOT B1 Bluetooth.app`. Its separate app data is under `~/Library/Application Support/local.niimbot.b1bluetooth`.

## Signing and distribution

The scripts apply a local ad-hoc signature to the changed library and app. The adapted app does not retain NIIMBOT's notarized signature or hardened-runtime setting. The Mac App Store build also carries entitlements that work only under NIIMBOT's own certificate (app identifier, team identifier, Sign in with Apple); macOS refuses to start an ad-hoc signed app that keeps them, so the scripts drop those three and keep Bluetooth, sandbox, file, network and print access. Sign in with Apple is not available in the adapted app. The unchanged backup retains the vendor signature. The scripts do not change Gatekeeper or other system-wide security settings.

Share only this source project. Do not upload `.local`, app copies, native libraries, device logs, or user data. `.local` is excluded from Git. The project does not contain or grant rights to NIIMBOT software. Each user must obtain the official app separately.

The adapter source is MIT licensed. This project is independent of NIIMBOT.

## Files

- `src/prepare.ts`: validate the installed library, make the copy, apply the adapter, and sign locally.
- `src/adapter.ts`: the two adapter functions, the per-version address table, the 4.2.8 Bluetooth fix, and the version guard.
- `src/entitlements.ts`: remove vendor-only entitlements before the local signature.
- `src/arm64.ts`: a small encoder for the instructions used by the adapter.
- `src/check.ts`: a real-device connection test through the adapted interface.
- `src/install.ts`: install the adapter in the normal app, or restore the saved original.
- `docs/investigation.md`: verified results and open work.
