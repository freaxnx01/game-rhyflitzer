// #2200: three r187's BufferGeometry.computeVertexNormals (indexed branch) on plain typed arrays, so the ground
// stage's builders (groundpatches.js, fielddrape.js, the ground plane) skip a three.js geometry and its per-vertex
// Vector3 reads. Pure: no three.js, no DOM.

/**
 * Per-triangle area-weighted face normals (cb x ab) summed at each corner -- rounded to float32 after every add, as
 * setXYZ does -- then normalized the way Vector3.normalize() does it: multiplied by 1 / Math.sqrt(x*x + y*y + z*z),
 * or left as is for a zero vector. Over the triangles index[i0 .. i1) into `normal` (a Float32Array that must be zero
 * at the vertices they touch); normalizes vertices [v0, v1). Assumes no triangle repeats a vertex (three reads all
 * three corners before writing any, this adds corner by corner).
 * @returns {Float32Array} `normal`
 */
export function vertexNormals(position, index, normal, i0 = 0, i1 = index.length, v0 = 0, v1 = position.length / 3) {
  for (let t = i0; t < i1; t += 3) {
    const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
    const pbx = position[b], pby = position[b + 1], pbz = position[b + 2];
    const abx = position[a] - pbx, aby = position[a + 1] - pby, abz = position[a + 2] - pbz;
    const cbx = position[c] - pbx, cby = position[c + 1] - pby, cbz = position[c + 2] - pbz;
    const nx = cby * abz - cbz * aby, ny = cbz * abx - cbx * abz, nz = cbx * aby - cby * abx;
    normal[a] += nx; normal[a + 1] += ny; normal[a + 2] += nz;
    normal[b] += nx; normal[b + 1] += ny; normal[b + 2] += nz;
    normal[c] += nx; normal[c + 1] += ny; normal[c + 2] += nz;
  }
  for (let v = v0 * 3; v < v1 * 3; v += 3) {
    const x = normal[v], y = normal[v + 1], z = normal[v + 2], inv = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
    normal[v] = x * inv; normal[v + 1] = y * inv; normal[v + 2] = z * inv;
  }
  return normal;
}
