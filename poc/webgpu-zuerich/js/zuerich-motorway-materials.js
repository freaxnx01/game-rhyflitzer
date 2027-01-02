// PoC Zürich (#2809): the materials of the motorway's look -- its dark asphalt, its white lines and the galvanised steel of
// its guard rails. No texture is loaded. three.js is imported here, so only the browser loads this module
// (zuerich-motorway-mesh.js imports it behind nullInNode).
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cameraProjectionMatrix, color, float, floor, fwidth, length, max, min, mix, positionLocal, pow, screenSize, smoothstep, varying, vec3 } from 'three/tsl';
import { cityUniforms, createRoadSurfaceMaterial, tunnelLamp, tunnelSky, TUNNEL_LAMP_COLOUR } from './zuerich-materials.js';
import { MARKING_COLOURS } from './zuerich-marking-colours.js';
import { ASPHALT_DARK, ASPHALT_LIGHT } from './zuerich-ground-map.js';

/** px: a line never gets narrower on screen than this; beyond that distance it fades instead (see createMotorwayLineMaterial). */
export const LINE_MIN_PIXELS = 1.4;
// m: the shortest footprint the dashes are filtered over, so the float32 arc length cannot flicker at the camera's feet
const DASH_MIN_FOOTPRINT = 0.05;
// The painted share below which a fragment of a line's strip is left to the asphalt under it (the gaps of a dashed line).
const PAINT_CUT = 0.04;
// The share of its own colour the paint glows at under a tube's lamps (tunnelLamp).
const TUNNEL_PAINT_SHARE = 0.55;

// The carriageway's colour: a dark, nearly neutral asphalt, well under the road material's own pair (0x3a3732 / 0x5e5953).
const MOTORWAY_ASPHALT = 0x2b2a29;
// How much of the road material's grain is left (as a power of its ratio to its own mean): a motorway's surface is even, the
// blotches of a patched city street would read as paving from the driver's seat.
const GRAIN = 0.45;

/**
 * The motorway's carriageway: the road material's procedural asphalt (two-scale grit, puddles, the wet film and its
 * reflections) without the aerial photo's colour, which shows a motorway as pale as the fields beside it -- recoloured dark
 * and with less grain. It lies a hair over the road ribbon.
 */
export function createMotorwayAsphaltMaterial() {
  const mat = createRoadSurfaceMaterial(cityUniforms.uRoadWetness, false);
  const own = mat.colorNode;
  const mean = color(ASPHALT_DARK).add(color(ASPHALT_LIGHT)).mul(0.5);
  // the road's colour over its own mean carries the grain and the wet darkening: kept, the grain damped
  mat.colorNode = color(MOTORWAY_ASPHALT).mul(pow(max(own.div(mean), 0.001), vec3(GRAIN)))
    .mul(mix(float(1), float(0.82), smoothstep(0.2, 0.8, cityUniforms.uRoadWetness)));
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -1;
  mat.polygonOffsetUnits = -1;
  return mat;
}

/**
 * The white lines. The geometry is a strip along each line with `mwAcross` (the unit vector across it towards this vertex's
 * side, and half the painted width) and `mwDash` (arc length, stroke, period; period 0 = solid):
 * - the vertex stage widens a strip that would be narrower than LINE_MIN_PIXELS on screen and passes on the share of that
 *   width which is paint, so a distant line keeps its brightness spread over whole pixels instead of flickering in and out;
 * - the fragment stage cuts the dashes out of the strip with a box filter as long as the pixel's footprint along the line, so
 *   distant dashes settle to an even line of a third of the brightness.
 * Opaque: the unpainted share is the asphalt's mean colour, and where next to nothing is painted the fragment is dropped.
 */
export function createMotorwayLineMaterial() {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.75, metalness: 0 });
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -3;
  mat.polygonOffsetUnits = -3;

  const across = attribute('mwAcross', 'vec3');
  const dash = attribute('mwDash', 'vec3');
  const half = across.z;
  // world metres one pixel spans at the vertex's distance (the tiles' meshes are in world coordinates)
  const pixel = length(cameraPosition.sub(positionLocal)).mul(2).div(cameraProjectionMatrix.element(1).y.mul(screenSize.y));
  const drawnHalf = max(half, pixel.mul(LINE_MIN_PIXELS / 2));
  mat.positionNode = positionLocal.add(vec3(across.x, 0, across.y).mul(drawnHalf.sub(half)));
  const widthShare = varying(half.div(drawnHalf), 'vMwWidthShare');

  const s = varying(dash.x, 'vMwS');
  const stroke = varying(dash.y, 'vMwStroke');
  const period = varying(dash.z, 'vMwPeriod');
  const footprint = max(fwidth(s), DASH_MIN_FOOTPRINT);
  const safePeriod = max(period, 0.001);
  const painted = (x) => floor(x.div(safePeriod)).mul(stroke).add(min(x.sub(floor(x.div(safePeriod)).mul(safePeriod)), stroke));
  const dashShare = painted(s.add(footprint.mul(0.5))).sub(painted(s.sub(footprint.mul(0.5)))).div(footprint);
  const paint = widthShare.mul(period.greaterThan(0).select(dashShare, float(1))).clamp(0, 1);

  const asphalt = color(MOTORWAY_ASPHALT);
  // wet paint is a little darker, wet asphalt much darker (the road material's own factors)
  const wet = smoothstep(0.2, 0.8, cityUniforms.uRoadWetness);
  mat.colorNode = mix(asphalt.mul(mix(float(1), float(0.7), wet)), color(MARKING_COLOURS.line).mul(mix(float(1), float(0.88), wet)), paint);
  mat.maskNode = paint.greaterThan(PAINT_CUT);
  // #2858: in a road tube the paint is lit by the tube's lamps, as the floor under it is, and not by the sky
  const depth = attribute('depth', 'float');
  mat.emissiveNode = mat.colorNode.mul(TUNNEL_LAMP_COLOUR).mul(tunnelLamp(depth)).mul(TUNNEL_PAINT_SHARE);
  mat.aoNode = tunnelSky(depth);
  return mat;
}

/** Galvanised steel: the W beams and their posts. Seen from both sides (the median's rails from the other carriageway). */
export function createGuardRailMaterial() {
  const mat = new THREE.MeshStandardNodeMaterial({ color: 0xa9aeb1, roughness: 0.52, metalness: 0.55 });
  mat.side = THREE.DoubleSide;
  return mat;
}
