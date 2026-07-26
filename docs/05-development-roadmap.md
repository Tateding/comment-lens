# 05 Development Roadmap

Principle: **get the experience right on one platform first, then replicate sideways.**
Bilibili first (easiest to get comment data from, most representative comment sections).

---

## M0 Skeleton (0.5 day)
- Scaffold an MV3 extension with Vite + TS + Preact + CRXJS, loadable into Chrome
- Mount a "hello" badge onto an arbitrary Bilibili comment via Shadow DOM
- The options page can store an API key (`chrome.storage.local`)
- The background worker can successfully make one Anthropic API call and pass the result back
  to the content script

**Acceptance**: see your own injected badge on a Bilibili video page; clicking it pops up
whatever text the model returned.

---

## M1 Bilibili single-comment analysis (2–3 days) ★ core milestone
- `bilibili.ts` adapter: fetch interception to capture the comment API + Shadow DOM traversal
  to locate anchors
- Tier 0 local rules
- Tier 1 batch analysis + structured output + IndexedDB cache
- **Harmful-content categories land**: discrimination / incitement / anti-intellectualism /
  scam / covert advertising (false-flag deferred to M3 — it only makes sense with account
  history data)
- Value badge + harm tag dual marking + hover detail card (dimensions + harm verdict +
  highlighted original-text evidence)
- An "Analyze this page" button — no automatic spend

**Acceptance**: open any controversial video with 500+ comments, click the button once, every
visible comment has a score within 30 seconds. Obvious regional slurs, gender-war bait, and
"all experts are liars"-style posts are accurately flagged with clickable evidence.
High-quality non-mainstream comments aren't systematically scored low or mislabeled as harmful.

**Risk**: Bilibili's Web Component + Shadow DOM setup is the biggest unknown — verifying the
anchor approach is the first thing to do when M1 starts.

---

## M2 Panorama + harmful-content aggregation + quality calibration (3 days) ★ decides whether the product is trustworthy
- Sidebar: stance distribution, points of agreement, type of disagreement, buried good
  comments, noise ratio
- **F4b full-page harmful-content scan**: aggregate counts by category with jump-to-comment
- **Coordination detection (page-level)**: pairwise text similarity + publish-time clustering
  among same-page comments, to surface suspected same-batch accounts — this is the evidence
  source for M3's account judgment
- `eval/benchmark.jsonl`, a **150-item labeled set** (positive samples + five adversarial
  categories, see doc 04 section 6) + a scoring script
- A user "this verdict is wrong" feedback button

**Acceptance (hard gate — must pass before M3 starts)**:
- Harmful-content recall > 75%
- **Any of the five adversarial-sample categories exceeding an 8% false-positive rate fails
  this milestone**
- Stance-bias test: the same argument with stance flipped scores within 8 points

---

## M3 Account judgment + false-flag detection (3 days)
- The "check this person" button (two tiers: navigate, and AI judgment)
- Bilibili author profile data collection (uploads, activity feed, comment history, time
  distribution)
- **Cross-post coordination detection**: extend M2's same-page co-occurrence check to the
  local history store (accumulated only from pages the user has actually browsed, never
  actively crawled)
- False-flag detection (depends on an account's stance history; caps out at possible/likely)
- The `AccountVerdict` panel; confidence is recomputed by code against the threshold table
- Local blocklist and auto-collapse
- Verdict results cached for 7 days

**Acceptance**:
- Test 10 known accounts each of: marketing/shill accounts, brigading accounts, and normal
  chatty users. The first two categories should reach confidence ≥ medium with listable hard
  evidence; the third should be judged normal
- **A normal user being judged `high` is treated as a serious bug — go back and retune the
  thresholds**
- Accounts with thin data correctly output "can't determine" rather than guessing

---

## M4 Xiaohongshu support (2 days)
- `xiaohongshu.ts`: pure DOM + MutationObserver + virtualized-list handling
- Degraded UI for thin data (clearly states "limited information available on this platform,
  profile confidence is low")

**Acceptance**: note-page comments get scored; the profile panel correctly shows
`coverage=poor` instead of a hardcoded conclusion.

---

## M5 Polish and cost (1.5 days)
- Token-spend tracking and a budget cap
- Optional self-hosted server (relay + shared cache)
- Export: turn the current page's analysis results into Markdown
- Keyboard shortcuts, display density, dark mode
- Multi-provider support (OpenAI-compatible endpoints, to make cheaper domestic-model use easy)

---

## Total
About 12 working days. It's usable daily right after M1; M2/M3 are where the product's real
value lives.

## Actual progress (against the real implementation)
The milestones above were the early plan. The extension actually built lives in `extension/`,
and its completed core capabilities are: main-post analysis, per-comment harmful-content
judgment, account judgment (including cross-tab cumulative data collection), nested-reply
expansion analysis, comment-section panorama, Bilibili's dual Shadow-DOM-traversal +
network-capture path, and multi-provider support (OpenRouter/DeepSeek/Zhipu/Ollama and others).
The tech choice ended up being zero-build plain-JS content scripts + `chrome.storage.local`
rather than TS/Vite/Preact/Dexie — see the root README for details.

## Ongoing work beyond the milestones
- **Adapter monitoring**: a redesign on either site can break data extraction; record selectors
  in `docs/adapters-notes.md`, and make sure a broken adapter degrades to "not supported on
  this page yet" instead of a blank screen
- **Prompt iteration**: every time 20 "score was wrong" user reports come in, re-run the
  benchmark set and retune
