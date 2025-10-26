// Optional helper to re-encode audio to PCM WAV (mono, 16 kHz) when LM rejects type/format.
// Use only as a fallback when transcription throws type/format errors.

export async function convertToWav16kMono(blob) {
  if (!(blob instanceof Blob)) throw new Error('invalid-blob');
  // Fast path: already WAV
  if ((blob.type || '').toLowerCase() === 'audio/wav') return blob;

  const arrayBuf = await blob.arrayBuffer();
  const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  const decoded = await audioCtx.decodeAudioData(arrayBuf);

  // Resample to 16 kHz mono
  const targetSr = 16000;
  const channels = 1;
  const duration = decoded.duration || arrayBuf.byteLength / (decoded.sampleRate * (decoded.numberOfChannels || 1) * 2);
  const length = Math.ceil(targetSr * duration);
  const offline = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(channels, length, targetSr);
  const src = offline.createBufferSource();
  // Downmix to mono if needed
  let mono;
  if (decoded.numberOfChannels > 1) {
    const tmp = offline.createBuffer(1, decoded.length, decoded.sampleRate);
    const out = tmp.getChannelData(0);
    const ch0 = decoded.getChannelData(0);
    const ch1 = decoded.getChannelData(1);
    const len = Math.min(out.length, ch0.length, ch1.length);
    for (let i = 0; i < len; i++) out[i] = (ch0[i] + ch1[i]) * 0.5;
    mono = tmp;
  } else {
    mono = decoded;
  }
  src.buffer = mono;
  src.connect(offline.destination);
  src.start();
  const rendered = await offline.startRendering();

  // Encode 16‑bit PCM WAV
  const samples = rendered.getChannelData(0);
  const wavBuf = encodeWavPCM(samples, targetSr);
  return new Blob([wavBuf], { type: 'audio/wav' });
}

function encodeWavPCM(samples, sampleRate) {
  const bytesPerSample = 2;
  const blockAlign = 1 * bytesPerSample;
  const buffer = new ArrayBuffer(44 + samples.length * bytesPerSample);
  const view = new DataView(buffer);

  let offset = 0;
  const writeStr = (s) => { for (let i = 0; i < s.length; i++) view.setUint8(offset++, s.charCodeAt(i)); };
  const writeU32 = (v) => { view.setUint32(offset, v, true); offset += 4; };
  const writeU16 = (v) => { view.setUint16(offset, v, true); offset += 2; };

  writeStr('RIFF');
  writeU32(36 + samples.length * bytesPerSample);
  writeStr('WAVE');
  writeStr('fmt ');
  writeU32(16); // PCM header size
  writeU16(1);  // PCM
  writeU16(1);  // mono
  writeU32(sampleRate);
  writeU32(sampleRate * blockAlign);
  writeU16(blockAlign);
  writeU16(8 * bytesPerSample);
  writeStr('data');
  writeU32(samples.length * bytesPerSample);

  for (let i = 0; i < samples.length; i++) {
    let s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
    offset += 2;
  }
  return buffer;
}

