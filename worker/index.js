// Cloudflare Worker — 장면 · 불안에서 안정으로 웹앱 → Notion DB 익명 응답 중계 서버
// 환경변수(Secrets):
// - NOTION_TOKEN: Notion Internal Integration Secret (ntn_... 또는 secret_...)
// - NOTION_DATABASE_ID: 대상 노션 DB ID

const ALLOWED_ORIGINS = [
  'https://ideafactory9743-dot.github.io',
  'http://localhost:8765',
  'http://127.0.0.1:8765',
];

function corsHeaders(origin) {
  const allowOrigin = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
  };
}

function richText(value, maxLen = 400) {
  const text = String(value || '').trim().slice(0, maxLen);
  if (!text) return [];
  return [{ text: { content: text } }];
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const headers = corsHeaders(origin);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers });
    }

    if (request.method !== 'POST') {
      return new Response(JSON.stringify({ ok: false, error: 'Method not allowed' }), {
        status: 405,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    }

    if (!env.NOTION_TOKEN || !env.NOTION_DATABASE_ID) {
      return new Response(JSON.stringify({ ok: false, error: 'Server secrets not configured' }), {
        status: 500,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    }

    try {
      const body = await request.json();
      const primary = String(body.primary || '막연한안개').slice(0, 40);
      const secondary = String(body.secondary || '없음').slice(0, 40);
      const overlap = Array.isArray(body.overlap) ? body.overlap.slice(0, 5) : [primary];
      const answers = body.answers || {};
      const feedback = String(body.feedback || '').trim().slice(0, 500);
      const source = body.source === '결과 피드백' ? '결과 피드백' : '웹앱 설문';

      const today = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
      const title =
        secondary && secondary !== '없음'
          ? `${today} · ${primary} (2순위: ${secondary})`
          : `${today} · ${primary}`;

      const properties = {
        '응답 요약': { title: richText(title, 120) },
        '1순위 유형': { select: { name: primary } },
        '2순위 유형': { select: { name: secondary || '없음' } },
        '겹치는 유형들': { multi_select: overlap.map((name) => ({ name: String(name) })) },
        'Q1 머릿속 말': { rich_text: richText(answers.q1) },
        'Q2 자동 행동': { rich_text: richText(answers.q2) },
        'Q3 흔들린 순간': { rich_text: richText(answers.q3) },
        'Q4 눌러둔 마음': { rich_text: richText(answers.q4) },
        'Q5 얻고 싶은 느낌': { rich_text: richText(answers.q5) },
        '익명 한 줄 피드백': { rich_text: richText(feedback, 500) },
        '유입 경로': { select: { name: source } },
      };

      const notionRes = await fetch('https://api.notion.com/v1/pages', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.NOTION_TOKEN}`,
          'Notion-Version': '2022-06-28',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          parent: { database_id: env.NOTION_DATABASE_ID },
          properties,
        }),
      });

      if (!notionRes.ok) {
        const errText = await notionRes.text();
        return new Response(JSON.stringify({ ok: false, error: 'Notion API error', detail: errText }), {
          status: 502,
          headers: { ...headers, 'Content-Type': 'application/json' },
        });
      }

      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    } catch (err) {
      return new Response(JSON.stringify({ ok: false, error: String(err?.message || err) }), {
        status: 400,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    }
  },
};
