/* ୨ৎ ˖᯽ ݁˖ જ ˚ ༘♡ ⋆｡˚ ੈ✩‧₊˚⋆˚❀ ༉ ‧₊˚.୨ৎ ˖᯽ ݁˖ જ ˚ ༘♡ ⋆｡˚ ੈ✩‧₊˚⋆˚❀ ༉ ‧₊˚.
   AIFF — most browsers can't play it, so an upload gets a WAV copy to play. the original is what people download
   ୨ৎ ˖᯽ ݁˖ જ ˚ ༘♡ ⋆｡˚ ੈ✩‧₊˚⋆˚❀ ༉ ‧₊˚.୨ৎ ˖᯽ ݁˖ જ ˚ ༘♡ ⋆｡˚ ੈ✩‧₊˚⋆˚❀ ༉ ‧₊˚.*/

// both formats hold the same raw samples — this rewrites the header and flips
// the byte order, so nothing is lost (64-bit float is the one exception: it
// becomes 32-bit float)

const fourCC = (view, at) => String.fromCharCode(...new Uint8Array(view.buffer, at, 4));

// AIFF stores the sample rate as an 80-bit "extended" float
function readExtended(view, at){
  const exponent = view.getUint16(at) & 0x7fff;
  const mantissa = view.getUint32(at + 2) * 2 ** 32 + view.getUint32(at + 6);
  return mantissa * 2 ** (exponent - 16383 - 63);
}

// AIFF-C names how its samples are stored. these are the uncompressed ones
const ENCODINGS = {
  NONE: {}, twos: {}, in24: {}, in32: {},
  sowt: { littleEndian: true },
  "raw ": { unsigned: true },
  fl32: { float: true }, FL32: { float: true },
  fl64: { float: true }, FL64: { float: true },
};

// null when it isn't an AIFF at all (judged by what's inside, not the name).
// throws when it is one but can't be converted
export function aiffToWavBuffer(buffer){
  const view = new DataView(buffer);
  if(buffer.byteLength < 12 || fourCC(view, 0) !== "FORM") return null;
  const form = fourCC(view, 8);
  if(form !== "AIFF" && form !== "AIFC") return null;

  let comm = null, sound = null;
  // chunks: 4-byte name, 4-byte size, data, padded to an even length
  for(let at = 12; at + 8 <= buffer.byteLength; ){
    const name = fourCC(view, at), size = view.getUint32(at + 4), body = at + 8;
    if(name === "COMM"){
      comm = {
        channels: view.getUint16(body),
        frames: view.getUint32(body + 2),
        bits: view.getUint16(body + 6),
        rate: Math.round(readExtended(view, body + 8)),
        encoding: form === "AIFC" ? fourCC(view, body + 18) : "NONE",
      };
    } else if(name === "SSND"){
      const start = body + 8 + view.getUint32(body);
      sound = { start, length: Math.max(0, Math.min(body + size, buffer.byteLength) - start) };
    }
    at = body + size + (size % 2);
  }

  const kind = comm && ENCODINGS[comm.encoding];
  if(!sound || !kind) throw new Error("unsupported AIFF");
  const { channels, rate } = comm;
  const inBytes = Math.ceil(comm.bits / 8);
  const wideFloat = kind.float && inBytes === 8;
  if(!channels || !rate || (kind.float ? inBytes !== 4 && inBytes !== 8 : inBytes < 1 || inBytes > 4))
    throw new Error("unsupported AIFF");

  const outBytes = wideFloat ? 4 : inBytes;
  const frames = Math.min(comm.frames, Math.floor(sound.length / (inBytes * channels)));
  if(!frames) throw new Error("AIFF has no sound in it");
  const samples = frames * channels;
  const dataLength = samples * outBytes;

  const out = new ArrayBuffer(44 + dataLength + (dataLength % 2));
  const wav = new DataView(out);
  const bytesOut = new Uint8Array(out);
  const text = (at, s) => { for(let i = 0; i < s.length; i++) bytesOut[at + i] = s.charCodeAt(i); };
  text(0, "RIFF"); wav.setUint32(4, out.byteLength - 8, true);
  text(8, "WAVE");
  text(12, "fmt "); wav.setUint32(16, 16, true);
  wav.setUint16(20, kind.float ? 3 : 1, true);             // 3 = float, 1 = integer
  wav.setUint16(22, channels, true);
  wav.setUint32(24, rate, true);
  wav.setUint32(28, rate * channels * outBytes, true);
  wav.setUint16(32, channels * outBytes, true);
  wav.setUint16(34, outBytes * 8, true);
  text(36, "data"); wav.setUint32(40, dataLength, true);

  const bytesIn = new Uint8Array(buffer, sound.start, samples * inBytes);
  if(wideFloat){
    for(let i = 0; i < samples; i++)
      wav.setFloat32(44 + i * 4, view.getFloat64(sound.start + i * 8, !!kind.littleEndian), true);
  } else if(inBytes === 1){
    // WAV's 8-bit is unsigned; AIFF's is signed unless it says otherwise
    for(let i = 0; i < samples; i++) bytesOut[44 + i] = kind.unsigned ? bytesIn[i] : bytesIn[i] ^ 0x80;
  } else if(kind.littleEndian){
    bytesOut.set(bytesIn, 44);
  } else {
    for(let i = 0; i < samples * inBytes; i += inBytes)
      for(let b = 0; b < inBytes; b++) bytesOut[44 + i + b] = bytesIn[i + inBytes - 1 - b];
  }
  return out;
}

// a WAV File to play in place of an AIFF upload, or null for any other file
export async function playableCopy(file){
  // peek at the header first, so other files aren't read into memory
  const head = new DataView(await file.slice(0, 12).arrayBuffer());
  if(head.byteLength < 12 || fourCC(head, 0) !== "FORM" || !["AIFF", "AIFC"].includes(fourCC(head, 8))) return null;
  const wav = aiffToWavBuffer(await file.arrayBuffer());
  // "_playback" keeps its name different from the original's, whatever that's called
  return new File([wav], `${file.name.replace(/\.[^.]*$/, "")}_playback.wav`, { type: "audio/wav" });
}
