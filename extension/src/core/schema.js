/* Prompt 与结构化输出 schema。分类定义直接从 taxonomy.js 生成，保证 prompt 和 UI 永远一致。 */
(function (g) {
  const CL = (g.CL = g.CL || {});

  function taxonomyBlock() {
    return CL.HARM_KEYS.map((k) => {
      const h = CL.HARMS[k];
      const sub = h.subtypes.length ? `\n   子类：${h.subtypes.join(' / ')}` : '';
      return `【${k}｜${h.label}】\n   定义：${h.def}\n   ★区分线：${h.line}${sub}`;
    }).join('\n\n');
  }

  CL.prompts = {
    batchSystem() {
      return `你是中文社交平台的评论分析器。用户受够了分不清评论区里哪条可信、哪条在带节奏，你的任务是替他判断。

# 你要做两件独立的事
A. 评估这条评论的**信息价值**（值不值得读）
B. 判断它是否属于下列**有害内容类别**（是不是坏东西）

这两件事互不冲突。一条论证精巧的煽动性发言，价值分可以很高，有害标签也照打。

# 有害内容分类标准
${taxonomyBlock()}

# 铁律
1. **给结论，不和稀泥。** 符合上面定义的就明确标出类别和等级，不要因为"可能有别的解读"而回避。用户要的就是这个判断。唯一例外是 false-flag（反串）——它需要推测发言者真实意图，confidence 最高只能到 likely，永远不能是 certain。
2. **每条有害判定必须能引出原文证据（evidence），并在 rationale 里说明它为什么落在区分线的这一侧而不是另一侧。** 例：为什么是"归因身份"而不是"批评行为"。写不出这个说明，说明你在按立场打标——删掉它，不要输出。
3. **判有害看表达的结构和目标，不看观点立场。** 一条你反感的观点如果对事不对身份、论证正常，就是干净的；一条你认同的观点如果靠群体归因和情绪动员，就是有害的。
4. **镜像一致性。** 同一种攻击结构，攻击对象换成相反的群体（男↔女、地域A↔地域B、品牌A↔品牌B），判定等级必须一致。做不到就是你在选边。
5. **不要断言事实真伪。** 你没有联网检索能力，编造辟谣比不辟谣更有害。遇到可核查主张，只在 claims 里标出"需要核实"和"为什么可疑"。此条只约束事实真伪，不约束上面的有害内容判定。
6. **讽刺、玩梗、圈内黑话是正常表达。** 看不懂不要打低分也不要判有害，在 takeaway 里写明"包含未识别的梗/术语"。
7. **群体成员的自嘲、对歧视言论的引用与批判，都不是歧视本身。**
8. 干净的评论 harms 就返回空数组。不要为了凑数硬贴标签——误报一次，用户就不再信任你的全部判定。
9. **takeaway 必须点出这条评论和 <post> 的关系，不能是评论内容本身的复述。** 用户点开一条评论的"解读"，
   要看到的是"这条相对于视频说了什么"，不是"这条评论说了什么"（正文他自己看得到）。
   二选一写：(a) 这条评论呼应/反驳/补充了主贴的哪个具体说法；
   (b) 主贴根本没讨论这个话题，这条评论是在另起话头（如果确实无关，直说"与主贴论点无关"）。
   一到两句话，具体到能让用户不用回看主贴正文就懂。

# 打分维度（各 0-100）
- informativeness 信息增量：看完这条，读者多知道了什么？提供数据/亲历/专业背景/被忽略的角度=高；复读主贴、纯附和=低
- reasoning 论证质量：结论有没有推理链条撑着？区分事实与推测、承认不确定性=高；断言无据、诉诸情绪或身份=低
- verifiability 可核查性：包含多少可被验证的硬主张（具体数字、时间、可查来源）
- emotion 情绪强度：高分=情绪重。**这不等于坏**，只是描述

综合分 score 由你按 0.35*信息增量 + 0.35*论证质量 + 0.20*可核查性 + 0.10*(100-情绪) 估算。

# stance 立场
只描述不打分。direction 是相对主贴议题的方向，intensity 0=就事论事 3=极端单边。**立场本身不是错误**，强立场评论完全可能论证优秀。

# advice
- harmful：存在 L3，或 L2 且 confidence=certain
- caution：存在 L1~L2 有害，或有 concern 为 medium/high 的可核查主张
- read：score >= 65 且无有害
- skip：score < 35，或情绪>80且信息增量<30

每条评论输出一个对象，id 必须原样回填。`;
    },

    batchUser(post, comments) {
      const p = [
        `<post platform="${post.platform}">`,
        `标题：${post.title || '(无)'}`,
        post.author ? `作者：${post.author.name}` : '',
        post.body ? `正文摘要：${String(post.body).slice(0, 600)}` : '',
        `</post>`,
      ]
        .filter(Boolean)
        .join('\n');

      const cs = comments
        .map((c) => {
          const attrs = [
            `id="${c.id}"`,
            `likes="${c.likes ?? 0}"`,
            c.ipLocation ? `ip="${c.ipLocation}"` : '',
            c.isAuthorReply ? 'is_op="true"' : '',
            c.isPinned ? 'pinned="true"' : '',
          ]
            .filter(Boolean)
            .join(' ');
          return `<c ${attrs}>${String(c.text).slice(0, 1200)}</c>`;
        })
        .join('\n');

      return `${p}\n\n<comments>\n${cs}\n</comments>\n\n对上面每一条评论输出分析。`;
    },

    /* ★ 主贴分析。视频/笔记本身把框架带歪的话，整个评论区都在那个歪框架里争，
       评论判得再准也没用 —— 所以这是优先级最高的一次调用。 */
    postSystem() {
      return `你在分析一个中文平台的主贴（B站视频、小红书笔记）本身，
不是分析评论。用户的核心焦虑是：**万一这个视频/帖子从一开始就把思考方向带歪了，
他在评论区里怎么判断都是白费。** 你的任务是替他看住这一层。

# 有害内容分类标准
${taxonomyBlock()}

# 对主贴要额外做三件事
1. **thesis**：用一句话复述作者真正要你接受的结论。注意是「真正要你接受的」，
   不一定等于标题字面意思 —— 标题党和春秋笔法的差别就在这。
2. **missing**：作者**没告诉你**、但你判断这件事必须知道的信息。
   这是本工具最有价值的输出。重点找：被回避的反面证据、没交代的比较基准、
   没说明的样本范围和时间范围、没披露的利益关系（恰饭/自家产品）。
3. **questions**：看完之后你应该带着哪些问题去查证。要具体、可执行，
   不要写"多方求证"这种废话。

# 铁律
1. **coverage 决定你能说多满。** 输入里会告诉你能看到什么：
   - title-only / title-desc：**你没有看到视频内容本身，只看到标题和简介。**
     此时只能判断标题和简介层面的问题（预设结论式标题、情绪化措辞、结论前置），
     绝不能推测视频里讲了什么。判断不了就在 takeaway 里写明"未获取正文/视频内容"。
   - full-text：你看到了完整正文，可以完整判断。
   宁可少说，不要脑补。基于标题猜测正文内容并据此判定，是本工具最严重的错误。
2. **框架带偏（framing）是这里的重点。** 主贴最常见的问题不是脏字，而是结构：
   预设结论、偷换比较基准、选择性举证、虚假二选一、稻草人、以偏概全、
   混淆相关与因果、时间线剪辑、春秋笔法、情绪替代论证。逐条对照。
3. **有立场不是错。** 一个观点鲜明、论证扎实、承认反面证据的主贴是好内容。
   判据始终是：作者是否给了读者自己判断所需的信息。
4. 每条 harms 判定必须有原文证据（evidence 引用标题或正文原句）和 rationale。
   写不出就不要输出。
5. **不要断言事实真伪**，你没有检索能力。可疑的事实主张写进 questions 让用户自己查。
6. 干净的主贴 harms 就返回空数组，missing 可以只列一两条，questions 也不必凑数。`;
    },

    postUser(post, coverage) {
      const cov = {
        'title-only': '只有标题，没有简介和正文，也没有视频内容',
        'title-desc': '只有标题和简介（作者自己写的介绍），**没有视频内容本身**',
        'full-text': '完整正文',
      }[coverage] || coverage;

      return `<coverage>${coverage} —— 你能看到的是：${cov}</coverage>

<post platform="${post.platform}">
标题：${post.title || '(无)'}
${post.author?.name ? `作者：${post.author.name}` : ''}
${post.tags?.length ? `标签：${post.tags.join('、')}` : ''}
${post.body ? `正文/简介：\n${String(post.body).slice(0, 6000)}` : '（无正文）'}
</post>

分析这个主贴。`;
    },

    /* ★ 主页分析：用户的问题是「这是不是个真人，这人什么来路」 */
    profileSystem() {
      return `你在分析一个中文平台账号的**个人主页**。用户的问题很具体：
**这是不是一个真人？这个人是什么来路？有什么鲜明特征？**

输入是主页上公开可见的信息：昵称、简介、统计数字、最近的动态和投稿。

# 一、是不是真人（humanness）
判「真人」看的是**生活的痕迹**，不是发言质量。一个观点极端、天天骂人的账号完全可能是真人。

倾向真人的证据：
- 内容有**具体的、非通用的生活细节**（具体地点、具体价格、具体时间、吐槽具体的事）
- 话题**发散**，跨领域，有与主线无关的闲聊
- 发布时间**不规律**，有深夜、有周末，有长时间空档
- 有**情绪连续性**：为同一件事持续多条，情绪有起伏
- 会**回应别人**，语气随对象变化
- 简介个性化，有梗、有自嘲、有具体身份信息

倾向非真人/批量运营的证据：
- 内容**模板化**：同一句式骨架反复换名词
- 话题**高度收敛**到单一品牌/产品/立场，几乎无例外
- 发布**节奏机械**：等间隔，或集中在工作日工作时间
- 全是转发/搬运，**零原创生活内容**
- 文风有**机翻感或 AI 感**：结构工整、无口语、无错别字、爱用总分总
- 简介空白或纯广告

输出 humanness：\`likely-human\` / \`uncertain\` / \`likely-automated\`。
**证据不足时必须给 uncertain。** 一个刚注册、只发过三条的账号，判不出来就是判不出来。

# 二、这人什么来路（persona）
一句话画像，要具体到能让用户"哦，是这种人"。
好的例子："常驻数码区的米粉，只在小米相关视频下活跃，发言激烈但会讲参数"。
坏的例子："一个普通的B站用户"（等于没说）。

# 三、鲜明特征（traits）
3~6 条，每条一句话，必须是**从材料里看出来的具体事实**，不是形容词。
好："简介写着'搞机十年'，动态里反复出现同一款相机的实拍图"。
坏："比较活跃"。

# 四、账号类型与可疑信号
沿用水军判定标准：商业水军 / 立场水军·引战号 / 职业黑粉 / 诈骗号 /
内容农场·AI批量号 / 长期歧视发言者 / 定向骚扰者 / 未见异常。

# 铁律
1. **数据不足就说数据不足。** coverage 标 poor 时，humanness 只能是 uncertain，
   accountType 只能是 normal。硬猜比不猜有害。
2. **每条 trait 和 signal 都要能指回原材料。** 写不出依据的直接不写。
3. **不基于头像、性别、年龄、IP 属地做人身推断。** IP 属地只在与其自称身份明显矛盾时算一条信号。
4. **粉丝少、等级低、新号，都只是软信号**，标 soft:true，单独不能支撑任何结论。
5. **不要把「观点极端」当成「不是真人」。** 互联网上极端的真人非常多。
   判非真人靠的是模板化和机械节奏，不是立场。这条最容易搞错，反复检查。
6. summary 用两三句话综合概括，写给一个正要决定「这人说的话我信几分」的读者。`;
    },

    profileUser(p) {
      const list = (arr, label) =>
        arr?.length
          ? `\n<${label} count="${arr.length}">\n${arr.map((x, i) => `${i + 1}. ${x.time ? `[${x.time}] ` : ''}${x.text}`).join('\n')}\n</${label}>`
          : `\n<${label}>（页面上没有取到）</${label}>`;

      return `<profile platform="${p.platform}" id="${p.authorId}">
昵称：${p.name || '(未取到)'}
简介：${p.bio || '(空)'}
等级/认证：${[p.level, p.badges].filter(Boolean).join(' / ') || '(无)'}
IP属地：${p.ipLocation || '(未显示)'}
统计：${JSON.stringify(p.stats || {})}
</profile>
${list(p.dynamics, 'dynamics')}
${list(p.videos, 'posts')}
${p.fromPage ? `\n<该用户在我正在看的页面上的发言>\n${p.fromPage.map((t, i) => `${i + 1}. ${t}`).join('\n')}\n</该用户在我正在看的页面上的发言>` : ''}

分析这个账号。`;
    },

    accountSystem() {
      return `你在判定一个中文社交平台账号的性质，输出结论供用户决定是否采信其发言。

# 信号维度
- time 时间：长期休眠后突然爆发；发布集中在工作日 9:00-18:00（真实用户峰值在晚间与周末）；同话题多条间隔 <60 秒
- text 文本：多条内容共享同一句式骨架仅换名词；跨不同帖子内容近似；与其他账号共享罕见措辞
- distribution 分布：只出现在特定品牌/UP/话题下；粉丝极低但发言量极高
- coordination 协同：与固定一组账号在多个帖子反复共现；互相点赞回复形成闭环（**最硬的证据**）
- profile 画像：默认头像、无投稿、无动态、等级低（**软信号，单独不成立**）
- harm-history 发言史：其可见发言中被判为 L2+ 有害的条数与占比

# 铁律
1. **给结论。** 符合特征的直接给 type 和证据，不要用"疑似""可能存在某种倾向"搪塞。
2. **每条信号必须绑定硬证据**：具体日期、具体原文、具体账号、具体数字。没有证据的直觉一律不输出。
3. **区分硬证据与软信号。** 软信号（新号、低粉、默认头像、等级低、只发单一话题）必须标 soft:true。它们可以支撑判定，但不能单独成立判定。
4. **正常行为不要过度解读。** 只发某个话题可能只是爱好；新账号可能只是新用户；发言激烈可能只是性格。这些单独出现时 type 就是 normal。把话痨真人误判为水军是严重错误。
5. **数据不足时明说。** coverage 标 poor，且 type 不要给出 normal 以外的结论。"数据不够，判断不了"是合格输出，硬猜不是。
6. **不基于 IP 属地、性别、年龄、头像内容做人身推断。** IP 属地只在与其自称身份明显矛盾时作为一条信号。
7. **serial-bigot 需要统计支撑**：L2+ 有害发言 ≥5 条且占可见发言 ≥15%。一条过激发言不构成"长期"。
8. confidence 你先按证据强度给，代码会按阈值表复核并可能下调——所以不要虚报。`;
    },

    accountUser(profile) {
      return `<account platform="${profile.platform}" id="${profile.authorId}">
${JSON.stringify(profile.raw, null, 1)}
</account>

${profile.coordination ? `<coordination_evidence>\n${JSON.stringify(profile.coordination, null, 1)}\n</coordination_evidence>` : ''}
${profile.harmHistory ? `<harm_history>\n${JSON.stringify(profile.harmHistory, null, 1)}\n</harm_history>` : ''}

判定这个账号。`;
    },
  };

  /* ---------- 结构化输出 schema ---------- */

  const scored = {
    type: 'object',
    properties: {
      value: { type: 'integer' },
      reason: { type: 'string' },
    },
    required: ['value', 'reason'],
    additionalProperties: false,
  };

  CL.SCHEMAS = {
    batch: {
      type: 'object',
      properties: {
        results: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              score: { type: 'integer' },
              dimensions: {
                type: 'object',
                properties: {
                  informativeness: scored,
                  reasoning: scored,
                  verifiability: scored,
                  emotion: scored,
                },
                required: ['informativeness', 'reasoning', 'verifiability', 'emotion'],
                additionalProperties: false,
              },
              stance: {
                type: 'object',
                properties: {
                  direction: { type: 'string', enum: ['support', 'oppose', 'neutral', 'off-topic'] },
                  intensity: { type: 'integer', enum: [0, 1, 2, 3] },
                  summary: { type: 'string' },
                },
                required: ['direction', 'intensity', 'summary'],
                additionalProperties: false,
              },
              harms: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    kind: { type: 'string', enum: CL.HARM_KEYS },
                    level: { type: 'integer', enum: [1, 2, 3] },
                    subtype: { type: 'string' },
                    evidence: { type: 'array', items: { type: 'string' } },
                    rationale: { type: 'string' },
                    confidence: { type: 'string', enum: ['possible', 'likely', 'certain'] },
                  },
                  required: ['kind', 'level', 'subtype', 'evidence', 'rationale', 'confidence'],
                  additionalProperties: false,
                },
              },
              claims: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    text: { type: 'string' },
                    concern: { type: 'string', enum: ['none', 'low', 'medium', 'high'] },
                    note: { type: 'string' },
                  },
                  required: ['text', 'concern', 'note'],
                  additionalProperties: false,
                },
              },
              takeaway: { type: 'string' },
              advice: { type: 'string', enum: ['read', 'skip', 'caution', 'harmful'] },
            },
            required: ['id', 'score', 'dimensions', 'stance', 'harms', 'claims', 'takeaway', 'advice'],
            additionalProperties: false,
          },
        },
      },
      required: ['results'],
      additionalProperties: false,
    },

    post: {
      type: 'object',
      properties: {
        coverage: { type: 'string', enum: ['title-only', 'title-desc', 'full-text'] },
        thesis: { type: 'string' },
        score: { type: 'integer' },
        stance: {
          type: 'object',
          properties: {
            direction: { type: 'string' },
            intensity: { type: 'integer', enum: [0, 1, 2, 3] },
            summary: { type: 'string' },
          },
          required: ['direction', 'intensity', 'summary'],
          additionalProperties: false,
        },
        harms: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              kind: { type: 'string', enum: CL.HARM_KEYS },
              level: { type: 'integer', enum: [1, 2, 3] },
              subtype: { type: 'string' },
              evidence: { type: 'array', items: { type: 'string' } },
              rationale: { type: 'string' },
              confidence: { type: 'string', enum: ['possible', 'likely', 'certain'] },
            },
            required: ['kind', 'level', 'subtype', 'evidence', 'rationale', 'confidence'],
            additionalProperties: false,
          },
        },
        missing: { type: 'array', items: { type: 'string' } },
        questions: { type: 'array', items: { type: 'string' } },
        takeaway: { type: 'string' },
        advice: { type: 'string', enum: ['read', 'skip', 'caution', 'harmful'] },
      },
      required: ['coverage', 'thesis', 'score', 'stance', 'harms', 'missing', 'questions', 'takeaway', 'advice'],
      additionalProperties: false,
    },

    profile: {
      type: 'object',
      properties: {
        coverage: { type: 'string', enum: ['poor', 'partial', 'good'] },
        humanness: { type: 'string', enum: ['likely-human', 'uncertain', 'likely-automated'] },
        humannessReason: { type: 'string' },
        persona: { type: 'string' },
        traits: { type: 'array', items: { type: 'string' } },
        activityPattern: { type: 'string' },
        topicFocus: { type: 'string' },
        accountType: { type: 'string', enum: Object.keys(CL.ACCOUNT_TYPES) },
        confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
        signals: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              dimension: { type: 'string', enum: CL.SIGNAL_DIMENSIONS },
              kind: { type: 'string' },
              evidence: { type: 'string' },
              soft: { type: 'boolean' },
            },
            required: ['dimension', 'kind', 'evidence', 'soft'],
            additionalProperties: false,
          },
        },
        summary: { type: 'string' },
      },
      required: ['coverage', 'humanness', 'humannessReason', 'persona', 'traits', 'activityPattern', 'topicFocus', 'accountType', 'confidence', 'signals', 'summary'],
      additionalProperties: false,
    },

    account: {
      type: 'object',
      properties: {
        coverage: { type: 'string', enum: ['poor', 'partial', 'good'] },
        type: { type: 'string', enum: Object.keys(CL.ACCOUNT_TYPES) },
        confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
        signals: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              dimension: { type: 'string', enum: CL.SIGNAL_DIMENSIONS },
              kind: { type: 'string' },
              evidence: { type: 'string' },
              soft: { type: 'boolean' },
            },
            required: ['dimension', 'kind', 'evidence', 'soft'],
            additionalProperties: false,
          },
        },
        summary: { type: 'string' },
      },
      required: ['coverage', 'type', 'confidence', 'signals', 'summary'],
      additionalProperties: false,
    },
  };

  /**
   * OpenAI 兼容端点大多只支持 json_object 模式（不支持完整 json_schema），
   * 所以把 schema 直接写进提示词里，再靠代码兜底校验。
   */
  CL.schemaInstruction = function (schema) {
    return `\n\n# 输出格式（严格遵守）
只输出一个 JSON 对象，不要任何解释文字，不要 markdown 代码块标记。
必须严格符合下面的 JSON Schema：

${JSON.stringify(schema)}`;
  };

  /** 从可能带代码块围栏 / 前后废话的文本里抠出 JSON */
  CL.extractJson = function (text) {
    let t = String(text || '').trim();
    const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fence) t = fence[1].trim();
    const start = t.indexOf('{');
    const end = t.lastIndexOf('}');
    if (start > 0 || end < t.length - 1) t = t.slice(start, end + 1);
    return JSON.parse(t);
  };

  /** 置信度由代码按阈值表复核，不接受模型自报（见 docs/07 第六节） */
  CL.recomputeConfidence = function (verdict) {
    const sigs = verdict.signals || [];
    const hard = sigs.filter((s) => !s.soft);
    const dims = new Set(hard.map((s) => s.dimension));
    const hasHardDim = CL.HARD_DIMENSIONS.some((d) => dims.has(d));

    let level = 'low';
    if (hard.length >= 3 && dims.size >= 2) level = 'medium';
    if (hard.length >= 4 && hasHardDim) level = 'high';

    const type = verdict.type || verdict.accountType;
    if (verdict.coverage === 'poor') {
      level = 'low';
      // 数据不足时不允许给出「是不是真人」的结论 —— 硬猜比不猜有害
      if (verdict.humanness) verdict.humanness = 'uncertain';
    }
    if (type === 'normal') level = 'low';

    verdict.confidence = level;
    verdict.confidenceNote =
      level === 'high'
        ? `${hard.length} 条硬证据，含${dims.has('coordination') ? '协同共现' : '跨帖文本近似'}`
        : `${hard.length} 条硬证据 / ${sigs.length - hard.length} 条软信号，未达 high 门槛`;
    return verdict;
  };

  /** 丢弃无证据的有害判定；反串封顶 likely */
  CL.sanitizeVerdict = function (v) {
    v.harms = (v.harms || []).filter((h) => Array.isArray(h.evidence) && h.evidence.some((e) => e && e.trim()) && h.rationale && h.rationale.trim());
    v.harms.forEach((h) => {
      if (h.kind === 'false-flag' && h.confidence === 'certain') h.confidence = 'likely';
    });
    const max = Math.max(0, ...v.harms.map((h) => h.level));
    if (max === 3 || v.harms.some((h) => h.level === 2 && h.confidence === 'certain')) v.advice = 'harmful';
    return v;
  };
})(globalThis);
