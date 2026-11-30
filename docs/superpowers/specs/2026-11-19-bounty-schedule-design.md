# Bounty schedule on the create page: design

Date: 2026-11-19. Approved by the author from the browser mockup `timeline-b-datepicker-v2`.

## Why

The create page asked for the bounty's dates with a bare date picker (the submission deadline)
and a text field (review days), and only showed the phases once both were valid. The author
found it unclear and wanted an interactive timeline, shown from the start with the default values.

## What the owner sees

A "schedule" block replaces the deadline and review-period fields, in the form's column:

- **The timeline**, always visible: reviewers join (fixed) → submissions → review, labelled under
  the bar with today, the registration end, the deadline and the review end, each with its year
  ("Dec 17, 2027"), plus the lengths. The bar scales to the whole span (today → review end), so
  it never overflows; a phase too short to read keeps 10% of the bar.
- **Reviewers join**, read-only: the admin's registration length, "until <date> · earlier if
  every seat fills".
- **Submissions**: length buttons — the admin's minimum first ("4 weeks · min"), then 6, 8 and 12
  weeks (only those above the minimum) — and a "deadline" date picker.
- **Review**: length buttons — the minimum first ("3 days · min"), then 1 and 2 weeks above it —
  and an "ends" date picker.
- A summary line: "Hunters submit until Thu, Jan 14, 2027 · reviewers score until Sun, Jan 17, 2027".
- **No times of day** (the author, after the mockup): dates only, in the pickers and the labels.

The side panel keeps what the bounty locks and the create button; its preview timeline goes away.

## Behaviour

- Defaults: both minimums are selected, so the form is valid without touching the schedule.
- The page keeps two lengths, in whole days. A length button sets one; the dates follow. A picked
  date sets the phase's length to the whole days between its start and that date; the matching
  length button lights up if there is one, otherwise none. The dates therefore fall at the time of
  day the bounty is created (the bounty page shows the exact time).
- The submission length counts from the registration end, the review length from the deadline.
  Moving the deadline keeps the review's length.
- A date below the minimum is shown with an error naming the earliest allowed date, and blocks
  creation. Lengths don't change with the clock, so a valid schedule stays valid.
- Lengths read "4 weeks", "3 days", "34 days"; a demo deployment's minimum can read "5 minutes".

## Approaches considered

- **A. Drag handles on the bar** — the most "dynamic", but imprecise and fiddly on a phone.
- **B. Length buttons under each phase** — exact values in one click. **Picked, with a date
  picker per phase** (the author's addition) for any other date.
- **C. Vertical schedule with sliders** — the most explicit, but tall and slider-bound.

## Left to the builder (Claude's calls)

- The contract takes lengths, and so does the page: it sends the two lengths as they are
  (`openDelay`, `reviewDelay`). The old 10-minute deadline margin is dropped: the contract checks
  lengths, not dates, so mining time can't make them fall short.
- Labels, accessibility (`aria-pressed` buttons in labelled groups, labelled pickers) and the
  component's name and place (`components/BountySchedule.tsx`).
