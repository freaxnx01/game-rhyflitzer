// The driven trace of the screenshot patrol: patrol_shots.py injects this classic script into the page it drives (both games),
// feeds it the car's position every frame and reads the segments into findings.json. A segment is what was really driven:
// a pause (the runner beams the car to a finding) cuts it, and so does a jump no car drives between two frames.
(function () {
  'use strict';

  const round = (value) => Math.round(value * 10) / 10;

  function create({ step = 8, jump = 40 } = {}) {
    const done = [];
    let current = [];

    function cut() {
      if (current.length > 1) done.push(current);
      current = [];
    }

    function add(x, z) {
      const last = current[current.length - 1];
      if (last) {
        const distance = Math.hypot(x - last[0], z - last[1]);
        if (distance < step) return;
        if (distance > jump) cut();
      }
      current.push([round(x), round(z)]);
    }

    function segments() {
      return current.length > 1 ? [...done, current.slice()] : done.slice();
    }

    return { add, cut, segments };
  }

  globalThis.patrolTrace = { create };
})();
