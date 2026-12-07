---
title: "Issue: Convert All Citations Splices Hex Markers Into the Middle of Words"
lede: "Converting [N] citations to hex footnotes overwrites letters in the prose. Sentences end mid-word, and the original [N] is left behind."
summary: "Found 2026-12-07 while auditing a lossless-content batch. citationService.convertAllCitations replaces body citations front to back at offsets computed from the original text. Each [N] to [^hexid] swap grows the text, so every later replacement lands early and overwrites characters of the surrounding words ('visualizations. [1]' became 'visualiza [^1dbju6]ns. [1]'). Re-running the converter on already-hex content leaves trailing id fragments ('[^jeq25n]eq25n]eq25n]'). Damage dates back to at least 2025-11 and was hand-repaired in about 30 pages; the converter itself is unfixed. Records the evidence, the confirmed cause, a repro, the fix direction, and the detection regexes."
publish: true
date_created: 2026-12-07
date_modified: 2026-12-07
date_authored_initial_draft: 2026-12-07
date_authored_current_draft: 2026-12-07
date_authored_final_draft:
authors:
  - Michael Staton
augmented_with:
  - Claude Code on Claude Opus 5.5
at_semantic_version: 0.0.0.1
site_uuid: 7c0ec2a6-0c95-446c-afb0-9d6f6309f915
hex_code: p1sxts
status: Open
tags:
  - Issue
  - Citations
  - Footnotes
  - Data-Integrity
  - Content-Repos
type: Issues
---

# Issue: Convert All Citations Splices Hex Markers Into the Middle of Words

## Why care?

This bug doesn't just break a link; it destroys the prose. A reader of the
Agentic Observability page saw "visibility into the inputs, outputs, and
component parts of an LLM system that uses tools in a [^g2yway]op." The word
"loop" is gone, and the marker sits where its letters were. On Image Generators
it happened about 45 times on one page. Unlike the orphaned-footnote problem,
the text itself is lost, and only git history (when a clean version exists) or
guessing from context gets it back.

## What we found

Checked 2026-12-07 against `lossless-content` at `e8031838`. There are two
patterns.

**1. A marker spliced into a word, with the original citation left behind.**

| Before conversion | After conversion |
|---|---|
| `information visualizations. [1]` | `information visualiza [^1dbju6]ns. [1]` |
| `state transitions [6][9]` | `state transi [^53xr7e] [^nw6jix][6][9]` |
| `### Origins` | `### Or [^1dbju6]ns` |
| `prone to mode collapse.[3][9]` | `prone to mode collap[^z [^6dblzh]mq][3][9]` |

The marker takes the place of as many characters as the citation it replaced
(`tio` = 3 characters = `[1]`). The real `[1]` a few characters later is
never converted. Later swaps can also land inside an earlier marker, which
produces nested garbage like `[^z [^6dblzh]mq]` and `[^7ejg0d]dxgd6]`.

**2. A trailing id fragment after an existing hex marker.**

`[^jeq25n]eq25n]eq25n]`, `[^ann1ea]n1ea]n1ea]n1ea]`, `[^luef6i]uef6i]`.
This appears in source and coverage lines of pages that already had hex
markers, so it most likely comes from re-running conversion on hex content
(cause 2 below).

### Pages and when they broke

Where the history went back far enough, the damage was traced to a specific
commit in `lossless-content`. Each one was a batch save that ran the converter.

| Page | Pattern 1 sites | Broke in | Clean version? |
|---|---:|---|---|
| `concepts/Explainers for AI/Agentic Observability.md` | ~12 lines | `a59d64aa` (2026-10-09) | Yes, `1e44c220` |
| `concepts/Explainers for AI/Image Generators.md` | ~47 | `6841e3e3` (2026-11-06), on arrival | No |
| `vocabulary/Web Browsers.md` | ~22 | `178a44ac` (2025-11-16) or earlier | No |
| `concepts/Grammar of Graphics.md` | 10 | `8a89dbbb` (2026-05-17) or earlier | No |
| `projects/Emergent-Innovation/Standards/Extensible Markup Language.md` | 5 | not traced | No |
| `vocabulary/Machine Learning Ops.md` | 3 | `ad9025e1` (2026-05-10) or earlier | No |
| `concepts/Product-Led Growth.md` | 1 | not traced | No |

Pattern 2 appeared in about 20 files: seven `lost-in-public/market-maps/`
pages, SCADA, Agent-Native CRMs, Physical AI, Omnichannel Marketing, Buckminster
Fuller, MQTT, Scratchpad, Antigravity CLI, Give them a Tool, and three
`content-areas/AI-Factories-Datacenters/Concepts/` pages.

## Cause (confirmed by reading the code)

`src/services/citationService.ts`, `convertAllCitations`, the "First pass"
loop:

```ts
for (const group of citationGroups) {
    const hexId = this.generateHexId();
    for (const match of group.matches) {
        if (match.isReference) continue;
        const before = updatedContent.substring(0, match.index);
        const after  = updatedContent.substring(match.index + match.original.length);
        updatedContent = `${before}[^${hexId}]${after}`;
    }
}
```

1. **Stale offsets.** `match.index` comes from `extractCitations` on the
   *original* content, but the loop edits `updatedContent` in place, front to
   back across groups. A `[1]` → `[^abc123]` swap adds 6 characters, and a
   `[12]` swap adds 5. After *k* swaps earlier in the file, a match's offset
   points about 6*k* characters too early. The swap then deletes
   `match.original.length` characters of whatever is there (usually letters)
   and leaves the real citation untouched. This is exactly pattern 1.
   `convertCitation` (around line 303) already sorts matches in reverse "to
   avoid position shifting"; `convertAllCitations` does not, and the sort
   would not be enough anyway, because groups are processed one after another.
2. **Hex citations are re-converted.** `hexCitationPattern`
   (`/\[\^([a-z0-9]+)\](?!:)/g`) puts every existing `[^abc123]` into a
   `hex_abc123` group, and the first pass gives it a new id at an offset that
   may be stale. When the stale offset lands partway into a marker, the swap
   keeps the marker's tail, which leaves `]eq25n]`-style fragments (pattern 2).
   This is also cause 2 in the orphaned-footnote issue.
3. **`content.indexOf(line)` picks the first identical line.** `extractCitations`
   finds a line's offset with `content.indexOf(line)`. When a line appears twice
   (repeated list items, identical source lines), both get the offset of the
   first copy. That is a separate source of wrong offsets.

## Repro to write first

Unit test for `convertAllCitations`:

```ts
const input = 'Alpha beta.[1] Gamma delta.[2] Epsilon zeta.[3]\n\n[1]: a\n[2]: b\n[3]: c';
// expect: every [N] in the body becomes a [^hex]; the words "Gamma", "delta",
// "Epsilon", "zeta" survive unchanged; no [N] remains in the body.
```

Add cases for running it twice (the output should be identical, or ids
re-minted with no leftover fragments), for duplicated lines, and for mixed
`[N]` and `[^hex]` input.

## Fix direction

- Build the output in one pass instead of splicing at saved offsets: a single
  `content.replace(/\[(\d+)\](?!:)/g, (m, n) => ...)` per line (or a
  string builder), looking each number up in a `number → hexId` map built
  beforehand. That avoids offsets entirely.
- Leave existing `[^hex]` markers alone by default. Re-minting should be an
  explicit, separate operation that rewrites the marker and its definition
  together.
- Drop `content.indexOf(line)`, and track a running offset while splitting
  lines if offsets are still needed elsewhere.
- Make conversion idempotent, with a test that proves it.

## Cleanup already done

Hand-repaired on 2026-12-07 in `lossless-content` commits `77a37745` through
`ac9c8cbd`, and `content-areas` `8401f45`:

- Agentic Observability: the damaged second half was restored from `1e44c220`.
- All other pattern 1 sites: words rebuilt from context, numeric citations
  kept, garbled hex fragments dropped. A few were best guesses ("training
  path" in Image Generators could have been "paradigm").
- Pattern 2: tails collapsed by rule (a tail is removed only if every fragment
  is a suffix of the marker's own id).

## Detecting it

These regexes found the damage. Run them before and after the fix, and
consider a pre-commit check in content repos:

```bash
# pattern 1: marker glued to the letters after it, or a word cut before a marker
grep -rnE '\[\^[a-z0-9]{6}\][a-z]' --include='*.md' .
grep -rnE '[A-Za-z]{2,} \[\^[a-z0-9]{6}\][a-z]' --include='*.md' .
# pattern 2: trailing id fragments
grep -rnE '\[\^[a-z0-9]{6}\][a-z0-9]{2,5}\]' --include='*.md' .
```

After cleanup all three come back empty in `lossless-content`. There may still
be pages where a marker landed between whole words. Those read as a misplaced
footnote rather than a broken word, so these regexes don't catch them.

## See also

- [[Footnote-References-Orphaned-From-Their-Definitions]]: the same converter's
  stale-offset bug, seen from the definitions side
- [[Paste-LLM-Content-Drops-Structure-And-Emits-Link-Only-Citations]]
- `src/services/citationService.ts`: `extractCitations`, `convertAllCitations`,
  `convertCitation`
