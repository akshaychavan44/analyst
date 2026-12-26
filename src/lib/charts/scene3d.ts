import {
  BufferGeometry,
  CircleGeometry,
  Color,
  DirectionalLight,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NeutralToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Raycaster,
  Scene,
  ShadowMaterial,
  Shape,
  Spherical,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { niceTicks, share, type Bar3D, type Model3D } from "./model3d";

/**
 * Draws a Model3D into a host element. This file (and Three.js) is only downloaded when someone
 * presses "3D". It draws a frame only when something changes, so an idle chart uses no battery.
 */

export type View3D = "angle" | "front" | "top";

export interface Scene3D {
  setView(view: View3D): void;
  zoom(factor: number): void;
  /** Fades every row except this one. null shows all rows. */
  focusRow(z: number | null): void;
  /** Full-screen mode: the wheel zooms straight away and a finger can drag in any direction. */
  setExpanded(on: boolean): void;
  /** Moves the highlighted bar with the keyboard. */
  step(dx: number, dz: number): void;
  clearSelection(): void;
  dispose(): void;
}

const VIEWS: Record<View3D, [polar: number, azimuth: number]> = {
  angle: [1.08, 0.62],
  front: [1.5, 0],
  top: [0.02, 0],
};
/** Seen from fairly high up, so tilt changes the look of the slices as little as possible. */
const RING_VIEW: [polar: number, azimuth: number] = [0.72, 0];
const RADIUS = 2.6;
const HOLE = 1.4;
const GRID = "#dddcd6";
const ZERO_LINE = "#a5a49e";
const FLOOR = "#f7f7f4";

const full = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
const compactExact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 2 });
const formatShort = (v: number) => (v !== 0 && Math.abs(v) < 1 ? String(Number(v.toPrecision(2))) : compact.format(v));
/** Scale steps like 1.25M keep both decimals, so the scale is never rounded to a wrong number. */
const formatTick = (v: number) => (v !== 0 && Math.abs(v) < 1 ? String(Number(v.toPrecision(3))) : compactExact.format(v));

type Look = "normal" | "active" | "soft" | "ghost";

/** One slice of a ring, lying flat, between two angles (anticlockwise, in radians). */
function sliceGeometry(from: number, to: number, thickness: number): BufferGeometry {
  const angle = to - from;
  const whole = angle > Math.PI * 2 - 0.001;
  const gap = whole ? 0 : Math.min(0.03, angle * HOLE * 0.15);
  const bevel = Math.min(0.045, angle * HOLE * 0.15);
  const shape = new Shape();
  shape.absarc(0, 0, RADIUS, from + gap / RADIUS, to - gap / RADIUS, false);
  shape.absarc(0, 0, HOLE, to - gap / HOLE, from + gap / HOLE, true);
  const solid = new ExtrudeGeometry(shape, {
    depth: thickness - bevel * 2,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 3,
    curveSegments: Math.ceil(angle / 0.05) + 2,
  });
  solid.translate(0, 0, bevel);
  solid.rotateX(-Math.PI / 2);
  const smooth = toCreasedNormals(solid, 0.6);
  solid.dispose();
  return smooth;
}

interface AxisLabel {
  el: HTMLElement;
  w: number;
  h: number;
}

export function createScene3D(host: HTMLElement, model: Model3D, onLost: () => void): Scene3D {
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const canvas = renderer.domElement;
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;cursor:grab";
  const overlay = document.createElement("div");
  overlay.className = "absolute inset-0 overflow-hidden pointer-events-none select-none";
  host.append(canvas, overlay);

  // ---- Sizes -------------------------------------------------------------
  const nx = model.xLabels.length;
  const nz = model.zLabels.length;
  const total = model.total;
  const round = total !== null;
  const width = round ? RADIUS * 2 : Math.min(Math.max(nx, 3.4), 13);
  const cellX = width / nx;
  const cellZ = round ? width / nz : nz === 1 ? Math.min(cellX, 1.2) : Math.min(1, 9 / nz);
  const depth = cellZ * nz;
  // Taller bars on a phone, where the frame is narrow and there is height to spare.
  const narrow = host.clientWidth < host.clientHeight * 1.2;
  const height = round ? 0.8 : Math.min(Math.max(Math.max(width, depth) * (narrow ? 0.75 : 0.5), 2.6), narrow ? 7 : 5);
  const barW = Math.min(cellX * 0.66, 0.9);
  const barD = Math.min(cellZ * 0.66, 0.9);
  const scale = niceTicks(model.bars.map((b) => b.value));
  const lo = scale[0];
  const hi = scale[scale.length - 1];
  const ticks = round ? [] : scale; // every slice is equally thick, so a ring has no height scale
  const yOf = (v: number) => ((v - lo) / (hi - lo)) * height;
  const xOf = (i: number) => (i + 0.5) * cellX - width / 2;
  const zOf = (i: number) => (i + 0.5) * cellZ - depth / 2; // the first row is at the back

  // ---- Light, floor and grid ---------------------------------------------
  const scene = new Scene();
  const pmrem = new PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const env = pmrem.fromScene(room, 0.04);
  room.dispose();
  pmrem.dispose();
  scene.environment = env.texture;
  scene.environmentIntensity = 0.55;

  const reach = Math.hypot(width, depth, height) / 2 + 0.5;
  const sun = new DirectionalLight("#ffffff", 2.1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.1, far: reach * 5 });
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 4;
  scene.add(sun);
  /** The light turns with the viewer, so the side you look at is never in the dark. */
  let sunAngle = NaN;
  let sunBelow = false;
  function aimSun(azimuth: number, below: boolean) {
    if (Math.abs(azimuth - sunAngle) < 0.005 && below === sunBelow) return;
    sunAngle = azimuth;
    sunBelow = below;
    sun.position.setFromSpherical(new Spherical(reach * 2.5, below ? Math.PI - 0.65 : 0.65, azimuth - 0.95));
    renderer.shadowMap.needsUpdate = true;
  }

  const pad = 0.12;
  const floorShape = (round ? new CircleGeometry(RADIUS * 1.12, 96) : new PlaneGeometry(width + pad * 2, depth + pad * 2)).rotateX(
    -Math.PI / 2,
  );
  const floor = new Mesh(floorShape, new MeshBasicMaterial({ color: FLOOR, toneMapped: false }));
  floor.position.y = -0.012;
  const shade = new Mesh(floorShape, new ShadowMaterial({ opacity: 0.16 }));
  shade.position.y = -0.008;
  shade.receiveShadow = true;
  scene.add(floor, shade);

  const gridMaterial = new LineBasicMaterial({ color: GRID, toneMapped: false });
  const zeroMaterial = new LineBasicMaterial({ color: ZERO_LINE, toneMapped: false });
  const lines = (points: number[], material: LineBasicMaterial) => {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(points, 3));
    return new LineSegments(g, material);
  };
  const halfW = width / 2 + pad;
  const halfD = depth / 2 + pad;
  // Two walls that always move to the far side, so they never cover the bars.
  const backWall = new Group();
  const sideWall = new Group();
  for (const t of ticks) {
    const y = yOf(t);
    const material = t === 0 ? zeroMaterial : gridMaterial;
    backWall.add(lines([-halfW, y, 0, halfW, y, 0], material));
    sideWall.add(lines([0, y, -halfD, 0, y, halfD], material));
  }
  scene.add(backWall, sideWall);

  // ---- Bars --------------------------------------------------------------
  const looks = new Map<string, Record<Look, MeshStandardMaterial>>();
  for (const color of new Set(model.bars.map((b) => b.color))) {
    const make = (mix: number, extra = {}) =>
      new MeshStandardMaterial({ color: new Color(color).lerp(new Color("#ffffff"), mix), roughness: 0.38, metalness: 0, ...extra });
    looks.set(color, {
      normal: make(0),
      active: make(0.12, { emissive: new Color(color), emissiveIntensity: 0.35 }),
      soft: make(0.5),
      ghost: make(0.3, { transparent: true, opacity: 0.09, depthWrite: false }),
    });
  }
  let turned = 0;
  const bars = model.bars.map((bar) => {
    if (total !== null) {
      // Clockwise from 12 o'clock.
      const to = Math.PI / 2 - turned;
      turned += (bar.value / total) * Math.PI * 2;
      const from = Math.PI / 2 - turned;
      const mesh = new Mesh(sliceGeometry(from, to, height), looks.get(bar.color)!.normal);
      mesh.castShadow = mesh.receiveShadow = true;
      scene.add(mesh);
      const middle = (from + to) / 2;
      return { bar, mesh, out: new Vector3(Math.cos(middle), 0, -Math.sin(middle)) };
    }
    const h = Math.max(Math.abs(yOf(bar.value) - yOf(0)), 0.02);
    const geometry = new RoundedBoxGeometry(barW, h, barD, 3, Math.min(barW, barD, h * 2) * 0.09);
    geometry.translate(0, (bar.value < 0 ? -h : h) / 2, 0);
    const mesh = new Mesh(geometry, looks.get(bar.color)!.normal);
    mesh.position.set(xOf(bar.x), yOf(0), zOf(bar.z));
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
    return { bar, mesh, out: new Vector3() };
  });
  /** The point the hover box and the number belong to: the top of a bar or the middle of a slice's face. */
  const tipOf = (i: number, value = bars[i].bar.value) => {
    const { bar, mesh, out } = bars[i];
    if (!round) return new Vector3(xOf(bar.x), yOf(value), zOf(bar.z));
    return out.clone().multiplyScalar((RADIUS + HOLE) / 2).add(mesh.position).setY(height);
  };
  const indexAt = new Map(model.bars.map((b, i) => [`${b.x}:${b.z}`, i]));

  // ---- Text --------------------------------------------------------------
  const clip = (text: string) => (text.length > 18 ? `${text.slice(0, 17)}…` : text);
  const makeLabel = (text: string, className: string): AxisLabel => {
    const el = document.createElement("span");
    el.className = `absolute left-0 top-0 ${className.includes("whitespace-") ? "" : "whitespace-nowrap"} ${className}`;
    el.textContent = text;
    overlay.append(el);
    return { el, w: el.offsetWidth, h: el.offsetHeight };
  };
  const axisText = "text-[11px] leading-4 text-zinc-600";
  const xAxis = round ? [] : model.xLabels.map((t) => makeLabel(clip(t), axisText));
  const zAxis = nz > 1 && !round ? model.zLabels.map((t) => makeLabel(clip(t), axisText)) : [];
  const yAxis = ticks.map((t) => makeLabel(formatTick(t), `${axisText} tabular-nums`));
  // With only a few bars, write the number on each one, so nobody has to judge height in perspective.
  const onBar =
    bars.length <= 12 && !round ? bars.map(({ bar }) => makeLabel(formatShort(bar.value), "text-xs font-semibold text-zinc-900")) : [];

  // A ring names every slice with its exact share, biggest first so the big ones win any tight spot.
  const slices = total === null ? [] : bars
    .map(({ bar }, i) => ({ i, l: makeLabel(`${clip(model.zLabels[bar.z])}\n${share(bar.value, total)}`, "whitespace-pre text-center text-xs font-semibold text-zinc-900") }))
    .sort((a, b) => bars[b.i].bar.value - bars[a.i].bar.value);
  const middle = total === null ? null : makeLabel(formatShort(total), "text-lg font-semibold text-zinc-900");

  const tip = document.createElement("div");
  tip.className =
    "absolute left-0 top-0 z-10 max-w-60 rounded-xl bg-white px-3 py-2 text-xs text-zinc-600 shadow-[0_12px_32px_-8px_rgba(17,17,16,0.35)] ring-1 ring-black/5";
  tip.setAttribute("role", "status");
  tip.hidden = true;
  overlay.append(tip);

  // ---- Camera ------------------------------------------------------------
  const camera = new PerspectiveCamera(20, 1, 0.1, 400);
  const target = new Vector3(0, height * 0.42, 0);
  const controls = new OrbitControls(camera, canvas);
  controls.target.copy(target);
  controls.enablePan = false;
  controls.enableDamping = !calm;
  controls.dampingFactor = 0.09;
  controls.rotateSpeed = 0.8;
  controls.minPolarAngle = 0.02;
  controls.maxPolarAngle = Math.PI - 0.02; // all the way round, underneath too
  controls.enableZoom = false;

  let size = { w: 1, h: 1 };
  const at = (polar: number, azimuth: number, distance: number) =>
    new Vector3().setFromSpherical(new Spherical(distance, polar, azimuth)).add(target);

  /** Where the chart's box lands on screen, from -1 to 1 each way. */
  function screenBox(cam: PerspectiveCamera) {
    const box = { left: Infinity, right: -Infinity, bottom: Infinity, top: -Infinity };
    for (const x of [-halfW, halfW])
      for (const y of [0, height])
        for (const z of [-halfD, halfD]) {
          const p = new Vector3(x, y, z).project(cam);
          box.left = Math.min(box.left, p.x);
          box.right = Math.max(box.right, p.x);
          box.bottom = Math.min(box.bottom, p.y);
          box.top = Math.max(box.top, p.y);
        }
    return box;
  }

  /** Slides the picture so the chart sits in the middle of the frame from every angle. */
  function centre() {
    camera.clearViewOffset();
    camera.updateMatrixWorld();
    const b = screenBox(camera);
    camera.setViewOffset(size.w, size.h, ((b.left + b.right) / 4) * size.w, (-(b.top + b.bottom) / 4) * size.h, size.w, size.h);
  }

  /** The nearest distance at which the whole chart, plus room for its labels, is inside the frame. */
  function fitDistance(polar: number, azimuth: number): number {
    const probe = camera.clone();
    probe.clearViewOffset();
    const roomX = Math.max(1 - (2 * (round ? Math.min(90, size.w * 0.2) : Math.min(56, size.w * 0.14))) / size.w, 0.3);
    const roomY = Math.max(1 - (2 * 40) / size.h, 0.3);
    let near = 1;
    let far = 200;
    for (let i = 0; i < 22; i++) {
      const mid = (near + far) / 2;
      probe.position.copy(at(polar, azimuth, mid));
      probe.lookAt(target);
      probe.updateMatrixWorld();
      const b = screenBox(probe);
      const fits = mid > reach && (b.right - b.left) / 2 <= roomX && (b.top - b.bottom) / 2 <= roomY;
      if (fits) far = mid;
      else near = mid;
    }
    return far;
  }

  const current = () => new Spherical().setFromVector3(camera.position.clone().sub(target));
  let flight: { from: Spherical; to: Spherical; start: number; ms: number } | null = null;
  function flyTo(polar: number, azimuth: number, distance: number, ms = 650) {
    const from = current();
    // Turn the short way round.
    const turn = Math.atan2(Math.sin(azimuth - from.theta), Math.cos(azimuth - from.theta));
    const to = new Spherical(distance, polar, from.theta + turn);
    flight = { from, to, start: performance.now(), ms: calm ? 0 : ms };
    invalidate();
  }

  // ---- Drawing -----------------------------------------------------------
  let frame = 0;
  let disposed = false;
  let growStart: number | null = calm ? null : performance.now();
  let selected: number | null = null;
  let focused: number | null = null;

  function invalidate() {
    if (!frame && !disposed) frame = requestAnimationFrame(tick);
  }

  function tick(now: number) {
    frame = 0;
    let moving = false;
    if (growStart !== null) {
      let done = true;
      for (const { bar, mesh } of bars) {
        const delay = ((bar.x / nx + bar.z / nz) / 2) * 450;
        const t = Math.min(Math.max((now - growStart - delay) / 650, 0), 1);
        mesh.scale.y = Math.max(1 - (1 - t) ** 3, 0.001);
        if (t < 1) done = false;
      }
      renderer.shadowMap.needsUpdate = true;
      if (done) growStart = null;
      else moving = true;
    }
    if (flight) {
      const t = flight.ms ? Math.min(Math.max((now - flight.start) / flight.ms, 0), 1) : 1;
      const e = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
      const { from, to } = flight;
      const mix = (a: number, b: number) => a + (b - a) * e;
      camera.position.copy(at(mix(from.phi, to.phi), mix(from.theta, to.theta), mix(from.radius, to.radius)));
      if (t === 1) flight = null;
      else moving = true;
    }
    if (round) {
      // The highlighted slice slides out of the ring.
      bars.forEach(({ mesh, out }, i) => {
        const goal = out.clone().multiplyScalar(i === selected ? 0.22 : 0);
        if (mesh.position.distanceTo(goal) < 0.004 || calm) {
          if (!mesh.position.equals(goal)) renderer.shadowMap.needsUpdate = true;
          mesh.position.copy(goal);
          return;
        }
        mesh.position.lerp(goal, 0.25);
        renderer.shadowMap.needsUpdate = true;
        moving = true;
      });
    }
    if (controls.update()) moving = true;
    backWall.position.z = camera.position.z >= 0 ? -halfD : halfD;
    sideWall.position.x = camera.position.x >= 0 ? -halfW : halfW;
    // From straight above or below the height lines mean nothing.
    backWall.visible = sideWall.visible = !endOn();
    aimSun(controls.getAzimuthalAngle(), controls.getPolarAngle() > Math.PI / 2);
    centre();
    renderer.render(scene, camera);
    placeText();
    if (moving) invalidate();
  }

  const endOn = () => Math.sin(controls.getPolarAngle()) < 0.25;

  const toScreen = (x: number, y: number, z: number) => {
    const p = new Vector3(x, y, z).project(camera);
    return { x: ((p.x + 1) / 2) * size.w, y: ((1 - p.y) / 2) * size.h };
  };

  function placeText() {
    const taken: [number, number, number, number][] = [];
    /** Shows a label centred at a point, unless it would cover one that is already there. */
    const put = (l: AxisLabel, cx: number, cy: number) => {
      const box: [number, number, number, number] = [cx - l.w / 2, cy - l.h / 2, cx + l.w / 2, cy + l.h / 2];
      const inside = box[0] >= 0 && box[1] >= 0 && box[2] <= size.w && box[3] <= size.h;
      const free = inside && taken.every((b) => box[2] + 4 < b[0] || box[0] - 4 > b[2] || box[3] < b[1] || box[1] > b[3]);
      l.el.style.visibility = free ? "visible" : "hidden";
      if (free) {
        taken.push(box);
        l.el.style.transform = `translate(${Math.round(box[0])}px, ${Math.round(box[1])}px)`;
      }
    };
    /** Labels just outside the chart, in the direction the edge faces on screen. Skips evenly (every 2nd, 3rd…) if tight. */
    const putAxis = (labels: AxisLabel[], show: boolean, edge: (i: number) => Vector3, out: Vector3) => {
      const spots = labels.map((l, i) => {
        const e = edge(i);
        const a = toScreen(e.x, e.y, e.z);
        const b = toScreen(e.x + out.x, e.y + out.y, e.z + out.z);
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const dx = (b.x - a.x) / len;
        const dy = (b.y - a.y) / len;
        const gap = 7 + (Math.abs(dx) * l.w) / 2 + (Math.abs(dy) * l.h) / 2;
        return { x: a.x + dx * gap, y: a.y + dy * gap };
      });
      const clash = (i: number, j: number) =>
        Math.abs(spots[i].x - spots[j].x) < (labels[i].w + labels[j].w) / 2 + 4 &&
        Math.abs(spots[i].y - spots[j].y) < (labels[i].h + labels[j].h) / 2;
      let every = 1;
      while (every < labels.length && labels.some((_, i) => i % every === 0 && i + every < labels.length && clash(i, i + every))) every++;
      labels.forEach((l, i) => {
        if (show && i % every === 0) put(l, spots[i].x, spots[i].y);
        else l.el.style.visibility = "hidden";
      });
    };

    const nearX = camera.position.x >= 0 ? 1 : -1;
    const nearZ = camera.position.z >= 0 ? 1 : -1;
    const above = endOn();
    // Looking straight along an axis its labels would pile up on the bars, so they step aside.
    const turn = Math.abs(Math.sin(controls.getAzimuthalAngle()));
    const showX = above || turn < 0.985;
    const showZ = above || turn > 0.17;

    if (growStart === null) {
      onBar.forEach((l, i) => {
        const { bar } = bars[i];
        if (focused !== null && bar.z !== focused) return void (l.el.style.visibility = "hidden");
        const down = bar.value < 0;
        if (above) {
          const p = toScreen(xOf(bar.x), yOf(bar.value), zOf(bar.z));
          return put(l, p.x, p.y);
        }
        // Clear of all four corners of the bar's end, so the text never sits on the bar itself.
        const ends = [-1, 1].flatMap((sx) =>
          [-1, 1].map((sz) => toScreen(xOf(bar.x) + (sx * barW) / 2, yOf(bar.value), zOf(bar.z) + (sz * barD) / 2)),
        );
        const x = ends.reduce((sum, p) => sum + p.x, 0) / 4;
        const ys = ends.map((p) => p.y);
        put(l, x, down ? Math.max(...ys) + 9 : Math.min(...ys) - 9);
      });
    } else onBar.forEach((l) => (l.el.style.visibility = "hidden"));

    if (middle) {
      const p = toScreen(0, height / 2, 0);
      if (growStart === null && controls.getPolarAngle() < 0.95) put(middle, p.x, p.y);
      else middle.el.style.visibility = "hidden";
    }
    // Side-on, names would land on the ring itself; the list below the chart still has every share.
    const sideOn = Math.abs(Math.cos(controls.getPolarAngle())) < 0.35;
    const hub = toScreen(0, height / 2, 0);
    for (const { i, l } of slices) {
      const { bar, mesh, out } = bars[i];
      if (growStart !== null || sideOn || (focused !== null && bar.z !== focused)) {
        l.el.style.visibility = "hidden";
        continue;
      }
      const e = out.clone().multiplyScalar(RADIUS).add(mesh.position);
      const p = toScreen(e.x, height / 2, e.z);
      const len = Math.hypot(p.x - hub.x, p.y - hub.y) || 1;
      const dx = (p.x - hub.x) / len;
      const dy = (p.y - hub.y) / len;
      // The ring's thickness shows below its near edge and above its far edge, so step past it.
      const edge = Math.abs(toScreen(e.x, height, e.z).y - toScreen(e.x, 0, e.z).y) / 2;
      put(l, p.x + dx * (14 + l.w / 2), p.y + dy * (10 + l.h / 2) + Math.sign(dy) * Math.abs(dy) * edge);
    }

    putAxis(xAxis, showX, (i) => new Vector3(xOf(i), 0, nearZ * halfD), new Vector3(0, 0, nearZ * 0.2));
    putAxis(zAxis, showZ, (i) => new Vector3(nearX * halfW, 0, zOf(i)), new Vector3(nearX * 0.2, 0, 0));

    // The height scale stands on whichever far corner is on the left of the screen.
    const corners = [new Vector3(-nearX * halfW, 0, nearZ * halfD), new Vector3(nearX * halfW, 0, -nearZ * halfD)];
    const [p0, p1] = corners.map((c) => toScreen(c.x, c.y, c.z).x);
    const corner = p0 <= p1 ? corners[0] : corners[1];
    yAxis.forEach((l, i) => {
      if (above) return void (l.el.style.visibility = "hidden");
      const p = toScreen(corner.x, yOf(ticks[i]), corner.z);
      put(l, p.x - l.w / 2 - 8, p.y);
    });

    if (selected !== null) {
      const top = tipOf(selected, Math.max(bars[selected].bar.value, 0));
      const p = toScreen(top.x, top.y, top.z);
      const w = tip.offsetWidth;
      const h = tip.offsetHeight;
      const x = Math.min(Math.max(p.x - w / 2, 4), Math.max(size.w - w - 4, 4));
      const over = p.y - h - 12;
      const y = over >= 4 ? over : Math.min(p.y + 16, size.h - h - 4);
      tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    }
  }

  // ---- Highlighting ------------------------------------------------------
  function paint() {
    bars.forEach(({ bar, mesh }, i) => {
      const hidden = focused !== null && bar.z !== focused;
      const look: Look = hidden ? "ghost" : i === selected ? "active" : selected !== null ? "soft" : "normal";
      mesh.material = looks.get(bar.color)![look];
      mesh.castShadow = !hidden;
    });
    renderer.shadowMap.needsUpdate = true;
    invalidate();
  }

  function describe(bar: Bar3D) {
    const strong = document.createElement("div");
    strong.className = "text-sm font-semibold text-zinc-900 tabular-nums";
    strong.textContent = full.format(bar.value) + (total === null ? "" : ` (${share(bar.value, total)})`);
    const place = document.createElement("div");
    place.className = "flex items-center gap-1.5 break-words";
    const key = document.createElement("span");
    key.className = "h-0.5 w-3 shrink-0 rounded-full";
    key.style.background = bar.color;
    const words = document.createElement("span");
    words.className = "min-w-0";
    words.textContent = [model.xLabels[bar.x], nz > 1 ? model.zLabels[bar.z] : model.valueName].filter(Boolean).join(" · ");
    place.append(key, words);
    tip.replaceChildren(strong, place);
  }

  function select(i: number | null) {
    if (i === selected) return;
    selected = i;
    if (i !== null) describe(bars[i].bar);
    tip.hidden = i === null;
    paint();
  }

  const raycaster = new Raycaster();
  function barUnder(e: PointerEvent): number | null {
    const r = canvas.getBoundingClientRect();
    const point = new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
    raycaster.setFromCamera(point, camera);
    const meshes = bars.filter(({ bar }) => focused === null || bar.z === focused).map((b) => b.mesh);
    const hit = raycaster.intersectObjects(meshes, false)[0];
    return hit ? bars.findIndex((b) => b.mesh === hit.object) : null;
  }

  // ---- Mouse and touch ---------------------------------------------------
  let expanded = false;
  let down: { x: number; y: number } | null = null;
  const onDown = (e: PointerEvent) => {
    // Zoom by wheel only after a click, so scrolling the page never gets stuck on a chart.
    controls.enableZoom = true;
    down = { x: e.clientX, y: e.clientY };
    canvas.style.cursor = "grabbing";
  };
  const onMove = (e: PointerEvent) => {
    if (e.pointerType === "mouse" && !e.buttons) select(barUnder(e));
  };
  const onUp = (e: PointerEvent) => {
    canvas.style.cursor = "grab";
    const tapped = down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6;
    down = null;
    if (tapped) {
      const i = barUnder(e);
      select(e.pointerType !== "mouse" && i === selected ? null : i);
    }
  };
  const onCancel = () => {
    down = null;
    canvas.style.cursor = "grab";
  };
  const onLeave = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    controls.enableZoom = expanded;
    select(null);
  };
  const onContextLost = () => onLost();
  // Capture, so zoom is on before OrbitControls looks at the same press (needed for pinching).
  host.addEventListener("pointerdown", onDown, true);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onCancel);
  canvas.addEventListener("pointerleave", onLeave);
  canvas.addEventListener("webglcontextlost", onContextLost);
  let moved = false;
  controls.addEventListener("start", () => {
    flight = null;
    moved = true;
  });
  controls.addEventListener("change", invalidate);
  // A sideways swipe turns the chart; an up-down swipe still scrolls the page.
  canvas.style.touchAction = "pan-y";

  const resize = () => {
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (!w || !h || disposed) return;
    const before = current();
    const zoomBefore = moved ? before.radius / fitDistance(before.phi, before.theta) : 1;
    size = { w, h };
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const [polar, azimuth] = moved ? [before.phi, before.theta] : flight ? [flight.to.phi, flight.to.theta] : view;
    const fit = fitDistance(polar, azimuth);
    controls.minDistance = Math.max(fit * 0.3, reach * 1.1);
    controls.maxDistance = fit * 1.8;
    if (flight) flight.to.radius = fit;
    else camera.position.copy(at(polar, azimuth, fit * zoomBefore));
    invalidate();
  };
  const viewFor = (name: View3D) => (round && name === "angle" ? RING_VIEW : VIEWS[name]);
  let view = viewFor("angle");
  camera.position.copy(at(view[0], view[1], 20));
  resize();
  if (!calm) {
    // A short swing on opening shows that the chart can be turned.
    const fit = fitDistance(...view);
    camera.position.copy(at(view[0] + 0.18, view[1] - 0.55, fit * 1.12));
    flyTo(view[0], view[1], fit, 1100);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  renderer.shadowMap.needsUpdate = true;
  invalidate();

  return {
    setView(name) {
      view = viewFor(name);
      moved = false;
      flyTo(view[0], view[1], fitDistance(...view));
    },
    zoom(factor) {
      const c = flight?.to ?? current();
      moved = true;
      flyTo(c.phi, c.theta, Math.min(Math.max(c.radius * factor, controls.minDistance), controls.maxDistance), 250);
    },
    focusRow(z) {
      focused = z;
      if (selected !== null && z !== null && bars[selected].bar.z !== z) select(null);
      paint();
    },
    setExpanded(on) {
      expanded = on;
      controls.enableZoom = on;
      canvas.style.touchAction = on ? "none" : "pan-y";
    },
    step(dx, dz) {
      if (selected === null) return select(bars.findIndex(({ bar }) => focused === null || bar.z === focused));
      if (round) return select((selected + (dx || dz) + bars.length) % bars.length); // round and round
      let { x, z } = bars[selected].bar;
      // Skip over gaps where there is no data.
      for (x += dx, z += dz; x >= 0 && x < nx && z >= 0 && z < nz; x += dx, z += dz) {
        const i = indexAt.get(`${x}:${z}`);
        if (i !== undefined && (focused === null || z === focused)) return select(i);
      }
    },
    clearSelection: () => select(null),
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      host.removeEventListener("pointerdown", onDown, true);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      scene.traverse((o) => {
        if (o instanceof Mesh || o instanceof LineSegments) {
          o.geometry.dispose();
          for (const m of [o.material].flat()) m.dispose();
        }
      });
      for (const set of looks.values()) for (const m of Object.values(set)) m.dispose();
      sun.dispose();
      env.dispose();
      renderer.dispose();
      renderer.forceContextLoss(); // Browsers only allow a few 3D canvases at once.
      canvas.remove();
      overlay.remove();
    },
  };
}
