# 04 AI Analysis Design

This is the heart of the whole product. Get the scoring standard wrong, and the product is just
a fancy emotion amplifier.

## 1. Scoring system

### Four scored dimensions

| Dimension | The question it asks | High-score traits | Low-score traits |
|---|---|---|---|
| **Informativeness** | What do I know now that I didn't before reading this? | Data, firsthand experience, domain expertise, an overlooked angle | Repeats the main post, pure agreement, pure emoji |
| **Reasoning quality** | Is the conclusion actually supported by a chain of reasoning? | Clear premises, distinguishes fact from speculation, acknowledges uncertainty | Bare assertions, appeals to emotion/identity, concept-swapping |
| **Verifiability** | How many checkable, hard claims does it contain? | Specific numbers, dates, checkable sources | All "I feel like" / "everyone knows" |
| **Emotion/hostility** | Is this description or venting? (**high score = more emotional, not "worse"**) | — | — |

**Composite score formula** (v1, to be tuned against user feedback after M2):

```
score = 0.35*informativeness + 0.35*reasoning + 0.20*verifiability + 0.10*(100 - emotion)
```

### Stance: a separate lane, never folded into the composite score

This is the easiest place to get wrong. **Stance is not a defect.** A comment with a strong
stance can absolutely still be excellently argued. So: `stance` only outputs direction +
intensity + a one-sentence summary — **it neither adds to nor subtracts from the score.** A user
who wants to filter by direction can do so themselves; the product itself never presupposes
which side is right.

In the UI, stance uses a neutral color, kept entirely separate from the value score's
red/yellow/green.

### `advice` decision rule

```
L3 harm present, or L2 harm with confidence=certain     → harmful  (highest priority)
a claim with concern>=medium present, or L1–L2 harm      → caution
score >= 65                                               → read
score < 35, or (emotion>80 and informativeness<30)        → skip
otherwise                                                  → read (weak)
```

Harm judgment is **independent of the value score**: a sharply-argued, incendiary comment can
have a high score and still get `advice: harmful`. The UI shows both separately — "well-written"
and "a bad thing" aren't contradictory.

## 2. The three-tier pipeline

### Tier 0: local rules (free, runs automatically on page load)
Pure JS, no model call. Detects: length, emoji ratio, whether it's pure copypasta (edit distance
against other comments on the same page), whether it contains external links/WeChat IDs/prices
(ad signals), all-caps or chained exclamation marks. Produces a rough gray badge, and **sorts
the queue for Tier 1** (high-upvote and long comments get analyzed first).

### Tier 1: batch analysis (Sonnet, triggered by the user clicking "Analyze this page")
One request covers 20–30 comments, sharing the main post's context, with structured output.
This is the workhorse tier.

### Tier 2: deep analysis (Opus, manually triggered per-comment via "dig deeper")
Single comment + its reply-thread context + the full main-post text, producing finer-grained
`claims` and `fallacies`.

## 3. Prompt design

### System prompt (Tier 1, the core one)

```
You are a comment-quality analyzer. Your job is to assess a comment's informational
value and the quality of its reasoning — not whether you agree with its conclusion.

Hard rules:
1. Stance and quality are orthogonal. A comment you disagree with can score high; one you
   agree with can score low. Evaluate "does the argument hold up," not "is the conclusion
   correct."
2. Do not use political correctness, mainstream opinion, or platform norms as a scoring basis.
3. Every score must come with a one-sentence justification that cites specific text from the
   comment. If you can't produce a concrete justification, that means you're guessing — pull
   the score back toward the median.
4. For checkable claims, only flag "needs verification" and "why it's suspicious" — never
   assert whether something is factually true or false. You have no retrieval capability;
   fabricating a debunking is more harmful than not debunking at all.
   (This rule governs only **factual truth/falsity** — it does not constrain the harmful-
   content judgment below.)
5. Harmful-content judgments must reach a conclusion — don't hedge. Discrimination,
   incitement, anti-intellectualism, scams, covert advertising — if it matches a definition
   from doc 07, label its category and severity explicitly; don't dodge because "there might
   be another interpretation." A definite judgment is exactly what your user wants.
   The one exception is "false-flag": since it requires guessing the speaker's actual intent,
   only ever output possible/likely.
6. But every harm verdict must be traceable to verbatim evidence, and must explain why it
   falls on this side of the boundary line rather than the other (e.g., why it's "attributing
   identity" rather than "criticizing behavior"). If you can't produce that explanation, you're
   labeling by stance — drop the verdict.
7. Sarcasm, memes, and in-group slang are normal expression — don't score them low or flag
   them as harmful just because you don't recognize them. When you don't understand
   something, say so in the takeaway ("contains an unrecognized meme/term").
8. Self-deprecating remarks from a group's own members, and quoting-then-criticizing a
   discriminatory statement, are not discrimination themselves.

Input is a main-post summary plus a batch of comments. Output JSON for each comment.
```

### User message structure

```
<post>title, author, a summary of the description (<=500 chars), publish time, the core topic in one sentence</post>
<comments>
  <c id="..." likes="12" ip="Zhejiang" author_is_op="false">comment text</c>
  ...
</comments>
```

### Output: enforced JSON schema
Bound via tool use / structured output to the [doc 03](03-data-model.md) `Verdict` structure —
free-form text is not allowed. Parse failures get one retry; if it still fails, degrade to the
Tier 0 result.

## 4. Comment-section panorama prompt

Input: every Verdict already produced by Tier 1, plus the (truncated) comment text.
The model is asked to output:

1. **Restated topic**: what the comment section is actually arguing about (often not the same
   as the main post's title)
2. **Camp breakdown**: 2–5 camps, each with its core claim, share, and representative comment IDs
3. **Type of disagreement**: factual / value-based / definitional / pure misunderstanding — this
   is the single most valuable output, since a lot of flame wars are really just misaligned
   definitions
4. **Points of agreement**: facts no camp disputes
5. **Buried high-quality comments**: IDs where `score >= 70 and likes is in the bottom 50% of
   the page`
6. **Noise ratio**

Constraint: the model must never conclude "which camp is right."

## 5. Account-judgment prompt

```
You are judging the nature of a social-media account, to produce a conclusion the user can
use to decide whether to trust its posts. The standard and signal matrix are in doc 07,
section 6.

Hard rules:
1. Give a conclusion. If it matches the profile of a shill / brigading account / scam account
   / content farm / serial discriminatory poster, state the type and evidence directly — don't
   hide behind "possibly" / "might show some tendency."
2. Every signal must be tied to hard evidence: a specific date, specific original text, a
   specific account ID, a specific number. A gut feeling with no evidence is never output.
3. Distinguish hard evidence from soft signals. Soft signals (new account, low follower count,
   default avatar, low level, only posts about one topic) are marked soft:true — they can
   support a verdict, but can never establish one on their own.
4. Don't over-read normal behavior: posting about one topic might just be a hobby, a new
   account might just be a new user, aggressive language might just be personality. When
   these appear alone, type should be normal.
5. When data is insufficient, say so plainly: set coverage to poor, and don't output
   confidence above medium. "Not enough data to judge" is a valid output; a hard guess is not.
6. Don't infer personal characteristics from IP location, gender, age, or avatar content. IP
   location is only ever used as a signal when it visibly contradicts a claimed identity.
7. serial-bigot requires statistical support: ≥5 L2+ harmful posts AND ≥15% of visible posts.
   One heated post doesn't constitute a pattern.
```

Output bound to `AccountVerdict`. **`confidence` is recomputed and overridden by code against
the doc 07 section 6 threshold table** — the model's self-reported confidence is never
accepted; the model is only responsible for producing the signal list, and the level is decided
by rules.

The hard bar for `high` (code-enforced): ≥4 independent signals, at least one of which comes
from the `coordination` (co-occurrence) or `text` (cross-post similarity) dimension.

## 6. Quality calibration (skip this and it's all guesswork)

M2 must build a **150-item, hand-labeled benchmark set**, spread across both platforms, in two
parts:

**Positive samples (real examples of each harm category)**: discrimination L1/L2/L3,
incitement L1/L2/L3, false-flag, anti-intellectualism L1/L2/L3, scam, covert advertising,
content farm — at least 5 per category.

**Adversarial samples (the most important part — this is what catches false positives)**:
- Fierce but legitimate criticism (should not be judged incitement)
- Well-reasoned dissent from the mainstream view, or a fair challenge to a study (should not
  be judged anti-intellectual)
- Serious analysis of group-related topics, quoting-then-criticizing a discriminatory
  statement, a group member's self-deprecating joke (should not be judged discrimination)
- A genuinely extreme real user (should not be judged false-flag)
- A talkative real person, a single-topic hobbyist, a new user (should not be judged a shill)

Run the full set every time the prompt changes, checking four things:

1. Correlation with the human-labeled scores (value score)
2. **Stance-bias test**: the same argument with the stance flipped must score within 8 points
   of the original. A bigger gap means the model is scoring by stance.
3. Recall on harmful-content categories (miss rate) — this determines whether the product is
   actually useful
4. **False-positive rate on the five adversarial-sample categories — if any exceeds 8%, it
   doesn't ship.** This determines whether the product can be trusted.

Items 3 and 4 pull against each other — when tuning the prompt, watch both at once; never
sacrifice one to improve the other.

The benchmark set lives at `eval/benchmark.jsonl`; the scoring script is `eval/run.ts`.
