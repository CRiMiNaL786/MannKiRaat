import * as THREE from 'three';
import { CharacterAnimator, fitModel, ScareView } from './characters.js';
let scareView = null;

    // =========================================================================
    // 0. RUNTIME ERROR BANNER
    // =========================================================================
    const errBanner = document.getElementById('runtime-error-banner');
    const errText = document.getElementById('runtime-error-text');
    function showRuntimeError(msg) {
      errText.textContent = String(msg || 'Unknown error');
      errBanner.classList.remove('hidden');
    }
    window.addEventListener('error', (e) => showRuntimeError(e.message || 'Script error'));
    window.addEventListener('unhandledrejection', (e) => showRuntimeError(e.reason?.message || e.reason || 'Promise rejected'));
    document.getElementById('btn-dismiss-error').addEventListener('click', () => errBanner.classList.add('hidden'));

    // =========================================================================
    // 1. GLOBAL STATE & WEB AUDIO SYNTH SFX ENGINE
    // =========================================================================
    const isTouchCapable = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
    let touchUIEnabled = true;
    let gameState = 'disclaimer';

    class SoundEngine {
      constructor() { this.ctx = null; this.muted = false; }
      unlock() {
        try {
          if (!this.ctx) {
            const AC = window.AudioContext || window.webkitAudioContext;
            if (AC) this.ctx = new AC();
          }
          if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
        } catch (e) {}
      }
      setMuted(m) { this.muted = m; }
      tone(freq, type, dur, vol = 0.12, endFreq = null) {
        if (this.muted || !this.ctx) return;
        try {
          const t = this.ctx.currentTime;
          const osc = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          osc.type = type;
          osc.frequency.setValueAtTime(freq, t);
          if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
          g.gain.setValueAtTime(vol, t);
          g.gain.exponentialRampToValueAtTime(0.001, t + dur);
          osc.connect(g); g.connect(this.ctx.destination);
          osc.start(t); osc.stop(t + dur);
        } catch (e) {}
      }
      playClick() { this.tone(680, 'triangle', 0.05, 0.08, 420); }
      playCreak() { this.tone(175, 'sawtooth', 0.24, 0.06, 90); }
      playFootstep(sprint, vol = 0.08) { this.tone(sprint ? 115 : 82, 'sine', 0.07, vol, 38); }
      playHeartbeat(intensity) { this.tone(58, 'sine', 0.15, 0.06 + intensity * 0.2, 32); }
      playPickupChime() {
        this.tone(523, 'triangle', 0.11, 0.12);
        setTimeout(() => this.tone(659, 'triangle', 0.13, 0.12), 85);
        setTimeout(() => this.tone(784, 'triangle', 0.2, 0.14), 170);
      }
      playSafeChime() {
        this.tone(440, 'sine', 0.14, 0.1);
        setTimeout(() => this.tone(660, 'sine', 0.2, 0.1), 100);
      }
      playChaseSting() { this.tone(185, 'sawtooth', 0.38, 0.16, 72); }
      playCameraShutter(hit) {
        this.tone(1450, 'square', 0.04, 0.11, 280);
        if (hit) setTimeout(() => this.tone(880, 'triangle', 0.22, 0.14, 1320), 60);
      }
      playJumpscare() {
        this.tone(110, 'sawtooth', 0.8, 0.28, 42);
        this.tone(520, 'square', 0.65, 0.22, 130);
        setTimeout(() => this.tone(860, 'sawtooth', 0.4, 0.18, 220), 90);
      }
      playWhatsAppPing() {
        this.tone(920, 'sine', 0.08, 0.09);
        setTimeout(() => this.tone(1240, 'sine', 0.12, 0.09), 75);
      }
    }
    const sound = new SoundEngine();

    // =========================================================================
    // 2. MITRAMAN VOICE ENGINE (Web Audio + HTMLAudio Fallback)
    // =========================================================================
    const VOICE_CONFIG = {
      patrol: {
        label: 'Patrol / Shloka', priority: 1, cooldown: 8.0, spatial: true,
        expectedPath: 'audio/patrol1.m4a',
        files: ['./audio/patrol1.m4a', './audio/patrol1.mp3', './patrol1.m4a', './patrol1.mp3'],
        subtitle: 'Angena gatram, nayanena vaktram, nyayena rajyam, lavanena bhojyam...'
      },
      chase: {
        label: 'Spotting / Chase', priority: 2, cooldown: 6.0, spatial: true,
        expectedPath: 'audio/chase1.mp3',
        files: ['./audio/chase1.mp3', './audio/chase1.m4a', './chase1.mp3'],
        subtitle: 'Amaan beta, bhaag kahan rahe ho? Aur koi sawaal?'
      },
      giveup: {
        label: 'Safe Room / Give Up', priority: 3, cooldown: 5.0, spatial: true,
        expectedPath: 'audio/giveup1.mp3',
        files: ['./audio/giveup1.mp3', './audio/giveup1.m4a', './giveup1.mp3', './giveup1.m4a'],
        subtitle: 'Zyada se zyada ye mera kya kar lenge bhai? Hum to fakeer aadmi hain, jhola leke chal padenge ji!'
      },
      pose: {
        label: 'Camera Flash Pose', priority: 4, cooldown: 1.5, spatial: false,
        expectedPath: 'audio/pose1.mp3',
        files: ['./audio/pose1.mp3', './audio/pose1.m4a', './pose1.mp3'],
        subtitle: 'Amaan! Angle sahi rakho bhai! Left profile best hai, ek aur click! 📸'
      },
      caught: {
        label: 'Jumpscare Catch', priority: 5, cooldown: 1.0, spatial: false,
        expectedPath: 'audio/caught1.mp3',
        files: ['./audio/caught1.mp3', './audio/caught1.m4a', './caught1.mp3'],
        subtitle: 'Ghee khatam! Aur koi sawaal?'
      }
    };

    class MitramanVoiceEngine {
      constructor() {
        this.masterVol = 1.0;
        this.activeCategory = null; this.activePriority = 0; this.isPlaying = false;
        this.currentSource = null; this.currentGain = null;
        this.fallbackAudio = new Audio();
        this.lastPlayed = {}; this.slots = {};
        Object.keys(VOICE_CONFIG).forEach(cat => {
          this.lastPlayed[cat] = -99;
          this.slots[cat] = { url: null, arrayBuffer: null, audioBuffer: null, sourceType: 'none' };
        });
        this.fallbackAudio.addEventListener('ended', () => this._clearActive());
        this.fallbackAudio.addEventListener('error', () => this._clearActive());
        setTimeout(() => this.probeAll(), 150);
      }
      _clearActive() {
        this.isPlaying = false; this.activeCategory = null; this.activePriority = 0;
        this.currentSource = null; this.currentGain = null;
      }
      unlock() {
        sound.unlock();
        Object.keys(this.slots).forEach(cat => {
          const s = this.slots[cat];
          if (s.arrayBuffer && !s.audioBuffer && sound.ctx) this._decodeSlot(cat);
        });
      }
      async _decodeSlot(cat) {
        const s = this.slots[cat];
        if (!s.arrayBuffer || !sound.ctx) return;
        try { s.audioBuffer = await sound.ctx.decodeAudioData(s.arrayBuffer.slice(0)); }
        catch (e) { s.audioBuffer = null; }
      }
      async probeAll() {
        for (const [cat, cfg] of Object.entries(VOICE_CONFIG)) {
          if (this.slots[cat].sourceType === 'local') continue;
          let found = false;
          for (const url of cfg.files) {
            try {
              const res = await fetch(url);
              if (res.ok) {
                const buf = await res.arrayBuffer();
                if (buf && buf.byteLength > 256) {
                  this.slots[cat] = { url, arrayBuffer: buf, audioBuffer: null, sourceType: 'github' };
                  if (sound.ctx) await this._decodeSlot(cat);
                  found = true; break;
                }
              }
            } catch (e) {}
          }
          if (!found && this.slots[cat].sourceType !== 'local') {
            this.slots[cat] = { url: null, arrayBuffer: null, audioBuffer: null, sourceType: 'none' };
          }
          if (!document.getElementById('modal-voices').classList.contains('hidden')) renderVoiceModal();
        }
      }
      async setLocalFile(cat, file) {
        if (!file) return;
        sound.unlock();
        const blobUrl = URL.createObjectURL(file);
        const buf = await file.arrayBuffer();
        this.slots[cat] = { url: blobUrl, name: file.name, arrayBuffer: buf, audioBuffer: null, sourceType: 'local' };
        await this._decodeSlot(cat);
        renderVoiceModal();
      }
      computeVolume(cat, dist) {
        if (sound.muted || this.masterVol <= 0) return 0;
        const cfg = VOICE_CONFIG[cat];
        if (!cfg || !cfg.spatial) return this.masterVol;
        if (dist <= 4) return this.masterVol;
        if (dist >= 24) return 0.12 * this.masterVol;
        return (1 - ((dist - 4) / 20) * 0.88) * this.masterVol;
      }
      updateSpatialVolume(dist) {
        if (!this.isPlaying || !this.activeCategory) return;
        const vol = Math.max(0, Math.min(1, this.computeVolume(this.activeCategory, dist)));
        if (this.currentGain && sound.ctx) this.currentGain.gain.setTargetAtTime(vol, sound.ctx.currentTime, 0.04);
        else this.fallbackAudio.volume = vol;
      }
      play(cat, dist = 0, forceTest = false) {
        const cfg = VOICE_CONFIG[cat], slot = this.slots[cat];
        if (!cfg || !slot || !slot.url) return false;
        const now = performance.now() / 1000;
        if (!forceTest) {
          if (this.isPlaying && cfg.priority <= this.activePriority) return false;
          if (now - (this.lastPlayed[cat] || -99) < cfg.cooldown) return false;
        }
        sound.unlock(); this.stop();
        this.lastPlayed[cat] = now; this.activeCategory = cat; this.activePriority = cfg.priority; this.isPlaying = true;
        const vol = Math.max(0, Math.min(1, forceTest ? this.masterVol : this.computeVolume(cat, dist)));

        if (sound.ctx && slot.audioBuffer) {
          try {
            if (sound.ctx.state === 'suspended') sound.ctx.resume();
            const src = sound.ctx.createBufferSource();
            src.buffer = slot.audioBuffer;
            const gain = sound.ctx.createGain();
            gain.gain.value = vol;
            src.connect(gain); gain.connect(sound.ctx.destination);
            src.onended = () => { if (this.currentSource === src) this._clearActive(); };
            this.currentSource = src; this.currentGain = gain;
            src.start(0); return true;
          } catch (e) {}
        }
        try {
          this.fallbackAudio.src = slot.url; this.fallbackAudio.currentTime = 0; this.fallbackAudio.volume = vol;
          const p = this.fallbackAudio.play();
          if (p && p.catch) p.catch(() => this._clearActive());
          return true;
        } catch (e) { this._clearActive(); return false; }
      }
      stop() {
        if (this.currentSource) { try { this.currentSource.stop(); } catch (e) {} }
        try { this.fallbackAudio.pause(); this.fallbackAudio.currentTime = 0; } catch (e) {}
        this._clearActive();
      }
    }
    const voiceEngine = new MitramanVoiceEngine();

    function renderVoiceModal() {
      const list = document.getElementById('voice-slots-list');
      list.innerHTML = '';
      Object.entries(VOICE_CONFIG).forEach(([cat, cfg]) => {
        const slot = voiceEngine.slots[cat];
        const loaded = slot && slot.url;
        let statusHTML = '<span class="px-2 py-0.5 rounded-full bg-red-950/70 border border-red-700/60 text-red-300 text-[10px] font-bold mono">❌ Not found</span>';
        let pathText = cfg.expectedPath;
        if (slot.sourceType === 'local') {
          statusHTML = '<span class="px-2 py-0.5 rounded-full bg-sky-500/20 border border-sky-400/50 text-sky-300 text-[10px] font-bold mono">✅ Local File</span>';
          pathText = slot.name || 'Local audio file';
        } else if (slot.sourceType === 'github') {
          statusHTML = '<span class="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 text-[10px] font-bold mono">✅ Loaded</span>';
          pathText = slot.url;
        }
        const row = document.createElement('div');
        row.className = 'bg-zinc-900/80 border border-zinc-800 rounded-xl p-2.5 flex flex-col gap-2';
        row.innerHTML = `
          <div class="flex items-center justify-between gap-2">
            <div class="min-w-0">
              <div class="text-xs font-black text-white">${cfg.label}</div>
              <div class="text-[10px] mono text-zinc-400 truncate">${pathText}</div>
            </div>
            ${statusHTML}
          </div>
          <div class="flex items-center gap-2">
            <button data-test="${cat}" class="px-3 py-1.5 rounded-lg text-[11px] font-bold mono ${loaded ? 'bg-emerald-600 hover:bg-emerald-500 text-white' : 'bg-zinc-800 text-zinc-500 cursor-not-allowed'}" ${loaded ? '' : 'disabled'}>▶ Test</button>
            <label class="flex-1 text-center px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-amber-300 text-[11px] font-bold cursor-pointer">
              📂 Pick File (.mp3/.m4a/.wav)
              <input type="file" accept="audio/*,.mp3,.m4a,.wav,.ogg" data-pick="${cat}" class="hidden" />
            </label>
          </div>
        `;
        list.appendChild(row);
      });
      list.querySelectorAll('[data-test]').forEach(btn => {
        btn.addEventListener('click', () => { sound.unlock(); voiceEngine.unlock(); voiceEngine.play(btn.dataset.test, 0, true); });
      });
      list.querySelectorAll('[data-pick]').forEach(inp => {
        inp.addEventListener('change', (e) => { if (e.target.files && e.target.files[0]) voiceEngine.setLocalFile(inp.dataset.pick, e.target.files[0]); });
      });
    }

    // =========================================================================
    // 3. CRISP 512x512 PROCEDURAL TEXTURES & SCARY JUMPSCARE PORTRAIT
    // =========================================================================
    function makeHorrorWallTex() {
      const c = document.createElement('canvas'); c.width = 512; c.height = 512;
      const g = c.getContext('2d');
      const grad = g.createLinearGradient(0, 0, 0, 290);
      grad.addColorStop(0, '#a89f8c');
      grad.addColorStop(0.2, '#d6cebc');
      grad.addColorStop(0.85, '#c6bda8');
      grad.addColorStop(1, '#988f7b');
      g.fillStyle = grad; g.fillRect(0, 0, 512, 290);
      for (let i = 0; i < 500; i++) {
        g.fillStyle = i % 2 ? 'rgba(60,50,38,0.06)' : 'rgba(255,250,235,0.05)';
        g.fillRect((i * 73) % 512, (i * 41) % 280, 14, 6);
      }
      g.fillStyle = '#3b2415'; g.fillRect(0, 0, 512, 24);
      g.fillStyle = '#c99b45'; g.fillRect(0, 24, 512, 6);
      g.fillStyle = '#d4a13e'; g.fillRect(0, 286, 512, 10);
      g.fillStyle = '#4e2f1b'; g.fillRect(0, 296, 512, 216);
      for (let x = 0; x < 512; x += 64) {
        g.fillStyle = '#3b2213'; g.fillRect(x, 296, 6, 216);
        g.strokeStyle = '#684027'; g.lineWidth = 3; g.strokeRect(x + 12, 314, 44, 168);
        g.strokeStyle = '#2d180d'; g.lineWidth = 2; g.strokeRect(x + 16, 318, 36, 160);
      }
      g.fillStyle = '#24130a'; g.fillRect(0, 492, 512, 20);
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }

    function makeFloorTex(mode) {
      const c = document.createElement('canvas'); c.width = 256; c.height = 256;
      const g = c.getContext('2d');
      if (mode === 'canteen') {
        g.fillStyle = '#3c424d'; g.fillRect(0, 0, 256, 256);
        g.fillStyle = '#8b9098'; g.fillRect(0, 0, 128, 128); g.fillRect(128, 128, 128, 128);
        g.strokeStyle = '#1f232a'; g.lineWidth = 5;
        g.strokeRect(2, 2, 124, 124); g.strokeRect(130, 2, 124, 124);
        g.strokeRect(2, 130, 124, 124); g.strokeRect(130, 130, 124, 124);
      } else if (mode === 'carpet') {
        g.fillStyle = '#7a151a'; g.fillRect(0, 0, 256, 256);
        g.fillStyle = '#e5b24c'; g.fillRect(10, 0, 10, 256); g.fillRect(236, 0, 10, 256);
        g.fillStyle = '#a81f24'; g.fillRect(26, 0, 204, 256);
        g.strokeStyle = 'rgba(229,178,76,0.4)'; g.lineWidth = 3;
        g.strokeRect(36, 8, 184, 240);
      } else if (mode === 'stone') {
        g.fillStyle = '#262930'; g.fillRect(0, 0, 256, 256);
        g.fillStyle = '#323640'; g.fillRect(2, 2, 124, 124); g.fillRect(130, 130, 124, 124);
        g.strokeStyle = '#17191f'; g.lineWidth = 4; g.strokeRect(0, 0, 256, 256);
      } else if (mode === 'safe') {
        g.fillStyle = '#065f46'; g.fillRect(0, 0, 256, 256);
        g.fillStyle = '#059669'; g.fillRect(0, 0, 128, 128); g.fillRect(128, 128, 128, 128);
        g.strokeStyle = '#34d399'; g.lineWidth = 4; g.strokeRect(4, 4, 248, 248);
      } else {
        g.fillStyle = '#472c1b'; g.fillRect(0, 0, 256, 256);
        for (let y = 0; y < 256; y += 32) {
          g.fillStyle = y % 64 ? '#593722' : '#3b2416';
          g.fillRect(0, y, 256, 30);
        }
      }
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }

    function makeCupboardTex() {
      // Subtle, deterministic walnut grain. No icon, instruction or luminous sign.
      const c = document.createElement('canvas'); c.width = 128; c.height = 256;
      const g = c.getContext('2d');
      g.fillStyle = '#765331'; g.fillRect(0, 0, 128, 256);
      for (let x = 0; x < 128; x++) {
        const grain = Math.sin(x * .38) * .11 + Math.sin(x * 1.31) * .045 + Math.cos(x * .065) * .08;
        g.fillStyle = grain > 0 ? `rgba(225,185,125,${grain})` : `rgba(32,14,6,${-grain})`;
        g.fillRect(x, 0, 1, 256);
      }
      for (let i = 0; i < 38; i++) {
        const x=(i*37.71)%128, y=(i*83.9)%256;
        g.fillStyle='rgba(43,25,13,.12)'; g.fillRect(x,y,.6,14+(i%6)*12);
      }
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }

    function makePosterTex(line1, line2, line3, code, bg = '#dfd6bf', fg = '#1c1917', accent = '#991b1b') {
      const c = document.createElement('canvas'); c.width = 512; c.height = 320;
      const g = c.getContext('2d');
      g.fillStyle = bg; g.fillRect(0, 0, 512, 320);
      g.strokeStyle = accent; g.lineWidth = 10; g.strokeRect(12, 12, 488, 296);
      g.fillStyle = accent; g.font = 'bold 34px Inter, sans-serif'; g.textAlign = 'center';
      g.fillText(line1, 256, 82);
      g.fillStyle = fg; g.font = 'bold 34px Inter, sans-serif';
      g.fillText(line2, 256, 152);
      g.font = 'italic 25px Inter, sans-serif';
      g.fillText(line3, 256, 208);
      g.fillStyle = fg; g.globalAlpha = 0.65;
      g.font = 'bold 18px JetBrains Mono, monospace';
      g.fillText(code, 256, 276);
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }

    function makePlaqueTex(title, sub, bg = '#12292d', border = '#d4a13e', fg = '#f5e6c8') {
      const c = document.createElement('canvas'); c.width = 512; c.height = 140;
      const g = c.getContext('2d');
      g.fillStyle = bg; g.fillRect(0, 0, 512, 140);
      g.strokeStyle = border; g.lineWidth = 10; g.strokeRect(6, 6, 500, 128);
      g.fillStyle = fg; g.font = '900 42px Inter, sans-serif'; g.textAlign = 'center';
      g.fillText(title, 256, 68, 475);
      g.fillStyle = '#e5b24c'; g.font = 'bold 22px JetBrains Mono, monospace';
      g.fillText(sub, 256, 110, 475);
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }

    function makeBookshelfTex() {
      const c = document.createElement('canvas'); c.width = 256; c.height = 256;
      const g = c.getContext('2d');
      g.fillStyle = '#361f12'; g.fillRect(0, 0, 256, 256);
      const colors = ['#991b1b', '#1d4ed8', '#047857', '#b45309', '#6d28d9', '#c2410c'];
      for (let row = 0; row < 4; row++) {
        const sy = 14 + row * 60;
        g.fillStyle = '#160c07'; g.fillRect(10, sy, 236, 48);
        let x = 14;
        while (x < 236) {
          const bw = 11 + ((x * 7 + row * 13) % 9);
          const bh = 36 + ((x * 3 + row * 5) % 10);
          g.fillStyle = colors[(x + row) % colors.length];
          g.fillRect(x, sy + 48 - bh, bw - 2, bh);
          x += bw;
        }
        g.fillStyle = '#593722'; g.fillRect(6, sy + 48, 244, 8);
      }
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }

    function makeNewspaperBundleTex() {
      const c = document.createElement('canvas'); c.width = 256; c.height = 256;
      const g = c.getContext('2d');
      for (let y = 0; y < 256; y += 32) {
        g.fillStyle = (y / 32) % 2 === 0 ? '#e2dbcc' : '#b89a74';
        g.fillRect(0, y, 256, 30);
        g.fillStyle = '#4a3d30'; g.fillRect(0, y + 30, 256, 2);
      }
      g.fillStyle = '#5c4028'; g.fillRect(122, 0, 12, 256);
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }

    // 512x512 Painted Horror-Caricature Portrait (for Organic Sculpted Head & Jumpscare)
    function drawMitramanFaceCanvas(canvas, intense = false) {
      const w = canvas.width, h = canvas.height;
      const g = canvas.getContext('2d');
      const bg = g.createRadialGradient(w * 0.5, h * 0.45, w * 0.08, w * 0.5, h * 0.5, w * 0.62);
      bg.addColorStop(0, intense ? '#e6d8cc' : '#e2c2a8');
      bg.addColorStop(0.65, intense ? '#a69285' : '#bf977a');
      bg.addColorStop(1, '#5e4435');
      g.fillStyle = bg; g.fillRect(0, 0, w, h);

      // Forehead lines
      g.strokeStyle = intense ? 'rgba(130, 25, 25, 0.55)' : 'rgba(85, 50, 35, 0.32)';
      g.lineWidth = w * 0.01;
      for (let i = 0; i < 3; i++) {
        g.beginPath();
        g.moveTo(w * 0.28, h * (0.24 + i * 0.035));
        g.quadraticCurveTo(w * 0.5, h * (0.26 + i * 0.035), w * 0.72, h * (0.24 + i * 0.035));
        g.stroke();
      }

      // Sunken eye sockets
      g.fillStyle = 'rgba(25, 10, 10, 0.78)';
      g.beginPath(); g.ellipse(w * 0.36, h * 0.45, w * 0.095, h * 0.06, 0.12, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.ellipse(w * 0.64, h * 0.45, w * 0.095, h * 0.06, -0.12, 0, Math.PI * 2); g.fill();

      // Glowing eerie eyes
      [0.36, 0.64].forEach(ex => {
        const eg = g.createRadialGradient(w * ex, h * 0.45, 2, w * ex, h * 0.45, w * 0.06);
        eg.addColorStop(0, '#ffffff');
        eg.addColorStop(0.3, intense ? '#ff2a2a' : '#f97316');
        eg.addColorStop(0.7, '#991b1b');
        eg.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = eg;
        g.beginPath(); g.arc(w * ex, h * 0.45, w * 0.06, 0, Math.PI * 2); g.fill();
      });

      // Furrowed white-grey brows
      g.strokeStyle = '#e5e7eb'; g.lineWidth = w * 0.028; g.lineCap = 'round';
      g.beginPath(); g.moveTo(w * 0.22, h * 0.36); g.lineTo(w * 0.45, h * 0.41); g.stroke();
      g.beginPath(); g.moveTo(w * 0.78, h * 0.36); g.lineTo(w * 0.55, h * 0.41); g.stroke();

      // Sinister toothy grin
      g.fillStyle = '#180808';
      g.beginPath(); g.ellipse(w * 0.5, h * 0.68, w * 0.15, h * (intense ? 0.075 : 0.045), 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#f8f4e6';
      for (let t = -3; t <= 3; t++) {
        g.fillRect(w * (0.484 + t * 0.036), h * 0.65, w * 0.028, h * 0.034);
        if (intense) g.fillRect(w * (0.484 + t * 0.036), h * 0.695, w * 0.028, h * 0.03);
      }

      if (intense) {
        // Extra beard framing for full-screen jumpscare
        g.fillStyle = '#e5e7eb';
        g.beginPath(); g.arc(w * 0.5, h * 0.85, w * 0.38, 0, Math.PI); g.fill();
      }
    }

    function makeMitramanFaceTex() {
      const c = document.createElement('canvas'); c.width = 512; c.height = 512;
      drawMitramanFaceCanvas(c, false);
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }

    function makeKurtaJacketTex() {
      const c = document.createElement('canvas'); c.width = 512; c.height = 512;
      const g = c.getContext('2d');
      // Upper charcoal-saffron Nehru vest
      g.fillStyle = '#3b2b23'; g.fillRect(0, 0, 512, 330);
      // Subtle cloth folds
      for (let x = 0; x < 512; x += 24) {
        g.fillStyle = x % 48 ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.04)';
        g.fillRect(x, 0, 12, 330);
      }
      // Saffron lapel trim & vertical button placket
      g.fillStyle = '#c2410c'; g.fillRect(246, 0, 20, 330);
      g.fillStyle = '#e5e7eb';
      for (let y = 55; y < 300; y += 52) {
        g.beginPath(); g.arc(256, y, 6, 0, Math.PI * 2); g.fill();
      }
      // Pocket square
      g.fillStyle = '#f59e0b'; g.fillRect(170, 95, 34, 16);
      // Lower cream kurta skirt
      g.fillStyle = '#ede7da'; g.fillRect(0, 330, 512, 182);
      for (let x = 0; x < 512; x += 28) {
        g.fillStyle = 'rgba(120,100,80,0.12)'; g.fillRect(x, 330, 10, 182);
      }
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }

    // =========================================================================
    // 4. 41x41 TAMASHA MAHAL MAP & ROOM DEFINITIONS
    // =========================================================================
    const TILE = 4.0;
    const WALL_H = 4.2;
    const MAP = [
      "11111111111111111111E11111111111111111111",
      "1SSSSSS1110000000011011000000001110000001",
      "1SSSSSS1110W000000110110W0000001110000001",
      "1SSSSSS1110000000011011000000001110000001",
      "1SSSSSS1110000000011011000000001110000001",
      "1SSSSSS0110000000011011000000001110000001",
      "11111110111110111111011111011111100000001",
      "11111110000000000000000000000000001111111",
      "11111110000000000000000000000000001111111",
      "11111110011111111111011111111111001111111",
      "11111110013333331111211114444441001111111",
      "100000100133W33311112111144W4441001111111",
      "10000010013333331111211114444441001000001",
      "10000010003333330000200004444440001000001",
      "10000010013333331111211114444441001000001",
      "10000000011111111111211111111111001000001",
      "10000010015555551111211116666661001000001",
      "10000010015555551111211116666661000000001",
      "10000010015555551111M1111666W661001000001",
      "10000010005555550000200006666660001000001",
      "11111110015555551111211116666661001000001",
      "11111110015555551111211116666661001000001",
      "11111110011111111111211111111111001000001",
      "10000010011111111111211111111111001000001",
      "10W00010010000011111211111000001001111111",
      "10000010000000000000200000000000001111111",
      "10000000010000011111211111000001001111111",
      "10000010011111111111211111111111001111111",
      "10000010011111111111W11111111111001111111",
      "10000010011111111111P11111111111001111111",
      "10000010011111111111211111111111001111111",
      "11111110011111111111011111111111001111111",
      "11111110000000000000000000000000001111111",
      "11111110000000000000000000000000001111111",
      "11111111011111111111011111111111101111111",
      "10000000000001110000000001111111101ZZZZZ1",
      "10000000000001110W0000000111111110ZZZZZZ1",
      "1000000000000111000000000111111111ZZZZZZ1",
      "1000000000000111000000000111111111ZZZZZZ1",
      "1000000000000111000000000111111111ZZZZZZ1",
      "11111111111111111111111111111111111111111"
    ];
    const ROWS = MAP.length;
    const COLS = MAP[0].length;

    const ROOMS = {
      central: {
        id: 'central', name: 'CENTRAL CORRIDOR', icon: '🏛️', mapColor: '#45151a',
        desc: 'Narrow marble corridors connecting the mansion rooms.'
      },
      canteen: {
        id: 'canteen', name: 'CANTEEN', icon: '☕', mapColor: '#1f4247',
        desc: 'Tea counters · Serving racks · Grab Chai patti & Doodh!'
      },
      print: {
        id: 'print', name: 'PRINT ROOM', icon: '📰', mapColor: '#1d3b38',
        desc: 'Rotating printing press · Archive stacks · Grab Press Tape!'
      },
      library: {
        id: 'library', name: 'GRAND LIBRARY', icon: '📚', mapColor: '#4a2e1b',
        desc: 'Bookcases · Grandfather clock · Grab Adrak!'
      },
      press: {
        id: 'press', name: 'PRESS HALL', icon: '🎙️', mapColor: '#1e293b',
        desc: 'Velvet VIP seating · Podium · Blinking news camera'
      },
      safe_chai: {
        id: 'safe_chai', name: 'CHAI SAFE ROOM', icon: '🛡️', mapColor: '#047857',
        desc: 'Mitraman blocked · Stamina 2.5×!'
      },
      safe_nocam: {
        id: 'safe_nocam', name: 'NO-CAMERA SAFE ROOM', icon: '🛡️', mapColor: '#047857',
        desc: 'Mitraman blocked · Stamina 2.5×!'
      }
    };

    Object.assign(ROOMS, {"safe_chai": {"id": "safe_chai", "name": "CHAI SAFE ROOM", "icon": "🛡️", "mapColor": "#047857", "desc": "Mitraman blocked · Stamina 2.5×!"}, "bedroom": {"id": "bedroom", "name": "ROYAL BEDROOM", "icon": "🛏️", "mapColor": "#57405c", "desc": "Carved royal bed · Velvet rug · Private wardrobe"}, "office": {"id": "office", "name": "PRIVATE OFFICE", "icon": "🗝️", "mapColor": "#66513a", "desc": "Confidential files · Brass desk · Hiding cupboard"}, "theater": {"id": "theater", "name": "THEATER", "icon": "🎭", "mapColor": "#633447", "desc": "Velvet curtains · Faded royal auditorium"}, "kitchen": {"id": "kitchen", "name": "KITCHEN", "icon": "🍳", "mapColor": "#465b52", "desc": "Steel stove · Sink · Utensil racks"}, "storage": {"id": "storage", "name": "STORAGE ROOM", "icon": "📦", "mapColor": "#62533d", "desc": "Stacked supplies · Archive shelves · Hiding cupboard"}, "generator": {"id": "generator", "name": "GENERATOR ROOM", "icon": "⚡", "mapColor": "#625b35", "desc": "Power cabinets · Warning lamps · Industrial machinery"}, "security": {"id": "security", "name": "SECURITY ROOM", "icon": "📹", "mapColor": "#344e64", "desc": "CCTV consoles · Offline screens · Archive cabinets"}, "courtyard": {"id": "courtyard", "name": "ROYAL COURTYARD", "icon": "🌿", "mapColor": "#36583d", "desc": "Open-air moonlit garden · Planters · Benches · Fountain"}, "safe_nocam": {"id": "safe_nocam", "name": "NO-CAMERA SAFE ROOM", "icon": "🛡️", "mapColor": "#047857", "desc": "Mitraman blocked · Stamina 2.5×!"}});
    const ROOM_BOUNDS = [["library", 10, 10, 14, 16], ["press", 10, 24, 14, 30], ["canteen", 16, 10, 21, 16], ["print", 16, 24, 21, 30], ["safe_chai", 1, 1, 5, 6], ["bedroom", 1, 10, 5, 17], ["office", 1, 23, 5, 30], ["theater", 1, 34, 6, 39], ["kitchen", 11, 1, 19, 5], ["storage", 23, 1, 30, 5], ["generator", 35, 1, 39, 12], ["security", 35, 16, 39, 24], ["courtyard", 12, 35, 23, 39], ["safe_nocam", 35, 34, 39, 39]];
    function getRoomByCell(r,c) {
      for (const [id,r1,c1,r2,c2] of ROOM_BOUNDS) if(r>=r1 && r<=r2 && c>=c1 && c<=c2) return ROOMS[id];
      if(r===13&&c>=17&&c<=19)return ROOMS.library;
      if(r===13&&c>=21&&c<=23)return ROOMS.press;
      if(r===19&&c>=17&&c<=19)return ROOMS.canteen;
      if(r===19&&c>=21&&c<=23)return ROOMS.print;
      return ROOMS.central;
    }

    // [room, insideRow, insideColumn, outwardRow, outwardColumn].
    // One proper doorway per entrance; four inner doors sit at the corridor mouth.
    const DOOR_LAYOUT = [
      ['library',13,19,0,1],['library',13,10,0,-1],
      ['press',13,21,0,-1],['press',13,30,0,1],
      ['canteen',19,19,0,1],['canteen',19,10,0,-1],
      ['print',19,21,0,-1],['print',19,30,0,1],
      ['safe_chai',5,6,0,1],['bedroom',5,13,1,0],['office',5,26,1,0],
      ['theater',6,34,0,-1],['kitchen',15,5,0,1],['storage',26,5,0,1],
      ['generator',35,8,-1,0],['security',35,20,-1,0],
      ['courtyard',17,35,0,-1],['safe_nocam',36,34,0,-1]
    ];
    const roomDoors=[];
    const DOOR_HALF_OPENING=1.20, DOOR_LEAF_WIDTH=1.185, DOOR_DEPTH=.115;
    function gridToWorld(r, c, out) {
      out.x = (c - COLS * 0.5 + 0.5) * TILE;
      out.z = (r - ROWS * 0.5 + 0.5) * TILE;
      return out;
    }
    function worldToGrid(x, z, out) {
      out.c = Math.floor(x / TILE + COLS * 0.5);
      out.r = Math.floor(z / TILE + ROWS * 0.5);
      return out;
    }
    function isWall(r, c) {
      if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return true;
      return MAP[r][c] === '1';
    }
    function isSafeCell(r, c) {
      if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return false;
      const ch = MAP[r][c];
      return ch === 'S' || ch === 'Z';
    }
    function collidesWall(x, z, rad = 0.5, blocksEnemySafe = false) {
      const cMin = Math.floor((x - rad) / TILE + COLS * 0.5);
      const cMax = Math.floor((x + rad) / TILE + COLS * 0.5);
      const rMin = Math.floor((z - rad) / TILE + ROWS * 0.5);
      const rMax = Math.floor((z + rad) / TILE + ROWS * 0.5);
      for (let r = rMin; r <= rMax; r++) {
        for (let c = cMin; c <= cMax; c++) {
          if (isWall(r, c)) return true;
          if (blocksEnemySafe && isSafeCell(r, c)) return true;
          const objects=palaceObstacles.get(r*COLS+c);
          if(objects) for(const o of objects){
            const dx=x-Math.max(o.x0,Math.min(x,o.x1)),dz=z-Math.max(o.z0,Math.min(z,o.z1));
            if(dx*dx+dz*dz<rad*rad)return true;
          }
        }
      }
      return roomDoors.some(d=>doorLeafHits(d,x,z,rad));
    }
    function hasLOS(x1, z1, x2, z2) {
      // Closed and moving door leaves interrupt sight as well as movement.
      if(roomDoors.some(d=>doorBlocksSegment(d,x1,z1,x2,z2)))return false;
      const dx = x2 - x1, dz = z2 - z1;
      const dist = Math.hypot(dx, dz);
      const steps = Math.ceil(dist / 0.75);
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const c = Math.floor((x1 + dx * t) / TILE + COLS * 0.5);
        const r = Math.floor((z1 + dz * t) / TILE + ROWS * 0.5);
        if (isWall(r, c)) return false;
      }
      return true;
    }

    // 2D Grid BFS Pathfinding
    const bfsVisited = new Int32Array(ROWS * COLS);
    const bfsParent = new Int32Array(ROWS * COLS);
    const bfsQueue = new Int32Array(ROWS * COLS);
    let bfsStamp = 1;
    function getNextStepBFS(sr, sc, tr, tc) {
      if (sr === tr && sc === tc) return null;
      bfsStamp++;
      let head = 0, tail = 0;
      const startIdx = sr * COLS + sc, targetIdx = tr * COLS + tc;
      bfsQueue[tail++] = startIdx; bfsVisited[startIdx] = bfsStamp; bfsParent[startIdx] = -1;
      const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
      let found = false;
      while (head < tail) {
        const curr = bfsQueue[head++];
        if (curr === targetIdx) { found = true; break; }
        const cr = (curr / COLS) | 0, cc = curr % COLS;
        for (let i = 0; i < 4; i++) {
          const nr = cr + dirs[i][0], nc = cc + dirs[i][1];
          if (!isWall(nr, nc) && !isSafeCell(nr, nc)) {
            const nIdx = nr * COLS + nc;
            if (bfsVisited[nIdx] !== bfsStamp) {
              bfsVisited[nIdx] = bfsStamp; bfsParent[nIdx] = curr; bfsQueue[tail++] = nIdx;
            }
          }
        }
      }
      if (!found) return null;
      let cur = targetIdx;
      while (bfsParent[cur] !== startIdx && bfsParent[cur] !== -1) cur = bfsParent[cur];
      return { r: (cur / COLS) | 0, c: cur % COLS };
    }

    // =========================================================================
    // 5. IN-GAME SMARTPHONE (WHATSAPP & NEWS EDITOR)
    // =========================================================================
    const phoneState = {
      activeChat: 'editor', unreadTotal: 0, eventsSent: {},
      chats: {
        editor: {
          name: 'Chief News Editor', sub: 'TRP Boss · online', avatar: '📺', unread: 0, messages: [],
          replies: ['On it Boss! 🎥', 'Mitraman is right behind me!! 😱', 'Almost got all 4 items!']
        },
        group: {
          name: 'Breaking News Group 🔥', sub: 'Raju, Pinky, Producer', avatar: '🗞️', unread: 0, messages: [],
          replies: ['Keep the studio live! 🔴', 'Chilling in Safe Room ☕', 'Hold the intro!']
        },
        mummy: {
          name: 'Mummy ❤️', sub: 'last seen just now', avatar: '👩‍👦', unread: 0, messages: [],
          replies: ['Haan Mummy, chai bana raha hoon ☕', 'Bas nikal raha hoon!', 'Don\'t worry, I have 📸 SNAP!']
        },
        insider: {
          name: 'Unknown Insider 🕵️', sub: 'encrypted chat', avatar: '🕶️', unread: 0, messages: [],
          replies: ['Who is this?!', 'Thanks for the tip!', 'Where is the Press Tape?']
        }
      }
    };

    let phoneToastTimer = null;
    function pushPhoneMessage(chatId, sender, text, silent = false) {
      const chat = phoneState.chats[chatId];
      if (!chat) return;
      const now = new Date();
      const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      chat.messages.push({ sender, text, time: timeStr, fromMe: false });
      if (gameState !== 'phone' || phoneState.activeChat !== chatId) {
        chat.unread++; phoneState.unreadTotal++; updateMsgBadge();
      }
      if (!silent) {
        sound.playWhatsAppPing();
        const toast = document.getElementById('phone-toast');
        document.getElementById('phone-toast-sender').textContent = sender;
        document.getElementById('phone-toast-text').textContent = text;
        toast.classList.remove('hidden');
        clearTimeout(phoneToastTimer);
        phoneToastTimer = setTimeout(() => toast.classList.add('hidden'), 4000);
      }
      if (gameState === 'phone') renderPhoneUI();
    }
    function triggerPhoneEvent(key, chatId, sender, text) {
      if (phoneState.eventsSent[key]) return;
      phoneState.eventsSent[key] = true;
      pushPhoneMessage(chatId, sender, text);
    }
    function updateMsgBadge() {
      const b = document.getElementById('msg-badge');
      if (phoneState.unreadTotal > 0) { b.textContent = phoneState.unreadTotal > 9 ? '9+' : phoneState.unreadTotal; b.classList.remove('hidden'); }
      else b.classList.add('hidden');
    }
    function renderPhoneUI() {
      const tabsEl = document.getElementById('phone-chat-tabs'); tabsEl.innerHTML = '';
      Object.keys(phoneState.chats).forEach(id => {
        const c = phoneState.chats[id], active = id === phoneState.activeChat;
        const btn = document.createElement('button');
        btn.className = `px-2.5 py-1.5 rounded-xl text-[11px] font-bold whitespace-nowrap flex items-center gap-1.5 border ${active ? 'bg-emerald-600/30 border-emerald-400 text-white' : 'bg-zinc-900 border-zinc-700 text-zinc-400'}`;
        btn.innerHTML = `<span>${c.avatar}</span><span>${c.name.split(' ')[0]}</span>${c.unread > 0 ? `<span class="px-1.5 rounded-full bg-red-600 text-white text-[9px]">${c.unread}</span>` : ''}`;
        btn.addEventListener('click', () => {
          phoneState.activeChat = id;
          phoneState.unreadTotal = Math.max(0, phoneState.unreadTotal - c.unread);
          c.unread = 0; updateMsgBadge(); renderPhoneUI();
        });
        tabsEl.appendChild(btn);
      });
      const cur = phoneState.chats[phoneState.activeChat];
      if (cur.unread > 0) { phoneState.unreadTotal = Math.max(0, phoneState.unreadTotal - cur.unread); cur.unread = 0; updateMsgBadge(); }
      document.getElementById('phone-active-name').textContent = cur.name;
      document.getElementById('phone-active-sub').textContent = cur.sub;
      document.getElementById('phone-active-avatar').textContent = cur.avatar;
      const msgEl = document.getElementById('phone-messages'); msgEl.innerHTML = '';
      cur.messages.forEach(m => {
        const wrap = document.createElement('div');
        wrap.className = `flex flex-col ${m.fromMe ? 'items-end' : 'items-start'}`;
        wrap.innerHTML = `<div class="max-w-[85%] rounded-2xl px-3 py-2 text-xs shadow ${m.fromMe ? 'bg-emerald-800 text-white rounded-br-sm' : 'bg-zinc-800 text-zinc-100 rounded-bl-sm'}">${!m.fromMe ? `<div class="text-[10px] font-bold text-amber-400 mb-0.5">${m.sender}</div>` : ''}<div class="leading-snug">${m.text}</div><div class="text-[9px] text-zinc-300/70 text-right mt-1">${m.time} ${m.fromMe ? '<span class="text-sky-400 font-bold">✓✓</span>' : ''}</div></div>`;
        msgEl.appendChild(wrap);
      });
      msgEl.scrollTop = msgEl.scrollHeight;
      const repEl = document.getElementById('phone-quick-replies'); repEl.innerHTML = '';
      cur.replies.forEach(txt => {
        const b = document.createElement('button');
        b.className = 'px-2.5 py-1.5 rounded-full bg-zinc-800 hover:bg-emerald-700 border border-zinc-700 text-[11px] text-zinc-100 font-semibold';
        b.textContent = txt;
        b.addEventListener('click', () => {
          const now = new Date();
          cur.messages.push({ sender: 'Amaan', text: txt, time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`, fromMe: true });
          sound.playClick(); renderPhoneUI();
        });
        repEl.appendChild(b);
      });
    }
    function resetPhone() {
      phoneState.unreadTotal = 0; phoneState.eventsSent = {};
      Object.values(phoneState.chats).forEach(c => { c.messages = []; c.unread = 0; });
      pushPhoneMessage('editor', 'Chief News Editor', 'Amaan! Chai Pe Charcha is LIVE! Grab Chai patti & Doodh (Canteen), Adrak (Library), & Press Tape (Print Room)!', true);
      pushPhoneMessage('insider', 'Unknown Insider 🕵️', 'TIP Amaan: Tap 📸 SNAP while facing Mitraman to stun him into photo-posing for 5s!', true);
      pushPhoneMessage('mummy', 'Mummy ❤️', 'Amaan beta, Canteen mein chai ₹10 ki hai, par Mitraman se bach ke rehna! ☕', true);
      pushPhoneMessage('group', 'Cameraman Raju', 'Break sight, then hide inside ordinary cupboards or underneath tables. Keep that torch off!', true);
      updateMsgBadge();
    }

    // =========================================================================
    // 6. SCENE, WIDE & DENSE TORCH LIGHTING, MANSION & SCULPTED 3D RIGS
    // =========================================================================
    let scene, camera, renderer, hemiLight, torchSpot, torchCore, gltfLoader = null;
    let recLedMesh = null, clockPendulum = null;
    const pressGearWheels = [];

    const player = {
      x: 0, z: 0, y: 1.65, spawnX: 0, spawnZ: 0,
      yaw: 0, pitch: 0, stamina: 100, battery: 100,
      flashlightOn: true, cameraMode: '1p',
      flashCharges: 3, flashRechargeTimer: 0,
      isHidden: false, hiddenSpot: null, hiddenExit: null,
      inSafeRoom: false, currentRoomId: 'central',
      bobTime: 0, stepTimer: 0,
      photosSnapped: 0, elapsedTime: 0
    };

    const keys = {};
    const missionItems = [];
    const hideSpots = [];
    // Eight natural wall-backed locations. MAP and its old W markers remain unchanged
    // for mission navigation; actual furniture is placed independently.
    const CUPBOARD_LAYOUT = [
      [2,10,'W','walnut'], [2,23,'W','walnut'],
      [14,11,'S','walnut'], [11,30,'E','darkwood'],
      [17,30,'E','metal'], [24,1,'W','darkwood'],
      [28,20,'W','darkwood'], [36,16,'W','metal']
    ];
    let exitGate = null;
    let enemy = null;

    const _tmpW = { x: 0, z: 0 };
    const _tmpG1 = { r: 0, c: 0 };
    const _tmpG2 = { r: 0, c: 0 };

    const PATROL_POINTS = [[18, 20], [13, 13], [7, 13], [3, 13], [7, 26], [3, 26], [5, 36], [17, 37], [19, 27], [26, 8], [26, 3], [37, 8], [37, 20], [29, 20], [19, 13], [15, 3]];
    const SUBTITLES_PATROL = [
      "Amaan beta, aur koi sawaal?",
      "Chai thandi ho rahi hai Amaan!",
      "Mitron... camera idhar ghumaao!",
      "Sawaal poochna mehenga padega..."
    ];
    const SUBTITLES_SAFEROOM = [
      "Bahar aao Amaan, bas ek scripted sawaal!",
      "Safe room mein chhupna cheating hai Amaan!",
      "Hum to fakeer aadmi hain, jhola leke chal padenge ji!"
    ];
    const SUBTITLES_POSING = [
      "Amaan! Left profile se lo, best angle aayega! 📸",
      "Smile please! Thumbnail viral hona chahiye! ✨",
      "Camera dekha nahi ki pose ready! Namaste! 🙏"
    ];

    // DOM Cache
    const elContainer = document.getElementById('game-container');
    const elDisclaimer = document.getElementById('screen-disclaimer');
    const elMenu = document.getElementById('screen-menu');
    const elHud = document.getElementById('hud');
    const elPause = document.getElementById('screen-pause');
    const elPhone = document.getElementById('screen-phone');
    const elGameOver = document.getElementById('screen-gameover');
    const elVictory = document.getElementById('screen-victory');
    const elHowTo = document.getElementById('modal-howto');
    const elTimer = document.getElementById('hud-timer');
    const elChecklist = document.getElementById('hud-checklist');
    const elCompassArrow = document.getElementById('compass-arrow');
    const elCompassLabel = document.getElementById('compass-label');
    const elRoomName = document.getElementById('hud-room-name');
    const elStaminaBar = document.getElementById('hud-stamina-bar');
    const elStaminaPct = document.getElementById('hud-stamina-pct');
    const elStaminaLabel = document.getElementById('stamina-label');
    const elHiddenBadge = document.getElementById('hud-hidden-badge');
    const elSafeBanner = document.getElementById('safe-room-banner');
    const elPosingBanner = document.getElementById('posing-banner');
    const elPrompt = document.getElementById('interact-prompt');
    const elToast = document.getElementById('status-toast');
    const elDanger = document.getElementById('danger-vignette');
    const elSafeVignette = document.getElementById('safe-vignette');
    const elHideOverlay = document.getElementById('hide-overlay');
    const elCamFlash = document.getElementById('camera-flash-overlay');
    const elShutterFrame = document.getElementById('shutter-frame');
    const elJumpscare = document.getElementById('jumpscare-overlay');
    const elSubBox = document.getElementById('subtitle-box');
    const elSubText = document.getElementById('subtitle-text');
    const elSignalBars = document.getElementById('signal-bars').children;
    const elSignalStatus = document.getElementById('signal-status');
    const elTouchControls = document.getElementById('touch-controls');
    const elTouchUse = document.getElementById('touch-use');
    const elUseBtnLabel = document.getElementById('use-btn-label');
    const elTouchSnap = document.getElementById('touch-snap');
    const elTouchTorch = document.getElementById('touch-torch');
    const elTorchSub = document.getElementById('torch-btn-sub');
    const elTouchRun = document.getElementById('touch-run');
    const minimapCtx = document.getElementById('minimap').getContext('2d');
    const fullMapCtx = document.getElementById('full-map-canvas').getContext('2d');

    let toastTimer = null, subTimer = null;
    function showToast(msg) {
      elToast.textContent = msg; elToast.classList.remove('hidden');
      clearTimeout(toastTimer); toastTimer = setTimeout(() => elToast.classList.add('hidden'), 2400);
    }
    function showSubtitle(text) {
      elSubText.textContent = text; elSubBox.classList.remove('hidden');
      clearTimeout(subTimer); subTimer = setTimeout(() => elSubBox.classList.add('hidden'), 3200);
    }
    function formatTime(s) {
      const m = Math.floor(s / 60), sec = Math.floor(s % 60), ms = Math.floor((s % 1) * 100);
      return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}:${String(ms).padStart(2, '0')}`;
    }

    function syncTouchUIButtons() {
      const show = touchUIEnabled && gameState === 'playing';
      elTouchControls.classList.toggle('hidden', !show);
      const label = touchUIEnabled ? '🕹️ Touch: ON' : '🕹️ Touch: OFF';
      document.getElementById('btn-menu-touch').textContent = label;
      document.getElementById('btn-pause-touch').textContent = label;
    }

    // =========================================================================
    // 7. SCULPTED NON-ROBLOX 3D AMAAN CHARACTER (Lathe + Capsule + Sphere)
    // =========================================================================
    class AmaanCharacter {
      constructor() {
        this.root = new THREE.Group();
        this.sculptedGroup = new THREE.Group();
        this.glbGroup = new THREE.Group();
        this.glbGroup.visible = false;
        this.root.add(this.sculptedGroup, this.glbGroup);
        this.hasGLB = false;
        this.useGLB = false;
        this.parts = null;
        this.camLed = null;
        this.animPhase = 0;
        this.animator = null;
      }
      init() {
        scene.add(this.root);
        this.buildSculptedRig();
      }
      buildSculptedRig() {
        this.sculptedGroup.clear();
        const jacketMat = new THREE.MeshPhongMaterial({ color: 0x1e3a5f, shininess: 22, specular: 0x222222 });
        const hoodieMat = new THREE.MeshPhongMaterial({ color: 0x27272a, shininess: 12 });
        const jeansMat = new THREE.MeshPhongMaterial({ color: 0x1f2937, shininess: 10 });
        const shoeMat = new THREE.MeshPhongMaterial({ color: 0xf8fafc, shininess: 28 });
        const skinMat = new THREE.MeshPhongMaterial({ color: 0xd9a17a, shininess: 18 });
        const hairMat = new THREE.MeshPhongMaterial({ color: 0x171717, shininess: 25 });
        const badgeMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
        const darkMat = new THREE.MeshPhongMaterial({ color: 0x18181b, shininess: 35 });

        // Tailored Bomber Jacket Torso via LatheGeometry
        const torsoPts = [
          new THREE.Vector2(0.01, 0.0),
          new THREE.Vector2(0.18, 0.02),
          new THREE.Vector2(0.21, 0.25),
          new THREE.Vector2(0.24, 0.50),
          new THREE.Vector2(0.17, 0.62),
          new THREE.Vector2(0.08, 0.65)
        ];
        const torso = new THREE.Mesh(new THREE.LatheGeometry(torsoPts, 16), jacketMat);
        torso.scale.set(1.15, 1.0, 0.72);
        torso.position.y = 0.86;

        // Hoodie collar + headphones around neck
        const collar = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.035, 8, 16), hoodieMat);
        collar.rotation.x = Math.PI * 0.5; collar.position.y = 1.48;

        // Glowing PRESS · AMAAN Lanyard Badge
        const badge = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 0.02), badgeMat);
        badge.position.set(0.09, 1.24, 0.175);

        // Organic Sculpted Head & Swept Hair
        const headGroup = new THREE.Group(); headGroup.position.y = 1.64;
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.155, 16, 14), skinMat);
        head.scale.set(0.92, 1.08, 0.96);
        const hairTop = new THREE.Mesh(new THREE.SphereGeometry(0.162, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.58), hairMat);
        hairTop.position.set(0, 0.025, -0.015); hairTop.rotation.x = -0.15;
        const hairSweep = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.14, 6, 10), hairMat);
        hairSweep.rotation.z = Math.PI * 0.45; hairSweep.position.set(0.02, 0.14, 0.07);
        const eyeGeo = new THREE.SphereGeometry(0.018, 8, 8);
        const eyeL = new THREE.Mesh(eyeGeo, darkMat); eyeL.position.set(-0.055, 0.02, 0.135);
        const eyeR = eyeL.clone(); eyeR.position.x = 0.055;
        headGroup.add(head, hairTop, hairSweep, eyeL, eyeR);

        // Articulated Capsule Legs & Sneakers
        const makeLeg = (sx) => {
          const hip = new THREE.Group(); hip.position.set(sx * 0.12, 0.88, 0);
          const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.32, 6, 10), jeansMat); thigh.position.y = -0.22;
          const calf = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.32, 6, 10), jeansMat); calf.position.y = -0.60;
          const shoe = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.12, 6, 10), shoeMat);
          shoe.rotation.x = Math.PI * 0.5; shoe.position.set(0, -0.82, 0.05);
          hip.add(thigh, calf, shoe);
          return hip;
        };
        const legL = makeLeg(-1), legR = makeLeg(1);

        // Articulated Capsule Arms + Handheld Camcorder/DSLR in Right Hand
        const makeArm = (sx, withCam) => {
          const sh = new THREE.Group(); sh.position.set(sx * 0.27, 1.40, 0);
          const shoulderBall = new THREE.Mesh(new THREE.SphereGeometry(0.082, 10, 10), jacketMat);
          const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.24, 6, 10), jacketMat); upper.position.y = -0.18;
          const forearm = new THREE.Group(); forearm.position.y = -0.34;
          const lower = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.22, 6, 10), jacketMat); lower.position.y = -0.15;
          const hand = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 10), skinMat); hand.position.y = -0.30;
          forearm.add(lower, hand);
          if (withCam) {
            const camBody = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.11, 0.22), darkMat); camBody.position.set(0, -0.30, 0.14);
            const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.08, 12), darkMat);
            lens.rotation.x = Math.PI * 0.5; lens.position.set(0, -0.30, 0.27);
            const led = new THREE.Mesh(new THREE.SphereGeometry(0.015, 6, 6), new THREE.MeshBasicMaterial({ color: 0xef4444 }));
            led.position.set(0.045, -0.26, 0.25);
            this.camLed = led;
            forearm.add(camBody, lens, led);
            forearm.rotation.x = -0.75;
          }
          sh.add(shoulderBall, upper, forearm);
          return { sh, forearm };
        };
        const armL = makeArm(-1, false);
        const armR = makeArm(1, true);

        this.sculptedGroup.add(torso, collar, badge, headGroup, legL, legR, armL.sh, armR.sh);
        this.parts = { legL, legR, armL, armR, headGroup };
      }
      attachGLB(gltf, label) {
        const fitted = fitModel(gltf.scene, 1.75);
        if (this.animator) this.animator.dispose();
        this.glbGroup.clear();
        this.glbGroup.position.y = 0;
        this.glbGroup.add(fitted);
        this.animator = new CharacterAnimator(gltf.scene, gltf.animations);
        this.animator.play('Idle');
        this.hasGLB = true;
        this.useGLB = true;
        this.syncRigVisibility(label);
      }
      syncRigVisibility(label = 'GLB') {
        this.sculptedGroup.visible = !this.useGLB;
        this.glbGroup.visible = this.useGLB;
        document.getElementById('btn-toggle-amaan-rig').textContent = this.useGLB ? `🧍 Amaan: ${label}` : '🧍 Amaan: Sculpted 3D';
      }
      toggleRig() {
        if (!this.hasGLB) { showToast('Load an Amaan .GLB file first!'); return; }
        this.useGLB = !this.useGLB;
        this.syncRigVisibility('Custom GLB');
      }
      updateAnim(dt, moving, sprinting, now) {
        if (this.camLed) this.camLed.visible = Math.floor(now / 450) % 2 === 0;
        if (this.useGLB && this.animator && this.animator.actions.size) {
          this.glbGroup.position.y = 0;
          this.animator.update(dt, moving ? (sprinting ? 'Run' : 'Walk') : 'Idle');
          return;
        }
        if (moving) {
          this.animPhase += dt * (sprinting ? 14 : 9);
          const bob = Math.abs(Math.sin(this.animPhase)) * (sprinting ? 0.065 : 0.035);
          this.sculptedGroup.position.y = bob;
          this.glbGroup.position.y = bob;
          if (this.parts) {
            const sw = Math.sin(this.animPhase) * (sprinting ? 0.68 : 0.42);
            this.parts.legL.rotation.x = sw; this.parts.legR.rotation.x = -sw;
            this.parts.armL.sh.rotation.x = -sw * 0.7;
            this.parts.armR.sh.rotation.x = -0.35 + sw * 0.2;
          }
        } else {
          this.sculptedGroup.position.y *= 0.85;
          this.glbGroup.position.y *= 0.85;
          if (this.parts) {
            this.parts.legL.rotation.x *= 0.85; this.parts.legR.rotation.x *= 0.85;
            this.parts.armL.sh.rotation.x *= 0.85;
          }
        }
      }
    }
    const amaanChar = new AmaanCharacter();

    function initGLTFLoaders() {
      import('three/addons/loaders/GLTFLoader.js')
        .then(mod => {
          if (!mod || !mod.GLTFLoader) return;
          gltfLoader = new mod.GLTFLoader();
          const load = (path, success, fallback) => gltfLoader.load(path, success, undefined, fallback);
          load('./models/amaan.glb', g => amaanChar.attachGLB(g, 'Animated GLB'), () => {
            load('./amaan_mann_ki_raat_lowpoly.glb', g => amaanChar.attachGLB(g, 'Legacy GLB'), () => {
              load('./models/amaan_mann_ki_raat_lowpoly.glb', g => amaanChar.attachGLB(g, 'Legacy GLB'), () => {});
            });
          });
          load('./models/mitraman.glb', g => attachMitramanGLB(g, 'Theatre Master GLB'), () => {
            load('./mitraman.glb', g => attachMitramanGLB(g, 'Custom GLB'), () => {});
          });
        })
        .catch(() => {});
    }

    function loadLocalGLB(file, target) {
      if (!file || !gltfLoader) { showToast('GLTF Loader unavailable'); return; }
      const url = URL.createObjectURL(file);
      gltfLoader.load(
        url,
        gltf => {
          if (target === 'amaan') amaanChar.attachGLB(gltf, file.name);
          else attachMitramanGLB(gltf, file.name);
          URL.revokeObjectURL(url);
          showToast(`✅ Loaded ${file.name}!`);
        },
        undefined,
        () => { URL.revokeObjectURL(url); showToast('❌ Could not parse .GLB'); }
      );
    }

    function toggleCameraMode() {
      player.cameraMode = player.cameraMode === '1p' ? '3p' : '1p';
      document.getElementById('btn-hud-cam').textContent = player.cameraMode.toUpperCase();
      document.getElementById('btn-pause-cam').textContent = `📷 View: ${player.cameraMode.toUpperCase()}`;
      sound.playClick();
    }

    // =========================================================================
    // 8. SCENE INIT, WIDE & DENSE TORCH, MANSION & SCULPTED 3D MITRAMAN
    // =========================================================================
    function initThree() {
      scene = new THREE.Scene();
      scene.background = new THREE.Color(0x090b10);
      // Reduced fog density so Mitraman & corridors are clearly visible in torchlight
      scene.fog = new THREE.FogExp2(0x090b10, 0.032);

      camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 56);
      camera.up.set(0, 1, 0);
      camera.rotation.order = 'YXZ';
      camera.rotation.set(0, 0, 0, 'YXZ');
      scene.add(camera);

      renderer = new THREE.WebGLRenderer({ antialias: !isTouchCapable, powerPreference: 'high-performance' });
      renderer.shadowMap.enabled = false;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.25;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      renderer.setSize(window.innerWidth, window.innerHeight);
      elContainer.appendChild(renderer.domElement);

      // 1) Base HemisphereLight for dim silhouette navigation even with torch OFF
      hemiLight = new THREE.HemisphereLight(0x4a5570, 0x241d18, 0.72);
      scene.add(hemiLight);

      // 2) WIDE & DENSE MAIN TORCH SpotLight (68° wide cone, intensity 95, distance 46, decay 1.15)
      torchSpot = new THREE.SpotLight(0xfff1d0, 95, 46, Math.PI / 2.65, 0.42, 1.15);
      torchSpot.position.set(0.12, -0.06, 0);
      torchSpot.target.position.set(0, -0.08, -1);
      camera.add(torchSpot);
      camera.add(torchSpot.target);

      // 3) INNER DENSE CORE PointLight (offset 0.8 units in front of camera for rich near-field illumination)
      torchCore = new THREE.PointLight(0xffe9be, 14, 16, 1.3);
      torchCore.position.set(0, -0.05, -0.8);
      camera.add(torchCore);

      buildInstancedMansion();
      buildDetailedRooms();
      dressPalace();
      buildCupboards();
      buildRoomDoors();
      sanitizeHideSpots();
      buildMitraman();
      amaanChar.init();
      initGLTFLoaders();

      drawMitramanFaceCanvas(document.getElementById('jumpscare-canvas'), true);

      window.addEventListener('resize', () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
      });
    }

    // TAMASHA MAHAL — palace restoration pass. Geometry is built once and
    // instanced by room and material; only two reusable practical lights run at once.
    const palaceObstacles = new Map();
    const palaceFixtures = [];
    let palaceLights = [];
    const palaceTheme = {
      central:['#4b4140','#24262b','marble',0x8b6438],
      library:['#674533','#35251f','wood',0x875c32],
      press:['#434b56','#1e2935','marble',0x536a83],
      canteen:['#646e6b','#343b39','check',0x36867e],
      print:['#484e48','#252b29','industrial',0x556a5b],
      bedroom:['#67413a','#38272b','wood',0x985846],
      office:['#554034','#302923','wood',0x977044],
      theater:['#572b39','#241c29','wood',0x8c3445],
      kitchen:['#626762','#303e3b','check',0x5e9d94],
      storage:['#5b5145','#2c2926','industrial',0x776747],
      generator:['#5c5948','#2b2e2b','industrial',0x9e8043],
      security:['#3a4654','#242b35','industrial',0x577e9b],
      courtyard:['#52604b','#333d36','pavers',0x647851],
      safe_chai:['#39634d','#173426','wood',0x4eaa78],
      safe_nocam:['#35594e','#19352f','check',0x59b99c]
    };
    function palaceFloorTexture(id) {
      const [light,dark,kind]=palaceTheme[id];
      const cvs=document.createElement('canvas'); cvs.width=cvs.height=256;
      const g=cvs.getContext('2d'); let seed=8419+id.length*257;
      const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
      g.fillStyle=dark;g.fillRect(0,0,256,256);
      if(kind==='wood'){
        for(let y=0;y<256;y+=32){
          const offset=(y%64)?64:0;
          for(let x=-offset;x<256;x+=128){
            g.fillStyle=light;g.fillRect(x+1,y+1,126,30);
            g.fillStyle='rgba(0,0,0,'+(0.05+rand()*0.2)+')';g.fillRect(x+1,y+1,126,30);
            for(let k=0;k<20;k++){
              g.strokeStyle=k%2?'rgba(10,3,0,.12)':'rgba(255,220,170,.07)';
              g.beginPath();let yy=y+3+rand()*26;g.moveTo(x+2,yy);g.bezierCurveTo(x+42,yy+rand()*4,x+90,yy-rand()*4,x+126,yy);g.stroke();
            }
          }
        }
      } else {
        const tile=kind==='industrial'?128:64;
        for(let y=0;y<256;y+=tile)for(let x=0;x<256;x+=tile){
          g.fillStyle=kind==='check'&&((x/tile+y/tile)%2)?dark:light;
          g.fillRect(x+1,y+1,tile-2,tile-2);
          const v=rand();g.fillStyle='rgba(0,0,0,'+(v*.15)+')';g.fillRect(x+1,y+1,tile-2,tile-2);
          g.strokeStyle='rgba(255,255,255,.13)';g.strokeRect(x+2,y+2,tile-4,tile-4);
          if(kind==='marble'||kind==='pavers'){
            for(let j=0;j<7;j++){g.strokeStyle='rgba(228,219,199,'+(0.02+rand()*.09)+')';g.beginPath();g.moveTo(x+rand()*tile,y+2);g.bezierCurveTo(x+rand()*tile,y+tile*.35,x+rand()*tile,y+tile*.8,x+rand()*tile,y+tile-2);g.stroke();}
          }
          if(kind==='industrial'){g.fillStyle='#202222';for(const dx of [5,tile-5])for(const dy of [5,tile-5]){g.beginPath();g.arc(x+dx,y+dy,1.4,0,Math.PI*2);g.fill();}}
        }
      }
      for(let n=0;n<2300;n++){g.fillStyle=n%2?'rgba(9,10,12,.12)':'rgba(255,237,204,.055)';g.fillRect(rand()*256,rand()*256,1+rand()*3,1);}
      const t=new THREE.CanvasTexture(cvs);t.colorSpace=THREE.SRGBColorSpace;return t;
    }
    function palaceRugTexture(base, edge) {
      const c=document.createElement('canvas'); c.width=512;c.height=256;const g=c.getContext('2d');
      g.fillStyle=base;g.fillRect(0,0,512,256);
      g.strokeStyle=edge;for(const pad of [7,15,30]){g.lineWidth=pad===15?6:2;g.strokeRect(pad,pad,512-pad*2,256-pad*2);}
      for(let x=50;x<500;x+=46){for(let y=49;y<240;y+=40){
        g.globalAlpha=.28;g.fillStyle=edge;g.beginPath();g.moveTo(x,y-12);g.lineTo(x+12,y);g.lineTo(x,y+12);g.lineTo(x-12,y);g.closePath();g.fill();
      }}
      g.globalAlpha=1;g.strokeStyle=edge;g.lineWidth=4;g.beginPath();g.ellipse(256,128,63,40,0,0,6.283);g.stroke();
      g.fillStyle=edge;g.beginPath();g.moveTo(256,98);g.lineTo(287,128);g.lineTo(256,158);g.lineTo(225,128);g.closePath();g.fill();
      for(let n=0;n<5000;n++){g.fillStyle=n%2?'rgba(0,0,0,.13)':'rgba(255,255,255,.04)';g.fillRect((n*73)%512,(n*37)%256,2,1);}
      const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;return t;
    }
    function addPalaceObstacle(x,z,w,d) {
      const o={x0:x-w/2,x1:x+w/2,z0:z-d/2,z1:z+d/2};
      const a=worldToGrid(o.x0,o.z0,{}),b=worldToGrid(o.x1,o.z1,{});
      for(let r=a.r;r<=b.r;r++)for(let c=a.c;c<=b.c;c++){
        const key=r*COLS+c;if(!palaceObstacles.has(key))palaceObstacles.set(key,[]);
        palaceObstacles.get(key).push(o);
      }
    }
    function updatePalaceLights(now) {
      // Reuse a pair of lights to avoid a room-by-room point-light shader cost.
      const here=getRoomByCell(Math.floor(player.z/TILE+ROWS*.5),Math.floor(player.x/TILE+COLS*.5)).id;
      const px=gameState==='playing'?player.x:camera.position.x,pz=gameState==='playing'?player.z:camera.position.z;
      let best=null,second=null,d1=Infinity,d2=Infinity;
      for(const f of palaceFixtures){
        const d=(f.x-px)**2+(f.z-pz)**2;
        if(d>225 || (gameState==='playing' && f.room!==here && d>36) || !hasLOS(px,pz,f.x,f.z))continue;
        if(d<d1){second=best;d2=d1;best=f;d1=d;}else if(d<d2){second=f;d2=d;}
      }
      [best,second].forEach((f,i)=>{
        const l=palaceLights[i];if(!l)return;
        if(!f){l.intensity=0;return;}
        l.position.set(f.x,f.y,f.z);l.color.setHex(f.color);
        l.intensity=f.power*(i?.65:1)*(f.flicker?(0.94+Math.sin(now*.013+f.x)*.06):1);
      });
    }
    function dressPalace() {
      const C={wood:0x493023, trim:0x241b1c, cream:0xb9a98d, brass:0xa67d42, red:0x6e2837,
        blue:0x3a4c61, green:0x386050, gray:0x454a50, steel:0x7b8385, paper:0xcabda4, black:0x171c20, white:0xc8c3ae,
        leaf:0x405c3a, warm:0xffcf80, cyan:0x76d8ef, amber:0xf4a646, greenGlow:0x75e6ad};
      const geos={box:new THREE.BoxGeometry(1,1,1),cyl:new THREE.CylinderGeometry(.5,.5,1,12),
        ball:new THREE.SphereGeometry(.5,9,7),ring:new THREE.TorusGeometry(.42,.065,5,14)};
      const materials={
        matte:new THREE.MeshPhongMaterial({color:0xffffff,shininess:12,specular:0x222222}),
        metal:new THREE.MeshPhongMaterial({color:0xffffff,shininess:48,specular:0x666666}),
        glow:new THREE.MeshBasicMaterial({color:0xffffff})
      };
      const batches=new Map();let groupId='central';const dummy=new THREE.Object3D(),col=new THREE.Color();
      function piece(shape,x,y,z,w,h,d,color,kind='matte',yaw=0,rx=0,rz=0){
        const key=groupId+'|'+shape+'|'+kind;
        if(!batches.has(key))batches.set(key,{shape,kind,parts:[]});
        batches.get(key).parts.push({x,y,z,w,h,d,color,yaw,rx,rz});
      }
      const p=(r,c)=>gridToWorld(r,c,{x:0,z:0});
      const dirs={N:[-1,0,0],E:[0,1,-Math.PI/2],S:[1,0,Math.PI],W:[0,-1,Math.PI/2]};
      function face(r,c,dir,fn,allowMarker=false){
        const [dr,dc,a]=dirs[dir];if(isWall(r,c)||!isWall(r+dr,c+dc)||(!allowMarker&&('WPME'.includes(MAP[r][c])||CUPBOARD_LAYOUT.some(([rr,cc,d])=>rr===r&&cc===c&&d===dir))))return false;
        const q=p(r,c),ox=q.x+dc*1.98,oz=q.z+dr*1.98,cs=Math.cos(a),sn=Math.sin(a);
        const convert=(x,z)=>[ox+x*cs+z*sn,oz-x*sn+z*cs];
        const f={
          b:(x,y,z,w,h,d,color,kind='matte')=>{const [xx,zz]=convert(x,z);piece('box',xx,y,zz,w,h,d,color,kind,a);},
          tube:(x,y,z,w,h,d,color,kind='matte')=>{const [xx,zz]=convert(x,z);piece('cyl',xx,y,zz,w,h,d,color,kind,a);},
          ball:(x,y,z,w,h,d,color,kind='matte')=>{const [xx,zz]=convert(x,z);piece('ball',xx,y,zz,w,h,d,color,kind,a);},
          tex:(x,y,z,w,h,texture)=>{const [xx,zz]=convert(x,z);const mesh=new THREE.Mesh(new THREE.PlaneGeometry(w,h),new THREE.MeshPhongMaterial({map:texture,shininess:12,side:THREE.DoubleSide}));mesh.position.set(xx,y,zz);mesh.rotation.y=a;scene.add(mesh);},
          block:(x,z,w,d)=>{const [xx,zz]=convert(x,z);addPalaceObstacle(xx,zz,Math.abs(cs)*w+Math.abs(sn)*d,Math.abs(sn)*w+Math.abs(cs)*d);},
          lamp:(x,y,z,color,power=11,flicker=false)=>{const [xx,zz]=convert(x,z);palaceFixtures.push({x:xx,y,z:zz,color,power,flicker,room:groupId});}
        };fn(f);return true;
      }
      function lamp(f,light=C.warm,power=12){
        f.b(0,2.72,.1,.22,.65,.12,C.brass,'metal');f.b(0,2.6,.28,.32,.09,.48,C.brass,'metal');
        f.tube(0,2.8,.46,.48,.36,.48,C.cream);f.ball(0,2.63,.46,.24,.19,.24,light,'glow');
        f.lamp(0,2.59,.69,light,power);
      }
      function desk(f,color=C.wood){
        f.b(0,.86,.65,3.1,.13,1.18,color);f.b(0,.48,.26,2.95,.64,.30,color);
        for(const x of [-1.36,1.36])f.b(x,.43,1.13,.15,.8,.15,C.trim);
        f.b(0,.66,.87,1.1,.24,.62,color);f.b(0,.66,1.195,.42,.06,.05,C.brass,'metal');
        f.b(-.83,.96,.66,.58,.065,.42,C.paper);f.b(.72,.96,.81,.48,.06,.66,C.paper);
        f.block(0,.65,3.1,1.18);
      }
      function cabinet(f,color=C.wood,tall=2.65){
        f.b(0,tall/2,.55,3.15,tall,1.02,color);
        for(const x of [-.78,.78]){f.b(x,tall/2,1.07,1.45,tall-.19,.06,C.trim);f.b(x,tall/2,1.11,1.29,tall-.36,.035,color);}
        f.b(-.12,tall*.5,1.15,.05,.31,.07,C.brass,'metal');f.b(.12,tall*.5,1.15,.05,.31,.07,C.brass,'metal');
        f.b(0,tall+.055,.55,3.35,.11,1.12,C.brass,'metal');f.block(0,.55,3.15,1.05);
      }
      function bench(f,color=C.red){
        f.b(0,.5,.81,3.1,.22,.84,color);f.b(0,1.04,.28,3.1,.84,.23,color);
        for(const x of [-1.25,1.25]){f.b(x,.23,.65,.19,.46,.82,C.wood);f.b(x,.8,.78,.19,.16,.86,C.wood);}
        for(const x of [-.77,0,.77])f.b(x,.66,.83,.69,.13,.75,color);
        f.block(0,.66,3.1,1.19);
      }
      function shelving(f,mode='books'){
        f.b(0,1.43,.17,3.15,2.86,.15,C.wood);
        for(const x of [-1.52,1.52])f.b(x,1.45,.52,.12,2.9,.9,C.wood);
        for(let i=0;i<4;i++){
          const y=.2+i*.78;f.b(0,y,.52,3.2,.12,.94,C.wood);
          for(let j=0;j<7;j++){
            const x=-1.25+j*.41,shade=[C.paper,C.red,C.green,C.blue,C.brass][(i+j)%5];
            if(mode==='books'){const h=.35+((j*7+i)%4)*.065;f.b(x,y+.07+h/2,.56,.31,h,.47,shade);f.b(x,y+.15,.806,.29,.025,.016,C.brass);}
            else if(mode==='jars'){f.tube(x,y+.24,.56,.27,.35,.27,shade);f.tube(x,y+.43,.56,.3,.045,.3,C.steel,'metal');}
            else {f.b(x,y+.29,.57,.35,.43,.62,shade);f.b(x,y+.31,.89,.25,.1,.025,C.paper);}
          }
        }
        f.block(0,.52,3.2,1);
      }
      function crates(f){
        for(let i=0;i<3;i++){const x=-1.04+i*1.04;const h=i===1?1.35:.82;
          f.b(x,h/2,.67,.92,h,1.08,C.wood);f.b(x,h/2,1.22,.08,h,.025,C.brass);f.b(x,h-.08,1.23,.92,.12,.04,C.trim);
          f.b(x,h*.47,1.24,.48,.22,.018,C.paper);f.block(x,.67,.92,1.08);
        }
      }
      function machine(f,kind){
        f.b(0,.2,.64,3.1,.36,1.2,C.black);f.b(0,1.04,.63,2.98,1.38,1.12,kind==='power'?0x65664b:C.gray);
        for(let i=0;i<9;i++)f.b(-1.22+i*.15,1.09,1.22,.055,.82,.025,C.black);
        f.b(.76,1.23,1.22,1.05,.65,.045,C.black);
        for(let i=0;i<4;i++)f.ball(.43+i*.19,1.38,1.28,.085,.085,.06,i===0?C.greenGlow:C.amber,'glow');
        f.b(.75,1.14,1.29,.55,.15,.03,C.cyan,'glow');
        f.tube(-.85,2.1,.5,.16,.78,.16,C.steel,'metal');f.b(-.85,2.48,.52,.5,.13,.16,C.steel,'metal');
        f.block(0,.64,3.1,1.19);
      }
      function screenConsole(f){
        desk(f,C.gray);
        for(const x of [-.94,0,.94]){
          f.b(x,1.44,.44,.85,.72,.21,C.black);f.b(x,1.44,.57,.73,.54,.03,0x183b48,'glow');
          for(let k=0;k<4;k++)f.b(x,1.24+k*.115,.60,.65,.014,.015,0x5c8992,'glow');
          f.b(x,1.00,.47,.12,.25,.16,C.black);
        }
        f.b(.13,.96,.98,.75,.06,.32,C.black);
        for(let k=0;k<8;k++)f.b(-.17+k*.08,.998,.98,.058,.012,.23,C.steel);
        f.lamp(0,1.8,1.1,0x4ea7dd,9,true);
      }
      function bed(f){
        f.b(0,.24,.67,3.28,.35,1.18,C.wood); f.b(0,.52,.67,3.19,.31,1.15,C.white);
        f.b(0,.78,.19,3.42,1.38,.25,C.wood);
        for(const x of [-1.45,1.45]){f.b(x,.86,.35,.15,1.62,.15,C.brass,'metal');f.ball(x,1.72,.35,.26,.26,.26,C.brass,'metal');}
        f.b(.38,.71,.69,2.25,.12,1.14,C.red);f.b(.38,.79,.69,2.25,.035,.12,C.brass);
        f.b(-.97,.76,.64,.7,.21,.85,C.cream);f.block(0,.67,3.3,1.2);
      }
      function kitchenUnit(f,mode){
        f.b(0,.48,.65,3.2,.9,1.16,C.green);f.b(0,.96,.65,3.3,.14,1.24,C.steel,'metal');
        for(const x of [-1.12,0,1.12]){f.b(x,.47,1.24,1.02,.74,.06,0x4b7770);f.b(x,.72,1.3,.32,.07,.045,C.steel,'metal');}
        if(mode==='stove'){f.b(0,1.08,.65,2.85,.1,1.05,C.black);for(const x of [-.88,0,.88]){f.tube(x,1.17,.65,.55,.11,.55,C.steel,'metal');f.tube(x,1.28,.65,.35,.18,.35,C.black);}
          f.tube(.88,1.49,.65,.55,.4,.55,C.steel,'metal');f.b(.88,1.72,.65,.64,.045,.08,C.black);
        }else if(mode==='sink'){f.b(0,1.05,.64,1.44,.045,.83,C.black);f.b(0,1.075,.64,1.29,.035,.7,C.steel,'metal');f.tube(0,1.23,.25,.09,.36,.09,C.steel,'metal');f.b(0,1.42,.48,.09,.09,.48,C.steel,'metal');}
        else{for(let i=0;i<5;i++)f.tube(-1.1+i*.52,1.19,.67,.37,.35,.37,i%2?C.paper:C.brass);}
        f.block(0,.65,3.3,1.24);
      }
      function curtain(f){
        for(let j=0;j<15;j++)f.b(-1.5+j*.215,2.58,.15+(j%2)*.06,.24,2.94,.12,C.red);
        f.b(0,3.9,.18,3.35,.18,.3,C.brass,'metal');f.b(0,1.14,.19,3.2,.13,.23,C.brass,'metal');
      }
      function planter(f,tree=false){
        f.tube(0,.32,.69,.85,.64,.85,0x7a5841);f.tube(0,.64,.69,.99,.13,.99,C.brass);
        if(tree){f.tube(0,1.21,.69,.16,1.15,.16,C.wood);for(let i=0;i<7;i++)f.ball(Math.sin(i*2.4)*.31,1.73+(i%3)*.23,.69+Math.cos(i*2.4)*.17,.82,.8,.65,i%2?C.leaf:0x5e7544);}
        else for(let i=0;i<8;i++)f.ball(Math.sin(i*2.3)*.31,.74+(i%3)*.13,.69+Math.cos(i*2.3)*.26,.46,.5,.41,i%2?C.leaf:0x78935b);
        f.block(0,.69,1,1);
      }
      function picture(f,headline,sub,bg='#262c2b'){
        f.b(0,2.22,.081,2.7,1.8,.13,C.brass,'metal');
        const tex=makePosterTex(headline,sub,'TAMASHA MAHAL','PRIVATE ESTATE',bg,'#ebd7ac','#b58a50');
        f.tex(0,2.22,.16,2.54,1.64,tex);
      }
      function rug(r,c,w,d,base='#6e2837',edge='#b88c47'){
        const q=p(r,c);const mesh=new THREE.Mesh(new THREE.PlaneGeometry(w,d),new THREE.MeshPhongMaterial({map:palaceRugTexture(base,edge),shininess:4}));
        mesh.rotation.x=-Math.PI/2;mesh.position.set(q.x,.027,q.z);scene.add(mesh);
      }
      function ceilingLamp(r,c,color=C.warm){
        if(isWall(r,c))return;const q=p(r,c);
        piece('box',q.x,4.13,q.z,.7,.14,.7,C.brass,'metal');
        piece('cyl',q.x,3.83,q.z,.06,.51,.06,C.brass,'metal');
        piece('cyl',q.x,3.55,q.z,.82,.24,.82,C.brass,'metal');
        piece('cyl',q.x,3.4,q.z,.64,.095,.64,color,'glow');
        palaceFixtures.push({x:q.x,y:3.26,z:q.z,color,power:groupId==='canteen'?11:16,room:groupId,flicker:groupId==='generator'||groupId==='security'});
      }
      // Architectural moulding and wayfinding. Door cells stay clear.
      for(const [id,r1,c1,r2,c2] of ROOM_BOUNDS){
        groupId=id;const tint=palaceTheme[id][3]; const panel=new THREE.Color(tint).multiplyScalar(.59).getHex();
        for(let r=r1;r<=r2;r++)for(let c=c1;c<=c2;c++){
          for(const [dir,dr,dc,onEdge] of [['N',-1,0,r===r1],['S',1,0,r===r2],['W',0,-1,c===c1],['E',0,1,c===c2]]){
            if(!onEdge||isWall(r,c))continue;
            if(isWall(r+dr,c+dc)){
              face(r,c,dir,f=>{
                if(id!=='courtyard') { f.b(0,2.72,.016,3.96,2.52,.026,panel); f.b(0,2.72,.038,3.76,2.27,.02,tint); f.b(0,2.72,.054,3.66,2.17,.024,panel); }
                f.b(0,.12,.045,3.98,.23,.09,C.trim);f.b(0,1.36,.055,3.98,.09,.1,tint);
                if(id!=='courtyard') f.b(0,4.06,.065,3.98,.2,.13,tint);
                if((r+c)%3===0){f.b(-1.75,2.66,.09,.15,2.39,.15,tint);f.b(1.75,2.66,.09,.15,2.39,.15,tint);}
              },true);
            }
          }
        }
        if(id!=='courtyard'){
          const midr=Math.floor((r1+r2)/2),midc=Math.floor((c1+c2)/2);
          const color=id.startsWith('safe')?C.greenGlow:id==='security'?0x9fcaff:id==='generator'?C.amber:id==='canteen'?0xd8d6c7:C.warm;
          ceilingLamp(midr,midc,color);if(c2-c1>=6){ceilingLamp(midr,c1+1,color);ceilingLamp(midr,c2-1,color);}
        }
      }
      const use=(r,c,d,fn)=>face(r,c,d,fn);
      groupId='bedroom';
      use(1,13,'N',bed);use(1,15,'N',f=>picture(f,'ROYAL SUITE','ESTATE OF TAMASHA'));
      use(1,16,'N',f=>{desk(f);lamp(f);});use(3,17,'E',cabinet);use(4,10,'W',bench);
      use(5,15,'S',f=>{bench(f,0x56424e);lamp(f);});use(1,10,'N',f=>planter(f,true));rug(3,14,6.8,4.4,'#552337','#b59451');
      groupId='office';
      use(1,25,'N',f=>{desk(f);lamp(f);});use(1,28,'N',f=>picture(f,'CONFIDENTIAL','EDITORIAL RECORDS'));
      use(3,30,'E',f=>shelving(f,'files'));use(4,30,'E',cabinet);use(5,28,'S',f=>bench(f,C.green));
      use(4,23,'W',f=>shelving(f,'books'));rug(3,27,7.2,4.2,'#344739','#b49151');
      groupId='theater';
      for(const c of [34,35,36,37,38,39])use(1,c,'N',curtain);
      use(2,39,'E',f=>{picture(f,'THE ROYAL SHOW','FINAL PERFORMANCE','#401c29');lamp(f,0xffb27a);});
      for(const r of [3,4,5])use(r,39,'E',f=>bench(f,C.red));
      for(const r of [2,3,4])use(r,34,'W',f=>bench(f,0x50212c));
      use(6,37,'S',f=>{desk(f);picture(f,'BACKSTAGE','STAFF ONLY','#341f28');});
      rug(3,36.5,8.9,5.8,'#502736','#ad824a');
      groupId='kitchen';
      for(const r of [12,13,14])use(r,1,'W',f=>kitchenUnit(f,r===12?'sink':r===13?'stove':'prep'));
      for(const r of [17,18])use(r,5,'E',f=>shelving(f,'jars'));
      use(11,3,'N',f=>{picture(f,'RASOI','SERVICE KITCHEN');lamp(f);});
      use(19,2,'S',f=>crates(f));use(16,1,'W',f=>kitchenUnit(f,'prep'));
      groupId='storage';
      for(const r of [24,26,28,29])use(r,5,'E',r===26?f=>{}:crates);
      for(const r of [25,27,29])use(r,1,'W',f=>shelving(f,'files'));
      use(23,3,'N',f=>crates(f));use(30,4,'S',f=>crates(f));use(30,2,'S',f=>{picture(f,'SUPPLY DEPOT','KEEP AISLES CLEAR');lamp(f);});
      groupId='generator';
      for(const c of [2,4,6,9,11])use(39,c,'S',f=>machine(f,'power'));
      use(35,3,'N',f=>{picture(f,'HIGH VOLTAGE','MAINTENANCE ONLY','#51452a');lamp(f,C.amber);});
      use(35,5,'N',f=>machine(f,'control'));use(35,10,'N',f=>shelving(f,'files'));
      use(37,1,'W',f=>machine(f,'power'));use(37,12,'E',f=>machine(f,'control'));
      groupId='security';
      for(const c of [18,20,22])use(39,c,'S',screenConsole);
      use(35,17,'N',f=>shelving(f,'files'));use(35,23,'N',f=>{picture(f,'CCTV CONTROL','CAMERAS OFFLINE','#192c3d');lamp(f,C.cyan);});
      use(37,24,'E',f=>cabinet(f,C.gray));use(38,16,'W',f=>desk(f,C.gray));
      groupId='courtyard';
      for(const r of [12,14,16,18,20,22])use(r,39,'E',f=>planter(f,true));
      for(const r of [13,15,19,21])use(r,35,'W',f=>bench(f,0x52634a));
      use(12,37,'N',f=>{picture(f,'ROYAL GARDEN','MOONLIGHT COURTYARD','#273b2c');lamp(f,0xb3d7ff,13);});
      use(23,37,'S',f=>{f.tube(0,.22,.68,2.4,.44,1.23,C.gray);f.tube(0,.46,.68,2.12,.045,1.06,0x426c76,'glow');f.tube(0,.81,.38,.31,.8,.31,C.cream);f.ball(0,1.25,.38,.29,.29,.29,C.cream);f.block(0,.68,2.4,1.23);});
      for(const r of [14,20]){const q=p(r,37);palaceFixtures.push({x:q.x,y:4.0,z:q.z,color:0x91b8ff,power:18,room:'courtyard'});}
      groupId='safe_chai';
      use(1,2,'N',f=>{kitchenUnit(f,'prep');lamp(f,C.greenGlow);});use(1,4,'N',f=>shelving(f,'jars'));
      use(3,1,'W',f=>bench(f,C.green));use(3,6,'E',f=>bench(f,C.green));use(5,3,'S',f=>picture(f,'CHAI BREAK','YOU ARE SAFE','#1c4739'));rug(3,3.5,6.4,4.7,'#244c3c','#99c687');
      groupId='safe_nocam';
      use(35,36,'N',f=>{desk(f);lamp(f,C.greenGlow);});use(35,38,'N',f=>picture(f,'NO CAMERAS','REST. BREATHE.','#1c4739'));
      use(37,39,'E',f=>bench(f,C.green));use(39,36,'S',f=>bench(f,C.blue));use(39,38,'S',f=>cabinet(f,C.green,1.8));rug(37.5,36.5,6.8,4.3,'#23493e','#82bd96');
      // Enrich the original mission rooms without moving any existing interactables.
      groupId='library';
      use(10,13,'N',f=>{picture(f,'GRAND LIBRARY','ARCHIVE OF QUESTIONS');lamp(f);});
      use(14,13,'S',f=>bench(f,C.red));use(14,15,'S',f=>shelving(f,'books'));
      use(12,16,'E',f=>shelving(f,'books'));rug(12.7,13,5.6,3.5,'#513122','#b28d50');
      groupId='press';
      use(10,27,'N',f=>picture(f,'LIVE PRESS','QUESTIONS TO FOLLOW','#2a3449'));
      for(const c of [25,27,29])use(14,c,'S',f=>bench(f,C.blue));use(12,30,'E',f=>{desk(f);lamp(f);});
      rug(12,27,5.6,4,'#344156','#b0a16e');
      groupId='canteen';
      use(16,11,'N',f=>shelving(f,'jars'));use(16,15,'N',f=>shelving(f,'jars'));
      use(18,10,'W',f=>bench(f,C.green));use(20,10,'W',f=>bench(f,C.green));use(21,15,'S',f=>kitchenUnit(f,'sink'));
      groupId='print';
      use(16,25,'N',f=>shelving(f,'files'));use(16,29,'N',f=>lamp(f,C.amber));
      use(20,30,'E',f=>crates(f));use(21,29,'S',f=>shelving(f,'files'));use(21,25,'S',f=>desk(f,C.gray));
      // Island furniture at tile intersections, not on navigation centerlines.
      // Each island's footprint stays inside a 2.7 x 2.7 box, leaving the four
      // surrounding tile-center corridors open to a player with radius 0.5.
      function island(r,c,fn){
        const rr=Math.floor(r),cc=Math.floor(c);
        for(const a of [rr,rr+1])for(const b of [cc,cc+1])if(isWall(a,b)||getRoomByCell(a,b).id!==groupId||'WPME'.includes(MAP[a][b]))return;
        const q=p(r,c);
        const box=(x,y,z,w,h,d,color,kind='matte')=>piece('box',q.x+x,y,q.z+z,w,h,d,color,kind);
        const tube=(x,y,z,w,h,d,color,kind='matte')=>piece('cyl',q.x+x,y,q.z+z,w,h,d,color,kind);
        const ball=(x,y,z,w,h,d,color,kind='matte')=>piece('ball',q.x+x,y,q.z+z,w,h,d,color,kind);
        const block=(x,z,w,d)=>addPalaceObstacle(q.x+x,q.z+z,w,d);
        fn({box,tube,ball,block,center:q,room:groupId});
      }
      function roundTable({box,tube,block,center,room},tea=false){
        // A genuinely open four-legged table, not a central pillar or solid cube.
        // The entire tabletop footprint is a standing-player/AI collider; the
        // explicit hide action is the only route into its crouched interior.
        const w=1.86,d=1.48,top=.98;
        const timber=tea?0x4b3024:0x62412b;
        block(0,0,w,d);
        box(0,top,0,w,.14,d,timber);
        box(0,top+.085,0,w-.12,.035,d-.12,tea?0x7c6a55:0x826147);
        for(const x of [-.77,.77])for(const z of [-.58,.58]){
          box(x,.44,z,.115,.88,.115,C.wood);
          box(x,.06,z,.15,.12,.15,C.trim);
        }
        // Short wooden apron and a modest fabric runner. Leave all exits open.
        for(const z of [-.67,.67])box(0,.825,z,1.58,.12,.075,C.trim);
        for(const x of [-.84,.84])box(x,.825,0,.075,.12,1.20,C.trim);
        const linen=tea?0x857961:room==='bedroom'?0x673344:0x6e5941;
        box(0,1.015,0,.59,.025,1.51,linen);
        for(const z of [-.755,.755])box(0,.835,z,.59,.33,.035,linen);
        // Chairs belong at the short-depth sides, leaving both long sides open.
        for(const z of [-1.12,1.12]){
          block(0,z,.77,.56);
          box(0,.45,z,.76,.13,.55,C.wood);
          box(0,.78,z+(z>0?.19:-.19),.76,.54,.12,C.green);
          for(const x of [-.29,.29])box(x,.21,z,.09,.42,.39,C.trim);
        }
        if(tea){for(const x of [-.37,.37]){tube(x,1.115,0,.17,.18,.17,C.paper);tube(x,1.025,0,.31,.045,.31,C.steel);}}
        else {box(.31,1.08,0,.39,.085,.56,C.paper);box(-.31,1.065,.07,.40,.06,.51,C.red);}
        registerTableHideSpot(center.x,center.z,room,w);
      }
      function seatPair({box,block}){
        block(0,.05,2.4,1.0);
        for(const x of [-.63,.63]){
          box(x,.18,0,1.08,.35,.83,C.wood);box(x,.48,0,1.07,.29,.9,C.red);
          box(x,.99,.38,1.07,.93,.26,C.red);box(x-.49,.72,.02,.13,.13,.83,C.brass);
          box(x+.49,.72,.02,.13,.13,.83,C.brass);
        }
      }
      groupId='theater';
      for(const r of [2.5,3.5,4.5])for(const c of [35.5,37.5])island(r,c,seatPair);
      groupId='canteen';
      for(const [r,c] of [[18.5,11.5],[19.5,13.5],[20.5,11.5]])island(r,c,f=>roundTable(f,true));
      groupId='library';island(12.5,14.5,f=>roundTable(f,false));
      groupId='press';island(12.5,28.5,f=>roundTable(f,false));
      groupId='print';island(19.5,28.5,f=>roundTable(f,false));
      groupId='kitchen';island(15.5,2.5,f=>roundTable(f,true));
      groupId='office';island(3.5,26.5,f=>roundTable(f,false));
      groupId='bedroom';island(3.5,15.5,f=>roundTable(f,false));
      groupId='storage';
      for(const [r,c] of [[25.5,2.5],[28.5,3.5]])island(r,c,({box,block})=>{
        block(0,0,2.44,2.44);
        for(const x of [-.63,.63])for(const z of [-.63,.63]){
          box(x,.47,z,1.18,.9,1.18,C.wood);
          box(x,.44,z+.6,.10,.86,.04,C.brass);box(x,.72,z+.601,.53,.16,.035,C.paper);
        }
        box(-.63,1.24,-.63,1.13,.61,1.13,C.wood);
      });
      groupId='courtyard';
      island(17.5,37.5,({box,tube,ball,block})=>{
        block(0,0,2.7,2.7);
        tube(0,.15,0,2.7,.3,2.7,C.cream);tube(0,.36,0,2.58,.25,2.58,C.gray);
        tube(0,.51,0,2.33,.05,2.33,0x477981,'metal');tube(0,.86,0,.43,.72,.43,C.cream);
        tube(0,1.22,0,1.14,.18,1.14,C.cream);tube(0,1.33,0,.92,.04,.92,0x5b93a6,'metal');
        tube(0,1.52,0,.13,.4,.13,0x82c1d2,'glow');ball(0,1.78,0,.21,.21,.21,0x82c1d2,'glow');
      });
      // The courtyard looks up into a midnight sky instead of a mansion ceiling.
      const skyCanvas=document.createElement('canvas');skyCanvas.width=512;skyCanvas.height=512;
      const sg=skyCanvas.getContext('2d');const skyGrad=sg.createLinearGradient(0,0,0,512);
      skyGrad.addColorStop(0,'#080e23');skyGrad.addColorStop(.62,'#111d37');skyGrad.addColorStop(1,'#202e43');
      sg.fillStyle=skyGrad;sg.fillRect(0,0,512,512);
      for(let i=0;i<180;i++){
        const x=(i*137.97)%512,y=(i*91.73+31)%512;
        sg.fillStyle=i%9===0?'#c3d5ef':'rgba(186,205,233,.48)';sg.fillRect(x,y,i%9===0?2:1,i%9===0?2:1);
      }
      const moon=sg.createRadialGradient(332,148,5,332,148,65);
      moon.addColorStop(0,'rgba(208,228,248,.60)');moon.addColorStop(1,'rgba(130,175,235,0)');
      sg.fillStyle=moon;sg.fillRect(265,81,135,135);
      sg.fillStyle='#c1d7ed';sg.beginPath();sg.arc(332,148,16,0,Math.PI*2);sg.fill();
      sg.fillStyle='rgba(97,124,160,.33)';for(const [x,y,r] of [[327,141,5],[338,154,4],[329,157,3]]){sg.beginPath();sg.arc(x,y,r,0,Math.PI*2);sg.fill();}
      const skyTex=new THREE.CanvasTexture(skyCanvas);skyTex.colorSpace=THREE.SRGBColorSpace;
      const sky=new THREE.Mesh(new THREE.PlaneGeometry(46,74),new THREE.MeshBasicMaterial({map:skyTex,side:THREE.DoubleSide,fog:false}));
      const skyPos=p(17.5,37);sky.rotation.x=Math.PI/2;sky.position.set(skyPos.x,14,skyPos.z);scene.add(sky);
      groupId='safe_chai';island(3.5,3.5,f=>roundTable(f,true));
      groupId='safe_nocam';island(37.5,36.5,f=>roundTable(f,false));
      // Long gallery corridors: wall lanterns, ceiling beams, runner rugs and visible wayfinding.
      groupId='central';
      for(const r of [7,8,32,33])for(const c of [10,15,20,25,30]){
        if((r===7||r===32)&&!isWall(r,c)){
          ceilingLamp(r,c);const q=p(r,c);piece('box',q.x,4.05,q.z,3.9,.19,.26,C.trim);
        }
      }
      for(const c of [7,8,32,33])for(const r of [12,17,22,27]){
        if((c===7||c===33)&&!isWall(r,c))ceilingLamp(r,c);
      }
      for(const r of [12,17,22,27]){
        // Shallow wall-mounted lights, moved onto the new corridor walls.
        use(r,20,'W',f=>lamp(f));use(r,20,'E',f=>lamp(f));
      }
      // Low-profile pilasters, no free-standing pillars obstruct the narrower passage.
      for(const r of [11,15,21,24,29]){
        for(const dir of ['W','E'])use(r,20,dir,f=>{
          for(const x of [-1.72,1.72]){
            f.b(x,2.13,.045,.20,4.10,.09,C.cream);
            f.b(x,.19,.085,.31,.29,.16,C.trim);
            f.b(x,3.98,.075,.32,.23,.15,C.brass);
          }
        });
      }
      // Build each static batch with shared geometry/material and per-instance color.
      for(const {shape,kind,parts} of batches.values()){
        const inst=new THREE.InstancedMesh(geos[shape],materials[kind],parts.length);
        parts.forEach((v,i)=>{dummy.position.set(v.x,v.y,v.z);dummy.rotation.set(v.rx,v.yaw,v.rz);dummy.scale.set(v.w,v.h,v.d);dummy.updateMatrix();inst.setMatrixAt(i,dummy.matrix);inst.setColorAt(i,col.setHex(v.color));});
        inst.instanceMatrix.needsUpdate=true;inst.instanceColor.needsUpdate=true;inst.computeBoundingSphere();scene.add(inst);
      }
      palaceLights=[0,1].map(()=>{const l=new THREE.PointLight(C.warm,0,16,1.7);scene.add(l);return l;});
    }

    // Room doors: true hinged geometry with matching planar collision and sight tests.
    function doorLocal(d,x,z){
      const dx=x-d.x,dz=z-d.z;
      return {x:d.cs*dx-d.sn*dz,z:d.sn*dx+d.cs*dz};
    }
    function leafLocal(d,p,side,angle=d.angle){
      const dx=p.x-side*DOOR_HALF_OPENING,a=-side*angle,c=Math.cos(a),s=Math.sin(a);
      // Transform into the actual rotating leaf's local coordinate system.
      return {x:c*dx-s*p.z,z:s*dx+c*p.z};
    }
    function doorLeafHits(d,x,z,rad,angle=d.angle){
      if(Math.abs(x-d.x)>2.5+rad||Math.abs(z-d.z)>2.5+rad)return false;
      const p=doorLocal(d,x,z);
      for(const side of [-1,1]){
        const q=leafLocal(d,p,side,angle),u=-side*q.x;
        const dx=u-Math.max(0,Math.min(DOOR_LEAF_WIDTH,u));
        const dz=q.z-Math.max(-DOOR_DEPTH,Math.min(DOOR_DEPTH,q.z));
        if(dx*dx+dz*dz<rad*rad)return true;
      }
      return false;
    }
    function segmentRect(a,b,x0,x1,z0,z1){
      let lo=0,hi=1;
      for(const [p,v,min,max] of [[a.x,b.x-a.x,x0,x1],[a.z,b.z-a.z,z0,z1]]){
        if(Math.abs(v)<1e-8){if(p<min||p>max)return false;continue;}
        let t0=(min-p)/v,t1=(max-p)/v;
        if(t0>t1)[t0,t1]=[t1,t0];
        lo=Math.max(lo,t0);hi=Math.min(hi,t1);
        if(lo>hi)return false;
      }
      return true;
    }
    function doorBlocksSegment(d,x1,z1,x2,z2){
      // Cheap broad-phase keeps long-distance LOS checks inexpensive.
      if(Math.min(x1,x2)>d.x+2.5||Math.max(x1,x2)<d.x-2.5||
         Math.min(z1,z2)>d.z+2.5||Math.max(z1,z2)<d.z-2.5)return false;
      const a=doorLocal(d,x1,z1),b=doorLocal(d,x2,z2);
      if(d.angle<.015&&segmentRect(a,b,-DOOR_HALF_OPENING,DOOR_HALF_OPENING,-.115,.115))return true;
      if(segmentRect(a,b,-2,-DOOR_HALF_OPENING,-.20,.20)||
         segmentRect(a,b,DOOR_HALF_OPENING,2,-.20,.20))return true;
      for(const side of [-1,1]){
        const u=leafLocal(d,a,side),v=leafLocal(d,b,side);
        if(segmentRect(u,v,side<0?0:-DOOR_LEAF_WIDTH,side<0?DOOR_LEAF_WIDTH:0,-DOOR_DEPTH,DOOR_DEPTH))return true;
      }
      return false;
    }

    function makeDoorTexture(){
      const c=document.createElement('canvas');c.width=256;c.height=640;
      const g=c.getContext('2d');
      g.fillStyle='#5a3825';g.fillRect(0,0,256,640);
      for(let x=0;x<256;x++){
        const a=Math.sin(x*.27)*.09+Math.cos(x*.071)*.07+Math.sin(x*1.9)*.055;
        g.fillStyle=a>0?`rgba(224,173,114,${a})`:`rgba(15,7,3,${-a})`;g.fillRect(x,0,1,640);
      }
      g.lineWidth=6;g.strokeStyle='#25170f';g.strokeRect(6,6,244,628);
      g.strokeStyle='#aa8254';g.lineWidth=3;g.strokeRect(13,13,230,614);
      for(const [x,y,w,h] of [[31,35,194,250],[31,307,194,128],[31,457,194,148]]){
        g.fillStyle='#302218';g.fillRect(x,y,w,h);
        g.fillStyle='#8c623d';g.fillRect(x+6,y+6,w-12,h-12);
        g.fillStyle='#4c3020';g.fillRect(x+13,y+13,w-26,h-26);
        g.strokeStyle='#b28c60';g.lineWidth=2;g.strokeRect(x+16,y+16,w-32,h-32);
      }
      const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;return t;
    }

    function buildRoomDoors(){
      const geo=new THREE.BoxGeometry(1,1,1);
      const wood=new THREE.MeshPhongMaterial({map:makeDoorTexture(),shininess:14,specular:0x24201b});
      const trim=new THREE.MeshPhongMaterial({color:0x493023,shininess:18,specular:0x221e1a});
      const stone=new THREE.MeshPhongMaterial({map:makeHorrorWallTex(),shininess:14,specular:0x25211c});
      const brass=new THREE.MeshPhongMaterial({color:0xa1824c,shininess:44,specular:0x777067});
      const frameParts={stone:[],trim:[],brass:[]};
      const plaqueMats=new Map();
      for(const [room,r,c,dr,dc] of DOOR_LAYOUT){
        if(isWall(r,c)||isWall(r+dr,c+dc))throw new Error('Invalid room door: '+room);
        const q=gridToWorld(r,c,{}),yaw=Math.atan2(dc,dr),cs=Math.cos(yaw),sn=Math.sin(yaw);
        const d={room,x:q.x+dc*TILE*.5,z:q.z+dr*TILE*.5,yaw,cs,sn,angle:0,target:0,leaves:[]};
        const pt=(x,z)=>({x:d.x+cs*x+sn*z,z:d.z-sn*x+cs*z});
        const part=(material,x,y,z,w,h,dep)=>{
          const v=pt(x,z);frameParts[material].push({x:v.x,y,z:v.z,w,h,d:dep,yaw});
        };
        // Solid wall infill and sculpted jambs fill the entire 4m opening,
        // leaving a realistic 2.4m clear double-door opening.
        for(const side of [-1,1]){
          const u=side*1.60;
          part('stone',u,WALL_H*.5,0,.80,WALL_H,.45);
          const t=pt(u,0);
          addPalaceObstacle(t.x,t.z,Math.abs(cs)*.80+Math.abs(sn)*.45,Math.abs(sn)*.80+Math.abs(cs)*.45);
          part('trim',side*1.265,1.48,0,.16,2.96,.58);
          part('trim',side*1.265,.11,0,.23,.22,.62);
          part('brass',side*1.265,2.95,0,.21,.085,.62);
        }
        part('stone',0,3.64,0,2.40,1.12,.45);
        part('trim',0,2.97,0,2.68,.24,.62);
        part('trim',0,3.10,0,2.80,.08,.68);
        // The sign is attached to the header, not floating in the corridor.
        if(!plaqueMats.has(room)){
          const safe=room.startsWith('safe');
          const canvas=document.createElement('canvas');canvas.width=512;canvas.height=120;
          const g=canvas.getContext('2d');g.fillStyle=safe?'#163c30':'#262522';g.fillRect(0,0,512,120);
          g.strokeStyle='#a58756';g.lineWidth=8;g.strokeRect(5,5,502,110);
          g.textAlign='center';g.textBaseline='middle';g.fillStyle='#f2e1bd';g.font='bold 42px Inter,sans-serif';
          g.fillText(ROOMS[room].name,256,61,470);
          const tex=new THREE.CanvasTexture(canvas);tex.colorSpace=THREE.SRGBColorSpace;
          plaqueMats.set(room,new THREE.MeshPhongMaterial({map:tex,shininess:10}));
        }
        const plaque=plaqueMats.get(room);
        for(const side of [-1,1]){
          const board=new THREE.Mesh(new THREE.PlaneGeometry(2.45,.58),plaque),v=pt(0,side*.237);
          board.position.set(v.x,3.52,v.z);board.rotation.y=yaw+(side===1?0:Math.PI);scene.add(board);
        }
        const root=new THREE.Group();root.position.set(d.x,0,d.z);root.rotation.y=yaw;
        for(const side of [-1,1]){
          const hinge=new THREE.Group();hinge.position.set(side*DOOR_HALF_OPENING,0,0);root.add(hinge);
          const panel=new THREE.Mesh(geo,wood);panel.scale.set(DOOR_LEAF_WIDTH,2.85,.14);
          panel.position.set(-side*DOOR_LEAF_WIDTH/2,1.465,0);hinge.add(panel);
          // A single solid brass handle assembly visible on both faces.
          const handle=new THREE.Mesh(geo,brass);handle.scale.set(.07,.26,.23);
          handle.position.set(-side*(DOOR_LEAF_WIDTH-.15),1.20,0);hinge.add(handle);
          d.leaves.push({side,hinge});
        }
        scene.add(root);roomDoors.push(d);
      }
      // One shared instanced draw call per static frame material.
      for(const [key,parts] of Object.entries(frameParts)){
        const material={stone,trim,brass}[key];
        const inst=new THREE.InstancedMesh(geo,material,parts.length),dummy=new THREE.Object3D();
        parts.forEach((v,i)=>{dummy.position.set(v.x,v.y,v.z);dummy.rotation.set(0,v.yaw,0);dummy.scale.set(v.w,v.h,v.d);dummy.updateMatrix();inst.setMatrixAt(i,dummy.matrix);});
        inst.instanceMatrix.needsUpdate=true;inst.computeBoundingSphere();scene.add(inst);
      }
    }
    function setDoorAngle(d,angle){
      d.angle=angle;for(const {side,hinge} of d.leaves)hinge.rotation.y=-side*angle;
    }
    function resetRoomDoors(){
      for(const d of roomDoors){d.target=0;setDoorAngle(d,0);}
    }
    function doorwayOccupied(d){
      return [player,enemy].some(a=>{
        if(!a)return false;const p=doorLocal(d,a.x,a.z);
        return Math.abs(p.x)<1.65&&p.z> -1.65&&p.z<.65;
      });
    }
    function updateRoomDoors(dt){
      for(const d of roomDoors){
        if(d.target===d.angle)continue;
        // Never shut or swing a panel through either character. Movement can resume
        // as soon as the obstructing actor steps away.
        const next=d.angle+Math.sign(d.target-d.angle)*Math.min(Math.abs(d.target-d.angle),dt*2.9);
        if([player,enemy].some(a=>a&&doorLeafHits(d,a.x,a.z,.52,next)))continue;
        setDoorAngle(d,next);
      }
    }
    function getNearestRoomDoor(){
      let best=null,bestScore=Infinity;
      for(const d of roomDoors){
        const distance=Math.hypot(player.x-d.x,player.z-d.z);
        if(distance>2.8)continue;
        // At a cross-passage the opposite doors can be equally close. Prefer
        // the one Amaan is looking at, without requiring pixel-perfect aim.
        const facing=distance>.001?((-Math.sin(player.yaw)*(d.x-player.x)-Math.cos(player.yaw)*(d.z-player.z))/distance):0;
        const score=distance-.72*facing;
        if(score>=bestScore)continue;
        const q=doorLocal(d,player.x,player.z);
        if(Math.abs(q.x)>1.65)continue;
        // Check the approach to the nearest face, without ray-testing through
        // the very door that the player wants to open.
        const side=q.z>=0?1:-1;
        const x=d.x+d.sn*side*.24,z=d.z+d.cs*side*.24;
        if(!hasLOS(player.x,player.z,x,z)&&Math.abs(q.z)>.7)continue;
        best=d;bestScore=score;
      }
      return best;
    }
    function requestEnemyDoor(stepX,stepZ){
      if(!enemy||enemy.state==='posing')return;
      for(const d of roomDoors){
        if(d.room.startsWith('safe')||Math.hypot(enemy.x-d.x,enemy.z-d.z)>2.8)continue;
        const a=doorLocal(d,enemy.x,enemy.z),b=doorLocal(d,stepX,stepZ);
        // Open only doors across the route, not unrelated neighbouring doors.
        if(a.z*b.z<=0&&segmentRect(a,b,-1.3,1.3,-.18,.18)){
          if(!d.target){
            d.target=Math.PI/2;
            if(Math.hypot(player.x-d.x,player.z-d.z)<13)sound.playCreak();
          }
          if(d.angle<1.42&&Math.abs(a.z)<1.8)return true;
        }
      }
      return false;
    }
    function drawDoorMarkers(ctx,cell){
      for(const d of roomDoors){
        const x=(d.x/TILE+COLS*.5)*cell,y=(d.z/TILE+ROWS*.5)*cell,span=cell*.32;
        ctx.strokeStyle=d.angle>1.35?'#668c80':'#bb9a77';ctx.lineWidth=1.2;
        ctx.beginPath();ctx.moveTo(x-d.cs*span,y+d.sn*span);ctx.lineTo(x+d.cs*span,y-d.sn*span);ctx.stroke();
      }
    }

    function buildInstancedMansion() {
      // MeshPhongMaterial ensures crisp per-pixel SpotLight illumination across large surfaces!
      const phongOpts = { shininess: 18, specular: 0x222222 };
      const wallMat = new THREE.MeshPhongMaterial({ map: makeHorrorWallTex(), ...phongOpts });
      const mats = {
        stone: new THREE.MeshPhongMaterial({ map: makeFloorTex('stone'), ...phongOpts }),
        carpet: new THREE.MeshPhongMaterial({ map: makeFloorTex('carpet'), shininess: 8, specular: 0x111111 }),
        canteen: new THREE.MeshPhongMaterial({ map: makeFloorTex('canteen'), shininess: 28, specular: 0x333333 }),
        woodFloor: new THREE.MeshPhongMaterial({ map: makeFloorTex('wood'), ...phongOpts }),
        safe: new THREE.MeshPhongMaterial({ map: makeFloorTex('safe'), shininess: 24, specular: 0x224433 }),
        ceil: new THREE.MeshPhongMaterial({ color: 0x1c1a20, shininess: 10, specular: 0x111111 })
      };

      const buckets = { wall: [], carpet: [], ceil: [], floors: Object.fromEntries(Object.keys(palaceTheme).map(k=>[k,[]])) };

      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const ch = MAP[r][c];
          const x = (c - COLS * 0.5 + 0.5) * TILE;
          const z = (r - ROWS * 0.5 + 0.5) * TILE;

          if (ch === '1') {
            buckets.wall.push([x, z]);
          } else {
            const room = getRoomByCell(r, c);
            buckets.floors[room.id].push([x,z]);
            if(room.id!=='courtyard') buckets.ceil.push([x,z]);
            if(ch==='2'||ch==='P'||ch==='M'||ch==='E'||(room.id==='print'&&c===25)) buckets.carpet.push([x,z]);
            if (ch === 'P') { player.spawnX = x; player.spawnZ = z; }
            else if (ch === 'E') createExitGate(x, z);
          }
        }
      }

      const dummy = new THREE.Object3D();
      const addInst = (geo, mat, arr, y, rotX = 0) => {
        if (!arr.length) return;
        const inst = new THREE.InstancedMesh(geo, mat, arr.length);
        arr.forEach((p, i) => {
          dummy.position.set(p[0], y, p[1]);
          dummy.rotation.set(rotX, 0, 0);
          dummy.updateMatrix();
          inst.setMatrixAt(i, dummy.matrix);
        });
        scene.add(inst);
      };

      addInst(new THREE.BoxGeometry(TILE, WALL_H, TILE), wallMat, buckets.wall, WALL_H * 0.5);
      const fGeo = new THREE.PlaneGeometry(TILE, TILE);
      for(const [id,cells] of Object.entries(buckets.floors)){
        const mat=new THREE.MeshPhongMaterial({map:palaceFloorTexture(id),shininess:id==='central'?22:12,specular:0x292929});
        addInst(fGeo,mat,cells,0,-Math.PI*.5);
      }
      addInst(new THREE.PlaneGeometry(TILE * 0.72, TILE), mats.carpet, buckets.carpet, 0.015, -Math.PI * 0.5);
      addInst(fGeo,mats.ceil,buckets.ceil,WALL_H,Math.PI*.5);

    }

    function buildDetailedRooms() {
      const pOpts = { shininess: 18, specular: 0x222222 };
      const darkStoneMat = new THREE.MeshPhongMaterial({ color: 0x2b2c32, ...pOpts });
      const tealMetalMat = new THREE.MeshPhongMaterial({ color: 0x1b5650, shininess: 26, specular: 0x223333 });
      const darkWoodMat = new THREE.MeshPhongMaterial({ color: 0x4f311c, ...pOpts });
      const counterTopMat = new THREE.MeshPhongMaterial({ color: 0xe6e0d2, shininess: 24, specular: 0x333333 });
      const steelMat = new THREE.MeshPhongMaterial({ color: 0xb0b8c4, shininess: 48, specular: 0x555555 });
      const whitePlateMat = new THREE.MeshPhongMaterial({ color: 0xf1f5f9, shininess: 32 });
      const goldMat = new THREE.MeshBasicMaterial({ color: 0xe5b24c });
      const bookMat = new THREE.MeshPhongMaterial({ map: makeBookshelfTex(), ...pOpts });
      const bundleMat = new THREE.MeshPhongMaterial({ map: makeNewspaperBundleTex(), ...pOpts });
      const pos = (r, c) => gridToWorld(r+9, c+9, { x: 0, z: 0 });

      // Hanging Brass Chandeliers in Central Hall
      [5, 11, 17].forEach(r => {
        const p = pos(r, 11);
        const ch = new THREE.Group();
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.8, 6), goldMat); rod.position.y = WALL_H - 0.4;
        const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.65, 0.04, 6, 16), goldMat); hoop.rotation.x = Math.PI * 0.5; hoop.position.y = WALL_H - 0.85;
        ch.add(rod, hoop);
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI * 2) / 6;
          const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), new THREE.MeshBasicMaterial({ color: 0xfef08a }));
          bulb.position.set(Math.cos(a) * 0.65, WALL_H - 0.78, Math.sin(a) * 0.65);
          ch.add(bulb);
        }
        ch.position.set(p.x, 0, p.z);
        scene.add(ch);
      });

      // Scattered loose papers on floor
      const paperGeo = new THREE.PlaneGeometry(0.34, 0.44);
      const paperMat = new THREE.MeshPhongMaterial({ color: 0xe5e1d5, shininess: 5 });
      [[10, 11], [11, 10], [12, 11], [8, 12], [10, 16], [11, 17], [9, 4], [10, 5]].forEach(([r, c], idx) => {
        const p = pos(r, c);
        if(isWall(r+9,c+9))return;
        const sheet = new THREE.Mesh(paperGeo, paperMat);
        sheet.rotation.x = -Math.PI * 0.5; sheet.rotation.z = idx * 0.9;
        sheet.position.set(p.x + ((idx % 3) - 1) * 0.6, 0.025, p.z + ((idx % 2) - 0.5) * 0.7);
        scene.add(sheet);
      });

      // Vintage Satire Posters
      const posterP = pos(14, 11);
      const poster1 = new THREE.Mesh(
        new THREE.PlaneGeometry(2.1, 1.35),
        new THREE.MeshPhongMaterial({ map: makePosterTex("जनहित में जारी", "Yahaan Thookna...", "Board par likha hai", "MKR / DEL / 014"), shininess: 10 })
      );
      poster1.position.set(posterP.x + 1.92, 2.2, posterP.z);
      poster1.rotation.y = -Math.PI * 0.5;
      scene.add(poster1);

      const posterP2 = pos(6, 11);
      const poster2 = new THREE.Mesh(
        new THREE.PlaneGeometry(2.1, 1.35),
        new THREE.MeshPhongMaterial({ map: makePosterTex("NOTICE", "NO UNSCRIPTED", "QUESTIONS ALLOWED!", "TAMASHA MAHAL"), shininess: 10 })
      );
      poster2.position.set(posterP2.x - 1.92, 2.2, posterP2.z);
      poster2.rotation.y = Math.PI * 0.5;
      scene.add(poster2);

      // 2. CANTEEN (West Wing): Teal/wood counters, plates, canisters, kettle, kulhads & Chai patti + Doodh
      const c1 = pos(8, 3);
      const counter1 = new THREE.Group();
      const cBase = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.95, 1.35), tealMetalMat); cBase.position.y = 0.475;
      const cWood = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.85, 1.38), darkWoodMat); cWood.position.y = 0.45;
      const cTop = new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.1, 1.5), counterTopMat); cTop.position.y = 0.98;
      for (let i = 0; i < 4; i++) {
        const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.22, 0.03, 12), whitePlateMat);
        plate.position.set(-1.6, 1.05 + i * 0.035, 0.1);
        counter1.add(plate);
      }
      const canister = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.44, 12), steelMat); canister.position.set(-2.3, 1.24, 0);
      const kettle = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.36, 10), steelMat); kettle.position.set(1.8, 1.2, 0.1);
      const kulhadMat = new THREE.MeshPhongMaterial({ color: 0xb45309, shininess: 12 });
      for (let k = 0; k < 3; k++) {
        const kul = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.04, 0.11, 8), kulhadMat);
        kul.position.set(1.1 + k * 0.18, 1.08, 0.2); counter1.add(kul);
      }
      counter1.add(cBase, cWood, cTop, canister, kettle);
      counter1.position.set(c1.x, 0, c1.z);
      scene.add(counter1);

      const c2 = pos(12, 4);
      const counter2 = new THREE.Group();
      const c2Base = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.95, 1.35), tealMetalMat); c2Base.position.y = 0.475;
      const c2Top = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.1, 1.5), counterTopMat); c2Top.position.y = 0.98;
      counter2.add(c2Base, c2Top); counter2.position.set(c2.x, 0, c2.z + 1.1); scene.add(counter2);

      const menuP = pos(7, 4);
      const menuBoard = new THREE.Mesh(
        new THREE.PlaneGeometry(2.6, 1.55),
        new THREE.MeshPhongMaterial({ map: makePosterTex("चाय का समय", "Chai ₹10 · Samosa ₹15", "Sawaal poochna mehenga padega.", "MKR / DEL / 012", "#141c1a", "#f3f4f6", "#f59e0b"), shininess: 12 })
      );
      menuBoard.position.set(menuP.x, 2.35, menuP.z - 1.9);
      scene.add(menuBoard);

      // Items sit on the actual countertop mesh, away from existing tableware.
      createMissionItem('chai_patti','Chai patti',cTop,-.83,.34,'jar',.18);
      createMissionItem('doodh','Doodh',cTop,2.58,-.27,'bottle',-.35);

      // 3. PRINT ROOM (East Wing): Industrial Printing Press with Rotating Gear Wheels + Press Tape
      const prP = pos(10, 18);
      const press = new THREE.Group();
      const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.85, 6.2), tealMetalMat); chassis.position.y = 0.925;
      const drum1 = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 2.5, 16), counterTopMat);
      drum1.rotation.z = Math.PI * 0.5; drum1.position.set(0, 2.15, -1.5);
      const drum2 = drum1.clone(); drum2.position.z = 1.5;
      press.add(chassis, drum1, drum2);
      [-2.0, 0, 2.0].forEach(gz => {
        const wheel = new THREE.Group(); wheel.position.set(-1.24, 1.35, gz);
        const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.14, 16), whitePlateMat);
        rim.rotation.z = Math.PI * 0.5;
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.72, 0.1), darkStoneMat);
        wheel.add(rim, spoke);
        press.add(wheel);
        pressGearWheels.push(wheel);
      });
      press.position.set(prP.x + 0.8, 0, prP.z);
      scene.add(press);

      let tapeSupport=null;
      [[8, 16], [12, 17], [11, 20]].forEach(([r, c]) => {
        const p = pos(r, c);
        const stack = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.55, 1.1), bundleMat);
        stack.position.set(p.x, 0.775, p.z); scene.add(stack);
        if(r===12&&c===17)tapeSupport=stack;
      });

      const stP = pos(7, 18);
      const stencil = new THREE.Mesh(
        new THREE.PlaneGeometry(3.4, 1.1),
        new THREE.MeshBasicMaterial({ map: makePlaqueTex("EXTRA! EXTRA!", "SAWAAL GAYAB!", "#112224", "#d4a13e", "#fef08a") })
      );
      stencil.position.set(stP.x, 2.5, stP.z - 1.9);
      scene.add(stencil);

      // Item in Print Room: Press Tape
      createMissionItem('tape','Press Tape',tapeSupport,.10,-.08,'tape',.32);

      // 4. GRAND LIBRARY (North-West): Bookshelves, Study Desk, Swinging Pendulum Clock & Adrak
      [[1, 2], [1, 4], [1, 6], [3, 1], [5, 1]].forEach(([r, c]) => {
        const p = pos(r, c);
        const north = r === 1;
        const shelf = new THREE.Mesh(new THREE.BoxGeometry(north ? 3.2 : 0.85, 3.5, north ? 0.85 : 3.2), bookMat);
        shelf.position.set(north ? p.x : p.x - 1.45, 1.75, north ? p.z - 1.45 : p.z);
        scene.add(shelf);
      });

      // Swinging Grandfather Clock in Library
      const clkP = pos(2, 6);
      const clockG = new THREE.Group();
      const clkBody = new THREE.Mesh(new THREE.BoxGeometry(0.85, 2.9, 0.6), darkWoodMat); clkBody.position.y = 1.45;
      const clkFace = new THREE.Mesh(new THREE.CircleGeometry(0.28, 16), counterTopMat); clkFace.position.set(0, 2.35, 0.31);
      clockPendulum = new THREE.Group(); clockPendulum.position.set(0, 1.8, 0.32);
      const pRod = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.75, 0.02), goldMat); pRod.position.y = -0.37;
      const pBob = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.04, 12), goldMat); pBob.rotation.x = Math.PI * 0.5; pBob.position.y = -0.78;
      clockPendulum.add(pRod, pBob);
      clockG.add(clkBody, clkFace, clockPendulum);
      clockG.position.set(clkP.x, 0, clkP.z - 1.2);
      scene.add(clockG);

      // Study Desk & Adrak in Grand Library
      const deskP = pos(4, 4);
      const desk = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.9, 1.2), darkWoodMat);
      desk.position.set(deskP.x, 0.45, deskP.z); scene.add(desk);
      const gingerPlate=new THREE.Mesh(new THREE.CylinderGeometry(.27,.23,.032,16),counterTopMat);
      gingerPlate.position.set(deskP.x+.35,.916,deskP.z+.05);scene.add(gingerPlate);
      createMissionItem('adrak','Adrak',gingerPlate,0,0,'ginger',-.24);

      // 5. PRESS BRIEFING HALL (North-East): Podium with 3 Mics, Blinking Tripod TV Camera & VIP Chairs
      const podP = pos(2, 18);
      const pod = new THREE.Group();
      const podBody = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.15, 0.9), darkWoodMat); podBody.position.y = 0.575;
      [-0.4, 0, 0.4].forEach(mx => {
        const mic = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.35, 6), goldMat); mic.position.set(mx, 1.3, 0.2);
        pod.add(mic);
      });
      pod.add(podBody); pod.position.set(podP.x, 0, podP.z); scene.add(pod);

      const camP = pos(4, 18);
      const tripod = new THREE.Group();
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.4, 1.3, 6), darkStoneMat); leg.position.y = 0.65;
      const camBox = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.35, 0.7), darkStoneMat); camBox.position.y = 1.45;
      recLedMesh = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 6), new THREE.MeshBasicMaterial({ color: 0xef4444 }));
      recLedMesh.position.set(0.15, 1.55, -0.36);
      tripod.add(leg, camBox, recLedMesh); tripod.position.set(camP.x, 0, camP.z); scene.add(tripod);

      // Safe rooms now use the same solid framed door system, with green plaques.
    }

    function makeProductLabel(name, secondary, base, ink, band) {
      const canvas=document.createElement('canvas');canvas.width=512;canvas.height=128;
      const g=canvas.getContext('2d');
      g.fillStyle=base;g.fillRect(0,0,512,128);
      g.fillStyle=band;g.fillRect(0,0,512,16);g.fillRect(0,112,512,16);
      g.textAlign='center';g.fillStyle=ink;g.font='bold 25px Arial,sans-serif';
      for(const x of [128,384]){
        g.fillText(name,x,58);g.font='bold 17px Arial,sans-serif';g.fillText(secondary,x,87);
        g.font='bold 25px Arial,sans-serif';
      }
      const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
      return new THREE.MeshPhongMaterial({map:texture,shininess:8,specular:0x141414});
    }

    // All item meshes use local physical dimensions, ordinary light-reactive
    // materials, and a supporting prop's real world-space bounding box.
    function createMissionItem(id,label,support,offsetX,offsetZ,shape,yaw=0){
      const group=new THREE.Group();
      const material=(color,shininess=12)=>new THREE.MeshPhongMaterial({color,shininess,specular:0x252525});
      const add=(geometry,mat,x,y,z,sx=1,sy=1,sz=1)=>{
        const mesh=new THREE.Mesh(geometry,mat);mesh.position.set(x,y,z);mesh.scale.set(sx,sy,sz);group.add(mesh);return mesh;
      };
      const cyl=(rTop,rBottom,h,mat,x,y,z,open=false)=>add(new THREE.CylinderGeometry(rTop,rBottom,h,16,1,open),mat,x,y,z);
      const box=(w,h,d,mat,x,y,z)=>add(new THREE.BoxGeometry(w,h,d),mat,x,y,z);
      if(shape==='jar'){
        const tin=material(0x69442b,25),lid=material(0x977c51,35);
        const bottom=material(0x4b3a2c,18);
        cyl(.145,.145,.32,tin,0,.17,0);
        cyl(.151,.151,.024,bottom,0,.012,0);
        cyl(.156,.156,.045,lid,0,.345,0);
        cyl(.148,.148,.205,makeProductLabel('CHAI','PATTI','#c6a77c','#402d23','#765338'),0,.167,0,true);
        // Rolled rim on an ordinary kitchen tin.
        cyl(.153,.153,.013,lid,0,.317,0);
      }else if(shape==='bottle'){
        const milk=material(0xe0ded1,24),cap=material(0x538b9b,22);
        cyl(.125,.12,.31,milk,0,.155,0);
        cyl(.064,.125,.085,milk,0,.3525,0);
        cyl(.061,.061,.075,milk,0,.4325,0);
        cyl(.071,.071,.045,cap,0,.47,0);
        cyl(.126,.126,.145,makeProductLabel('DOODH','MILK','#e1ded0','#263e4d','#66909d'),0,.17,0,true);
      }else if(shape==='tape'){
        // Compact audio cassette laid flat, not an upright floating block.
        const body=material(0x222427,32),paper=material(0xb4ae97,8),dark=material(0x131417,22),spool=material(0x827d70,22);
        box(.46,.075,.29,body,0,.0375,0);
        box(.395,.004,.205,paper,0,.078,0);
        box(.29,.005,.090,dark,0,.082,0);
        for(const x of [-.105,.105]){
          cyl(.037,.037,.008,spool,x,.087,0);
          cyl(.012,.012,.009,dark,x,.089,0);
        }
        box(.21,.006,.043,dark,0,.082,.093);
      }else if(shape==='ginger'){
        const skins=[material(0xb99460,9),material(0xa78350,8),material(0xc6a777,10)];
        for(const [i,x,y,z,sx,sy,sz,angle] of [
          [0,-.055,.093,.005,.115,.061,.066,.3],
          [1,.072,.084,-.025,.104,.052,.053,-.5],
          [2,-.105,.084,.077,.066,.049,.078,.8],
          [1,.043,.095,.076,.052,.060,.083,-.35],
          [2,.129,.074,.034,.049,.040,.043,0],
          [0,-.112,.080,-.065,.062,.046,.055,.5]
        ]){
          const root=add(new THREE.SphereGeometry(1,10,7),skins[i],x,y,z,sx,sy,sz);root.rotation.y=angle;
        }
      }else throw new Error('Unknown mission item '+shape);
      // Ensure the matrix chain is current even when its supporting surface
      // belongs to a just-created furniture group.
      support.updateWorldMatrix(true,true);
      const surface=new THREE.Box3().setFromObject(support);
      const center=surface.getCenter(new THREE.Vector3());
      group.rotation.y=yaw;
      group.updateMatrixWorld(true);
      const bounds=new THREE.Box3().setFromObject(group);
      const margin=.035;
      const minX=surface.min.x-bounds.min.x+margin,maxX=surface.max.x-bounds.max.x-margin;
      const minZ=surface.min.z-bounds.min.z+margin,maxZ=surface.max.z-bounds.max.z-margin;
      if(minX>maxX||minZ>maxZ)throw new Error('Mission item too large for surface: '+id);
      const x=Math.max(minX,Math.min(maxX,center.x+offsetX));
      const z=Math.max(minZ,Math.min(maxZ,center.z+offsetZ));
      const y=surface.max.y-bounds.min.y+.001;
      group.position.set(x,y,z);scene.add(group);
      missionItems.push({id,label,mesh:group,x,z,support,baseY:y,collected:false});
    }

    function registerTableHideSpot(x,z,room,width) {
      const distance=width/2+.65;
      hideSpots.push({kind:'table',room,x,z,viewY:.48,
        exits:[-1,1].map(side=>({x:x+side*distance,z,yaw:side===1?-Math.PI/2:Math.PI/2}))});
    }

    function buildCupboards() {
      const grain=makeCupboardTex();
      const style={
        walnut:new THREE.MeshPhongMaterial({map:grain,color:0xc6a17d,shininess:18}),
        darkwood:new THREE.MeshPhongMaterial({map:grain,color:0x8e7762,shininess:12}),
        metal:new THREE.MeshPhongMaterial({color:0x41484a,shininess:34,specular:0x707879})
      };
      const edgeWood=new THREE.MeshPhongMaterial({color:0x33241c,shininess:12});
      const edgeMetal=new THREE.MeshPhongMaterial({color:0x293032,shininess:24});
      const brass=new THREE.MeshPhongMaterial({color:0x9c7843,shininess:55,specular:0xaaa28a});
      const iron=new THREE.MeshPhongMaterial({color:0x8b9292,shininess:48});
      const unit=new THREE.BoxGeometry(1,1,1);
      const dirs={N:[-1,0,0],E:[0,1,-Math.PI/2],S:[1,0,Math.PI],W:[0,-1,Math.PI/2]};
      for(const [r,c,dir,finish] of CUPBOARD_LAYOUT){
        const [dr,dc,yaw]=dirs[dir];
        if(isWall(r,c)||!isWall(r+dr,c+dc))continue;
        const q=gridToWorld(r,c,{});
        const fx=-dc,fz=-dr;
        const cx=q.x+dc*1.46,cz=q.z+dr*1.46;
        const wardrobe=new THREE.Group(),mat=style[finish],trim=finish==='metal'?edgeMetal:edgeWood,handle=finish==='metal'?iron:brass;
        const box=(x,y,z,w,h,d,m=mat)=>{
          const mesh=new THREE.Mesh(unit,m);mesh.position.set(x,y,z);mesh.scale.set(w,h,d);wardrobe.add(mesh);
        };
        // Cabinet shell with no solid block inside. Back sits ~10 cm off masonry.
        box(0,.085,0,1.68,.17,.86,trim);
        box(0,2.69,0,1.68,.14,.86,trim);
        box(0,1.42,-.40,1.52,2.54,.08,mat);
        for (const side of [-1,1])box(side*.785,1.42,0,.105,2.56,.86,mat);
        box(0,.20,0,1.48,.075,.78,mat);
        // Two closed panelled doors, with subtle louver ventilation at eye height.
        // Gaps are real geometry: the hidden camera looks out between the slats.
        for(const side of [-1,1]){
          const x=side*.385;
          box(x,.75,.421,.746,1.14,.065,mat);
          box(x,2.175,.421,.746,.90,.065,mat);
          for(const yy of [.75,2.175]){
            const h=yy<1?1.04:.80;
            box(x,yy,.46,.60,h,.022,trim);
            box(x,yy,.479,.53,h-.075,.022,mat);
          }
          for(const xx of [x-.348,x+.348])box(xx,1.49,.427,.055,.35,.069,trim);
          for(let j=0;j<7;j++)box(x,1.34+j*.051,.425,.681,.023,.062,mat);
          box(side*.10,1.13,.49,.065,.205,.065,handle);
          box(side*.10,1.23,.49,.087,.042,.064,handle);
          box(side*.10,1.03,.49,.087,.042,.064,handle);
        }
        box(0,2.77,0,1.75,.045,.90,trim);
        wardrobe.position.set(cx,0,cz);wardrobe.rotation.y=yaw;scene.add(wardrobe);
        const envelopeW=dc?.90:1.75,envelopeD=dc?1.75:.90;
        addPalaceObstacle(cx,cz,envelopeW,envelopeD);
        // Front of the cabinet faces the interior; entry / exit remains on the aisle.
        const exitYaw=Math.atan2(-fx,-fz);
        hideSpots.push({kind:'cupboard',room:getRoomByCell(r,c).id,x:cx,z:cz,viewY:1.515,
          exits:[{x:cx+fx*1.10,z:cz+fz*1.10,yaw:exitYaw}],wall:{r,c,dir}});
      }
    }

    function sanitizeHideSpots() {
      // Exclude any side whose standing exit is obstructed by other room furniture.
      // Do this after all props have been built, before the mission starts.
      for(let i=hideSpots.length-1;i>=0;i--){
        const h=hideSpots[i];
        h.exits=h.exits.filter(e=>!collidesWall(e.x,e.z,.50,false));
        if(!h.exits.length)hideSpots.splice(i,1);
      }
    }

    function createExitGate(x, z) {
      const group = new THREE.Group();
      const doorMat = new THREE.MeshBasicMaterial({ color: 0x991b1b });
      const door = new THREE.Mesh(new THREE.BoxGeometry(3.4, 3.4, 0.3), doorMat);
      door.position.set(x, 1.7, z - 1.6);
      const signMat = new THREE.MeshBasicMaterial({
        map: makePlaqueTex("EXIT LOCKED", "COLLECT 4 ITEMS FIRST", "#450a0a", "#ef4444", "#fca5a5")
      });
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 0.8), signMat);
      sign.position.set(x, 3.55, z - 1.38);
      group.add(door, sign); scene.add(group);
      exitGate = { door, doorMat, signMat, x, z, unlocked: false };
    }

    // =========================================================================
    // 9. SCULPTED NON-ROBLOX 3D MITRAMAN (~2.35 UNITS TALL)
    // =========================================================================
    function buildMitraman() {
      const root = new THREE.Group();
      const procContainer = new THREE.Group();
      const glbContainer = new THREE.Group();
      glbContainer.visible = false;

      const kurtaMat = new THREE.MeshPhongMaterial({ color: 0xede7da, shininess: 14, specular: 0x222222 });
      const jacketMat = new THREE.MeshPhongMaterial({ map: makeKurtaJacketTex(), shininess: 18, specular: 0x222222 });
      const shoeMat = new THREE.MeshPhongMaterial({ color: 0x1c1917, shininess: 38 });
      const skinMat = new THREE.MeshPhongMaterial({ color: 0xdab69c, shininess: 18 });
      const beardMat = new THREE.MeshPhongMaterial({ color: 0xf1f5f9, shininess: 14 });
      const goldMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
      const chromeMat = new THREE.MeshPhongMaterial({ color: 0xd4d4d8, shininess: 80, specular: 0xffffff });
      const faceMat = new THREE.MeshPhongMaterial({ map: makeMitramanFaceTex(), shininess: 18 });

      // Smooth Capsule Legs + Dark Leather Shoes
      const makeLeg = (sx) => {
        const hip = new THREE.Group(); hip.position.set(sx * 0.16, 0.96, 0);
        const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.36, 8, 12), kurtaMat); thigh.position.y = -0.24;
        const calf = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.36, 8, 12), kurtaMat); calf.position.y = -0.66;
        const shoe = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.16, 6, 10), shoeMat);
        shoe.rotation.x = Math.PI * 0.5; shoe.position.set(0, -0.90, 0.06);
        hip.add(thigh, calf, shoe);
        return hip;
      };
      const legL = makeLeg(-1), legR = makeLeg(1);

      // Tailored Kurta & Nehru Jacket Torso via LatheGeometry
      const body = new THREE.Group(); body.position.y = 0.95;
      const torsoPts = [
        new THREE.Vector2(0.01, -0.26),
        new THREE.Vector2(0.32, -0.24), // Flared kurta hem
        new THREE.Vector2(0.27, 0.15),  // Tapered waist
        new THREE.Vector2(0.33, 0.62),  // Broad chest/shoulders
        new THREE.Vector2(0.22, 0.84),
        new THREE.Vector2(0.13, 0.92),  // Mandarin collar
        new THREE.Vector2(0.11, 0.98)
      ];
      const torso = new THREE.Mesh(new THREE.LatheGeometry(torsoPts, 18), jacketMat);
      torso.scale.set(1.12, 1.0, 0.72);
      torso.rotation.y = Math.PI; // Align button placket forward (+Z)
      body.add(torso);

      // Smooth Capsule Articulated Arms + Golden Mic (Right) & Dangling Brass Key (Left)
      const makeArm = (sx, isRight) => {
        const sh = new THREE.Group(); sh.position.set(sx * 0.37, 0.76, 0);
        const shBall = new THREE.Mesh(new THREE.SphereGeometry(0.105, 10, 10), kurtaMat);
        const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.082, 0.28, 8, 10), kurtaMat); upper.position.y = -0.22;
        const elbow = new THREE.Group(); elbow.position.y = -0.40;
        const lower = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.26, 8, 10), kurtaMat); lower.position.y = -0.18;
        const hand = new THREE.Mesh(new THREE.SphereGeometry(0.072, 10, 10), skinMat); hand.position.y = -0.35;
        elbow.add(lower, hand);
        if (isRight) {
          // Detailed Golden Mic with Chrome Grill
          const micHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.022, 0.28, 10), goldMat);
          micHandle.rotation.x = Math.PI * 0.38; micHandle.position.set(0, -0.34, 0.12);
          const micHead = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 10), chromeMat);
          micHead.position.set(0, -0.26, 0.23);
          elbow.add(micHandle, micHead);
          elbow.rotation.x = -0.45;
        } else {
          // Dangling Brass Key on a Ring
          const keyRing = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.02, 6, 12), goldMat); keyRing.position.set(0, -0.42, 0.06);
          const keyShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.22, 6), goldMat); keyShaft.position.set(0, -0.56, 0.06);
          elbow.add(keyRing, keyShaft);
        }
        sh.add(shBall, upper, elbow);
        return { sh, elbow };
      };
      const armL = makeArm(-1, false);
      const armR = makeArm(1, true);
      body.add(armL.sh, armR.sh);

      // Sculpted Organic Head, Volumetric White Hair, Contoured Beard & Metallic Spectacles
      const headGroup = new THREE.Group(); headGroup.position.y = 1.18;
      const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.22, 20, 16), faceMat);
      cranium.scale.set(0.92, 1.08, 0.96);
      cranium.rotation.y = -Math.PI * 0.5; // Center painted portrait on +Z face

      // Sculpted Nose
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.095, 8), skinMat);
      nose.rotation.x = Math.PI * 0.42; nose.position.set(0, -0.01, 0.215);

      // Metallic Wire-Rim Spectacles
      const specL = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.008, 6, 16), chromeMat); specL.position.set(-0.072, 0.035, 0.195);
      const specR = specL.clone(); specR.position.x = 0.072;
      const specBridge = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.01, 0.01), chromeMat); specBridge.position.set(0, 0.035, 0.20);

      // Swept-back Volumetric White Hair
      const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.228, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.54), beardMat);
      hairCap.position.set(0, 0.04, -0.02); hairCap.rotation.x = -0.22;
      const sideLockL = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.14, 6, 8), beardMat); sideLockL.position.set(-0.18, 0.03, -0.03);
      const sideLockR = sideLockL.clone(); sideLockR.position.x = 0.18;

      // Full Contoured Sculpted White Beard & Mustache
      const beardChin = new THREE.Mesh(new THREE.SphereGeometry(0.195, 16, 12), beardMat);
      beardChin.scale.set(0.96, 0.85, 0.82); beardChin.position.set(0, -0.14, 0.06);
      const stacheL = new THREE.Mesh(new THREE.CapsuleGeometry(0.032, 0.08, 6, 8), beardMat);
      stacheL.rotation.z = Math.PI * 0.42; stacheL.position.set(-0.055, -0.055, 0.185);
      const stacheR = stacheL.clone(); stacheR.rotation.z = -Math.PI * 0.42; stacheR.position.x = 0.055;

      headGroup.add(cranium, nose, specL, specR, specBridge, hairCap, sideLockL, sideLockR, beardChin, stacheL, stacheR);
      body.add(headGroup);

      procContainer.add(legL, legR, body);
      root.add(procContainer, glbContainer);

      // Spinning Golden Sparkle Halo Ring (Camera Flash Pose)
      const sparkleGroup = new THREE.Group(); sparkleGroup.position.y = 2.48;
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI * 2) / 6;
        const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), goldMat);
        star.position.set(Math.cos(a) * 0.56, 0, Math.sin(a) * 0.56);
        sparkleGroup.add(star);
      }
      sparkleGroup.visible = false;

      // Subtle warm/crimson aura PointLight
      const glow = new THREE.PointLight(0xdc2626, 2.5, 12, 1.4);
      glow.position.set(0, 1.85, 0.45);
      root.add(sparkleGroup, glow);
      scene.add(root);

      enemy = {
        root, procContainer, glbContainer, body, headGroup, legL, legR, armL, armR, glow, sparkleGroup,
        hasGLB: false, useGLB: false, mixer: null,
        x: 0, z: 0, yaw: 0,
        state: 'patrol', wpIdx: 0, targetX: 0, targetZ: 0,
        chaseTimer: 0, stateTimer: 0, poseTimer: 0,
        animPhase: 0, stepTimer: 0, hbTimer: 0, subTimer: 3,
        sawPlayerHide: false
      };
    }

    function attachMitramanGLB(gltf, label) {
      if (!enemy) return;
      const fitted = fitModel(gltf.scene, 2.3);
      if (enemy.animator) enemy.animator.dispose();
      enemy.glbContainer.clear();
      enemy.glbContainer.add(fitted);
      enemy.animator = new CharacterAnimator(gltf.scene, gltf.animations);
      enemy.animator.play('Idle');
      enemy.clips = gltf.animations || [];
      enemy.hasGLB = true;
      enemy.useGLB = true;
      enemy.procContainer.visible = false;
      enemy.glbContainer.visible = true;
      document.getElementById('btn-toggle-mitra-rig').textContent = `👹 Mitraman: ${label}`;
    }

    function toggleMitramanRig() {
      if (!enemy || !enemy.hasGLB) { showToast('Load a Mitraman .GLB file first!'); return; }
      enemy.useGLB = !enemy.useGLB;
      enemy.procContainer.visible = !enemy.useGLB;
      enemy.glbContainer.visible = enemy.useGLB;
      document.getElementById('btn-toggle-mitra-rig').textContent = enemy.useGLB ? '👹 Mitraman: Custom GLB' : '👹 Mitraman: Sculpted 3D';
    }

    // =========================================================================
    // 10. CAMERA FLASH STUN (3 PIPS), INTERACTION & JUMPSCARE
    // =========================================================================
    function updateFlashPipsUI() {
      for (let i = 0; i < 3; i++) {
        const pip = document.getElementById(`pip-${i}`);
        pip.className = i < player.flashCharges
          ? 'w-2.5 h-2 rounded-sm bg-sky-400 shadow-[0_0_6px_#38bdf8]'
          : 'w-2.5 h-2 rounded-sm bg-zinc-700';
      }
      elTouchSnap.className = player.flashCharges > 0
        ? 'ergo-btn snap-ready w-full py-2 px-2.5 justify-between text-[11px]'
        : 'ergo-btn opacity-55 w-full py-2 px-2.5 justify-between text-[11px]';
    }

    function triggerCameraFlashStun() {
      if (gameState !== 'playing' || player.isHidden) return;
      if (player.flashCharges <= 0) {
        showToast('📸 SNAP recharging...');
        return;
      }
      player.flashCharges--;
      if (amaanChar.useGLB && amaanChar.animator) amaanChar.animator.trigger("Flash");
      updateFlashPipsUI();
      elCamFlash.style.opacity = '0.92';
      setTimeout(() => { elCamFlash.style.opacity = '0'; }, 180);

      const dx = enemy.x - player.x, dz = enemy.z - player.z;
      const dist = Math.hypot(dx, dz);
      const fwdX = -Math.sin(player.yaw), fwdZ = -Math.cos(player.yaw);
      const dot = dist > 0.01 ? (dx * fwdX + dz * fwdZ) / dist : 1;

      if (dist <= 16.5 && dot > 0.45 && hasLOS(player.x, player.z, enemy.x, enemy.z)) {
        player.photosSnapped++;
        sound.playCameraShutter(true);
        elShutterFrame.style.opacity = '1';
        setTimeout(() => { elShutterFrame.style.opacity = '0'; }, 850);
        enemy.state = 'posing'; enemy.poseTimer = 5.0;
        enemy.sparkleGroup.visible = true;
        const playedPose = voiceEngine.play('pose', dist);
        showSubtitle(playedPose ? VOICE_CONFIG.pose.subtitle : SUBTITLES_POSING[(Math.random() * SUBTITLES_POSING.length) | 0]);
        showToast('📸 MITRAMAN STUNNED! POSING FOR 5s!');
        triggerPhoneEvent('first_snap', 'editor', 'Chief News Editor', 'OMG WHAT A SHOT Amaan! Front page ready! 🔥');
      } else {
        sound.playCameraShutter(false);
        showToast('📸 Flash missed — face Mitraman!');
      }
    }

    function updateMissionUI() {
      const doneCount = missionItems.filter(i => i.collected).length;
      const parts = missionItems.map(i => i.collected ? `<span class="text-emerald-400">✓ ${i.label}</span>` : `<span>${i.label}</span>`);
      elChecklist.innerHTML = parts.join(' · ');
      if (doneCount >= missionItems.length && !exitGate.unlocked) {
        exitGate.unlocked = true;
        exitGate.doorMat.color.setHex(0x10b981);
        exitGate.signMat.map = makePlaqueTex("EXIT UNLOCKED", "ESCAPE NOW!", "#022c22", "#34d399", "#6ee7b7");
        exitGate.signMat.needsUpdate = true;
        triggerPhoneEvent('all_items', 'editor', 'Chief News Editor', 'ALL 4 ITEMS SECURED!! RUN TO THE NORTH EXIT GATE RIGHT NOW AMAAN! 🚨');
        showToast('All 4 items collected! North Exit Gate Unlocked!');
      }
    }

    function resetGame() {
      player.x = player.spawnX; player.z = player.spawnZ;
      player.yaw = 0; player.pitch = 0;
      player.stamina = 100; player.battery = 100;
      player.flashlightOn = true;
      player.flashCharges = 3; player.flashRechargeTimer = 0;
      player.isHidden = false; player.hiddenSpot = null; player.hiddenExit = null;
      player.inSafeRoom = false; player.currentRoomId = 'central';
      player.photosSnapped = 0; player.elapsedTime = 0;
      voiceEngine.stop();
      camera.up.set(0, 1, 0); camera.rotation.set(0, 0, 0, 'YXZ');

      torchSpot.intensity = 95;
      torchCore.intensity = 14;
      updateTorchUI(); updateFlashPipsUI();
      elHiddenBadge.classList.add('hidden'); elSafeBanner.classList.add('hidden');
      elPosingBanner.classList.add('hidden'); elSafeVignette.style.opacity = '0';
      elHideOverlay.style.opacity = '0'; elHideOverlay.removeAttribute('data-kind'); elDanger.style.opacity = '0';
      elSubBox.classList.add('hidden'); elJumpscare.style.display = 'none';

      missionItems.forEach(t => { t.collected = false; t.mesh.visible = true; });
      exitGate.unlocked = false;
      exitGate.doorMat.color.setHex(0x991b1b);
      exitGate.signMat.map = makePlaqueTex("EXIT LOCKED", "COLLECT 4 ITEMS FIRST", "#450a0a", "#ef4444", "#fca5a5");
      exitGate.signMat.needsUpdate = true;

      gridToWorld(18, 20, _tmpW);
      enemy.x = _tmpW.x; enemy.z = _tmpW.z;
      enemy.root.position.set(enemy.x, 0, enemy.z);
      enemy.state = 'patrol'; enemy.wpIdx = 0;
      if (enemy.animator) { enemy.animator.oneShot = 0; enemy.animator.play('Idle', false, true); }
      if (amaanChar.animator) { amaanChar.animator.oneShot = 0; amaanChar.animator.play('Idle', false, true); }
      enemy.chaseTimer = 0; enemy.stateTimer = 0; enemy.poseTimer = 0;
      enemy.sparkleGroup.visible = false; enemy.sawPlayerHide = false; enemy.subTimer = 3.0;

      resetPhone();
      elRoomName.textContent = ROOMS.central.name;
      resetRoomDoors();
      updateMissionUI();
    }

    function updateTorchUI() {
      const pct = Math.round(player.battery);
      elTorchSub.textContent = player.flashlightOn ? `ON · ${pct}%` : `OFF · ${pct}%`;
      elTouchTorch.className = player.flashlightOn
        ? 'ergo-btn torch-on py-2.5 px-1.5 flex-col gap-0.5 text-[10px]'
        : 'ergo-btn py-2.5 px-1.5 flex-col gap-0.5 text-[10px] opacity-75';
    }

    function setScreen(state) {
      gameState = state;
      elDisclaimer.classList.toggle('hidden', state !== 'disclaimer');
      elMenu.classList.toggle('hidden', state !== 'menu');
      elHud.classList.toggle('hidden', state !== 'playing' && state !== 'paused' && state !== 'phone');
      elPause.classList.toggle('hidden', state !== 'paused');
      elPhone.classList.toggle('hidden', state !== 'phone');
      elGameOver.classList.toggle('hidden', state !== 'gameover');
      elVictory.classList.toggle('hidden', state !== 'victory');
      syncTouchUIButtons();
      if (state === 'paused') renderPauseMapAndDirectory();
      if (state === 'phone') { document.getElementById('phone-toast').classList.add('hidden'); renderPhoneUI(); }
      if (state !== 'playing' && document.pointerLockElement) document.exitPointerLock();
    }

    function requestLock() {
      if (touchUIEnabled) return;
      try { if (renderer.domElement.requestPointerLock) renderer.domElement.requestPointerLock(); } catch (e) {}
    }

    function startMission() {
      sound.unlock(); voiceEngine.unlock();
      resetGame(); setScreen('playing'); requestLock();
    }

    function toggleFlashlight() {
      if (gameState !== 'playing') return;
      if (player.isHidden) { showToast('Keep the torch off while hiding'); return; }
      player.flashlightOn = !player.flashlightOn;
      torchSpot.intensity = player.flashlightOn ? 95 : 0;
      torchCore.intensity = player.flashlightOn ? 14 : 0;
      updateTorchUI(); sound.playClick();
    }

    function canApproachHideExit(exit, x=player.x, z=player.z) {
      const dx=exit.x-x,dz=exit.z-z;
      const distance=Math.hypot(dx,dz);
      if(distance>1.65||!hasLOS(x,z,exit.x,exit.z))return false;
      const steps=Math.max(1,Math.ceil(distance/.15));
      for(let i=1;i<=steps;i++){
        if(collidesWall(x+dx*i/steps,z+dz*i/steps,.48,false))return false;
      }
      return true;
    }

    function getNearestHideSpot() {
      let best=null,score=Infinity;
      for(const spot of hideSpots)for(const exit of spot.exits){
        const distance=Math.hypot(player.x-exit.x,player.z-exit.z);
        if(distance>=score||!canApproachHideExit(exit))continue;
        best={spot,exit};score=distance;
      }
      return best;
    }

    function handleHideAction(candidate=null) {
      if (gameState !== 'playing') return;
      if (player.isHidden) {
        const exit=player.hiddenExit;
        if(!exit||collidesWall(exit.x,exit.z,.5,false)){showToast('No room to climb out here');return;}
        player.isHidden = false;
        player.x=exit.x;player.z=exit.z;player.yaw=exit.yaw;player.pitch=0;
        player.hiddenSpot=null;player.hiddenExit=null;enemy.sawPlayerHide=false;
        elHiddenBadge.classList.add('hidden');elHideOverlay.style.opacity='0';elHideOverlay.removeAttribute('data-kind');
        sound.playCreak();
        return;
      }
      const found=candidate||getNearestHideSpot();
      if (!found || !canApproachHideExit(found.exit)) { showToast('Move closer to a cupboard door or open table side'); return; }
      const d=Math.hypot(enemy.x-player.x,enemy.z-player.z);
      // A flash-stunned enemy cannot see the player enter; an actively pursuing
      // enemy still requires breaking line of sight. Prevent hiding right beside him.
      const visible=hasLOS(enemy.x,enemy.z,player.x,player.z);
      if(enemy.state!=='posing'&&visible&&((enemy.state==='chase'&&d<(player.flashlightOn?17.5:10.5))||d<3.5)){
        showToast('He can see you · Break sight first!');return;
      }
      if(player.flashlightOn)toggleFlashlight();
      player.isHidden=true;player.hiddenSpot=found.spot;player.hiddenExit=found.exit;
      player.x=found.spot.x;player.z=found.spot.z;player.yaw=found.exit.yaw;player.pitch=0;
      enemy.sawPlayerHide=false;
      elHiddenBadge.textContent=found.spot.kind==='table'?'● UNDER TABLE · TORCH OFF':'● HIDDEN · TORCH OFF';
      elHiddenBadge.classList.remove('hidden');elHideOverlay.dataset.kind=found.spot.kind;elHideOverlay.style.opacity='1';
      sound.playCreak();
    }

    function getInteractable() {
      if (player.isHidden) return player.hiddenSpot.kind==='table'
        ? {type:'exit_hide',label:'[E] Climb out from under table',btnLabel:'↗ CLIMB OUT'}
        : {type:'exit_hide',label:'[E] Leave cupboard',btnLabel:'🚪 LEAVE CUPBOARD'};
      // Pick the nearest reachable object rather than the first in the array.
      let nearestItem=null,itemDistance=2.6;
      for(const t of missionItems){
        const distance=Math.hypot(player.x-t.x,player.z-t.z);
        if(!t.collected&&distance<itemDistance&&hasLOS(player.x,player.z,t.x,t.z)){
          nearestItem=t;itemDistance=distance;
        }
      }
      if(nearestItem)return {type:'item',label:`[E] Grab ${nearestItem.label}`,btnLabel:`✋ GRAB ${nearestItem.label.toUpperCase()}`,obj:nearestItem};
      if (exitGate && Math.hypot(player.x - exitGate.x, player.z - exitGate.z) < 2.9) {
        return exitGate.unlocked
          ? { type: 'exit_gate', label: '[E] Escape Tamasha Mahal!', btnLabel: '🚪 ESCAPE GATE', obj: exitGate }
          : { type: 'locked_gate', label: 'Exit Locked (Collect 4 items)', btnLabel: '🔒 GATE LOCKED', obj: exitGate };
      }
      const door=getNearestRoomDoor();
      if(door)return {type:'room_door',label:door.target?'[E] Close door':'[E] Open door',
        btnLabel:door.target?'🚪 CLOSE DOOR':'🚪 OPEN DOOR',obj:door};
      const found=getNearestHideSpot();
      if(found)return found.spot.kind==='table'
        ? {type:'hide',label:'[E] Hide under table',btnLabel:'↘ HIDE UNDER TABLE',obj:found}
        : {type:'hide',label:'[E] Hide in cupboard',btnLabel:'🚪 HIDE IN CUPBOARD',obj:found};
      return null;
    }

    function handleUseAction() {
      if (gameState !== 'playing') return;
      const target = getInteractable();
      if (!target) return;
      if (target.type === 'item') {
        target.obj.collected = true; target.obj.mesh.visible = false;
        sound.playPickupChime();
        showToast(`✓ Collected ${target.obj.label}!`);
        updateMissionUI();
      } else if (target.type === 'room_door') {
        const d=target.obj;
        if(d.target&&doorwayOccupied(d)){showToast('Step back to close door');return;}
        d.target=d.target?0:Math.PI/2;
        if(d.target&&doorLocal(d,player.x,player.z).z<0&&doorwayOccupied(d))showToast('Step back while door opens');
        sound.playCreak();
      } else if (target.type === 'hide' || target.type === 'exit_hide') {
        handleHideAction(target.obj);
      } else if (target.type === 'exit_gate') {
        sound.playPickupChime(); voiceEngine.play('giveup', 0);
        document.getElementById('victory-time').textContent = formatTime(player.elapsedTime);
        document.getElementById('victory-photos').textContent = String(player.photosSnapped);
        setScreen('victory');
      } else if (target.type === 'locked_gate') {
        showToast('Collect all 4 items first!');
      }
    }

    function triggerCapture() {
      if (gameState !== 'playing') return;
      setScreen('jumpscare');
      if (enemy.useGLB && enemy.animator && enemy.animator.find('Attack')) {
        try { scareView = new ScareView(enemy.glbContainer, enemy.clips); }
        catch (err) { console.warn('3D scare fallback',err); scareView = null; }
      }
      elJumpscare.classList.toggle('scare-3d', Boolean(scareView));
      sound.playJumpscare();
      voiceEngine.play('caught', 0);
      elJumpscare.style.display = 'flex';
      setTimeout(() => {
        elJumpscare.style.display = 'none';
        if (scareView) { scareView.dispose(); scareView = null; }
        elJumpscare.classList.remove('scare-3d');
        setScreen('gameover');
      }, 900);
    }

    // =========================================================================
    // 11. UPDATE LOOP (UPRIGHT CAMERA, COMPASS, AI, ANIMATIONS, MINIMAP)
    // =========================================================================
    let joyX = 0, joyY = 0, touchRunning = false, lastTime = 0;

    function updateCompass() {
      let targetX = exitGate.x, targetZ = exitGate.z, label = 'EXIT GATE';
      let bestDist = Infinity;
      for (let i = 0; i < missionItems.length; i++) {
        const it = missionItems[i];
        if (!it.collected) {
          const d = Math.hypot(it.x - player.x, it.z - player.z);
          if (d < bestDist) { bestDist = d; targetX = it.x; targetZ = it.z; label = it.label.toUpperCase(); }
        }
      }
      const dist = Math.hypot(targetX - player.x, targetZ - player.z);
      const angToTarget = Math.atan2(-(targetX - player.x), -(targetZ - player.z));
      let rel = angToTarget - player.yaw;
      while (rel > Math.PI) rel -= Math.PI * 2;
      while (rel < -Math.PI) rel += Math.PI * 2;
      elCompassArrow.style.transform = `rotate(${(-rel * 180 / Math.PI).toFixed(1)}deg)`;
      elCompassLabel.textContent = `${label} · ${Math.round(dist)}M`;

    }

    function updatePlayer(dt, now) {
      if (player.flashCharges < 3) {
        player.flashRechargeTimer += dt;
        if (player.flashRechargeTimer >= 9.0) {
          player.flashRechargeTimer = 0;
          player.flashCharges++;
          updateFlashPipsUI();
        }
      }

      // Gentle battery drain/regen
      if (player.flashlightOn) player.battery = Math.max(10, player.battery - dt * 0.25);
      else player.battery = Math.min(100, player.battery + dt * 2.5);
      updateTorchUI();

      worldToGrid(player.x, player.z, _tmpG1);
      const room = getRoomByCell(_tmpG1.r, _tmpG1.c);
      if (room.id !== player.currentRoomId) {
        player.currentRoomId = room.id;
        elRoomName.textContent = room.name;

      }

      const nowSafe = isSafeCell(_tmpG1.r, _tmpG1.c);
      if (nowSafe !== player.inSafeRoom) {
        player.inSafeRoom = nowSafe;
        if (nowSafe) {
          sound.playSafeChime();
          elSafeBanner.textContent = `🛡️ SAFE ZONE`;
          elSafeBanner.classList.remove('hidden'); elSafeVignette.style.opacity = '1';
          elStaminaBar.className = 'h-full bg-emerald-400 transition-colors';
          elStaminaLabel.textContent = 'STAMINA 2.5×';
          triggerPhoneEvent('safe_room', 'mummy', 'Mummy ❤️', 'Shabash Amaan beta! Safe Room mein thoda aaram kar le! ☕');
        } else {
          elSafeBanner.classList.add('hidden'); elSafeVignette.style.opacity = '0';
          elStaminaBar.className = 'h-full bg-amber-400 transition-colors';
          elStaminaLabel.textContent = 'STAMINA';
        }
      }

      const regenRate = player.inSafeRoom ? 45 : 18;
      player.pitch = Math.max(-1.15, Math.min(1.15, player.pitch));

      if (player.isHidden) {
        player.stamina = Math.min(100, player.stamina + regenRate * dt);
        amaanChar.root.visible = false;
        camera.up.set(0, 1, 0);
        const spot=player.hiddenSpot;
        if(spot.kind==='cupboard'){
          // Peek through actual door louvers without clipping through the back wall.
          const offset=Math.atan2(Math.sin(player.yaw-player.hiddenExit.yaw),Math.cos(player.yaw-player.hiddenExit.yaw));
          player.yaw=player.hiddenExit.yaw+Math.max(-.62,Math.min(.62,offset));
          player.pitch=Math.max(-.28,Math.min(.28,player.pitch));
        }else{
          player.pitch=Math.max(-.42,Math.min(.36,player.pitch));
        }
        camera.position.set(player.x,spot.viewY,player.z);
        camera.rotation.set(player.pitch,player.yaw,0,'YXZ');
        return;
      }

      const kFwd = (keys['KeyW'] || keys['ArrowUp'] ? 1 : 0) - (keys['KeyS'] || keys['ArrowDown'] ? 1 : 0);
      const kStr = (keys['KeyD'] || keys['ArrowRight'] ? 1 : 0) - (keys['KeyA'] || keys['ArrowLeft'] ? 1 : 0);

      let fwd = kFwd - joyY, str = kStr + joyX;
      const mag = Math.hypot(fwd, str);
      const moving = mag > 0.08;
      const wantsSprint = (keys['ShiftLeft'] || keys['ShiftRight'] || touchRunning) && moving && player.stamina > 2;
      const speed = wantsSprint ? 6.8 : 3.9;

      if (wantsSprint) player.stamina = Math.max(0, player.stamina - 24 * dt);
      else player.stamina = Math.min(100, player.stamina + regenRate * dt);

      if (moving) {
        const scale = mag > 1 ? 1 / mag : 1;
        fwd *= scale; str *= scale;
        const sinY = Math.sin(player.yaw), cosY = Math.cos(player.yaw);
        const dx = (-sinY * fwd + cosY * str) * speed * dt;
        const dz = (-cosY * fwd - sinY * str) * speed * dt;
        if (!collidesWall(player.x + dx, player.z, 0.5, false)) player.x += dx;
        if (!collidesWall(player.x, player.z + dz, 0.5, false)) player.z += dz;

        player.bobTime += dt * (wantsSprint ? 13 : 8.5);
        player.stepTimer -= dt;
        if (player.stepTimer <= 0) {
          sound.playFootstep(wantsSprint, wantsSprint ? 0.14 : 0.08);
          player.stepTimer = wantsSprint ? 0.34 : 0.52;
        }
      } else {
        player.bobTime = 0;
      }

      const bobY = moving ? Math.sin(player.bobTime) * (wantsSprint ? 0.07 : 0.04) : 0;
      const show3P = (player.cameraMode === '3p' && !player.isHidden);
      amaanChar.root.visible = show3P;
      camera.up.set(0, 1, 0);

      if (show3P) {
        amaanChar.root.position.set(player.x, 0, player.z);
        amaanChar.root.rotation.y = player.yaw + Math.PI;
        amaanChar.updateAnim(dt, moving, wantsSprint, now);
        const maxDist = 2.8;
        const backX = Math.sin(player.yaw), backZ = Math.cos(player.yaw);
        const rightX = Math.cos(player.yaw) * 0.4, rightZ = -Math.sin(player.yaw) * 0.4;
        let camDist = maxDist;
        for (let d = 0.5; d <= maxDist; d += 0.25) {
          if (collidesWall(player.x + backX * d + rightX, player.z + backZ * d + rightZ, 0.3, false)) {
            camDist = Math.max(0.45, d - 0.3); break;
          }
        }
        camera.position.set(player.x + backX * camDist + rightX, Math.max(0.75, Math.min(3.5, 2.05 - player.pitch * 0.7 + bobY * 0.5)), player.z + backZ * camDist + rightZ);
        camera.rotation.set(player.pitch * 0.65 - 0.08, player.yaw, 0, 'YXZ');
      } else {
        camera.position.set(player.x, player.y + bobY, player.z);
        camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
      }
    }

    function updateEnemy(dt, now) {
      // Each state chooses its own in-place animation below.
      const dist = Math.hypot(player.x - enemy.x, player.z - enemy.z);
      voiceEngine.updateSpatialVolume(dist);

      if (enemy.state === 'posing') {
        if (enemy.useGLB && enemy.animator) enemy.animator.update(dt, 'Pose');
        enemy.poseTimer -= dt;
        elPosingBanner.textContent = `📸 POSING FOR CAMERAS! ${Math.max(0, enemy.poseTimer).toFixed(1)}s`;
        elPosingBanner.classList.remove('hidden'); elDanger.style.opacity = '0';
        enemy.yaw = Math.atan2(player.x - enemy.x, player.z - enemy.z);
        enemy.root.rotation.y = enemy.yaw;
        enemy.sparkleGroup.visible = true; enemy.sparkleGroup.rotation.y += dt * 4.5;
        enemy.glow.color.setHex(0xfacc15);

        const poseIdx = Math.floor((5.0 - enemy.poseTimer) / 1.65) % 3;
        enemy.legL.rotation.x = 0; enemy.legR.rotation.x = 0;
        enemy.body.rotation.x = poseIdx === 0 ? 0.12 : 0;
        if (poseIdx === 0) {
          // Namaste Bow Pose
          enemy.armR.sh.rotation.x = -1.2; enemy.armR.sh.rotation.z = -0.35;
          enemy.armL.sh.rotation.x = -1.2; enemy.armL.sh.rotation.z = 0.35;
        } else if (poseIdx === 1) {
          // Dramatic Wave & Smile
          enemy.armR.sh.rotation.x = -2.5; enemy.armR.sh.rotation.z = Math.sin(now * 0.015) * 0.35;
          enemy.armL.sh.rotation.x = -0.3; enemy.armL.sh.rotation.z = 0.15;
        } else {
          // Double Thumbs-Up / Peace Pose
          enemy.armR.sh.rotation.x = -2.4; enemy.armR.sh.rotation.z = -0.4;
          enemy.armL.sh.rotation.x = -2.4; enemy.armL.sh.rotation.z = 0.4;
        }
        if (enemy.poseTimer <= 0) {
          enemy.sparkleGroup.visible = false; elPosingBanner.classList.add('hidden');
          enemy.armL.sh.rotation.z = 0; enemy.armR.sh.rotation.z = 0;
          enemy.state = 'chase'; enemy.chaseTimer = 4.5;
          showSubtitle("Arre photo leke bhaag gaya Amaan?! RUK TU!");
          sound.playChaseSting();
        }
        return;
      }

      elPosingBanner.classList.add('hidden'); enemy.sparkleGroup.visible = false;

      const sprinting = (keys['ShiftLeft'] || keys['ShiftRight'] || touchRunning) && !player.isHidden;
      const canSee = (!player.isHidden || enemy.sawPlayerHide) && !player.inSafeRoom && hasLOS(enemy.x, enemy.z, player.x, player.z);
      const detectRange = (player.flashlightOn ? 17.5 : 10.5) + (sprinting ? 4 : 0);

      if (player.inSafeRoom && enemy.state === 'chase') {
        enemy.state = 'safe_room_taunt'; enemy.stateTimer = 3.8;
        const playedGiveup = voiceEngine.play('giveup', dist);
        showSubtitle(playedGiveup ? VOICE_CONFIG.giveup.subtitle : SUBTITLES_SAFEROOM[(Math.random() * SUBTITLES_SAFEROOM.length) | 0]);
      }

      if (enemy.state !== 'safe_room_taunt') {
        if (canSee && dist < detectRange) {
          if (enemy.state !== 'chase') { sound.playChaseSting(); voiceEngine.play('chase', dist); }
          enemy.state = 'chase'; enemy.chaseTimer = 4.2;
          enemy.targetX = player.x; enemy.targetZ = player.z;
        } else if (sprinting && !player.inSafeRoom && dist < 11 && enemy.state === 'patrol') {
          enemy.state = 'investigate'; enemy.targetX = player.x; enemy.targetZ = player.z; enemy.stateTimer = 2.0;
        } else if (enemy.state === 'chase') {
          enemy.chaseTimer -= dt;
          if (enemy.chaseTimer <= 0 || (player.isHidden && !enemy.sawPlayerHide)) {
            enemy.state = 'investigate'; enemy.stateTimer = 2.2;
            if (voiceEngine.play('giveup', dist)) showSubtitle(VOICE_CONFIG.giveup.subtitle);
          }
        }
      }

      let goalX = enemy.targetX, goalZ = enemy.targetZ, moveSpeed = 2.75, stationary = null;
      if (enemy.state === 'safe_room_taunt') {
        stationary = 'taunt'; enemy.glow.color.setHex(0xdc2626);
        enemy.stateTimer -= dt;
        const ang = Math.atan2(player.x - enemy.x, player.z - enemy.z);
        enemy.yaw += (ang - enemy.yaw) * Math.min(1, dt * 8);
        enemy.armR.sh.rotation.x = -1.1 + Math.sin(now * 0.014) * 0.45;
        if (enemy.stateTimer <= 0) { enemy.state = 'patrol'; enemy.wpIdx = (enemy.wpIdx + 1) % PATROL_POINTS.length; }
      } else if (enemy.state === 'chase') {
        goalX = player.x; goalZ = player.z; moveSpeed = 4.4;
        enemy.glow.color.setHex(0xff1a1a);
      } else if (enemy.state === 'investigate') {
        moveSpeed = 3.1; enemy.glow.color.setHex(0xea580c);
        if (Math.hypot(goalX - enemy.x, goalZ - enemy.z) < 0.95) {
          stationary = 'scan'; enemy.stateTimer -= dt;
          if (enemy.stateTimer <= 0) enemy.state = 'patrol';
        }
      } else {
        const wp = PATROL_POINTS[enemy.wpIdx];
        gridToWorld(wp[0], wp[1], _tmpW);
        goalX = _tmpW.x; goalZ = _tmpW.z; enemy.glow.color.setHex(0xd97706);
        if (Math.hypot(goalX - enemy.x, goalZ - enemy.z) < 0.85) enemy.wpIdx = (enemy.wpIdx + 1) % PATROL_POINTS.length;
      }

      if (!stationary) {
        worldToGrid(enemy.x, enemy.z, _tmpG1); worldToGrid(goalX, goalZ, _tmpG2);
        let stepX = goalX, stepZ = goalZ;
        if (_tmpG1.r !== _tmpG2.r || _tmpG1.c !== _tmpG2.c) {
          const nextCell = getNextStepBFS(_tmpG1.r, _tmpG1.c, _tmpG2.r, _tmpG2.c);
          if (nextCell) { gridToWorld(nextCell.r, nextCell.c, _tmpW); stepX = _tmpW.x; stepZ = _tmpW.z; }
        }
        // Enemy can push ordinary doors open when approaching its next route cell.
        // Safe-room doors are never opened by Mitraman.
        const waitingForDoor=requestEnemyDoor(stepX,stepZ);
        if(waitingForDoor)moveSpeed=0;
        const ang = Math.atan2(stepX - enemy.x, stepZ - enemy.z);
        const vx = Math.sin(ang) * moveSpeed * dt, vz = Math.cos(ang) * moveSpeed * dt;
        if (!collidesWall(enemy.x + vx, enemy.z, 0.45, true)) enemy.x += vx;
        if (!collidesWall(enemy.x, enemy.z + vz, 0.45, true)) enemy.z += vz;

        let diff = ang - enemy.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        enemy.yaw += diff * Math.min(1, dt * 8);

        enemy.animPhase += dt * (enemy.state === 'chase' ? 14 : 8);
        const swing = Math.sin(enemy.animPhase) * (enemy.state === 'chase' ? 0.78 : 0.46);
        enemy.legL.rotation.x = swing; enemy.legR.rotation.x = -swing;
        enemy.armL.sh.rotation.x = -swing * 0.8; enemy.armR.sh.rotation.x = swing * 0.5 - 0.3;
        enemy.body.position.y = 0.95 + Math.abs(Math.sin(enemy.animPhase)) * 0.07;
        enemy.body.rotation.x = enemy.state === 'chase' ? 0.16 : 0.04;

        enemy.stepTimer -= dt;
        if (enemy.stepTimer <= 0 && dist < 20) {
          sound.playFootstep(enemy.state === 'chase', Math.max(0.02, (1 - dist / 20) * (enemy.state === 'chase' ? 0.28 : 0.16)));
          enemy.stepTimer = enemy.state === 'chase' ? 0.3 : 0.5;
        }
      } else if (stationary === 'scan') {
        enemy.headGroup.rotation.y = Math.sin(now * 0.0045) * 0.85;
      }

      enemy.root.position.set(enemy.x, 0, enemy.z);
      enemy.root.rotation.y = enemy.yaw;
      if (enemy.useGLB && enemy.animator) enemy.animator.update(dt, stationary ? (stationary === 'taunt' ? 'Pose' : 'Idle') : enemy.state === 'chase' ? 'Run' : 'Walk');

      enemy.subTimer -= dt;
      if (enemy.subTimer <= 0 && dist < 17 && enemy.state !== 'safe_room_taunt') {
        const playedPatrol = voiceEngine.play('patrol', dist);
        showSubtitle(playedPatrol ? VOICE_CONFIG.patrol.subtitle : SUBTITLES_PATROL[(Math.random() * SUBTITLES_PATROL.length) | 0]);
        enemy.subTimer = 7 + Math.random() * 5;
      }

      const proximity = player.inSafeRoom ? 0 : Math.max(0, Math.min(1, 1 - (dist - 2.5) / 18));
      elDanger.style.opacity = (proximity * (enemy.state === 'chase' ? 0.9 : 0.32)).toFixed(2);

      const barsActive = Math.ceil(Math.max(0, Math.min(1, 1 - (dist - 2.5) / 18)) * 5);
      for (let i = 0; i < 5; i++) {
        const hClass = i === 0 ? 'h-1' : i === 1 ? 'h-1.5' : i === 2 ? 'h-2' : i === 3 ? 'h-2.5' : 'h-3';
        elSignalBars[i].className = `w-1 ${hClass} rounded-sm ${i < barsActive ? (enemy.state === 'chase' ? 'bg-red-500' : 'bg-orange-400') : 'bg-zinc-700'}`;
      }
      if (player.inSafeRoom) { elSignalStatus.textContent = 'SAFE'; elSignalStatus.className = 'text-[9px] mono font-bold text-emerald-400'; }
      else if (enemy.state === 'chase') { elSignalStatus.textContent = 'CHASE'; elSignalStatus.className = 'text-[9px] mono font-bold text-red-500'; }
      else if (dist < 14) { elSignalStatus.textContent = 'NEAR'; elSignalStatus.className = 'text-[9px] mono font-bold text-orange-400'; }
      else { elSignalStatus.textContent = 'CLEAR'; elSignalStatus.className = 'text-[9px] mono font-bold text-emerald-400'; }

      if (proximity > 0.2) {
        enemy.hbTimer -= dt;
        if (enemy.hbTimer <= 0) { sound.playHeartbeat(proximity); enemy.hbTimer = Math.max(0.32, 1.0 - proximity * 0.62); }
      }

      if (!player.inSafeRoom && dist < 1.35 && (!player.isHidden || enemy.sawPlayerHide)) triggerCapture();
    }

    // =========================================================================
    // 12. MINIMAP & FULL PAUSE BLUEPRINT MAP
    // =========================================================================
    function drawMinimap(now) {
      const ctx = minimapCtx, cell = 115 / COLS;
      ctx.fillStyle = '#09090b'; ctx.fillRect(0, 0, 115, 115);
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const ch = MAP[r][c];
          if (ch === '1') { ctx.fillStyle = '#3f3f46'; ctx.fillRect(c * cell, r * cell, cell, cell); }
          else if (ch === 'S' || ch === 'Z') { ctx.fillStyle = '#10b981'; ctx.fillRect(c * cell, r * cell, cell, cell); }
          else if (ch === 'E') { ctx.fillStyle = exitGate.unlocked ? '#34d399' : '#dc2626'; ctx.fillRect(c * cell, r * cell, cell, cell); }
        }
      }
      drawDoorMarkers(ctx,cell);
      ctx.fillStyle = '#fbbf24';
      missionItems.forEach(t => {
        if (!t.collected) {
          worldToGrid(t.x, t.z, _tmpG1);
          ctx.beginPath(); ctx.arc((_tmpG1.c + 0.5) * cell, (_tmpG1.r + 0.5) * cell, 2.3, 0, Math.PI * 2); ctx.fill();
        }
      });
      if (Math.hypot(player.x - enemy.x, player.z - enemy.z) <= 28) {
        const ex = (enemy.x / TILE + COLS * 0.5) * cell, ez = (enemy.z / TILE + ROWS * 0.5) * cell;
        ctx.fillStyle = (Math.sin(now * 0.015) > 0) ? '#ef4444' : '#f97316';
        ctx.beginPath(); ctx.arc(ex, ez, 2.8, 0, Math.PI * 2); ctx.fill();
      }
      const px = (player.x / TILE + COLS * 0.5) * cell, pz = (player.z / TILE + ROWS * 0.5) * cell;
      ctx.save(); ctx.translate(px, pz); ctx.rotate(-player.yaw);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.moveTo(0, -3.5); ctx.lineTo(2.8, 2.8); ctx.lineTo(-2.8, 2.8); ctx.closePath(); ctx.fill();
      ctx.restore();
    }

    function renderPauseMapAndDirectory() {
      const ctx = fullMapCtx, cell = 460 / COLS;
      ctx.fillStyle = '#09090b'; ctx.fillRect(0, 0, 460, 460);
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const ch = MAP[r][c];
          if (ch === '1') { ctx.fillStyle = '#27272a'; ctx.fillRect(c * cell, r * cell, cell, cell); }
          else {
            const room = getRoomByCell(r, c);
            ctx.fillStyle = ch === 'E' ? (exitGate.unlocked ? '#10b981' : '#dc2626') : room.mapColor;
            ctx.fillRect(c * cell, r * cell, cell, cell);
          }
        }
      }
      drawDoorMarkers(ctx,cell);
      // Only the pause blueprint shows small neutral furniture symbols.
      hideSpots.forEach(h=>{
        const x=(h.x/TILE+COLS*.5)*cell,z=(h.z/TILE+ROWS*.5)*cell;
        ctx.fillStyle='#bb9a77';
        if(h.kind==='cupboard')ctx.fillRect(x-2.1,z-2.1,4.2,4.2);
        else {ctx.beginPath();ctx.arc(x,z,2.1,0,Math.PI*2);ctx.fill();}
      });
      missionItems.forEach(t => {
        if (!t.collected) {
          worldToGrid(t.x, t.z, _tmpG1);
          ctx.fillStyle = '#fbbf24';
          ctx.beginPath(); ctx.arc((_tmpG1.c + 0.5) * cell, (_tmpG1.r + 0.5) * cell, 7, 0, Math.PI * 2); ctx.fill();
        }
      });
      ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.font = 'bold 12px Inter, sans-serif'; ctx.textAlign = 'center';
      ctx.font = 'bold 8px Inter, sans-serif';
      ctx.fillText('EXIT',20.5*cell,0.8*cell);
      for (const [id,r1,c1,r2,c2] of ROOM_BOUNDS) {
        const name = ROOMS[id].name.replace('GRAND ','').replace('NO-CAMERA ','').replace('CHAI SAFE','SAFE');
        const words = name.split(' '); const x=(c1+c2+1)*cell/2, y=(r1+r2+1)*cell/2;
        words.forEach((w,i)=>ctx.fillText(w,x,y+(i-(words.length-1)/2)*9));
      }
      ctx.save();ctx.translate(20.5*cell,23*cell);ctx.rotate(-Math.PI/2);ctx.fillText('CORRIDOR',0,0);ctx.restore();

      const ex = (enemy.x / TILE + COLS * 0.5) * cell, ez = (enemy.z / TILE + ROWS * 0.5) * cell;
      ctx.fillStyle = '#ef4444'; ctx.beginPath(); ctx.arc(ex, ez, 8, 0, Math.PI * 2); ctx.fill();
      const px = (player.x / TILE + COLS * 0.5) * cell, pz = (player.z / TILE + ROWS * 0.5) * cell;
      ctx.save(); ctx.translate(px, pz); ctx.rotate(-player.yaw);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-22, -38); ctx.lineTo(22, -38); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(6, 6); ctx.lineTo(-6, 6); ctx.closePath(); ctx.fill();
      ctx.restore();

      const dirEl = document.getElementById('room-directory-list'); dirEl.innerHTML = '';
      Object.values(ROOMS).forEach(r => {
        const isHere = r.id === player.currentRoomId;
        const card = document.createElement('div');
        card.className = `p-2.5 rounded-xl border text-xs ${isHere ? 'bg-amber-500/15 border-amber-400' : 'bg-zinc-900/70 border-zinc-800'}`;
        card.innerHTML = `<div class="flex items-center justify-between gap-1"><span class="font-black text-white">${r.icon} ${r.name}</span>${isHere ? '<span class="px-1.5 py-0.5 rounded bg-amber-400 text-black text-[9px] font-black mono">YOU ARE HERE</span>' : ''}</div><p class="text-[11px] text-zinc-300 mt-1">${r.desc}</p>`;
        dirEl.appendChild(card);
      });
    }

    function animate(now = 0) {
      requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      if (recLedMesh) recLedMesh.visible = Math.floor(now / 500) % 2 === 0;
      if (clockPendulum) clockPendulum.rotation.z = Math.sin(now * 0.003) * 0.25;
      pressGearWheels.forEach((w, idx) => { w.rotation.x += dt * (idx % 2 ? -1.4 : 1.4); });

      if (gameState === 'playing') {
        player.elapsedTime += dt;
        elTimer.textContent = formatTime(player.elapsedTime);
        updateRoomDoors(dt);
        updatePlayer(dt, now);
        updateEnemy(dt, now);
        updateCompass();
        drawMinimap(now);

        const pct = Math.round(player.stamina);
        elStaminaBar.style.width = pct + '%';
        elStaminaPct.textContent = pct + '%';

        const inter = getInteractable();
        if (inter) {
          elPrompt.textContent = inter.label; elPrompt.classList.toggle('hidden',touchUIEnabled);
          elUseBtnLabel.textContent = inter.btnLabel;
          elTouchUse.className = (inter.type === 'hide' || inter.type === 'exit_hide')
            ? 'ergo-btn highlight-hide w-full py-2.5 px-2 text-[11px] tracking-wide'
            : 'ergo-btn highlight-use w-full py-2.5 px-2 text-[11px] tracking-wide';
        } else {
          elPrompt.classList.add('hidden');
          elUseBtnLabel.textContent = '✋ USE / HIDE';
          elTouchUse.className = 'ergo-btn w-full py-2.5 px-2 text-[11px] tracking-wide';
        }
      } else if (gameState === 'menu' || gameState === 'disclaimer') {
        amaanChar.root.visible = true;
        amaanChar.root.position.set(0, 0, 22.8);
        amaanChar.root.rotation.y = now * 0.0008;
        amaanChar.updateAnim(dt, false, false, now);
        camera.up.set(0, 1, 0);
        camera.position.set(0, 1.45, 25.6);
        camera.rotation.set(-0.08, 0, 0, 'YXZ');
      }

      updatePalaceLights(now);
      if (gameState === "jumpscare" && scareView) scareView.draw(renderer, dt, camera.aspect);
      else renderer.render(scene, camera);
    }

    // =========================================================================
    // 13. CLASSIC MULTI-TOUCH JOYSTICK, DEDICATED RUN BUTTON & PC CONTROLS
    // =========================================================================
    const joyBase = document.getElementById('joy-base');
    const joyKnob = document.getElementById('joy-knob');
    let joyTouchId = null, joyMouseActive = false, lookTouchId = null, lookLastX = 0, lookLastY = 0;

    function updateJoystickCoords(clientX, clientY) {
      const rect = joyBase.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5, cy = rect.top + rect.height * 0.5;
      const maxR = rect.width * 0.42;
      let dx = clientX - cx, dy = clientY - cy;
      const d = Math.hypot(dx, dy);
      if (d > maxR) { dx = (dx / d) * maxR; dy = (dy / d) * maxR; }
      joyX = dx / maxR; joyY = dy / maxR;
      joyKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    }
    function releaseJoystick() {
      joyTouchId = null; joyMouseActive = false; joyX = 0; joyY = 0;
      joyKnob.style.transform = 'translate(-50%, -50%)';
    }

    joyBase.addEventListener('touchstart', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (joyTouchId !== null) return;
      const t = e.changedTouches[0]; joyTouchId = t.identifier;
      updateJoystickCoords(t.clientX, t.clientY);
    }, { passive: false });
    joyBase.addEventListener('touchmove', (e) => {
      e.preventDefault(); e.stopPropagation();
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === joyTouchId) updateJoystickCoords(e.changedTouches[i].clientX, e.changedTouches[i].clientY);
      }
    }, { passive: false });
    const endJoyTouch = (e) => { for (let i = 0; i < e.changedTouches.length; i++) if (e.changedTouches[i].identifier === joyTouchId) releaseJoystick(); };
    joyBase.addEventListener('touchend', endJoyTouch);
    joyBase.addEventListener('touchcancel', endJoyTouch);

    joyBase.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); joyMouseActive = true; updateJoystickCoords(e.clientX, e.clientY); });
    window.addEventListener('mousemove', (e) => { if (joyMouseActive) updateJoystickCoords(e.clientX, e.clientY); });
    window.addEventListener('mouseup', () => { if (joyMouseActive) releaseJoystick(); });

    elContainer.addEventListener('touchstart', (e) => {
      if (gameState !== 'playing') return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (lookTouchId === null && t.identifier !== joyTouchId) {
          lookTouchId = t.identifier; lookLastX = t.clientX; lookLastY = t.clientY; break;
        }
      }
    }, { passive: true });
    elContainer.addEventListener('touchmove', (e) => {
      if (gameState !== 'playing' || lookTouchId === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier === lookTouchId) {
          player.yaw -= (t.clientX - lookLastX) * 0.0052;
          player.pitch = Math.max(-1.15, Math.min(1.15, player.pitch - (t.clientY - lookLastY) * 0.0052));
          lookLastX = t.clientX; lookLastY = t.clientY;
        }
      }
    }, { passive: true });
    const endLookTouch = (e) => { for (let i = 0; i < e.changedTouches.length; i++) if (e.changedTouches[i].identifier === lookTouchId) lookTouchId = null; };
    elContainer.addEventListener('touchend', endLookTouch);
    elContainer.addEventListener('touchcancel', endLookTouch);

    // Ergonomic Right-Side Buttons
    elTouchUse.addEventListener('touchstart', (e) => { e.preventDefault(); handleUseAction(); }, { passive: false });
    elTouchUse.addEventListener('click', handleUseAction);
    elTouchSnap.addEventListener('touchstart', (e) => { e.preventDefault(); triggerCameraFlashStun(); }, { passive: false });
    elTouchSnap.addEventListener('click', triggerCameraFlashStun);
    elTouchTorch.addEventListener('touchstart', (e) => { e.preventDefault(); toggleFlashlight(); }, { passive: false });
    elTouchTorch.addEventListener('click', toggleFlashlight);

    const setTouchRun = (active) => {
      touchRunning = active;
      elTouchRun.className = active
        ? 'ergo-btn run-active py-2.5 px-1.5 flex-col gap-0.5 text-[10px]'
        : 'ergo-btn py-2.5 px-1.5 flex-col gap-0.5 text-[10px]';
      document.getElementById('run-btn-sub').textContent = active ? 'SPRINT!' : 'HOLD';
    };
    elTouchRun.addEventListener('touchstart', (e) => { e.preventDefault(); setTouchRun(true); }, { passive: false });
    elTouchRun.addEventListener('touchend', () => setTouchRun(false));
    elTouchRun.addEventListener('touchcancel', () => setTouchRun(false));
    elTouchRun.addEventListener('mousedown', () => setTouchRun(true));
    elTouchRun.addEventListener('mouseup', () => setTouchRun(false));
    elTouchRun.addEventListener('mouseleave', () => setTouchRun(false));

    window.addEventListener('keydown', (e) => {
      keys[e.code] = true;
      if (gameState === 'playing') {
        if (e.code === 'KeyF') toggleFlashlight();
        if (e.code === 'KeyE' && !e.repeat) handleUseAction();
        if (e.code === 'KeyQ') triggerCameraFlashStun();
        if (e.code === 'KeyV') toggleCameraMode();
        if (e.code === 'KeyP') setScreen('phone');
        if (e.code === 'KeyM' || e.code === 'Escape') setScreen('paused');
      } else if (gameState === 'paused' && (e.code === 'Escape' || e.code === 'KeyM')) { setScreen('playing'); requestLock(); }
      else if (gameState === 'phone' && (e.code === 'Escape' || e.code === 'KeyP')) { setScreen('playing'); requestLock(); }
    });
    window.addEventListener('keyup', (e) => { keys[e.code] = false; });

    let mouseDown = false;
    window.addEventListener('mousemove', (e) => {
      if (gameState !== 'playing' || joyMouseActive) return;
      if (document.pointerLockElement === renderer.domElement || mouseDown) {
        player.yaw -= e.movementX * 0.0024;
        player.pitch = Math.max(-1.15, Math.min(1.15, player.pitch - e.movementY * 0.0024));
      }
    });
    elContainer.addEventListener('mousedown', (e) => {
      if (gameState !== 'playing') return;
      if (e.button === 2) { triggerCameraFlashStun(); return; }
      mouseDown = true;
      if (document.pointerLockElement !== renderer.domElement) requestLock();
    });
    elContainer.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mouseup', () => { mouseDown = false; });

    // =========================================================================
    // 14. UI BUTTON WIRING
    // =========================================================================
    document.getElementById('btn-disclaimer-continue').addEventListener('click', () => { sound.unlock(); voiceEngine.unlock(); setScreen('menu'); });
    document.getElementById('btn-play').addEventListener('click', startMission);
    document.getElementById('btn-howto').addEventListener('click', () => elHowTo.classList.remove('hidden'));
    document.getElementById('btn-howto-close').addEventListener('click', () => elHowTo.classList.add('hidden'));
    document.getElementById('btn-howto-ok').addEventListener('click', () => elHowTo.classList.add('hidden'));

    const elModalVoices = document.getElementById('modal-voices');
    function openVoiceModal() { renderVoiceModal(); elModalVoices.classList.remove('hidden'); }
    document.getElementById('btn-menu-voices').addEventListener('click', openVoiceModal);
    document.getElementById('btn-pause-voices').addEventListener('click', openVoiceModal);
    document.getElementById('btn-voices-close').addEventListener('click', () => { voiceEngine.stop(); elModalVoices.classList.add('hidden'); });
    document.getElementById('btn-voices-done').addEventListener('click', () => { voiceEngine.stop(); elModalVoices.classList.add('hidden'); });
    document.getElementById('btn-voices-reprobe').addEventListener('click', () => voiceEngine.probeAll());

    ['input-glb-amaan-menu', 'input-glb-amaan-pause'].forEach(id => {
      document.getElementById(id).addEventListener('change', e => { if (e.target.files[0]) loadLocalGLB(e.target.files[0], 'amaan'); });
    });
    ['input-glb-mitra-menu', 'input-glb-mitra-pause'].forEach(id => {
      document.getElementById(id).addEventListener('change', e => { if (e.target.files[0]) loadLocalGLB(e.target.files[0], 'mitraman'); });
    });
    document.getElementById('btn-toggle-amaan-rig').addEventListener('click', () => amaanChar.toggleRig());
    document.getElementById('btn-toggle-mitra-rig').addEventListener('click', toggleMitramanRig);

    function toggleMute() {
      sound.setMuted(!sound.muted);
      if (sound.muted) voiceEngine.stop();
      const txt = sound.muted ? '🔇 Audio: OFF' : '🔊 Audio: ON';
      document.getElementById('btn-menu-mute').textContent = txt;
      document.getElementById('btn-pause-mute').textContent = txt;
      document.getElementById('btn-hud-mute').textContent = sound.muted ? '🔇' : '🔊';
    }
    document.getElementById('btn-menu-mute').addEventListener('click', toggleMute);
    document.getElementById('btn-pause-mute').addEventListener('click', toggleMute);
    document.getElementById('btn-hud-mute').addEventListener('click', toggleMute);

    function toggleTouchUI() { touchUIEnabled = !touchUIEnabled; syncTouchUIButtons(); }
    document.getElementById('btn-menu-touch').addEventListener('click', toggleTouchUI);
    document.getElementById('btn-pause-touch').addEventListener('click', toggleTouchUI);

    function setExposure(valInt) {
      const exp = Number(valInt) / 100;
      document.getElementById('brightness-slider').value = valInt;
      document.getElementById('pause-brightness-slider').value = valInt;
      document.getElementById('brightness-val').textContent = exp.toFixed(2) + '×';
      document.getElementById('pause-brightness-val').textContent = exp.toFixed(2) + '×';
      if (renderer) renderer.toneMappingExposure = exp;
    }
    document.getElementById('brightness-slider').addEventListener('input', e => setExposure(e.target.value));
    document.getElementById('pause-brightness-slider').addEventListener('input', e => setExposure(e.target.value));

    const vSlider = document.getElementById('voice-vol-slider'), vVal = document.getElementById('voice-vol-val');
    vSlider.addEventListener('input', () => { vVal.textContent = vSlider.value + '%'; voiceEngine.masterVol = Number(vSlider.value) / 100; });

    document.getElementById('btn-toggle-minimap').addEventListener('click', () => document.getElementById('minimap-wrap').classList.toggle('hidden'));
    document.getElementById('btn-hud-cam').addEventListener('click', toggleCameraMode);
    document.getElementById('btn-pause-cam').addEventListener('click', toggleCameraMode);
    document.getElementById('btn-hud-fs').addEventListener('click', () => {
      try { if (!document.fullscreenElement) document.documentElement.requestFullscreen(); else document.exitFullscreen(); } catch (e) {}
    });
    document.getElementById('btn-hud-pause').addEventListener('click', () => setScreen('paused'));
    document.getElementById('btn-resume-top').addEventListener('click', () => { setScreen('playing'); requestLock(); });
    document.getElementById('btn-pause-menu').addEventListener('click', () => setScreen('menu'));

    const tabMap = document.getElementById('tab-map'), tabSet = document.getElementById('tab-settings');
    const panelMap = document.getElementById('pause-panel-map'), panelSet = document.getElementById('pause-panel-settings');
    tabMap.addEventListener('click', () => {
      tabMap.className = 'flex-1 py-2.5 text-amber-400 border-b-2 border-amber-400 bg-amber-500/10';
      tabSet.className = 'flex-1 py-2.5 text-zinc-400 hover:text-white border-b-2 border-transparent';
      panelMap.classList.remove('hidden'); panelSet.classList.add('hidden');
      renderPauseMapAndDirectory();
    });
    tabSet.addEventListener('click', () => {
      tabSet.className = 'flex-1 py-2.5 text-amber-400 border-b-2 border-amber-400 bg-amber-500/10';
      tabMap.className = 'flex-1 py-2.5 text-zinc-400 hover:text-white border-b-2 border-transparent';
      panelSet.classList.remove('hidden'); panelMap.classList.add('hidden');
    });

    document.getElementById('btn-hud-msg').addEventListener('click', () => setScreen('phone'));
    document.getElementById('phone-toast').addEventListener('click', () => setScreen('phone'));
    document.getElementById('btn-phone-close').addEventListener('click', () => { setScreen('playing'); requestLock(); });

    document.getElementById('btn-retry').addEventListener('click', startMission);
    document.getElementById('btn-gameover-menu').addEventListener('click', () => setScreen('menu'));
    document.getElementById('btn-play-again').addEventListener('click', startMission);
    document.getElementById('btn-victory-menu').addEventListener('click', () => setScreen('menu'));

    window.addEventListener('load', () => {
      syncTouchUIButtons();
      initThree();
      animate();
    });