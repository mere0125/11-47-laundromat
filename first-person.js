// A walking body in the same coordinate system as the furnished room.
// The simulation owns the people and furniture; this controller only reads them.
export function makeFirstPerson({
  THREE, canvas, world, width = 900, height = 520,
  obstacles = [], occupants = [], onStep, onMove
}) {
  const toWorld = world || ((x, y) => ({x: (x / width - .5) * 15.2, z: -3.9 + y / height * 9}));
  const low = toWorld(0, 0), high = toWorld(width, height);
  const radius = .21;
  const personRadius = .24;
  const clearance = .001;
  const speed = 1.25;
  const bounds = {
    minX: Math.min(low.x, high.x) + radius + clearance,
    maxX: Math.max(low.x, high.x) - radius - clearance,
    minZ: Math.min(low.z, high.z) + radius + clearance,
    maxZ: Math.max(low.z, high.z) - radius - clearance
  };
  const position = new THREE.Vector3(0, 1.6, 3.6);
  const lookDirection = new THREE.Vector3();
  const keys = new Set();
  const movementKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight']);
  let enabled = false, disposed = false;
  let yaw = 0, pitch = 0, eyeHeight = 1.6;
  let targetYaw = 0, targetPitch = 0, swayYaw = 0, swayPitch = 0;
  let velocityX = 0, velocityZ = 0, touchX = 0, touchForward = 0;
  let stride = 0, stepDistance = 0, bob = 0, wasMoving = false;
  let rectangles = [], people = [];

  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
  const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
  const finite = n => typeof n === 'number' && Number.isFinite(n);
  const sourceArray = value => typeof value === 'function' ? value() || [] : value || [];

  function readRoom() {
    rectangles = sourceArray(obstacles).filter(rect =>
      finite(rect.x) && finite(rect.y) && finite(rect.w) && finite(rect.h) && rect.w > 0 && rect.h > 0
    ).map(rect => {
      const a = toWorld(rect.x, rect.y), b = toWorld(rect.x + rect.w, rect.y + rect.h);
      return {minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x), minZ: Math.min(a.z, b.z), maxZ: Math.max(a.z, b.z)};
    });
    people = sourceArray(occupants).filter(person =>
      person.active !== false && person.visible !== false && finite(person.x) && finite(person.y)
    ).map(person => {
      const p = toWorld(person.x, person.y);
      return {x: p.x, z: p.z, radius: radius + personRadius + clearance};
    });
  }

  function hits(x, z) {
    if (x < bounds.minX || x > bounds.maxX || z < bounds.minZ || z > bounds.maxZ) return true;
    for (const rect of rectangles) {
      const dx = x - clamp(x, rect.minX, rect.maxX);
      const dz = z - clamp(z, rect.minZ, rect.maxZ);
      if (dx * dx + dz * dz < (radius + clearance) ** 2) return true;
    }
    for (const person of people) {
      if ((x - person.x) ** 2 + (z - person.z) ** 2 < person.radius ** 2) return true;
    }
    return false;
  }

  function safePoint(x, z) {
    const centerX = clamp(x, bounds.minX, bounds.maxX);
    const centerZ = clamp(z, bounds.minZ, bounds.maxZ);
    if (!hits(centerX, centerZ)) return {x: centerX, z: centerZ};
    // Search outwards, so an occupied entrance moves us only as far as necessary.
    const maxRadius = Math.hypot(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ);
    for (let ring = .045; ring <= maxRadius; ring += .045) {
      const count = Math.max(16, Math.ceil(2 * Math.PI * ring / .06));
      for (let i = 0; i < count; i++) {
        const angle = i * Math.PI * 2 / count;
        const px = centerX + Math.cos(angle) * ring;
        const pz = centerZ + Math.sin(angle) * ring;
        if (!hits(px, pz)) return {x: px, z: pz};
      }
    }
    return null;
  }

  function clearInput() {
    keys.clear();
    touchX = touchForward = velocityX = velocityZ = 0;
  }

  function setPose(next, nextYaw = yaw, nextPitch = 0) {
    if (disposed || !next || !finite(next.x) || !finite(next.z)) return false;
    readRoom();
    const safe = safePoint(next.x, next.z);
    if (!safe) return false;
    eyeHeight = finite(next.y) ? clamp(next.y, 1.2, 2) : 1.6;
    position.set(safe.x, eyeHeight, safe.z);
    setLook(nextYaw, nextPitch);
    stride = stepDistance = bob = 0;
    swayYaw = swayPitch = 0;
    wasMoving = false;
    clearInput();
    return true;
  }

  function setLook(nextYaw, nextPitch = pitch) {
    if (disposed) return false;
    if (finite(nextYaw)) yaw = wrap(nextYaw);
    if (finite(nextPitch)) pitch = clamp(nextPitch, -1.27, 1.27);
    targetYaw = yaw;
    targetPitch = pitch;
    return true;
  }

  function look(dx, dy) {
    if (!enabled || disposed) return;
    if (finite(dx)) {
      const turn = -dx * .00235;
      targetYaw = wrap(targetYaw + turn);
      yaw = wrap(yaw + turn * .82);
    }
    if (finite(dy)) {
      const turn = -dy * .00235;
      targetPitch = clamp(targetPitch + turn, -1.27, 1.27);
      pitch = clamp(pitch + turn * .82, -1.27, 1.27);
    }
  }

  function getLookDirection() {
    const viewPitch = pitch + swayPitch;
    const viewYaw = yaw + swayYaw;
    const horizontal = Math.cos(viewPitch);
    return lookDirection.set(-Math.sin(viewYaw) * horizontal, Math.sin(viewPitch), -Math.cos(viewYaw) * horizontal);
  }

  function isEditing(target) {
    return !!target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName || '') ||
      !!target.closest?.('[contenteditable="true"], [role="textbox"]'));
  }

  function keyDown(event) {
    if (!enabled || disposed || !movementKeys.has(event.code) || isEditing(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
    keys.add(event.code);
    event.preventDefault();
  }

  function keyUp(event) {
    keys.delete(event.code);
    if (enabled && movementKeys.has(event.code) && !isEditing(event.target)) event.preventDefault();
  }

  function visibilityChanged() {
    if (typeof document !== 'undefined' && document.hidden) clearInput();
  }

  const keyTarget = typeof window !== 'undefined' ? window : canvas;
  keyTarget?.addEventListener('keydown', keyDown);
  keyTarget?.addEventListener('keyup', keyUp);
  keyTarget?.addEventListener('blur', clearInput);
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', visibilityChanged);

  function setEnabled(next) {
    if (disposed) return;
    if (enabled === Boolean(next)) return;
    enabled = !!next;
    clearInput();
    if (!enabled) {
      bob = 0;
      swayYaw = swayPitch = 0;
      targetYaw = yaw;
      targetPitch = pitch;
      position.y = eyeHeight;
      wasMoving = false;
    }
  }

  function setTouchMove(strafe, forward) {
    if (!enabled || disposed) return;
    touchX = finite(strafe) ? clamp(strafe, -1, 1) : 0;
    touchForward = finite(forward) ? clamp(forward, -1, 1) : 0;
  }

  function normalsAt(x, z) {
    const normals = [];
    const margin = .003;
    if (x <= bounds.minX + margin) normals.push({x: 1, z: 0});
    if (x >= bounds.maxX - margin) normals.push({x: -1, z: 0});
    if (z <= bounds.minZ + margin) normals.push({x: 0, z: 1});
    if (z >= bounds.maxZ - margin) normals.push({x: 0, z: -1});
    for (const rect of rectangles) {
      const dx = x - clamp(x, rect.minX, rect.maxX);
      const dz = z - clamp(z, rect.minZ, rect.maxZ);
      const d = Math.hypot(dx, dz);
      if (d > .000001 && d < radius + clearance + margin) normals.push({x: dx / d, z: dz / d});
    }
    for (const person of people) {
      const dx = x - person.x, dz = z - person.z, d = Math.hypot(dx, dz);
      if (d > .000001 && d < person.radius + margin) normals.push({x: dx / d, z: dz / d});
    }
    return normals;
  }

  function pointSegmentDistanceSquared(px, pz, x, z, dx, dz) {
    const lengthSquared = dx * dx + dz * dz;
    const t = lengthSquared ? clamp(((px - x) * dx + (pz - z) * dz) / lengthSquared, 0, 1) : 0;
    return (px - x - dx * t) ** 2 + (pz - z - dz * t) ** 2;
  }

  function segmentCrossesRect(x, z, dx, dz, rect) {
    let near = 0, far = 1;
    for (const [origin, delta, min, max] of [[x, dx, rect.minX, rect.maxX], [z, dz, rect.minZ, rect.maxZ]]) {
      if (Math.abs(delta) < 1e-12) {
        if (origin < min || origin > max) return false;
      } else {
        const a = (min - origin) / delta, b = (max - origin) / delta;
        near = Math.max(near, Math.min(a, b));
        far = Math.min(far, Math.max(a, b));
        if (near > far) return false;
      }
    }
    return true;
  }

  function freeMove(x, z, dx, dz) {
    const nextX = x + dx, nextZ = z + dz;
    if (nextX < bounds.minX || nextX > bounds.maxX || nextZ < bounds.minZ || nextZ > bounds.maxZ) return false;
    const radiusSquared = (radius + clearance) ** 2 - 1e-12;
    for (const rect of rectangles) {
      // The swept circle is tested against the true rectangle, including its
      // rounded Minkowski corners, rather than an oversized square footprint.
      if (segmentCrossesRect(x, z, dx, dz, rect)) return false;
      const aX = x - clamp(x, rect.minX, rect.maxX), aZ = z - clamp(z, rect.minZ, rect.maxZ);
      const bX = nextX - clamp(nextX, rect.minX, rect.maxX), bZ = nextZ - clamp(nextZ, rect.minZ, rect.maxZ);
      let separation = Math.min(aX * aX + aZ * aZ, bX * bX + bZ * bZ);
      for (const px of [rect.minX, rect.maxX]) for (const pz of [rect.minZ, rect.maxZ]) {
        separation = Math.min(separation, pointSegmentDistanceSquared(px, pz, x, z, dx, dz));
      }
      if (separation < radiusSquared) return false;
    }
    for (const person of people) {
      if (pointSegmentDistanceSquared(person.x, person.z, x, z, dx, dz) < person.radius ** 2 - 1e-12) return false;
    }
    return true;
  }

  function resolveOverlap() {
    // A patron walking into our capsule should move the camera by the actual
    // overlap, rather than by a ring of the spawn search.
    for (let pass = 0; pass < 8; pass++) {
      position.x = clamp(position.x, bounds.minX, bounds.maxX);
      position.z = clamp(position.z, bounds.minZ, bounds.maxZ);
      let pushX = 0, pushZ = 0, depth = 0;
      function consider(nx, nz, amount) {
        if (amount <= depth) return;
        depth = amount;
        pushX = nx * (amount + .00002);
        pushZ = nz * (amount + .00002);
      }
      for (const rect of rectangles) {
        const dx = position.x - clamp(position.x, rect.minX, rect.maxX);
        const dz = position.z - clamp(position.z, rect.minZ, rect.maxZ);
        const separation = Math.hypot(dx, dz);
        if (separation > .000001) {
          consider(dx / separation, dz / separation, radius + clearance - separation);
        } else {
          const faces = [
            {x: -1, z: 0, distance: position.x - rect.minX},
            {x: 1, z: 0, distance: rect.maxX - position.x},
            {x: 0, z: -1, distance: position.z - rect.minZ},
            {x: 0, z: 1, distance: rect.maxZ - position.z}
          ];
          const face = faces.reduce((closest, item) => item.distance < closest.distance ? item : closest);
          consider(face.x, face.z, face.distance + radius + clearance);
        }
      }
      for (const person of people) {
        const dx = position.x - person.x, dz = position.z - person.z;
        const separation = Math.hypot(dx, dz);
        consider(separation > .000001 ? dx / separation : 1, separation > .000001 ? dz / separation : 0, person.radius - separation);
      }
      if (depth <= 0) return true;
      position.x += pushX;
      position.z += pushZ;
    }
    if (!hits(position.x, position.z)) return true;
    const safe = safePoint(position.x, position.z);
    if (!safe) return false;
    position.x = safe.x;
    position.z = safe.z;
    return true;
  }

  function slideStep(dx, dz) {
    let remainingX = dx, remainingZ = dz;
    for (let contact = 0; contact < 3; contact++) {
      const x = position.x, z = position.z;
      const length = Math.hypot(remainingX, remainingZ);
      if (length < .0000001) break;
      if (freeMove(x, z, remainingX, remainingZ)) {
        position.x += remainingX;
        position.z += remainingZ;
        break;
      }
      // Find the first contact on this sweep, keeping the exact rounded corners.
      let low = 0, high = 1;
      for (let pass = 0; pass < 12; pass++) {
        const fraction = (low + high) / 2;
        if (freeMove(x, z, remainingX * fraction, remainingZ * fraction)) low = fraction;
        else high = fraction;
      }
      const advance = Math.max(0, low - .00001 / length);
      position.x += remainingX * advance;
      position.z += remainingZ * advance;
      remainingX *= 1 - advance;
      remainingZ *= 1 - advance;
      const normals = normalsAt(position.x, position.z);
      let projected = false;
      for (const normal of normals) {
        const into = remainingX * normal.x + remainingZ * normal.z;
        if (into >= 0) continue;
        remainingX -= normal.x * into;
        remainingZ -= normal.z * into;
        const pressure = velocityX * normal.x + velocityZ * normal.z;
        if (pressure < 0) {
          velocityX -= normal.x * pressure;
          velocityZ -= normal.z * pressure;
        }
        projected = true;
      }
      if (!projected) break;
    }
  }

  function update(dt, {blocked = false, reducedMotion = false} = {}) {
    const result = {moving: false, distance: 0, bob: 0, yaw, pitch};
    if (disposed || !enabled) return result;
    dt = finite(dt) ? clamp(dt, 0, .12) : 0;
    const hidden = typeof document !== 'undefined' && document.hidden;
    const editing = typeof document !== 'undefined' && isEditing(document.activeElement);
    if (blocked || hidden || editing) clearInput();
    const aimBlend = 1 - Math.exp(-dt * 80);
    yaw = wrap(yaw + wrap(targetYaw - yaw) * aimBlend);
    pitch += (targetPitch - pitch) * aimBlend;
    readRoom();
    if (hits(position.x, position.z) && !resolveOverlap()) {
      clearInput();
      return {moving: false, distance: 0, bob: 0, yaw, pitch};
    }
    let strafe = touchX + Number(keys.has('KeyD') || keys.has('ArrowRight')) - Number(keys.has('KeyA') || keys.has('ArrowLeft'));
    let forward = touchForward + Number(keys.has('KeyW') || keys.has('ArrowUp')) - Number(keys.has('KeyS') || keys.has('ArrowDown'));
    const inputLength = Math.hypot(strafe, forward);
    if (inputLength > 1) {strafe /= inputLength; forward /= inputLength;}
    const wantedX = (Math.cos(yaw) * strafe - Math.sin(yaw) * forward) * speed;
    const wantedZ = (-Math.sin(yaw) * strafe - Math.cos(yaw) * forward) * speed;
    const acceleration = inputLength > 0 ? 12 : 18;
    const steps = Math.max(1, Math.ceil(dt * 120));
    const step = dt / steps;
    const decay = Math.exp(-acceleration * step);
    let distance = 0;
    for (let index = 0; index < steps; index++) {
      // Integrate the exponential response over time instead of multiplying the
      // end-of-frame velocity, which made travel depend on the display rate.
      const dx = wantedX * step + (velocityX - wantedX) * (1 - decay) / acceleration;
      const dz = wantedZ * step + (velocityZ - wantedZ) * (1 - decay) / acceleration;
      velocityX = wantedX + (velocityX - wantedX) * decay;
      velocityZ = wantedZ + (velocityZ - wantedZ) * decay;
      const x = position.x, z = position.z;
      slideStep(dx, dz);
      distance += Math.hypot(position.x - x, position.z - z);
    }
    if (Math.hypot(velocityX, velocityZ) < .0001) velocityX = velocityZ = 0;
    const moving = distance > .000001;
    const actualSpeed = dt ? distance / dt : 0;
    stride += distance;
    const weight = Math.min(1, actualSpeed / speed);
    const phase = stride * Math.PI * 2 / .60;
    const targetBob = !reducedMotion && moving ? Math.sin(phase) * .0045 * weight : 0;
    const settle = 1 - Math.exp(-dt * 19);
    bob = reducedMotion ? 0 : bob + (targetBob - bob) * settle;
    swayYaw = reducedMotion ? 0 : swayYaw + ((moving ? Math.sin(phase * .5) * .0005 * weight : 0) - swayYaw) * settle;
    swayPitch = reducedMotion ? 0 : swayPitch + ((moving ? Math.cos(phase) * .0007 * weight : 0) - swayPitch) * settle;
    position.y = eyeHeight + bob;
    stepDistance += distance;
    if (stepDistance >= .60) {
      stepDistance %= .60;
      onStep?.({position, speed: actualSpeed});
    }
    if (moving || wasMoving) onMove?.({position, yaw, pitch, speed: actualSpeed, moving, distance});
    wasMoving = moving;
    return {moving, distance, bob, yaw, pitch};
  }

  function dispose() {
    if (disposed) return;
    setEnabled(false);
    disposed = true;
    keyTarget?.removeEventListener('keydown', keyDown);
    keyTarget?.removeEventListener('keyup', keyUp);
    keyTarget?.removeEventListener('blur', clearInput);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', visibilityChanged);
  }

  readRoom();
  const initial = safePoint(position.x, position.z);
  if (initial) {position.x = initial.x; position.z = initial.z;}
  return {
    position,
    get yaw() {return yaw;},
    get pitch() {return pitch;},
    get enabled() {return enabled;},
    setPose,
    spawn(next) {return setPose(next, yaw, pitch);},
    look, setLook, getLookDirection, setEnabled, setTouchMove, update, dispose
  };
}
