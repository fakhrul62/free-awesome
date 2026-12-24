"use strict";

/* Minimal ZIP writer (no compression) for downloading saved icons together. */
const makeZip = (() => {
  const table = Uint32Array.from({ length: 256 }, (_, index) => {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
    return value;
  });

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = (crc >>> 8) ^ table[(crc ^ byte) & 0xff];
    return (crc ^ 0xffffffff) >>> 0;
  }

  // files: [{ name, text }] -> Uint8Array
  return function makeZip(files) {
    const encoder = new TextEncoder();
    const parts = [];
    const directory = [];
    let offset = 0;

    for (const file of files) {
      const name = encoder.encode(file.name);
      const data = encoder.encode(file.text);
      // Fields shared by the local header and the directory entry
      const shared = new DataView(new ArrayBuffer(26));
      shared.setUint16(0, 20, true); // version needed
      shared.setUint16(2, 0x0800, true); // names are UTF-8
      shared.setUint16(8, 0x21, true); // date: 1 January 1980
      shared.setUint32(10, crc32(data), true);
      shared.setUint32(14, data.length, true);
      shared.setUint32(18, data.length, true);
      shared.setUint16(22, name.length, true);
      const sharedBytes = new Uint8Array(shared.buffer);

      const tail = new DataView(new ArrayBuffer(14));
      tail.setUint32(10, offset, true);
      directory.push(Uint8Array.of(0x50, 0x4b, 1, 2, 20, 0), sharedBytes, new Uint8Array(tail.buffer), name);

      parts.push(Uint8Array.of(0x50, 0x4b, 3, 4), sharedBytes, name, data);
      offset += 30 + name.length + data.length;
    }

    const directorySize = directory.reduce((sum, part) => sum + part.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, directorySize, true);
    end.setUint32(16, offset, true);

    const all = [...parts, ...directory, new Uint8Array(end.buffer)];
    const output = new Uint8Array(offset + directorySize + 22);
    let position = 0;
    for (const part of all) {
      output.set(part, position);
      position += part.length;
    }
    return output;
  };
})();

if (typeof module !== "undefined") module.exports = makeZip;
