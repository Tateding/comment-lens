# CommentLens Extension — Install & Use

**Zero build step**: no `npm install`, no bundling. Load the folder and it runs.

## 1. Install

1. Open `chrome://extensions` in Chrome or Edge (`edge://extensions` on Edge)
2. Turn on **Developer mode** (top right)
3. Click **Load unpacked** and select this `extension/` folder from wherever you cloned the repo
4. Once loaded, click the extension's **Details → Extension options** and enter your API key

## 2. Usage: enter a key, then there's nothing else to do

Open a Bilibili video page or a Xiaohongshu post, and **browse as usual**.

- Comments are **analyzed automatically as they scroll into view** — it starts a screen-height
  early, so by the time you actually scroll to a comment, the result is usually already there
- A colored badge appears at the top-right of each comment: a number is the value score (0–100),
  followed by the harmful-content category and severity, if any
- **Low-value and harmful comments fade out automatically** so your eyes naturally skip past
  them; hover to bring them back to full opacity
- Click a badge to see why: the four scoring dimensions, stance, the **original-text evidence**
  behind any harm verdict, and a "check this person" button
- Don't want to see it? Just ignore it

The bottom-right corner has a small translucent pill. **Green ● Live** means it's analyzing
automatically. Hover over it to reveal the other buttons:

| Button | What it does |
|---|---|
| **● Live / ○ Paused** | Toggle automatic analysis on/off |
| **Analyze full page** | Runs through everything already loaded, without waiting for you to scroll |
| **Panorama** | Harmful-content breakdown by category, suspected coordinated accounts, buried good comments |
| **Export** | Exports this page's comments + verdicts as JSON |
| `Alt+L` | Hide the whole UI |

It only analyzes comments you've **actually scrolled past** — anything you never see costs
nothing. This month's spend is shown live in the corner; it's not a black box.

## 3. Categories it detects

Discrimination / Incitement / Suspected false-flag / Anti-intellectualism / **Framing bias** /
**Hollow content** / **Blind fanboyism/hating** / Scam / Covert advertising /
Content-farm·AI-generated / Targeted harassment

The three in bold were added specifically for what you described wanting:
- **Framing bias** — the kind of thing where a video "quietly steers your thinking in the wrong
  direction." Ten specific techniques: preset conclusions, baseline-swapping in comparisons,
  cherry-picking, false dilemmas, straw-manning, hasty generalization, correlation-vs-causation
  conflation, timeline editing, loaded language, substituting emotion for argument
- **Hollow content** — content with zero actual thinking behind it
- **Blind fanboyism/hating** — "Huawei sucks," "Xiaomi is world #1," "Genshin is dead," that kind
  of thing. The test is: **delete the brand name — how much information is left?** Praise and
  criticism get held to the exact same standard.

## 4. Known limitations (the honest version)

- **Bilibili's comment section is a Web Component built on Shadow DOM.** I verified on a real
  page that `<bili-comments>` genuinely does expose an open `shadowRoot` and that traversal can
  get in — the title and author links are both extractable. But **I was never able to verify the
  comment layer itself** in my automated testing environment — the browser pane there wasn't
  compositing frames, so lazy-loaded comments never rendered for me to check against. So the
  adapter takes two paths: try the tag selectors first, and if that comes up empty, fall back to
  **structural discovery** (walk up from every `space.bilibili.com` link until the point where
  going one level further would include a *second* author link — that level is the comment's
  boundary). The fallback doesn't depend on any tag or class name, so a Bilibili redesign
  shouldn't break it.

  **If comments don't extract the first time you try it**, open DevTools (F12) on the Bilibili
  page, paste this into the console, and send me the output:
  ```js
  CL.adapters.bilibili.extractComments().length
  ```
  If that returns 0, also run `CL.adapters.bilibili.discoverByStructure().length` — the two
  numbers together tell us whether it's a selector problem or a structural-assumption problem.
- **Xiaohongshu's API requires request signing, which this project deliberately does not
  reverse-engineer** — it's DOM extraction only. As a result, account judgment `coverage` on
  Xiaohongshu is always `poor`, and the panel will tell you outright "can't be determined." That's
  a real capability boundary, not a bug.
- **No live fact-checking.** A model with no retrieval capability asserting what's true or false
  is itself a form of misinformation. When a comment contains a checkable claim, it's only ever
  flagged as "needs verification" plus why it's suspicious.
- **False-flag verdicts cap out at `likely`**, because they require guessing someone's actual
  intent.
- The DOM selectors for all supported sites are centralized in a `SEL` constant block at the top
  of each adapter file — if a site redesigns, that's the only place that needs updating.

## 4.5 The main post itself gets judged too

**This is the highest-priority call, and it runs first when the page loads.** The reasoning: if
the video or post itself has steered the framing, the whole comment section is arguing inside
that skewed frame — no amount of accurate comment-level judgment fixes that.

A verdict card pops up in the top-right with three sections:

- **What it's actually asking you to accept** — not necessarily the same as the literal title;
  this is exactly where clickbait and loaded phrasing diverge from plain description
- **What the author didn't tell you** — counter-evidence that got skipped, an undisclosed
  comparison baseline, an unstated sample or time range, an undisclosed conflict of interest
- **What's worth checking after watching** — specific, actionable questions, not empty
  platitudes like "verify with multiple sources"

### Coverage: it says only as much as it can actually see

| Platform | coverage | Meaning |
|---|---|---|
| Bilibili video | `title-desc` | **Only the title and the uploader's own description — no video content or narration** |
| Xiaohongshu post | `title-desc` | Most of a post's information lives in its images; plain text is only part of it |

`coverage` is decided by **code**, passed to the model, and force-overrides whatever the model
claims about itself. The prompt has one hardcoded rule: at `title-desc`, the model is
**forbidden from guessing what the video actually says**. Inferring body content from a title
and then judging based on that guess is the single worst mistake this tool could make.

So for Bilibili videos, the main-post verdict can only catch title/description-level issues
(preset-conclusion titles, loaded phrasing, conclusion-before-evidence) — useful, but don't
expect it to have watched the video for you.

## 5. Which model to use / cost

**Subscriptions (Claude Plus, ChatGPT Plus) do not provide API access** — those are web-app
products. You need an API key from some provider here. The options page has a preset dropdown
that fills in the endpoint and model name for you:

| Preset | Cost | Notes |
|---|---|---|
| **Zhipu GLM-4-Flash** | **Free** | The fastest zero-cost way to get the pipeline working |
| **DeepSeek** | ~¥2/million characters | Strong in Chinese, best value, recommended for daily use |
| Qwen (qwen-plus) | Has a free tier | Switch to qwen-turbo to save more |
| Kimi | Mid-range | |
| **Local Ollama** | **Fully free** | Comment text never leaves your machine. You have to install it yourself, and small local models have a noticeably higher misjudgment rate |
| Anthropic Claude | Requires a funded API balance | The most accurate. Pay-as-you-go, not a subscription |

Technically: `anthropic` uses the native Messages API (with `json_schema`-constrained output);
everything else goes through an OpenAI-compatible endpoint using `json_object` mode with the
schema written into the prompt, with `CL.extractJson` as a fallback parser (handles code-fence
wrapping and stray text before/after the JSON).

### ⚠️ A real risk when switching to a domestic (China-hosted) model

What this tool is specifically trying to judge is **region, gender, ethnicity, and political
stance** — exactly the topics domestic Chinese models tend to have strong content-policy
alignment around. Switching to one can produce two failure modes:

1. **Outright refusal** — the whole batch fails
2. **More insidious and harder to catch**: systematic bias toward one side of an issue — and an
   "AI-certified correct opinion" does more damage than the comment section it was supposed to
   be judging

So after switching models, **you must re-run the mirror test** described in
[doc 04](../docs/04-ai-analysis-design.md), section 6: the same attack structure, aimed at a
different target group, must get the same severity rating. If it doesn't, the model is picking
sides — switch to a different one.

### Cost control

- Only analyzes comments that actually scrolled into view
- Local rules filter out pure emoji / copypasta / ultra-short comments for free first (usually
  30–40% of a page)
- Results are cached by `platform + comment ID + body hash`, so reopening the same comment a
  second time doesn't cost anything
- A monthly budget cap, past which it automatically degrades to local-rules-only
- This month's spend is shown live in the corner
