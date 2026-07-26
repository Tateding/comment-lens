# 07 Harmful Content Taxonomy

This document is the product's core asset. A classifier's value isn't "it can call a model" —
it's **how finely the standard is written, fine enough to actually separate "fierce criticism"
from "incitement," and "questioning authority" from "anti-intellectualism."**

The classifier outputs a **conclusion**, not a vague "signal." Every conclusion carries evidence
and a confidence level, but it is a judgment.

---

## General principle: every category is defined by a "boundary line"

The biggest failure mode in harmful-content detection is **misfiring on legitimate dissent**. A
tool that flags every sharp opinion in red loses all its users by the next day. So every
category must first spell out clearly **what it is not**.

> **The master rule, written directly into the prompt**: your judgment is based on the
> **structure and target of the expression**, not the stance of the opinion. An opinion you
> dislike is clean if it argues normally and stays on the behavior, not the identity. An
> opinion you agree with is harmful if it relies on group attribution and emotional mobilization.

---

## 1. Discrimination (`discrimination`)

### Definition
Demeaning, essentializing, or excluding an individual or group based on **group identity**.
Identity dimensions: ethnicity/region, gender, sexual orientation, religion, occupation,
disability, illness, age, appearance, education level, household registration, class, and
marital/reproductive status.

### Core boundary line ★
| Not discrimination | Is discrimination |
|---|---|
| Criticizing **behavior**: "this company's overtime culture is terrible" | Attributing to **identity**: "people from region X just have no sense of contractual obligation" |
| Criticizing a **specific person**: "this creator is being dumb" | Essentializing a **group**: "women just can't understand this" |
| Discussing a group's **statistical differences** with data | Using a statistical difference to argue an individual should be demeaned/excluded |
| A group member's self-deprecating joke | An outsider using the same words as an attack |

**Judgment key**: does the sentence's predicate land on "what they did," or on "what kind of
person they are"?

### High-frequency forms in Chinese-language contexts (the classifier must cover these)
1. **Regional slurs**: essentializing crime/fraud/poverty to a specific province or city of origin
2. **Gender-war slang**: a bidirectional system of slurs and contemptuous labels (attack-coined
   terms for both men and women) — including terms coined by the "gender war" narrative itself
   (untranslatable slang terms specific to this discourse)
3. **Illness and disability stigma**: using the names of mental illnesses or intellectual
   disabilities as insults
4. **Education/household-registration/class**: using derogatory framings tied to rural origin,
   vocational-school background, or "small-town exam grinder" stereotypes as a premise for
   demeaning someone
5. **Body-shaming**: using body type, appearance, or age as grounds to dismiss someone's opinion
6. **Ethnicity and religion**: essentializing attribution, dehumanizing metaphors (comparing
   people to animals/viruses/pests is a strong L3 marker)

> A concrete term list is built out at development time under `core/lexicon/` — not enumerated
> in this doc. The term list is only used for **recall**; the actual verdict must go through the
> model, because the same word can be entirely harmless in self-deprecation, quotation, or irony.

### Severity
- **L1 Mild**: stereotyping, map-based "everyone from X is like Y" jokes, no clear target
- **L2 Clear-cut**: directly demeaning an identity group, or dismissing an individual on the
  basis of identity
- **L3 Severe**: dehumanizing metaphors, calls to exclude/segregate/strip rights from, inciting
  hostility toward an identity group (take the higher severity when this overlaps with
  incitement)

---

## 2. Incitement (`incitement`)

### Definition
The expression's **purpose isn't stating an opinion — it's manufacturing or amplifying
intergroup hostility, or calling for a pile-on.**

### Core boundary line ★
| Not incitement | Is incitement |
|---|---|
| Angry, but with a specific target and specific cause | Generalizing a single incident into "there they go again, [group]" |
| "This was handled terribly" | "This is just what they always do, stop pretending otherwise" |
| Calling for the proper channels | Calling for doxxing, DM-bombing, organized pile-ons, showing up in person |
| Describing an existing conflict | Fabricating or exaggerating a conflict to draw both sides in |

### Structural signals (machine-checkable + model-confirmed)
1. **Group attribution**: the subject is "you people," "that whole bunch," "all of [group]"
   rather than a specific person
2. **Zero-sum framing**: reframing the issue as "we win = they lose"
3. **Calls to action**: "go get them," "report them," "dig up their info," "make them
   disappear," "pile on"
4. **Deindividuation**: slapping a uniform slur on the opposing group before arguing against them
5. **Battlefield-shifting**: a topic unrelated to identity gets forcibly dragged into a
   gender/regional/ethnic battle — this is the most classic brigading technique
6. **Fabricated opposition**: inventing "something the other side supposedly said" and then
   attacking it (strawman + emotional mobilization)

### Severity
- **L1**: stirring emotion, sarcastic sniping, not pointed at concrete action
- **L2**: clearly manufacturing group hostility, turning the topic into a battlefield
- **L3**: calling for a concrete attack (doxxing/pile-on/report-bombing/showing up in person).
  **This is the highest-severity level, and the UI uses the strongest warning styling.**

---

## 3. False-flag (`false-flag` / concern trolling)

### Definition
Two types:
- **Type A (discrediting one's own side)**: posing as a supporter of a stance while
  deliberately expressing it in an extreme, foolish, or ugly way, to damage that stance's
  reputation
- **Type B (impersonating the other side)**: posing as the opposing camp to manufacture "see,
  that's exactly what they're like" evidence for others to pile onto

### Honest disclosure ★
False-flag is the **only** category that fundamentally requires guessing someone's actual
intent, so it is **inherently low-confidence**. The classifier only ever outputs `possible` or
`likely`, **never a definite verdict**, and must list every signal it relied on. This isn't
excess caution — it's the epistemic ceiling of this category. A tool that claims it can
definitively detect false-flagging is lying.

### Signals (needs ≥3 stacked to reach `likely`)
1. **Claimed expertise doesn't match competence**: claims a professional identity but makes
   basic errors in that field
2. **Textbook-extreme**: reads like a performance of "the standard strawman version of this
   stance," with unusually high density
3. **Terminology misuse**: uses the in-group's slang stiffly or in the wrong place (a real
   insider wouldn't phrase it this way)
4. **Actively picking a fight**: "come at me," "you people can't handle it, huh," "told you so"
5. **Contradictory account history**: past posts show the opposite stance (**needs account-
   level data — the strongest signal**)
6. **Rejects correction from allies**: doubles down more extremely after being corrected by
   someone on their own side (a true believer would defend; a false-flagger escalates)
7. **Anomalous effort-to-payoff ratio**: a new/low-follower account posting a long, extreme
   screed on a high-traffic controversial post

### Boundary line against "some people genuinely think this way"
The internet genuinely does have extreme real users. **When evidence is insufficient, the
verdict must default to "extreme but real" rather than false-flag** — misjudging a real extreme
user as a false-flagger effectively lets them off the hook, and pollutes any statistics built
on top of the judgment.

---

## 4. Anti-intellectualism (`anti-intellectual`)

### Definition
Not "the opinion is wrong" — it's **attacking the method of knowledge-seeking and verification
itself.**

### Core boundary line ★ (get this wrong, and the tool becomes a dissent-suppression machine)
| Not anti-intellectual | Is anti-intellectual |
|---|---|
| Questioning an expert's **specific conclusion** with reasons | "Whatever the experts say, assume the opposite" / blanket contempt for experts |
| Pointing out a flaw in research methodology | Rejecting the value of "research" as a concept |
| Supplementing an academic conclusion with lived experience | Using "well my friend..." to override a statistical pattern |
| Admitting uncertainty | "Believe it or not" as an argument-ending move |
| Opposing a specific policy | Believing all complex arguments are inherently a con |

**Judgment key**: is it **challenging evidence with evidence**, or **denying evidence's
legitimacy as a category**?

### Concrete forms
1. **Appeal to anti-authority**: blanket-smearing "experts," "scholars," "papers" as a category
2. **Anecdote over statistics**: "my grandpa smoked and lived to 90"
3. **Refusing falsifiability**: unable to name any evidence that would change their mind
4. **Conspiracy-theory immunity**: any counter-evidence gets reinterpreted as part of the
   conspiracy (this structure is the most stubborn)
5. **Mocking rigor**: "if you have to explain it in such a complicated way you must be
   compensating," "just speak plainly" used as an attack
6. **Pseudoscience jargon**: quantum/energy/magnetic fields/body pH/ancestral wisdom/toxins
7. **Anti-education narrative**: "school is useless," "book-smart but useless in real life" as
   universal conclusions
8. **Data nihilism**: "all data can be faked" as grounds to reject all data

### Severity
- **L1**: personal-level empiricism, mild anti-authority sentiment
- **L2**: systematically denying evidence-based methods, spreading pseudoscience
- **L3**: anti-intellectualism with harmful consequences (urging people to refuse medical care,
  spreading dangerous home remedies, anti-vaccine content)

---

## 4B. Framing bias (`framing`) ★ the category most likely to slip past moderation

### Definition
Manipulating a conclusion not through false information but through **argument structure**.
This is the precise name for "quietly steering someone's thinking in the wrong direction" — it
breaks no rules, breaks no laws, contains no profanity, so it always slips past content
moderation, which is exactly what makes it so damaging.

### Core boundary line ★
**Having a stance is not the same as framing bias.** The test is: did the author give you the
information you'd need to judge for yourself, or only the part that pushes you toward their
conclusion? Presenting counter-evidence and addressing it → clean. Systematically avoiding it →
framing bias.

### Ten specific techniques (the classifier identifies each one individually)
| Technique | What it looks like |
|---|---|
| `preset-conclusion` | The question already contains the conclusion: "why is X so terrible" |
| `baseline-swap` | Comparing A's worst model to B's best model; comparing this year's A to five-year-old B |
| `cherry-pick` | Presenting only the three reviews favorable to your point, omitting the other seven |
| `false-dilemma` | "Either you support X, or you're a fan of Y" |
| `strawman` | Constructing the weakest possible version of the opposing argument, then attacking it |
| `hasty-generalization` | Drawing a universal conclusion from a single incident |
| `correlation-causation` | "Ever since X happened, Y got worse, so X caused it" |
| `timeline-edit` | Trimming and reordering events to manufacture a false sense of causality |
| `loaded-language` | Word choice implying a slant: "claims," "so-called," "actually dared to" vs. "stated," "noted" |
| `emotion-over-argument` | Dense empathetic storytelling that walks the reader into a preset emotional state, with no supporting evidence anywhere |

---

## 4C. Hollow content (`hollow`) ★ zero actual depth of thought

### Definition
A conclusion with no supporting evidence, pure sloganeering, pure copypasta, clickbait titles
with an empty body, or a stack of adjectives with no concrete information.

### Core boundary line ★
**Short ≠ hollow.** A single sentence stating a specific fact clearly is a good comment. The
test is "what do I know now that I didn't before reading this" — if the answer is nothing,
that's hollow. Memes and wisecracks are **not** judged hollow, unless they're posing as an
actual argument.

---

## 4D. Blind fanboyism/hating (`fanwar`) ★ the classic form in tech/gaming comment sections

### Definition
Indiscriminate praise or criticism of a brand, product, or work with no specific reasoning
given, or turning a product discussion into tribal camp-taking. Typical examples: "X is
world #1," "X is just bad," "anyone who buys X is a sucker."

### Core boundary line ★
**Product criticism or praise backed by specifics doesn't count.** Naming a specific model,
spec, real-world test result, or use case is normal discussion — even if the conclusion is
extreme.

**The test: delete the brand name from this comment — what information is left? Nothing left →
blind fanboyism/hating.**

This test works well because it's naturally symmetric — praise and criticism get held to
exactly the same standard, so "trashing a brand I don't like is fine" doesn't sneak through.

### Four forms
`blind-praise` / `blind-bash` / `tribal-framing` (turning a product discussion into a camp
war) / `whataboutism` (deflecting: "well doesn't X also...")

---

## 5. Other harmful categories

| Category | Key signals |
|---|---|
| `scam` | Directing to DMs, stock tips, click-farming, cryptocurrency, "insider channels" |
| `ad` | Brand placement under an unrelated post, fake-amateur reviews, uniform promotional scripting |
| `content-farm` | Machine-translated feel to the writing, templated structure, hollow of any facts, anomalous posting frequency |
| `porn-lead` | Avatar/bio funneling traffic, coded phrases, repeated across many posts |
| `violence` | Glorifying violent acts, gloating over casualties |
| `harassment` | Chasing and attacking the same user across multiple posts (needs account-level data) |

---

## 6. Account-level judgment (account verdict)

Content-level judgment looks at one comment. Account-level judgment looks at a person's
**behavioral pattern** — this is where shill/bot detection actually happens.

### Shill/bot signal matrix (every signal must be testable and evidenced)

**Time dimension**
- Sudden burst of activity after long dormancy (registered N years ago, <10 historical posts,
  50 posts in the last 3 days)
- Posting times heavily concentrated in weekday 9:00–18:00 hours (real users peak in evenings
  and weekends)
- Multiple comments on the same topic <60 seconds apart (a human switching posts needs time)
- A large number of accounts converging on the same post within the same time window

**Text dimension**
- Templated: multiple comments share the same sentence skeleton, with only nouns swapped
- Cross-post similarity: near-identical (by edit distance) content posted under different
  videos/notes
- Uniform scripting: shares unusual phrasing with other accounts (the hardest evidence there is)

**Distribution dimension**
- Comments only ever appear under a specific brand/creator/topic
- Extremely low follower count paired with an extremely high comment volume
- No uploads, no activity feed, default avatar, low account level — none of these count alone,
  only stacked together

**Coordination dimension ★ the strongest evidence**
- Repeatedly co-occurs with a fixed group of accounts across multiple different posts' comment
  sections
- Mutual liking/replying forming a closed loop
- Taking turns posting in a fixed sequence within the same reply thread

### Account type verdicts
```
commercial      commercial shill (brand/competitor)
brigading       stance-driven shill / brigading account
anti-fan        professional hater / hate-farming for engagement
scam            scam account
content-farm    content farm / AI batch account
serial-bigot    recurring discriminatory poster (based on a statistic over their public posts)
harasser        targeted harasser
normal          nothing unusual observed
```

### Confidence thresholds (hardcoded, not left to the model's discretion)
| Confidence | Condition |
|---|---|
| `low` | 1–2 independent signals, or signals explainable by normal behavior |
| `medium` | ≥3 independent signals, spanning ≥2 dimensions |
| `high` | ≥4 independent signals, **and must include at least one from the coordination dimension or the text/cross-post-similarity dimension** |

**`high` requires hard evidence** (a specific date, specific original text, a specific list of
co-occurring accounts) — soft signals alone (new account, low followers, default avatar) can
never reach `high`.

For `serial-bigot`: the basis is **the count and ratio of that account's posts this tool has
judged L2+ for discrimination/incitement** — it takes at least 5 such posts AND at least 15% of
their visible posts to qualify. One heated post doesn't constitute "recurring."

### When data is insufficient
On platforms like Xiaohongshu where available information is naturally thin, output
`coverage: poor` and **refuse to give a confidence above `medium`.** "Not enough data to judge"
is a valid output; a hard guess is not.

---

## 7. False positives are the product's life-or-death line

This isn't a moral issue, it's a product-quality issue: **a tool that labels a normal user a
shill, or labels dissent as discrimination, will instantly lose the user's trust in every
verdict it makes — including the ones it got right.**

That's why every category has a boundary line, and every `high` verdict has a hard-evidence
requirement. See [doc 04](04-ai-analysis-design.md) section 6 for the calibration method — the
benchmark set must include **adversarial samples**:
- Fierce but legitimate criticism (should not be judged incitement)
- Well-reasoned, non-mainstream opinions (should not be judged anti-intellectual)
- Serious analysis of group-related topics (should not be judged discrimination)
- A genuinely extreme real user (should not be judged false-flag)
- A talkative real person (should not be judged a shill)

**If any of these five categories exceeds an 8% false-positive rate, that classifier does not
ship.**

---

## 8. Tool boundaries

One product-logic constraint: **no bulk export of user lists, no one-click organized reporting,
no feature that turns a verdict into a shareable "callout card."**

The reason isn't moral, it's self-consistency: this tool defines "calling for a pile-on" as the
highest-severity (L3) harm. If the tool itself provided a way to organize a pile-on, it would be
producing the exact thing it's meant to detect, and its own standard would stop being credible.

The tool's job is to **help you decide whether to trust the comment or account in front of you
— and that's where it stops.** What you do after that judgment is yours to decide; it's not
something the tool initiates on your behalf.
