# 06 Compliance and Risk

## 1. Platform terms — the hard lines

Both platforms' user agreements prohibit automated bulk scraping. This project's compliance
footing is: **it's a reading aid, not a scraper.** That constraint is written directly into the
code:

| Does | Doesn't |
|---|---|
| Only processes content already loaded in the user's current browser | Actively paginate to pull an entire comment section |
| Passively intercepts requests the page makes on its own | Forge a signature to call a private endpoint |
| Requests an author's profile only when the user clicks a button | Bulk-iterate a list of users in the background |
| Stores results locally | Build a site-wide comment database and serve it externally |
| — | Break CAPTCHAs, evade anti-bot measures, rotate accounts |

**Hardcoded limits**: author-profile requests ≤ 1 per 5 seconds; a 500-comment cap per page
extraction; no cross-site request is ever made without user interaction.

## 2. The biggest product risk: false positives

This product renders verdicts — discrimination, incitement, anti-intellectualism, shills, all
labeled explicitly. So the risk isn't "does it dare to judge," it's **judging wrong.**

False positives are lethal for a purely product-level reason: a tool that labels fierce-but-
legitimate criticism as incitement, dissent as anti-intellectual, or a chatty user as a shill
will immediately lose the user's trust in **all** of its verdicts, including the 90% it got
right. Accuracy isn't a moral metric here — it's a retention metric.

### Defenses (all testable, none relying on good intentions)
1. **The boundary-line layer**: every harm category first defines "what it is not," and the
   model must explain why a given case falls on this side of the line (see
   [doc 07](07-harmful-content-taxonomy.md)). A verdict that can't produce this explanation is
   discarded outright.
2. **The evidence layer**: any verdict without verbatim text evidence is never shown — enforced
   client-side.
3. **The threshold layer**: an account verdict of `high` requires ≥4 independent signals
   including at least one hard-evidence dimension; confidence is recomputed by code, never
   self-reported by the model. Soft signals (new account/low followers/default avatar) can
   never reach `high` alone.
4. **The epistemic layer**: false-flag verdicts cap out at `likely`, since they require
   guessing someone else's intent. Outputting "can't determine" when data is thin is a valid
   result.
5. **The evaluation layer**: in M2, any of the five adversarial-sample categories exceeding an
   8% false-positive rate blocks shipping; in M3, a normal user being judged `high` is treated
   as a serious bug and sent back for retuning.

## 2b. Tool boundaries (one rule, and it's a matter of logical consistency)

No bulk list export, no one-click organized reporting, no shareable "callout cards." This tool
defines "calling for a pile-on" as the highest-severity (L3) harm — if it itself provided a way
to organize a pile-on, its own judgment standard would stop being credible. A local blocklist
with auto-collapse is fine: it only changes what you personally see, and never takes any
outward-facing action.

## 3. AI hallucination risk

- **No factual assertions.** Without retrieval capability, a model "debunking" something is
  itself a form of misinformation. M1 through M6 only ever output "this claim needs
  verification, and here's why it's suspicious."
- If retrieval is added in the future, source links must be shown, and "retrieved" must be
  visually distinguished from "the model just knows this."
- Structured output + schema validation; a parse failure means nothing is shown, not a guess.

## 4. Stance-bias risk (the #1 threat to harmful-content judgment)

Models carry stance skew inherited from their training distribution. Applied to harmful-content
judgment, the consequences are far worse than for value scoring: it can end up labeling "an
opinion I disagree with" as discrimination or anti-intellectualism, turning the product into an
**AI-certified correct opinion** — more harmful than the comment section it was meant to police.

**Countermeasures**:
1. The stance-bias test from [doc 04](04-ai-analysis-design.md) is a hard acceptance
   requirement, re-run every time the prompt changes: the same argument with stance flipped
   scoring more than 8 points apart fails.
2. A **mirror test** is applied to harm verdicts specifically: the same attack structure aimed
   at the opposite group must get the same severity rating. For example, an isomorphic insult
   aimed at men vs. at women getting different severities means the classifier is picking
   sides, and it must be fixed.
3. Doc 07's per-category "boundary line" tables exist for exactly this purpose — the model must
   argue which side of the line a case falls on.

## 5. Privacy

- Comment text is sent to whichever model API the user configures — the options page must
  disclose this clearly and get user confirmation the first time it's enabled
- No collection of the user's own browsing history, no telemetry of any kind (unless the user
  explicitly opts in)
- No cross-platform identity linking
- All caching is local (`chrome.storage.local`), with a one-click clear option

## 6. Cost

Rough math: about 80 input tokens + 120 output tokens per comment; a 300-comment page through
Sonnet is roughly 60K tokens, putting a single page's analysis cost at a few cents. Cost
controls:

1. Manual triggering by default — no automatic analysis
2. Tier 0 local pre-filtering removes pure-emoji/copypasta comments first (usually cuts
   30–40%)
3. Result caching — reopening a popular video a second time is nearly free
4. A monthly budget cap on the options page; once exceeded, it falls back to Tier 0 only

## 7. Technical risk

| Risk | Impact | Mitigation |
|---|---|---|
| Bilibili Shadow DOM anchor location | Blocks M1 | Verify on day one of M1; fall back to a coordinate-overlay approach if it fails |
| Either site redesigning | Sudden feature breakage | Selectors centralized in a constants block; a broken selector degrades to a notice, never a crash or blank screen |
| Xiaohongshu's virtualized list | Misaligned badges | `IntersectionObserver` + repositioning, recomputed on scroll |
| MV3 service worker getting reclaimed | Long tasks interrupted | Small batched requests, state stored locally, resumable from where it left off |
