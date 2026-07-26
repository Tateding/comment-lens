/* 在页面主世界里捕获 B站自己已经请求到的评论响应。
 * Content script 的默认隔离世界看不到页面 JS 的 fetch/XHR monkey patch，
 * 所以这个文件通过 manifest 的 world: MAIN 在 document_start 运行。
 */
(function () {
  if (window.__COMMENT_LENS_BILI_HOOK__) return;
  window.__COMMENT_LENS_BILI_HOOK__ = true;

  const SOURCE = 'CommentLens:BiliHook';
  // 注意：真实请求形如 /x/v2/reply?oid=... 或 /x/v2/reply/wbi/main?oid=...，
  // "reply" 后面紧跟的是 "?" 或 "/"，不能要求必须有尾部斜杠 —— 之前那版漏掉了非 wbi 的形态。
  const isReplyUrl = (url) => /\/x\/v2\/reply(\/|$|\?|\/wbi)/.test(String(url || ''));
  const MARK = 'data-cl-payload'; // MAIN 世界和隔离世界唯一能共享的东西是 DOM，不是 window 上的自定义属性

  function emit(url, payload) {
    if (!payload || typeof payload !== 'object') return;
    // postMessage 是即发即弃、没有重放：如果隔离世界的监听器还没挂上，这条就永久丢了。
    // 所以先把 payload 挂到一个隐藏 DOM 节点上兜底 —— 隔离世界起来后会先扫一遍这些节点，
    // 之后再靠 postMessage 走实时通道。两条路径都指向同一个 ingestReplyPayload。
    try {
      const el = document.createElement('script');
      el.type = 'application/json';
      el.setAttribute(MARK, '1');
      el.textContent = JSON.stringify(payload);
      document.documentElement.appendChild(el); // 固定挂在 <html> 直接子节点上，隔离世界那边监听范围可以收窄到不用 subtree
    } catch (_) {}
    window.postMessage({ source: SOURCE, type: 'reply', url: String(url || ''), payload }, '*');
  }

  if (typeof window.fetch === 'function') {
    const rawFetch = window.fetch;
    window.fetch = async function (...args) {
      const res = await rawFetch.apply(this, args);
      const url = args[0]?.url || args[0];
      if (isReplyUrl(url)) {
        try {
          res
            .clone()
            .json()
            .then((j) => emit(url, j))
            .catch(() => {});
        } catch (_) {}
      }
      return res;
    };
  }

  const XHR = window.XMLHttpRequest;
  if (XHR?.prototype) {
    const rawOpen = XHR.prototype.open;
    const rawSend = XHR.prototype.send;

    XHR.prototype.open = function (method, url, ...rest) {
      this.__clUrl = url;
      return rawOpen.call(this, method, url, ...rest);
    };

    XHR.prototype.send = function (...args) {
      if (isReplyUrl(this.__clUrl)) {
        this.addEventListener('load', () => {
          try {
            const text = this.responseType && this.responseType !== 'text' ? '' : this.responseText;
            if (text) emit(this.__clUrl, JSON.parse(text));
          } catch (_) {}
        });
      }
      return rawSend.apply(this, args);
    };
  }
})();
