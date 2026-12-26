// #2691: the Hunter as a mesh -- assets/hunter.glb (a CC BY 4.0 model, see assets/hunter.LICENSE.md) wrapped in the same group
// contract the Venom's flying twin has (venommesh.js buildVenomJet), so game.js flies it with the code it already has:
// `userData` carries role, flame, cockpit, needles, gear, aroundEye and tris. Everything here is reached only through one
// dynamic import in game.js, on the first pick of the Hunter; nothing of it is in the start (school iPads have 3 GB).
//
// Two steps, so the seat stays synchronous: loadHunterModel() fetches and prepares the file once (a failure may be tried
// again), buildHunterJet() then makes the group from it at once. The file's frame is the game's own (hunter.js): +x to the
// nose, y up with the wheels on 0, z to starboard, no node transforms -- so the group's origin is the point the wheels roll on.
import * as THREE from 'three';
import { HUNTER, HUNTER_COCKPIT } from './hunter.js';
import { jetFlame } from './venommesh.js';
import { buildJetCockpit } from './venomcockpit.js';

export { HUNTER_FLYER } from './hunter.js';

const MODEL_URL = new URL('./assets/hunter.glb', import.meta.url).href;
const NODES = ['body', 'canopy', 'gear', 'gear_nose', 'gear_left', 'gear_right'];

let model = null, loading = null;

const tris = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;

// The Venom is lit by the scene's lights through MeshLambertMaterial; the file's PBR materials would sit in the game
// without an environment map and read darker, so the skin and the glass are rebuilt as Lambert, the atlas kept as it is.
function litLikeTheVenom(root) {
  const lit = new Map();   // one new material for each of the file's, shared by the five meshes as it was
  root.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material;
    if (!lit.has(m)) {
      if (m.map) m.map.anisotropy = 4;
      lit.set(m, m.userData.glass
        ? new THREE.MeshLambertMaterial({ color: m.color, transparent: true, opacity: m.opacity, depthWrite: false, side: THREE.DoubleSide })
        : new THREE.MeshLambertMaterial({ map: m.map, side: THREE.DoubleSide }));
    }
    o.material = lit.get(m);
  });
}

function prepare(scene) {
  const root = scene.getObjectByName('hunter');
  for (const n of NODES) if (!root?.getObjectByName(n)) throw new Error(`hunter.glb has no node "${n}"`);
  litLikeTheVenom(root);
  return root;
}

// Fetches assets/hunter.glb once. Resolves when the model is ready for buildHunterJet; rejects on any failure (network,
// decoding, a missing node) and forgets it, so the next call fetches again.
export function loadHunterModel(url = MODEL_URL) {
  loading ??= (async () => {
    console.info('Loading the Hunter model.');
    const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([import('three/addons/loaders/GLTFLoader.js'), import('three/addons/libs/meshopt_decoder.module.js')]);
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    model = prepare((await loader.loadAsync(url)).scene);
    console.info('The Hunter model is loaded.');
  })().catch((e) => { loading = null; throw e; });
  return loading;
}

export function buildHunterJet() {
  if (!model) throw new Error('The Hunter model is not loaded yet: await loadHunterModel() first');
  const group = new THREE.Group();
  group.name = 'hunterjet';
  group.rotation.order = 'YZX';   // heading, then pitch, then roll in the jet's own frame, as the Cub's and the Venom's group
  const airframe = model.clone(true);
  airframe.name = 'hunterjet-frame';
  const body = airframe.getObjectByName('body'), canopy = airframe.getObjectByName('canopy'), gear = airframe.getObjectByName('gear');
  body.name = 'hunterjet-body'; canopy.name = 'hunterjet-canopy'; gear.name = 'hunterjet-gearbay';
  body.castShadow = true;
  gear.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  const flame = jetFlame(HUNTER.flame);
  const cockpit = new THREE.Group();
  cockpit.name = 'hunterjet-cockpit';
  cockpit.visible = false;
  const cabin = buildJetCockpit(HUNTER, HUNTER_COCKPIT);
  cockpit.add(cabin.group);
  group.add(airframe, flame, cockpit);
  let triangles = 0;
  airframe.traverse((o) => { if (o.isMesh) triangles += tris(o.geometry); });
  Object.assign(group.userData, {
    role: 'hunterjet', flame, cockpit, needles: cabin.needles,   // the four dials tickCockpit turns (planemesh.js)
    gear,                                                        // game.js toggles it with gearDown(): hidden = retracted
    aroundEye: [body, canopy],                                   // what showCockpit takes away in the seat view (the body holds a pilot)
    tris: triangles,
  });
  return group;
}
