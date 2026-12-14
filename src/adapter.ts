import { Arm64 } from "./arm64";

type Api = { getBluetooth: number; connectBluetooth: number; searchTime: number; printerType: number; close: number; calloc: number; free: number; memcpy: number; strlen: number };

// Supported printer libraries (ARM64 slice addresses), keyed by SHA-256 of the whole universal file.
// The patched bodies stay at getUsbPrinter 0x3f78 and connectUsbPrinter 0x438c..0x4728 in every listed version.
// A fix replaces one vendor instruction, checked against its original word before writing.
type Fix = { address: number; from: number; to: number };
type Library = { version: string; api: Api; fixes?: Fix[] };
export const libraries: Record<string, Library> = {
  cfbac2ec3c1be36284bd2859f9643a5ed1e96478d8a6ad55c4c43b55225de441: {
    version: "4.2.5",
    api: { getBluetooth: 0x4d94, connectBluetooth: 0x5134, searchTime: 0x5438, printerType: 0x9464, close: 0x9938, calloc: 0x1cb810, free: 0x1cb8c4, memcpy: 0x1cb984, strlen: 0x1cbb58 },
  },
  "35145ee9a5e73e2e9498e101a9699474de9f93896942bab2c414050c38cf646d": {
    version: "4.2.8",
    api: { getBluetooth: 0x4d94, connectBluetooth: 0x5268, searchTime: 0x556c, printerType: 0x96c4, close: 0x9b98, calloc: 0x1d0a74, free: 0x1d0b28, memcpy: 0x1d0be8, strlen: 0x1d0dd4 },
    fixes: [
      // -[JCBleControl peripheral:didDiscoverServices:] takes the first service matching E7810A71 (NIIMBOT),
      // 0000E0FF or, new in 4.2.8, 49535343-FE7D (ISSC serial). The B1 lists the ISSC service first, so the SDK
      // writes to its write-only 49535343-8841 characteristic and never sees the B1's replies on BEF8D6C9.
      // Point the third comparison at the E7810A71 string: add x2, x2, #0xb88 -> add x2, x2, #0xb48.
      { address: 0x1cd3bc, from: 0x912e2042, to: 0x912d2042 },
    ],
  },
};

export function libraryHashOf(data: ArrayBuffer | Uint8Array) {
  return new Bun.CryptoHasher("sha256").update(data).digest("hex");
}

// NIIMBOT 4.2.5 and 4.2.8, Apple silicon. USB record: key[21], port[131], model:int32.
// Bluetooth record: name[41], address[23], type:int32 (68 bytes).
// The adapter keeps the real Bluetooth name as the SDK connection key.
export function makeAdapter(api: Api) {
  const scan = new Arm64(0x3f78);
  const saved = [19, 20, 21, 22, 23, 24, 25, 26, 29, 30];
  scan.enter(112, saved);
  scan.mov(19, 0); // output records
  scan.mov(20, 1); // output count
  scan.str(31, 19);
  scan.str(31, 20, 0, 4);
  scan.str(31, 31, 80);
  scan.str(31, 31, 88, 4);
  scan.imm(0, 5);
  scan.call(api.searchTime);
  scan.add(0, 31, 80);
  scan.add(1, 31, 88);
  scan.call(api.getBluetooth);
  scan.ldr(21, 31, 80);
  scan.ldr(22, 31, 88, 4);
  scan.cbz(21, "done");
  scan.cbz(22, "freeBluetooth");
  scan.cmpImm(22, 1000);
  scan.branch("freeBluetooth", 8); // unsigned higher
  scan.mov(0, 22);
  scan.imm(1, 156);
  scan.call(api.calloc);
  scan.mov(23, 0);
  scan.cbz(23, "freeBluetooth");
  scan.mov(24, 23);
  scan.mov(25, 21);
  scan.imm(26, 0);
  scan.label("loop");
  scan.ldr(8, 25, 0, 2);
  scan.imm(9, 0x3142); // B1
  scan.cmp(8, 9);
  scan.branch("next", 1);
  scan.ldr(8, 25, 2, 1);
  scan.cmpImm(8, 45); // '-' excludes B1 Pro names with another prefix
  scan.branch("next", 1);
  scan.mov(0, 25);
  scan.call(api.strlen);
  scan.cmpImm(0, 20);
  scan.branch("next", 8);
  scan.mov(2, 0);
  scan.mov(0, 24);
  scan.mov(1, 25);
  scan.call(api.memcpy);
  scan.add(0, 24, 21);
  scan.mov(1, 25);
  scan.imm(2, 41);
  scan.call(api.memcpy);
  scan.imm(8, 4096);
  scan.str(8, 24, 152, 4);
  scan.add(24, 24, 156);
  scan.add(26, 26, 1);
  scan.label("next");
  scan.add(25, 25, 68);
  scan.sub(22, 22, 1);
  scan.cbz(22, "publish");
  scan.branch("loop");
  scan.label("publish");
  scan.cbz(26, "freeEmpty");
  scan.str(23, 19);
  scan.str(26, 20, 0, 4);
  scan.branch("freeBluetooth");
  scan.label("freeEmpty");
  scan.mov(0, 23);
  scan.call(api.free);
  scan.label("freeBluetooth");
  scan.mov(0, 21);
  scan.call(api.free);
  scan.label("done");
  scan.leave(112, saved);

  const connect = new Arm64(0x438c);
  const csaved = [19, 20, 29, 30];
  connect.enter(112, csaved);
  connect.mov(19, 0);
  connect.mov(20, 1);
  for (let offset = 32; offset < 104; offset += 8) connect.str(31, 31, offset);
  connect.add(0, 31, 32);
  connect.mov(1, 19);
  connect.imm(2, 21);
  connect.call(api.memcpy);
  connect.add(0, 31, 73);
  connect.mov(1, 19);
  connect.imm(2, 21);
  connect.call(api.memcpy);
  connect.add(0, 31, 32);
  connect.mov(1, 20);
  connect.call(api.connectBluetooth);
  connect.cbz(0, "checkModel");
  connect.branch("done");
  connect.label("checkModel");
  connect.mov(0, 19);
  connect.call(api.printerType);
  connect.imm(8, 4096);
  connect.cmp(0, 8);
  connect.branch("success", 0);
  connect.mov(0, 19);
  connect.call(api.close);
  connect.emit(0x12800000); // mov w0, #-1
  connect.branch("done");
  connect.label("success");
  connect.imm(0, 0);
  connect.label("done");
  connect.leave(112, csaved);
  return [{ address: scan.base, bytes: scan.finish(0x438c - 0x3f78) }, { address: connect.base, bytes: connect.finish(0x4728 - 0x438c) }];
}

// Every byte range the patch writes for one library: the two adapter bodies, then any vendor fixes.
export function patchesFor(library: Library) {
  const fixes = (library.fixes ?? []).map(({ address, to }) => {
    const bytes = Buffer.alloc(4);
    bytes.writeUInt32LE(to);
    return { address, bytes };
  });
  return [...makeAdapter(library.api), ...fixes];
}

export function patchLibrary(original: Buffer) {
  const supported = libraries[libraryHashOf(original)];
  if (!supported) throw new Error("Unsupported printer library. The installed app was not changed.");
  if (original.readUInt32BE(0) !== 0xcafebabe) throw new Error("Expected a universal Mach-O library");
  let slice = -1;
  for (let i = 0; i < original.readUInt32BE(4); i++) {
    const entry = 8 + i * 20;
    if (original.readUInt32BE(entry) === 0x100000c) slice = original.readUInt32BE(entry + 8);
  }
  if (slice < 0 || original.readUInt32LE(slice) !== 0xfeedfacf) throw new Error("No arm64 slice");
  for (const { address, from } of supported.fixes ?? []) {
    if (original.readUInt32LE(slice + address) !== from) throw new Error(`Unexpected instruction at 0x${address.toString(16)}`);
  }
  const output = Buffer.from(original);
  for (const { address, bytes } of patchesFor(supported)) bytes.copy(output, slice + address);
  return output;
}
