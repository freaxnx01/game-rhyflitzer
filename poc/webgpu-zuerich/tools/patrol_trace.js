// The driven trace of the screenshot patrol: patrol_shots.py injects this classic script into the page it drives (both games),
// feeds it the car's position every frame and reads the segments into findings.json. A segment is what was really driven:
// a pause (the runner beams the car to a finding) cuts it, and so does a jump no car drives between two frames.
// `jump` bounds the move from the previous frame, not from the last stored point: an autopilot snap (10 m or more) must not
// count as driven road. The fastest normal frame is 4.2 m (Zürich: 10.5 m/s x the 0.05 s dt clamp x warp 8), Hochrhein 1.5 m.
(function () {
  'use strict';

  const round = (value) => Math.round(value * 10) / 10;

  function create({ step = 8, jump = 5 } = {}) {
    const done = [];
    let current = [];
    let previous = null;   // the position of the frame before, stored or not

    function cut() {
      previous = null;
      if (current.length > 1) done.push(current);
      current = [];
    }

    function add(x, z) {
      if (previous && Math.hypot(x - previous[0], z - previous[1]) > jump) cut();
      previous = [x, z];
      const last = current[current.length - 1];
      if (last && Math.hypot(x - last[0], z - last[1]) < step) return;
      current.push([round(x), round(z)]);
    }

    function segments() {
      return current.length > 1 ? [...done, current.slice()] : done.slice();
    }

    return { add, cut, segments };
  }

  globalThis.patrolTrace = { create };
})();
