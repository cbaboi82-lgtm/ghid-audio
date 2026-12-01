// Voce naturală prin Gemini TTS (biblioteca oficială Google, cheia ta din AI Studio).
import { GoogleGenAI } from './google-genai.js';

export const GEMINI_MODELS = [
  { id: 'gemini-3.8-flash-tts', label: 'Gemini Flash TTS (calitate maximă)' },
  { id: 'gemini-3.8-flash-lite-tts', label: 'Gemini Flash Lite TTS (mai ieftin)' },
];

// Vocile predefinite Gemini. Caracterizările sunt orientative: ascultați-le cu butonul de test.
export const GEMINI_VOICES = [
  { id: 'Charon', label: 'Charon — informativ, de documentar' },
  { id: 'Sulafat', label: 'Sulafat — cald' },
  { id: 'Kore', label: 'Kore — ferm, limpede' },
  { id: 'Gacrux', label: 'Gacrux — matur' },
  { id: 'Iapetus', label: 'Iapetus — clar' },
  { id: 'Rasalgethi', label: 'Rasalgethi — informativ' },
  { id: 'Achird', label: 'Achird — prietenos' },
  { id: 'Vindemiatrix', label: 'Vindemiatrix — blând' },
  { id: 'Algieba', label: 'Algieba — catifelat' },
  { id: 'Aoede', label: 'Aoede — aerisit, relaxat' },
  { id: 'Enceladus', label: 'Enceladus — șoptit, intim' },
  { id: 'Puck', label: 'Puck — vesel, energic' },
];

const STYLE = [
  'Ghid de călătorie cald și erudit care povestește în limba română, pentru doi prieteni aflați chiar în fața clădirii.',
  'Narațiune de documentar: calmă, firească, cu zâmbet în voce; ritm așezat, pauze scurte între idei.',
  'Pronunție românească nativă și clară; numele străine rostite firesc.',
].join(' ');

let client = null;
let clientKey = '';
// Câmpuri opționale; dacă serverul refuză vreunul, renunțăm la el pentru restul sesiunii.
const optional = { language: true, seed: true };

function getClient(apiKey) {
  if (!client || clientKey !== apiKey) {
    client = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: 'v1beta' } });
    clientKey = apiKey;
  }
  return client;
}

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Învelește PCM 16-bit mono într-un fișier WAV. */
function pcmToWav(pcm, rate = 24000) {
  const h = new DataView(new ArrayBuffer(44));
  const w = (o, s) => [...s].forEach((c, i) => h.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); h.setUint32(4, 36 + pcm.length, true); w(8, 'WAVE');
  w(12, 'fmt '); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true);
  h.setUint32(24, rate, true); h.setUint32(28, rate * 2, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true);
  w(36, 'data'); h.setUint32(40, pcm.length, true);
  return new Blob([h.buffer, pcm], { type: 'audio/wav' });
}

/**
 * Transformă un paragraf în audio.
 * @returns {Promise<Blob>} fișier WAV
 */
export async function synthesize(text, { apiKey, voice = 'Charon', model = GEMINI_MODELS[0].id }) {
  const ai = getClient(apiKey);
  // Unghiularele ar fi interpretate ca etichete vocale (<laugh> etc.).
  const clean = text.replace(/[<>|]/g, ' ').trim();
  const request = () => ai.interactions.create({
    model,
    input: [{ type: 'text', text: clean, annotations: [{ type: 'speech_metadata', style: STYLE }] }],
    response_format: { type: 'audio' },
    generation_config: {
      speech_config: [optional.language ? { voice, language: 'ro' } : { voice }],
      // aceeași „sămânță” la fiecare cerere: bucățile sună cât mai la fel
      ...(optional.seed ? { seed: 4242 } : {}),
    },
  });

  let res;
  for (let attempt = 0; ; attempt++) {
    try {
      res = await request();
      break;
    } catch (e) {
      const msg = e?.message || '';
      const field = Object.keys(optional).find((k) => optional[k] && new RegExp(k, 'i').test(msg));
      if (field && attempt < 2) { optional[field] = false; continue; }
      throw e;
    }
  }
  const audio = res?.output_audio;
  if (!audio?.data) throw new Error('Gemini nu a trimis sunet.');
  const bytes = b64ToBytes(audio.data);
  const isWav = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46; // „RIFF”
  return isWav ? new Blob([bytes], { type: 'audio/wav' }) : pcmToWav(bytes, audio.sample_rate || 24000);
}

export function geminiErrorText(e) {
  const m = e?.message || String(e);
  const st = e?.status ?? e?.statusCode ?? e?.code;
  if (st === 400 && /api key/i.test(m)) return 'cheia Gemini nu e validă';
  if (st === 401 || st === 403) return 'cheia Gemini nu e validă sau nu are acces la acest model';
  if (st === 429) return 'limita Gemini a fost atinsă (gratuită sau de credit)';
  if (/failed to fetch|network/i.test(m)) return 'nu e conexiune la internet';
  return m.length > 160 ? m.slice(0, 160) + '…' : m;
}
