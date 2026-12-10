/* ============================================================
   Walkthrough AI — speech from a video or recording, on the phone  (genpack/speech.js)
   ------------------------------------------------------------
   Whisper (OpenAI's speech-to-text model) run in the browser with transformers.js.
   Free, no key, the audio never leaves the phone. The model is downloaded once from
   Hugging Face (pinned to one exact version) and kept on the phone for offline use.

     Base  (~77 MB)  — the standard
     Tiny  (~41 MB)  — the fallback: low-memory devices, or when Base can't load / runs out of memory
   Both run on the processor (WebAssembly, 8-bit). The graphics-chip (WebGPU) path was tried and left
   out: its builds are 2–3× the download, and the 8-bit model stalled on it.

   AOGSpeech.transcribe(blobOrFile, { pref:'auto'|'base'|'tiny', onProgress, signal })
     → { text, segments:[{text,start,end}], model, seconds }   or { silent:true }
   ============================================================ */
(function (global) {
  'use strict';
  var LIB = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1';
  var MODELS = {
    base: { id: 'Xenova/whisper-base.en', rev: '95bf40a508535962c6483ead40270b2e32267508', mb: 77, name: 'Base' },
    tiny: { id: 'Xenova/whisper-tiny.en', rev: '79fb389fc764e7c395bd330e9531d9d32ada7049', mb: 41, name: 'Tiny' }
  };
  var T = null, pipes = {};

  async function lib() {
    if (!T) { T = await import(LIB); T.env.allowLocalModels = false; T.env.useBrowserCache = true; }
    return T;
  }
  function pick(pref) { return pref === 'base' || pref === 'tiny' ? pref : (navigator.deviceMemory && navigator.deviceMemory < 4 ? 'tiny' : 'base'); }

  async function load(which, onProgress) {
    if (pipes[which]) return pipes[which];
    var t = await lib(), m = MODELS[which], bytes = {};
    var progress = function (p) {
      if (p && p.file && p.total) { bytes[p.file] = [p.loaded || 0, p.total]; }
      if (onProgress) { var l = 0, tot = 0; Object.keys(bytes).forEach(function (k) { l += bytes[k][0]; tot += bytes[k][1]; });
        onProgress({ phase: 'download', model: m.name, loaded: l, total: Math.max(tot, m.mb * 1e6) }); }
    };
    pipes[which] = await t.pipeline('automatic-speech-recognition', m.id, { revision: m.rev, device: 'wasm', dtype: 'q8', progress_callback: progress });
    return pipes[which];
  }

  // The recording's sound as 16 kHz mono — what Whisper listens to.
  async function audio16k(blob) {
    var buf = await blob.arrayBuffer(), AC = global.AudioContext || global.webkitAudioContext, ctx = new AC(), ab;
    try { ab = await new Promise(function (res, rej) { var p = ctx.decodeAudioData(buf, res, rej); if (p && p.then) p.then(res, rej); }); }
    finally { try { ctx.close(); } catch (e) {} }
    var n = Math.max(1, Math.ceil(ab.duration * 16000)), off = new (global.OfflineAudioContext || global.webkitOfflineAudioContext)(1, n, 16000);
    var src = off.createBufferSource(); src.buffer = ab; src.connect(off.destination); src.start(0);
    var r = await off.startRendering(); return r.getChannelData(0);
  }

  /* Cut the recording into pieces of 12–24 s at the quietest moment, trim the silence off each end, and
     skip pieces with no voice. Whisper's own timestamp mode returns NOTHING for a piece that starts with a few
     seconds of quiet — the pauses of a walk-through — which is what dropped the end of longer videos. So each
     piece is heard as plain text, and its place in the video comes from where the piece was cut. (Whisper works
     on 30-second windows whatever the length, so fewer, longer pieces are faster.) */
  var SR = 16000, FR = 1600;   // 100 ms frames
  function frameRms(a, i) { var e = 0, n = Math.min(FR, a.length - i); for (var k = 0; k < n; k++) e += a[i + k] * a[i + k]; return n ? Math.sqrt(e / n) : 0; }
  function blocks(a) {
    var out = [], at = 0;
    while (at < a.length) {
      var end = Math.min(a.length, at + 24 * SR);
      if (end < a.length) {
        var best = end, low = Infinity;
        for (var c = at + 12 * SR; c + FR <= at + 24 * SR && c + FR < a.length; c += FR / 2) { var r = frameRms(a, c); if (r < low) { low = r; best = c + FR / 2; } }
        end = best;
      }
      // trim quiet ends; skip a piece with no voice in it
      var peak = 0; for (var j = at; j < end; j += FR) peak = Math.max(peak, frameRms(a, j));
      if (peak > 0.006) {
        var thr = Math.max(0.004, peak * 0.12), s0 = at, e0 = end;
        while (s0 + FR < e0 && frameRms(a, s0) < thr) s0 += FR;
        while (e0 - FR > s0 && frameRms(a, e0 - FR) < thr) e0 -= FR;
        out.push([Math.max(at, s0 - 3 * FR), Math.min(end, e0 + 3 * FR)]);
      }
      at = end;
    }
    return out;
  }

  async function run(which, a, opts) {
    var asr = await load(which, opts.onProgress), segs = [], B = blocks(a), total = a.length / SR;
    for (var b = 0; b < B.length; b++) {
      if (opts.signal && opts.signal.aborted) break;
      if (opts.onProgress) opts.onProgress({ phase: 'transcribe', model: MODELS[which].name, done: B[b][0] / SR, total: total });
      var r = await asr(a.slice(B[b][0], B[b][1]));
      var t = String(r && r.text || '').replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();   // "[BLANK_AUDIO]", "(wind)"
      if (t) segs.push({ text: t, start: B[b][0] / SR, end: B[b][1] / SR });
    }
    return { text: segs.map(function (s) { return s.text; }).join(' ').replace(/\s+/g, ' ').trim(), segments: segs, model: MODELS[which].name, seconds: total, stopped: !!(opts.signal && opts.signal.aborted) };
  }

  async function transcribe(blob, opts) {
    opts = opts || {};
    if (opts.onProgress) opts.onProgress({ phase: 'audio' });
    var a = await audio16k(blob), e = 0, step = Math.max(1, Math.floor(a.length / 200000));
    for (var i = 0; i < a.length; i += step) e += a[i] * a[i];
    if (!a.length || Math.sqrt(e / (a.length / step)) < 0.002) return { silent: true };
    var which = pick(opts.pref);
    try { return await run(which, a, opts); }
    catch (err) {
      if (which !== 'base') throw err;
      if (opts.onProgress) opts.onProgress({ phase: 'fallback', from: 'Base', to: 'Tiny', reason: String(err && err.message || err) });
      return await run('tiny', a, opts);      // Base wouldn't load or ran out of memory on this phone
    }
  }

  global.AOGSpeech = { transcribe: transcribe, pick: pick, MODELS: MODELS, LIB: LIB };
})(window);
