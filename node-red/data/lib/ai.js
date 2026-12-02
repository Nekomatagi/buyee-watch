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

function buildPrompt({ title, condition, description }, lang = 'en') {
  if (lang === 'ja') {
    // Japanese 2 lines (v0.7.24), same facts as the English ones, for the price archive.
    return [
      '中古品の買い手のために、このヤフオクの出品を読んで、日本語でちょうど2行の短い要約を書いてください。',
      '1行目: 何の商品か、動作するかどうか。',
      '2行目: 傷・欠品・出品者の重要な注意（返品不可、ジャンクなど）。',
      '前置き、箇条書き、余分な行は不要です。',
      '',
      'タイトル: ' + title,
      '状態: ' + condition,
      '説明:',
      String(description || '').slice(0, 2500),
    ].join('\n');
  }
  return [
    'You help a buyer of used goods from Japan.',
    'Read this Japanese auction listing and write EXACTLY 2 short lines in plain English.',
    'Line 1: what the item is and whether it works.',
    'Line 2: defects, missing parts, or important seller notes (e.g. no returns, junk).',
    'No intro, no bullets, no extra lines.',
    '',
    'Title: ' + title,
    'Condition: ' + condition,
    'Description:',
    String(description || '').slice(0, 2500),
  ].join('\n');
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
  const res = await fetchImpl(url + '/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      prompt: buildPrompt(item, lang),
      stream: false,
      options: { temperature: 0.2, num_predict: 160 },
    }),
    signal: AbortSignal.timeout(120000), // the first call loads the model, which can take a minute
  });
  if (!res.ok) throw new Error('Ollama HTTP ' + res.status);
  const text = cleanSummary((await res.json()).response);
  // The small model sometimes answers in the wrong language (17 of the first 83 were Japanese or
  // Chinese, 2 Dec). A wrong answer counts as a failure, so it is asked again later (v0.7.24).
  if (!rightLanguage(text, lang)) throw new Error('Ollama answered in the wrong language');
  return text;
}

const CJK = /[\u3040-\u30ff\u3400-\u9fff]/;
const KANA = /[\u3040-\u30ff]/;
function rightLanguage(text, lang = 'en') {
  if (!text) return true;
  return lang === 'ja' ? KANA.test(text) : !CJK.test(text);
}

module.exports = { translateTitle, summarize, buildPrompt, cleanSummary, rightLanguage, CJK, KANA };
