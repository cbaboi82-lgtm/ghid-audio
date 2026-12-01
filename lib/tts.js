// Cititorul: împarte textul în bucăți și le redă una după alta.
// Două „motoare”: vocea telefonului (gratuită) și Gemini (naturală, cu cheie).
import { synthesize, geminiErrorText } from './gemini-tts.js';

export class Narrator {
  constructor() {
    this.sentences = [];   // bucățile de text (1–3 fraze sau un paragraf)
    this.idx = 0;
    this.playing = false;
    this.finished = false; // textul s-a terminat de generat
    this.waiting = false;  // redarea așteaptă text nou
    this.buffer = '';
    this.rate = 1;
    this.voice = null;     // vocea telefonului
    this.engine = 'device';
    this.gemini = { apiKey: '', voice: 'Charon', model: '' };
    this.onChange = () => {};
    this.onNotice = () => {};
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.audio.onended = () => { if (this.engine === 'gemini') this.next(); };
    this.cache = new Map();  // index -> Promise<URL audio>
    this.loadedIdx = -1;
  }

  static voices() {
    return new Promise((resolve) => {
      const get = () => speechSynthesis.getVoices();
      const v = get();
      if (v.length) return resolve(v);
      speechSynthesis.onvoiceschanged = () => resolve(get());
      setTimeout(() => resolve(get()), 1500);
    });
  }

  get useGemini() { return this.engine === 'gemini' && !!this.gemini.apiKey; }

  reset() {
    this.stopOutput();
    for (const p of this.cache.values()) p.then((u) => URL.revokeObjectURL(u)).catch(() => {});
    this.cache.clear();
    this.loadedIdx = -1;
    this.sentences = [];
    this.idx = 0;
    this.playing = false;
    this.finished = false;
    this.waiting = false;
    this.buffer = '';
    this.onChange();
  }

  stopOutput() {
    this._token = null;
    try { speechSynthesis.cancel(); } catch { /* */ }
    this.audio.pause();
  }

  /**
   * Adaugă text din stream.
   * Telefon: bucăți de 1–3 fraze (prima scurtă, ca vocea să pornească repede).
   * Gemini: cât mai puține bucăți, pentru că fiecare cerere poate suna ușor altfel:
   * primul paragraf singur (pornește repede), apoi tot restul dintr-o bucată, la final.
   */
  push(delta) {
    this.buffer += delta;
    if (this.useGemini) {
      if (this.sentences.length > 0) return; // restul se adună până la end()
      const para = this.buffer.search(/\n/);
      if (para >= 150) {
        this.addChunk(this.buffer.slice(0, para));
        this.buffer = this.buffer.slice(para + 1);
      } else if (para >= 0 && para < 150 && this.buffer.length > 900) {
        // paragrafe foarte scurte (titlu etc.): luăm până la primul sfârșit de frază după 300 de caractere
        const m = /[.!?…]+["”»)]?\s+/g; m.lastIndex = 300;
        const r = m.exec(this.buffer);
        if (r) { this.addChunk(this.buffer.slice(0, m.lastIndex)); this.buffer = this.buffer.slice(m.lastIndex); }
      } else if (para < 0 && this.buffer.length > 700) {
        const m = /[.!?…]+["”»)]?\s+/g; m.lastIndex = 450;
        const r = m.exec(this.buffer);
        if (r) { this.addChunk(this.buffer.slice(0, m.lastIndex)); this.buffer = this.buffer.slice(m.lastIndex); }
      }
      return;
    }
    const [first, rest] = [120, 320];
    for (;;) {
      const target = this.sentences.length === 0 ? first : rest;
      const para = this.buffer.indexOf('\n');
      if (para >= 0 && para < target * 1.6) {
        this.addChunk(this.buffer.slice(0, para));
        this.buffer = this.buffer.slice(para + 1);
        continue;
      }
      if (this.buffer.length < target) break;
      const re = /[.!?…]+["”»)]?\s+/g;
      let cut = -1, m;
      while ((m = re.exec(this.buffer))) {
        cut = re.lastIndex;
        if (cut >= target) break;
      }
      if (cut < 0 || (cut < target && para < 0 && this.buffer.length < target * 2)) break;
      this.addChunk(this.buffer.slice(0, cut));
      this.buffer = this.buffer.slice(cut);
    }
  }

  end() {
    if (this.useGemini && this.buffer.trim()) {
      // Restul textului: o singură bucată (sau câteva mari, la episoadele lungi), tăiate între paragrafe.
      const paras = this.buffer.split(/\n+/).map((x) => x.trim()).filter(Boolean);
      let cur = '';
      for (const p of paras) {
        if (cur && cur.length + p.length > 2600) { this.addChunk(cur); cur = ''; }
        cur += (cur ? '\n\n' : '') + p;
      }
      if (cur) this.addChunk(cur);
    } else if (this.buffer.trim()) {
      for (const part of this.splitForDevice(this.buffer)) this.addChunk(part);
    }
    this.buffer = '';
    this.finished = true;
    if (this.playing && this.waiting) { this.waiting = false; this.speakNext(); }
    if (this.playing && this.idx >= this.sentences.length) { this.playing = false; }
    this.onChange();
  }

  load(text) {
    this.reset();
    this.push(text + '\n');
    this.end();
  }

  addChunk(s) {
    const t = s.replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n\n').trim();
    if (!t) return;
    this.sentences.push(t);
    if (this.useGemini) this.prefetch(this.idx, 2);
    if (this.playing && this.waiting) { this.waiting = false; this.speakNext(); }
    this.onChange();
  }

  play() {
    if (this.idx >= this.sentences.length && this.finished) this.idx = 0;
    this.playing = true;
    // Gemini: reluăm bucata curentă de unde a rămas.
    if (this.useGemini && this.loadedIdx === this.idx && this.audio.src && !this.audio.ended && this.audio.currentTime > 0) {
      this.audio.playbackRate = this.rate;
      this.audio.play().catch(() => this.speakNext());
    } else {
      this.speakNext();
    }
    this.onChange();
  }

  pause() {
    this.playing = false;
    this.waiting = false;
    this.stopOutput();
    this.onChange();
  }

  back() {
    const wasPlaying = this.playing;
    this.pause();
    this.loadedIdx = -1;
    this.idx = Math.max(0, this.idx - 1);
    if (wasPlaying) this.play();
  }

  next() {
    this.idx++;
    this.onChange();
    this.speakNext();
  }

  speakNext() {
    if (!this.playing) return;
    if (this.idx >= this.sentences.length) {
      if (this.finished) { this.playing = false; this.onChange(); }
      else this.waiting = true;
      return;
    }
    if (this.useGemini) this.speakGemini();
    else this.speakDevice();
  }

  // ---- Gemini ----
  prefetch(from, count) {
    for (let i = from; i < Math.min(this.sentences.length, from + count + 1); i++) {
      if (this.cache.has(i)) continue;
      const p = synthesize(this.sentences[i], this.gemini).then((blob) => URL.createObjectURL(blob));
      p.catch(() => {});
      this.cache.set(i, p);
    }
  }

  speakGemini() {
    const i = this.idx;
    const token = {};
    this._token = token;
    this.prefetch(i, 2);
    this.loadingAudio = true;
    this.onChange();
    this.cache.get(i).then((url) => {
      this.loadingAudio = false;
      if (this._token !== token || !this.playing) return;
      this.onFirstSound?.();
      this.loadedIdx = i;
      this.audio.src = url;
      this.audio.playbackRate = this.rate;
      return this.audio.play();
    }).catch((e) => {
      this.loadingAudio = false;
      if (this._token !== token) return;
      // Rezervă: continuăm cu vocea telefonului, împărțind bucățile mari create pentru Gemini.
      this.fallbackToDevice(geminiErrorText(e));
    });
  }

  splitForDevice(text, target = 320) {
    const out = [];
    let buf = text.replace(/[ \t]+/g, ' ').trim();
    while (buf.length > target * 1.25) {
      const para = buf.indexOf('\n');
      if (para >= 0 && para < target * 1.6) {
        const part = buf.slice(0, para).trim();
        if (part) out.push(part);
        buf = buf.slice(para + 1).trim();
        continue;
      }
      const re = /[.!?…]+["”»)]?\s+/g;
      let cut = -1, m;
      while ((m = re.exec(buf))) {
        cut = re.lastIndex;
        if (cut >= target) break;
      }
      if (cut < 0 || cut > target * 1.8) {
        const slice = buf.slice(0, Math.round(target * 1.4));
        const comma = slice.lastIndexOf(', ');
        const space = slice.lastIndexOf(' ');
        cut = comma > target * 0.5 ? comma + 2 : space > target * 0.5 ? space + 1 : Math.round(target * 1.4);
      }
      const part = buf.slice(0, cut).trim();
      if (part) out.push(part);
      buf = buf.slice(cut).trim();
    }
    if (buf) out.push(buf);
    return out;
  }

  fallbackToDevice(reason) {
    this.onNotice(`Vocea Gemini nu merge acum (${reason}). Continui cu vocea telefonului.`);
    this.engine = 'device';
    for (const p of this.cache.values()) p.then((u) => URL.revokeObjectURL(u)).catch(() => {});
    this.cache.clear();
    this.loadedIdx = -1;
    const tail = this.sentences.slice(this.idx);
    const small = [];
    for (const chunk of tail) small.push(...this.splitForDevice(chunk));
    this.sentences.splice(this.idx, tail.length, ...small);
    if (this.buffer) this.push('');
    this.speakDevice();
  }

  // ---- vocea telefonului ----
  speakDevice() {
    const token = {};
    this._token = token;
    const u = new SpeechSynthesisUtterance(this.sentences[this.idx]);
    u.lang = this.voice?.lang || 'ro-RO';
    if (this.voice) u.voice = this.voice;
    u.rate = this.rate;
    u.onend = () => { if (this._token === token) this.next(); };
    u.onerror = (e) => {
      if (this._token !== token || e.error === 'interrupted' || e.error === 'canceled') return;
      this.next();
    };
    u.onstart = () => this.onFirstSound?.();
    speechSynthesis.speak(u);
    this.onChange();
  }

  setRate(r) {
    this.rate = r;
    this.audio.playbackRate = r;
  }

  get progress() {
    return { idx: this.idx, total: this.sentences.length };
  }
}
