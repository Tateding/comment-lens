# Privacy Policy

**Last updated: 2026-07-26**

CommentLens is a browser extension that analyzes comment sections on Bilibili and Xiaohongshu.
This document explains what data the extension touches, where it goes, and what it never does.

## Short version

- The developer collects **nothing**. There is no backend server, no analytics, no telemetry.
- Comment/post text is sent **only** to the AI model API you configure yourself, using your own
  API key.
- All data the extension stores lives in your browser's local storage and never leaves your
  machine except for that one model API call.

## What data the extension reads

While you browse a Bilibili video page or a Xiaohongshu post, the extension reads:

- The main post's title, description, and stats (likes/comments/views)
- Comment text, author display name, like counts, timestamps, and IP-location labels that the
  platform already shows publicly on the page
- If you use the "check this person" feature: the public profile page of the account you
  clicked on (posts, follower count, join date — whatever that platform's profile page already
  shows to any visitor)

The extension **only ever reads content already visible in your own logged-in browser session**.
It does not bypass login walls, does not solve CAPTCHAs, does not scrape pages you haven't
opened, and does not paginate through an entire comment section on its own — see
[docs/06-compliance-and-risk.md](docs/06-compliance-and-risk.md) for the full constraints this
is built to respect.

## Where that data goes

To produce a verdict, the extracted text above is sent to **the AI model API you selected in
the options page** — for example Anthropic, OpenRouter, DeepSeek, Zhipu, Qwen (DashScope),
Kimi (Moonshot), or a local Ollama instance you run yourself. That request goes **directly from
your browser to that provider**, using the API key you entered. The CommentLens developer never
sees this traffic, has no server in the path, and has no way to access it.

Which providers your browser is allowed to contact is fixed and visible in
[`extension/manifest.json`](extension/manifest.json) under `host_permissions` — the extension
cannot silently add a new destination.

Whichever provider you choose has its own privacy policy and its own data-retention practices
for API traffic — check theirs if you have questions about how they handle the text you send
them.

## What's stored, and where

All analysis results, cached verdicts, and your settings (including your API key) are stored in
`chrome.storage.local` — a storage area scoped to your own browser profile on your own machine.
None of it syncs to a server or to any other device unless your browser's own built-in sync
feature does so (that's Chrome/Edge's behavior, not something this extension controls).

You can clear everything the extension has stored at any time from the options page.

## What this extension does not do

- No telemetry, analytics, or crash reporting of any kind
- No collection of your general browsing history — it only activates on the specific Bilibili
  and Xiaohongshu page types listed in the manifest
- No cross-platform identity linking
- No bulk export of user lists or accounts
- No automated posting, replying, or reporting on your behalf
- No third-party advertising or tracking SDKs

## Changes to this policy

If the data this extension touches changes (for example, a new supported platform or model
provider), this file will be updated alongside the corresponding code change and version bump.

## Contact

Questions or concerns: open an issue on the project's GitHub repository.
