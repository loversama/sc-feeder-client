/**
 * The two scripts that run in the hidden capture window (bodycam-manager.ts; the Windows memory probe in
 * test/bodycam/memory-probe runs the same ones).
 *
 * `fresh` (Windows, one kept stream): the frames are read one by one and each picture says how old its frame is, so a
 * stream that has stopped delivering (window minimised, hung, gone) never yields its last picture again. Without it
 * (Linux, a stream per live view) a video element shows the stream.
 */

/** A frame older than this is not sent. At one frame a second a working stream is never this far behind. */
export const MAX_FRAME_AGE_MS = 3000;

export function startScript(sourceId: string, fps: number, size: { width: number; height: number }, fresh: boolean): string {
  const show = fresh
    ? `const reader = new MediaStreamTrackProcessor({ track: stream.getVideoTracks()[0] }).readable.getReader();
      let first; const arrived = new Promise((r) => (first = r));
      (async () => { for (;;) { const r = await reader.read().catch(() => null); if (!r || r.done) break; window.__bc.frame?.close(); window.__bc.frame = r.value; window.__bc.at = performance.now(); first(); } })();
      await arrived;`
    : `const v = document.createElement('video'); v.muted = true; v.srcObject = stream; await v.play(); window.__bc.v = v;`;
  return `(async () => {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: ${JSON.stringify(sourceId)}, maxFrameRate: ${Math.round(fps)} } } })
        // the kind of refusal is in the name, which would be lost on the way back
        .catch((e) => { throw new Error(e.name + ': ' + e.message); });
      const c = document.createElement('canvas'); c.width = ${size.width}; c.height = ${size.height};
      window.__bc = { stream, c, ctx: c.getContext('2d'), ended: false, frame: null, at: 0, v: null };
      // The window closed / capture was revoked: never keep sending the last (frozen) frame.
      stream.getVideoTracks().forEach((t) => t.addEventListener('ended', () => { window.__bc.ended = true; }));
      ${show}
    })()`;
}

/**
 * Evaluates to a JPEG data URL, 'ended', 'stale' or null (no picture yet). `bars`: exactly `size` with black bars,
 * otherwise the source's own shape within `size`.
 */
export function drawScript(quality: number, size: { width: number; height: number }, bars: boolean): string {
  return `(() => { const b = window.__bc; if (!b) return null; if (b.ended) return 'ended';
      if (!b.v && (!b.frame || performance.now() - b.at > ${MAX_FRAME_AGE_MS})) return 'stale';
      const s = b.v || b.frame, vw = b.v ? b.v.videoWidth : s.displayWidth, vh = b.v ? b.v.videoHeight : s.displayHeight; if (!vw || !vh) return null;
      // keep the game's aspect ratio: black bars instead of stretching
      const k = Math.min(${size.width} / vw, ${size.height} / vh), dw = Math.round(vw * k), dh = Math.round(vh * k);
      const cw = ${bars ? size.width : 'dw'}, ch = ${bars ? size.height : 'dh'};
      if (b.c.width !== cw || b.c.height !== ch) { b.c.width = cw; b.c.height = ch; }
      b.ctx.fillStyle = '#000'; b.ctx.fillRect(0, 0, cw, ch);
      b.ctx.drawImage(s, Math.round((cw - dw) / 2), Math.round((ch - dh) / 2), dw, dh);
      return b.c.toDataURL('image/jpeg', ${(quality / 100).toFixed(2)}); })()`;
}

/**
 * The top right corner of the kept stream's newest frame at the frame's own size, one byte a pixel (the smallest of
 * the three colours), base64, for reading the game's position text; null when there is none that fresh.
 */
export function cornerScript(width: number, height: number, maxAgeMs: number): string {
  return `(() => { const b = window.__bc; if (!b || b.ended || !b.frame || performance.now() - b.at > ${maxAgeMs}) return null;
      const f = b.frame, fw = f.displayWidth, fh = f.displayHeight, w = Math.min(${width}, fw), h = Math.min(${height}, fh);
      if (!w || !h) return null;
      const c = (b.corner ??= document.createElement('canvas')); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      const ctx = c.getContext('2d', { willReadFrequently: true }); ctx.drawImage(f, fw - w, 0, w, h, 0, 0, w, h);
      const rgba = ctx.getImageData(0, 0, w, h).data, out = new Uint8Array(w * h);
      for (let i = 0, j = 0; i < out.length; i++, j += 4) out[i] = Math.min(rgba[j], rgba[j + 1], rgba[j + 2]);
      let s = ''; for (let i = 0; i < out.length; i += 32768) s += String.fromCharCode.apply(null, out.subarray(i, i + 32768));
      return { width: w, height: h, full: [fw, fh], data: btoa(s), age: performance.now() - b.at }; })()`;
}
