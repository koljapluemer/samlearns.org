import assert from 'node:assert/strict';
import test from 'node:test';
import { createFollower, damp, nearestTo, placeCallout, towards } from 'theadoc/callout';

test('callouts sit beside their anchor, inside the bounds and off the panel', () => {
  const bounds = { left: 0, top: 0, right: 800, bottom: 600 };
  const free = placeCallout({ anchor: [400, 300], w: 200, h: 50, bounds });
  assert.ok(free.y + 50 <= 300 && free.x >= 400, 'prefers above and to the right');
  assert.deepEqual(free.edge, [free.x, free.y + 50]);
  const corner = placeCallout({ anchor: [790, 10], w: 200, h: 50, bounds });
  assert.ok(corner.x + 200 <= 800 && corner.y >= 0 && corner.y > 10, 'flips below and left near the corner');
  const panel = { left: 0, top: 200, right: 420, bottom: 600 };
  const beside = placeCallout({ anchor: [300, 400], w: 200, h: 50, bounds, avoid: [panel] });
  const box = { left: beside.x, right: beside.x + 200, top: beside.y, bottom: beside.y + 50 };
  assert.ok(box.left >= panel.right || box.bottom <= panel.top, 'keeps off the panel');
  assert.deepEqual(towards([0, 0], [10, 0], 4), [4, 0]);
  assert.deepEqual(towards([0, 0], [3, 0], 12), [3, 0]);
});

test('leaders end on the point nearest the callout box', () => {
  const box = { left: 100, top: 100, right: 200, bottom: 150 };
  assert.deepEqual(nearestTo([[0, 0], [210, 120], [150, 300]], box), [210, 120]);
  assert.equal(nearestTo([], box), undefined);
});

test('callouts placed around a shape keep off it', () => {
  const around = { left: 300, top: 250, right: 500, bottom: 350 };
  const { x, y } = placeCallout({ anchor: [400, 300], around, w: 150, h: 40, bounds: { left: 0, top: 0, right: 800, bottom: 600 }, prefer: [around] });
  assert.ok(y + 40 <= around.top || y >= around.bottom || x >= around.right || x + 150 <= around.left);
});

test('the card keeps its spot while its anchor drifts and glides when it must move', () => {
  const follower = createFollower({ tau: 0.1 });
  const bounds = { left: 0, top: 0, right: 800, bottom: 600 };
  const frame = (x, y, seconds) => follower.step({
    anchor: [x, y], around: { left: x - 20, right: x + 20, top: y - 20, bottom: y + 20 }, w: 200, h: 80, bounds, seconds,
  });
  const first = frame(400, 300, 0);
  const offset = [first.x - 400, first.y - 300];
  // Small drift over many frames: the offset stays, no jump to another side.
  let shown = first;
  for (let i = 1; i <= 60; i++) shown = frame(400 + i, 300 + i / 2, 1 / 60);
  const settled = [shown.x - 460, shown.y - 330];
  assert.ok(Math.abs(settled[0] - offset[0]) < 0.5 && Math.abs(settled[1] - offset[1]) < 0.5, `${settled} vs ${offset}`);
  // Drifting to the top edge forces a new spot below the anchor; the card glides there over several frames.
  let prev = { box: frame(460, 330, 1 / 60), y: 330 };
  let biggest = 0;
  for (let y = 326; y >= 40; y -= 4) {
    const box = frame(460, y, 1 / 60);
    biggest = Math.max(biggest, Math.abs((box.y - y) - (prev.box.y - prev.y)));
    assert.ok(box.y >= 0 && box.y + 80 <= 600);
    prev = { box, y };
  }
  assert.ok(prev.box.y > 40, 'moved below the anchor');
  assert.ok(biggest < 40, `largest jump ${biggest}px`);
  assert.equal(damp(0, 10, 0, 0.1), 0);
  assert.ok(Math.abs(damp(0, 10, 2, 0.1) - 10) < 1e-6);
});
