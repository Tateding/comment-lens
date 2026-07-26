/* 主页适配器：在用户实际打开的个人主页上抽取公开信息。
 *
 * 为什么不走接口：B站空间接口现在要 wbi 签名，自造签名等于绕风控 —— 项目红线。
 * 所以改成「你打开了主页，我就读你屏幕上有的东西」，这也正好是本项目的第一条原则。
 * 代价：你不打开主页我就分析不了。这是诚实的代价，不是缺陷。
 */
(function (g) {
  const CL = (g.CL = g.CL || {});
  const D = CL.dom;

  const TIME = /(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}-\d{1,2}|\d+\s*(分钟|小时|天|月|年)前|刚刚|昨天|今天)/;
  const txt = (el) => (el?.innerText || el?.textContent || '').replace(/\s+/g, ' ').trim();
  const pick = (sels, root = document) => {
    for (const s of sels) {
      const el = root.querySelector(s);
      if (el && txt(el)) return txt(el);
    }
    return '';
  };

  /** 通用：在给定容器里找「带时间戳的条目」，当作动态/投稿 */
  function timedItems(rootSels, itemSels, limit = 30) {
    const roots = rootSels.flatMap((s) => [...document.querySelectorAll(s)]);
    const scope = roots.length ? roots : [document.body];
    const nodes = new Set();
    for (const r of scope) for (const s of itemSels) r.querySelectorAll(s).forEach((n) => nodes.add(n));

    const out = [];
    for (const n of nodes) {
      const t = txt(n);
      if (t.length < 4 || t.length > 1500) continue;
      if (!TIME.test(t)) continue;
      out.push({ text: t.slice(0, 400), time: (t.match(TIME) || [])[0] });
      if (out.length >= limit) break;
    }
    return out;
  }

  CL.profileAdapters = {
    bilibili: {
      id: 'bilibili',
      match: (url) => /space\.bilibili\.com$/.test(url.hostname),
      authorId: () => (location.pathname.match(/^\/(\d+)/) || [])[1] || '',

      /* B站空间是路由分离的 SPA：/{mid} 主页、/{mid}/dynamic 动态、/{mid}/upload 投稿，
       * 三个 tab 各自独立挂载内容，且切 tab 是客户端路由（不整页刷新）。
       * 之前的版本不管当前在哪个 tab 都用同一套选择器找动态/投稿，
       * 而主页 tab 结构上根本不含这两块 —— 等再久也是零，不是加载慢的问题。 */
      route() {
        const cls = document.querySelector('main')?.className || '';
        if (/route_dynamic/.test(cls) || /\/dynamic\b/.test(location.pathname)) return 'dynamic';
        if (/route_upload/.test(cls) || /\/upload\b/.test(location.pathname)) return 'upload';
        return 'home';
      },
      routeLabel: { home: '主页', dynamic: '动态', upload: '投稿' },
      dynamicUrl(mid) {
        return `https://space.bilibili.com/${mid}/dynamic`;
      },

      /** 真的等到「有内容」或「确认为空」再返回，而不是赌一个固定时长。
       *  B站这两个状态在 DOM 里各有专属节点（.bili-dyn-list-loading / .bili-dyn-list-empty），
       *  轮询这两个信号，不瞎猜要等多久。 */
      async waitForRouteLoaded(routeName, timeoutMs = 7000) {
        const start = Date.now();
        const check = () => {
          if (routeName === 'dynamic') {
            const items = document.querySelectorAll('.bili-dyn-list__item').length;
            if (items > 0) return 'items';
            if (document.querySelector('.bili-dyn-list-empty')?.offsetParent) return 'empty';
            return null; // 还在 loading 或结构未就绪
          }
          if (routeName === 'upload') {
            const items = document.querySelectorAll('.small-item, .bili-video-card, li.small-item').length;
            if (items > 0) return 'items';
            if (/暂无.*(投稿|视频)|空空如也/.test(document.body.innerText || '')) return 'empty';
            return null;
          }
          return 'items';
        };
        while (Date.now() - start < timeoutMs) {
          const r = check();
          if (r) return r;
          await new Promise((res) => setTimeout(res, 300));
        }
        return 'timeout'; // 诚实地区分「等到了，确实没有」和「没等到，不知道」
      },

      /** 点空间页自己 tab 栏上的入口（不是顶部全局导航栏的同名链接）。
       *  用 .nav-tab__item 这个专属 class 区分 —— 顶部"动态"入口去的是全站关注流，不是这个人的空间；
       *  再用 href 里带不带当前 mid 兜一层底。点击是纯前端路由跳转，不刷新页面，实测有效。 */
      clickTab(routeName) {
        const mid = this.authorId();
        const want = { dynamic: '动态', upload: '投稿' }[routeName];
        const link = [...document.querySelectorAll('a.nav-tab__item')].find(
          (a) => a.textContent.trim() === want && a.getAttribute('href')?.includes(`/${mid}/${routeName}`)
        );
        if (!link) return false;
        link.click();
        return true;
      },

      /** 主入口：不管进来时停在哪个 tab，主动把「动态」「投稿」都走一遍，
       *  各自真等到明确的加载/空状态再抠数据，最后合并成一份 profile。
       *  这是修「停在主页 tab 就直接判定没有信息」这个问题的地方。 */
      async waitAndExtract() {
        let dynamicsState, videosState;
        let dynamics = [];
        let videos = [];

        if (this.route() === 'dynamic' || this.clickTab('dynamic')) {
          dynamicsState = await this.waitForRouteLoaded('dynamic');
          if (dynamicsState === 'items') dynamics = this.extract().dynamics;
        } else {
          dynamicsState = 'nav-not-found';
        }

        if (this.route() === 'upload' || this.clickTab('upload')) {
          videosState = await this.waitForRouteLoaded('upload', 5000);
          if (videosState === 'items') videos = this.extract().videos;
        } else {
          videosState = 'nav-not-found';
        }

        const base = this.extract(); // 昵称/简介/统计这些字段跟停在哪个 tab 无关，用当前快照即可
        return { ...base, dynamics, videos, dynamicsState, videosState };
      },

      extract() {
        const stats = {};
        const body = txt(document.querySelector('#page-index, .space-header, .h, body')).slice(0, 3000);
        for (const [k, re] of Object.entries({
          following: /关注\s*([\d.]+万?)/,
          followers: /粉丝\s*([\d.]+万?)/,
          likes: /获赞\s*([\d.]+万?)/,
          views: /播放\s*([\d.]+万?)/,
        })) {
          const m = body.match(re);
          if (m) stats[k] = m[1];
        }

        const route = this.route();
        return {
          platform: 'bilibili',
          authorId: this.authorId(),
          profileUrl: location.href,
          route,
          routeLabel: this.routeLabel[route],
          name: pick(['#h-name', '.nickname', '.h-name', '.usercard-nickname']),
          bio: pick(['#h-sign', '.h-sign', '.desc', '.user-sign']),
          level: pick(['.level-icon', '.h-level', '[class*="level"]']).slice(0, 12),
          badges: pick(['.official-desc', '.h-official', '.certification']),
          ipLocation: (body.match(/IP\s*属地[:：]?\s*([一-龥]{2,10})/) || [])[1],
          stats,
          // 这两块只在各自的路由上才有内容 —— 不在 dynamic/upload tab 上就是空数组，
          // 这是「当前这一次能看到什么」，不代表这个人没有动态/投稿。
          // 跨 tab 累积靠 index.js 里的 mergeProfileCache 做。
          dynamics:
            route === 'dynamic'
              ? timedItems(['.bili-dyn-list', '#page-dynamic', '.dynamic-list'], ['.bili-dyn-list__item', '.bili-dyn-item', '.card'], 25)
              : [],
          videos:
            route === 'upload'
              ? timedItems(['#page-video', '.video-list', '.cube-list'], ['.small-item', '.bili-video-card', 'li.small-item'], 20)
              : [],
        };
      },
    },

    xiaohongshu: {
      id: 'xiaohongshu',
      match: (url) => /xiaohongshu\.com$/.test(url.hostname.replace(/^www\./, '')) && /^\/user\/profile\//.test(url.pathname),
      authorId: () => (location.pathname.match(/\/user\/profile\/([0-9a-z]+)/i) || [])[1] || '',
      extract() {
        const stats = {};
        document.querySelectorAll('.user-interactions > div, .data-info .count').forEach((el) => {
          const t = txt(el);
          const m = t.match(/([\d.]+万?)\s*(关注|粉丝|获赞|收藏)/);
          if (m) stats[m[2]] = m[1];
        });
        return {
          platform: 'xiaohongshu',
          authorId: this.authorId(),
          profileUrl: location.href,
          name: pick(['.user-name', '.username', '.user-nickname']),
          bio: pick(['.user-desc', '.desc', '.user-content']),
          badges: '',
          ipLocation: (txt(document.body).match(/IP\s*属地[:：]?\s*([一-龥]{2,10})/) || [])[1],
          stats,
          // 小红书主页只显示笔记封面标题，没有时间戳，所以放宽取标题
          dynamics: [...document.querySelectorAll('.note-item .title, section.note-item')]
            .map((n) => ({ text: txt(n).slice(0, 200), time: '' }))
            .filter((x) => x.text)
            .slice(0, 25),
          videos: [],
          coverageHint: 'poor',
        };
      },
      // 小红书笔记网格也在同一页面上，没有跨路由问题
      async waitAndExtract() {
        return this.extract();
      },
    },
  };

  CL.pickProfileAdapter = function (url = location.href) {
    return Object.values(CL.profileAdapters).find((a) => a.match(new URL(url))) || null;
  };
})(globalThis);
