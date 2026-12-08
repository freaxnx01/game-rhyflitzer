import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrowFor, placeLabel } from '../poc/webgpu-zuerich/js/zuerich-label-place.js';

const view = { width: 1000, height: 600 };
const label = { width: 120, height: 20 };
const panel = { left: 600, right: 990, top: 50, bottom: 300 };   // the debug panel, top right
const at = (x, y, behind = false) => ({ x, y, behind });

test('arrowFor_eightDirections_pointTowardsTheTarget', () => {
  assert.equal(arrowFor(1, 0), '→');
  assert.equal(arrowFor(-1, 0), '←');
  assert.equal(arrowFor(0, 1), '↑');
  assert.equal(arrowFor(0, -1), '↓');
  assert.equal(arrowFor(1, 1), '↗');
  assert.equal(arrowFor(-1, -1), '↙');
});

test('placeLabel_onScreenClearOfThePanel_staysAtTheAnchorWithoutArrow', () => {
  const p = placeLabel({ ndc: at(-0.5, 0), view, label, panel });
  assert.equal(p.arrow, null);
  assert.equal(p.left, 250);   // centre x of the anchor
  assert.equal(p.top, 300);
});

test('placeLabel_anchorUnderThePanel_movesLeftOfIt', () => {
  const p = placeLabel({ ndc: at(0.7, 0.6), view, label, panel });   // pixel (850, 120)
  assert.equal(p.arrow, null);
  assert.ok(p.left + label.width / 2 <= panel.left, `right edge ${p.left + label.width / 2}`);
});

test('placeLabel_offScreenRight_clampsToTheEdgeWithArrowRight', () => {
  const p = placeLabel({ ndc: at(3, 0), view, label, panel });
  assert.equal(p.arrow, '→');
  assert.ok(p.left + label.width / 2 <= view.width);
});

test('placeLabel_offScreenTopRight_neverEntersThePanelRect', () => {
  const p = placeLabel({ ndc: at(4, 4), view, label, panel });
  assert.equal(p.arrow, '↗');
  const rect = { left: p.left - label.width / 2, right: p.left + label.width / 2, top: p.top - label.height, bottom: p.top };
  const overlaps = rect.left < panel.right && rect.right > panel.left && rect.top < panel.bottom && rect.bottom > panel.top;
  assert.equal(overlaps, false, JSON.stringify(rect));
  assert.ok(rect.left >= 0 && rect.right <= view.width && rect.top >= 0 && rect.bottom <= view.height);
});

test('placeLabel_behindTheCamera_pointsBackWithTheFlippedDirection', () => {
  const p = placeLabel({ ndc: at(0.4, 0, true), view, label, panel });
  assert.equal(p.arrow, '←');   // behind: the projection is mirrored, so the building is on the other side
});

test('placeLabel_noPanel_justClampsToTheScreen', () => {
  const p = placeLabel({ ndc: at(-5, 0), view, label, panel: null });
  assert.equal(p.arrow, '←');
  assert.ok(p.left - label.width / 2 >= 0);
});
