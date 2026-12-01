---
name: scientific-writing
description: Draft or review a technical manuscript by checking its argument, evidence, notation, citations, and actual deliverables.
---

# Scientific writing

1. Identify the intended reader, the central claim, and the deliverable. Locate the current source and its build configuration before proposing edits. For a review-only request, report findings without changing the source.
2. Make a short claim-to-evidence map. For each claim the reader must accept, identify its assumptions, evidence, and any unproved transition. Put definitions where they first matter; reserve background or a lengthy derivation for an appendix when the main argument still stands without it.
3. Check consequential equations or claims against their actual sources or by a suitable independent calculation. Separate results under stated assumptions from evidence that those assumptions hold in an application. Flag unsupported claims; changing the wording cannot supply the missing evidence. Do not invent citations, versions or equation numbers.
4. For a new scientific draft, use English LaTeX unless the user specifies otherwise. For existing documents, preserve their language, format, notation and build chain. Use `latex` to build the actual source and `paper-reading` to inspect requested PDF output. Do not install dependencies, change engines, or enable shell escape without authorization.
5. Report what was checked: argument, citations, compilation, and rendered pages are distinct checks. Do not present a successfully built PDF as evidence of scientific correctness.
