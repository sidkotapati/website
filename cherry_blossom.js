(() => {
  const canvas = document.getElementById("cherry-blossom");
  const ctx = canvas?.getContext("2d");
  if (!ctx) return;

  // A deliberate light-to-dark palette, inspired by printed ASCII textures.
  const CHARACTERS = ":+*#%$";
  // Approximate colors sampled from the supplied brown swatches.
  const BARK_SHADES = ["#C2AE9D", "#B09684", "#9D7F6B", "#8B6752"];
  const CELL_WIDTH = 5;
  const CELL_HEIGHT = 8;
  const silhouette = document.createElement("canvas");
  const ink = silhouette.getContext("2d", { willReadFrequently: true });
  // Animate on a separate canvas so the branch artwork is never modified.
  const petalCanvas = document.createElement("canvas");
  petalCanvas.id = "cherry-petals";
  petalCanvas.setAttribute("aria-hidden", "true");
  canvas.insertAdjacentElement("afterend", petalCanvas);
  const petalCtx = petalCanvas.getContext("2d");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const pointer = { x: 0, y: 0, vx: 0, vy: 0, time: 0, active: false };
  let petalSources = [];
  let petals = [];
  let animationFrame;
  let lastTime;
  let spawnElapsed = 2;
  let resizeFrame;

  function render() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.font = 'bold 10px "Courier New", monospace';
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    petalCanvas.width = canvas.width;
    petalCanvas.height = canvas.height;
    petalCtx?.setTransform(scale, 0, 0, scale, 0, 0);
    petalSources = [];
    petals = [];
    spawnElapsed = 2;

    silhouette.width = Math.ceil(width / CELL_WIDTH);
    silhouette.height = Math.ceil(height / CELL_HEIGHT);
    ink.setTransform(1 / CELL_WIDTH, 0, 0, 1 / CELL_HEIGHT, 0, 0);
    ink.lineCap = "round";
    ink.lineJoin = "round";
    ink.fillStyle = ink.strokeStyle = "#000";

    // A fixed seed keeps the composition stable across redraws.
    let seed = 731;
    function random() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    }

    const blossoms = new Map();
    const blossomSites = [];
    const occupied = [];
    const pendingBranches = [];
    let branchId = 0;
    function blossom(x, y) {
      // Uneven sprays of ASCII petals, with open space between dense patches.
      const count = 2;
      for (let bloom = 0; bloom < count; bloom++) {
        const angle = random() * Math.PI * 2;
        const offset = bloom === 0 ? 0 : 10 + random() * 15;
        const cx = x + Math.cos(angle) * offset;
        const cy = y + Math.sin(angle) * offset * 0.4;
        const radius = 10 + random() * 8;
        const rotation = random() * Math.PI;
        // Flatten the sprays while keeping their area (and petal count) similar.
        const spreadX = 2.15;
        const spreadY = 0.6;
        for (let row = Math.floor((cy - radius * spreadY) / CELL_HEIGHT);
          row <= Math.ceil((cy + radius * spreadY) / CELL_HEIGHT); row++) {
          for (let col = Math.floor((cx - radius * spreadX) / CELL_WIDTH);
            col <= Math.ceil((cx + radius * spreadX) / CELL_WIDTH); col++) {
            if (col < 0 || row < 0 || col >= silhouette.width || row >= silhouette.height) continue;
            const dx = (col + 0.5) * CELL_WIDTH - cx;
            const dy = (row + 0.5) * CELL_HEIGHT - cy;
            const direction = Math.atan2(dy / spreadY, dx / spreadX);
            const edge = 0.94 + 0.06 * Math.cos(3 * direction + rotation);
            const distance = Math.hypot(dx / spreadX, dy / spreadY) / (radius * edge);
            if (distance > 1 || random() > 0.735 - distance * 0.44) continue;
            const key = row * silhouette.width + col;
            blossoms.set(key, Math.max(blossoms.get(key) ?? 0,
              0.2 + (1 - distance) * 0.45 + random() * 0.35));
          }
        }
      }
    }

    function branch(startX, startY, angle, length, thickness, depth, parent = -1) {
      const id = branchId++;
      const steps = Math.max(12, Math.ceil(length / 4));
      const variation = random() - 0.5;
      const direction = Math.sign(variation || 1);
      const controlA = direction * (0.18 + Math.abs(variation) * 0.12);
      const controlB = direction * (0.04 + Math.abs(variation) * 0.1);
      // Uneven growth nodes add gentle elbows to the broad curve.
      const nodes = [0, 0.055 * direction, -0.025 * direction, 0.04 * direction, 0];
      const nodeTimes = [0, 0.23, 0.49, 0.76, 1];
      const path = [{ x: startX, y: startY, heading: angle }];
      let x = startX;
      let y = startY;
      for (let i = 0; i < steps; i++) {
        const t = (i + 1) / steps;
        // Unequal Bezier handles give woody stems a sweeping bend rather than
        // a repeated wave. A slight change at a growth node adds asymmetry.
        const section = Math.min(3, nodeTimes.findIndex(end => end >= t) - 1);
        const joint = Math.max(0, section);
        const local = (t - nodeTimes[joint]) / (nodeTimes[joint + 1] - nodeTimes[joint]);
        const eased = local * local * (3 - 2 * local);
        const elbow = nodes[joint] + (nodes[joint + 1] - nodes[joint]) * eased;
        const offset = length * (elbow + 3 * (1 - t) ** 2 * t * controlA
          + 3 * (1 - t) * t * t * controlB
          + direction * 0.018 * Math.max(0, t - 0.38) * (1 - t));
        const nextX = startX + Math.cos(angle) * length * t - Math.sin(angle) * offset;
        const nextY = startY + Math.sin(angle) * length * t + Math.cos(angle) * offset;
        const heading = Math.atan2(nextY - y, nextX - x);
        const radius = thickness * (1 - t * 0.8) / 2;
        const blocked = occupied.some(point => {
          // A child joins its parent at the fork, but cannot cross it later.
          if (point.id === id) return false;
          if (point.id === parent && Math.hypot(point.x - startX, point.y - startY)
            < thickness + point.radius * 2 + 18) return false;
          return Math.hypot(point.x - nextX, point.y - nextY) < radius + point.radius + 9;
        });
        if (blocked) break;
        path.push({ x: nextX, y: nextY, heading });
        x = nextX;
        y = nextY;
      }
      if (path.length < 4) return;
      const terminal = depth === 0 || path.length <= steps;
      // Finish the parent first so later offshoots can avoid its entire path.
      for (let i = 1; i < path.length; i++) {
        const previous = path[i - 1];
        const { x: nextX, y: nextY, heading } = path[i];
        const x = previous.x;
        const y = previous.y;
        const t = i / (path.length - 1);
        const taper = terminal ? Math.pow(1 - t, 1.6) : 1 - t * 0.8;
        const node = 1 + 0.09 * Math.exp(-(((t - 0.38) / 0.045) ** 2));
        ink.lineWidth = Math.max(0.12, thickness * taper * node);
        // Shade a rounded cross-section: a lit upper edge, a soft highlight,
        // and a dense underside. Character weight follows this lighting.
        const radius = ink.lineWidth / 2;
        const normalX = Math.sin(heading);
        const normalY = -Math.cos(heading);
        const upper = normalY > 0 ? -1 : 1;
        const midX = (x + nextX) / 2;
        const midY = (y + nextY) / 2;
        const shading = ink.createLinearGradient(
          midX + normalX * radius * upper, midY + normalY * radius * upper,
          midX - normalX * radius * upper, midY - normalY * radius * upper);
        shading.addColorStop(0, "#999");
        shading.addColorStop(0.25, "#bbb");
        shading.addColorStop(0.55, "#666");
        shading.addColorStop(0.85, "#111");
        shading.addColorStop(1, "#333");
        ink.strokeStyle = shading;
        ink.beginPath();
        ink.moveTo(x, y);
        ink.lineTo(nextX, nextY);
        ink.stroke();
        occupied.push({ x: nextX, y: nextY, radius: ink.lineWidth / 2, id });
      }
      if (depth <= 1) {
        for (const fraction of [0.35, 0.62]) {
          const site = path[Math.floor((path.length - 1) * fraction)];
          blossomSites.push([site.x, site.y]);
        }
      }
      if (!terminal && depth > 0) {
        const forks = parent === -1
          ? [[0.15, -1], [0.29, 1], [0.43, -1], [0.57, 1], [0.72, -1], [0.87, 1]]
          : length > 65
            ? [[0.29 + variation * 0.06, -1], [0.54, 1], [0.78 - variation * 0.06, -1]]
            : [[0.36 + variation * 0.08, -1], [0.7 - variation * 0.06, 1]];
        for (const [fraction, side] of forks) {
          const site = path[Math.floor((path.length - 1) * fraction)];
          blossomSites.push([site.x, site.y]);
          const reach = parent === -1 ? 0.34 + random() * 0.08 : 0.44 + random() * 0.12;
          const spread = parent === -1 ? 0.8 + random() * 0.25 : 0.58 + random() * 0.3;
          pendingBranches.push([site.x, site.y, site.heading + side * spread,
            length * reach, Math.max(0.7, thickness * (1 - fraction * 0.8) * 0.6),
            depth - 1, id]);
        }
        const tip = path[path.length - 1];
        pendingBranches.push([tip.x, tip.y, tip.heading + (random() - 0.5) * 0.2,
          length * 0.3, thickness * 0.2, depth - 1, id]);
      } else {
        // Leave the final stretch bare, as on the reference's fine twigs.
        const bud = path[Math.floor((path.length - 1) * 0.76)];
        if (length > 25) blossomSites.push([bud.x, bud.y]);
      }
    }

    const size = Math.min(width, 1400);
    // Keep both limbs in the upper-right corner, with layered fine offshoots.
    branch(width - Math.min(width * 0.025, 36), -10, Math.PI - 0.3,
      size * 0.28, 25, 3);
    branch(width + 16, Math.min(height * 0.18, 155), Math.PI - 0.36,
      size * 0.24, 17, 3);
    // Reserve both main limbs before growing offshoots, so neither is cut short
    // by the other limb's twigs. Grow each subsequent level in the same order.
    for (let i = 0; i < pendingBranches.length; i++) branch(...pendingBranches[i]);
    // Generate petals after the wood so their detail cannot change branch geometry.
    for (let i = 0; i < blossomSites.length; i++) {
      if (i % 4 !== 3) blossom(...blossomSites[i]);
    }

    const pixels = ink.getImageData(0, 0, silhouette.width, silhouette.height).data;
    // Thin only the overlapping blossom bunch near the lower limb's left end.
    const bunchX = width + 16 - Math.cos(0.36) * size * 0.24 - size * 0.045;
    const bunchY = Math.min(height * 0.18, 155) + Math.sin(0.36) * size * 0.24;
    for (let row = 0; row < silhouette.height; row++) {
      for (let col = 0; col < silhouette.width; col++) {
        const index = row * silhouette.width + col;
        const coverage = pixels[index * 4 + 3] / 255;
        const density = coverage * (1 - pixels[index * 4] / 255);
        const flower = blossoms.get(index);
        if (density < 0.04 && flower === undefined) continue;
        const x = (col + 0.5) * CELL_WIDTH;
        const y = (row + 0.5) * CELL_HEIGHT;
        if (flower !== undefined && (density < 0.35 || flower > 0.7)) {
          petalSources.push({ x, y });
          const distance = Math.hypot((x - bunchX) / (size * 0.065),
            (y - bunchY) / (size * 0.055));
          // Mix all bits so neighboring cells do not disappear in stripes.
          // Only this bunch is thinned; branch geometry and animation stay intact.
          let hash = Math.imul(col, 73856093) ^ Math.imul(row, 19349663);
          hash = Math.imul(hash ^ (hash >>> 16), 0x7feb352d);
          hash = Math.imul(hash ^ (hash >>> 15), 0x846ca68b);
          const sample = ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
          if (distance < 1 && sample < 0.38 * Math.min(1, (1 - distance) * 3)) continue;
          const petals = ".:+*o";
          ctx.fillStyle = "#F6C2D1";
          ctx.fillText(petals[Math.min(petals.length - 1,
            Math.floor(flower * petals.length))], x, y);
        } else if (density >= 0.04) {
          // Small variations preserve the continuous light-to-shadow bands.
          const texture = 0.95 + random() * 0.1;
          const character = CHARACTERS[Math.min(CHARACTERS.length - 1,
            Math.floor(Math.pow(density, 0.55) * texture * CHARACTERS.length))];
          // Four discrete shades soften the transition from light to shadow.
          const shadow = 1 - pixels[index * 4] / 255;
          const shade = Math.max(0, Math.min(BARK_SHADES.length - 1,
            Math.floor((shadow - 0.25) / 0.7 * BARK_SHADES.length)));
          ctx.fillStyle = BARK_SHADES[shade];
          ctx.fillText(character, x, y);
        }
      }
    }
    if (!reducedMotion.matches) {
      const initialCount = window.innerWidth < 600 ? 6 : 10;
      for (let i = 0; i < initialCount; i++) spawnPetal(2 + Math.random() * 8);
    }
  }

  function spawnPetal(age = 0) {
    if (!petalSources.length) return;
    const source = petalSources[Math.floor(Math.random() * petalSources.length)];
    const glyph = [",", "'", "`", "*"][Math.floor(Math.random() * 4)];
    const larger = glyph === "*";
    const petal = {
      x: source.x, y: source.y, age: 0,
      vx: -2 - Math.random() * 3,
      vy: 2 + Math.random() * 3,
      wind: -8 - Math.random() * 6,
      gravity: 6 + Math.random() * 3,
      terminalSpeed: 23 + Math.random() * 8,
      phase: Math.random() * Math.PI * 2,
      lifetime: 32 + Math.random() * 14,
      size: (larger ? 16 : 14) + Math.floor(Math.random() * 3),
      glyph
    };
    // Seed the initial trail with the same physics used during animation.
    for (let elapsed = 0; elapsed < age; elapsed += 0.05) {
      advancePetal(petal, Math.min(0.05, age - elapsed), false);
    }
    petals.push(petal);
  }

  function advancePetal(petal, dt, interact = true) {
    petal.age += dt;
    let wind = petal.wind + Math.sin(petal.age * 0.6 + petal.phase) * 5;
    const previousVx = petal.vx;
    const previousVy = petal.vy;
    let gust = 0;
    let lift = 0;
    if (interact && pointer.active) {
      const flutter = Math.sin(petal.age * 1.4 + petal.phase) * 4;
      const dx = petal.x + flutter - pointer.x;
      const dy = petal.y - pointer.y;
      const distance = Math.hypot(dx, dy);
      const radius = 220;
      if (distance < radius) {
        const influence = (1 - (distance / radius) ** 2) ** 2;
        // Nearby petals share the direction of the moving air, with gentle lift.
        gust = Math.max(-48, Math.min(48, pointer.vx * 0.18)) * influence;
        lift = Math.max(-8, Math.min(8, pointer.vy * 0.04)) * influence;
      }
    }
    wind += gust;
    // Air drag limits the fall speed; the breeze eases into the existing motion.
    petal.vx += (wind - petal.vx) * (1 - Math.exp(-dt / (Math.abs(gust) > 1 ? 0.4 : 2)));
    petal.vy = petal.terminalSpeed + (petal.vy - petal.terminalSpeed)
      * Math.exp(-petal.gravity / petal.terminalSpeed * dt);
    petal.vy += lift * dt;
    petal.x += (previousVx + petal.vx) * 0.5 * dt;
    petal.y += (previousVy + petal.vy) * 0.5 * dt;
  }

  function animatePetals(time) {
    // Use elapsed seconds so the wind has the same speed on every display.
    const dt = lastTime === undefined ? 0 : Math.min((time - lastTime) / 1000, 0.05);
    lastTime = time;
    // The cursor leaves a short-lived gust instead of continually pushing.
    pointer.vx *= Math.exp(-dt / 1.15);
    pointer.vy *= Math.exp(-dt / 1.15);
    spawnElapsed += dt;
    const limit = Math.max(14, Math.min(27, Math.floor(window.innerWidth / 58)));
    if (spawnElapsed >= 1.05 && petals.length < limit && petalSources.length) {
      spawnPetal();
      spawnElapsed = 0;
    }

    petalCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    petalCtx.font = 'bold 9px "Courier New", monospace';
    petalCtx.textAlign = "center";
    petalCtx.textBaseline = "middle";
    petalCtx.fillStyle = "#F6C2D1";
    petals = petals.filter(petal => {
      advancePetal(petal, dt);
      if (petal.age >= petal.lifetime || petal.x < -20 || petal.y > window.innerHeight + 20) return false;
      petalCtx.save();
      petalCtx.globalAlpha = Math.min(1, petal.age / 0.9, (petal.lifetime - petal.age) / 6);
      const flutter = petal.age * 1.4 + petal.phase;
      petalCtx.translate(petal.x + Math.sin(flutter) * 4, petal.y);
      petalCtx.rotate(Math.sin(flutter) * 0.7);
      petalCtx.scale(0.65 + Math.abs(Math.cos(flutter)) * 0.35, 1);
      petalCtx.font = `bold ${petal.size}px "Courier New", monospace`;
      petalCtx.fillText(petal.glyph, 0, 0);
      petalCtx.restore();
      return true;
    });
    animationFrame = requestAnimationFrame(animatePetals);
  }

  function updateAnimation() {
    cancelAnimationFrame(animationFrame);
    lastTime = undefined;
    if (!petalCtx) return;
    if (document.hidden || reducedMotion.matches) {
      pointer.active = false;
      petalCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      return;
    }
    animationFrame = requestAnimationFrame(animatePetals);
  }

  window.addEventListener("resize", () => {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(render);
  });
  window.addEventListener("pointermove", event => {
    if (event.pointerType === "touch") return;
    if (pointer.active) {
      const dt = Math.max(0.008, (event.timeStamp - pointer.time) / 1000);
      const vx = Math.max(-700, Math.min(700, (event.clientX - pointer.x) / dt));
      const vy = Math.max(-700, Math.min(700, (event.clientY - pointer.y) / dt));
      pointer.vx = pointer.vx * 0.4 + vx * 0.6;
      pointer.vy = pointer.vy * 0.4 + vy * 0.6;
    } else {
      pointer.vx = pointer.vy = 0;
    }
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    pointer.time = event.timeStamp;
    pointer.active = true;
  }, { passive: true });
  window.addEventListener("pointerout", event => {
    if (!event.relatedTarget) pointer.active = false;
  });
  window.addEventListener("blur", () => { pointer.active = false; });
  document.addEventListener("visibilitychange", updateAnimation);
  reducedMotion.addEventListener("change", updateAnimation);
  render();
  updateAnimation();
})();
