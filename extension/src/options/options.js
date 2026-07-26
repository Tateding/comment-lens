const FIELDS = ['provider', 'baseUrl', 'apiKey', 'model', 'effortBatch', 'effortDeep', 'monthlyBudgetUsd'];
const TOGGLES = ['autoMode', 'fadeBad'];
const DEFAULTS = {
  provider: 'openai', baseUrl: '', apiKey: '', model: '',
  effortBatch: 'low', effortDeep: 'high', monthlyBudgetUsd: 5, autoMode: true, fadeBad: true,
};

const PRESETS = {
  openrouter: { provider: 'openai', baseUrl: 'https://openrouter.ai/api/v1', model: 'google/gemini-3.1-flash-lite',
    hint: '一个 Key 通所有模型。模型名必须带厂商前缀，否则 404。便宜的国外模型：google/gemini-3.1-flash-lite（$0.25/$1.5）、openai/gpt-5.6-luna（$1/$6）；判得最准：anthropic/claude-sonnet-5（$2/$10）。完整列表 openrouter.ai/models。' },
  deepseek: { provider: 'openai', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat',
    hint: 'Key 在 platform.deepseek.com 注册后领取。中文语境强，一页评论大约几分钱。' },
  'glm-free': { provider: 'openai', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash',
    hint: 'Key 在 bigmodel.cn 注册后领取。glm-4-flash 目前免费，适合先跑通流程。判断力弱于付费模型，误报会多一些。' },
  qwen: { provider: 'openai', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus',
    hint: 'Key 在阿里云百炼控制台领取，新用户有免费额度。想更省可把模型改成 qwen-turbo。' },
  kimi: { provider: 'openai', baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k',
    hint: 'Key 在 platform.moonshot.cn 领取。' },
  ollama: { provider: 'openai', baseUrl: 'http://localhost:11434/v1', model: 'qwen3:8b',
    hint: '完全免费，评论正文不出本机。需先装 Ollama 并执行 ollama pull qwen3:8b。速度取决于你的显卡，小模型误判率明显更高。' },
  anthropic: { provider: 'anthropic', baseUrl: '', model: 'claude-opus-5',
    hint: '判断最准，但需要在 console.anthropic.com 充值（按量付费，不是订阅）。可改 claude-sonnet-5 省一半。' },
  custom: { hint: '任何 OpenAI 兼容端点都能填。' },
};

chrome.storage.local.get([...FIELDS, ...TOGGLES, `usage:${new Date().toISOString().slice(0, 7)}`], (s) => {
  for (const f of FIELDS) document.getElementById(f).value = s[f] ?? DEFAULTS[f];
  for (const t of TOGGLES) document.getElementById(t).checked = s[t] ?? DEFAULTS[t];
  const u = s[`usage:${new Date().toISOString().slice(0, 7)}`];
  document.getElementById('usage').innerHTML = u
    ? `<b>本月用量</b><br>约 $${u.usd.toFixed(3)}，共 ${u.calls} 次请求。<br><span style="color:#777;font-size:12px">按官方单价粗算，仅供量级参考。命中缓存的重复评论不产生请求。</span>`
    : '<b>本月用量</b><br>暂无记录。';
});

document.getElementById('preset').onchange = (e) => {
  const p = PRESETS[e.target.value];
  if (!p) return;
  for (const k of ['provider', 'baseUrl', 'model']) if (p[k] !== undefined) document.getElementById(k).value = p[k];
  document.getElementById('presetHint').textContent = p.hint;
};

document.getElementById('save').onclick = () => {
  const patch = {};
  for (const f of FIELDS) {
    const v = document.getElementById(f).value;
    patch[f] = f === 'monthlyBudgetUsd' ? parseFloat(v) || 0 : v.trim();
  }
  for (const t of TOGGLES) patch[t] = document.getElementById(t).checked;
  chrome.storage.local.set(patch, () => {
    const el = document.getElementById('saved');
    el.textContent = '已保存';
    setTimeout(() => (el.textContent = ''), 1800);
  });
};
