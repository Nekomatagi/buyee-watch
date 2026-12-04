'use strict';
// English title (DeepL) and 2-line summary (Ollama). Both run once per item.

async function translateTitle(text, { key, fetchImpl = fetch }) {
  if (!key || !text) return '';
  const host = key.endsWith(':fx') ? 'https://api-free.deepl.com' : 'https://api.deepl.com';
  const res = await fetchImpl(host + '/v2/translate', {
    method: 'POST',
    headers: { Authorization: 'DeepL-Auth-Key ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: [text], source_lang: 'JA', target_lang: 'EN-US' }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error('DeepL HTTP ' + res.status);
  const data = await res.json();
  return (data.translations && data.translations[0] && data.translations[0].text) || '';
}

// The prompt (v0.7.43, Sprint 2A story 8). The rule comes first AND last: Ollama cuts the START of a
// prompt that is too long for its reading window, and a long Japanese listing used to push the
// "write in English" rule out, so the model answered in Japanese (141 times, 1–4 Dec).
const SYSTEM = {
  en: 'You write short, factual summaries of Japanese auction listings for buyers abroad. You always answer in English only.',
  ja: 'あなたはヤフオクの出品を短く正確に要約します。必ず日本語だけで答えます。',
};
function buildPrompt({ title, title_en, condition, description }, lang = 'en') {
  const text = String(description || '').slice(0, 1500);
  if (lang === 'ja') {
    return [
      '中古品の買い手のために、このヤフオクの出品を日本語でちょうど2行に要約してください。',
      '1行目: 何の商品か、動作するかどうか。',
      '2行目: 傷・欠品・出品者の重要な注意（返品不可、ジャンクなど）。',
      '',
      'タイトル: ' + title,
      '状態: ' + (condition || '不明'),
      '説明:',
      text,
      '',
      '日本語でちょうど2行だけ答えてください。前置きや箇条書きは不要です。',
    ].join('\n');
  }
  return [
    'Summarize this Japanese auction listing in EXACTLY 2 short lines of plain English.',
    'Line 1: what the item is and whether it works.',
    'Line 2: defects, missing parts, or important seller notes (e.g. no returns, junk).',
    '',
    'Japanese title: ' + title,
    title_en ? 'English title: ' + title_en : '',
    'Condition: ' + (condition || 'unknown'),
    'Description (Japanese):',
    text,
    '',
    'Now write the 2 lines in ENGLISH ONLY. No Japanese, no Chinese, no intro, no bullets.',
  ]
    .filter((l, i, all) => l !== '' || all[i - 1] !== '')
    .join('\n');
}

function cleanSummary(text) {
  return String(text || '')
    .replace(/<think>[\s\S]*?<\/think>/g, '')
    .split('\n')
    .map((l) => l.replace(/^\s*[12]\s*行目\s*[:：]\s*/, '').replace(/^[\s\-*•\d.)]+/, '').replace(/^line\s*\d+\s*[:：.\-–]\s*/i, '').trim())
    .filter(Boolean)
    .slice(0, 2)
    .join('\n');
}

async function summarize(item, { url, model, lang = 'en', fetchImpl = fetch }) {
  if (!url || !model) return '';
  const ask = async (strict) => {
    const res = await fetchImpl(url + '/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        system: SYSTEM[lang] || SYSTEM.en,
        prompt: buildPrompt(item, lang) + (strict ? (lang === 'ja' ? '\n必ず日本語で。' : '\nIMPORTANT: English only.') : ''),
        stream: false,
        keep_alive: '30m', // stays loaded between items: faster, and the GPU is not loading it again and again
        options: { temperature: strict ? 0 : 0.1, num_predict: 140, num_ctx: 4096 },
      }),
      signal: AbortSignal.timeout(120000), // the first call loads the model, which can take a minute
    });
    if (!res.ok) throw new Error('Ollama HTTP ' + res.status);
    return cleanSummary((await res.json()).response);
  };
  let text = await ask(false);
  // Wrong language: ask once more right away, stricter. Still wrong = a failure, tried again on a later read.
  if (!rightLanguage(text, lang)) text = await ask(true);
  if (!rightLanguage(text, lang)) throw new Error('Ollama answered in the wrong language');
  return text;
}

const CJK = /[\u3040-\u30ff\u3400-\u9fff]/;
const KANA = /[\u3040-\u30ff]/;
function rightLanguage(text, lang = 'en') {
  if (!text) return true;
  return lang === 'ja' ? KANA.test(text) : !CJK.test(text);
}

module.exports = { translateTitle, summarize, buildPrompt, cleanSummary, rightLanguage, CJK, KANA, SYSTEM };
