/* Service Worker：模型调用 + 缓存 + 配额。
 * API Key 只存在这里，绝不进 content script（页面 JS 能读取 content script 的世界之外的东西很有限，
 * 但把 key 放进注入脚本仍然是没必要的风险）。
 */
import '../core/taxonomy.js';
import '../adapters/base.js';
import '../core/schema.js';

const CL = globalThis.CL;

const DEFAULTS = {
  provider: 'anthropic',     // 'anthropic' | 'openai'（OpenAI 兼容端点：DeepSeek/智谱/通义/Kimi/Ollama）
  baseUrl: '',               // openai 模式必填，如 https://api.deepseek.com/v1
  apiKey: '',
  model: 'claude-opus-5',
  effortBatch: 'low',
  effortDeep: 'high',
  monthlyBudgetUsd: 5,
  autoMode: true,   // 实时模式：滚进视野就自动分析，默认开
  fadeBad: true,    // 低价值/有害评论自动变淡
};

// 每百万 token 的 [输入, 输出] 价格（美元），仅用于给用户量级感知
const PRICE = {
  'claude-opus-5': [5, 25],
  'claude-sonnet-5': [3, 15],
  'claude-haiku-4-5': [1, 5],
  'deepseek-chat': [0.28, 0.42],
  'glm-4-flash': [0, 0],
  'glm-4-plus': [0.7, 0.7],
  'qwen-plus': [0.11, 0.28],
  'qwen-turbo': [0.04, 0.09],
  'moonshot-v1-8k': [1.7, 1.7],
  // OpenRouter 的 model id 带厂商前缀，单独列一份，否则花费估算会不准
  'anthropic/claude-opus-5': [5, 25],
  'anthropic/claude-sonnet-5': [2, 10],
  'google/gemini-3.1-flash-lite': [0.25, 1.5],
  'openai/gpt-5.6-luna': [1, 6],
  'z-ai/glm-5.2': [0.706, 2.218],
  'qwen/qwen3.7-plus': [0.32, 1.28],
  'minimax/minimax-m3': [0.3, 1.2],
  'tencent/hy3': [0.132, 0.528],
};

const monthKey = () => `usage:${new Date().toISOString().slice(0, 7)}`;
async function currentUsd() {
  const cur = (await chrome.storage.local.get(monthKey()))[monthKey()];
  return cur?.usd || 0;
}

async function settings() {
  const s = await chrome.storage.local.get(Object.keys(DEFAULTS));
  return { ...DEFAULTS, ...s };
}

async function bumpUsage(usage, model) {
  // 粗略估价，仅用于给用户一个量级感知，不做精确计费
  const price = PRICE[model] || [1, 3];
  const cost = ((usage?.input || 0) * price[0] + (usage?.output || 0) * price[1]) / 1e6;
  const month = new Date().toISOString().slice(0, 7);
  const key = `usage:${month}`;
  const cur = (await chrome.storage.local.get(key))[key] || { usd: 0, calls: 0 };
  cur.usd += cost;
  cur.calls += 1;
  await chrome.storage.local.set({ [key]: cur });
  return cur;
}

async function overBudget(cfg) {
  const month = new Date().toISOString().slice(0, 7);
  const cur = (await chrome.storage.local.get(`usage:${month}`))[`usage:${month}`];
  return cur && cfg.monthlyBudgetUsd > 0 && cur.usd >= cfg.monthlyBudgetUsd;
}

/* ---------- Provider 抽象 ----------
 * anthropic：原生 Messages API，支持完整 json_schema 强约束
 * openai：OpenAI 兼容端点（DeepSeek / 智谱 / 通义 / Kimi / 本地 Ollama）
 *         多数只支持 json_object，所以 schema 写进提示词 + 代码兜底解析
 */
const PROVIDERS = {
  anthropic: {
    url: (cfg) => 'https://api.anthropic.com/v1/messages',
    headers: (cfg) => ({
      'content-type': 'application/json',
      'x-api-key': cfg.apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    }),
    body: ({ cfg, system, user, schema, effort, maxTokens }) => ({
      model: cfg.model,
      max_tokens: maxTokens,
      system,
      messages: [{ role: 'user', content: user }],
      thinking: { type: 'adaptive' },
      output_config: { effort, format: { type: 'json_schema', schema } },
    }),
    parse: (j) => {
      if (j.stop_reason === 'refusal') throw Object.assign(new Error('模型拒绝了这次请求'), { fatal: true });
      if (j.stop_reason === 'max_tokens') throw new Error('输出被截断，请减小批量');
      const text = (j.content || []).find((b) => b.type === 'text')?.text;
      if (!text) throw new Error('模型未返回内容');
      return { data: CL.extractJson(text), usage: { input: j.usage?.input_tokens, output: j.usage?.output_tokens } };
    },
    error: (j, status) => j?.error?.message || `API ${status}`,
  },

  openai: {
    url: (cfg) => `${cfg.baseUrl.replace(/\/+$/, '')}/chat/completions`,
    headers: (cfg) => ({
      'content-type': 'application/json',
      authorization: `Bearer ${cfg.apiKey || 'local'}`,
    }),
    body: ({ cfg, system, user, schema, maxTokens }) => ({
      model: cfg.model,
      max_tokens: maxTokens,
      messages: [
        { role: 'system', content: system + CL.schemaInstruction(schema) },
        { role: 'user', content: user },
      ],
      response_format: { type: 'json_object' },
      stream: false,
    }),
    parse: (j) => {
      const choice = j.choices?.[0];
      if (choice?.finish_reason === 'length') throw new Error('输出被截断，请减小批量');
      const text = choice?.message?.content;
      if (!text) throw new Error('模型未返回内容');
      return { data: CL.extractJson(text), usage: { input: j.usage?.prompt_tokens, output: j.usage?.completion_tokens } };
    },
    error: (j, status) => j?.error?.message || j?.message || `API ${status}`,
  },
};

async function callModel({ system, user, schema, effort, maxTokens = 16000 }) {
  const cfg = await settings();
  const P = PROVIDERS[cfg.provider] || PROVIDERS.anthropic;

  if (cfg.provider === 'openai' && !cfg.baseUrl) throw new Error('未配置 Base URL，请到扩展设置页填写');
  if (cfg.provider !== 'openai' && !cfg.apiKey) throw new Error('未配置 API Key，请到扩展设置页填写');
  if (await overBudget(cfg)) throw new Error(`已达本月预算上限 $${cfg.monthlyBudgetUsd}，可在设置页调整`);

  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(P.url(cfg), {
        method: 'POST',
        headers: P.headers(cfg),
        body: JSON.stringify(P.body({ cfg, system, user, schema, effort, maxTokens })),
      });

      if (r.status === 429 || r.status >= 500) throw new Error(`服务端 ${r.status}，重试中`);
      const j = await r.json();
      if (!r.ok) throw Object.assign(new Error(P.error(j, r.status)), { fatal: true });

      const { data, usage } = P.parse(j);
      await bumpUsage(usage, cfg.model);
      return data;
    } catch (e) {
      lastErr = e;
      if (e.fatal) break;
      await new Promise((res) => setTimeout(res, 800 * 2 ** attempt));
    }
  }
  throw lastErr;
}

/* ---------- 缓存 ---------- */
const ckey = (c) => `v:${c.platform}:${c.id}:${CL.hash(c.text.slice(0, 400))}`;

async function readCache(comments) {
  const keys = comments.map(ckey);
  const got = await chrome.storage.local.get(keys);
  const hit = [];
  const miss = [];
  comments.forEach((c, i) => (got[keys[i]] ? hit.push(got[keys[i]]) : miss.push(c)));
  return { hit, miss };
}

async function writeCache(comments, results) {
  const patch = {};
  for (const v of results) {
    const c = comments.find((x) => x.id === v.id);
    if (c) patch[ckey(c)] = v;
  }
  if (Object.keys(patch).length) await chrome.storage.local.set(patch);
}

/* ---------- 消息处理 ---------- */
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    try {
      if (msg.type === 'analyzeBatch') {
        const { hit, miss } = await readCache(msg.comments);
        if (!miss.length) return sendResponse({ results: hit, cached: hit.length, usd: await currentUsd() });

        const cfg = await settings();
        const out = await callModel({
          system: CL.prompts.batchSystem(),
          user: CL.prompts.batchUser(msg.post, miss),
          schema: CL.SCHEMAS.batch,
          effort: cfg.effortBatch,
        });
        const results = out.results || [];
        await writeCache(miss, results);
        return sendResponse({ results: [...hit, ...results], cached: hit.length, usd: await currentUsd() });
      }

      if (msg.type === 'analyzePost') {
        const key = `p:${msg.post.platform}:${msg.post.id}:${CL.hash((msg.post.title || '') + (msg.post.body || '').slice(0, 400))}`;
        const cached = (await chrome.storage.local.get(key))[key];
        if (cached) return sendResponse({ verdict: cached, cached: true, usd: await currentUsd() });

        const cfg = await settings();
        const verdict = await callModel({
          system: CL.prompts.postSystem(),
          user: CL.prompts.postUser(msg.post, msg.post.coverage || 'title-desc'),
          schema: CL.SCHEMAS.post,
          effort: cfg.effortDeep, // 主贴只调一次，值得用高 effort
          maxTokens: 8000,
        });
        verdict.coverage = msg.post.coverage || verdict.coverage; // 覆盖度由代码定，不让模型自报
        CL.sanitizeVerdict(verdict);
        await chrome.storage.local.set({ [key]: verdict });
        return sendResponse({ verdict, usd: await currentUsd() });
      }

      if (msg.type === 'analyzeProfile') {
        const p = msg.profile;
        // 缓存键含动态条数：你多滚出一些动态，会重新分析而不是吃旧结果
        const key = `pf:${p.platform}:${p.authorId}:${(p.dynamics || []).length}:${(p.videos || []).length}`;
        const cached = (await chrome.storage.local.get(key))[key];
        if (cached) return sendResponse({ verdict: cached, cached: true, usd: await currentUsd() });

        const cfg = await settings();
        const verdict = await callModel({
          system: CL.prompts.profileSystem(),
          user: CL.prompts.profileUser(p),
          schema: CL.SCHEMAS.profile,
          effort: cfg.effortDeep,
          maxTokens: 8000,
        });
        // 材料多少由代码判定，不让模型自报（它倾向于高估自己看到的东西）
        const n = (p.dynamics || []).length + (p.videos || []).length;
        verdict.coverage = p.coverageHint === 'poor' || n < 3 ? 'poor' : n < 10 ? 'partial' : 'good';
        CL.recomputeConfidence(verdict);
        await chrome.storage.local.set({ [key]: verdict });
        return sendResponse({ verdict, usd: await currentUsd() });
      }

      if (msg.type === 'analyzeAccount') {
        const cfg = await settings();
        const verdict = await callModel({
          system: CL.prompts.accountSystem(),
          user: CL.prompts.accountUser(msg.profile),
          schema: CL.SCHEMAS.account,
          effort: cfg.effortDeep,
          maxTokens: 8000,
        });
        return sendResponse({ verdict: CL.recomputeConfidence(verdict) });
      }

      if (msg.type === 'feedback') {
        const cur = (await chrome.storage.local.get('feedback')).feedback || [];
        cur.push(msg.item);
        await chrome.storage.local.set({ feedback: cur.slice(-500) });
        return sendResponse({ ok: true });
      }

      sendResponse({ error: `未知消息：${msg.type}` });
    } catch (e) {
      sendResponse({ error: e.message || String(e) });
    }
  })();
  return true; // 异步响应
});
