// #2445 Task 4: the ground colour map's textures -- one per loaded tile from its decoded bitmap, and the transparent
// placeholder the meshes without one sample instead (alpha 0, so the shader's weight is 0 and they look as today).
// Both must agree on everything that ends up in the compiled shader: colour space, type, filters, flipY.
// three.js is not installed in node: the fake lib stands in for it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGroundTexture, groundPlaceholder, GROUND_ANISOTROPY } from '../poc/webgpu-zuerich/js/zuerich-ground-texture.js';

class FakeTexture {
  constructor(image, width, height) {
    this.image = width === undefined ? image : { data: image, width, height };
    this.disposed = 0;
  }
  dispose() { this.disposed++; }
}

const lib = {
  THREE: {
    Texture: FakeTexture,
    DataTexture: class extends FakeTexture {
      constructor(data, width, height) { super(data, width, height); }
    },
    SRGBColorSpace: 'srgb',
    LinearMipmapLinearFilter: 1008,
    LinearFilter: 1006,
    UnsignedByteType: 1009
  }
};

test('makeGroundTexture_fromTheBitmap_srgbNoFlipMipmapsAnisotropic', () => {
  const bitmap = { closed: 0, close() { this.closed++; } };
  const texture = makeGroundTexture(bitmap, lib);
  assert.equal(texture.image, bitmap);
  assert.equal(texture.colorSpace, lib.THREE.SRGBColorSpace);
  assert.equal(texture.flipY, false, 'the bake\'s row 0 is the north edge: v grows with z, no flip');
  assert.equal(texture.generateMipmaps, true);
  assert.equal(texture.minFilter, lib.THREE.LinearMipmapLinearFilter);
  assert.equal(texture.magFilter, lib.THREE.LinearFilter);
  assert.equal(texture.anisotropy, GROUND_ANISOTROPY);
  assert.equal(GROUND_ANISOTROPY, 4);
  assert.equal(texture.needsUpdate, true);
});

test('groundPlaceholder_oneTransparentPixel_likeTheRealMaps', () => {
  const texture = groundPlaceholder(lib);
  assert.equal(texture.image.width, 1);
  assert.equal(texture.image.height, 1);
  assert.deepEqual(Array.from(texture.image.data), [0, 0, 0, 0], 'alpha 0: the sampled weight is 0');
  assert.equal(texture.colorSpace, lib.THREE.SRGBColorSpace);
  assert.equal(texture.flipY, false);
  assert.equal(texture.generateMipmaps, true, 'a no-op at 1 x 1, but the filters stay the real maps\' own');
  assert.equal(texture.minFilter, lib.THREE.LinearMipmapLinearFilter);
  assert.equal(texture.magFilter, lib.THREE.LinearFilter);
  assert.equal(texture.needsUpdate, true);
});
