# CommentLens

CommentLens annotates comments on Bilibili and Xiaohongshu as they enter the browser viewport. Select a badge to inspect the quoted passage, its category and severity, and the reasoning behind the label. A separate 0–100 score estimates how much a comment contributes to the discussion.

## What the labels mean

The [classification guide](docs/07-harmful-content-taxonomy.md) distinguishes criticism of a specific action from claims about an entire group. For example, “The author omitted the control group” identifies a methodological issue. A claim that everyone from the author's region is dishonest shifts the target to group identity. The evidence panel lets the reader check which words prompted a label.

The taxonomy covers discrimination, incitement, possible false-flag behavior and rejection of evidence. Intent is especially difficult to infer from a single comment. The extension expresses false-flag assessments as possibilities or likelihoods.

## How much account history was available?

The [background worker](extension/src/background/sw.js) counts retrieved posts and videos when assessing an account. It assigns coverage in code and recalculates confidence after receiving the model response.

| Retrieved items | Coverage |
| ---: | --- |
| 0–2 | Poor |
| 3–9 | Partial |
| 10 or more | Good |

A poor coverage signal from the platform adapter overrides the count. Coverage describes the amount of material available. Even a large sample cannot establish who operates an account or whether someone was paid to post.

## Install and inspect a comment

1. Open `chrome://extensions` or `edge://extensions` and enable **Developer mode**.
2. Choose **Load unpacked** and select the [extension directory](extension/). The JavaScript files run directly in the browser.
3. In **Extension options**, configure an Anthropic or OpenAI-compatible endpoint and API key.
4. Open a Bilibili video or Xiaohongshu post. Select a comment badge to inspect the evidence or open the panorama sidebar to review patterns across comments.

Analysis sends content to the configured model endpoint and may incur provider charges. Review the [privacy policy](PRIVACY.md) and [usage and cost guide](extension/README.md) before enabling automatic analysis.

## Implementation

- The [Bilibili adapter](extension/src/adapters/bilibili.js) reads the page's Shadow DOM and uses [comment responses](extension/src/page/bilibili-hook.js) already requested by the page. The [Xiaohongshu adapter](extension/src/adapters/xiaohongshu.js) reads the rendered page, so missing profile content can limit coverage.
- The Manifest V3 [service worker](extension/src/background/sw.js) routes model requests. Results are cached in `chrome.storage.local` using the platform, content ID and a hash of the text.
- The [taxonomy implementation](extension/src/core/taxonomy.js) and [classification guide](docs/07-harmful-content-taxonomy.md) describe the same category boundaries. Update both when changing a definition.

The [architecture notes](docs/02-technical-architecture.md), [data model](docs/03-data-model.md), [analysis design](docs/04-ai-analysis-design.md) and [roadmap](docs/05-development-roadmap.md) record the original design. The [manifest](extension/manifest.json) lists current permissions and entry points.

[MIT license](LICENSE)
