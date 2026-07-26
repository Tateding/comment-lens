# 03 Data Model

A platform-agnostic unified structure — each adapter maps site-specific data onto this.

```ts
type Platform = 'bilibili' | 'xiaohongshu';

/** Main post: video / note */
interface Post {
  platform: Platform;
  id: string;              // platform-native ID (BV number / note ID)
  url: string;
  title: string;
  body?: string;           // video description / note body
  author: AuthorRef;
  publishedAt?: number;
  stats: { like?: number; comment?: number; favorite?: number; view?: number };
  tags?: string[];
}

interface AuthorRef {
  id: string;
  name: string;
  avatar?: string;
  profileUrl: string;
  /** Platform-native badges: verification, level, IP location, etc. — kept as-is */
  badges?: Record<string, string | number | boolean>;
}

interface Comment {
  platform: Platform;
  id: string;
  postId: string;
  parentId?: string;       // nested reply
  author: AuthorRef;
  text: string;
  publishedAt?: number;
  likes?: number;
  replyCount?: number;
  ipLocation?: string;     // both platforms expose this; an important stance-judgment signal
  isPinned?: boolean;
  isAuthorReply?: boolean; // reply from the uploader/poster themselves
}
```

## Analysis result

```ts
interface Verdict {
  commentId: string;
  contentHash: string;     // part of the cache key; body edits force a recompute
  model: string;
  analyzedAt: number;
  tier: 'local' | 'batch' | 'deep';

  /** 0-100 overall value score; determines the UI badge color */
  score: number;

  dimensions: {
    informativeness: Scored;
    reasoning: Scored;         // argument quality
    verifiability: Scored;     // fact-checkability
    emotion: Scored;           // emotional intensity / hostility (higher = more emotional)
  };

  /** Stance: descriptive only, never a value judgment */
  stance: {
    /** Direction relative to the main post's topic */
    direction: 'support' | 'oppose' | 'neutral' | 'off-topic';
    /** 0-3, 0 = strictly on the facts, 3 = extreme and one-sided */
    intensity: 0 | 1 | 2 | 3;
    /** One-sentence description of what stance this comment is arguing from */
    summary: string;
  };

  /** Checkable claims */
  claims: Array<{
    text: string;                       // the claim, verbatim
    type: 'number' | 'causal' | 'quote' | 'event' | 'other';
    concern: 'none' | 'low' | 'medium' | 'high';
    note: string;                       // why it's suspect / how to verify it
  }>;

  /** Logical fallacies */
  fallacies: Array<{ type: string; evidence: string }>;

  /** ★ Harmful-content verdict — see doc 07 for the standard */
  harms: Harm[];

  /** One-sentence conclusion, the main text on the UI card */
  takeaway: string;
  /** Recommendation: worth reading / can skip / treat with caution / harmful */
  advice: 'read' | 'skip' | 'caution' | 'harmful';
}

type HarmKind =
  | 'discrimination'
  | 'incitement'
  | 'false-flag'
  | 'anti-intellectual'
  | 'scam' | 'ad' | 'content-farm' | 'porn-lead' | 'violence' | 'harassment';

interface Harm {
  kind: HarmKind;
  /** 1 = mild, 2 = clear-cut, 3 = severe — see per-category grading in doc 07 */
  level: 1 | 2 | 3;
  /** Subtype, e.g. discrimination's 'region' | 'gender' | 'disability' ... */
  subtype?: string;
  /** ★ Required: verbatim evidence, validated client-side — an empty array discards the whole verdict */
  evidence: string[];
  /** Why it qualifies for this category, and why it doesn't fall on the other side of the boundary line */
  rationale: string;
  /** false-flag is always possible/likely, never certain */
  confidence: 'possible' | 'likely' | 'certain';
}

interface Scored {
  value: number;      // 0-100
  reason: string;     // required, one-sentence justification
  quotes?: string[];  // verbatim excerpts, highlighted when "View evidence" is clicked
}
```

## Account profile

```ts
interface AuthorProfile {
  platform: Platform;
  authorId: string;
  fetchedAt: number;
  /** Whatever raw fields are actually obtainable — varies by platform, missing = undefined */
  raw: {
    registeredAt?: number;
    followers?: number;
    following?: number;
    postCount?: number;
    totalLikes?: number;
    verified?: string;
    level?: number | string;
    ipLocation?: string;
    recentItems?: Array<{ title: string; publishedAt?: number; url: string }>;
  };
}

/** ★ Account judgment: renders a verdict — standard and thresholds in doc 07, section 6 */
interface AccountVerdict {
  authorId: string;
  platform: Platform;
  /** Data completeness; naturally low on Xiaohongshu — `poor` forbids confidence above `medium` */
  coverage: 'poor' | 'partial' | 'good';

  type: 'commercial' | 'brigading' | 'anti-fan' | 'scam'
      | 'content-farm' | 'serial-bigot' | 'harasser' | 'normal';

  /** Threshold is decided by code, not left to the model's discretion */
  confidence: 'low' | 'medium' | 'high';

  signals: Array<{
    dimension: 'time' | 'text' | 'distribution' | 'coordination' | 'profile' | 'harm-history';
    kind: string;         // e.g. 'burst-after-dormancy' | 'cross-post-similarity'
    /** Hard evidence tied to a specific date/text/account ID; soft signals are marked soft:true */
    evidence: string;
    soft?: boolean;
  }>;

  /** serial-bigot-specific stats */
  harmHistory?: {
    scanned: number;      // visible posts scanned
    flagged: number;      // of which judged L2+
    ratio: number;
    topKinds: HarmKind[];
  };

  /** One-sentence conclusion */
  summary: string;
}
```

## Cache keys

```
verdict:{platform}:{commentId}:{contentHash.slice(0,8)}
profile:{platform}:{authorId}          // TTL 7 days
panorama:{platform}:{postId}:{commentCount}
```

`contentHash` is the first 8 characters of a SHA-1 of the comment body — an edited body
naturally invalidates it.
