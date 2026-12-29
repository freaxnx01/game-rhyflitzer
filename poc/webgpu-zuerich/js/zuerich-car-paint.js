// #2787: the paint of the Zürich PoC's traffic cars -- one TSL material per kind draws everything on the lofted body from the
// object-space position and normal: glass, seals and pillars, lamps, grille, door seams and handles, a plate, the brake lights
// and the indicators, so a kind stays one instanced draw call; a second, small material draws the turning wheels. Adapted from
// the New York demo (poc/webgpu/js/cars.js, "Slop New York", MIT, (c) 2026 Mr.doob; the demo's file is untouched): without its
// taxi, police and livery cars, roof sign and badges, with a plain European plate, windows in the van's rear doors and the
// night taken from this page. No brand marks. The frame is the demo's (+z forward, +x left), see the shape module.
//
// Per instance: `paintColor` (vec3, linear) and `carState` (vec4: brake, left (+x) and right (-x) indicator lit this moment,
// a style code from carStyleCode); the wheels read `wheelStyle` (the same code).
import * as THREE from 'three/webgpu';
import {
  Fn, If, float, vec2, vec3, vec4, color, attribute, varying, vertexStage, sin, cos, atan, pow, dot, abs, fract, floor, min, max,
  clamp, mix, step, smoothstep, length, fwidth, normalView, positionViewDirection, uniform, texture
} from 'three/tsl';
import { carLayout, polygonPlanes, glassOutlines } from './zuerich-car-shape.js';
import { CAR_PARTS } from './zuerich-car-loft.js';

const PILLAR_HALF_WIDTH = 0.05;   // m: half the width of a pillar across the side glass

/** 0 by day, 1 at night: the headlamps and tail lamps of every traffic car (set by zuerich-car-mesh.js each frame). */
export const carNight = uniform(0);

// IQ polynomial smooth maximum: rounds the corners of max()-combined half-plane distances
const smax = (a, b, k) => {
  const h = max(float(k).sub(abs(a.sub(b))), 0.0).div(k);
  return max(a, b).add(h.mul(h).mul(k * 0.25));
};

// Signed distance (approximate outside, exact inside) to a convex polygon given as outward half-planes [nx, ny, c],
// and the screen footprint across its nearest edge: the per-axis footprints (fu, fv) of the polygon's coordinates
// weighted by the normal of the half-plane that dominates the distance
const polygonEdge = (px, py, planes, k, fu, fv) => {
  let d = null;
  let w = null;
  let nearest = null;
  for (const [nx, ny, c] of planes) {
    const e = px.mul(nx).add(py.mul(ny)).sub(c);
    const we = fu.mul(Math.abs(nx)).add(fv.mul(Math.abs(ny)));
    if (d === null) {
      d = nearest = e;
      w = we;
    } else {
      d = smax(d, e, k);
      w = mix(w, we, step(nearest, e));
      nearest = max(nearest, e);
    }
  }
  return { d, w };
};


/** Packs a car's style into carState.w: metallic paint 0..1, trim 0..3 (1 chrome, 2 black, 3 black roof), wheel style 0..3. */
export function carStyleCode({ metallic = 0, trim = 0, wheel = 0 } = {}) {
  return ((metallic & 1) << 3) + ((trim & 3) << 4) + ((wheel & 3) << 6);
}

// Shared procedural alloy rim, spoke, brake-rotor & tyre rubber evaluation used by both `createLoftedCarMaterial`
// (for highway cars & >90 m proxies) and `createCarWheelMaterial` (for <90 m 3D spinning wheels), keeping near/far
// wheel appearance identical across the LOD boundary.
function evalAlloyColor(wheelVec, rNorm, fwRing, fwSpoke, isBlackout, wheelCode) {
  const one = float(1.0);
  const fadeMed = (w) => smoothstep(0.042, 0.012, w);
  const wAngle = atan(wheelVec.y, wheelVec.x);
  const inSpokeZone = smoothstep(0.14, 0.18, rNorm).mul(smoothstep(0.63, 0.59, rNorm));
  const wSel1 = step(abs(wheelCode.sub(1.0)), 0.25);
  const wSel2 = step(abs(wheelCode.sub(2.0)), 0.25);
  const spokeVal = float(0.0).toVar();
  If(wSel2.greaterThan(0.5), () => {
    const fork = mix(float(0.62), float(0.22), smoothstep(0.34, 0.56, rNorm));
    spokeVal.assign(smoothstep(0.26, 0.1, abs(cos(wAngle.mul(7.0)).sub(fork))));
  }).ElseIf(wSel1.greaterThan(0.5), () => {
    spokeVal.assign(smoothstep(0.32, 0.62, cos(wAngle.mul(10.0).add(rNorm.mul(2.2)))));
  }).Else(() => {
    const c5 = abs(cos(wAngle.mul(5.0)));
    spokeVal.assign(smoothstep(0.54, 0.68, c5).mul(one.sub(smoothstep(0.86, 0.94, c5).mul(smoothstep(0.24, 0.34, rNorm)))));
  });
  const spokes = mix(float(0.55), spokeVal, fadeMed(fwSpoke)).mul(inSpokeZone);
  const rimRing = smoothstep(0.59, 0.62, rNorm).mul(smoothstep(0.695, 0.675, rNorm));
  const centerHub = smoothstep(0.2, 0.16, rNorm);
  const lugHoles = smoothstep(0.145, 0.115, rNorm)
    .mul(smoothstep(0.08, 0.105, rNorm))
    .mul(smoothstep(0.4, 0.7, cos(wAngle.mul(5.0))))
    .mul(fadeMed(max(fwRing, fwSpoke)));
  const centerCap = smoothstep(0.075, 0.055, rNorm);
  const alloyMetal = clamp(max(spokes, max(rimRing, centerHub)).sub(max(lugHoles.mul(0.85), centerCap.mul(0.75))), 0.0, 1.0);
  const brakeDisc = smoothstep(0.2, 0.24, rNorm).mul(smoothstep(0.5, 0.46, rNorm)).mul(one.sub(alloyMetal));
  const brakeCaliper = brakeDisc.mul(smoothstep(0.15, 0.25, wheelVec.x)).mul(smoothstep(0.05, 0.15, wheelVec.y));
  const wheelFinish = mix(color(0xd8e0e8), color(0x4a5058), max(isBlackout, step(abs(wheelCode.sub(3.0)), 0.25)));
  const rotorCol = mix(mix(color(0x0c0f13), color(0x3e444b), brakeDisc), color(0x8a1c20), brakeCaliper);
  return mix(rotorCol, wheelFinish, alloyMetal);
}

function evalTyreColor(rNorm, fwRing) {
  const sidewallRib = smoothstep(0.018, 0.004, abs(rNorm.sub(0.8))).mul(0.06).mul(smoothstep(0.018, 0.005, fwRing));
  const tyreShade = smoothstep(0.88, 0.96, rNorm).mul(-0.14).add(0.92).add(sidewallRib);
  return color(0x17191c).mul(tyreShade);
}
/**
 * The material of the turning wheels (buildWheelGeometry of radius `wheelRadius`, instanced): reads the per-instance
 * `wheelStyle` (a carStyleCode) for the rim's pattern and finish.
 */
export function createCarWheelMaterial(wheelRadius) {
  const wCode = attribute('wheelStyle', 'float');
  const vWheel = varying(
    vertexStage(vec2(step(abs(floor(fract(floor(wCode.div(16.0).add(0.01)).mul(0.25)).mul(4.0).add(0.5)).sub(2.0)), 0.25), floor(wCode.div(64.0).add(0.01))))
  );
  const isBlackout = vWheel.x;
  const wheelCode = vWheel.y;
  const p = attribute('position', 'vec3');
  const partId = attribute('partId', 'float');
  const isAlloy = step(abs(partId.sub(CAR_PARTS.ALLOY)), 0.25);
  const isTyre = step(abs(partId.sub(CAR_PARTS.TYRE)), 0.25);
  const invR = float(1 / wheelRadius);

  const colorFn = Fn(() => {
    const outCol = vec3(color(0x181b1f)).toVar();
    const wheelVec = vec2(p.z, p.y);
    const wheelDist = length(wheelVec);
    const rNorm = wheelDist.mul(invR);
    const fwZY = max(vec2(fwidth(p.z), fwidth(p.y)), vec2(0.0005)).toVar();
    const wheelDir = wheelVec.div(max(wheelDist, 0.0001));
    const fwRing = abs(wheelDir.x).mul(fwZY.x).add(abs(wheelDir.y).mul(fwZY.y));
    const fwSpoke = abs(wheelDir.y).mul(fwZY.x).add(abs(wheelDir.x).mul(fwZY.y));

    If(isAlloy.greaterThan(0.5), () => {
      outCol.assign(evalAlloyColor(wheelVec, rNorm, fwRing, fwSpoke, isBlackout, wheelCode));
    }).ElseIf(isTyre.greaterThan(0.5), () => {
      outCol.assign(evalTyreColor(rNorm, fwRing));
    });
    return outCol;
  });

  const mat = new THREE.MeshStandardNodeMaterial();
  mat.envMapIntensity = 1.0;
  mat.colorNode = colorFn();
  mat.roughnessNode = mix(float(0.78), float(0.26), isAlloy);
  mat.metalnessNode = mix(float(0.04), float(0.8), isAlloy);
  return mat;
}

let plateTexture = null;

// One small generated atlas serves every plate: four white plates with a row of dark blocks where the characters would be
// (nothing to read, no country, no canton), with mipmaps for distant traffic.
function carPlateTexture() {
  if (plateTexture) return plateTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  for (let row = 0; row < 4; row++) {
    const y0 = row * 64;
    ctx.fillStyle = '#e9ebe8';
    ctx.fillRect(0, y0, 128, 64);
    ctx.fillStyle = '#23262a';
    let x = 14;
    for (let k = 0; k < 7; k++) {
      const wide = 8 + ((row * 5 + k * 3) % 4);
      if (k !== 2) ctx.fillRect(x, y0 + 20 + ((row + k) % 2) * 2, wide, 24 - ((row + k) % 2) * 4);
      x += wide + 5;
    }
  }
  plateTexture = new THREE.CanvasTexture(canvas);
  plateTexture.colorSpace = THREE.SRGBColorSpace;
  plateTexture.anisotropy = 8;
  return plateTexture;
}

/**
 * The material of a kind's body (near model and proxy alike). Every mask is built once and shared by the colour, roughness,
 * metalness and emissive graphs (TSL turns nodes used more than once into temporaries), so the fragment shader evaluates each
 * SDF a single time.
 */
export function createCarBodyMaterial(spec) {
  const L = carLayout(spec);
  const cab = spec.cabin;
  const state = attribute('carState', 'vec4');
  const paint = attribute('paintColor', 'vec3');

  // Decode the per-instance style code (metallic 0..1, trim 0..3, wheel 0..3) in the vertex stage
  const wCode = state.w;
  const vStyle = varying(
    vertexStage(
      vec4(
        floor(fract(wCode.div(8.0)).mul(8.0).add(0.5)),
        step(0.5, fract(floor(wCode.div(8.0).add(0.01)).mul(0.5))),
        floor(fract(floor(wCode.div(16.0).add(0.01)).mul(0.25)).mul(4.0).add(0.5)),
        floor(wCode.div(64.0).add(0.01))
      )
    )
  );
  const isMetallic = vStyle.y;
  const trimCode = vStyle.z;
  const wheelCode = vStyle.w;

  const axleZ = float(spec.wheelZ);
  const wheelR = float(spec.wheelRadius);
  const archR = L.archR;

  // Glass outlines from the glasshouse layout (zuerich-car-shape.js): side windows in side view (z, y), windscreen and rear
  // window from above (|x|, z). cab.glassEnd stops the side glass ahead of the deck, so the last pillar stays body colour.
  const bc = L.belt.cowl;
  const bd = L.belt.deck;
  const rf = L.rail.front;
  const outlines = glassOutlines(spec);
  const glassEndZ = outlines.glassEnd;
  const sideGlassPlanes = polygonPlanes(outlines.side.points, outlines.side.margins);
  const frontGlassPlanes = polygonPlanes(outlines.front.points, outlines.front.margins);
  const rearGlassPlanes = outlines.rear ? polygonPlanes(outlines.rear.points, outlines.rear.margins) : null;
  const [hlX, hlY, hlW, hlH] = spec.headlight;
  const [tlX, tlY, tlW, tlH] = spec.taillight;
  const [grY, grW, grH] = spec.grille;
  const [inY, inW, inH] = spec.intake;
  const [plateF, plateR] = spec.plates;
  const frontZone = spec.zFront - 0.58;
  const rearZone = spec.zRear + 0.58;
  const sillY = spec.sill[1][1];
  const rearSill = spec.tail.sill[1];
  const trunkBot = Math.min(spec.bumperLine[1], plateR - 0.115);
  const one = float(1.0);

  const p = attribute('position', 'vec3');
  const n = attribute('normal', 'vec3');
  const partId = attribute('partId', 'float');
  const isPart = (id) => step(abs(partId.sub(id)), 0.25);
  const isBody = isPart(CAR_PARTS.BODY);
  const isWindow = isPart(CAR_PARTS.WINDOW);
  const isTyre = isPart(CAR_PARTS.TYRE);
  const isAlloy = isPart(CAR_PARTS.ALLOY);
  const isMirror = isPart(CAR_PARTS.MIRROR);
  const ax = abs(p.x);
  const isSide = smoothstep(0.45, 0.7, abs(n.x));
  const belt = mix(float(bd.y), float(bc.y), clamp(p.z.sub(cab.deck).div(cab.cowl - cab.deck), 0.0, 1.0));
  const ndv = clamp(dot(normalView, positionViewDirection), 0.0, 1.0);
  const fresnel = pow(one.sub(ndv), 3.2);

  // Per-axis screen footprint of the object-space position, taken outside the branches (derivatives need uniform
  // control flow). Every edge and sub-pixel fade uses the footprint across itself: on a side seen at a grazing angle
  // z is foreshortened but y is not, so horizontal lines stay sharp while door seams soften (anisotropic filtering).
  const fwp = max(fwidth(p), vec3(0.0005)).toVar();
  const fwX = fwp.x;
  const fwY = fwp.y;
  const fwZ = fwp.z;
  const fwXY = vec2(fwX, fwY);
  const fwXZ = vec2(fwX, fwZ);
  const fwZY = vec2(fwZ, fwY);
  const fadeFine = (w) => smoothstep(0.018, 0.005, w);
  const fadeMed = (w) => smoothstep(0.042, 0.012, w);
  // Edges ramp over one footprint (crisp but anti-aliased); bands |d| < h are box-filtered exactly, so thin lines
  // narrow and lighten smoothly below a pixel instead of being faded out. Only periodic patterns need the fades.
  const cov = (d, w) => smoothstep(w.mul(0.5), w.mul(-0.5), d);
  const band = (d, h, w) => clamp(min(d.add(h), w.mul(0.5)).sub(max(d.sub(h), w.mul(-0.5))).div(w), 0.0, 1.0);
  // Rounded-rect distance and the footprint across its nearest edge (the box's dominant axis), from the per-axis
  // footprints of its two coordinates
  const rrectEdge = (pt, hs, rad, fw2) => {
    const q = abs(pt).sub(hs).add(rad);
    return { d: length(max(q, vec2(0.0))).add(min(max(q.x, q.y), 0.0)).sub(rad), w: mix(fw2.y, fw2.x, step(q.y, q.x)) };
  };
  const rrect = (pt, hs, rad, fw2) => {
    const e = rrectEdge(pt, hs, rad, fw2);
    return cov(e.d, e.w);
  };
  // Footprint across the edge of max(a, b) / min(a, b) of two 1D distances with footprints wa, wb
  const maxEdgeW = (a, b, wa, wb) => mix(wa, wb, step(a, b));
  const minEdgeW = (a, b, wa, wb) => mix(wa, wb, step(b, a));

  const isTwoTone = step(abs(trimCode.sub(3.0)), 0.25);
  const isBlackout = step(abs(trimCode.sub(2.0)), 0.25);
  const hasChrome = max(float(spec.chrome ? 1.0 : 0.0), step(abs(trimCode.sub(1.0)), 0.25)).mul(one.sub(isBlackout));

  // Wheel arches: distance from the nearest axle in side view (or from the hub of a centred, spinning wheel)
  const isCenteredWheel = step(abs(p.z), wheelR.add(0.05)).mul(max(isTyre, isAlloy));
  const wheelVec = mix(vec2(abs(p.z).sub(axleZ), p.y.sub(wheelR)), vec2(p.z, p.y), isCenteredWheel);
  const wheelDist = length(wheelVec);
  const rNorm = wheelDist.div(wheelR);
  // Footprints across the wheel's rings (radial) and spokes (tangential) in the (z, y) wheel plane
  const wheelDir = wheelVec.div(max(wheelDist, 0.0001));
  const fwRing = abs(wheelDir.x).mul(fwZ).add(abs(wheelDir.y).mul(fwY));
  const fwSpoke = abs(wheelDir.y).mul(fwZ).add(abs(wheelDir.x).mul(fwY));
  const proxyAlloy = isTyre.mul(cov(rNorm.sub(0.60).mul(wheelR), fwRing)).mul(smoothstep(0.68, 0.82, abs(n.x)));
  const isAlloyFace = max(isAlloy, proxyAlloy);
  const isTyreRubber = isTyre.sub(proxyAlloy);

  const paintLuma = dot(paint, vec3(0.299, 0.587, 0.114));
  const whiteComp = mix(float(0.98), float(0.84), smoothstep(0.60, 0.92, paintLuma));
  const paintFlop = mix(one, ndv.mul(0.22).add(0.82), isMetallic);
  const basePaint = paint.mul(whiteComp).mul(paintFlop);
  const archLip = smoothstep(archR + 0.05, archR - 0.005, wheelDist).mul(smoothstep(0.6, 0.9, ax));
  const ao = smoothstep(0.22, 0.66, p.y).mul(0.2).add(0.8).mul(one.sub(archLip.mul(0.55)));
  const tlSize = vec2(tlW * 1.04, tlH * 1.2);

  // The van's rear door windows: a pane in each door, in rear view (|x|, y), on the tail's wall only
  const rearDoorWindow = () => {
    const [wx, wy, ww, wh] = outlines.rearWindows;
    const e = rrectEdge(vec2(ax.sub(wx), p.y.sub(wy)), vec2(ww, wh), 0.05, fwXY);
    return { d: e.d, w: e.w, wall: smoothstep(-0.15, -0.45, n.z).mul(smoothstep(rearZone + 0.05, rearZone - 0.05, p.z)) };
  };

  // Shared glasshouse polygon evaluation (used by colorNode, roughnessNode & metalnessNode on CAR_PARTS.WINDOW only)
  const evalWindowGlass = () => {
    const side = polygonEdge(p.z, p.y, sideGlassPlanes, 0.065, fwZ, fwY);
    let dSideG = side.d;
    let wSideG = side.w;
    const pillarCut = (zp, halfWidth) => {
      const e = float(halfWidth).sub(abs(p.z.sub(zp)));
      wSideG = maxEdgeW(dSideG, e, wSideG, fwZ);
      dSideG = max(dSideG, e);
    };
    for (const zp of outlines.pillars) pillarCut(zp, PILLAR_HALF_WIDTH);
    if (cab.pillars.length === 1) pillarCut(cab.roofRear - 0.04, 0.014);
    const front = polygonEdge(ax, p.z, frontGlassPlanes, 0.085, fwX, fwZ);
    const sideGlass = cov(dSideG, wSideG);
    const frontGlass = cov(front.d, front.w);
    const rear = rearGlassPlanes ? polygonEdge(ax, p.z, rearGlassPlanes, 0.085, fwX, fwZ) : null;
    const door = outlines.rearWindows ? rearDoorWindow() : null;
    const rearGlass = rear ? cov(rear.d, rear.w) : door ? cov(door.d, door.w).mul(door.wall) : float(0.0);
    const glass = max(max(sideGlass, frontGlass), rearGlass);
    // The seal follows the nearest outline, filtered across that outline; along the side it follows the glass itself, so a
    // pillar between two panes is body colour with a seal on each side (it reads as a pillar from across the street)
    let dSeal = dSideG;
    let wSeal = wSideG;
    for (const o of rear ? [front, rear] : [front]) {
      wSeal = minEdgeW(dSeal, o.d, wSeal, o.w);
      dSeal = min(dSeal, o.d);
    }
    let seal = cov(dSeal.sub(0.016), wSeal);
    if (door) seal = max(seal, cov(door.d.sub(0.016), door.w).mul(door.wall));
    return { glass, frontGlass, rearGlass, seal };
  };

  // Lamp, roof-sign & CHMSL masks shared by the colour and emissive graphs (each evaluates them in its own branch)
  const headlightMasks = () => {
    const hlUV = vec2(ax.sub(hlX), p.y.sub(hlY).sub(ax.sub(hlX).mul(0.032)));
    const headlight = rrect(hlUV, vec2(hlW, hlH), 0.014, fwXY).mul(smoothstep(0.02, 0.25, n.z));
    const turnFront = smoothstep(hlW * 0.76, hlW * 0.83, hlUV.x).mul(headlight);
    const lit = headlight.mul(one.sub(turnFront));
    const projUV = vec2(abs(hlUV.x.add(hlW * 0.09)).sub(hlW * 0.25), hlUV.y.sub(hlH * 0.08));
    const proj = rrectEdge(projUV, vec2(hlW * 0.165, hlH * 0.44), 0.009, fwXY);
    const drlH = max(abs(hlUV.y.add(hlH * 0.60)), max(hlUV.x.sub(hlW * 0.67), float(-hlW * 0.82).sub(hlUV.x)));
    const drlV = max(abs(hlUV.x.sub(hlW * 0.67)), max(hlUV.y.sub(hlH * 0.48), float(-hlH * 0.60).sub(hlUV.y)));
    return {
      headlight,
      turnFront,
      projBucket: cov(proj.d.sub(0.008), proj.w).mul(lit),
      projRing: cov(proj.d.sub(0.002), proj.w).mul(lit),
      headlightLens: cov(proj.d.add(0.004), proj.w).mul(lit),
      drl: cov(min(drlH, drlV).sub(0.0045), minEdgeW(drlH, drlV, fwY, fwX)).mul(lit)
    };
  };
  const taillightMasks = () => {
    const tlUV = vec2(ax.sub(tlX), p.y.sub(tlY));
    const tail = rrectEdge(tlUV, tlSize, 0.018, fwXY);
    const taillight = cov(tail.d, tail.w).mul(smoothstep(0.02, 0.25, n.z.negate()));
    const lowerStrip = smoothstep(-tlH * 0.42, -tlH * 0.54, tlUV.y);
    return {
      tlUV,
      taillight,
      tailLens: cov(tail.d.add(0.0045), tail.w).mul(taillight),
      turnRearSection: lowerStrip.mul(smoothstep(0.0, tlW * 0.08, tlUV.x)),
      reverseRearSection: lowerStrip.mul(smoothstep(tlW * 0.04, -tlW * 0.04, tlUV.x)),
      ledBar: max(band(tlUV.y.sub(tlH * 0.36), 0.0085, fwY), band(tlUV.y.add(tlH * 0.02), 0.0085, fwY))
    };
  };
  const chmslMask = (rearGlass) => spec.barnDoors
    ? rrect(vec2(p.x, p.y.sub(spec.barnDoors[1] + 0.055)), vec2(0.16, 0.015), 0.005, fwXY)
        .mul(smoothstep(-0.15, -0.45, n.z))
        .mul(smoothstep(rearZone + 0.05, rearZone - 0.05, p.z))
    : rrect(vec2(p.x, p.z.sub(cab.roofRear - 0.075)), vec2(0.16, 0.011), 0.005, fwXZ)
        .mul(rearGlass())
        .mul(smoothstep(-0.05, -0.2, n.z));

  // ---- Colour (per-part If branches so each fragment only evaluates its own part's masks) ---------------------------
  const colorFn = Fn(() => {
    const outCol = vec3(color(0x181b1f)).toVar();

    // Sample plate texture outside If() so hardware mipmaps + anisotropy filter cleanly without derivative issues
    const plateVariant = floor(fract(paint.r.mul(7).add(paint.g.mul(13)).add(paint.b.mul(17))).mul(4));
    const isFrontSide = smoothstep(-0.02, 0.02, n.z);
    const plateSignX = mix(float(-0.31), float(0.31), isFrontSide);
    const plateCenterY = mix(float(plateR), float(plateF), isFrontSide);
    const plateUV = vec2(
      clamp(p.x.div(plateSignX).add(0.5), 0.02, 0.98),
      clamp(p.y.sub(plateCenterY).div(0.115).add(0.5), 0.06, 0.94).add(plateVariant).div(4.0)
    );
    const plateCol = texture(carPlateTexture(), plateUV).rgb;

    If(isBody.greaterThan(0.5), () => {
      const bCol = vec3(basePaint.mul(ao)).toVar();
      if (spec.cladding > 0) {
        const clad = max(smoothstep(spec.cladding + 0.01, spec.cladding - 0.01, p.y), smoothstep(archR + 0.068, archR + 0.052, wheelDist));
        bCol.assign(mix(bCol, color(0x1d2024), clad));
      }
      const grime = smoothstep(sillY + 0.16, sillY - 0.01, p.y).mul(0.2);
      bCol.assign(mix(bCol, color(0x2d2b28), grime));

      // Side doors, handles & liveries (evaluated only on side-facing body fragments)
      If(isSide.greaterThan(0.05), () => {

        const frontOfSlide = spec.slidingDoor ? smoothstep(spec.slidingDoor[0] + 0.02, spec.slidingDoor[0] + 0.06, p.z) : one;
        const sideDoorMask = spec.slidingDoor ? max(frontOfSlide, step(p.x, 0.0)) : one;
        const topDoorFade = spec.slidingDoor ? mix(one, smoothstep(0.0, -0.015, p.y.sub(belt)), frontOfSlide) : smoothstep(0.0, -0.015, p.y.sub(belt));
        const onDoors = isSide.mul(smoothstep(sillY + 0.04, sillY + 0.07, p.y)).mul(topDoorFade).mul(sideDoorMask);
        let seams = float(0.0);
        for (const zd of spec.doors) seams = max(seams, band(p.z.sub(zd), 0.0035, fwZ));
        let hDistZ = abs(p.z.sub(spec.handles[0]));
        for (let i = 1; i < spec.handles.length; i++) hDistZ = min(hDistZ, abs(p.z.sub(spec.handles[i])));
        const hUV = vec2(hDistZ, p.y.sub(belt.sub(0.092)));
        const handle = rrectEdge(hUV, vec2(0.066, 0.0085), 0.005, fwZY);
        const handleBar = cov(handle.d, handle.w).mul(onDoors);
        const pocket = rrectEdge(vec2(hDistZ, hUV.y.add(0.002)), vec2(0.028, 0.015), 0.009, fwZY);
        const handlePocket = cov(pocket.d.sub(0.004), pocket.w)
          .mul(one.sub(handleBar))
          .mul(onDoors);
        bCol.assign(bCol.mul(one.sub(seams.mul(onDoors).mul(0.58))).mul(one.sub(handlePocket.mul(0.68))));
        bCol.assign(mix(bCol, mix(bCol.mul(1.12), color(0xd8dfe6), hasChrome.mul(0.75)), handleBar));
        if (spec.slidingDoor) {
          const sdRear = spec.slidingDoor[1];
          const slideTrack = rrect(vec2(p.z.sub(sdRear - 0.42), p.y.sub(belt.sub(0.048))), vec2(0.42, 0.009), 0.004, fwZY)
            .mul(step(p.x, 0.0))
            .mul(isSide);
          bCol.assign(mix(bCol, color(0x121519), slideTrack));
        }
      });

      // Front fascia: headlamps, honeycomb grille, lower intake, air curtains & front NY license plate
      If(p.z.greaterThan(frontZone).and(n.z.greaterThan(0.02)), () => {
        const front = smoothstep(0.12, 0.38, n.z);
        const hoodSeam = band(p.y.sub(spec.bumperLine[0]), 0.0035, fwY)
          .mul(cov(ax.sub(hlX - hlW * 0.5), fwX))
          .mul(front);
        bCol.assign(bCol.mul(one.sub(hoodSeam.mul(0.52))));

        const g = rrectEdge(vec2(p.x, p.y.sub(grY)), vec2(grW, grH), 0.015, fwXY);
        const grille = cov(g.d, g.w).mul(front);
        const grilleOuter = cov(g.d.sub(0.013), g.w).mul(front);
        const grilleWing = band(p.y.sub(grY + grH * 0.12), 0.0045, fwY).mul(grille);
        const grilleFrame = max(grilleOuter.sub(grille), grilleWing.mul(0.75));
        const intake = rrect(vec2(p.x, p.y.sub(inY)), vec2(inW, inH), 0.032, fwXY).mul(front);
        const airCurtain = rrect(vec2(ax.sub(hlX + hlW * 0.42), p.y.sub(inY + 0.03)), vec2(0.042, inH * 0.85), 0.014, fwXY).mul(front);
        const meshWave = smoothstep(-0.1, 0.35, sin(p.x.add(p.y).mul(110.0)).mul(sin(p.x.sub(p.y).mul(110.0))));
        const meshPattern = mix(float(0.68), meshWave.mul(0.38).add(0.52), fadeFine(max(fwX, fwY)));
        const slatWave = smoothstep(0.3, 0.6, fract(p.y.mul(52.0)));
        const intakeSlats = mix(float(0.72), slatWave.mul(0.35).add(0.55), fadeFine(fwY));
        const frameCol = mix(color(0x181b20), color(0xd2d8de), hasChrome);
        bCol.assign(mix(bCol, frameCol, grilleFrame));
        bCol.assign(mix(bCol, color(0x101317).mul(meshPattern), grille.mul(one.sub(grilleWing))));
        bCol.assign(mix(bCol, color(0x0f1216).mul(intakeSlats), max(intake, airCurtain)));

        const { headlight, turnFront, projBucket, projRing, headlightLens, drl } = headlightMasks();
        const lampBezel = mix(mix(color(0x13171d), color(0x4a535e), projBucket), color(0x9ea8b2), projRing.mul(0.78));
        const lampColor = mix(mix(lampBezel, color(0xf4f8ff), headlightLens), color(0xffffff), drl);
        bCol.assign(mix(bCol, mix(lampColor, color(0xb85e16), turnFront), headlight));

        const frontPlateEdge = rrectEdge(vec2(p.x, p.y.sub(plateF)), vec2(0.155, 0.055), 0.008, fwXY);
        const plateRecessF = cov(frontPlateEdge.d.sub(0.015), frontPlateEdge.w).mul(front);
        const plateFront = cov(frontPlateEdge.d, frontPlateEdge.w).mul(front);
        bCol.assign(mix(bCol, color(0x1e2227), plateRecessF));
        bCol.assign(mix(bCol, plateCol, plateFront));
      }).ElseIf(p.z.lessThan(rearZone).and(n.z.lessThan(-0.02)), () => {
        // Rear fascia: wraparound tail lamps, diffuser, exhausts & rear NY license plate
        const rear = smoothstep(0.12, 0.38, n.z.negate());
        const rearPlateEdge = rrectEdge(vec2(p.x, p.y.sub(plateR)), vec2(0.155, 0.06), 0.008, fwXY);
        const platePocket = rrect(vec2(p.x, p.y.sub(plateR + 0.01)), vec2(0.24, 0.105), 0.03, fwXY).mul(rear);
        let trunkSeam;
        if (spec.barnDoors) {
          const [barnW] = spec.barnDoors;
          const barnSide = ax.sub(barnW);
          const barnBottom = float(trunkBot).sub(p.y);
          const barnEdgeW = maxEdgeW(barnBottom, barnSide, fwY, fwX);
          const barnOutline = band(max(barnSide, barnBottom), 0.0035, barnEdgeW);
          const barnSplit = band(p.x, 0.0045, fwX).mul(cov(barnBottom, fwY));
          trunkSeam = max(barnOutline, barnSplit).mul(rear).mul(one.sub(platePocket));
        } else {
          const trunkWidth = mix(float(tlX - tlW - 0.025), float(tlX), smoothstep(tlY - tlH, spec.tail.edge[1], p.y));
          const trunkSide = ax.sub(trunkWidth);
          const trunkBottom = float(trunkBot).sub(p.y);
          const trunkW = maxEdgeW(trunkBottom, trunkSide, fwY, fwX);
          trunkSeam = band(max(trunkSide, trunkBottom), 0.003, trunkW).mul(rear).mul(one.sub(platePocket));
        }
        bCol.assign(bCol.mul(one.sub(trunkSeam.mul(0.56))));

        const pocketShade = smoothstep(plateR - 0.09, plateR + 0.115, p.y).mul(-0.25).add(0.9);
        bCol.assign(mix(bCol, bCol.mul(pocketShade), platePocket));

        const { tlUV, taillight, tailLens, turnRearSection, reverseRearSection, ledBar: ledBarMask } = taillightMasks();
        const tailgateHandle = spec.barnDoors
          ? rrect(vec2(p.x.add(0.072), p.y.sub(spec.bumperLine[1] + 0.42)), vec2(0.013, 0.056), 0.005, fwXY).mul(rear)
          : float(0.0);
        const ledBar = ledBarMask.mul(tailLens).mul(one.sub(max(turnRearSection, reverseRearSection)));
        const tailFacet = smoothstep(-tlH, tlH, tlUV.y).mul(0.28).add(0.78);
        const tailRuby = mix(color(0x981018).mul(tailFacet), color(0xff2834), ledBar);
        const tailColor = mix(mix(tailRuby, color(0xf07818), turnRearSection), color(0xe4edf4), reverseRearSection);

        const rearValance = smoothstep(rearSill + 0.075, rearSill + 0.02, p.y).mul(rear);
        const exhaust = rrectEdge(vec2(ax.sub(0.5), p.y.sub(rearSill + 0.036)), vec2(0.052, 0.017), 0.008, fwXY);
        const exhaustRim = cov(exhaust.d, exhaust.w).mul(rearValance);
        const exhaustBore = cov(exhaust.d.add(0.006), exhaust.w).mul(rearValance);
        const reflector = rrect(vec2(ax.sub(0.65), p.y.sub(spec.bumpers[1][0] + 0.04)), vec2(0.075, 0.01), 0.004, fwXY).mul(rear);

        bCol.assign(mix(bCol, color(0x14171b), max(rearValance, tailgateHandle)));
        bCol.assign(mix(mix(bCol, color(0x828a92), exhaustRim), color(0x060709), exhaustBore));
        bCol.assign(mix(bCol, color(0x8a0c14), reflector));
        bCol.assign(mix(bCol, color(0x16090c), taillight));
        bCol.assign(mix(bCol, tailColor, tailLens));

        const plateRecessR = cov(rearPlateEdge.d.sub(0.02), rearPlateEdge.w).mul(rear);
        const plateRear = cov(rearPlateEdge.d, rearPlateEdge.w).mul(rear);
        bCol.assign(mix(bCol, color(0x1e2227), plateRecessR));
        bCol.assign(mix(bCol, plateCol, plateRear));
      });

      const under = smoothstep(-0.25, -0.55, n.y);
      outCol.assign(mix(bCol, color(0x0c0e11), under));
    }).ElseIf(isWindow.greaterThan(0.5), () => {
      const { glass, frontGlass, rearGlass, seal } = evalWindowGlass();
      const beltStrip = band(p.y.sub(belt.add(0.01)), 0.007, fwY)
        .mul(smoothstep(0.5, 0.7, abs(n.x)))
        .mul(cov(float(glassEndZ + 0.03).sub(p.z), fwZ))
        .mul(cov(p.z.sub(cab.cowl - 0.07), fwZ));
      const chromeBelt = beltStrip.mul(hasChrome);
      const chmsl = chmslMask(() => rearGlass);
      const rearWiper = spec.rearWiper
        ? rrect(vec2(p.x.add(0.15), p.z.sub(cab.deck + 0.075)), vec2(0.22, 0.006), 0.003, fwXZ).mul(rearGlass)
        : float(0.0);

      const glassBase = mix(color(0x0a1016), color(0x1a2632), max(smoothstep(0.2, 0.9, n.y), fresnel.mul(0.55)));
      const glassCol = glassBase;
      let roofPaint = mix(basePaint.mul(ao), color(0x111418), isTwoTone.mul(cov(float(rf.y - 0.04).sub(p.y), fwY)));
      if (spec.slidingDoor) {
        const [sdFront, sdRear, sdTop] = spec.slidingDoor;
        const sdMidZ = (sdFront + sdRear) * 0.5;
        const sdHalfZ = (sdFront - sdRear) * 0.5;
        const slideSide = abs(p.z.sub(sdMidZ)).sub(sdHalfZ);
        const slideTop = p.y.sub(sdTop);
        const slideW = maxEdgeW(slideTop, slideSide, fwY, fwZ);
        const slideSeamW = band(max(slideSide, slideTop), 0.0035, slideW).mul(step(p.x, -0.2)).mul(isSide);
        const panelRibW = band(p.z.sub(spec.rib), 0.0035, fwZ).mul(cov(slideTop, fwY)).mul(isSide).mul(0.55);
        roofPaint = roofPaint.mul(one.sub(max(slideSeamW, panelRibW).mul(0.58)));
      }
      if (spec.barnDoors) {
        const [barnW, barnTop] = spec.barnDoors;
        const rearWall = smoothstep(-0.15, -0.45, n.z).mul(smoothstep(rearZone + 0.05, rearZone - 0.05, p.z));
        const barnSide = ax.sub(barnW);
        const barnTopD = p.y.sub(barnTop);
        const barnEdgeW = maxEdgeW(barnTopD, barnSide, fwY, fwX);
        const barnOutlineW = band(max(barnSide, barnTopD), 0.0035, barnEdgeW);
        const barnSplitW = band(p.x, 0.0045, fwX).mul(cov(barnTopD, fwY));
        const barnSeamW = max(barnOutlineW, barnSplitW).mul(rearWall);
        const barnHinge = rrect(vec2(ax.sub(barnW), abs(p.y.sub(barnTop * 0.72)).sub(barnTop * 0.17)), vec2(0.022, 0.03), 0.005, fwXY).mul(rearWall);
        roofPaint = mix(roofPaint.mul(one.sub(barnSeamW.mul(0.58))), color(0x14171b), barnHinge);
      }
      const wCol = mix(
        mix(mix(mix(roofPaint, color(0x111315), max(seal, beltStrip)), glassCol, glass), color(0xd2d8de), chromeBelt),
        color(0x6a0a0e),
        chmsl
      );
      outCol.assign(mix(wCol, color(0x14171a), rearWiper));
    }).ElseIf(isAlloyFace.greaterThan(0.5), () => {
      outCol.assign(evalAlloyColor(wheelVec, rNorm, fwRing, fwSpoke, isBlackout, wheelCode));
    }).ElseIf(isTyreRubber.greaterThan(0.5), () => {
      outCol.assign(evalTyreColor(rNorm, fwRing));
    }).ElseIf(isMirror.greaterThan(0.5), () => {
      const mirrorGlass = smoothstep(0.45, 0.65, n.z.negate());
      const mirrorTurn = smoothstep(0.05, 0.2, n.z)
        .mul(band(p.y.sub(bc.y + 0.082), 0.006, fwY))
        .mul(cov(float(0.88).sub(ax), fwX));
      const mirrorCapPaint = mix(basePaint, color(0x121519), max(isTwoTone, isBlackout));
      outCol.assign(mix(mix(mirrorCapPaint, color(0x8896a2), mirrorGlass), color(0x98a4ae), mirrorTurn));
    });

    return outCol;
  });

  // ---- Roughness & metalness (glossy clearcoat with tight sun highlight & strong SSR/IBL reflection) ---------------
  const paintRough = mix(float(0.2), float(0.24), isMetallic);
  const paintMetal = mix(float(0.2), float(0.32), isMetallic).add(fresnel.mul(0.1));

  const roughFn = Fn(() => {
    const r = float(0.78).toVar();
    If(isBody.greaterThan(0.5), () => {
      const lowMatte = smoothstep(sillY + 0.10, sillY - 0.01, p.y).mul(0.16);
      r.assign(paintRough.add(lowMatte));
    }).ElseIf(isWindow.greaterThan(0.5), () => {
      const { glass, seal } = evalWindowGlass();
      r.assign(mix(mix(paintRough, float(0.78), seal), float(0.08), glass));
    }).ElseIf(isAlloyFace.greaterThan(0.5), () => {
      r.assign(0.24);
    }).ElseIf(isMirror.greaterThan(0.5), () => {
      r.assign(0.12);
    });
    return r;
  });

  const metalFn = Fn(() => {
    const m = float(0.04).toVar();
    If(isBody.greaterThan(0.5), () => {
      m.assign(paintMetal);
    }).ElseIf(isWindow.greaterThan(0.5), () => {
      const { glass, seal } = evalWindowGlass();
      m.assign(mix(mix(paintMetal, float(0.04), seal), mix(float(0.16), float(0.36), fresnel), glass));
    }).ElseIf(isAlloyFace.greaterThan(0.5), () => {
      m.assign(0.82);
    }).ElseIf(isMirror.greaterThan(0.5), () => {
      m.assign(mix(paintMetal, float(0.65), smoothstep(0.45, 0.65, n.z.negate())));
    });
    return m;
  });

  // ---- Emissive (evaluated only on the front and rear lamp zones and on a braking car's rear window) ----------------
  const brake = state.x;
  const blink = max(state.y.mul(step(0.0, p.x)), state.z.mul(step(p.x, 0.0)));
  const nightHeadlamp = carNight;

  const emissiveFn = Fn(() => {
    const emit = vec3(0.0).toVar();
    If(isBody.greaterThan(0.5), () => {
      If(p.z.greaterThan(frontZone).and(n.z.greaterThan(0.02)), () => {
        const { turnFront, headlightLens, drl } = headlightMasks();
        const headlamps = color(0xfff8ec)
          .mul(headlightLens.mul(nightHeadlamp.mul(1.35).add(1.45)).add(drl.mul(nightHeadlamp.mul(0.75).add(1.65))))
          .mul(one.sub(max(turnFront, drl).mul(blink)));
        const turn = color(0xff9812).mul(max(turnFront, drl.mul(0.75)).mul(blink).mul(2.4));
        emit.assign(headlamps.add(turn));
      }).ElseIf(p.z.lessThan(rearZone).and(n.z.lessThan(-0.02)), () => {
        const { tailLens, turnRearSection, reverseRearSection, ledBar: ledBarMask } = taillightMasks();
        const turnRear = turnRearSection.mul(tailLens);
        const redArea = tailLens.mul(one.sub(max(turnRearSection, reverseRearSection)));
        const ledBar = ledBarMask.mul(redArea);
        const redLens = max(redArea.mul(0.58), ledBar);
        const tail = color(0xff0c16).mul(redLens.mul(brake.mul(3.0).add(nightHeadlamp.mul(0.55)).add(0.24)));
        const turn = color(0xff9812).mul(turnRear.mul(blink).mul(2.4));
        let rearEmit = tail.add(turn);
        emit.assign(rearEmit);
      });
    }).ElseIf(isWindow.mul(brake).greaterThan(0.5), () => {
      const chmsl = chmslMask(() => {
        if (!rearGlassPlanes) return float(1.0);
        const rear = polygonEdge(ax, p.z, rearGlassPlanes, 0.085, fwX, fwZ);
        return cov(rear.d, rear.w);
      });
      emit.assign(color(0xff0c16).mul(chmsl.mul(2.3)));
    });
    return emit;
  });

  const mat = new THREE.MeshStandardNodeMaterial();
  mat.envMapIntensity = 1.0;
  mat.colorNode = colorFn();
  mat.roughnessNode = roughFn();
  mat.metalnessNode = metalFn();
  mat.emissiveNode = emissiveFn();

  return mat;
}
