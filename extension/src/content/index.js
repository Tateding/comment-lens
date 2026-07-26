/* 编排：抽取 → 本地粗筛 → 送模型 → 渲染。
 *
 * 默认「实时模式」：评论滚进视野就自动排队分析，你不用点任何按钮。
 * 成本靠三层兜住，而不是靠让你手动点：
 *   1) Tier 0 本地规则先免费砍掉纯表情/复读/超短评论（通常 30~40%）
 *   2) 只分析真正滚进过视野的评论，没看到的不花钱
 *   3) 缓存 + 月度预算上限，超了自动降级为只跑本地规则
 * 花了多少钱实时显示在右下角，不是黑箱。
 */
(function (g) {
  const CL = g.CL;

  /* ===== 主页模式：在个人主页上跑深度分析，与评论区模式互斥 =====
   * B站空间是路由分离的 SPA：/{mid} 主页、/{mid}/dynamic 动态、/{mid}/upload 投稿，
   * 三个 tab 各自独立挂载内容，切 tab 是客户端路由（不整页刷新，content script 不会重跑）。
   * 所以这里要做两件事：
   *   1) 每次抽取到的内容按 authorId 跨 tab 累积（你依次点过几个 tab，数据不会互相覆盖）
   *   2) 轮询 pathname 感知 SPA 路由切换，切了就重新抽取合并，并给出清晰提示
   */
  const profileAdapter = CL.pickProfileAdapter?.();
  if (profileAdapter) {
    const send = (msg) =>
      new Promise((r) => chrome.runtime.sendMessage(msg, (x) => r(x || { error: '扩展通信失败' })));

    const cacheKey = (p) => `pfcache:${p.platform}:${p.authorId}`;

    /** 把这次抽到的 dynamics/videos 并入历史累积，返回合并后的完整 profile */
    async function mergeProfileCache(p) {
      const key = cacheKey(p);
      const stored = (await new Promise((r) => chrome.storage.local.get(key, (s) => r(s[key])))) || {
        dynamics: [],
        videos: [],
      };
      const dedupe = (a, b) => {
        const seen = new Map(a.map((x) => [x.text, x]));
        for (const x of b) if (!seen.has(x.text)) seen.set(x.text, x);
        return [...seen.values()].slice(0, 40);
      };
      const merged = {
        dynamics: dedupe(stored.dynamics, p.dynamics),
        videos: dedupe(stored.videos, p.videos),
        visitedRoutes: [...new Set([...(stored.visitedRoutes || []), p.route])],
        at: Date.now(),
      };
      await chrome.storage.local.set({ [key]: merged });
      return { ...p, dynamics: merged.dynamics, videos: merged.videos, visitedRoutes: merged.visitedRoutes };
    }

    const STATE_LABEL = {
      items: '拿到内容',
      empty: '确认为空（B站自己说"没有东西"）',
      timeout: '等超时了，不确定是没加载出来还是真的没有',
      'nav-not-found': '找不到这个 tab 的入口，页面结构可能变了',
    };

    let running = false;
    async function runProfile() {
      if (running) return;
      running = true;

      // waitAndExtract 会自己点「动态」「投稿」两个 tab 并真等到明确的加载/空状态，
      // 不是赌一个固定时长 —— 这是修「还没加载完就说没有信息」的地方。
      // 没有这个方法的平台（小红书）不存在这种 tab 分离问题，直接用 extract()。
      CL.ui.status('正在依次查看「动态」「投稿」两个标签…（B站给出明确加载结果前不会提前下结论）');
      let p = profileAdapter.waitAndExtract ? await profileAdapter.waitAndExtract() : profileAdapter.extract();
      p = await mergeProfileCache(p);
      running = false;

      const total = p.dynamics.length + p.videos.length;
      const dState = p.dynamicsState;
      const vState = p.videosState;

      if (total < 3) {
        // 用真实状态说话，不猜：empty 是"确认没有"，timeout 是"不确定"，
        // nav-not-found 是"我这边可能坏了"——三种情况给用户的建议完全不同。
        const parts = [];
        if (dState) parts.push(`动态：${STATE_LABEL[dState] || dState}`);
        if (vState) parts.push(`投稿：${STATE_LABEL[vState] || vState}`);
        const hint =
          dState === 'nav-not-found' || vState === 'nav-not-found'
            ? '页面结构可能变了，你可以手动点「动态」标签后再点「分析这个人」。'
            : dState === 'timeout' || vState === 'timeout'
            ? '可能是网络慢，往下滚一下动态页让内容加载出来，再点「分析这个人」重试。'
            : '这个账号在这两个 tab 上确实没什么公开内容，材料太少判不出来。';
        CL.ui.status(`材料不足（${parts.join(' · ')}）。${hint}`, true);
        return;
      }

      running = true;
      CL.ui.status(`分析中…（动态 ${p.dynamics.length} 条 / 投稿 ${p.videos.length} 条）`);

      const seenKey = `seen:${p.platform}:${p.authorId}`;
      const seen = (await new Promise((r) => chrome.storage.local.get(seenKey, (s) => r(s[seenKey])))) || null;
      if (seen?.texts?.length) p.fromPage = seen.texts.slice(0, 10);

      const res = await send({ type: 'analyzeProfile', profile: p });
      running = false;
      if (res.error) return CL.ui.status(`分析失败：${res.error}`, true);
      CL.recomputeConfidence(res.verdict);
      CL.ui.status('');
      CL.ui.showProfileReport(p, res.verdict);
    }

    /** 只抽取合并，不调用模型 —— 用于感知到你切了 tab 时静默积累材料 */
    async function collectSilently() {
      const p = profileAdapter.extract();
      const merged = await mergeProfileCache(p);
      const total = merged.dynamics.length + merged.videos.length;
      if (p.route !== 'home' && total > 0) {
        CL.ui.status(`已读取「${p.routeLabel}」标签，累计 ${merged.dynamics.length} 条动态 / ${merged.videos.length} 条投稿 —— 点「分析这个人」出结果`);
      }
    }

    CL.ui.init({
      analyzeProfile: () => runProfile(),
      reload: () => location.reload(),
    });
    CL.ui.profileMode();
    CL.debug = async () => {
      const raw = profileAdapter.waitAndExtract ? await profileAdapter.waitAndExtract() : profileAdapter.extract();
      const p = await mergeProfileCache(raw);
      console.log(JSON.stringify(p, null, 2));
      return p;
    };

    // 感知 SPA 客户端路由切换（点 主页/动态/投稿 三个 tab 不会触发整页导航）
    let lastPath = location.pathname;
    setInterval(() => {
      if (location.pathname === lastPath) return;
      lastPath = location.pathname;
      setTimeout(collectSilently, 900); // 给新 tab 的懒加载内容一点时间挂载
    }, 500);

    chrome.storage.local.get(['autoMode', 'apiKey', 'baseUrl', 'provider'], (s) => {
      const configured = s.provider === 'openai' ? !!s.baseUrl : !!s.apiKey;
      if (!configured) return CL.ui.status('还没配置模型 —— 右键扩展图标 → 选项', true);
      // waitAndExtract 自己会等到明确的加载状态，不需要在这里再猜一个长延迟
      if (s.autoMode !== false) setTimeout(runProfile, 800);
      else CL.ui.status('点右下角「分析这个人」开始');
    });
    return;
  }

  /* ===== 评论区模式 ===== */
  const adapter = CL.pickAdapter();
  if (!adapter) return;

  const state = {
    post: null,
    items: [],
    byId: new Map(),        // id -> {comment, anchorEl}
    verdicts: new Map(),
    screens: new Map(),
    queue: new Set(),       // 待分析的 id
    inflight: 0,
    analyzed: 0,
    skipped: 0,
    auto: true,
    paused: false,          // 预算超限或出错后暂停
    usd: 0,
  };

  const observed = new WeakSet();
  const BATCH = 20;
  const MAX_INFLIGHT = 2;

  const send = (msg) =>
    new Promise((resolve) => {
      chrome.runtime.sendMessage(msg, (r) => resolve(r || { error: String(chrome.runtime.lastError?.message || '扩展通信失败') }));
    });

  /* ---------- 视野检测：只分析你真正看到的评论 ---------- */
  const io = new IntersectionObserver(
    (entries) => {
      if (!state.auto || state.paused) return;
      let added = false;
      const visibleThreads = [];
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        visibleThreads.push(e.target);
        const id = e.target.dataset.clId;
        if (!id || state.verdicts.has(id) || state.queue.has(id)) continue;
        const s = state.screens.get(id);
        if (s?.trivial) continue;
        state.queue.add(id);
        added = true;
      }
      if (added) scheduleFlush();
      // 楼中楼不点开 B站根本不会发请求 —— 滚到哪条评论，顺手展开它的折叠回复，
      // 跟"只分析真正看到的评论"是同一个节奏，不会一次性把全页按钮点爆。
      if (visibleThreads.length && adapter.expandSubReplies) {
        adapter.expandSubReplies({ scopeEls: visibleThreads, maxClicks: 4 });
      }
    },
    { rootMargin: '200px 0px' } // 提前一屏开始分析，滚到时结果已经在了
  );

  let flushTimer = null;
  function scheduleFlush() {
    if (flushTimer) return;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      flush();
    }, 600);
  }

  async function flush() {
    if (state.paused || !state.queue.size || state.inflight >= MAX_INFLIGHT) return;

    // 按 Tier 0 优先级出队：高赞和长评论先分析
    const ids = [...state.queue]
      .sort((a, b) => (state.screens.get(b)?.priority || 0) - (state.screens.get(a)?.priority || 0))
      .slice(0, BATCH);
    ids.forEach((id) => state.queue.delete(id));

    const chunk = ids.map((id) => state.byId.get(id)).filter(Boolean);
    if (!chunk.length) return;

    state.inflight++;
    render();

    const res = await send({
      type: 'analyzeBatch',
      post: state.post,
      comments: chunk.map((it) => it.comment),
    });

    state.inflight--;

    if (res.error) {
      state.paused = true;
      chunk.forEach((it) => CL.ui.renderBadge(it.comment.id, { error: res.error }, it.comment));
      CL.ui.status(`已暂停：${res.error}`, true);
      return;
    }

    for (const v of res.results || []) {
      const it = state.byId.get(v.id);
      if (!it) continue;
      CL.sanitizeVerdict(v);
      state.verdicts.set(v.id, v);
      state.analyzed++;
      CL.ui.renderBadge(v.id, v, it.comment, state.post);
    }
    if (res.usd != null) state.usd = res.usd;
    render();
    if (state.queue.size) scheduleFlush();
  }

  function render() {
    if (!state.auto) {
      CL.ui.status(`实时已关。已载 ${state.byId.size} 条，已判 ${state.analyzed} 条`);
      return;
    }
    const pending = state.queue.size + state.inflight * BATCH;
    CL.ui.status(
      `${pending ? '分析中… ' : '实时监听中 '}已载 ${state.byId.size} 条，已判 ${state.analyzed} 条` +
        `${state.skipped ? ` · 本地跳过 ${state.skipped}` : ''}` +
        `${state.usd ? ` · 本月约 $${state.usd.toFixed(3)}` : ''}`
    );
  }

  /* ---------- 抽取 ---------- */
  function scan() {
    try {
      if (!state.post) state.post = adapter.extractPost();
      state.items = adapter.extractComments();
    } catch (e) {
      CL.ui.status(`抽取失败：${e.message}（站点可能已改版）`, true);
      return;
    }
    if (!state.items.length && !state.byId.size) {
      CL.ui.status('没抽到评论 —— 往下滚让评论加载，或站点已改版', true);
    }

    for (const it of state.items) {
      const id = it.comment.id;
      const prev = state.byId.get(id);
      state.byId.set(id, {
        ...it,
        // 网络兜底先拿到评论、DOM 后出现时，不要把真实锚点丢了
        anchorEl: it.anchorEl || prev?.anchorEl || null,
      });
      const cur = state.byId.get(id);

      if (!state.screens.has(id)) {
        const s = CL.rules.screen(it.comment);
        state.screens.set(id, s);
        if (s.trivial) state.skipped++;
      }

      if (!cur.anchorEl) continue;

      CL.ui.ensureBadge(id, cur.anchorEl);
      const v = state.verdicts.get(id);
      if (v) CL.ui.renderBadge(id, v, it.comment, state.post);

      if (!observed.has(cur.anchorEl)) {
        observed.add(cur.anchorEl);
        cur.anchorEl.dataset.clId = id;
        io.observe(cur.anchorEl);
      }
    }
    CL.ui.schedule();
    render();
  }

  /** 主贴分析：优先级最高，进页面先跑这一次。
   *  视频/帖子本身把框架带歪的话，评论判得再准也是在歪框架里打转。 */
  async function analyzePost() {
    if (state.postDone || state.paused) return;
    if (!state.post) state.post = adapter.extractPost();
    if (!state.post?.title) return;
    state.postDone = true;

    const res = await send({ type: 'analyzePost', post: state.post });
    if (res.error) {
      state.postDone = false;
      return;
    }
    state.postVerdict = res.verdict;
    if (res.usd != null) state.usd = res.usd;
    CL.ui.showPost(state.post, res.verdict);
    render();
  }

  /* ---------- 手动动作 ---------- */
  function toggleAuto() {
    state.auto = !state.auto;
    state.paused = false;
    CL.ui.setAutoLabel(state.auto);
    chrome.storage.local.set({ autoMode: state.auto });
    if (state.auto) {
      scan();
      scheduleFlush();
    }
    render();
  }

  /** 一次性分析本页全部已加载评论（不等你滚动） */
  /** 多轮展开楼中楼：点一批 → 等 B站把内容加载回来 → 可能又冒出新的"加载更多" → 再点一批。
   *  「分析整页」是你明确要求"彻底看一遍"的动作，所以这里不像实时模式那样保守限流。 */
  async function expandAllSubReplies(rounds = 4) {
    if (!adapter.expandSubReplies) return;
    for (let i = 0; i < rounds; i++) {
      const n = await adapter.expandSubReplies({ maxClicks: 15, delayMs: 300 });
      if (!n) break; // 没找到新按钮了，说明已经展开完
      CL.ui.status(`正在展开楼中楼…（第 ${i + 1} 轮，点了 ${n} 个）`);
      await new Promise((r) => setTimeout(r, 900)); // 给网络请求和渲染留出时间
      scan();
    }
  }

  async function analyzeAll() {
    scan();
    state.paused = false;
    analyzePost();
    await expandAllSubReplies();
    scan();
    for (const [id, s] of state.screens) {
      if (!s.trivial && !state.verdicts.has(id) && state.byId.has(id)) state.queue.add(id);
    }
    if (!state.queue.size) {
      CL.ui.status('本页没有需要分析的新评论。');
      return;
    }
    while (state.queue.size && !state.paused) {
      await flush();
      await new Promise((r) => setTimeout(r, 120));
    }
  }

  /** 用户点单条评论“解读”时，即使本地粗筛觉得它很短，也尊重这次显式请求。 */
  function analyzeOne(id) {
    scan();
    const it = state.byId.get(id);
    if (!it) return CL.ui.status('这条评论还没被抽到，先往下滚让它加载出来。', true);
    if (state.verdicts.has(id)) {
      CL.ui.showCard(state.verdicts.get(id), it.comment, innerWidth - 210, 120, state.post);
      return;
    }
    state.paused = false;
    state.queue.add(id);
    scheduleFlush();
    render();
  }

  /** 把这个人在本页的发言存下来，等你打开他主页时一并作为材料 */
  function rememberAuthor(author) {
    const texts = [...state.byId.values()]
      .filter((it) => it.comment.author.id === author.id)
      .map((it) => it.comment.text.slice(0, 200));
    if (!texts.length) return;
    const key = `seen:${adapter.id}:${author.id}`;
    chrome.storage.local.set({ [key]: { texts, url: location.href, at: Date.now() } });
  }

  /** 打开主页做深度分析 —— 主页上扩展会自动接管 */
  function deepProfile(author) {
    rememberAuthor(author);
    open(author.profileUrl, '_blank', 'noopener');
  }

  async function account(author) {
    rememberAuthor(author);
    CL.ui.status(`正在判定 @${author.name} …`);
    let profile;
    try {
      profile = await adapter.fetchAuthorProfile(author.id);
    } catch (e) {
      profile = { platform: adapter.id, authorId: author.id, raw: {}, forceCoverage: 'poor' };
    }

    const comments = [...state.byId.values()].map((it) => it.comment);
    const clusters = CL.rules.detectCoordination(comments).filter((c) => c.authorIds.includes(author.id));
    if (clusters.length) profile.coordination = clusters;

    const mine = comments.filter((c) => c.author.id === author.id);
    const flagged = mine.filter((c) => (state.verdicts.get(c.id)?.harms || []).some((h) => h.level >= 2));
    if (mine.length) {
      profile.harmHistory = {
        scannedOnThisPage: mine.length,
        flagged: flagged.length,
        kinds: [...new Set(flagged.flatMap((c) => state.verdicts.get(c.id).harms.map((h) => h.kind)))],
        samples: flagged.slice(0, 3).map((c) => c.text.slice(0, 80)),
      };
    }

    const res = await send({ type: 'analyzeAccount', profile });
    render();
    if (res.error) {
      CL.ui.panel(`<h4>账号判定失败</h4><div class="cl-muted">${res.error}</div>`);
      return;
    }
    const v = res.verdict;
    if (profile.forceCoverage) v.coverage = profile.forceCoverage;
    CL.recomputeConfidence(v);
    CL.ui.showAccount(author, v);
  }

  function panorama() {
    scan();
    const comments = [...state.byId.values()].map((it) => it.comment);
    const harmCounts = Object.fromEntries(CL.HARM_KEYS.map((k) => [k, 0]));
    for (const v of state.verdicts.values()) for (const h of v.harms || []) harmCounts[h.kind]++;

    const likes = comments.map((c) => c.likes || 0).sort((a, b) => a - b);
    const median = likes[Math.floor(likes.length / 2)] ?? 0;
    const buried = comments
      .filter((c) => {
        const v = state.verdicts.get(c.id);
        return v && v.score >= 70 && (c.likes || 0) <= median && !(v.harms || []).length;
      })
      .slice(0, 8)
      .map((c) => ({ score: state.verdicts.get(c.id).score, name: c.author.name, text: c.text.slice(0, 90) }));

    CL.ui.showPanorama({
      total: comments.length,
      analyzed: state.verdicts.size,
      noise: state.skipped,
      harmCounts,
      coordination: CL.rules.detectCoordination(comments),
      bursts: CL.rules.detectTimeBurst(comments),
      buried,
    });
  }

  function exportJson() {
    scan();
    const payload = {
      exportedAt: new Date().toISOString(),
      post: state.post,
      comments: [...state.byId.values()].map((it) => ({
        ...it.comment,
        verdict: state.verdicts.get(it.comment.id) || null,
        tier0: state.screens.get(it.comment.id) || null,
      })),
      coordination: CL.rules.detectCoordination([...state.byId.values()].map((it) => it.comment)),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `commentlens-${adapter.id}-${state.post?.id || 'page'}-${Date.now()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    CL.ui.status(`已导出 ${payload.comments.length} 条评论。`);
  }

  /** 控制台诊断：抽取出问题时跑这个，把输出发我 */
  CL.debug = () => {
    const roots = adapter.commentRoots?.() || [];
    const items = adapter.extractComments();
    const info = {
      adapter: adapter.id,
      评论容器数: roots.length,
      容器标签: roots.map((r) => r.tagName).join(','),
      抽到条数: items.length,
      前三条: items.slice(0, 3).map((i) => ({
        作者: i.comment.author.name,
        文本: i.comment.text.slice(0, 50),
        锚点标签: i.anchorEl?.tagName || '(网络捕获，暂无DOM锚点)',
      })),
      适配器内部: adapter.debugInfo?.() || {},
      主贴: { 标题: state.post?.title, coverage: state.post?.coverage, 简介长度: state.post?.body?.length },
      深度诊断: adapter.domProbe?.() || null,
    };
    console.log(JSON.stringify(info, null, 2));
    return info;
  };

  function feedback(comment, verdict) {
    send({ type: 'feedback', item: { url: location.href, comment, verdict, at: Date.now() } });
  }

  /* ---------- 启动 ---------- */
  CL.ui.init({
    toggleAuto,
    analyzeAll,
    panorama,
    export: exportJson,
    account,
    deepProfile,
    feedback,
    analyzeOne,
    reopenPost: () => CL.ui.reopenPost(),
  });

  chrome.storage.local.get(['autoMode', 'apiKey', 'fadeBad', 'baseUrl', 'provider'], (s) => {
    state.auto = s.autoMode !== false;
    CL.ui.fadeEnabled = s.fadeBad !== false;
    CL.ui.setAutoLabel(state.auto);
    const configured = s.provider === 'openai' ? !!s.baseUrl : !!s.apiKey;
    if (!configured) {
      CL.ui.status('还没配置模型 —— 右键扩展图标 → 选项', true);
      state.paused = true;
    }
    scan();
    // 主贴先跑：它决定了整个评论区在什么框架里争
    if (state.auto && configured) setTimeout(analyzePost, 1500);
  });

  // 懒加载/翻页时持续发现新评论
  let mo = null;
  const kick = (() => {
    let t = null;
    return () => {
      clearTimeout(t);
      t = setTimeout(scan, 500);
    };
  })();
  mo = new MutationObserver(kick);
  mo.observe(document.body, { childList: true, subtree: true });
  addEventListener('cl:biliReply', kick);
  setInterval(scan, 3000);
})(globalThis);
