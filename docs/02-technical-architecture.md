# 02 Technical Architecture

## 1. Why a browser extension

Both platforms require a logged-in session and have anti-bot measures in place. Comparing the
options:

| Form factor | Data-fetching difficulty | Compliance | UX |
|---|---|---|---|
| Standalone scraper + website | High (has to get past anti-bot measures, maintain a cookie pool) | Poor — clearly violates ToS | Disjointed, requires copy-pasting links |
| Tampermonkey userscript | Medium | Good | Can't safely store an API key, no background capability |
| **Browser extension (MV3)** | **Low (reuses the user's existing session)** | **Good (only reads what the user can already see)** | **In-place display, the smoothest option** |

Conclusion: an MV3 extension. We only ever analyze what the user can already see — this is
simultaneously the path of least technical resistance and the only one that's actually
defensible on compliance grounds.

## 2. Module structure

```
comment-lens/
├─ extension/
│  ├─ manifest.json          # MV3
│  ├─ src/
│  │  ├─ content/            # injected into the page
│  │  │  ├─ index.ts         # entry point, routes to an adapter by host
│  │  │  ├─ ui/              # Preact components: badges, detail card, sidebar, profile panel
│  │  │  └─ mount.ts         # Shadow DOM mounting, isolates the extension's own styles
│  │  ├─ adapters/           # ★ the site-adapter layer — the only place coupled to a platform
│  │  │  ├─ types.ts         # the SiteAdapter interface
│  │  │  ├─ bilibili.ts
│  │  │  └─ xiaohongshu.ts
│  │  ├─ background/         # service worker: model calls, caching, quota
│  │  │  ├─ llm/             # provider abstraction (anthropic / openai-compatible)
│  │  │  ├─ pipeline.ts      # the screen → batch → deep three-tier pipeline
│  │  │  └─ store.ts         # Dexie / IndexedDB
│  │  ├─ core/               # platform-agnostic: scoring schema, prompt templates, local rules
│  │  └─ options/            # the options page
│  └─ vite.config.ts
├─ server/                   # optional self-hosted relay (protects the key + shared cache)
└─ docs/
```

**Key design decision: the `SiteAdapter` interface.** All platform-specific differences are
absorbed into an adapter; everything above that layer only ever sees the unified data model
(see [doc 03](03-data-model.md)). Adding a new site means writing one adapter — nothing else
changes.

```ts
interface SiteAdapter {
  id: 'bilibili' | 'xiaohongshu';
  match(url: URL): boolean;
  /** Extract the main post */
  extractPost(): Promise<Post>;
  /** Extract currently-loaded comments; supports incremental updates via a callback as the user scrolls/paginates */
  extractComments(onBatch: (c: Comment[]) => void): Promise<void>;
  /** Locate a given comment's DOM anchor, used to attach its badge */
  anchorOf(commentId: string): HTMLElement | null;
  /** The author's profile URL */
  profileUrl(authorId: string): string;
  /** Fetch an author's public profile data (used for account judgment) */
  fetchAuthorProfile(authorId: string): Promise<AuthorProfile>;
}
```

## 3. Data-fetching approach for both sites

Principle: **prefer reusing requests the page itself already makes, or data already embedded in
the page; fall back to a public API; DOM extraction is the last resort**. Never forge a
signature to bypass anti-bot protection — if an endpoint needs a signature, go through the DOM
instead.

### Bilibili (easiest)
- Main post: video info is embedded in `__INITIAL_STATE__`, or available via
  `/x/web-interface/view`
- Comments: use the comment endpoint the page itself is already calling (the `/x/v2/reply/...`
  family, now wbi-signed). **Implementation: don't sign anything ourselves — instead, hook
  `fetch`/`XHR` in the content script and passively capture the comment responses the page
  requests on its own.** This means data arrives naturally as the user scrolls/paginates, with
  zero anti-bot risk.
- Author profile: `space.bilibili.com/{mid}`; the uploads/activity feed uses the same passive-
  capture approach with a DOM fallback
- Anchoring: comments have moved to Web Components like `<bili-comment-thread-renderer>`, which
  **requires Shadow DOM traversal** (recursive `shadowRoot` queries) — this was the main
  technical risk going into M1

### Xiaohongshu (hardest)
- The API requires `x-s`/`x-t` request signing, which we **explicitly do not reverse-engineer**
- Approach: pure DOM extraction plus a `MutationObserver` following the virtualized list
- Profile data is limited — account judgment can only obtain: post count, follower count, total
  likes, and the titles/timestamps of visible posts
- Profile-judgment confidence is therefore inherently lower; the UI must state plainly that
  "limited information is available on this platform"

> **Task to verify before writing any code (required before M1)**: DOM selectors and API fields
> for both sites can change at any time. Everything above is a design direction, not a verified
> fact — test each one against the live site before implementing, and record findings in
> `docs/adapters-notes.md`. Every adapter must be written so that "selectors live in one
> constants block at the top of the file, and a broken selector degrades gracefully instead of
> crashing."

## 4. Model integration

```
content script ──postMessage──> background SW ──> LLMProvider ──> Anthropic API
                                     │
                                     └──> IndexedDB cache (a hit skips the request entirely)
```

- Provider abstraction: `anthropic` (default) / `openai-compatible` (for domestic Chinese models)
- Default models: `claude-sonnet-5` for batch analysis, `claude-opus-5` for account profiling and
  deep single-item review
- All calls go through the background service worker — **the API key never enters the content
  script** (which page JS can read)
- Batching: pack 20–30 comments per request with structured output, to amortize cost
- Retries on failure: exponential backoff, max 2 attempts; 30s timeout

### Optional self-hosted relay server
For users who'd rather not manage their own key: point the extension at a self-hosted Node
service (Hono + SQLite) that centrally holds the key, shares analysis cache across users (a
popular comment only needs to be scored once, ever), and applies rate limiting.
**Deferred to M6 — M1 through M5 are entirely local, no server involved.**

## 5. Performance constraints

- The injected script's first-load payload should stay under 100KB gzipped
- Badges render off a single root node with absolute positioning — no separate shadow root per
  comment
- Comment extraction is throttled to 300ms; the virtualized list uses `IntersectionObserver` so
  only in-viewport comments are processed
- Analysis concurrency is capped at 3, to avoid tripping API rate limits
