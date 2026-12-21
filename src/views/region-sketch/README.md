# Region Sketch

Study a few regions, sketch them from memory on a map, and see how well you know the topic's practice regions.

- `activity.js` holds the view's phases: study, draw, feedback, round summary, and the overview returning learners start on.
- `round.mjs` replays learning events as spaced repetition and picks a round.
- `progress.mjs` grades a sketch, says in words what was off, and works out where each region stands.

Things to know before changing it:

- The overview must not give answers away. A region due for review is listed but not on the map, and selecting it does not move the map there. Regions not started yet are dots.
- Learning events are kept forever. Those recorded before matches were kept have only a score, so `match` and `sketch` in their data are optional.
- The average match is the mean of each practice region's latest match, with 0 for regions not drawn yet. Never word it as a share of the map: a topic may leave regions out, and regions are not weighted by area.
