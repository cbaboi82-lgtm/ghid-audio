// Citire cu voce tare, propoziție cu propoziție, cu pauză/reluare sigure pe Android.

export class Narrator {
  constructor() {
    this.sentences = [];
    this.idx = 0;
    this.playing = false;
    this.finished = false; // textul s-a terminat de generat
    this.voice = null;
    this.rate = 1;
    this.onChange = () => {};
    this.buffer = '';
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

  static async romanianVoices() {
    return (await Narrator.voices()).filter((v) => v.lang?.toLowerCase().startsWith('ro'));
  }

  reset() {
    speechSynthesis.cancel();
    this.sentences = [];
    this.idx = 0;
    this.playing = false;
    this.finished = false;
    this.buffer = '';
    this.onChange();
  }

  /** Adaugă text pe măsură ce vine din stream; pornește citirea la prima propoziție completă. */
  push(delta) {
    this.buffer += delta;
    const re = /[^.!?…\n]+[.!?…]+["”»)]?\s+|[^\n]+\n+/g;
    let m, last = 0;
    while ((m = re.exec(this.buffer))) {
      this.addSentence(m[0]);
      last = re.lastIndex;
    }
    this.buffer = this.buffer.slice(last);
  }

  end() {
    if (this.buffer.trim()) this.addSentence(this.buffer);
    this.buffer = '';
    this.finished = true;
    if (this.playing && !speechSynthesis.speaking) this.speakNext();
    this.onChange();
  }

  /** Încarcă un text complet (din istoric). */
  load(text) {
    this.reset();
    this.push(text + '\n');
    this.end();
  }

  addSentence(s) {
    const t = s.replace(/\s+/g, ' ').trim();
    if (!t) return;
    this.sentences.push(t);
    if (this.playing && !speechSynthesis.speaking && !speechSynthesis.pending) this.speakNext();
  }

  play() {
    if (this.idx >= this.sentences.length && this.finished) this.idx = 0;
    this.playing = true;
    this.speakNext();
    this.onChange();
  }

  pause() {
    this.playing = false;
    this._token = null;
    speechSynthesis.cancel();
    this.onChange();
  }

  back() {
    const wasPlaying = this.playing;
    this.pause();
    this.idx = Math.max(0, this.idx - 3);
    if (wasPlaying) this.play();
  }

  speakNext() {
    if (!this.playing) return;
    if (this.idx >= this.sentences.length) {
      if (this.finished) { this.playing = false; this.onChange(); }
      return; // așteptăm text nou
    }
    const token = {};
    this._token = token;
    const u = new SpeechSynthesisUtterance(this.sentences[this.idx]);
    u.lang = this.voice?.lang || 'ro-RO';
    if (this.voice) u.voice = this.voice;
    u.rate = this.rate;
    u.onend = () => {
      if (this._token !== token) return; // anulat
      this.idx++;
      this.onChange();
      this.speakNext();
    };
    u.onerror = (e) => {
      if (this._token !== token) return;
      if (e.error === 'interrupted' || e.error === 'canceled') return;
      this.idx++;
      this.speakNext();
    };
    speechSynthesis.speak(u);
    this.onChange();
  }

  get progress() {
    return { idx: this.idx, total: this.sentences.length };
  }
}
