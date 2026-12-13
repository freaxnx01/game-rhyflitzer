// #1974: named tunnels in the J jump list, one row per drawn mouth, pose 15 m before it heading into the tube. Pure, no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tunnelEntries } from '../poc/webgpu-zuerich/js/zuerich-jump-tunnels.js';

const piece = (name, kind, pts, portals) => ({ id: 1, kind, name, cls: '', w: 7, gallery: false, pts, portals });
const ROAD = piece('Testtunnel', 'road', [[0, 0, 10], [50, 0, 11], [200, 0, 12]], [true, true]);

test('tunnelEntries_namedTunnel_oneRowPerMouth', () => {
  const rows = tunnelEntries([ROAD], null);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => r.group), ['Tunnels', 'Tunnels']);
  assert.deepEqual(rows.map((r) => r.label).sort(), ['Testtunnel (Ost)', 'Testtunnel (West)']);
});

test('tunnelEntries_pose_is15mBeforeTheMouthHeadingIn', () => {
  const west = tunnelEntries([ROAD], null).find((r) => r.label.endsWith('(West)'));
  assert.ok(Math.abs(west.pose.x - -15) < 0.5 && Math.abs(west.pose.z) < 0.5);
  assert.ok(Math.abs(west.pose.th) < 0.05);               // +x: into the tube
  const east = tunnelEntries([ROAD], null).find((r) => r.label.endsWith('(Ost)'));
  assert.ok(Math.abs(Math.abs(east.pose.th) - Math.PI) < 0.05);
});

test('tunnelEntries_unnamedAndEdgeOnlyPieces_haveNoRow', () => {
  assert.deepEqual(tunnelEntries([{ ...ROAD, name: '' }], null), []);
  assert.deepEqual(tunnelEntries([{ ...ROAD, portals: ['edge', false] }], null), []);
});

test('tunnelEntries_oneMouthOnly_noCompassSuffix', () => {
  const rows = tunnelEntries([{ ...ROAD, portals: [true, 'edge'] }], null);
  assert.deepEqual(rows.map((r) => r.label), ['Testtunnel']);
});

test('tunnelEntries_samePiecesOfOneNameAreMerged_nearEndsFormOneMouth', () => {
  const twin = piece('Testtunnel', 'road', [[0, 8, 10], [200, 8, 12]], [true, true]);
  assert.equal(tunnelEntries([ROAD, twin], null).length, 2);
});

test('tunnelEntries_nameWithoutTunnel_getsTheSuffixTunnelAndRailIsBahntunnel', () => {
  const rows = tunnelEntries([piece('Wasserwerkstrasse', 'road', [[0, 0, 1], [90, 0, 1]], [true, 'edge']),
    piece('Zürichbergtunnel', 'rail', [[0, 0, 1], [90, 0, 1]], [true, 'edge'])], null);
  assert.deepEqual(rows.map((r) => [r.label, r.sub]), [['Wasserwerkstrasse (Tunnel)', 'Strassentunnel'], ['Zürichbergtunnel', 'Bahntunnel']]);
});

const shipped = (name) => JSON.parse(fs.readFileSync(new URL(`../poc/webgpu-zuerich/data/${name}`, import.meta.url)));
test('shippedTunnels_namedOnesAreListed_posesInTheFrame_15mFromAMouth', () => {
  const rows = tunnelEntries(shipped('tunnels.json').tunnels, shipped('jump.json').districts);
  const { frame } = shipped('index.json');
  const labels = rows.map((r) => r.label);
  for (const name of ['Milchbucktunnel', 'Ulmbergtunnel', 'Zürichbergtunnel', 'Uetlibergtunnel', 'Käferbergtunnel']) {
    assert.ok(labels.some((l) => l.startsWith(name)), `${name} missing`);
  }
  assert.equal(new Set(labels).size, labels.length, 'labels are unique');
  for (const r of rows) {
    assert.ok(r.pose.x > frame.x0 && r.pose.x < frame.x1 && r.pose.z > frame.z0 && r.pose.z < frame.z1, `${r.label} outside the frame`);
    assert.ok(r.kreise.length > 0, `${r.label} has no Kreis`);
  }
});
