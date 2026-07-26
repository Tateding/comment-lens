/* B站适配器。
 * 现在走两条路：
 * 1) DOM / Shadow DOM：用于把角标和“解读”按钮挂到真实评论旁边；
 * 2) 页面网络响应：捕获 B站自己加载到的 reply JSON，用来补全文本、ID、点赞、IP 等字段。
 *
 * 这样即使 B站改了 Web Component 标签名，也不会出现“评论完全没有加载痕迹”的黑洞体验。
 */
(function (g) {
  const CL = g.CL;
  const D = CL.dom;

  const SEL = {
    renderer:
      'bili-comment-thread-renderer, bili-comment-renderer, bili-comment-reply-renderer, ' +
      '.reply-item, .sub-reply-item, .root-reply-container, .sub-reply-container, ' +
      '.comment-item, [data-rpid], [data-reply-id]',
    title: 'h1.video-title, h1[title], .video-title',
    upLink: 'a.up-name[href*="space.bilibili.com"], .up-info-container a[href*="space.bilibili.com"]',
    desc: '.desc-info-text, .basic-desc-info, #v_desc',
    authorLink: 'a[href*="space.bilibili.com"]',
    commentRoot:
      'bili-comments, #comment, #commentapp, .comment-container, .bb-comment, .reply-wrap, .reply-warp, ' +
      '[class*="Comment"], [class*="comment"], [class*="reply-list"], [class*="replyList"]',
    text:
      'bili-rich-text, .reply-content, .root-reply-content, .sub-reply-content, .reply-text, ' +
      '[class*="reply-content"], [class*="comment-content"], [class*="content"]',
    exclude:
      '.right-container, .recommend-list-container, #reco_list, .video-page-card-small, ' +
      '.up-info-container, #v_upinfo, .video-sections-container, .danmaku-wrap, .bpx-player-container, ' +
      '.header, .bili-header, .nav-search-box, .login-panel-popover',
  };

  const HAS_TIME = /(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}-\d{1,2}\s|\d+\s*(分钟|小时|天|月|年)前|刚刚|昨天|今天)/;
  const SOURCE = 'CommentLens:BiliHook';
  const midOf = (href) => (String(href).match(/space\.bilibili\.com\/(\d+)/) || [])[1];
  const norm = (s) => String(s || '').replace(/\s+/g, '').replace(/[\u200b-\u200f]/g, '');
  const cleanMessage = (s) =>
    String(s || '')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/\s+/g, ' ')
      .trim();

  const state = {
    apiComments: new Map(),
    bridgeInstalled: false,
    expandedThreads: new WeakSet(), // 记住点过的"展开"按钮，避免重复点击刷屏
  };

  // 楼中楼折叠按钮的文案，比 class 名稳定得多 —— B站几年没变过这几句话。
  // 展开后的“加载更多”按钮复用同一文案，所以同一个按钮可能需要点不止一次。
  const EXPAND_TEXT = /^(共\s*\d+\s*条回复|展开\s*\d*\s*条回复|查看\s*\d+\s*条回复|更多\s*\d*\s*条回复|加载更多回复)/;

  function rawReplies(payload) {
    const data = payload?.data || payload?.result || payload || {};
    const out = [];
    const push = (x) => {
      if (Array.isArray(x)) out.push(...x.filter(Boolean));
      else if (x) out.push(x);
    };

    push(data.replies);
    push(data.top_replies);
    push(data.top?.replies);
    push(data.top?.upper);
    push(data.upper?.top);
    push(data.upper?.top_replies);
    push(data.cursor?.top_replies);
    return out;
  }

  function toComment(r, parentId) {
    const id = String(r.rpid_str || r.rpid || r.id || '');
    const authorId = String(r.mid || r.member?.mid || r.author?.mid || '');
    const text = cleanMessage(r.content?.message || r.content?.text || r.message || r.text || '');
    if (!id || !authorId || !text) return null;

    const loc =
      r.reply_control?.location ||
      r.reply_control?.ip_location ||
      r.content?.ip_location ||
      r.ip_location ||
      '';

    return {
      platform: 'bilibili',
      id: `rpid:${id}`,
      author: {
        id: authorId,
        name: cleanMessage(r.member?.uname || r.author?.name || r.uname || ''),
        profileUrl: `https://space.bilibili.com/${authorId}`,
      },
      text,
      likes: Number(r.like || r.likes || 0),
      ipLocation: D.ipLocation(loc) || cleanMessage(loc).replace(/^IP\s*属地[:：]?/, '') || undefined,
      isPinned: !!(r.reply_control?.is_up_top || r.up_action?.like || r.is_top),
      isAuthorReply: !!r.is_up,
      publishedAt: r.ctime ? Number(r.ctime) * 1000 : undefined,
      parentId: parentId || undefined,
    };
  }

  function ingestReplyPayload(payload) {
    const stack = rawReplies(payload).map((r) => ({ r, parentId: '' }));
    let added = 0;
    while (stack.length) {
      const { r, parentId } = stack.pop();
      const c = toComment(r, parentId);
      if (c && !state.apiComments.has(c.id)) {
        state.apiComments.set(c.id, c);
        added++;
      }
      const childParent = c?.id || parentId || String(r.rpid_str || r.rpid || '');
      for (const child of r.replies || r.children || []) stack.push({ r: child, parentId: childParent });
    }
    if (added) dispatchEvent(new CustomEvent('cl:biliReply', { detail: { added, total: state.apiComments.size } }));
  }

  const MARK = 'data-cl-payload';

  /** 扫一遍 MAIN 世界兜底挂在 DOM 上的 payload 节点。
   *  这是补 postMessage「即发即弃、没有重放」这个洞的 —— MAIN 世界从
   *  document_start 就开始拦截，隔离世界这边不管什么时候起来，
   *  先把已经躺在 DOM 里的都收一遍，再接上实时通道。 */
  function drainDomBuffer() {
    const nodes = document.querySelectorAll(`[${MARK}]`);
    for (const el of nodes) {
      try {
        ingestReplyPayload(JSON.parse(el.textContent));
      } catch (_) {
        /* 单条解析失败不影响其余 */
      }
      el.remove();
    }
  }

  function installNetworkBridge() {
    if (state.bridgeInstalled) return;
    state.bridgeInstalled = true;
    drainDomBuffer();
    addEventListener('message', (e) => {
      if (e.source !== window || e.data?.source !== SOURCE || e.data?.type !== 'reply') return;
      ingestReplyPayload(e.data.payload);
    });
    // 双保险：万一某次 postMessage 因为时序问题还是被漏接，MutationObserver 兜住。
    // 挂载节点固定在 <html> 的直接子节点上，所以不用 subtree —— 避免在评论区这种
    // DOM 频繁变动的页面上产生额外开销。
    new MutationObserver(() => drainDomBuffer()).observe(document.documentElement, { childList: true });
  }

  // 关键：不要等到 extractPost()/commentRoots() 第一次被调用才装桥 ——
  // 那可能已经在 content script 的异步链路（scan 的 setTimeout）之后了。
  // 这里在模块加载的同一时刻就同步装上，把「MAIN 世界拦截」和「隔离世界接收」之间的窗口期压到最短。
  installNetworkBridge();

  function meaningfulRoot(el) {
    if (!el || el === document.body || el === document.documentElement) return false;
    if (el.matches?.(SEL.exclude)) return false;
    const idClass = `${el.tagName || ''} ${el.id || ''} ${el.className || ''}`.toLowerCase();
    if (!/(comment|reply|bili-comment)/.test(idClass)) return false;
    return D.deepQueryAll(el, SEL.authorLink).some((a) => midOf(a.href));
  }

  CL.adapters.bilibili = {
    id: 'bilibili',
    label: 'B站',

    match(url) {
      return /(^|\.)bilibili\.com$/.test(url.hostname) && /\/(video|list)\//.test(url.pathname);
    },

    profileUrl(authorId) {
      return `https://space.bilibili.com/${authorId}`;
    },

    extractPost() {
      installNetworkBridge();
      const titleEl = document.querySelector(SEL.title);
      const upEl = document.querySelector(SEL.upLink);
      const mid = upEl ? midOf(upEl.href) : '';
      return {
        platform: 'bilibili',
        id: (location.pathname.match(/\/(BV[\w]+|av\d+)/) || [])[1] || location.pathname,
        url: location.href,
        title: (titleEl?.getAttribute('title') || titleEl?.textContent || document.title || '').trim(),
        body: (document.querySelector(SEL.desc)?.textContent || '').trim().slice(0, 2000),
        tags: [...document.querySelectorAll('.tag-panel .tag, .video-tag-container .tag-link')]
          .map((t) => t.textContent.trim())
          .slice(0, 12),
        coverage: 'title-desc',
        author: mid
          ? { id: mid, name: (upEl.textContent || '').trim(), profileUrl: this.profileUrl(mid) }
          : { id: '', name: '', profileUrl: '' },
      };
    },

    commentRoots() {
      installNetworkBridge();
      const roots = D.deepQueryAll(document, SEL.commentRoot).filter((r) => meaningfulRoot(r));
      if (roots.length) return roots;

      // B站偶尔只暴露一层语义很弱的容器；从作者链接往上找一个“像评论区”的外壳。
      const found = new Set();
      for (const a of D.deepQueryAll(document, SEL.authorLink)) {
        if (!midOf(a.href) || this.isExcluded(a)) continue;
        for (let n = a.parentElement || a.parentNode?.host, depth = 0; n && depth < 10; depth++, n = n.parentElement || n.parentNode?.host) {
          if (meaningfulRoot(n)) {
            found.add(n);
            break;
          }
        }
      }
      return [...found];
    },

    isExcluded(el) {
      for (let n = el; n; n = n.parentElement || n.parentNode?.host) {
        if (n.matches?.(SEL.exclude)) return true;
      }
      return false;
    },

    discoverByStructure() {
      const roots = this.commentRoots();
      const searchRoots = roots.length ? roots : [document];
      const links = [];

      for (const root of searchRoots) {
        for (const a of D.deepQueryAll(root, SEL.authorLink)) {
          if (midOf(a.href) && !this.isExcluded(a)) links.push(a);
        }
      }

      const up = (el) => el.parentElement || el.parentNode?.host || null;
      const found = new Set();
      for (const link of links) {
        let node = link;
        let best = null;
        for (let depth = 0; depth < 12; depth++) {
          const parent = up(node);
          if (!parent || parent === document.body || parent === document.documentElement) break;
          if (roots.includes(parent)) break;
          if (D.deepQueryAll(parent, SEL.authorLink).filter((a) => midOf(a.href)).length > 1) break;

          node = parent;
          const t = D.deepText(node);
          const idClass = `${node.tagName || ''} ${node.className || ''}`.toLowerCase();
          const looksLikeComment = /(comment|reply|bili-)/.test(idClass);
          if (t.length >= 2 && t.length < 4000 && (HAS_TIME.test(t) || looksLikeComment)) best = node;
        }
        if (best) found.add(best);
      }
      return [...found];
    },

    matchApiComment(authorId, fullText) {
      const hay = norm(fullText);
      if (!hay) return null;
      let fallback = null;
      for (const c of state.apiComments.values()) {
        if (c.author.id !== authorId) continue;
        const needle = norm(c.text);
        if (!needle) continue;
        if (hay.includes(needle.slice(0, Math.min(needle.length, 24)))) return c;
        if (!fallback && hay.includes(needle.slice(0, Math.min(needle.length, 10)))) fallback = c;
      }
      return fallback;
    },

    domText(node, authorName, full) {
      const textEl = D.deepQuery(node, SEL.text);
      let text = cleanMessage(textEl ? D.deepText(textEl) : full);
      if (authorName && text.startsWith(authorName)) text = text.slice(authorName.length);
      return text
        .replace(/IP\s*属地[:：]?\s*[一-龥]{2,10}/g, '')
        .replace(/\d{4}-\d{1,2}-\d{1,2}|\d{1,2}-\d{1,2}|\d+\s*(分钟|小时|天|月|年)前|刚刚|昨天|今天/g, '')
        .replace(/回复|举报|点赞|删除|置顶|笔记|UP主觉得很赞|展开|收起/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    },

    extractComments() {
      installNetworkBridge();
      const roots = this.commentRoots();
      let nodes = roots.flatMap((r) => D.deepQueryAll(r, SEL.renderer)).filter((n) => !this.isExcluded(n));
      if (!nodes.length) nodes = this.discoverByStructure();

      const out = [];
      const seen = new Set();
      const usedApi = new Set();

      for (const node of nodes) {
        if (this.isExcluded(node)) continue;

        // <bili-comment-thread-renderer> 自己的 shadow 里同时混着"楼主评论"和
        // "楼中楼回复"——楼主评论单独在 id="comment" 这个子节点里。只取这一块，
        // 不然抓到的文本会把回复也一起拼进来（实测过：不收窄的话一条能混进 9000+ 字）。
        const scope = node.shadowRoot?.querySelector?.('#comment') || node;

        const link = D.deepQuery(scope, SEL.authorLink);
        if (!link) continue;
        const authorId = midOf(link.href);
        if (!authorId) continue;

        // 作者链接本身只包头像、没有文字（真实用户名在同级的 bili-comment-user-info
        // 组件里）——直接对 link 取文本永远是空字符串。
        const userInfo = D.deepQuery(scope, 'bili-comment-user-info');
        const authorName = cleanMessage(userInfo ? D.deepText(userInfo) : D.deepText(link));

        const richText = D.deepQuery(scope, 'bili-rich-text');
        const full = D.deepText(scope);
        const api = this.matchApiComment(authorId, full);
        let text = api?.text || (richText ? cleanMessage(D.deepText(richText)) : this.domText(scope, authorName, full));
        if (!text || text === authorName) text = this.domText(scope, authorName, full);
        if (text.length < 1 || text.length > 4000) continue;

        const id =
          api?.id ||
          node.getAttribute?.('data-rpid') ||
          node.getAttribute?.('data-reply-id') ||
          node.getAttribute?.('data-id') ||
          `${authorId}:${CL.hash(text.slice(0, 120))}`;
        if (seen.has(id)) continue;
        seen.add(id);
        if (api) usedApi.add(api.id);

        const likeEl = D.deepQuery(scope, '[class*="like"], #like');
        out.push({
          comment: {
            platform: 'bilibili',
            id,
            author: {
              id: authorId,
              name: api?.author?.name || authorName,
              profileUrl: this.profileUrl(authorId),
            },
            text,
            likes: api?.likes ?? (likeEl ? D.firstNumber(D.deepText(likeEl)) : 0),
            ipLocation: api?.ipLocation || D.ipLocation(full),
            isPinned: api?.isPinned || /置顶/.test(full),
            isAuthorReply: api?.isAuthorReply,
            publishedAt: api?.publishedAt,
            parentId: api?.parentId,
          },
          anchorEl: node,
        });
      }

      // 网络里已经加载、但当前虚拟列表 DOM 不在视口里的评论也保留下来：
      // 它们不会有页面角标，但“分析整页 / 全景 / 导出”能看到。
      for (const c of state.apiComments.values()) {
        if (seen.has(c.id) || usedApi.has(c.id)) continue;
        seen.add(c.id);
        out.push({ comment: c, anchorEl: null });
      }

      return out;
    },

    debugInfo() {
      return {
        apiComments: state.apiComments.size,
        bridgeInstalled: state.bridgeInstalled,
        expandedThreadClicks: state.expandedThreadClicks || 0,
      };
    },

    /**
     * 深度诊断：不再猜选择器，直接把「找到的容器里到底有没有作者链接、
     * 链接长什么样」这个决定性问题问出来。上一轮 27 条数据全部零锚点，
     * 说明 commentRoots() 找到的那个容器和真正渲染评论的地方对不上。
     */
    domProbe() {
      const roots = this.commentRoots();
      const root = roots[0];
      const authorLinksDoc = D.deepQueryAll(document, SEL.authorLink);
      const rendererDoc = D.deepQueryAll(document, SEL.renderer);

      const describe = (el) =>
        el
          ? {
              tag: el.tagName,
              id: el.id || undefined,
              class: (el.className || '').toString().slice(0, 80) || undefined,
              childCount: el.children?.length,
            }
          : null;

      const host = document.querySelector('bili-comments');
      const shadowSnippet = host?.shadowRoot ? host.shadowRoot.innerHTML.replace(/\s+/g, ' ').slice(0, 2500) : null;

      return {
        commentRoots数: roots.length,
        commentRoots详情: roots.slice(0, 3).map(describe),
        root0内部作者链接数: root ? D.deepQueryAll(root, SEL.authorLink).length : 0,
        root0内部renderer匹配数: root ? D.deepQueryAll(root, SEL.renderer).length : 0,
        全文档作者链接数: authorLinksDoc.length,
        全文档作者链接样本: authorLinksDoc.slice(0, 5).map((a) => ({
          href: a.href,
          文本: (a.textContent || '').trim().slice(0, 20),
          父节点: describe(a.parentElement),
          祖父节点: describe(a.parentElement?.parentElement),
        })),
        全文档renderer匹配数: rendererDoc.length,
        biliComments是否存在: !!host,
        biliComments有shadowRoot: !!host?.shadowRoot,
        biliComments_shadow片段: shadowSnippet, // 直接看真实标签结构，不再猜

        // 上一轮：root0 内部 renderer 匹配数是正数（47），但最终 27 条评论全部零锚点。
        // 说明问题不在"找不到 renderer 节点"，而在"renderer 节点内部找不到作者链接"。
        // <bili-comment-thread-renderer> 浅层是空标签，真内容在它自己的 shadow root 里
        // （不是 <bili-comments> 那一层）——这里直接逐个查这一层，不再猜。
        renderer节点逐个检查: (root ? D.deepQueryAll(root, SEL.renderer) : [])
          .filter((n) => n.tagName === 'BILI-COMMENT-THREAD-RENDERER')
          .slice(0, 3)
          .map((n) => {
            const ownShadow = n.shadowRoot;
            return {
              tag: n.tagName,
              有自己的shadowRoot: !!ownShadow,
              自己shadow内作者链接数: ownShadow ? D.deepQueryAll(ownShadow, SEL.authorLink).length : 0,
              自己shadow片段: ownShadow ? ownShadow.innerHTML.replace(/\s+/g, ' ').slice(0, 1200) : null,
              轻dom子元素数: n.children.length,
            };
          }),
      };
    },

    /** 在一条评论（楼主）的锚点范围内找"展开N条回复"这类折叠按钮。
     *  按钮文本比 class 名稳定得多，这也是不用 class 选择器的原因。 */
    findExpandButtons(threadEl) {
      const els = D.deepQueryAll(threadEl, 'button, a, span, div');
      const out = [];
      for (const el of els) {
        if (state.expandedThreads.has(el)) continue;
        // 只要最内层节点：容器套文字节点时，外层也会命中同一句文案，只点一次即可
        const own = (el.textContent || '').trim();
        if (!EXPAND_TEXT.test(own)) continue;
        const hasNestedMatch = D.deepQueryAll(el, 'button, a, span, div').some((c) => EXPAND_TEXT.test((c.textContent || '').trim()));
        if (hasNestedMatch) continue;
        out.push(el);
      }
      return out;
    },

    /**
     * 点开当前 DOM 里能看到的"展开楼中楼"按钮，触发 B站自己发出子评论请求。
     * 请求结果会被网络钩子捕获、经 cl:biliReply 事件通知外面重新 scan —— 这里只负责点击。
     *
     * @param {object} opts
     * @param {Element[]} [opts.scopeEls] 只在这些锚点范围内找按钮（不传就是全评论区）；
     *   实时模式下传"刚滚入视野的那条评论"，避免一次性点爆全页
     * @param {number} [opts.maxClicks=8] 单次调用最多点几个，防止把 B站 API 打爆
     * @param {number} [opts.delayMs=350] 点击间隔
     */
    async expandSubReplies({ scopeEls, maxClicks = 8, delayMs = 350 } = {}) {
      const roots = scopeEls && scopeEls.length ? scopeEls : this.commentRoots();
      const buttons = roots.flatMap((r) => this.findExpandButtons(r)).slice(0, maxClicks);
      let clicked = 0;
      for (const btn of buttons) {
        if (state.expandedThreads.has(btn)) continue;
        state.expandedThreads.add(btn);
        try {
          btn.click();
          clicked++;
        } catch (_) {
          /* 个别按钮点击失败不影响其余 */
        }
        if (delayMs) await new Promise((res) => setTimeout(res, delayMs));
      }
      state.expandedThreadClicks = (state.expandedThreadClicks || 0) + clicked;
      return clicked;
    },

    async fetchAuthorProfile(authorId) {
      const raw = { profileUrl: this.profileUrl(authorId) };
      try {
        const r = await fetch(`https://api.bilibili.com/x/relation/stat?vmid=${authorId}`, { credentials: 'include' });
        const j = await r.json();
        if (j?.data) {
          raw.followers = j.data.follower;
          raw.following = j.data.following;
        }
      } catch (e) {
        /* 接口变动时静默降级 */
      }
      try {
        const r = await fetch(`https://api.bilibili.com/x/space/upstat?mid=${authorId}`, { credentials: 'include' });
        const j = await r.json();
        if (j?.data) {
          raw.totalViews = j.data.archive?.view;
          raw.totalLikes = j.data.likes;
        }
      } catch (e) {
        /* 同上 */
      }
      return { platform: 'bilibili', authorId, raw };
    },
  };
})(globalThis);
