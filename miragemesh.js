// #2695: the Mirage as a mesh -- assets/mirage.glb (a CC0 model, see assets/mirage.LICENSE.md) wrapped in the same group
// contract as the Venom's flying twin and the Mirage (miragemesh.js), so game.js flies it with the code it already has.
// Everything here is reached only through one dynamic import in game.js, on the first pick of the Mirage; nothing of it is
// in the start (school iPads have 3 GB). It stands on its own on purpose: a shared loader would be a third file to fetch.
//
// loadMirageModel() fetches and prepares the file once (a failure may be tried again), buildMirageJet() then makes the
// group from it at once. The file's frame is the game's own (mirage.js): the origin lies just ahead of the main wheels,
// because the nose angle (stepNose) turns the jet about it on the ground.
import * as THREE from 'three';
import { MIRAGE, MIRAGE_COCKPIT } from './mirage.js';
import { jetFlame } from './venommesh.js';
import { buildJetCockpit } from './venomcockpit.js';

export { MIRAGE_FLYER } from './mirage.js';

const MODEL_URL = new URL('./assets/mirage.glb', import.meta.url).href;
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
  const root = scene.getObjectByName('mirage');
  for (const n of NODES) if (!root?.getObjectByName(n)) throw new Error(`mirage.glb has no node "${n}"`);
  litLikeTheVenom(root);
  return root;
}

// Fetches assets/mirage.glb once. Resolves when the model is ready for buildMirageJet; rejects on any failure (network,
// decoding, a missing node) and forgets it, so the next call fetches again.
export function loadMirageModel(url = MODEL_URL) {
  loading ??= (async () => {
    console.info('Loading the Mirage model.');
    const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([import('three/addons/loaders/GLTFLoader.js'), import('three/addons/libs/meshopt_decoder.module.js')]);
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    model = prepare((await loader.loadAsync(url)).scene);
    console.info('The Mirage model is loaded.');
  })().catch((e) => { loading = null; throw e; });
  return loading;
}

export function buildMirageJet() {
  if (!model) throw new Error('The Mirage model is not loaded yet: await loadMirageModel() first');
  const group = new THREE.Group();
  group.name = 'miragejet';
  group.rotation.order = 'YZX';   // heading, then pitch, then roll in the jet's own frame, as the Cub's and the Venom's group
  const airframe = model.clone(true);
  airframe.name = 'miragejet-frame';
  const body = airframe.getObjectByName('body'), canopy = airframe.getObjectByName('canopy'), gear = airframe.getObjectByName('gear');
  body.name = 'miragejet-body'; canopy.name = 'miragejet-canopy'; gear.name = 'miragejet-gearbay';
  body.castShadow = true;
  gear.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  const flame = jetFlame(MIRAGE.flame);
  const cockpit = new THREE.Group();
  cockpit.name = 'miragejet-cockpit';
  cockpit.visible = false;
  const cabin = buildJetCockpit(MIRAGE, MIRAGE_COCKPIT);
  cockpit.add(cabin.group);
  group.add(airframe, flame, cockpit);
  let triangles = 0;
  airframe.traverse((o) => { if (o.isMesh) triangles += tris(o.geometry); });
  Object.assign(group.userData, {
    role: 'miragejet', flame, cockpit, needles: cabin.needles,   // the four dials tickCockpit turns (planemesh.js)
    gear,                                                        // game.js toggles it with gearDown(): hidden = retracted
    aroundEye: [body, canopy],                                   // what showCockpit takes away in the seat view (the body holds a pilot)
    tris: triangles,
  });
  return group;
}
