# onboarding

The first-time guide. `GuideTour` dims the page and points a ring, an arrow
and a card at real controls, one step at a time. `steps.js` holds the wording:
`homeSteps(workspaces)` for the dashboard and `boardSteps({ whiteboard })` for a board
(`whiteboard` adds a step before "Move a card"; `BoardPage` sets it for editors).

- The whiteboard step points at the board page's Whiteboard button.
- Controls are found by a `data-guide` attribute (`new-workspace`, `new-team`,
  `new-board`, `whiteboard`), or on a board by the first draggable card. Keep the attribute
  when moving a button; without a match the card is centred with no arrow.
- `hooks/useGuide.js` decides when a part opens; `api/guideApi.js` remembers it
  per user, in this browser.
- "How it works" in the sidebar replays it: on a board with a movable card it
  shows that step, anywhere else it starts on the dashboard.
