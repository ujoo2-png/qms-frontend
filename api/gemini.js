/* [v2.188] Vercel Edge Function — Groq AI + 토큰 자동 제한
   문제: 전체 raw data 전달 시 87,097 토큰 → TPM 8,000 초과
   해결: 요청 전 토큰 추정 → 6,000토큰 초과 시 데이터 자동 트리밍
   모델별 TPM: openai/gpt-oss-120b 8K, qwen/qwen3.6-27b 6K, llama-3.1-8b 6K */
export const config = { runtime: 'edge' };

/* [v2.254] 모델 자동 선택 — 하드코딩 모델이 계정/시점에 따라 없을 수 있음(404 "model does not exist")
   → Groq /models 로 실제 사용 가능한 모델을 조회해 선호 순서대로 시도. 조회 실패 시 아래 목록 사용 */
const PREFERRED_MODELS = [
  'llama-3.3-70b-versatile',   /* 한국어 우수, 범용 */
  'llama-3.1-8b-instant',      /* 경량·빠름 */
  'openai/gpt-oss-20b',
  'openai/gpt-oss-120b',
  'qwen/qwen3-32b',
  'meta-llama/llama-4-scout-17b-16e-instruct',
];
const NON_CHAT = /whisper|guard|tts|playai|orpheus|embed|safeguard|transcri|speech/i;
let _modelCache = { key: '', at: 0, list: null };

async function getModels(apiKey) {
  const now = Date.now();
  if (_modelCache.list && _modelCache.key === apiKey && now - _modelCache.at < 600000) return _modelCache.list;
  try {
    const r = await fetch('https://api.groq.com/openai/v1/models', { headers: { 'Authorization': `Bearer ${apiKey}` } });
    if (r.ok) {
      const j = await r.json();
      const ids = (j.data || []).filter(m => m.active !== false).map(m => m.id).filter(id => id && !NON_CHAT.test(id));
      if (ids.length) {
        const ordered = PREFERRED_MODELS.filter(m => ids.includes(m));
        ids.forEach(id => { if (!ordered.includes(id) && ordered.length < 8) ordered.push(id); });
        _modelCache = { key: apiKey, at: now, list: ordered };
        return ordered;
      }
    }
  } catch (e) { /* 조회 실패 → 기본 목록 */ }
  return PREFERRED_MODELS;
}

const MAX_TOKENS = 5500;       /* 안전 마진 (TPM 6K의 91%) */

const QMS_SYSTEM_DEFAULT = `당신은 INNODIS 품질경영시스템(QMS)의 AI 어시스턴트입니다.
제조업 품질관리 전문가로서 ISO 9001, SPC, MSA, 8D, FMEA 등에 정통합니다.
실제 QMS 데이터를 바탕으로 구체적이고 실행 가능한 인사이트를 제공합니다.
답변은 한국어로, 간결하고 실무 중심으로 작성합니다.`;

/* 토큰 수 추정 (글자수 / 2.5 — 한국어는 영어보다 토큰 효율 낮음) */
function estimateTokens(text) {
  return Math.ceil((text || '').length / 2.5);
}

/* 데이터 문자열을 토큰 한도 내로 트리밍 */
function trimToTokenLimit(systemContent, messages, maxTokens) {
  const fixedTokens = estimateTokens(systemContent) +
    messages.reduce((s, m) => s + estimateTokens(m.content), 0);

  if (fixedTokens <= maxTokens) return systemContent;

  /* 시스템 메시지가 너무 길면 뒤에서 자르기 */
  const allowedSystemChars = Math.max(500, (maxTokens - estimateTokens(messages.reduce((s,m)=>s+m.content,'')) ) * 2.5);
  const trimmed = systemContent.slice(0, allowedSystemChars);
  /* 마지막 완성된 줄에서 자르기 */
  const lastNewline = trimmed.lastIndexOf('\n');
  return (lastNewline > 200 ? trimmed.slice(0, lastNewline) : trimmed) +
    '\n\n[데이터 일부 생략 — 토큰 한도 초과]';
}

async function callGroq(apiKey, messages, model) {
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
    },
    body: JSON.stringify({ model, messages, temperature: 0.7, max_tokens: 1200 }),
  });
  const json = await res.json();
  return { status: res.status, ok: res.ok, json };
}

/* [v2.253] 서버가 Supabase(app_settings.ai_config)에서 키를 직접 읽음 — 환경변수 SUPABASE_URL/SUPABASE_KEY 필요(keepalive와 동일) */
async function getDbKey() {
  const u = process.env.SUPABASE_URL, k = process.env.SUPABASE_KEY;
  if (!u || !k) return '';
  try {
    const r = await fetch(`${u}/rest/v1/app_settings?key=eq.ai_config&select=value`, { headers: { apikey: k, Authorization: `Bearer ${k}` } });
    if (!r.ok) return '';
    const a = await r.json();
    let v = a && a[0] && a[0].value;
    if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { v = null; } }
    return (v && v.apiKey) || '';
  } catch (e) { return ''; }
}

export default async function handler(req) {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    }});
  }
  /* [v2.253] GET = 배포 진단용 — 브라우저에서 /api/gemini 를 열어 JSON이 보이면 배포 정상 */
  if (req.method === 'GET') {
    return new Response(JSON.stringify({ ok: true, service: 'gemini', runtime: 'edge',
      envKey: !!process.env.GROQ_API_KEY, supabaseEnv: !!(process.env.SUPABASE_URL && process.env.SUPABASE_KEY) }),
      { status: 200, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
  }
  if (req.method !== 'POST') return new Response('Method Not Allowed', { status: 405 });

  try {
    /* [v2.252] 키 결정: 서버 환경변수 우선 → 없으면 DB 등록 키(요청 body.apiKey) 사용 */
    const body = await req.json();
    const envKey = process.env.GROQ_API_KEY;
    /* 우선순위: 환경변수 → 서버가 읽은 DB 키 → 요청에 실린 키 */
    const dbKey = envKey ? '' : await getDbKey();
    const apiKey = envKey || dbKey || (typeof body.apiKey === 'string' ? body.apiKey.trim() : '');
    const J = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' };

    /* [v2.252] 연결 상태 점검(ping) — 토큰 소모 없음. test=true 이면 Groq /models 로 키 유효성 검증 */
    if (body.ping) {
      const out = { ok: true, configured: !!apiKey, source: envKey ? 'env' : (dbKey ? 'db' : (apiKey ? 'client' : 'none')) };
      if (apiKey && body.test) {
        try {
          const r = await fetch('https://api.groq.com/openai/v1/models', { headers: { 'Authorization': `Bearer ${apiKey}` } });
          out.verified = r.ok;
          if (!r.ok) out.error = r.status === 401 ? '키가 유효하지 않습니다(401)' : `Groq 응답 ${r.status}`;
        } catch (e) { out.verified = false; out.error = e.message; }
      }
      return new Response(JSON.stringify(out), { status: 200, headers: J });
    }
    if (!apiKey) {
      return new Response(JSON.stringify({ error: 'AI 키 미설정. 설정 > 챗봇 연결에서 등록하세요.' }), { status: 500, headers: J });
    }
    const { prompt, data, mode, messages: chatMessages, systemOverride } = body;
    const requestTime = new Date().toISOString();

    let messages;
    let systemContent;

    if (chatMessages && Array.isArray(chatMessages)) {
      /* 챗봇 모드 */
      systemContent = systemOverride || QMS_SYSTEM_DEFAULT;
      /* [v2.188] 토큰 초과 방지 — 자동 트리밍 */
      systemContent = trimToTokenLimit(systemContent, chatMessages, MAX_TOKENS);
      messages = [
        { role: 'system', content: systemContent },
        /* 최근 10턴만 유지 (오래된 히스토리 제거) */
        ...chatMessages.slice(-20),
      ];
    } else {
      /* 단일 분석 모드 */
      if (!prompt) {
        return new Response(JSON.stringify({ error: 'prompt가 필요합니다.' }), {
          status: 400, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }
      const dataStr = data
        ? (typeof data === 'string' ? data : JSON.stringify(data, null, 1))
        : '';
      /* [v2.188] 데이터 크기 제한 — 3,000토큰 이내로 트리밍 */
      const maxDataChars = 3000 * 2.5;
      const trimmedData = dataStr.length > maxDataChars
        ? dataStr.slice(0, maxDataChars) + '\n...[데이터 일부 생략]'
        : dataStr;
      const fullPrompt = trimmedData
        ? `${prompt}\n\n[데이터]\n${trimmedData}`
        : prompt;
      systemContent = QMS_SYSTEM_DEFAULT;
      messages = [
        { role: 'system', content: systemContent },
        { role: 'user', content: fullPrompt },
      ];
    }

    let lastError = null;
    const modelList = await getModels(apiKey);
    for (const model of modelList) {
      const { status, ok, json } = await callGroq(apiKey, messages, model);
      if (ok) {
        const text = json.choices?.[0]?.message?.content || '결과를 가져올 수 없습니다.';
        const usage = json.usage || {};
        return new Response(JSON.stringify({
          result: text, model,
          usage: {
            promptTokens:  usage.prompt_tokens     || 0,
            outputTokens:  usage.completion_tokens || 0,
            totalTokens:   usage.total_tokens      || 0,
            requestTime, mode: mode || 'chat',
          }
        }), { status: 200, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }});
      }
      /* 토큰 초과 → 다음 모델 시도 */
      if (status === 429 || status === 503 ||
          (status === 400 && (json.error?.message?.includes('too large') || json.error?.message?.includes('tokens')))) {
        lastError = json.error?.message || `${model} limit`;
        continue;
      }
      if (status === 400 && json.error?.message?.includes('decommissioned')) {
        lastError = `${model} 종료됨`;
        continue;
      }
      /* [v2.254] 모델 없음/접근 불가(404·403) → 다음 모델 시도 (기존엔 그대로 오류 반환되던 문제) */
      if (status === 404 || status === 403 || /does not exist|not have access|model_not_found|not found/i.test(json.error?.message || '')) {
        lastError = `${model} 사용 불가`;
        continue;
      }
      /* upstream 404가 '/api/gemini 404(미배포)'로 오인되지 않도록 502로 변환 */
      return new Response(JSON.stringify({ error: json.error?.message || 'Groq API 오류' }), {
        status: status === 404 ? 502 : status, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
      });
    }

    return new Response(JSON.stringify({ error: `사용 가능한 모델이 없거나 한도 초과입니다. 잠시 후 재시도하세요. (${lastError || ''})` }), {
      status: 429, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });

  } catch (e) {
    return new Response(JSON.stringify({ error: e.message }), {
      status: 500, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }
}
