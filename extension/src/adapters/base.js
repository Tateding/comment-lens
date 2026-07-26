/* Adapter 公共工具。
 * 设计原则：尽量不依赖平台的 class 名（会随改版失效），
 * 优先靠「结构特征」定位 —— 指向用户主页的 <a> 一定存在，IP 属地文案格式一定稳定。
 */
(function (g) {
  const CL = (g.CL = g.CL || {});

  CL.dom = {
    /** 穿透 Shadow DOM 递归收集所有元素（B站评论区是 Web Component，必须穿透）。
     *
     * 关键点：起点 root 自己如果就是个 shadow host（比如单条评论的
     * <bili-comment-thread-renderer>，浅层没有任何子元素，内容全在它自己的
     * shadow root 里），必须在开始遍历前先把 root 自己的 shadowRoot 也塞进去 ——
     * 否则下面的循环只检查"遍历途中遇到的子元素"有没有 shadow root，
     * root 自己永远不会被检查，导致对着一个空壳节点递归，一个子孙都找不到。 */
    deepAll(root = document, limit = 20000) {
      const out = [];
      const stack = [root];
      if (root?.shadowRoot) stack.push(root.shadowRoot);
      while (stack.length && out.length < limit) {
        const node = stack.pop();
        const children = node.children || [];
        for (const el of children) {
          out.push(el);
          if (el.shadowRoot) stack.push(el.shadowRoot);
          stack.push(el);
        }
      }
      return out;
    },

    /** 在（可能含 shadow 的）子树里找匹配 selector 的元素 */
    deepQuery(root, selector) {
      const direct = root.querySelector?.(selector);
      if (direct) return direct;
      for (const el of this.deepAll(root, 3000)) {
        if (el.matches?.(selector)) return el;
      }
      return null;
    },

    deepQueryAll(root, selector) {
      const set = new Set(root.querySelectorAll?.(selector) || []);
      for (const el of this.deepAll(root, 20000)) {
        if (el.matches?.(selector)) set.add(el);
      }
      return [...set];
    },

    /** 局部文本抽取：只走子节点递归，明确跳过 <style>/<script>
     *  —— Web Component 几乎都会在自己 shadow root 里塞一个 <style> 做样式隔离，
     *  用 .textContent 会把这段 CSS 原文一起拼进来（实测一条评论能因此从一百多字符
     *  膨胀到 9000+）。这里不用 .textContent，自己走 childNodes 过滤。 */
    _localText(node) {
      let t = '';
      for (const child of node.childNodes || []) {
        if (child.nodeType === 3) t += child.textContent;
        else if (child.nodeType === 1 && child.tagName !== 'STYLE' && child.tagName !== 'SCRIPT') t += this._localText(child);
      }
      return t;
    },

    /** 穿透 shadow 的文本内容，自动跳过样式表文本。
     *
     * 跟 deepAll 同一个坑：下面的循环只给"遍历途中遇到的子元素"检查 shadowRoot，
     * 起点 root 自己的 shadow 内容会被漏掉 —— 对着一个自己就是 shadow host、
     * 且它 shadow 里第一层就是纯文本 div（没有再套一层 shadow host）的节点调用时，
     * root 自己的这层内容永远拿不到，返回空字符串。必须在循环之前单独吃一次。 */
    deepText(root) {
      if (!root) return '';
      let t = this._localText(root);
      if (root.shadowRoot) t += ' ' + this._localText(root.shadowRoot);
      for (const el of this.deepAll(root, 3000)) {
        if (el.shadowRoot) t += ' ' + this._localText(el.shadowRoot);
      }
      return t.replace(/\s+/g, ' ').trim();
    },

    firstNumber(s) {
      const m = String(s || '').match(/(\d+(?:\.\d+)?)\s*(万|w|k)?/i);
      if (!m) return 0;
      let n = parseFloat(m[1]);
      if (/万|w/i.test(m[2] || '')) n *= 10000;
      if (/k/i.test(m[2] || '')) n *= 1000;
      return Math.round(n);
    },

    ipLocation(text) {
      const m = String(text || '').match(/IP\s*属地[:：]?\s*([一-龥]{2,10})/);
      return m ? m[1] : undefined;
    },
  };

  CL.hash = function (s) {
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
    return h.toString(36);
  };

  CL.adapters = {};
  CL.pickAdapter = function (url = location.href) {
    return Object.values(CL.adapters).find((a) => a.match(new URL(url))) || null;
  };
})(globalThis);
