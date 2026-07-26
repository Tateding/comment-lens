/* 小红书适配器。
 * 接口有 x-s/x-t 签名，本项目明确不做逆向 —— 纯 DOM 抽取。
 * 代价：账号可获取信息极少，账号判定的 coverage 恒为 poor，
 * 这是诚实的能力边界，不是 bug。UI 会明确告诉用户"这个平台判断不了"。
 */
(function (g) {
  const CL = g.CL;
  const D = CL.dom;

  const SEL = {
    title: '#detail-title, .title, .note-content .title',
    desc: '#detail-desc, .desc, .note-content .desc',
    noteAuthor: '.author-wrapper a[href*="/user/profile/"], .author-container a[href*="/user/profile/"]',
    // 只要 .comment-item：.parent-comment 是外层包装，里面同时装着"楼主评论 + 它的回复"
    // 各自独立的 .comment-item —— 两个都选会导致同一条内容被重复抓、或者把楼主和回复的
    // 文本拼在一起（实测过：.parent-comment 下面挂了 2 个 .comment-item）。
    commentItem: '.comment-item',
    // 作者链接优先取 .author 里带 class="name" 的那个——头像上的链接也匹配
    // a[href*="/user/profile/"]，但它只包一张头像图，textContent 永远是空字符串。
    authorName: '.author .name, a.name',
    userLink: 'a[href*="/user/profile/"]',
    content: '.right > .content, .content',
    likeWrap: '[class*="like"]',
    main: '.comments-container, .note-scroller, .interaction-container',
    exclude: '.feeds-page, .recommend-container, .note-detail-mask .feeds-container',
  };

  const uidOf = (href) => (String(href).match(/\/user\/profile\/([0-9a-z]+)/i) || [])[1];

  CL.adapters.xiaohongshu = {
    id: 'xiaohongshu',
    label: '小红书',
    coverageHint: 'poor',

    match(url) {
      return /xiaohongshu\.com$/.test(url.hostname.replace(/^www\./, '')) && /\/(explore|discovery)\//.test(url.pathname);
    },

    profileUrl(authorId) {
      return `https://www.xiaohongshu.com/user/profile/${authorId}`;
    },

    extractPost() {
      const a = document.querySelector(SEL.noteAuthor);
      const uid = a ? uidOf(a.href) : '';
      return {
        platform: 'xiaohongshu',
        id: (location.pathname.match(/\/(explore|discovery\/item)\/([0-9a-f]+)/) || [])[2] || location.pathname,
        url: location.href,
        title: (document.querySelector(SEL.title)?.textContent || document.title || '').trim(),
        body: (document.querySelector(SEL.desc)?.textContent || '').trim().slice(0, 3000),
        tags: [...document.querySelectorAll('.note-content .tag, a[href*="/search_result"]')].map((t) => t.textContent.trim()).slice(0, 12),
        // 小红书笔记的信息大量在图片里，纯文字只是一部分 —— 所以不标 full-text
        coverage: 'title-desc',
        author: uid ? { id: uid, name: (a.textContent || '').trim(), profileUrl: this.profileUrl(uid) } : { id: '', name: '', profileUrl: '' },
      };
    },

    extractComments() {
      const out = [];
      const seen = new Set();

      const scopes = [...document.querySelectorAll(SEL.main)];
      const roots = scopes.length ? scopes : [document.body];
      const nodes = roots.flatMap((r) => [...r.querySelectorAll(SEL.commentItem)]).filter((n) => !n.closest?.(SEL.exclude));

      for (const node of nodes) {
        const link = node.querySelector(SEL.userLink);
        if (!link) continue;
        const authorId = uidOf(link.href);
        if (!authorId) continue;

        // 头像上的链接也匹配 userLink，但只包一张图、没有文字 —— 真实用户名在
        // .author .name 这个专属元素里，跟 B站"作者链接只包头像"是同一类坑。
        const nameEl = node.querySelector(SEL.authorName);
        const authorName = (nameEl?.textContent || link.textContent || '').trim();

        // 正文优先取 .content 这个专属子元素，不再对整个评论节点做整体清洗 ——
        // 整节点会把"作者名 + 徽章 + 正文 + 时间地区 + 点赞数"全部糊在一起。
        const contentEl = node.querySelector(SEL.content);
        let text = (contentEl ? (contentEl.innerText || contentEl.textContent) : (node.innerText || node.textContent) || '').replace(/\s+/g, ' ').trim();
        if (!contentEl && authorName) text = text.split(authorName).slice(1).join(authorName);
        text = text
          .replace(/IP\s*属地[:：]?\s*[一-龥]{2,10}/g, '')
          .replace(/\d+\s*(分钟|小时|天|月|年)前|刚刚|昨天|今天|回复|展开|条回复/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (text.length < 2 || text.length > 3000) continue;

        const id = `${authorId}:${CL.hash(text.slice(0, 120))}`;
        if (seen.has(id)) continue;
        seen.add(id);

        out.push({
          comment: {
            platform: 'xiaohongshu',
            id,
            author: { id: authorId, name: authorName, profileUrl: this.profileUrl(authorId) },
            text,
            likes: D.firstNumber(node.querySelector(SEL.likeWrap)?.textContent || ''),
            ipLocation: D.ipLocation(node.textContent || ''),
          },
          anchorEl: node,
        });
      }
      return out;
    },

    async fetchAuthorProfile(authorId) {
      // 小红书主页数据不做接口抓取（需签名）。只给主页链接和本页可见的行为证据。
      return {
        platform: 'xiaohongshu',
        authorId,
        raw: { profileUrl: this.profileUrl(authorId), note: '小红书接口需签名，本工具不做逆向；仅能基于本页可见行为判断。' },
        forceCoverage: 'poor',
      };
    },
  };
})(globalThis);
