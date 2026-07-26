# 01 Product Requirements

## 1. User stories

- **U1** I'm watching a Bilibili science video, and the top-voted comment cites a "statistic" —
  I want to know if it holds up.
- **U2** A comment is satisfying to read because it's angry, but I want to know whether it's
  actually providing information or just venting.
- **U4** A Xiaohongshu post's comments are uniformly positive, and I suspect it's astroturfed.
- **U5** I don't want to read 500 comments — I just want to know what people are actually
  arguing about, how many camps there are, and which camp has evidence.
- **U6** Some account keeps saying the same thing under multiple videos, and I want a one-click
  profile of who they are.

## 2. Feature list

### F1 Per-comment scoring and harmful-content flags (core)
Every comment/reply gets **two independent markers**:

1. **Value badge**: color = overall value score (0–100)
2. **Harm tag**: shown when a comment matches a category from [doc 07](07-harmful-content-taxonomy.md),
   e.g. `Discrimination·Regional L2`, `Incitement L3`, `Anti-intellectual L2`, `Suspected false-flag`,
   `Covert ad`

These are independent — a sharply-argued, incendiary comment can score high on value *and*
carry a harm tag. "Well-written" and "harmful" aren't mutually exclusive, and the product has
to be able to say both at once.

Clicking opens a **detail card**: the four value dimensions + stance + **the harm verdict**
(category / severity / original-text evidence / why it qualifies). Card footer actions:
`View evidence` / `Check this person` / `Report a misjudgment`.

L3-severity harmful content uses the strongest warning styling and collapses its body text by
default (click to expand) — because L3 includes things like calls for doxxing/pile-ons, and
displaying it unfolded by default would just help it spread.

### F2 Fact-check flagging
When a comment contains a checkable, specific claim (a number, a date, a causal claim, a
citation), it's flagged `📌 Checkable`. The AI provides: the original claim → a common-sense/
internal-consistency check → a level of doubt. **No live retrieval before M4** — just a
"you should verify this" nudge plus a logical-consistency check, to avoid hallucinated
"debunking."

### F3 Comment-section panorama (sidebar)
A collapsible sidebar that summarizes everything currently loaded on the page:

- **Stance distribution**: how many camps, their share, representative comments
- **Points of agreement**: facts every camp accepts
- **Where the actual disagreement is**: factual / value-based / definitional
- **Buried good comments**: high-quality-but-low-upvote comments, listed separately
  (this is one of the most satisfying parts of the product)
- **Noise ratio**: share of pure venting / copypasta / off-topic content

### F4 Account judgment (the "check this person" button)
Appears in three places: next to the uploader/poster's name, next to a commenter's name, and
inside the detail card.

Clicking has two tiers:
1. **Quick**: opens the user's profile in a new tab (pure navigation, zero cost, always available)
2. **AI judgment**: opens a panel on the current page, pulls the user's public profile and recent
   activity → sends to the model → returns a verdict

The panel leads with the verdict itself:

> **Stance-driven shill / brigading account** · Confidence: High
> Posted 43 pieces of content across 11 different videos in the last 3 days; 31 of them share
> the same sentence structure as accounts @xxx and @yyy. The account registered in 2019 and has
> posted only 7 times total up until this June.

Below that, a breakdown of signals grouped by the six dimensions from [doc 07](07-harmful-content-taxonomy.md),
hard evidence listed first, soft signals (new account, low follower count, default avatar) after
and grayed out.

Verdict types: commercial shill / stance-driven shill·brigading account / professional hater /
scam account / content-farm·AI batch account / serial discriminatory poster / targeted harasser /
nothing unusual.

**Confidence is computed by code against a threshold table — never self-reported by the
model.** The hard bar for `high`: ≥4 independent signals, at least one of which comes from
coordinated co-occurrence or cross-post text similarity. Soft signals alone can never reach
`high`. When there isn't enough data, it says "limited information available on this platform,
can't determine" instead of guessing.

### F4b Full-page harmful-content scan
One click aggregates every comment on the current page by harm category:
"Of 312 comments on this page, 18 are Incitement L2+ (6 of which come from 3 suspected
coordinated accounts)." Clicking a category jumps to those comments. This is the fastest way to
spot organized behavior — coordination signals only become visible when you compare across
comments in the first place.

### F5 Caching and cost control
- Analysis results are cached by `platform:content-ID:content-hash`, so revisiting doesn't
  re-charge
- Three-tier analysis: local-rule screening (free) → lightweight batch analysis (Sonnet, 30
  comments per call) → deep single-comment analysis (Opus, manually triggered)
- The options page shows an estimate of this month's token spend

### F6 Settings
Model and API key, which sites are enabled, automatic vs. manual triggering, badge display
density, the collapse threshold, and a privacy toggle (whether comment text is allowed to be
sent to the model at all).

## 3. Interaction details

- **No automatic analysis by default.** Loading a page only runs local screening (length,
  repetitiveness, pure-emoji detection, etc.) and shows a gray badge; the model is only called
  once you click "Analyze this page." This prevents silent, unnoticed spend.
- **Badges never obscure the underlying page.** They're absolutely positioned at the top-right
  of a comment and only expand on hover.
- **One-key collapse.** `Alt+L` is a global toggle — the extension can't be allowed to feel like
  it's in the way.
- **Failures stay quiet.** An API failure only shows as an exclamation mark on the badge, never
  a popup.

## 4. Non-goals (explicitly out of scope)

- No bulk export of user lists, no one-click organized reporting, no generating shareable
  "callout cards" (see [doc 07](07-harmful-content-taxonomy.md), section 8: the tool defines
  "calling for a pile-on" as the highest severity of harm, so it can't itself be a tool for
  organizing pile-ons — otherwise its own judgment standard stops being credible)
- No cross-site identity linking (matching a person on site A to a person on site B — a hard
  privacy line)
- No automated replying or posting
- No paid third-party data sources (e.g. commercial "shill account" databases)
- No mobile support (can't inject into either app)

**Local blocking is in scope, though**: an account judged L3-harmful or a `high`-confidence
shill can be added to a local blocklist, and its posts auto-collapse in your own browser from
then on. This only affects what you personally see — it never takes any outward-facing action.
