/**
 * V2A-1 sound effects, synthesised live with the Web Audio API (no audio files).
 *   paper  band-passed white noise ~120 ms (era / year turn)
 *   pin    220 Hz sine, fast decay ~80 ms (pin lands)
 *   seal   80 Hz thump + short noise ~180 ms (wax seal on a close hit)
 *   reel   low-passed noise bed for the timelapse (start / stop)
 *   chime  V4 CP5 streak flame: soft sine, one pentatonic step higher per streak level
 * The AudioContext is created on the first user gesture only. Default on at about -18 dB; the mute
 * toggle (top-right map tools) is stored in localStorage.
 * New file (not upstream code). GPL-3.0, see LICENSE.
 */
(function (root) {
  'use strict';

  const KEY = 'pp.sfx_muted';
  const MASTER_DB = -18;
  const dbToGain = (db) => Math.pow(10, db / 20);

  // Pure envelope helper (unit-tested): gain at time t (s) for attack a, decay d.
  function envelope(t, a, d) {
    if (t < 0) return 0;
    if (t < a) return t / a;
    return Math.exp(-(t - a) / Math.max(1e-4, d / 5));
  }

  let ctx = null;
  let master = null;
  let noiseBuf = null;
  let reel = null;

  function storage() {
    try { return root.localStorage; } catch (_) { return null; }
  }

  function isMuted() {
    const s = storage();
    try { return Boolean(s && s.getItem(KEY) === '1'); } catch (_) { return false; }
  }

  function setMuted(on) {
    const s = storage();
    try { if (s) s.setItem(KEY, on ? '1' : '0'); } catch (_) {}
    if (on) stopReel();
    if (master) master.gain.value = on ? 0 : dbToGain(MASTER_DB);
  }

  function ensure() {
    if (ctx) return ctx;
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    try { ctx = new AC(); } catch (_) { return null; }
    master = ctx.createGain();
    master.gain.value = isMuted() ? 0 : dbToGain(MASTER_DB);
    master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const ch = noiseBuf.getChannelData(0);
    let seed = 12345;
    for (let i = 0; i < ch.length; i++) {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      ch[i] = (seed / 4294967296) * 2 - 1;
    }
    return ctx;
  }

  // Unlocks on the first real gesture (browsers keep an AudioContext suspended until then).
  let unlocked = false;
  function unlock() {
    if (unlocked) return;
    unlocked = true;
    const c = ensure();
    if (c && c.state === 'suspended') c.resume().catch(() => {});
  }

  function noise(dur) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = dur > 0.9;
    return src;
  }

  // V4 CP5 streak chime: a soft sine on a rising pentatonic step (2x = C5 ... 5x = A5).
  const CHIME_HZ = [523.25, 587.33, 659.25, 783.99, 880];
  function chimeHz(step) {
    const i = Math.min(CHIME_HZ.length - 1, Math.max(0, (Math.floor(Number(step)) || 2) - 2));
    return CHIME_HZ[i];
  }

  function play(kind, step) {
    if (!unlocked || isMuted()) return false;
    const c = ensure();
    if (!c || c.state !== 'running') return false;
    const t0 = c.currentTime + 0.005;
    const out = c.createGain();
    out.connect(master);
    const env = (g, a, d, peak) => {
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(peak, t0 + a);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + d);
    };
    if (kind === 'paper') {
      const n = noise(0.12);
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2400, t0);
      bp.frequency.linearRampToValueAtTime(1200, t0 + 0.12);
      bp.Q.value = 0.8;
      n.connect(bp).connect(out);
      env(out, 0.01, 0.11, 0.7);
      n.start(t0, Math.random() * 0.5, 0.14);
    } else if (kind === 'pin') {
      const o = c.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(220, t0);
      o.frequency.exponentialRampToValueAtTime(150, t0 + 0.08);
      o.connect(out);
      env(out, 0.004, 0.08, 0.9);
      o.start(t0);
      o.stop(t0 + 0.1);
    } else if (kind === 'seal') {
      const o = c.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(80, t0);
      o.frequency.exponentialRampToValueAtTime(52, t0 + 0.18);
      const og = c.createGain();
      o.connect(og).connect(out);
      env(og, 0.005, 0.18, 1);
      const n = noise(0.06);
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 900;
      const ng = c.createGain();
      n.connect(lp).connect(ng).connect(out);
      env(ng, 0.002, 0.05, 0.5);
      out.gain.value = 1;
      o.start(t0);
      o.stop(t0 + 0.2);
      n.start(t0, 0.2, 0.07);
    } else if (kind === 'chime') {
      const o = c.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(chimeHz(step), t0);
      o.connect(out);
      env(out, 0.01, 0.32, 0.35);
      o.start(t0);
      o.stop(t0 + 0.36);
    } else return false;
    setTimeout(() => out.disconnect(), 400);
    return true;
  }

  function startReel() {
    if (!unlocked || isMuted() || reel) return false;
    const c = ensure();
    if (!c || c.state !== 'running') return false;
    const n = noise(2);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 380;
    const g = c.createGain();
    g.gain.setValueAtTime(0, c.currentTime);
    g.gain.linearRampToValueAtTime(0.35, c.currentTime + 0.6);
    n.connect(lp).connect(g).connect(master);
    n.start();
    reel = { n, g };
    return true;
  }

  function stopReel() {
    if (!reel || !ctx) return;
    const { n, g } = reel;
    reel = null;
    try {
      g.gain.cancelScheduledValues(ctx.currentTime);
      g.gain.setValueAtTime(g.gain.value, ctx.currentTime);
      g.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.3);
      n.stop(ctx.currentTime + 0.35);
    } catch (_) {}
  }

  const PP_SFX = { KEY, MASTER_DB, CHIME_HZ, chimeHz, dbToGain, envelope, isMuted, setMuted, unlock, play, startReel, stopReel };
  if (typeof module !== 'undefined' && module.exports) module.exports = PP_SFX;
  if (typeof window === 'undefined') return;
  root.PP_SFX = PP_SFX;
  for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, unlock, { capture: true, passive: true });
})(typeof window !== 'undefined' ? window : globalThis);
