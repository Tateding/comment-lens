# CommentLens

> A browser extension that identifies **discrimination, incitement, false-flagging, and
> anti-intellectualism** in Bilibili / Xiaohongshu comment sections, right where you're reading
> them — plus **bot/troll account detection**. It gives you a verdict, backed by evidence.

## One-line pitch

You browse Bilibili and Xiaohongshu the way you always do. The extension tags every comment
with two things: **is it worth reading**, and **is it harmful** (which category, what severity,
which sentence is the evidence). It also adds a "check this person" button that judges whether
an account is a paid shill, a brigading/troll account, a professional hater, a scam account,
a content-farm bot, or just a normal user.

## The problem it's solving

| Problem | What people do now | CommentLens |
|---|---|---|
| Can't tell fierce-but-fair criticism from deliberate brigading | Gut feeling | Judges by structure: group-blame, calls-to-action, battlefield-shifting |
| Regional slurs and gender-war comments wear you down | Just endure it | Discrimination detection, graded L1/L2/L3, L3 collapsed by default |
| "All experts are liars"-style comments you can't argue with | Give up | Anti-intellectualism detection — distinguishes "questioning a conclusion" from "denying evidence itself" |
| Someone's playing a false-flag character to discredit their own side | You can't tell | False-flag detection (relies on account history; gives a probability, never a verdict) |
| You suspect an account is a paid shill but can't be bothered to check | Manually dig through their profile | Account judgment: type + confidence + a list of hard evidence |
| High-upvote comments aren't necessarily correct | Search it yourself | Flags checkable claims and notes what's uncertain |
| The comment section is too long to read | Give up | A panorama sidebar + harmful-content aggregated by category |

## Core principles (non-negotiable)

1. **Give a verdict — don't hedge.** If a comment fits a defined category, label it with a
   category and a severity level. The one exception is "false-flag": since it requires guessing
   someone's intent, that's an epistemic ceiling we can't get past — it only ever gets
   `possible`/`likely`, never a definite call.
2. **Every verdict must point to the actual text** and explain why it lands on this side of the
   line (why it's "attributing identity" rather than "criticizing behavior," for example). If a
   verdict can't be explained this way, it gets thrown out.
3. **Harm is judged by structure, not by stance.** What decides harmfulness is the target and
   structure of the expression — not whether we happen to agree with the opinion. This is backed
   by a mirror test: swap the same attack structure onto a different target group, and the
   severity rating must stay the same.
4. **Only reads content you could already see yourself.** No bypassing anti-bot measures, no
   captcha-breaking, no touching non-public data.
5. **False-positive rate is a hard gate.** Five categories of adversarial test cases (fierce-but-
   legitimate criticism / well-reasoned dissent / serious discussion of group-related topics /
   genuinely extreme users / talkative-but-real people) — if the false-positive rate on any one
   of them exceeds 8%, it doesn't ship.
6. **Data stays local.** Stored in the browser's local storage, never uploaded to a third party
   (aside from whichever model API you configure yourself).

## Docs index

- [01 Product Requirements](docs/01-product-requirements.md) — user stories, feature list, interaction details
- [02 Technical Architecture](docs/02-technical-architecture.md) — extension structure, two-site data-fetching approach, model integration
- [03 Data Model](docs/03-data-model.md) — the unified Post / Comment / Author / Verdict structures
- [04 AI Analysis Design](docs/04-ai-analysis-design.md) — scoring system, prompts, output schema, account profiling
- [05 Development Roadmap](docs/05-development-roadmap.md) — M0–M6 milestones and acceptance criteria
- [06 Compliance & Risk](docs/06-compliance-and-risk.md) — platform terms, false-positive defenses, stance bias, cost control
- **[07 Harmful Content Taxonomy](docs/07-harmful-content-taxonomy.md) — ★ the core asset:
  definitions, boundary lines, severity grading, and account-judgment signal matrix & thresholds
  for discrimination / incitement / false-flagging / anti-intellectualism**

## Tech stack (what's actually implemented, not what was planned)

- **Form factor**: Chrome/Edge MV3 extension, plain JS + content scripts, **zero build step** —
  no TypeScript/Vite. Load the unpacked folder and it runs; edit a line, reload the extension,
  see the change.
- **Model access**: `background/sw.js` has a provider abstraction supporting both the native
  Anthropic API (`json_schema`-constrained output) and any OpenAI-compatible endpoint
  (OpenRouter / DeepSeek / Zhipu / Qwen / local Ollama). You supply your own key in the options
  page; there's no built-in relay service.
- **Storage**: `chrome.storage.local` (not IndexedDB/Dexie), keyed by `platform + content ID +
  body hash` for caching analysis results.
- **Bilibili data extraction**: a dual path — DOM structural discovery plus passive network-
  response capture. `page/bilibili-hook.js` intercepts fetch/XHR in the page's MAIN world to
  capture the comment JSON B站 itself requests; `adapters/bilibili.js` handles the Shadow DOM
  traversal needed to read it back out.
- **Runtime**: Node 24 (used only for local `node --check` syntax validation — it plays no part
  in the extension itself).

## Quick start

The code lives in [`extension/`](extension/); install and usage instructions are in
[extension/README.md](extension/README.md). Short version: `chrome://extensions` → enable
Developer Mode → "Load unpacked" → select the `extension` folder → open the extension's options
page and enter a model API key → open a Bilibili video or Xiaohongshu post and browse as usual.

The planning docs (docs/01–07) record the reasoning and trade-offs made during design.
**Doc 07, the harmful-content taxonomy, is the one still-authoritative source of truth** —
`extension/src/core/taxonomy.js` maps directly onto it. Specific tech choices mentioned in the
other docs (TS/Vite/Dexie, etc.) were superseded by the actual implementation described in
"Tech stack" above — treat that section as current when the two disagree.

## Contributing

Issues and PRs welcome. If you're adding a new harmful-content category or adjusting an existing
one's boundary line, update [docs/07](docs/07-harmful-content-taxonomy.md) and
`extension/src/core/taxonomy.js` together — they're meant to stay in lockstep.

## Privacy

[PRIVACY.md](PRIVACY.md) — short version: the developer collects nothing; comment text goes
only to the AI model API you configure yourself.

## License

[MIT](LICENSE)
