// PoC Zürich (#2858): the materials of a road tube's lining and of what glows in it (light strips, lane signals). The mesh
// (zuerich-tunnel-mesh.js) stays a box of flat quads with a haunch in its upper corners; everything one sees on it is drawn here
// from what its vertices carry: `depth` (m from the nearest daylight end), `lining` (arc length, height over the floor, offset
// from the axis, half width) and `look` (LOOK, SURFACE of zuerich-tunnel-look.js).
// No lamp in a tube is a light: the lining glows by itself at the level its lamps would light it to (tunnelLamp), which costs
// nothing per lamp and is the same at midday and at midnight, as in a real tunnel. The sun and the car's headlights still fall on
// its true colours; the sky's ambient light is shut out behind the mouth (tunnelSky), or a tube would be lit through the hill.
import * as THREE from 'three/webgpu';
import { Fn, float, vec2, color, attribute, uv, texture, abs, floor, fract, min, max, clamp, mix, step, smoothstep, fwidth, length,
  exp, positionWorld, faceDirection } from 'three/tsl';
import { hash2D, noise2D, tunnelLamp, tunnelSky, TUNNEL_LAMP_COLOUR } from './zuerich-materials.js';
import { LINING, LOOK, SURFACE } from './zuerich-tunnel-look.js';

// How bright the lamps make each surface, as a share of its own colour: the luminaires throw their light down and sideways.
const SHARE = Object.freeze({ wall: 0.62, concrete: 0.52, ceiling: 0.36, plain: 0.2, closing: 0.3, sheen: 0.14 });
const GLOW = Object.freeze({ band: 2.2, halo: 0.22, lamp: 1.6, marker: 2.4, sign: 1.1, strip: 0.7, signal: 2.6 });
const SIGN = Object.freeze({
  atlas: [512, 128],                    // px: the exit sign in the left half, the SOS sign in the right half
  exit: Object.freeze({ width: 1.0, foot: 2.2, height: 0.5, door: [1.1, 2.05] }),
  sos: Object.freeze({ width: 1.0, foot: 2.45, height: 0.5, niche: [1.9, 2.3], cabinet: [0.9, 1.95] })
});

// The running figure of an emergency exit sign, drawn from strokes: no image file, no font.
function drawExitSign(ctx, width, height) {
  ctx.fillStyle = '#0b8a3e';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#ffffff';
  ctx.fillStyle = '#ffffff';
  ctx.lineWidth = height * 0.09;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const u = height / 100;
  ctx.strokeRect(width - 62 * u, 14 * u, 44 * u, 72 * u);                      // the door
  ctx.beginPath();
  ctx.arc(96 * u, 24 * u, 8 * u, 0, Math.PI * 2);                              // head
  ctx.fill();
  const strokes = [[[92, 38], [82, 60]], [[92, 38], [108, 48], [122, 44]], [[92, 40], [76, 44], [68, 56]],   // body, arms
    [[82, 60], [98, 70], [96, 88]], [[82, 60], [70, 74], [54, 78]],                                        // legs
    [[18, 50], [44, 50]], [[34, 40], [44, 50], [34, 60]]];                                                 // arrow
  for (const stroke of strokes) {
    ctx.beginPath();
    stroke.forEach(([x, y], k) => (k === 0 ? ctx.moveTo(x * u, y * u) : ctx.lineTo(x * u, y * u)));
    ctx.stroke();
  }
}

function drawSosSign(ctx, x0, width, height) {
  ctx.fillStyle = '#f08400';
  ctx.fillRect(x0, 0, width, height);
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold ${Math.round(height * 0.74)}px Arial, Helvetica, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SOS', x0 + width / 2, height * 0.54);
}

function createSignAtlas() {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = SIGN.atlas;
  const ctx = canvas.getContext('2d');
  drawExitSign(ctx, canvas.width / 2, canvas.height);
  drawSosSign(ctx, canvas.width / 2, canvas.width / 2, canvas.height);
  const atlas = new THREE.CanvasTexture(canvas);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = 8;
  return atlas;
}

// 1 inside [lo, hi], with an edge a pixel wide.
const within = (value, lo, hi) => {
  const edge = max(fwidth(value), 0.0005);
  return smoothstep(lo.sub(edge), lo, value).mul(float(1.0).sub(smoothstep(hi, hi.add(edge), value)));
};
const span = (value, lo, hi) => within(value, float(lo), float(hi));
// 1 on a line `half` m to either side of where `distance` is 0, fading out where a pixel is wider than `far` m.
const line = (distance, half, far) => {
  const px = fwidth(distance);
  return float(1.0).sub(smoothstep(max(px, half), max(px, half).mul(2.0), abs(distance))).mul(float(1.0).sub(smoothstep(far * 0.4, far, px)));
};
// The metres from the middle of the nearest cell of `spacing` along the tube: 0 at spacing / 2, 3 spacing / 2, ...
const fromCellMiddle = (s, spacing) => fract(s.div(spacing)).sub(0.5).mul(spacing);

/**
 * The lining of a tube -- ceiling, haunches, side walls, the closing pieces and a motorway portal's frame, double-sided (a tube is
 * seen from inside, and from above where the ground is open over it). See the head of the file for what it reads.
 */
export function createTunnelLiningMaterial() {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0.0, side: THREE.DoubleSide });
  const atlas = createSignAtlas();
  const depth = attribute('depth', 'float');
  const mark = attribute('lining', 'vec4');
  const kind = attribute('look', 'vec2');
  const [s, h, lat, hw] = [mark.x, mark.y, mark.z, mark.w];
  const [look, surface] = [kind.x, kind.y];

  const lined = float(1.0).sub(step(LOOK.plain - 0.5, look));
  const bare = step(LOOK.bare - 0.5, look);
  const onWall = float(1.0).sub(step(SURFACE.haunch - 0.5, surface));
  const onCeiling = step(SURFACE.ceiling - 0.001, surface).mul(float(1.0).sub(step(SURFACE.closing - 0.5, surface)));
  const onClosing = step(SURFACE.closing - 0.5, surface).mul(float(1.0).sub(step(SURFACE.hood - 0.5, surface)));
  const onHood = step(SURFACE.hood - 0.5, surface);
  const turn = clamp(surface.sub(SURFACE.haunch), 0.0, 1.0);   // 0 on a wall, 0..1 up the haunch, 1 on the ceiling
  // the back of a wall or of the ceiling, seen from outside where a tube stands free of the hill: bare concrete, lit by the day
  const outside = step(faceDirection, 0.0).mul(float(1.0).sub(max(onClosing, onHood)));

  // --- the wall of a lined tube: kerb, panels with their joints, bare concrete over them ---
  const kerb = float(1.0).sub(smoothstep(LINING.kerb - 0.01, LINING.kerb + 0.01, h));
  const panel = float(1.0).sub(kerb).mul(float(1.0).sub(smoothstep(LINING.panel - 0.01, LINING.panel + 0.01, h))).mul(onWall);
  const along = fract(s.div(LINING.panelWidth));
  const upright = line(min(along, float(1.0).sub(along)).mul(LINING.panelWidth), 0.012, 0.25);
  const level = line(h.sub(LINING.panelJoint), 0.012, 0.25).add(line(h.sub(LINING.panel - 0.06), 0.03, 0.4));
  const tone = hash2D(vec2(floor(s.div(LINING.panelWidth)), step(LINING.panelJoint, h))).mul(0.07).add(0.93);
  const grime = mix(float(0.78), float(1.0), smoothstep(LINING.kerb, LINING.kerb + 1.1, h));
  const cPanel = color(0xe6dbae).mul(tone).mul(grime).mul(float(1.0).sub(clamp(upright.add(level), 0.0, 1.0).mul(0.45)));
  const streaks = noise2D(vec2(s.mul(0.9), h.add(lat).mul(0.15))).mul(0.22).add(0.86);
  const cConcrete = color(0x7a7469).mul(streaks);
  const cCeiling = color(0x5c574f).mul(streaks);
  const cKerb = color(0x2c2c2b);

  // --- what stands on the walls: marker lights on the kerb, an exit door and its sign on one wall, an SOS niche on the other ---
  const marker = span(h, LINING.kerb + 0.04, LINING.kerb + 0.15).mul(span(abs(fromCellMiddle(s, LINING.markerSpacing)), -1, 0.08)).mul(onWall).mul(lined);
  const right = step(0.0, lat).mul(onWall).mul(lined);
  const left = float(1.0).sub(step(0.0, lat)).mul(onWall).mul(lined);
  const xExit = fromCellMiddle(s, LINING.exitSpacing);
  const xSos = fromCellMiddle(s, LINING.sosSpacing);
  const door = span(abs(xExit), -1, SIGN.exit.door[0] / 2).mul(span(h, LINING.kerb, SIGN.exit.door[1])).mul(right);
  const doorLeaf = span(abs(xExit), -1, SIGN.exit.door[0] / 2 - 0.08).mul(span(h, LINING.kerb, SIGN.exit.door[1] - 0.08));
  const exitSign = span(abs(xExit), -1, SIGN.exit.width / 2).mul(span(h, SIGN.exit.foot, SIGN.exit.foot + SIGN.exit.height)).mul(right);
  const niche = span(abs(xSos), -1, SIGN.sos.niche[0] / 2).mul(span(h, LINING.kerb, SIGN.sos.niche[1])).mul(left);
  const cabinet = span(abs(xSos), -1, SIGN.sos.cabinet[0] / 2).mul(span(h, LINING.kerb + 0.15, SIGN.sos.cabinet[1]));
  const sosSign = span(abs(xSos), -1, SIGN.sos.width / 2).mul(span(h, SIGN.sos.foot, SIGN.sos.foot + SIGN.sos.height)).mul(left);
  // a sign is read from inside the tube: along the wall on the right the arc length runs to the left, on the left to the right
  const exitTexel = texture(atlas, vec2(float(0.5).sub(xExit.div(SIGN.exit.width)).mul(0.5), h.sub(SIGN.exit.foot).div(SIGN.exit.height)));
  const sosTexel = texture(atlas, vec2(xSos.div(SIGN.sos.width).add(0.5).mul(0.5).add(0.5), h.sub(SIGN.sos.foot).div(SIGN.sos.height)));
  const sign = clamp(exitSign.add(sosSign), 0.0, 1.0);
  const cSign = mix(exitTexel.rgb, sosTexel.rgb, sosSign);

  // --- the ceiling of a lined tube: the band of luminaires along the crown, and a lamp on either side every lampSpacing m ---
  const bandCut = float(1.0).sub(line(fromCellMiddle(s, 1.5), 0.05, 0.3));
  const band = span(abs(lat), -1, LINING.band).mul(bandCut).mul(onCeiling).mul(lined);
  const halo = exp(max(abs(lat).sub(LINING.band), 0.0).mul(-1.3)).mul(onCeiling).mul(lined);
  const sideLamp = span(abs(abs(lat).sub(hw.mul(0.52))), -1, 0.28).mul(span(abs(fromCellMiddle(s.add(LINING.lampSpacing / 2), LINING.lampSpacing)), -1, 0.45))
    .mul(onCeiling).mul(lined);

  const albedoOf = Fn(() => {
    const wall = mix(mix(cConcrete, cPanel, panel), cKerb, kerb).toVar();
    wall.assign(mix(wall, mix(color(0x1e6b3a), color(0x2f8a50), doorLeaf), door));
    wall.assign(mix(wall, mix(color(0x2b2a28), color(0xd97a1c), cabinet), niche));
    const linedColour = mix(mix(wall, mix(cConcrete, cCeiling, turn), step(0.001, turn)), cSign, sign);
    const plainColour = color(0x7f7c75).mul(streaks).mul(mix(float(1.0), float(0.8), onCeiling));
    const closingColour = color(0x6b675f).mul(streaks);
    const weather = noise2D(positionWorld.xz.mul(0.6).add(positionWorld.y.mul(0.3)));
    const hoodColour = color(0xcbc7bd).mul(mix(float(0.86), float(1.04), weather));
    const tube = mix(mix(linedColour, plainColour, float(1.0).sub(lined)), closingColour, onClosing);
    return mix(tube, hoodColour, onHood);
  });
  const albedo = albedoOf();
  // a footpath's tube stays what every tube was (#1940): dark concrete that darkens over the first 20 m
  const bareColour = color(0x55534e).mul(mix(float(0.4), float(0.08), smoothstep(0.0, 20.0, depth)));
  mat.colorNode = mix(mix(albedo, color(0x6b675f), outside), bareColour, bare);

  mat.roughnessNode = mix(float(0.92), float(0.34), panel.mul(lined).mul(float(1.0).sub(max(bare, outside))));
  mat.aoNode = mix(tunnelSky(depth), float(1.0), max(max(onHood, bare), outside));

  mat.emissiveNode = Fn(() => {
    const share = mix(mix(mix(float(SHARE.concrete), float(SHARE.wall), panel), mix(float(SHARE.concrete), float(SHARE.ceiling), turn), step(0.001, turn))
      .add(halo.mul(GLOW.halo)), float(SHARE.plain), float(1.0).sub(lined));
    // the gloss of the panels: the band of luminaires mirrored high on the wall, broken as the band is
    const sheen = exp(h.sub(LINING.panel - 0.55).div(0.45).pow2().negate()).mul(mix(float(0.75), float(1.0), bandCut)).mul(panel).mul(lined).mul(SHARE.sheen);
    const lit = albedo.mul(TUNNEL_LAMP_COLOUR).mul(mix(share, float(SHARE.closing), onClosing).add(sheen)).mul(tunnelLamp(depth, lined));
    const fittings = TUNNEL_LAMP_COLOUR.mul(band.mul(GLOW.band).add(sideLamp.mul(GLOW.lamp)).add(marker.mul(GLOW.marker)));
    const signs = cSign.mul(sign).mul(GLOW.sign);
    return lit.add(fittings).add(signs).mul(float(1.0).sub(max(max(onHood, bare), outside)));
  })();
  return mat;
}

/**
 * What hangs in a tube and glows (#2858): the light strips under the ceiling -- dark housings, always lit: a tunnel is night at
 * every time of day -- and the plates of the lane signals over a motorway mouth, black, with the green arrow of an open lane lit
 * on their front as a field of LEDs. A strip's uv is u > 1 (LAMP_UV); a plate's runs 0..1 with v up, and the arrow is drawn from it.
 */
export function createTunnelLightMaterial() {
  const mat = new THREE.MeshStandardNodeMaterial({ color: 0x12120e, roughness: 0.5, metalness: 0.0, side: THREE.DoubleSide });
  const lamp = step(1.5, uv().x);
  const at = uv().sub(0.5);
  const shaft = step(abs(at.x), 0.075).mul(step(-0.1, at.y)).mul(step(at.y, 0.32));
  const head = step(abs(at.x), at.y.add(0.34).mul(0.95)).mul(step(-0.34, at.y)).mul(step(at.y, -0.08));
  const cell = uv().mul(22.0);
  const far = smoothstep(0.3, 0.8, max(fwidth(cell.x), fwidth(cell.y)));
  const led = mix(float(1.0).sub(smoothstep(0.3, 0.46, length(fract(cell).sub(0.5)))), float(0.6), far);
  const arrow = max(shaft, head).mul(led).mul(step(0.0, faceDirection));
  // a strip is seen from below only, and its upper side lies against the ceiling
  mat.emissiveNode = mix(color(0x18f060).mul(arrow).mul(GLOW.signal), TUNNEL_LAMP_COLOUR.mul(GLOW.strip), lamp);
  return mat;
}
