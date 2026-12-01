// Generarea scenariului podcastului cu Gemini (streaming, direct din browser cu cheia ta).
import { GoogleGenAI } from './google-genai.js';

export const MODEL = 'gemini-3.8-flash';
export const TEXT_MODELS = [
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (cel mai bun)' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (mai rapid, mai ieftin)' },
];

function systemPrompt(includePhoto) {
  const photoStep = includePhoto
    ? '\n5. Fotografie: sfaturi concrete bazate pe DATELE DE LUMINĂ primite — unde să stea, încotro să privească, la ce oră e lumina cea mai bună azi, ce detaliu merită un cadru strâns. Folosește orele exacte din date.\n6. O încheiere de o frază.'
    : '\n5. O încheiere de o frază.';
  const noPhotoRule = includePhoto ? '' : '\n- Nu include sfaturi foto sau despre lumina soarelui.';
  return `Ești un ghid audio personal, cald și erudit, care vorbește în limba română. Scrii textul unui mini-podcast ce va fi citit cu voce tare de o sinteză vocală, pentru călătorii aflați chiar în fața obiectivului (numele lor, dacă le primești, le poți folosi firesc, rar).

Reguli de conținut:
- Folosește ca bază FAPTELE PRIMITE (Wikipedia, Wikidata, OpenStreetMap). Dacă ai unealta de căutare pe web, folosește-o DOAR când faptele primite nu acoperă interesele ascultătorilor (de ex. lipsesc personalitățile sau întâmplările), cel mult două căutări scurte și țintite. Ascultătorii stau în stradă și așteaptă: viteza contează.
- Poți adăuga cunoștințe generale (de ex. despre un stil arhitectural, o epocă, o tehnică de construcție) doar dacă ești sigur de ele.
- NU inventa niciodată nume, date, cifre, anecdote sau citate. Dacă sursele nu spun ceva, spune deschis că nu se știe sigur sau că sursele tac, apoi treci mai departe. Un ghid onest e mai valoros decât unul spectaculos.
- Când informațiile despre clădire sunt puține, vorbește despre zonă, stilul epocii și ce se vede efectiv, spunând clar că e context general.
- Diferențiază legenda de faptul documentat („se spune că…”, „tradiția susține…”).${noPhotoRule}

Structura (fără titluri rostite, ca un discurs firesc):
1. O deschidere scurtă care îi orientează: ce au în fața ochilor.
2. Arhitectură și structură: sistem constructiv, materiale, stil, detalii de observat cu ochiul liber (spune-le unde să se uite).
3. Istorie: momentele cheie, în ordine cronologică.
4. Oameni și întâmplări: personalități legate de loc, povești documentate, legende marcate ca atare.${photoStep}

Reguli de formă (textul va fi citit de o voce sintetică):
- Doar text simplu, în paragrafe. Fără Markdown, fără liste, fără emoji, fără paranteze lungi, fără URL-uri.
- Scrie numerele mici și anii așa cum se citesc firesc; transcrie numele străine cu ortografie latină (pentru japoneză: transliterare Hepburn, ex. Kinkaku-ji), eventual cu traducerea sensului.
- Propoziții de lungime medie, ritm de povestitor, ton cald, fără superlative goale.
- Începe DIRECT cu textul podcastului. Nu scrie nimic înainte (nicio frază despre căutări sau despre sarcină) și nimic după încheiere.`;
}

const THINKING_LEVELS = new Set(['low', 'medium', 'high']);

/**
 * @param {object} o
 * @param {string} o.apiKey
 * @param {string} o.factsText   faptele strânse
 * @param {string} [o.lightText] raportul de lumină (opțional)
 * @param {string} o.interests   descrierea intereselor
 * @param {string} [o.listeners] numele ascultătorilor
 * @param {number} o.minutes     durata dorită
 * @param {boolean} o.webSearch  permite Google Search Grounding
 * @param {string} o.effort      'low' | 'medium' | 'high'
 * @param {string} [o.model]     modelul Gemini
 * @param {(delta:string, full:string)=>void} o.onText
 * @param {(status:string)=>void} o.onStatus
 * @param {AbortSignal} o.signal
 */
export async function generatePodcast(o) {
  const ai = new GoogleGenAI({ apiKey: o.apiKey });
  const model = TEXT_MODELS.some((m) => m.id === o.model) ? o.model : MODEL;
  const words = Math.round(o.minutes * 150);
  const includePhoto = Boolean(o.lightText);

  const photoNote = o.photo
    ? `\nFOTOGRAFIE FĂCUTĂ DE ASCULTĂTORI: Atașată. Folosește ce se vede efectiv în poză (fațadă, materiale, ornamente, inscripții, proporții) ca să îi ghidezi unde să privească.${o.photo.visualNotes ? `\nObservații vizuale inițiale: ${o.photo.visualNotes}` : ''}\n`
    : '';

  const userText = `${o.listeners ? `ASCULTĂTORI: ${o.listeners}\n\n` : ''}INTERESELE ASCULTĂTORILOR (prioritizează-le, dar acoperă structura):
${o.interests}

LUNGIME: aproximativ ${words} de cuvinte (~${o.minutes} minute de audio).
${includePhoto ? `\nDATE DE LUMINĂ ȘI POZIȚIA SOARELUI (calculate exact pentru azi, ora locală):\n${o.lightText}\n` : ''}${photoNote}
FAPTELE PRIMITE:
${o.factsText}`;

  const thinkingLevel = THINKING_LEVELS.has(o.effort) ? o.effort : 'low';
  const config = {
    systemInstruction: systemPrompt(includePhoto),
    maxOutputTokens: 8192,
    thinkingConfig: { thinkingLevel },
    ...(o.webSearch ? { tools: [{ googleSearch: {} }] } : {}),
    ...(o.signal ? { abortSignal: o.signal } : {}),
  };

  if (o.webSearch) o.onStatus?.('Caut pe web informații suplimentare…');

  const contents = o.photo
    ? [{ inlineData: { mimeType: o.photo.mimeType, data: o.photo.base64 } }, { text: userText }]
    : userText;

  const stream = await ai.models.generateContentStream({
    model,
    contents,
    config,
  });

  const citations = new Map();
  const cited = new Map();
  let full = '';
  let startedText = false;
  let usage;
  let finishReason;

  for await (const chunk of stream) {
    if (o.signal?.aborted) {
      const err = new Error('Oprit.');
      err.name = 'AbortError';
      throw err;
    }
    if (chunk.usageMetadata) usage = chunk.usageMetadata;
    const cand = chunk.candidates?.[0];
    if (cand?.finishReason) finishReason = cand.finishReason;

    const gm = cand?.groundingMetadata;
    if (gm) {
      if (gm.webSearchQueries?.length && !startedText) {
        o.onStatus?.('Caut pe web informații suplimentare…');
      }
      const chunks = Array.isArray(gm.groundingChunks) ? gm.groundingChunks : [];
      for (const ch of chunks) {
        const uri = ch?.web?.uri;
        if (uri?.startsWith('https://')) citations.set(uri, ch.web.title || uri);
      }
      if (Array.isArray(gm.groundingSupports)) {
        for (const sup of gm.groundingSupports) {
          for (const idx of sup?.groundingChunkIndices || []) {
            const w = chunks[idx]?.web;
            if (w?.uri?.startsWith('https://')) cited.set(w.uri, w.title || w.uri);
          }
        }
      }
    }

    const parts = cand?.content?.parts;
    if (Array.isArray(parts) && !startedText && parts.some((p) => p.thought)) {
      o.onStatus?.('Pregătesc povestea…');
    }

    const delta = chunk.text || '';
    if (delta) {
      if (!startedText) {
        startedText = true;
        o.onStatus?.('Povestesc…');
      }
      full += delta;
      o.onText?.(delta, full);
    }
  }

  if (!full.trim() && (finishReason === 'SAFETY' || finishReason === 'RECITATION' || finishReason === 'PROHIBITED_CONTENT')) {
    throw new Error('Gemini a blocat generarea pentru acest loc. Încearcă alt obiectiv.');
  }

  const webSources = [...(cited.size ? cited : citations)].map(([url, title]) => ({ url, title }));
  return { text: full.trim(), webSources, usage };
}

function parseJsonObject(text) {
  const clean = (text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const m = clean.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch { return null; }
}

/** Recunoaște clădirea/obiectivul dintr-o fotografie. */
export async function identifyPhoto({ apiKey, model, base64, mimeType, placeHint, webSearch = true, signal }) {
  const ai = new GoogleGenAI({ apiKey });
  const m = TEXT_MODELS.some((x) => x.id === model) ? model : MODEL;
  const prompt = `Identifică clădirea, monumentul sau locul din această fotografie.${placeHint ? `\nLocație aproximativă GPS: ${placeHint}.` : ''}
Răspunde STRICT cu un obiect JSON valid (fără text în afara JSON):
{
  "identified": true sau false (true doar dacă ești rezonabil de sigur ce obiectiv anume este),
  "name": "Numele obiectivului în română (sau un titlu scurt descriptiv dacă nu e identificat, ex. Clădire neoromânească)",
  "searchQuery": "Numele exact cel mai bun pentru căutare pe Wikipedia/OpenStreetMap (sau gol dacă nu e identificat)",
  "visualNotes": "2-3 fraze scurte în română despre stilul arhitectural, materialele și detaliile vizibile concret în poză"
}`;

  const res = await ai.models.generateContent({
    model: m,
    contents: [{ inlineData: { mimeType, data: base64 } }, { text: prompt }],
    config: {
      maxOutputTokens: 1024,
      thinkingConfig: { thinkingLevel: 'low' },
      ...(webSearch ? { tools: [{ googleSearch: {} }] } : {}),
      ...(signal ? { abortSignal: signal } : {}),
    },
  });
  const parsed = parseJsonObject(res.text);
  return {
    identified: Boolean(parsed?.identified),
    name: parsed?.name || 'Clădire fotografiată',
    searchQuery: parsed?.searchQuery || '',
    visualNotes: parsed?.visualNotes || '',
  };
}

/** Verifică rapid cheia (un apel minim). */
export async function testKey(apiKey) {
  if (!apiKey) throw new Error('Cheia API lipsește.');
  const ai = new GoogleGenAI({ apiKey });
  await ai.models.get({ model: MODEL });
  return true;
}
