/* Tier 0：纯本地规则，零成本，进页面自动跑。
 * 职责有两个，都不下判定：
 *   1) 过滤掉明显不值得花钱分析的评论（纯表情、纯复读）
 *   2) 给 Tier 1 排序，并做本页协同检测（同批账号的最强证据来源）
 * 词表只用于「召回」——命中只是提高分析优先级，绝不等于有害。
 */
(function (g) {
  const CL = (g.CL = g.CL || {});

  // 召回词表：命中 → 提高优先级送模型。判定一律由模型做。
  // 同一个词在自嘲、引用、反讽里完全无害，所以这里绝不能直接出结论。
  const RECALL = {
    discrimination: /(地图炮|哪的人|那边的人都|女的就是|男的就是|普信|田园|婚驴|小仙女|直男癌|残废|神经病吧|智障|弱智|乡下人|小镇做题家|职校|专科生|农村人|外地人|老登|老登们)/,
    incitement: /(冲他|冲塔|扒他|人肉|开盒|举报他|让他社死|集火|你们这帮|你们这些|都给我|一起上|洗地|带节奏|水军又来了)/,
    'anti-intellectual': /(砖家|叫兽|专家的话反着听|读书无用|高分低能|我朋友就是|我爷爷抽烟|数据都是可以造的|你信不信随便|反正我不信|老祖宗的智慧|量子|磁场|排毒|酸碱体质)/,
    framing: /(难道不是|你敢说|说白了就是|本质上就是|细思极恐|懂的都懂|不是我说|某些人|明眼人都|这不就是|所以说|之所以.*就是因为)/,
    fanwar: /(世界第一|遥遥领先|吊打|秒杀|无脑吹|无脑黑|买.{0,6}的都是|米粉|花粉|果粉|蝗虫|杂鱼|就是不行|垃圾.{0,4}(手机|游戏|公司))/,
    ad: /(私信我|加我|微信|vx|威信|扣扣|同款链接|优惠券|内部价|领券|下单)/,
    scam: /(带你|稳赚|日入|兼职|刷单|荐股|币|合约|内部渠道|加群)/,
  };

  const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu;

  CL.rules = {
    normalize(t) {
      return (t || '')
        .replace(EMOJI, '')
        .replace(/\[[^\]]{1,10}\]/g, '') // B站表情 [doge]
        .replace(/[\s\p{P}]/gu, '')
        .toLowerCase();
    },

    /** 字符 3-gram 集合，用于相似度 */
    shingles(t) {
      const s = this.normalize(t);
      const out = new Set();
      for (let i = 0; i + 3 <= s.length; i++) out.add(s.slice(i, i + 3));
      return out;
    },

    jaccard(a, b) {
      if (!a.size || !b.size) return 0;
      let inter = 0;
      for (const x of a) if (b.has(x)) inter++;
      return inter / (a.size + b.size - inter);
    },

    /** 单条本地粗筛 */
    screen(c) {
      const raw = c.text || '';
      const norm = this.normalize(raw);
      const emojiCount = (raw.match(EMOJI) || []).length;
      const recall = [];
      for (const [kind, re] of Object.entries(RECALL)) if (re.test(raw)) recall.push(kind);

      // 值不值得花钱：太短且无召回命中的，直接跳过
      const trivial = norm.length < 6 && recall.length === 0;
      const emojiOnly = norm.length === 0 && emojiCount > 0;

      // 优先级：高赞 > 长评论 > 命中召回词
      const priority =
        Math.log10((c.likes || 0) + 1) * 3 +
        Math.min(norm.length, 300) / 60 +
        recall.length * 2 +
        (c.isPinned ? 2 : 0);

      return { trivial: trivial || emojiOnly, recall, priority, len: norm.length };
    },

    /**
     * 本页协同检测。找出「不同作者、文本高度相似」的评论簇。
     * 这是识别有组织行为最硬的本地证据，且完全免费。
     */
    detectCoordination(comments, threshold = 0.62) {
      const items = comments
        .filter((c) => this.normalize(c.text).length >= 8)
        .map((c) => ({ c, sh: this.shingles(c.text) }));

      const parent = new Map();
      const find = (x) => (parent.get(x) === x ? x : (parent.set(x, find(parent.get(x))), parent.get(x)));
      items.forEach((it) => parent.set(it.c.id, it.c.id));

      for (let i = 0; i < items.length; i++) {
        for (let j = i + 1; j < items.length; j++) {
          if (items[i].c.author.id === items[j].c.author.id) continue; // 同人复读不是协同
          if (this.jaccard(items[i].sh, items[j].sh) >= threshold) {
            parent.set(find(items[i].c.id), find(items[j].c.id));
          }
        }
      }

      const groups = new Map();
      items.forEach((it) => {
        const r = find(it.c.id);
        if (!groups.has(r)) groups.set(r, []);
        groups.get(r).push(it.c);
      });

      return [...groups.values()]
        .filter((grp) => new Set(grp.map((c) => c.author.id)).size >= 2)
        .map((grp) => ({
          authorIds: [...new Set(grp.map((c) => c.author.id))],
          authorNames: [...new Set(grp.map((c) => c.author.name))],
          samples: grp.slice(0, 4).map((c) => ({ id: c.id, name: c.author.name, text: c.text.slice(0, 60) })),
          size: grp.length,
        }))
        .sort((a, b) => b.size - a.size);
    },

    /** 时间聚簇：同一分钟窗口内涌入的评论 */
    detectTimeBurst(comments, windowMs = 120000, minCount = 5) {
      const withTime = comments.filter((c) => c.publishedAt).sort((a, b) => a.publishedAt - b.publishedAt);
      const bursts = [];
      for (let i = 0; i < withTime.length; i++) {
        const grp = [withTime[i]];
        for (let j = i + 1; j < withTime.length && withTime[j].publishedAt - withTime[i].publishedAt <= windowMs; j++) {
          grp.push(withTime[j]);
        }
        const authors = new Set(grp.map((c) => c.author.id));
        if (authors.size >= minCount) {
          bursts.push({ start: withTime[i].publishedAt, count: grp.length, authors: [...authors] });
          i += grp.length - 1;
        }
      }
      return bursts;
    },
  };
})(globalThis);
