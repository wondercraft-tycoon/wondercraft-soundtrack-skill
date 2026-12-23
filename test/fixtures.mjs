// Tiny audio files made in code, so no media is stored in the repo.

/** A WAV file. kind: "pcm", "float" or "extensible". hz 0 is silence. */
export function wav(seconds, { rate = 8000, channels = 1, kind = "pcm", hz = 220, size } = {}) {
  const bytes = kind === "float" ? 4 : 2;
  const count = Math.round(seconds * rate);
  const data = Buffer.alloc(count * channels * bytes);
  for (let i = 0; hz && i < count * channels; i += 1) {
    const value = 0.5 * Math.sin((2 * Math.PI * hz * Math.floor(i / channels)) / rate);
    if (bytes === 4) data.writeFloatLE(value, i * 4);
    else data.writeInt16LE(Math.round(value * 32767), i * 2);
  }
  const fmt = Buffer.alloc(kind === "extensible" ? 40 : 16);
  fmt.writeUInt16LE({ pcm: 1, float: 3, extensible: 0xfffe }[kind], 0);
  fmt.writeUInt16LE(channels, 2);
  fmt.writeUInt32LE(rate, 4);
  fmt.writeUInt32LE(rate * channels * bytes, 8);
  fmt.writeUInt16LE(channels * bytes, 12);
  fmt.writeUInt16LE(bytes * 8, 14);
  if (kind === "extensible") {
    fmt.writeUInt16LE(22, 16);
    fmt.writeUInt16LE(1, 24);
  }
  const chunk = (id, body, length = body.length) => {
    const head = Buffer.alloc(8);
    head.write(id, "latin1");
    head.writeUInt32LE(length, 4);
    return Buffer.concat([head, body, Buffer.alloc(body.length % 2)]);
  };
  // An odd-sized extra block checks that padding is handled.
  const body = Buffer.concat([Buffer.from("WAVE"), chunk("junk", Buffer.from("abc")), chunk("fmt ", fmt), chunk("data", data, size)]);
  return chunk("RIFF", body);
}

const VERSIONS = {
  1: { bits: 3, rate: 44100, samples: 1152, kbps: [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320] },
  2: { bits: 2, rate: 22050, samples: 576, kbps: [8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] },
  2.5: { bits: 0, rate: 11025, samples: 576, kbps: [8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] },
};

function mp3Frame({ bits, rate, samples, kbps }, index, mono) {
  const frame = Buffer.alloc(Math.floor(((samples / 8) * kbps[index] * 1000) / rate));
  frame.set([0xff, 0xe0 | (bits << 3) | 0b011, (index + 1) << 4, mono ? 0xc0 : 0]);
  return frame;
}

/** A silent MP3. vbr changes the bitrate from frame to frame. header: "Xing", "Info", "VBRI" or none. */
export function mp3(seconds, { version = 1, vbr = false, header, id3 = 0, tail = false, mono = false, promised, lame } = {}) {
  const v = VERSIONS[version];
  const count = Math.round((seconds * v.rate) / v.samples);
  const parts = [];
  if (id3) {
    const tag = Buffer.alloc(10 + id3, 0xff); // full of 0xff, which looks like a frame start
    tag.set([0x49, 0x44, 0x33, 4, 0, 0, (id3 >> 21) & 127, (id3 >> 14) & 127, (id3 >> 7) & 127, id3 & 127]);
    parts.push(tag);
  }
  if (header) {
    const frame = mp3Frame(v, 11, mono);
    const at = header === "VBRI" ? 36 : 4 + (version === 1 ? (mono ? 17 : 32) : mono ? 9 : 17);
    frame.write(header, at, "latin1");
    if (header === "VBRI") frame.writeUInt32BE(promised ?? count, at + 14);
    else {
      frame.writeUInt32BE(1, at + 4);
      frame.writeUInt32BE(promised ?? count, at + 8);
      if (lame) {
        frame.write("LAME3.100", at + 12, "latin1");
        frame.writeUIntBE((lame[0] << 12) | lame[1], at + 12 + 21, 3);
      }
    }
    parts.push(frame);
  }
  for (let i = 0; i < count; i += 1) parts.push(mp3Frame(v, vbr ? 4 + (i % 7) : 8, mono));
  if (tail) parts.push(Buffer.concat([Buffer.from("TAG"), Buffer.alloc(125)]));
  return Buffer.concat(parts);
}
