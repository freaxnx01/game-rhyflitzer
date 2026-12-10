import test from 'node:test';
import assert from 'node:assert/strict';
import { backendName } from '../poc/webgpu-zuerich/js/poc-gate.js';

// #1708: the page tests read which backend three's WebGPURenderer runs on (window.__poc.backend)
test('backendName_webgpuBackend_webgpu', () => {
  assert.equal(backendName({ backend: { isWebGPUBackend: true } }), 'webgpu');
});

test('backendName_webglBackend_webgl', () => {
  assert.equal(backendName({ backend: { isWebGLBackend: true } }), 'webgl');
});

test('backendName_noBackendYet_null', () => {
  assert.equal(backendName({}), null);
  assert.equal(backendName(null), null);
});
