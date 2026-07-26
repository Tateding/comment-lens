/* UI 层：角标覆盖层、详情卡、账号面板、评论区全景侧栏。
 * 角标用单一覆盖层 + 绝对定位，不往站点 DOM 里插节点，避免破坏原页面布局。
 */
(function (g) {
  const CL = (g.CL = g.CL || {});
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const ui = (CL.ui = {
    root: null,
    layer: null,
    statusEl: null,
    badges: new Map(), // id -> {el, anchorEl, verdict}
    visible: true,

    init(handlers) {
      this.handlers = handlers;
      const root = (this.root = document.createElement('div'));
      root.id = 'cl-root';
      // 平时只是右下角一颗小药丸，鼠标移上去才展开按钮 —— 不打扰刷视频
      root.innerHTML = `
        <div class="cl-layer"></div>
        <div class="cl-bar">
          <div class="cl-tools">
            <button data-act="reopenPost">主贴判定</button>
            <button data-act="analyzeAll">分析整页</button>
            <button data-act="panorama">全景</button>
            <button data-act="export">导出</button>
          </div>
          <button class="cl-toggle" data-act="toggleAuto">● 实时</button>
          <div class="cl-status"></div>
        </div>`;
      document.documentElement.appendChild(root);
      this.layer = root.querySelector('.cl-layer');
      this.statusEl = root.querySelector('.cl-status');
      this.toggleEl = root.querySelector('.cl-toggle');

      root.querySelector('.cl-bar').addEventListener('click', (e) => {
        const act = e.target.dataset?.act;
        if (act && this.handlers[act]) this.handlers[act]();
      });

      addEventListener('scroll', () => this.schedule(), { passive: true });
      addEventListener('resize', () => this.schedule(), { passive: true });
      addEventListener('keydown', (e) => {
        if (e.altKey && (e.key === 'l' || e.key === 'L')) this.toggle();
      });
      setInterval(() => this.schedule(), 800); // 虚拟列表/懒加载兜底
    },

    /** 主页模式：换掉按钮组，隐藏实时开关（主页只手动分析） */
    profileMode() {
      this.root.querySelector('.cl-tools').innerHTML = `<button data-act="reload">重新加载</button>`;
      const t = this.toggleEl;
      t.textContent = '分析这个人';
      t.classList.add('on');
      t.dataset.act = 'analyzeProfile';
      t.title = '基于这个主页上已加载的公开内容做分析';
    },

    toggle() {
      this.visible = !this.visible;
      this.root.style.display = this.visible ? '' : 'none';
    },

    status(text, isError) {
      this.statusEl.textContent = text || '';
      this.statusEl.classList.toggle('err', !!isError);
      this.statusEl.style.display = text ? '' : 'none';
    },

    setAutoLabel(on) {
      if (!this.toggleEl) return;
      this.toggleEl.textContent = on ? '● 实时' : '○ 已暂停';
      this.toggleEl.classList.toggle('on', !!on);
      this.toggleEl.title = on ? '正在自动分析滚进视野的评论，点击暂停' : '已暂停，点击恢复实时分析';
    },

    /** 让低价值/有害评论在页面上自动变淡，眼睛会自然跳过去。这是「刷起来不累」的关键。
     *
     * 不用 CSS class + 样式表规则：实测过，B站评论是层层嵌套的 Web Component，
     * 某一层内部会有自己的样式来源（adoptedStyleSheets 等），跟外部样式表的优先级
     * 关系不总是可预期的——同一条 `opacity: .32 !important` 的 class 规则，
     * 在页面上有时会被吃掉，computedStyle 测出来 opacity 还是 1。
     * 内联样式 + !important 是浏览器里能拿到的最高优先级，直接用 JS 设，不赌层叠顺序。 */
    fadeEnabled: true,
    fadedAnchors: new WeakMap(), // anchorEl -> {opacity, filter}，hover 恢复时要知道退回到哪个值
    markAnchor(anchorEl, verdict) {
      if (!anchorEl) return;
      const clear = () => {
        anchorEl.style.removeProperty('opacity');
        anchorEl.style.removeProperty('filter');
        this.fadedAnchors.delete(anchorEl);
      };
      if (!this.fadeEnabled || verdict?.error) return clear();

      const worst = Math.max(0, ...(verdict.harms || []).map((h) => h.level));
      let target = null;
      if (worst >= 2) target = { opacity: '0.32', filter: 'grayscale(0.65)' };
      else if (verdict.advice === 'skip') target = { opacity: '0.42', filter: '' };
      if (!target) return clear();

      this.fadedAnchors.set(anchorEl, target);
      anchorEl.style.setProperty('opacity', target.opacity, 'important');
      if (target.filter) anchorEl.style.setProperty('filter', target.filter, 'important');
      else anchorEl.style.removeProperty('filter');

      // CSS class 的 :hover 规则在这些 Web Component 上不总是生效（同一个层叠优先级坑），
      // 淡化用的是内联样式，鼠标悬停恢复也只能靠 JS 事件，不能靠 CSS 伪类。
      if (!anchorEl.dataset.clHoverBound) {
        anchorEl.dataset.clHoverBound = '1';
        anchorEl.addEventListener('mouseenter', () => {
          anchorEl.style.setProperty('opacity', '1', 'important');
          anchorEl.style.removeProperty('filter');
        });
        anchorEl.addEventListener('mouseleave', () => {
          const t = this.fadedAnchors.get(anchorEl);
          if (!t) return; // 已经不再淡化了（比如重新判过分）
          anchorEl.style.setProperty('opacity', t.opacity, 'important');
          if (t.filter) anchorEl.style.setProperty('filter', t.filter, 'important');
        });
      }
    },

    schedule() {
      if (this._raf) return;
      this._raf = requestAnimationFrame(() => {
        this._raf = null;
        this.reposition();
      });
    },

    reposition() {
      const vh = innerHeight;
      for (const [, b] of this.badges) {
        const r = b.anchorEl.getBoundingClientRect();
        const off = r.bottom < -80 || r.top > vh + 80 || r.width === 0;
        b.el.style.display = off ? 'none' : '';
        if (!off) {
          b.el.style.left = `${Math.max(2, Math.min(innerWidth - 120, r.right - 8 - b.el.offsetWidth))}px`;
          b.el.style.top = `${r.top + 2}px`;
        }
      }
    },

    ensureBadge(id, anchorEl) {
      let b = this.badges.get(id);
      if (b) {
        b.anchorEl = anchorEl;
        return b;
      }
      const el = document.createElement('div');
      el.className = 'cl-badge s-pending';
      el.innerHTML = `<span class="cl-score">·</span><button class="cl-mini" title="结合主贴分析这条评论">解读</button>`;
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const cur = this.badges.get(id);
        if (cur?.verdict) this.showCard(cur.verdict, cur.comment, e.clientX, e.clientY, cur.post);
        else this.handlers.analyzeOne?.(id);
      });
      this.layer.appendChild(el);
      b = { el, anchorEl, verdict: null, post: null };
      this.badges.set(id, b);
      return b;
    },

    scoreColor(s) {
      return s >= 65 ? 'var(--cl-good)' : s >= 40 ? 'var(--cl-mid)' : 'var(--cl-bad)';
    },

    renderBadge(id, verdict, comment, post) {
      const b = this.badges.get(id);
      if (!b) return;
      b.verdict = verdict;
      b.comment = comment;
      b.post = post || b.post;
      const el = b.el;
      el.className = 'cl-badge';

      if (verdict.error) {
        el.classList.add('s-err');
        el.textContent = '!';
        el.title = verdict.error;
        return;
      }
      const worst = (verdict.harms || []).slice().sort((a, c) => c.level - a.level)[0];
      el.style.background = worst ? CL.HARMS[worst.kind].color : this.scoreColor(verdict.score);
      const label = worst
        ? `${verdict.score}<span class="cl-harm-tag">${esc(CL.HARMS[worst.kind].label)} L${worst.level}</span>`
        : `${verdict.score}`;
      el.innerHTML = `${label}<button class="cl-mini" title="展开几句话分析">解读</button>`;
      el.title = verdict.takeaway || '';
      this.markAnchor(b.anchorEl, verdict);
      this.schedule();
    },

    closeCard() {
      this.root.querySelector('.cl-card')?.remove();
    },

    showCard(v, comment, x, y, post) {
      this.closeCard();
      const card = document.createElement('div');
      card.className = 'cl-card';

      const dim = (k, label) => {
        const d = v.dimensions?.[k];
        if (!d) return '';
        return `<div class="cl-dim" title="${esc(d.reason)}">
          <span class="k">${label}</span>
          <span class="bar"><i style="width:${Math.max(0, Math.min(100, d.value))}%"></i></span>
          <span class="v">${d.value}</span></div>`;
      };

      const harms = (v.harms || [])
        .map(
          (h) => `<div class="cl-harm" style="border-left-color:${CL.HARMS[h.kind].color};background:${CL.HARMS[h.kind].color}14">
            <div class="hd" style="color:${CL.HARMS[h.kind].color}">${esc(CL.HARMS[h.kind].label)} · ${CL.LEVEL_LABEL[h.level]} · ${esc(h.confidence)}${h.subtype ? ' · ' + esc(h.subtype) : ''}</div>
            <div>${esc(h.rationale)}</div>
            <div class="ev">证据：${(h.evidence || []).map((e) => `<q>${esc(e)}</q>`).join('　')}</div>
          </div>`
        )
        .join('');

      const claims = (v.claims || [])
        .filter((c) => c.concern !== 'none')
        .map((c) => `<div class="cl-quote">📌 <b>${esc(c.text)}</b><br>${esc(c.note)}（存疑：${esc(c.concern)}）</div>`)
        .join('');

      card.innerHTML = `
        <button class="cl-close">×</button>
        <h4 style="color:${this.scoreColor(v.score)}">${v.score} 分 · ${esc({ read: '值得读', skip: '可跳过', caution: '需存疑', harmful: '有害' }[v.advice] || v.advice)}</h4>
        <div class="cl-quote"><b>原评论：</b>${esc(comment.text).slice(0, 220)}</div>
        ${post?.title ? `<div class="cl-muted" style="margin:6px 0">结合主贴：${esc(post.title).slice(0, 90)}</div>` : ''}
        <div class="cl-explain"><b>几句话解读</b><br>${esc(v.takeaway)}</div>
        ${harms || ''}
        <div style="margin-top:10px">
          ${dim('informativeness', '信息增量')}${dim('reasoning', '论证质量')}${dim('verifiability', '可核查性')}${dim('emotion', '情绪强度')}
        </div>
        <div class="cl-muted" style="margin-top:8px">立场：${esc(v.stance?.direction)} · 强度 ${v.stance?.intensity ?? '-'} —— ${esc(v.stance?.summary)}
          <br><span style="opacity:.75">立场不计入评分，强立场也可以论证优秀。</span></div>
        ${claims}
        <div class="cl-actions">
          <button data-a="deep" title="打开主页，在那边读他的动态和投稿做深度分析">🔍 分析这个人的主页</button>
          <button data-a="profile" title="只用本页已有的证据快速判一下">本页快速判定</button>
          <button data-a="wrong">判错了</button>
        </div>`;

      document.getElementById('cl-root').appendChild(card);
      const w = 380;
      card.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, x - w / 2))}px`;
      card.style.top = `${Math.min(innerHeight - 120, Math.max(8, y + 14))}px`;

      card.querySelector('.cl-close').onclick = () => this.closeCard();
      card.querySelector('[data-a="deep"]').onclick = () => this.handlers.deepProfile(comment.author);
      card.querySelector('[data-a="profile"]').onclick = () => this.handlers.account(comment.author);
      card.querySelector('[data-a="wrong"]').onclick = () => {
        this.handlers.feedback(comment, v);
        card.querySelector('[data-a="wrong"]').textContent = '已记录，谢谢';
      };
    },

    /** 主贴判定卡：优先级最高，进页面就显示在右上角 */
    showPost(post, v) {
      this.root.querySelector('.cl-post')?.remove();
      const card = document.createElement('div');
      card.className = 'cl-card cl-post';

      const covLabel = {
        'title-only': '⚠ 只读到标题',
        'title-desc': '⚠ 只读到标题+简介，没有视频/图片内容',
        'full-text': '✓ 已读完整正文',
      }[v.coverage] || v.coverage;

      const harms = (v.harms || [])
        .map(
          (h) => `<div class="cl-harm" style="border-left-color:${CL.HARMS[h.kind].color};background:${CL.HARMS[h.kind].color}14">
            <div class="hd" style="color:${CL.HARMS[h.kind].color}">${esc(CL.HARMS[h.kind].label)} · ${CL.LEVEL_LABEL[h.level]}${h.subtype ? ' · ' + esc(h.subtype) : ''}</div>
            <div>${esc(h.rationale)}</div>
            <div class="ev">证据：${(h.evidence || []).map((e) => `<q>${esc(e)}</q>`).join('　')}</div>
          </div>`
        )
        .join('');

      const list = (arr, cls) => (arr || []).map((x) => `<li class="${cls}">${esc(x)}</li>`).join('');

      card.innerHTML = `
        <button class="cl-close">×</button>
        <h4>本页主贴 · <span style="color:${this.scoreColor(v.score)}">${v.score} 分</span></h4>
        <div class="cl-cov">${esc(covLabel)}</div>
        <div style="margin:8px 0"><b>它真正要你接受的结论：</b><br>${esc(v.thesis)}</div>
        ${harms}
        ${v.missing?.length ? `<div class="cl-sec"><b>作者没告诉你的</b><ul>${list(v.missing, 'miss')}</ul></div>` : ''}
        ${v.questions?.length ? `<div class="cl-sec"><b>看完该去查证的</b><ul>${list(v.questions, 'q')}</ul></div>` : ''}
        <div class="cl-note">${esc(v.takeaway)}</div>`;

      this.root.appendChild(card);
      card.querySelector('.cl-close').onclick = () => card.remove();
      this.lastPostVerdict = { post, v };
      return card;
    },

    reopenPost() {
      if (this.lastPostVerdict) this.showPost(this.lastPostVerdict.post, this.lastPostVerdict.v);
      else this.status('主贴还没分析完');
    },

    /** 主页深度报告：在个人主页上直接展开 */
    showProfileReport(p, v) {
      const HUMAN = {
        'likely-human': { t: '倾向真人', c: '#2e9e5b', icon: '🧑' },
        uncertain: { t: '判断不了', c: '#8a8a8a', icon: '❔' },
        'likely-automated': { t: '倾向批量运营/非自然账号', c: '#cf4b3c', icon: '🤖' },
      }[v.humanness] || { t: v.humanness, c: '#8a8a8a', icon: '❔' };

      const hard = (v.signals || []).filter((s) => !s.soft);
      const soft = (v.signals || []).filter((s) => s.soft);
      const sig = (s) => `<div class="cl-row"><span><b>${esc(s.dimension)}</b> · ${esc(s.kind)}<br><span class="cl-muted">${esc(s.evidence)}</span></span></div>`;
      const isNormal = v.accountType === 'normal';

      return this.panel(`
        <h4>主页分析 · ${esc(p.name || p.authorId)}</h4>

        <div style="margin:10px 0;padding:12px;border-radius:10px;background:${HUMAN.c}1f;border-left:4px solid ${HUMAN.c}">
          <div style="font-size:16px;font-weight:700;color:${HUMAN.c}">${HUMAN.icon} ${esc(HUMAN.t)}</div>
          <div style="margin-top:4px">${esc(v.humannessReason)}</div>
        </div>

        <div style="font-size:14px;margin:10px 0"><b>${esc(v.persona)}</b></div>
        <div>${esc(v.summary)}</div>

        <h4 style="margin-top:14px">鲜明特征</h4>
        <ul style="margin:4px 0;padding-left:18px">${(v.traits || []).map((t) => `<li style="margin:4px 0">${esc(t)}</li>`).join('')}</ul>

        <div class="cl-row"><span class="cl-muted">活跃模式</span><span style="text-align:right;flex:1">${esc(v.activityPattern)}</span></div>
        <div class="cl-row"><span class="cl-muted">话题集中度</span><span style="text-align:right;flex:1">${esc(v.topicFocus)}</span></div>

        <div style="margin:12px 0;padding:10px;border-radius:8px;background:${isNormal ? 'rgba(46,158,91,.12)' : 'rgba(207,75,60,.12)'}">
          <b>账号类型：${esc(CL.ACCOUNT_TYPES[v.accountType] || v.accountType)}</b>
          <span class="cl-muted"> · 置信度 ${esc({ low: '低', medium: '中', high: '高' }[v.confidence])}</span>
          <div class="cl-muted" style="margin-top:3px">${esc(v.confidenceNote || '')}</div>
        </div>

        ${hard.length ? `<h4>硬证据（${hard.length}）</h4>${hard.map(sig).join('')}` : ''}
        ${soft.length ? `<h4 style="margin-top:10px">软信号（${soft.length}，单独不成立）</h4><div style="opacity:.7">${soft.map(sig).join('')}</div>` : ''}

        <div class="cl-note">
          材料来源：这个主页上你自己也能看到的公开内容（简介、统计、最近 ${(p.dynamics || []).length} 条动态、${(p.videos || []).length} 条投稿）。
          本工具不调用需要签名的接口，所以<b>主页上没加载出来的内容我也看不到</b> —— 往下滚加载更多动态后重新分析会更准。
          ${v.coverage === 'poor' ? '<br><b>当前材料太少，结论仅供参考。</b>' : ''}
        </div>
      `);
    },

    closePanel() {
      this.root.querySelector('.cl-panel')?.remove();
    },

    panel(html) {
      this.closePanel();
      const p = document.createElement('div');
      p.className = 'cl-panel';
      p.innerHTML = `<button class="cl-close">×</button>${html}`;
      this.root.appendChild(p);
      p.querySelector('.cl-close').onclick = () => this.closePanel();
      return p;
    },

    /** 账号判定面板 */
    showAccount(author, verdict) {
      const conf = { low: '低', medium: '中', high: '高' }[verdict.confidence] || verdict.confidence;
      const hard = (verdict.signals || []).filter((s) => !s.soft);
      const soft = (verdict.signals || []).filter((s) => s.soft);
      const sig = (s) =>
        `<div class="cl-row"><span><b>${esc(s.dimension)}</b> · ${esc(s.kind)}<br><span class="cl-muted">${esc(s.evidence)}</span></span></div>`;

      const isNormal = verdict.type === 'normal';
      const p = this.panel(`
        <h4>账号判定</h4>
        <div class="cl-muted">${esc(author.name)}　<a href="${esc(author.profileUrl)}" target="_blank" rel="noopener">打开主页 ↗</a></div>
        <div style="margin:12px 0;padding:12px;border-radius:10px;background:${isNormal ? 'rgba(46,158,91,.12)' : 'rgba(207,75,60,.12)'}">
          <div style="font-size:16px;font-weight:700">${esc(CL.ACCOUNT_TYPES[verdict.type] || verdict.type)}</div>
          <div class="cl-muted">置信度 ${esc(conf)}　·　数据完整度 ${esc({ poor: '很低', partial: '一般', good: '充足' }[verdict.coverage])}</div>
          <div style="margin-top:6px">${esc(verdict.summary)}</div>
        </div>
        <div class="cl-muted" style="margin-bottom:6px">${esc(verdict.confidenceNote || '')}</div>
        ${hard.length ? `<h4>硬证据（${hard.length}）</h4>${hard.map(sig).join('')}` : '<div class="cl-muted">无硬证据。</div>'}
        ${soft.length ? `<h4 style="margin-top:12px">软信号（${soft.length}，单独不成立）</h4><div style="opacity:.7">${soft.map(sig).join('')}</div>` : ''}
        <div class="cl-note">置信度由本地阈值表复核，不由模型自报。high 需要 ≥4 条硬证据且至少一条来自协同共现或跨帖文本近似；只有软信号永远到不了 high。${verdict.coverage === 'poor' ? '<br><b>该平台可获取信息有限，判断可靠性低。</b>' : ''}</div>
      `);
      return p;
    },

    /** 评论区全景 */
    showPanorama(data) {
      const { total, analyzed, harmCounts, coordination, bursts, buried, noise } = data;
      const harmRows = Object.entries(harmCounts)
        .filter(([, n]) => n > 0)
        .sort((a, b) => b[1] - a[1])
        .map(
          ([k, n]) =>
            `<div class="cl-row"><span><span style="color:${CL.HARMS[k].color}">■</span> ${esc(CL.HARMS[k].label)}</span><b>${n}</b></div>`
        )
        .join('') || '<div class="cl-muted">本页未发现有害内容。</div>';

      const coordRows = coordination.length
        ? coordination
            .map(
              (c) => `<div class="cl-quote"><b>${c.authorIds.length} 个账号</b>发布了高度相似的内容（${c.size} 条）<br>
                ${c.authorNames.slice(0, 5).map(esc).join('、')}<br>
                ${c.samples.map((s) => `<div style="opacity:.8">「${esc(s.text)}」</div>`).join('')}</div>`
            )
            .join('')
        : '<div class="cl-muted">未发现跨账号文本雷同。</div>';

      this.panel(`
        <h4>评论区全景</h4>
        <div class="cl-muted">本页 ${total} 条，已分析 ${analyzed} 条${noise ? `，本地粗筛跳过 ${noise} 条低信息量内容` : ''}。</div>
        <h4 style="margin-top:14px">有害内容分布</h4>${harmRows}
        <h4 style="margin-top:14px">疑似协同账号</h4>${coordRows}
        ${bursts.length ? `<h4 style="margin-top:14px">时间聚簇</h4><div class="cl-muted">检测到 ${bursts.length} 处短时间内多账号集中发言。</div>` : ''}
        <h4 style="margin-top:14px">被埋没的好评论（高质量·低赞）</h4>
        ${buried.length ? buried.map((b) => `<div class="cl-quote"><b>${b.score}分</b> ${esc(b.name)}：${esc(b.text)}</div>`).join('') : '<div class="cl-muted">无。</div>'}
        <div class="cl-note">协同判定基于本页文本相似度与发布时间，是统计信号；点单个账号可做完整判定。</div>
      `);
    },
  });
})(globalThis);
