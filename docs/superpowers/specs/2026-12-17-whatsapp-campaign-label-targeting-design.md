# WhatsApp Campaign Label Targeting

**Date:** 2026-12-17  
**Status:** Approved design  
**Scope:** Campaign composer in the existing WhatsApp module

## Goal

Make a CRM label an explicit, reviewable campaign audience. Selecting a label immediately shows and selects the matching customers, while preserving manual review, dedupe, the 50-recipient safety cap, and the existing throttled runner.

## Current behavior

`wa-camp-label-filter` filters `_waCampCustomers()`, but selection is a separate persistent Set. Changing the label can leave a confusing count, and there is no explicit matched-vs-selected summary or one-action label targeting.

## Approved behavior

1. On every campaign open, the label dropdown lists every distinct customer label plus `All labels`.
2. Selecting a specific label:
   - Recomputes matching customers immediately.
   - Replaces the previous selection with unique phone numbers from that label, capped at 50, so two labels can never be mixed accidentally.
   - Displays the matching recipients with their names, phones, and colored labels.
   - Shows `selected / matched` and, when applicable, `First 50 only` / cap warning.
3. The user can deselect any person, use `Select all` / `Clear`, or narrow the visible list with the existing search. Search does not silently change the selected audience.
4. Selecting `All labels` never auto-selects the whole CRM. It clears the previous label-targeted selection; the user may then select people manually.
5. Send uses the current filtered, selected, deduplicated set exactly as before. Empty selection, >50, missing text, invalid phones, and campaign stop/progress behavior keep their existing guards.
6. No campaign is sent during implementation or visual verification.

## Implementation

- Add `waCampLabelChanged()` as the dropdown `onchange` handler.
- Add a small dedupe helper for phone numbers so auto-targeting and sending use the same normalization.
- Add a summary element beside the existing count and make the Select all button toggle to Clear when every visible phone is selected.
- Reuse `_waLabelChip` for recipient label colors.
- Keep all state in `_waCamp.sel`; no server route, campaign-runner, or database change.

## Edge cases

- Label with no matching valid-phone customers: empty list, zero selected, send remains blocked.
- More than 50 matches: select the first 50 only and show the cap warning.
- Duplicate customer records sharing a phone: one recipient only.
- Repeated label selection: idempotent; no duplicate selection.
- Closing/reopening composer: preserve current selection and rebuild the label vocabulary without forcing a new auto-selection until the user changes the label.

## Copy and accessibility

- New English strings get Arabic entries: `matching customers`, `selected`, `First 50 only`, `Clear`.
- The summary is readable by screen readers, and every recipient remains an actual checkbox row.

## Verification

- VM/unit tests for label change auto-selection, replacement on label switch, dedupe, >50 cap, zero-match, and All-labels behavior.
- Existing campaign runner tests remain unchanged and green.
- Browser verification of dropdown, summary, manual deselect, Select all/Clear, and search; no send button is clicked.
- Full test suite after implementation.
