'use strict';
// English title (DeepL) and 2-line summaries (Ollama, one call for English + Japanese). Both run once per item.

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

// ---- One call per item (v0.7.56, CEO 8 Dec: "make a good one very good and call the model only once") ----
// 1. Before the model reads a listing, drop what every seller repeats (shipping tables, payment,
//    cancellation, ratings, greetings). What is left is about the item, so it is short and on point.
// 2. A worked example shows the model exactly what a good answer looks like.
// 3. One answer holds both languages (English for buyers, Japanese for the price archive), in a fixed
//    JSON shape. No second "stricter" call and no retries: if a language comes out wrong, that part
//    stays empty.
const DROP = /(送料|発送|配送|梱包|ゆうパック|ネコポス|クリックポスト|ヤマト|佐川|郵便|手渡し|かんたん決済|支払|入金|振込|決済|落札後|落札から|評価|同梱|まとめて取引|おまとめ|取引|連絡|返答|対応は|キャンセル|領収書|質問|自己紹介|テンプレート|作成しました|ご覧|御覧|覧頂き|ありがとうございます|北海道|東北|関東|関西|中部|中国|四国|九州|沖縄|離島|別途請求|入札|ご了承|ご理解|神経質|ディスプレイ|色合い|照明|寸法|誤差|お待ちしております|宜しくお願い|よろしくお願い|^No\.\s*[\d.]+$|^[{].*[}]$|^[^\p{L}\p{N}]*$|^(商品説明|商品詳細|注意事項|コメント|サイズ|外観|状態)\W*$)/u;
const KEEP = /(返品|ノークレーム|ノーリターン|NCNR|ジャンク|動作|通電|起動|不動|故障|傷|キズ|汚れ|欠品|割れ|破損|付属|シミ|ほつれ|補修|未確認|現状|バッテリー|液晶|レンズ|電源)/;
function cleanDescription(text, max = 900) {
  const seen = new Set();
  const out = [];
  for (let l of String(text || '').split(/\n/)) {
    l = l.replace(/^[\s★☆■□◆◇＊*・※●○]+/, '').replace(/[■□★☆＊]+\s*$/, '').trim();
    if (!l || seen.has(l)) continue;
    seen.add(l);
    if (/\d{3,}円/.test(l) && !KEEP.test(l)) continue; // price tables
    if (DROP.test(l) && !KEEP.test(l)) continue;
    if (/(写真|画像).*(ご確認|ご判断|参照|確認|判断)/.test(l) && !/(割れ|欠品|傷|キズ|汚れ|付属しません)/.test(l)) continue;
    out.push(l);
  }
  return out.join('\n').slice(0, max);
}

// What the seller says about working and returns, found by plain keywords. Small models miss these in a
// long Japanese text (a "不動" watch was called fine), so they are written out in English for the model.
const FACTS = [
  [/不動|動きません|動作しません|故障|壊れて|電源(が)?入りません|起動しません/, 'does not work', '不動'],
  [/動作未確認|動作未チェック|未チェック|通電未確認|動作確認(が|は)?(でき|出来)(ません|ない)|動作確認(を)?して(い)?ません|(^|\n|\s)未確認/, 'not tested', '動作未確認'],
  [/ジャンク/, 'sold as junk', 'ジャンク'],
  [/動作確認済|動作品|正常に動作|動作良好|動作OK|動作ok/, 'works (seller checked)', '動作確認済'],
  [/通電確認済|起動確認済|通電OK|通電ok|電源(が)?入ります/, 'powers on (seller checked)', '通電確認済'],
  [/ノークレーム|ノーリターン|NCNR|返品(は)?(不可|できません|お受けできません)|返品返金が不可/, 'no returns', '返品不可'],
];
function factsFrom(text, lang = 'en') {
  const t = String(text || '');
  return FACTS.filter(([re]) => re.test(t)).map(([, en, ja]) => (lang === 'ja' ? ja : en));
}
// The same facts as tags at the end of the summary (CEO 8 Dec): "… [does not work · no returns]".
// From the keywords, not from the model, so they are always there and always right.
function withTags(lines, tags) {
  if (!tags.length) return lines;
  const tag = '[' + tags.join(' · ') + ']';
  return lines ? lines + ' ' + tag : tag;
}

const BOTH_SYSTEM =
  'You summarize Japanese second-hand auction listings for a buyer. Use only facts from the listing, and the ' +
  '"Seller facts" line exactly. Never say an item works unless the listing says so. Answer with JSON: en1 and en2 ' +
  'are two short English lines, at most 18 words each (line 1: what it is and whether it works; line 2: defects, ' +
  'missing parts, important seller rules like junk or no returns). ja1 and ja2 say the same in short Japanese.';
const BOTH_SCHEMA = {
  type: 'object',
  properties: { en1: { type: 'string' }, en2: { type: 'string' }, ja1: { type: 'string' }, ja2: { type: 'string' } },
  required: ['en1', 'en2', 'ja1', 'ja2'],
};
const EXAMPLE_IN = [
  'Title: Canon IXY 200 デジタルカメラ 本体 ジャンク',
  'English title: Canon IXY 200 digital camera body, junk',
  'Condition: 傷や汚れあり',
  'Seller facts: sold as junk; powers on (seller checked); no returns',
  'Notes:',
  '電源は入りますがレンズエラーが出ます。',
  'バッテリー付属、充電器は付きません。',
  'ジャンク品としてノークレーム・ノーリターンでお願いします。',
].join('\n');
const EXAMPLE_OUT = JSON.stringify({
  en1: 'Canon IXY 200 compact camera; it powers on but shows a lens error.',
  en2: 'Sold as junk with a battery, no charger; scratches and dirt; no returns.',
  ja1: 'Canon IXY 200のコンパクトカメラ。電源は入るがレンズエラーが出る。',
  ja2: 'ジャンク扱い。バッテリー付属、充電器なし。傷や汚れあり、返品不可。',
});
function listingText({ title, title_en, condition, description }) {
  const notes = cleanDescription(description);
  const facts = factsFrom(title + '\n' + notes);
  return [
    'Title: ' + String(title || '').replace(/\s+/g, ' ').trim(),
    title_en ? 'English title: ' + title_en : '',
    'Condition: ' + (condition || 'unknown'),
    facts.length ? 'Seller facts: ' + facts.join('; ') : '',
    'Notes:',
    notes || '(none)',
  ]
    .filter(Boolean)
    .join('\n');
}
const oneLine = (s) => String(s || '').replace(/\s+/g, ' ').replace(/^(line\s*\d\s*[:：.\-–]\s*|[12]\s*行目\s*[:：]\s*)/i, '').trim();

async function summarizeBoth(item, { url, model, fetchImpl = fetch }) {
  if (!url || !model) return { en: '', ja: '' };
  const res = await fetchImpl(url + '/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: BOTH_SYSTEM },
        { role: 'user', content: EXAMPLE_IN },
        { role: 'assistant', content: EXAMPLE_OUT },
        { role: 'user', content: listingText(item) },
      ],
      format: BOTH_SCHEMA,
      stream: false,
      keep_alive: '30m', // stays loaded between items
      options: { temperature: 0, num_predict: 260, num_ctx: 3072 },
    }),
    signal: AbortSignal.timeout(120000), // the first call loads the model, which can take a minute
  });
  if (!res.ok) throw new Error('Ollama HTTP ' + res.status);
  let j = {};
  try {
    j = JSON.parse(((await res.json()).message || {}).content || '{}');
  } catch {
    j = {};
  }
  const en = [oneLine(j.en1), oneLine(j.en2)].filter(Boolean).join('\n');
  const ja = [oneLine(j.ja1), oneLine(j.ja2)].filter(Boolean).join('\n');
  const facts = String(item.title || '') + '\n' + cleanDescription(item.description);
  return {
    en: withTags(en && !CJK.test(en) ? en : '', factsFrom(facts, 'en').map((f) => f.replace(' (seller checked)', ''))),
    ja: withTags(ja && CJK.test(ja) ? ja : '', factsFrom(facts, 'ja')),
  };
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

const CJK = /[\u3040-\u30ff\u3400-\u9fff]/;
const KANA = /[\u3040-\u30ff]/;
module.exports = { translateTitle, summarizeBoth, cleanDescription, factsFrom, withTags, listingText, cleanSummary, CJK, KANA, BOTH_SYSTEM, BOTH_SCHEMA, EXAMPLE_IN, EXAMPLE_OUT };
