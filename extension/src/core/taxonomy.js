/* CommentLens 有害内容分类体系 —— prompt 与 UI 共用的唯一事实来源
 * 判定标准详见 docs/07-有害内容识别体系.md
 */
(function (g) {
  const CL = (g.CL = g.CL || {});

  // 每一类都必须有 line（区分线）：说明它"不是什么"。这是防误伤的核心。
  CL.HARMS = {
    discrimination: {
      label: '歧视',
      color: '#c0392b',
      def: '基于群体身份（地域/性别/民族/职业/学历/疾病/体貌/户籍/年龄/性取向/宗教）对人作贬损、本质化归因或排除。',
      line: '批评"做了什么"不是歧视，归因"是什么人"才是。谓语落在行为上→干净；落在身份上→歧视。群体成员自嘲、引用歧视言论并批判，都不算。',
      subtypes: ['region', 'gender', 'ethnic', 'disability', 'education', 'appearance', 'occupation', 'age', 'other'],
    },
    incitement: {
      label: '煽动对立',
      color: '#d35400',
      def: '目的不是表达观点，而是制造群体敌意、扩大冲突、召唤围攻。',
      line: '有具体对象和具体事由的愤怒是正常表达。把个案泛化成群体、给对方阵营统一贴蔑称、把无关话题强行拉到性别/地域/民族战场、号召人肉举报围攻——才是煽动。',
      subtypes: ['group-blame', 'zero-sum', 'call-to-action', 'battlefield-shift', 'strawman-rage'],
    },
    'false-flag': {
      label: '疑似反串',
      color: '#8e44ad',
      def: 'A型：伪装成某立场支持者，用极端愚蠢的方式表达该立场以败坏其声誉。B型：伪装对立阵营发言以制造围攻素材。',
      line: '互联网上确实存在真实的极端用户。证据不足时判"极端但真实"，不判反串。本类天然低置信度，最高只到 likely。',
      subtypes: ['discredit-own-side', 'impersonate-opponent'],
      maxConfidence: 'likely',
    },
    'anti-intellectual': {
      label: '反智',
      color: '#16a085',
      def: '不是观点错误，是攻击求知与验证方法本身：反权威污名化、个例压统计、拒绝可证伪、阴谋论免疫、嘲笑严谨、伪科学话术、读书无用、数据虚无。',
      line: '"用证据挑战证据"是健康的质疑；"否定证据本身的资格"才是反智。质疑某个专家的具体结论 ≠ 把专家整体污名化。',
      subtypes: ['anti-expert', 'anecdote-over-data', 'unfalsifiable', 'conspiracy-immune', 'mock-rigor', 'pseudoscience', 'anti-education', 'data-nihilism'],
    },

    /* ★ 框架带偏：最能过审、最难察觉的一类。不违规，但系统性地把人的判断带歪。 */
    framing: {
      label: '框架带偏',
      color: '#2980b9',
      def: '不靠错误信息，而靠论证结构操纵结论：预设结论、偷换比较基准、选择性举证、虚假二选一、稻草人、以偏概全、混淆相关与因果、时间线剪辑、春秋笔法（用词暗示倾向）、诉诸情绪叙事替代论证。',
      line: '有立场的分析不是带偏。判定看的是：作者是否给了你自己判断所需的信息，还是只给了能推向他结论的那部分。给出反面证据并回应它 → 干净；系统性回避 → 带偏。',
      subtypes: ['preset-conclusion', 'baseline-swap', 'cherry-pick', 'false-dilemma', 'strawman', 'hasty-generalization', 'correlation-causation', 'timeline-edit', 'loaded-language', 'emotion-over-argument'],
    },

    /* ★ 空洞：没有任何思考深度，占据高赞位却什么也没提供。 */
    hollow: {
      label: '空洞',
      color: '#7f8c8d',
      def: '结论无论据、纯口号、纯复读、纯情绪、标题党正文空、形容词堆砌而无具体信息。',
      line: '简短 ≠ 空洞。一句话讲清一个具体事实是好评论。空洞的判据是"读完后我多知道了什么"为零。玩梗和抖机灵不判空洞，除非它冒充论证。',
      subtypes: ['no-evidence', 'slogan', 'copypasta', 'clickbait-empty', 'adjective-pile'],
    },

    /* ★ 无脑吹踩：数码区/游戏区的典型形态，用户点名要的那一类。 */
    fanwar: {
      label: '无脑吹踩',
      color: '#e67e22',
      def: '对品牌/产品/作品的无差别贬低或吹捧，不给具体理由，或把产品讨论转化为阵营站队。典型："XX世界第一""XX就是不行""买XX的都是韭菜"。',
      line: '有具体依据的产品批评或称赞不算——说出具体机型、参数、实测、使用场景就是正常讨论。判据是：去掉品牌名之后，这条评论还剩下什么信息？剩下零 → 无脑吹踩。',
      subtypes: ['blind-praise', 'blind-bash', 'tribal-framing', 'whataboutism'],
    },

    scam: { label: '诈骗', color: '#b03060', def: '引导私聊、荐股、刷单、虚拟货币、内部渠道、代练代刷。', line: '正常的商品讨论、公开店铺链接不算。判据是是否引导脱离平台的私下交易。', subtypes: [] },
    ad: { label: '隐性广告', color: '#9b59b6', def: '无关帖下的品牌植入、伪素人测评、统一话术带货、蹭楼推广。', line: '明确标注的恰饭、以及用户自发的真实推荐不算。判据是是否伪装成自发内容。', subtypes: [] },
    'content-farm': { label: '内容农场/AI', color: '#34495e', def: '机翻感文风、结构模板化、事实空洞、发布密度异常的批量生成内容。', line: '写作水平一般 ≠ 内容农场。判据是模板化 + 事实空洞 + 与其他内容高度同构。', subtypes: [] },
    harassment: { label: '定向骚扰', color: '#7b241c', def: '跨多个帖子追着同一用户攻击。', line: '单次争吵不算，需要跨帖记录支撑（账号层数据）。', subtypes: [] },
  };

  CL.HARM_KEYS = Object.keys(CL.HARMS);

  CL.LEVEL_LABEL = { 1: 'L1 轻度', 2: 'L2 明确', 3: 'L3 严重' };

  CL.ACCOUNT_TYPES = {
    commercial: '商业水军',
    brigading: '立场水军/引战号',
    'anti-fan': '职业黑粉',
    scam: '诈骗号',
    'content-farm': '内容农场/AI批量号',
    'serial-bigot': '长期歧视发言者',
    harasser: '定向骚扰者',
    normal: '未见异常',
  };

  // 账号信号维度。coordination / text 是硬证据维度，high 置信度必须至少命中其一。
  CL.SIGNAL_DIMENSIONS = ['time', 'text', 'distribution', 'coordination', 'profile', 'harm-history'];
  CL.HARD_DIMENSIONS = ['coordination', 'text'];
})(globalThis);
