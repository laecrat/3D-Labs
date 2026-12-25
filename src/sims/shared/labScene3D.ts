import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export interface CameraPreset {
  pos: [number, number, number];
  target: [number, number, number];
}

export interface GroundCameraPreset {
  benchPos: [number, number, number];
  eyeHeight: number;
  fieldOfView?: number;
}

export interface SnapZoneConfig {
  id: string;
  pos: THREE.Vector3;
  radius: number;
  accepts: string[];
  color?: number;
  label?: string;
}

export interface SnapZoneHandle {
  id: string;
  pos: THREE.Vector3;
  radius: number;
  accepts: string[];
  label?: string;
  setPosition: (pos: THREE.Vector3) => void;
  setEnabled: (enabled: boolean) => void;
}

export interface DraggableConfig {
  id: string;
  label?: string;
  carryY?: number;
  canDrag?: () => boolean;
  /** Return constrained world position during drag (e.g. slider along rail). */
  constrain?: (pos: THREE.Vector3) => THREE.Vector3;
  onDragStart?: (startPos: THREE.Vector3) => void;
  onDragMove?: (worldPos: THREE.Vector3, activeZone: SnapZoneHandle | null) => void;
  /** Return false to smoothly snap back to dragStart position. */
  onDrop?: (worldPos: THREE.Vector3, activeZone: SnapZoneHandle | null) => boolean | void;
  /** If true, raycast on a vertical plane facing the camera instead of horizontal Y plane. */
  verticalPlane?: boolean;
  /** If true, object is click-only (no drag motion required). */
  clickOnly?: boolean;
  /** Minimum drag distance before it counts as a drag (default: 5px). */
  dragThreshold?: number;
  /** Strength of auto-snap to zone (0-1, default: 0.85). */
  snapStrength?: number;
}

export interface PourStreamHandle {
  group: THREE.Group;
  update: (from: THREE.Vector3, to: THREE.Vector3, active: boolean, elapsed: number) => void;
  setColor: (hex: number) => void;
  dispose: () => void;
}

export interface FlameRigHandle {
  group: THREE.Group;
  update: (state: 'off' | 'yellow' | 'blue' | 'roaring', elapsed: number) => void;
}

export interface LabScene3DHandle {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  controls: OrbitControls;
  benchTopY: number;
  registerInteractive: (obj: THREE.Object3D, id: string, label?: string) => void;
  registerDraggable: (obj: THREE.Object3D, cfg: DraggableConfig) => void;
  addSnapZone: (cfg: SnapZoneConfig) => SnapZoneHandle;
  setBeaconTarget: (obj: THREE.Object3D | THREE.Vector3 | null, color?: number) => void;
  focusCamera: (preset: CameraPreset, durationSec?: number) => void;
  setGroundCamera: (preset: GroundCameraPreset, durationSec?: number) => void;
  isDraggingAny: () => boolean;
  isGroundCameraActive: () => boolean;
  onTick: (cb: (dt: number, elapsed: number) => void) => void;
  onInteract: (cb: (id: string, hit: THREE.Intersection) => void) => void;
  onHover: (cb: (id: string | null, label: string | null) => void) => void;
  dispose: () => void;
}

export function isWebGLAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext('webgl2') || canvas.getContext('webgl'))
    );
  } catch {
    return false;
  }
}

export function createProceduralWoodTexture(dark = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = dark ? '#1f2937' : '#b8946f';
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 160; i++) {
    const y = (i / 160) * 512;
    ctx.strokeStyle = dark
      ? `rgba(148, 163, 184, ${(0.03 + Math.random() * 0.04).toFixed(3)})`
      : `rgba(92, 60, 32, ${(0.05 + Math.random() * 0.08).toFixed(3)})`;
    ctx.lineWidth = 1 + Math.random() * 2.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(
      170,
      y + (Math.random() - 0.5) * 14,
      340,
      y + (Math.random() - 0.5) * 14,
      512,
      y + (Math.random() - 0.5) * 8
    );
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createProceduralTileTexture(dark = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = dark ? '#0f172a' : '#e2e8f0';
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = dark ? '#1e293b' : '#cbd5e1';
  ctx.lineWidth = 3;
  for (let x = 0; x <= 256; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
    ctx.stroke();
  }
  for (let y = 0; y <= 256; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createGlassMaterial(color = 0xffffff, opacity = 0.28): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color,
    transparent: true,
    opacity,
    roughness: 0.08,
    metalness: 0.05,
    reflectivity: 0.9,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

export function createLabelSprite(text: string, bg = 'rgba(15, 23, 42, 0.85)', fg = '#f8fafc'): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(6, 10, 244, 44, 10);
  ctx.fill();
  ctx.font = '700 22px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 33);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.38, 0.34, 1);
  return sprite;
}

export interface LiquidIndicatorHandle {
  group: THREE.Group;
  update: (volumeMl: number, maxMl: number) => void;
  dispose: () => void;
}

export function createLiquidIndicator(maxMl: number, colorHex: number): LiquidIndicatorHandle {
  const group = new THREE.Group();

  const tubeGeometry = new THREE.CylinderGeometry(0.08, 0.08, maxMl * 0.05 + 0.2, 24, 1, true);
  const tubeMat = createGlassMaterial(colorHex, 0.35);
  const tube = new THREE.Mesh(tubeGeometry, tubeMat);
  tube.position.y = maxMl * 0.025 + 0.1;
  tube.rotation.x = Math.PI;
  group.add(tube);

  const meniscusGeometry = new THREE.RingGeometry(0.095, 0.12, 20);
  const meniscusMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
  });
  const meniscus = new THREE.Mesh(meniscusGeometry, meniscusMat);
  meniscus.rotation.x = -Math.PI / 2;
  meniscus.position.y = 0.1;
  group.add(meniscus);

  return {
    group,
    update: (volumeMl, max) => {
      const clampedVol = Math.max(0, Math.min(volumeMl, max));
      const newHeight = clampedVol * 0.05 + 0.1;
      tube.scale.set(1, clampedVol / Math.max(1, max), 1);
      tube.position.y = newHeight / 2 + 0.1;

      meniscus.position.y = newHeight;
    },
    dispose: () => {
      tube.geometry.dispose();
      tubeMat.dispose();
      meniscus.geometry.dispose();
      meniscusMat.dispose();
    },
  };
}

export interface RadialBarHandle {
  group: THREE.Group;
  update: (value: number, max: number) => void;
  dispose: () => void;
}

export function createRadialBar(
  center: THREE.Vector3,
  radius: number,
  colorBy: (value: number) => number
): RadialBarHandle {
  const group = new THREE.Group();

  const ringGeometry = new THREE.RingGeometry(radius * 0.6, radius, 64);
  const ringMat = new THREE.MeshBasicMaterial({
    color: colorBy(0),
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
  });
  const ring = new THREE.Mesh(ringGeometry, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.copy(center);
  group.add(ring);

  const needleGeometry = new THREE.CylinderGeometry(0.015, 0.015, radius * 0.15, 12);
  const needleMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0x334155,
    emissiveIntensity: 0.3,
  });
  const needle = new THREE.Mesh(needleGeometry, needleMat);
  needle.position.set(center.x, center.y + 0.1, center.z);
  group.add(needle);

  return {
    group,
    update: (value, max) => {
      const normalized = Math.max(0, Math.min(value / max, 1));
      ringMat.color.setHex(colorBy(normalized));
      ringMat.opacity = 0.9 + Math.sin(normalized * Math.PI * 6) * 0.1;

      const angle = -Math.PI * 0.9 + normalized * Math.PI * 1.8;
      needle.rotation.z = angle;
    },
    dispose: () => {
      ring.geometry.dispose();
      ringMat.dispose();
      needle.geometry.dispose();
      needleMat.dispose();
    },
  };
}

/**
 * Animated 3D liquid pouring stream connecting spout (`from`) to receiving surface (`to`).
 */
export function createPourStream(colorHex: number, radius = 0.026): PourStreamHandle {
  const group = new THREE.Group();
  group.visible = false;

  const mat = new THREE.MeshPhysicalMaterial({
    color: colorHex,
    emissive: colorHex,
    emissiveIntensity: 0.15,
    transparent: true,
    opacity: 0.82,
    roughness: 0.1,
  });

  const cyl = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.72, radius * 1.15, 1, 10), mat);
  group.add(cyl);

  const splashRing = new THREE.Mesh(
    new THREE.RingGeometry(0.03, 0.09, 20),
    new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.55, side: THREE.DoubleSide })
  );
  splashRing.rotation.x = -Math.PI / 2;
  group.add(splashRing);

  const dir = new THREE.Vector3();
  const mid = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);

  return {
    group,
    update: (from, to, active, elapsed) => {
      group.visible = active;
      if (!active) return;
      dir.subVectors(to, from);
      const len = Math.max(0.05, dir.length());
      mid.addVectors(from, to).multiplyScalar(0.5);
      cyl.position.copy(mid);
      cyl.scale.set(1 + Math.sin(elapsed * 26) * 0.14, len, 1 + Math.cos(elapsed * 23) * 0.14);
      cyl.quaternion.setFromUnitVectors(up, dir.normalize());
      splashRing.position.copy(to).add(new THREE.Vector3(0, 0.02, 0));
      const s = 0.75 + ((elapsed * 4.5) % 1) * 1.35;
      splashRing.scale.set(s, s, 1);
      (splashRing.material as THREE.MeshBasicMaterial).opacity = (1 - ((elapsed * 4.5) % 1)) * 0.7;
    },
    setColor: (hex) => {
      mat.color.setHex(hex);
      mat.emissive.setHex(hex);
      (splashRing.material as THREE.MeshBasicMaterial).color.setHex(hex);
    },
    dispose: () => {
      cyl.geometry.dispose();
      mat.dispose();
      splashRing.geometry.dispose();
      (splashRing.material as THREE.Material).dispose();
    },
  };
}

/**
 * Animated procedural Bunsen / Spirit lamp flame rig with warm glow light.
 */
export function createFlameRig(): FlameRigHandle {
  const group = new THREE.Group();
  const outerMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.78 });
  const outer = new THREE.Mesh(new THREE.ConeGeometry(0.095, 0.36, 14), outerMat);
  outer.position.y = 0.18;
  group.add(outer);

  const innerMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.92 });
  const inner = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.2, 12), innerMat);
  inner.position.y = 0.1;
  group.add(inner);

  const light = new THREE.PointLight(0x38bdf8, 0, 2.8);
  light.position.y = 0.25;
  group.add(light);

  group.visible = false;

  return {
    group,
    update: (state, elapsed) => {
      if (state === 'off') {
        group.visible = false;
        light.intensity = 0;
        return;
      }
      group.visible = true;
      const flick = 0.88 + Math.sin(elapsed * 22) * 0.12 + Math.cos(elapsed * 31) * 0.08;
      if (state === 'yellow') {
        outerMat.color.setHex(0xf97316);
        innerMat.color.setHex(0xfef08a);
        outer.scale.set(1.05 * flick, 0.95 * flick, 1.05 * flick);
        inner.scale.set(0.95, 0.8 * flick, 0.95);
        light.color.setHex(0xf59e0b);
        light.intensity = 1.15 * flick;
      } else if (state === 'blue') {
        outerMat.color.setHex(0x2563eb);
        innerMat.color.setHex(0x7dd3fc);
        outer.scale.set(0.9 * flick, 1.12 * flick, 0.9 * flick);
        inner.scale.set(0.9, 1.0 * flick, 0.9);
        light.color.setHex(0x38bdf8);
        light.intensity = 1.25 * flick;
      } else {
        outerMat.color.setHex(0x1d4ed8);
        innerMat.color.setHex(0xbae6fd);
        outer.scale.set(1.02 * flick, 1.38 * flick, 1.02 * flick);
        inner.scale.set(1.0, 1.22 * flick, 1.0);
        light.color.setHex(0x60a5fa);
        light.intensity = 1.55 * flick;
      }
    },
  };
}

export function createLabScene3D(
  container: HTMLElement,
  initialCamera: CameraPreset,
  options?: { benchColor?: 'wood' | 'slate' }
): LabScene3DHandle {
  const isDarkTheme = () => document.documentElement.dataset['theme'] === 'dark';

  const scene = new THREE.Scene();
  const rect = container.getBoundingClientRect();
  const initW = Math.max(300, Math.floor(rect.width || 720));
  const initH = Math.max(260, Math.floor(rect.height || 460));

  const camera = new THREE.PerspectiveCamera(38, initW / initH, 0.1, 100);
  camera.position.set(...initialCamera.pos);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(initW, initH);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  container.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(...initialCamera.target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 2.4;
  controls.maxDistance = 16;
  controls.maxPolarAngle = Math.PI * 0.485;
  controls.update();

  // Studio laboratory lighting
  const hemiLight = new THREE.HemisphereLight(0xf8fafc, 0x64748b, 0.95);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.55);
  keyLight.position.set(5.5, 9, 6);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 1;
  keyLight.shadow.camera.far = 25;
  keyLight.shadow.camera.left = -9;
  keyLight.shadow.camera.right = 9;
  keyLight.shadow.camera.top = 7;
  keyLight.shadow.camera.bottom = -6;
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xbae6fd, 0.65);
  rimLight.position.set(-6, 5, -5);
  scene.add(rimLight);

  // Lab Bench & Wall
  const benchTopY = 0;
  const benchMat = new THREE.MeshStandardMaterial({
    map: createProceduralWoodTexture(options?.benchColor === 'slate' || isDarkTheme()),
    roughness: options?.benchColor === 'slate' ? 0.52 : 0.65,
    metalness: options?.benchColor === 'slate' ? 0.08 : 0.02,
  });
  const benchGeo = new THREE.BoxGeometry(17, 0.35, 8.0);
  const benchMesh = new THREE.Mesh(benchGeo, benchMat);
  benchMesh.position.set(0, -0.175, 0);
  benchMesh.receiveShadow = true;
  scene.add(benchMesh);

  const trimMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.2 });
  const trim = new THREE.Mesh(new THREE.BoxGeometry(17, 0.36, 0.08), trimMat);
  trim.position.set(0, -0.175, 4.01);
  scene.add(trim);

  const wallMat = new THREE.MeshStandardMaterial({
    map: createProceduralTileTexture(isDarkTheme()),
    roughness: 0.85,
    metalness: 0.0,
  });
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(26, 10), wallMat);
  wall.position.set(0, 4.8, -3.95);
  wall.receiveShadow = true;
  scene.add(wall);

  const syncTheme = () => {
    const dark = isDarkTheme();
    const bgHex = dark ? 0x0b1220 : 0xdbe4ee;
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.Fog(bgHex, 15, 30);
    hemiLight.intensity = dark ? 0.72 : 1.05;
    keyLight.intensity = dark ? 1.35 : 1.6;
    if (options?.benchColor !== 'slate') {
      benchMat.map?.dispose();
      benchMat.map = createProceduralWoodTexture(dark);
      benchMat.needsUpdate = true;
    }
    wallMat.map?.dispose();
    wallMat.map = createProceduralTileTexture(dark);
    wallMat.needsUpdate = true;
  };
  syncTheme();

  // Game-style floating 3D objective arrow / beacon
  const beaconGroup = new THREE.Group();
  const coneMat = new THREE.MeshStandardMaterial({
    color: 0x14b8a6,
    emissive: 0x0d9488,
    emissiveIntensity: 0.75,
    roughness: 0.25,
  });
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.32, 4), coneMat);
  cone.rotation.x = Math.PI;
  beaconGroup.add(cone);

  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x2dd4bf,
    transparent: true,
    opacity: 0.75,
    side: THREE.DoubleSide,
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.31, 32), ringMat);
  ring.rotation.x = -Math.PI / 2;
  beaconGroup.add(ring);
  beaconGroup.visible = false;
  scene.add(beaconGroup);

  let beaconTarget: THREE.Object3D | THREE.Vector3 | null = null;
  let beaconRequested = false;
  const beaconBox = new THREE.Box3();
  const beaconCenter = new THREE.Vector3();

  const setBeaconTarget = (obj: THREE.Object3D | THREE.Vector3 | null, color = 0x14b8a6) => {
    beaconTarget = obj;
    beaconRequested = obj !== null;
    beaconGroup.visible = beaconRequested && !activeDrag;
    coneMat.color.setHex(color);
    coneMat.emissive.setHex(color);
    ringMat.color.setHex(color);
  };

  // Interactive & Draggable registries
  const interactiveMap = new Map<THREE.Object3D, { id: string; label?: string }>();
  const draggableMap = new Map<string, { obj: THREE.Object3D; cfg: DraggableConfig }>();
  interface InternalZone {
    handle: SnapZoneHandle;
    ring: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
    enabled: boolean;
    baseColor: number;
  }
  const snapZones: InternalZone[] = [];

  const registerInteractive = (obj: THREE.Object3D, id: string, label?: string) => {
    obj.userData['labId'] = id;
    if (label) obj.userData['labLabel'] = label;
    interactiveMap.set(obj, { id, label });
    obj.traverse((child) => {
      if (!child.userData['labId']) child.userData['labId'] = id;
      if (label && !child.userData['labLabel']) child.userData['labLabel'] = label;
    });
  };

  const registerDraggable = (obj: THREE.Object3D, cfg: DraggableConfig) => {
    const label = cfg.label ?? `Drag: ${cfg.id}`;
    obj.userData['dragId'] = cfg.id;
    obj.userData['labLabel'] = label;
    draggableMap.set(cfg.id, { obj, cfg });
    interactiveMap.set(obj, { id: cfg.id, label });
    obj.traverse((child) => {
      child.userData['dragId'] = cfg.id;
      child.userData['labId'] = cfg.id;
      child.userData['labLabel'] = label;
    });
  };

  const addSnapZone = (cfg: SnapZoneConfig): SnapZoneHandle => {
    const baseColor = cfg.color ?? 0x2dd4bf;
    const mat = new THREE.MeshBasicMaterial({
      color: baseColor,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ringMesh = new THREE.Mesh(
      new THREE.RingGeometry(Math.max(0.1, cfg.radius * 0.62), cfg.radius * 0.9, 32),
      mat
    );
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.position.copy(cfg.pos);
    ringMesh.position.y = Math.max(0.02, cfg.pos.y);
    ringMesh.visible = false;
    scene.add(ringMesh);

    const handle: SnapZoneHandle = {
      id: cfg.id,
      pos: cfg.pos.clone(),
      radius: cfg.radius,
      accepts: cfg.accepts,
      label: cfg.label,
      setPosition: (p) => {
        handle.pos.copy(p);
        ringMesh.position.copy(p);
        ringMesh.position.y = Math.max(0.02, p.y);
      },
      setEnabled: (en) => {
        entry.enabled = en;
        if (!en) ringMesh.visible = false;
      },
    };
    const entry: InternalZone = { handle, ring: ringMesh, mat, enabled: true, baseColor };
    snapZones.push(entry);
    return handle;
  };

  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const dragHitPt = new THREE.Vector3();
  const dragOffset = new THREE.Vector3();
  const dragStartPos = new THREE.Vector3();

  const tickCbs: Array<(dt: number, elapsed: number) => void> = [];
  const interactCbs: Array<(id: string, hit: THREE.Intersection) => void> = [];
  const hoverListeners: Array<(id: string | null, label: string | null) => void> = [];

  const updatePointerNdc = (ev: PointerEvent) => {
    const bounds = renderer.domElement.getBoundingClientRect();
    pointerNdc.x = ((ev.clientX - bounds.left) / bounds.width) * 2 - 1;
    pointerNdc.y = -((ev.clientY - bounds.top) / bounds.height) * 2 + 1;
  };

  const getPointerHit = (ev: PointerEvent): THREE.Intersection | null => {
    updatePointerNdc(ev);
    raycaster.setFromCamera(pointerNdc, camera);
    const targets = [...interactiveMap.keys()];
    if (targets.length === 0) return null;
    const hits = raycaster.intersectObjects(targets, true);
    return hits[0] ?? null;
  };

  const findNearestZone = (dragId: string, pos: THREE.Vector3): InternalZone | null => {
    let best: InternalZone | null = null;
    let bestDist = Infinity;
    for (const z of snapZones) {
      if (!z.enabled || !z.handle.accepts.includes(dragId)) continue;
      const dist = Math.hypot(pos.x - z.handle.pos.x, pos.z - z.handle.pos.z);
      if (dist <= z.handle.radius && dist < bestDist) {
        best = z;
        bestDist = dist;
      }
    }
    return best;
  };

  let activeDrag: { obj: THREE.Object3D; cfg: DraggableConfig } | null = null;
  let activeZone: InternalZone | null = null;
  let downX = 0;
  let downY = 0;
  let downTime = 0;
  let lastHoveredId: string | null = null;
  let didDragMove = false;

  const onPointerDown = (ev: PointerEvent) => {
    if (ev.button !== 0) return;
    downX = ev.clientX;
    downY = ev.clientY;
    downTime = performance.now();
    didDragMove = false;

    const hit = getPointerHit(ev);
    if (!hit) return;
    const dragId = hit.object.userData['dragId'] as string | undefined;
    if (!dragId) return;
    const entry = draggableMap.get(dragId);
    if (!entry) return;
    if (entry.cfg.canDrag && !entry.cfg.canDrag()) return;

    activeDrag = entry;
    dragStartPos.copy(entry.obj.position);
    controls.enabled = false;
    tween = null;

    if (entry.cfg.verticalPlane) {
      const camDir = new THREE.Vector3();
      camera.getWorldDirection(camDir);
      camDir.y = 0;
      if (camDir.lengthSq() < 0.001) camDir.set(0, 0, 1);
      camDir.normalize().negate();
      dragPlane.setFromNormalAndCoplanarPoint(camDir, entry.obj.position);
    } else {
      const carryY = entry.cfg.carryY ?? Math.max(entry.obj.position.y + 0.35, 0.5);
      dragPlane.set(new THREE.Vector3(0, 1, 0), -carryY);
    }

    updatePointerNdc(ev);
    raycaster.setFromCamera(pointerNdc, camera);
    if (raycaster.ray.intersectPlane(dragPlane, dragHitPt)) {
      dragOffset.subVectors(entry.obj.position, dragHitPt);
      if (!entry.cfg.verticalPlane) dragOffset.y = 0;
    } else {
      dragOffset.set(0, 0, 0);
    }

    renderer.domElement.setPointerCapture(ev.pointerId);
    renderer.domElement.style.cursor = 'grabbing';
    entry.cfg.onDragStart?.(dragStartPos.clone());
  };

  const onPointerMove = (ev: PointerEvent) => {
    if (activeDrag) {
      if (Math.hypot(ev.clientX - downX, ev.clientY - downY) > 5) {
        didDragMove = true;
      }
      updatePointerNdc(ev);
      raycaster.setFromCamera(pointerNdc, camera);
      if (raycaster.ray.intersectPlane(dragPlane, dragHitPt)) {
        const nextPos = dragHitPt.clone().add(dragOffset);
        if (!activeDrag.cfg.verticalPlane) {
          nextPos.y = activeDrag.cfg.carryY ?? Math.max(dragStartPos.y + 0.35, 0.5);
        }
        nextPos.x = THREE.MathUtils.clamp(nextPos.x, -6.5, 6.5);
        nextPos.z = THREE.MathUtils.clamp(nextPos.z, -2.5, 2.8);
        const constrained = activeDrag.cfg.constrain ? activeDrag.cfg.constrain(nextPos) : nextPos;

        // Auto-snap to zone during drag if close enough
        const snapZone = findNearestZone(activeDrag.cfg.id, constrained);
        if (snapZone) {
          const snapStrength = activeDrag.cfg.snapStrength ?? 0.85;
          if (snapStrength > 0) {
            constrained.lerp(snapZone.handle.pos, snapStrength);
          }
        }

        activeDrag.obj.position.copy(constrained);
        activeZone = snapZone;
        activeDrag.cfg.onDragMove?.(constrained.clone(), activeZone?.handle ?? null);

        if (activeZone?.handle.label) {
          for (const cb of hoverListeners) cb(activeZone.handle.id, `Release: ${activeZone.handle.label}`);
        } else if (activeDrag.cfg.label) {
          for (const cb of hoverListeners) cb(activeDrag.cfg.id, activeDrag.cfg.label);
        }
      }
      return;
    }

    const hit = getPointerHit(ev);
    const id = hit ? ((hit.object.userData['labId'] as string | undefined) ?? null) : null;
    const label = hit ? ((hit.object.userData['labLabel'] as string | undefined) ?? null) : null;
    if (id !== lastHoveredId) {
      lastHoveredId = id;
      renderer.domElement.style.cursor = hit?.object.userData['dragId']
        ? 'grab'
        : id
          ? 'pointer'
          : 'default';
      for (const cb of hoverListeners) cb(id, label);
    }
  };

  const endDrag = (ev: PointerEvent) => {
    const moved = Math.hypot(ev.clientX - downX, ev.clientY - downY);
    if (activeDrag) {
      const finished = activeDrag;
      const zone = activeZone;

      // For click-only draggables, always fire interact callback
      const isClickOnly = finished.cfg.clickOnly ?? false;
      const wasRealDrag = !isClickOnly && (didDragMove || performance.now() - downTime > 200);

      activeDrag = null;
      activeZone = null;
      controls.enabled = true;
      renderer.domElement.style.cursor = 'grab';
      try {
        renderer.domElement.releasePointerCapture(ev.pointerId);
      } catch {
        // Ignore if not captured
      }

      if (wasRealDrag) {
        const result = finished.cfg.onDrop?.(finished.obj.position.clone(), zone?.handle ?? null);
        if (result === false) {
          finished.obj.position.copy(dragStartPos);
        }
        return;
      } else {
        // Short tap on draggable (or click-only) — restore position
        finished.obj.position.copy(dragStartPos);

        // For click-only, fire the interact callback
        if (isClickOnly) {
          const hit = getPointerHit(ev);
          if (hit) {
            const id = hit.object.userData['labId'] as string | undefined;
            if (id) {
              for (const cb of interactCbs) cb(id, hit);
            }
          }
        }
      }
    }

    if (moved > 7) return;
    const hit = getPointerHit(ev);
    if (!hit) return;
    const id = hit.object.userData['labId'] as string | undefined;
    if (!id) return;
    for (const cb of interactCbs) cb(id, hit);
  };

  renderer.domElement.style.cursor = 'grab';
  renderer.domElement.style.touchAction = 'none';
  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  renderer.domElement.addEventListener('pointermove', onPointerMove);
  renderer.domElement.addEventListener('pointerup', endDrag);
  renderer.domElement.addEventListener('pointercancel', endDrag);

  // Smooth camera transition tweening
  let tween: {
    startPos: THREE.Vector3;
    endPos: THREE.Vector3;
    startTarget: THREE.Vector3;
    endTarget: THREE.Vector3;
    elapsed: number;
    duration: number;
  } | null = null;

  const focusCamera = (preset: CameraPreset, durationSec = 0.65) => {
    tween = {
      startPos: camera.position.clone(),
      endPos: new THREE.Vector3(...preset.pos),
      startTarget: controls.target.clone(),
      endTarget: new THREE.Vector3(...preset.target),
      elapsed: 0,
      duration: durationSec,
    };
  };

  controls.addEventListener('start', () => {
    tween = null;
  });

  const resizeObserver = new ResizeObserver(() => {
    const r = container.getBoundingClientRect();
    const w = Math.max(100, Math.floor(r.width));
    const h = Math.max(100, Math.floor(r.height));
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  });
  resizeObserver.observe(container);

  const themeObserver = new MutationObserver(() => syncTheme());
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });

  let rafId = 0;
  let lastTime = performance.now();
  let totalElapsed = 0;
  let disposed = false;

  const animate = (now: number) => {
    if (disposed) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    totalElapsed += dt;

    if (tween) {
      tween.elapsed += dt;
      const t = Math.min(1, tween.elapsed / tween.duration);
      const ease = 1 - Math.pow(1 - t, 3);
      camera.position.lerpVectors(tween.startPos, tween.endPos, ease);
      controls.target.lerpVectors(tween.startTarget, tween.endTarget, ease);
      if (t >= 1) tween = null;
    }

    // Pulse beacon above target
    if (beaconTarget && beaconRequested && !activeDrag) {
      beaconGroup.visible = true;
      if (beaconTarget instanceof THREE.Vector3) {
        beaconCenter.copy(beaconTarget);
      } else {
        beaconBox.setFromObject(beaconTarget);
        beaconBox.getCenter(beaconCenter);
        beaconCenter.y = beaconBox.max.y + 0.34;
      }
      const bob = Math.sin(totalElapsed * 4.2) * 0.08;
      cone.position.set(beaconCenter.x, beaconCenter.y + bob, beaconCenter.z);
      cone.rotation.y = totalElapsed * 2.2;
      ring.position.set(beaconCenter.x, benchTopY + 0.015, beaconCenter.z);
      const scalePulse = 0.88 + Math.sin(totalElapsed * 4.2) * 0.16;
      ring.scale.set(scalePulse, scalePulse, 1);
    } else {
      beaconGroup.visible = false;
    }

    // Highlight valid snap zones while dragging an item!
    for (const z of snapZones) {
      const show = Boolean(
        activeDrag && z.enabled && z.handle.accepts.includes(activeDrag.cfg.id)
      );
      z.ring.visible = show;
      if (show) {
        const isHit = activeZone === z;
        z.mat.color.setHex(isHit ? 0x22c55e : z.baseColor);
        z.mat.opacity = isHit ? 0.92 : 0.45 + Math.sin(totalElapsed * 6) * 0.2;
        const s = isHit ? 1.12 : 0.94 + Math.sin(totalElapsed * 6) * 0.06;
        z.ring.scale.set(s, s, 1);
      }
    }

    for (const cb of tickCbs) cb(dt, totalElapsed);
    controls.update();
    renderer.render(scene, camera);
    rafId = requestAnimationFrame(animate);
  };
  rafId = requestAnimationFrame(animate);

  let groundCameraActive = false;
  let groundPreset: GroundCameraPreset | null = null;

  const setGroundCamera = (preset: GroundCameraPreset, durationSec = 0.65) => {
    groundPreset = preset;
    groundCameraActive = true;
    controls.enableRotate = false;
    controls.enablePan = false;
    controls.enabled = false;
    camera.fov = preset.fieldOfView ?? 48;
    camera.updateProjectionMatrix();
    if (tween) {
      tween.startPos.copy(camera.position);
      tween.startTarget.copy(controls.target);
      tween.endPos.set(preset.benchPos[0], preset.eyeHeight, preset.benchPos[2]);
      tween.endTarget.set(preset.benchPos[0], preset.benchPos[1] + 0.5, preset.benchPos[2]);
      tween.elapsed = 0;
      tween.duration = durationSec;
    } else {
      tween = {
        startPos: camera.position.clone(),
        endPos: new THREE.Vector3(preset.benchPos[0], preset.eyeHeight, preset.benchPos[2]),
        startTarget: new THREE.Vector3(preset.benchPos[0], preset.benchPos[1], preset.benchPos[2]),
        endTarget: new THREE.Vector3(preset.benchPos[0], preset.benchPos[1] + 0.5, preset.benchPos[2]),
        elapsed: 0,
        duration: durationSec,
      };
    }
  };

  const applyGroundMovement = (deltaX: number, deltaZ: number) => {
    if (!groundCameraActive || !groundPreset || !tween) return;
    const { benchPos, eyeHeight } = groundPreset;
    const newPos = new THREE.Vector3(
      benchPos[0] + deltaX,
      eyeHeight,
      benchPos[2] + deltaZ
    );
    const newTarget = new THREE.Vector3(
      Math.max(-5, Math.min(5, newPos.x)),
      benchPos[1] + 0.5,
      newPos.z
    );
    tween.endPos.copy(newPos);
    tween.endTarget.copy(newTarget);
    controls.target.copy(newTarget);
  };

  document.addEventListener('keydown', (e) => {
    if (!groundCameraActive || activeDrag) return;
    const speed = 0.15;
    const move = new THREE.Vector3();
    if (e.key === 'a' || e.key === 'ArrowLeft') move.x -= speed;
    if (e.key === 'd' || e.key === 'ArrowRight') move.x += speed;
    if (e.key === 'w' || e.key === 'ArrowUp') move.z -= speed;
    if (e.key === 's' || e.key === 'ArrowDown') move.z += speed;
    if (move.lengthSq() > 0) {
      e.preventDefault();
      applyGroundMovement(move.x * 0.5, move.z * 0.5);
    }
  });

  return {
    scene,
    camera,
    renderer,
    controls,
    benchTopY,
    registerInteractive,
    registerDraggable,
    addSnapZone,
    setBeaconTarget,
    focusCamera,
    setGroundCamera,
    isDraggingAny: () => activeDrag !== null,
    isGroundCameraActive: () => groundCameraActive,
    onTick: (cb) => tickCbs.push(cb),
    onInteract: (cb) => interactCbs.push(cb),
    onHover: (cb) => hoverListeners.push(cb),
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      themeObserver.disconnect();
      document.removeEventListener('keydown', () => {});
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', endDrag);
      renderer.domElement.removeEventListener('pointercancel', endDrag);
      controls.dispose();
      benchMat.map?.dispose();
      wallMat.map?.dispose();
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
