import * as THREE from './vendor/three.module.min.js';

const TAU = Math.PI * 2;
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const safeColor = value => /^#[0-9a-f]{6}$/i.test(value || '') ? value : '#39bdf1';

/** A self-contained, local-only WebGL scene. The UI owns labels and controls. */
export function createBowlScene(container, { onSelect = () => {} } = {}) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true, powerPreference: 'low-power' });
  } catch (_) {
    return createCanvasScene(container, onSelect);
  }
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:pan-y;cursor:grab';
  container.append(canvas);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.7));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = .95;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, .1, 50);
  camera.position.set(0, 5.8, 7.8);
  camera.lookAt(0, .05, 0);
  scene.add(new THREE.HemisphereLight(0xdff5ff, 0x456c78, 1.3));
  const key = new THREE.DirectionalLight(0xffffff, 2.5);
  key.position.set(-3.5, 7, 4); key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: .1, far: 18 });
  key.shadow.bias = -.001; key.shadow.normalBias = .02;
  key.shadow.radius = 4;
  scene.add(key);
  const rimLight = new THREE.DirectionalLight(0x59d6ff, 1.5);
  rimLight.position.set(3, 2, -4); scene.add(rimLight);
  const fill = new THREE.DirectionalLight(0xfff5e8, .6);
  fill.position.set(3, 2, 4); scene.add(fill);

  const world = new THREE.Group(); scene.add(world);
  const bowl = new THREE.Group(); world.add(bowl);
  const ceramic = new THREE.MeshPhysicalMaterial({ color: 0xf0f6f5, roughness: .24, metalness: .03, clearcoat: .7, clearcoatRoughness: .18 });
  const profile = [
    [0, -.59], [.34, -.59], [.67, -.55], [.94, -.43], [1.18, -.24],
    [1.39, .01], [1.57, .30], [1.68, .55], [1.69, .59], [1.68, .62],
    [1.64, .63], [1.60, .60], [1.51, .35], [1.34, .08], [1.12, -.15],
    [.85, -.33], [.56, -.41], [.28, -.44], [0, -.44],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const shell = new THREE.Mesh(new THREE.LatheGeometry(profile, 100), ceramic);
  shell.castShadow = true; shell.receiveShadow = true; bowl.add(shell);
  const edge = new THREE.Mesh(new THREE.TorusGeometry(1.645, .019, 12, 100), new THREE.MeshStandardMaterial({ color: 0x4bc6ed, metalness: .4, roughness: .24 }));
  edge.rotation.x = Math.PI / 2; edge.position.y = .626; bowl.add(edge);
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(.52, .48, .10, 60), ceramic);
  foot.position.y = -.61; foot.castShadow = true; bowl.add(foot);
  const trim = new THREE.Mesh(new THREE.TorusGeometry(.49, .017, 8, 60), new THREE.MeshStandardMaterial({ color: 0x1d6578, roughness: .32, metalness: .3 }));
  trim.rotation.x = Math.PI / 2; trim.position.y = -.65; bowl.add(trim);
  // A transparent front print keeps the full wordmark readable on the ceramic.
  const brandCanvas = document.createElement('canvas');
  brandCanvas.width = 1024; brandCanvas.height = 160;
  const brandContext = brandCanvas.getContext('2d');
  if (brandContext) {
    brandContext.font = '600 144px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    brandContext.textBaseline = 'middle';
    const firstWidth = brandContext.measureText('HEALTH').width;
    const secondWidth = brandContext.measureText('CODE').width;
    const left = (1024 - firstWidth - secondWidth - 9) / 2;
    brandContext.fillStyle = '#123b47'; brandContext.fillText('HEALTH', left, 84);
    brandContext.fillStyle = '#159ed0'; brandContext.fillText('CODE', left + firstWidth + 9, 84);
    const brandMap = new THREE.CanvasTexture(brandCanvas);
    brandMap.colorSpace = THREE.SRGBColorSpace; brandMap.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    // Print on the upper, visible ceramic wall. Follow its exact profile so
    // the wordmark stays attached while rotating and remains depth-occluded.
    const vertices=[],uvs=[],indices=[],columns=48,rows=12;
    for(let row=0;row<=rows;row++){
      const v=row/rows,y=.16+v*.38;
      const radius=(y<=.30?1.39+(y-.01)/.29*.18:1.57+(y-.30)/.25*.11)+.012;
      for(let column=0;column<=columns;column++){
        const u=column/columns,angle=.13+(u-.5)*.99;
        vertices.push(Math.sin(angle)*radius,y,Math.cos(angle)*radius);uvs.push(u,v);
        if(row<rows&&column<columns){const a=row*(columns+1)+column,b=a+1,d=a+columns+1,c=d+1;indices.push(a,b,d,b,c,d);}
      }
    }
    const brandGeometry=new THREE.BufferGeometry();
    brandGeometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
    brandGeometry.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
    brandGeometry.setIndex(indices);brandGeometry.computeVertexNormals();
    const brand = new THREE.Mesh(brandGeometry, new THREE.MeshBasicMaterial({ map: brandMap, transparent: true, opacity: 1, alphaTest: .02, depthWrite: false, polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,side:THREE.FrontSide,toneMapped:false }));
    brand.renderOrder = 2;
    bowl.add(brand);
  }

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(15, 15), new THREE.ShadowMaterial({ color: 0x000d17, opacity: .28 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -.69; ground.receiveShadow = true; scene.add(ground);
  const platform = new THREE.Mesh(new THREE.CylinderGeometry(2.12, 2.20, .045, 100), new THREE.MeshStandardMaterial({ color: 0x0b3644, metalness: .12, roughness: .65, transparent: true, opacity: .35 }));
  platform.position.y = -.71; platform.receiveShadow = true; scene.add(platform);
  const haloMaterial = new THREE.MeshBasicMaterial({ color: 0x39c7f5, transparent: true, opacity: .18, depthWrite: false });
  const halo = new THREE.Mesh(new THREE.RingGeometry(2.18, 2.195, 100), haloMaterial);
  halo.rotation.x = -Math.PI / 2; halo.position.y = -.68; scene.add(halo);

  const records = new Map();
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let disposed = false, frame = 0, last = 0, activeUntil = 0;
  let targetYaw = -.13, yaw = targetYaw, targetTilt = 0, tilt = 0;
  let targetSize = 1, size = 1, dropActive = false, dragging = null;

  function releaseObject(object) {
    const geometries = new Set(), materials = new Set();
    object.traverse(node => {
      if (node.geometry) geometries.add(node.geometry);
      if (node.material) (Array.isArray(node.material) ? node.material : [node.material]).forEach(m => materials.add(m));
    });
    geometries.forEach(g => g.dispose()); materials.forEach(m => { if (m.map) m.map.dispose(); m.dispose(); });
  }

  function mark(until = 1100) {
    if (disposed) return;
    activeUntil = Math.max(activeUntil, performance.now() + until);
    if (!frame && !document.hidden) frame = requestAnimationFrame(render);
  }

  function render(now) {
    frame = 0;
    if (disposed || document.hidden) return;
    const dt = Math.min(.045, Math.max(.001, (now - (last || now - 16)) / 1000)); last = now;
    const blend = reduced.matches ? 1 : 1 - Math.exp(-dt * 11);
    yaw += (targetYaw - yaw) * blend; tilt += (targetTilt - tilt) * blend;
    size += (targetSize - size) * blend;
    world.rotation.y = yaw; world.rotation.x = tilt; world.scale.setScalar(size);
    for (const [id, record] of records) {
      const age = reduced.matches ? 1 : clamp((now - record.born) / 700, 0, 1);
      const eased = 1 - Math.pow(1 - age, 3);
      const desired = record.removing ? 0 : 1;
      record.visibility += (desired - record.visibility) * blend;
      record.group.position.lerp(record.target, blend);
      record.group.position.y += (record.target.y + (1 - eased) * .48 - record.group.position.y) * blend;
      record.group.rotation.y += (record.targetRotation - record.group.rotation.y) * blend;
      record.group.scale.setScalar(Math.max(.001, record.visibility * (.75 + .25 * eased)));
      if (record.removing && record.visibility < .015) {
        bowl.remove(record.group); releaseObject(record.group); records.delete(id);
      }
    }
    haloMaterial.opacity = dropActive ? .6 + .2 * Math.sin(now * .004) : .18;
    edge.material.emissive.setHex(dropActive ? 0x1a91bb : 0x000000);
    edge.material.emissiveIntensity = dropActive ? .7 : 0;
    renderer.render(scene, camera);
    if (now < activeUntil || (dropActive && !reduced.matches)) frame = requestAnimationFrame(render);
  }

  function badgeLayout(index, count) {
    const angle = count <= 7 ? -Math.PI / 2 + index * TAU / count : index * 2.399963229728653;
    const radius = count <= 7 ? (count === 1 ? 0 : .78) : .96 * Math.sqrt((index + .5) / count);
    return {angle, x:Math.cos(angle)*radius, z:Math.sin(angle)*radius, size:count<=7?.25:Math.min(.23,.65/Math.sqrt(count))};
  }

  function buildBase(record, index, count, badgeIndex, badgeCount) {
    releaseObject(record.group);
    record.group.clear();
    const color = new THREE.Color(safeColor(record.item.color));
    const clay = new THREE.MeshStandardMaterial({ color, roughness: .51, metalness: .04 });
    const light = new THREE.MeshStandardMaterial({ color: color.clone().lerp(new THREE.Color('white'), .12), roughness: .46 });
    const geom = new THREE.SphereGeometry(1, 14, 10);
    const center = -Math.PI / 2 + index * TAU / count;
    const width = TAU / count;
    const rand = seeded(record.item.id);
    const number = Math.round(100 / Math.sqrt(count));
    for (let i = 0; i < number; i++) {
      const angle = center + (rand() - .5) * width * .93;
      const radius = Math.sqrt(rand()) * 1.05;
      const mesh = new THREE.Mesh(geom, i % 4 ? clay : light);
      const s = .075 + rand() * .04;
      // Even the largest grain stays well inside the inner wall at this height.
      mesh.position.set(Math.cos(angle) * radius, .11 + rand() * .055, Math.sin(angle) * radius);
      mesh.scale.set(s * (1.15 + rand() * .3), s * .63, s);
      mesh.rotation.set(rand() * .3, rand() * TAU, rand() * .3);
      mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.userData.itemId = record.item.id;
      record.group.add(mesh);
    }
    const badge = badgeLayout(badgeIndex, badgeCount);
    const medal = makeMedallion(record.item, badge.size);
    medal.position.set(badge.x, .28, badge.z);
    medal.rotation.y = -badge.angle - Math.PI / 2;
    record.group.add(medal);
    record.target.set(0, 0, 0); record.targetRotation = 0;
  }

  function setItems(items = []) {
    if (disposed) return;
    const unique = Array.from(new Map(items.map(item => [String(item.id), { ...item, id: String(item.id) }])).values());
    const ids = new Set(unique.map(item => item.id));
    for (const [id, record] of records) if (!ids.has(id)) record.removing = true;
    const bases = unique.filter(item => item.type === 'base');
    const toppings = unique.filter(item => item.type !== 'base');
    const now = performance.now();
    for (const item of unique) {
      let record = records.get(item.id);
      if (!record) {
        const group = new THREE.Group(); group.position.y = .7; group.scale.setScalar(.001); bowl.add(group);
        record = { item, group, born: now, visibility: 0, removing: false, target: new THREE.Vector3(), targetRotation: 0, signature: '' };
        records.set(item.id, record);
      }
      record.item = item; record.removing = false;
      if (item.type === 'base') {
        const index = bases.indexOf(item), badgeIndex = unique.indexOf(item), signature = `${item.color}|${item.icon}|${index}|${bases.length}|${badgeIndex}|${unique.length}`;
        if (signature !== record.signature) { buildBase(record, index, bases.length, badgeIndex, unique.length); record.signature = signature; }
      } else {
        const index = toppings.indexOf(item);
        const badge = badgeLayout(unique.indexOf(item), unique.length);
        const medalRadius = badge.size;
        const signature = `${item.color}|${item.icon}|${medalRadius}`;
        if (record.signature !== signature) {
          releaseObject(record.group); record.group.clear();
          record.group.add(makeMedallion(item, medalRadius)); record.signature = signature;
        }
        // Bases and toppings share one layout, so their symbols cannot occupy
        // the same slot when a complete preset is selected.
        record.target.set(badge.x, .35 + (index % 2) * .015, badge.z);
        record.targetRotation = -badge.angle - Math.PI / 2;
      }
    }
    targetSize = 1 + Math.min(.105, bases.length * .018 + toppings.length * .009);
    mark(1500);
  }

  function resize() {
    if (disposed) return;
    const rect = container.getBoundingClientRect();
    const width = Math.max(1, rect.width), height = Math.max(1, rect.height || width * .9);
    renderer.setSize(width, height, false); camera.aspect = width / height;
    // Fit the stage rather than leaving the original distant camera fixed.
    // A 5.15-unit horizontal frame leaves the complete 4.4-unit platform visible;
    // the vertical allowance includes the filled bowl at its maximum growth.
    camera.fov = 35;
    const distance = Math.max(5.15 / camera.aspect, 3.7) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    const center = new THREE.Vector3(0, .03, 0);
    camera.position.copy(new THREE.Vector3(0, 5.8, 7.8).normalize().multiplyScalar(distance).add(center));
    camera.lookAt(center); camera.updateProjectionMatrix(); mark(100);
  }
  const observer = new ResizeObserver(resize); observer.observe(container);
  function down(event) {
    if (event.button !== 0 || event.target !== canvas) return;
    dragging = { id: event.pointerId, x: event.clientX, y: event.clientY, yaw: targetYaw, tilt: targetTilt, distance: 0 };
    canvas.setPointerCapture(event.pointerId); canvas.style.cursor = 'grabbing';
  }
  function move(event) {
    if (!dragging || dragging.id !== event.pointerId) return;
    const dx = event.clientX - dragging.x, dy = event.clientY - dragging.y;
    dragging.distance = Math.max(dragging.distance, Math.hypot(dx, dy));
    targetYaw = dragging.yaw + dx * .006;
    targetTilt = clamp(dragging.tilt + dy * .0015, -.12, .12); mark(500);
  }
  function up(event) {
    if (!dragging || dragging.id !== event.pointerId) return;
    if (dragging.distance < 7) {
      const rect = canvas.getBoundingClientRect();
      pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      const matches = raycaster.intersectObjects(Array.from(records.values()).filter(r => !r.removing).map(r => r.group), true);
      const id = matches.find(hit => hit.object.userData.itemId)?.object.userData.itemId;
      if (id) onSelect(id);
    }
    dragging = null; canvas.style.cursor = 'grab';
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  }
  function cancel() { dragging = null; canvas.style.cursor = 'grab'; }
  function visibility() {
    if (document.hidden && frame) { cancelAnimationFrame(frame); frame = 0; }
    else mark(1000);
  }
  canvas.addEventListener('pointerdown', down); canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', cancel);
  document.addEventListener('visibilitychange', visibility);
  resize();
  return {
    setItems,
    setDropActive(value) { dropActive = Boolean(value); mark(500); },
    resetView() { targetYaw = -.13; targetTilt = 0; mark(1000); },
    capture() {
      if (disposed) return null;
      // Export the finished selection even if the last ingredient is still landing.
      const snapshots = [];
      for (const record of records.values()) {
        snapshots.push({ group: record.group, position: record.group.position.clone(), scale: record.group.scale.clone() });
        record.group.position.copy(record.target);
        record.group.scale.setScalar(record.removing ? .001 : 1);
      }
      renderer.render(scene, camera);
      let result = null;
      try { result = canvas.toDataURL('image/png'); } catch (_) { /* Canvas policies may reject a snapshot. */ }
      for (const snapshot of snapshots) { snapshot.group.position.copy(snapshot.position); snapshot.group.scale.copy(snapshot.scale); }
      mark(100);
      return result;
    },
    dispose() {
      if (disposed) return;
      disposed = true; if (frame) cancelAnimationFrame(frame);
      observer.disconnect(); document.removeEventListener('visibilitychange', visibility);
      canvas.removeEventListener('pointerdown', down); canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up); canvas.removeEventListener('pointercancel', cancel);
      releaseObject(scene); renderer.dispose(); renderer.forceContextLoss(); canvas.remove(); records.clear();
    },
  };
}

function seeded(text) {
  let value = 2166136261;
  for (const c of String(text)) value = Math.imul(value ^ c.charCodeAt(0), 16777619);
  return () => { value = (Math.imul(value, 1664525) + 1013904223) >>> 0; return value / 4294967296; };
}

function makeMedallion(item, radius) {
  const group = new THREE.Group();
  const color = new THREE.Color(safeColor(item.color));
  const material = new THREE.MeshPhysicalMaterial({ color, roughness: .30, metalness: .07, clearcoat: .4 });
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * .94, .105, 48), material);
  disc.castShadow = true; disc.receiveShadow = true; group.add(disc);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(radius * .88, .009, 7, 48), new THREE.MeshStandardMaterial({ color: color.clone().lerp(new THREE.Color('white'), .55), roughness: .3, metalness: .15 }));
  rim.rotation.x = Math.PI / 2; rim.position.y = .056; group.add(rim);
  const icon = makeIcon(item.icon, radius * .64);
  icon.position.y = .071; group.add(icon);
  group.traverse(node => { node.userData.itemId = item.id; });
  return group;
}

function makeIcon(name, s) {
  const group = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ color: 0xfaffff, roughness: .28, metalness: .08 });
  const stroke = points => {
    const curve = new THREE.CatmullRomCurve3(points.map(([x, y]) => new THREE.Vector3(x * s, 0, y * s)));
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(12, points.length * 5), .045 * s, 7, false), material);
    group.add(mesh);
  };
  const dot = (x, y, r = .15) => { const mesh = new THREE.Mesh(new THREE.SphereGeometry(r * s, 14, 9), material); mesh.position.set(x * s, .012, y * s); group.add(mesh); };
  const bar = (x, y, w, h) => { const mesh = new THREE.Mesh(new THREE.BoxGeometry(w * s, .07 * s, h * s), material); mesh.position.set(x * s, 0, y * s); group.add(mesh); };
  switch (name) {
    case 'dumbbell':
      bar(0, 0, 1.45, .15); bar(-.61, 0, .18, .83); bar(.61, 0, .18, .83); bar(-.83, 0, .17, .51); bar(.83, 0, .17, .51); break;
    case 'leaf':
      stroke([[-.65,.7],[-.62,-.18],[-.06,-.65],[.76,-.7],[.52,.22],[-.05,.58],[-.65,.7]]);
      stroke([[-.72,.78],[-.1,.16],[.46,-.42]]); stroke([[-.08,.15],[-.35,-.18]]); break;
    case 'heart': {
      const pts = [];
      for (let i=0;i<=40;i++) { const t=i*TAU/40; pts.push([Math.sin(t)**3*.8, -(13*Math.cos(t)-5*Math.cos(2*t)-2*Math.cos(3*t)-Math.cos(4*t))/19]); }
      stroke(pts); break;
    }
    case 'headset':
      stroke([[-.73,.32],[-.75,-.21],[-.47,-.65],[0,-.82],[.47,-.65],[.75,-.21],[.73,.32]]);
      bar(-.71,.25,.24,.63); bar(.71,.25,.24,.63); stroke([[.73,.43],[.47,.73],[.13,.73]]); dot(.1,.73,.09); break;
    case 'coach':
      dot(0,-.45,.24); stroke([[-.65,.7],[-.47,.18],[0,.03],[.47,.18],[.65,.7]]);
      stroke([[-.47,.18],[-.87,-.04]]); stroke([[.47,.18],[.86,-.21],[.86,-.57]]); break;
    case 'moon':
      stroke([[.45,-.73],[-.19,-.7],[-.67,-.23],[-.59,.43],[-.05,.76],[.58,.56],[.78,.15],[.25,.1],[-.05,-.24],[.04,-.64],[.45,-.73]]); break;
    case 'chart':
      stroke([[-.78,-.76],[-.78,.76],[.79,.76]]); stroke([[-.51,.42],[-.13,.05],[.16,.26],[.64,-.49]]); stroke([[.24,-.48],[.64,-.49],[.66,-.06]]); break;
    case 'calendar':
      bar(0,-.5,1.5,.13); bar(0,.78,1.5,.13); bar(-.69,.14,.13,1.4); bar(.69,.14,.13,1.4); bar(0,-.16,1.5,.1);
      bar(-.36,-.7,.13,.36); bar(.36,-.7,.13,.36); dot(-.33,.3,.1); dot(.02,.3,.1); dot(.37,.3,.1); break;
    case 'clipboard':
      bar(0,-.56,1.2,.13); bar(0,.8,1.2,.13); bar(-.54,.12,.13,1.48); bar(.54,.12,.13,1.48); bar(0,-.72,.56,.3);
      stroke([[-.27,.14],[-.07,.38],[.3,-.1]]); break;
    default:
      stroke([[0,-.85],[.23,-.2],[.85,0],[.23,.2],[0,.85],[-.23,.2],[-.85,0],[-.23,-.2],[0,-.85]]); dot(.69,-.64,.1); break;
  }
  return group;
}

// A fully local fallback keeps plan building and PDF snapshots usable without WebGL.
function createCanvasScene(container, onSelect) {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true'); canvas.style.cssText = 'display:block;width:100%;height:100%;cursor:pointer'; container.append(canvas);
  const ctx = canvas.getContext('2d');
  let items = [], drop = false, zones = [], disposed = false;
  const icons = { dumbbell:'✚', leaf:'❧', heart:'♥', headset:'◉', coach:'●', moon:'☾', sparkles:'✦', chart:'↗', calendar:'▦', clipboard:'☑' };
  function draw() {
    if (disposed || !ctx) return;
    const rect = container.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 1.7);
    const w = Math.max(1,rect.width), h = Math.max(1,rect.height || w * .9);
    canvas.width = w*dpr; canvas.height = h*dpr; ctx.setTransform(dpr,0,0,dpr,0,0); ctx.clearRect(0,0,w,h);
    const r = Math.min(w*.37,h*.39) * (1+Math.min(.09,items.length*.012)), x=w/2, y=h*.48;
    ctx.save(); ctx.shadowColor='#00111c'; ctx.shadowBlur=32; ctx.shadowOffsetY=23; ctx.fillStyle='#083747';
    ctx.beginPath();ctx.ellipse(x,y+r*.73,r*1.13,r*.30,0,0,TAU);ctx.fill();ctx.restore();
    const ceramic=ctx.createLinearGradient(x-r,y,x+r,y+r);ceramic.addColorStop(0,'#ffffff');ceramic.addColorStop(.52,'#dce9eb');ceramic.addColorStop(1,'#87a8b2');
    ctx.fillStyle=ceramic;ctx.beginPath();ctx.moveTo(x-r,y);ctx.bezierCurveTo(x-r*.82,y+r*1.24,x+r*.82,y+r*1.24,x+r,y);ctx.closePath();ctx.fill();
    ctx.fillStyle='#edf6f7';ctx.beginPath();ctx.ellipse(x,y,r,r*.48,0,0,TAU);ctx.fill();
    const inside=ctx.createRadialGradient(x-r*.2,y-r*.2,0,x,y,r);inside.addColorStop(0,'#c4d9df');inside.addColorStop(.85,'#edf8f9');inside.addColorStop(1,'#ffffff');
    ctx.fillStyle=inside;ctx.beginPath();ctx.ellipse(x,y,r*.93,r*.41,0,0,TAU);ctx.fill();
    zones=[];
    const bases=items.filter(i=>i.type==='base');
    ctx.save();ctx.beginPath();ctx.ellipse(x,y,r*.90,r*.39,0,0,TAU);ctx.clip();
    bases.forEach((item,index)=>{
      const rand=seeded(item.id), start=index*TAU/bases.length;
      for(let i=0;i<75/Math.sqrt(bases.length);i++){
        const a=start+rand()*TAU/bases.length,rr=Math.sqrt(rand())*r*.88;
        ctx.fillStyle=safeColor(item.color);ctx.globalAlpha=.72+rand()*.28;ctx.beginPath();ctx.ellipse(x+Math.cos(a)*rr,y+Math.sin(a)*rr*.43,r*.065,r*.032,rand(),0,TAU);ctx.fill();
      }
      zones.push({x:x+Math.cos(start+Math.PI/bases.length)*r*.48,y:y+Math.sin(start+Math.PI/bases.length)*r*.20,r:r*.24,id:item.id});
    });ctx.restore();ctx.globalAlpha=1;
    items.filter(i=>i.type!=='base').forEach((item,index,all)=>{
      const a=.4+index*TAU/Math.max(3,all.length),cx=x+Math.cos(a)*r*.55,cy=y+Math.sin(a)*r*.22;
      ctx.save();ctx.shadowColor='#123b4755';ctx.shadowBlur=9;ctx.shadowOffsetY=5;ctx.fillStyle=safeColor(item.color);ctx.beginPath();ctx.ellipse(cx,cy,r*.19,r*.13,-.12,0,TAU);ctx.fill();ctx.restore();
      ctx.fillStyle='#ffffff';ctx.font=`${Math.round(r*.20)}px system-ui`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(icons[item.icon]||'✦',cx,cy);zones.push({x:cx,y:cy,r:r*.20,id:item.id});
    });
    ctx.strokeStyle=drop?'#6ee4ff':'#5dc7e0';ctx.lineWidth=drop?4:2;ctx.beginPath();ctx.ellipse(x,y,r*.975,r*.465,0,0,TAU);ctx.stroke();
  }
  function click(e){const rect=canvas.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top;const zone=[...zones].reverse().find(z=>Math.hypot(x-z.x,(y-z.y)*1.3)<z.r);if(zone)onSelect(zone.id);}
  canvas.addEventListener('click',click);const observer=new ResizeObserver(draw);observer.observe(container);draw();
  return {setItems(value=[]){items=value.map(i=>({...i}));draw();},setDropActive(value){drop=!!value;draw();},resetView(){draw();},capture(){draw();try{return canvas.toDataURL('image/png');}catch(_){return null;}},dispose(){disposed=true;observer.disconnect();canvas.removeEventListener('click',click);canvas.remove();}};
}
