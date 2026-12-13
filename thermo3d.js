// Interactive 3D thermometer for Heat Receipts.
// Drag to spin it. Tap it to open the details. The ring marks the legal minimum.
import * as THREE from "./vendor/three.module.min.js";

const LO = 40, HI = 85;               // °F range shown on the glass
const TUBE_BOTTOM = -1.35, TUBE_TOP = 2.45;
const yFor = (f) => TUBE_BOTTOM + (Math.max(LO, Math.min(HI, f)) - LO) / (HI - LO) * (TUBE_TOP - TUBE_BOTTOM);
const COLORS = { bad: 0xd92d20, ok: 0x1e9a56, na: 0x9a9aa0 };

export function mount(el, { onTap } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  el.appendChild(renderer.domElement);
  renderer.domElement.style.cssText = "display:block;width:100%;height:100%;touch-action:pan-y;cursor:grab";

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  camera.position.set(0, 0.3, 12);
  camera.lookAt(0, 0.2, 0);

  scene.add(new THREE.HemisphereLight(0xffffff, 0xbdb7ad, 1.4));
  const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(3, 5, 6); scene.add(key);
  const rim = new THREE.DirectionalLight(0xffffff, 1.1); rim.position.set(-5, 2, -4); scene.add(rim);

  const group = new THREE.Group();
  scene.add(group);

  // Glass: tube with rounded top, and a bulb.
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, metalness: 0, roughness: 0.04, transparent: true, opacity: 0.28,
    clearcoat: 1, clearcoatRoughness: 0.05, side: THREE.DoubleSide, depthWrite: false,
  });
  const tubeR = 0.36, tubeLen = TUBE_TOP - TUBE_BOTTOM + 0.6;
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(tubeR, tubeR, tubeLen, 48, 1, true), glass);
  tube.position.y = TUBE_BOTTOM + tubeLen / 2 - 0.45;
  const cap = new THREE.Mesh(new THREE.SphereGeometry(tubeR, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2), glass);
  cap.position.y = tube.position.y + tubeLen / 2;
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.78, 48, 32), glass);
  bulb.position.y = -1.95;
  group.add(tube, cap, bulb);

  // Mercury.
  const mercMat = new THREE.MeshStandardMaterial({ color: COLORS.na, roughness: 0.25, metalness: 0.1, emissive: COLORS.na, emissiveIntensity: 0.18 });
  const mercBulb = new THREE.Mesh(new THREE.SphereGeometry(0.6, 48, 32), mercMat);
  mercBulb.position.y = bulb.position.y;
  const mercCol = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 1, 32), mercMat);
  const mercTop = new THREE.Mesh(new THREE.SphereGeometry(0.17, 24, 12), mercMat);
  group.add(mercBulb, mercCol, mercTop);

  // Scale ticks on the front of the glass.
  const tickMat = new THREE.MeshBasicMaterial({ color: 0x8f8c86 });
  for (let f = 45; f <= 80; f += 5) {
    const long = f % 10 === 0;
    const t = new THREE.Mesh(new THREE.BoxGeometry(long ? 0.26 : 0.16, 0.025, 0.02), tickMat);
    t.position.set(tubeR + (long ? 0.15 : 0.1), yFor(f), 0.02);
    group.add(t);
  }

  // Legal-minimum ring.
  const ringMat = new THREE.MeshStandardMaterial({ color: 0x1d1d1f, roughness: 0.4, metalness: 0.3 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(tubeR + 0.07, 0.055, 16, 64), ringMat);
  ring.rotation.x = Math.PI / 2;
  group.add(ring);

  // Soft shadow under the bulb.
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(1.0, 48),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.12, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = -2.85; shadow.scale.set(1, 0.45, 1);
  scene.add(shadow);

  // HTML labels that follow the 3D positions.
  el.style.position = "relative";
  const minLabel = document.createElement("div");
  minLabel.className = "t3d-label";
  el.appendChild(minLabel);

  let level = yFor(LO), targetLevel = level, minY = null;
  let rotY = 0.5, velocity = 0, dragging = false, moved = 0, lastX = 0, idle = 0;

  function resize() {
    const w = el.clientWidth || 150, h = el.clientHeight || 300;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(el);
  resize();

  const cv = renderer.domElement;
  cv.addEventListener("pointerdown", (e) => { dragging = true; moved = 0; lastX = e.clientX; cv.setPointerCapture(e.pointerId); cv.style.cursor = "grabbing"; });
  cv.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const dx = e.clientX - lastX; lastX = e.clientX; moved += Math.abs(dx);
    velocity = dx * 0.012; rotY += velocity; idle = 0;
  });
  const end = () => {
    if (!dragging) return;
    dragging = false; cv.style.cursor = "grab";
    if (moved < 6 && onTap) onTap();
  };
  cv.addEventListener("pointerup", end);
  cv.addEventListener("pointercancel", () => { dragging = false; });
  cv.setAttribute("role", "button");
  cv.setAttribute("tabindex", "0");
  cv.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && onTap) { e.preventDefault(); onTap(); } });

  const v = new THREE.Vector3();
  function place(label, y) {
    v.set(tubeR + 0.25, y, 0); group.localToWorld(v); v.project(camera);
    label.style.left = ((v.x + 1) / 2 * el.clientWidth) + "px";
    label.style.top = ((1 - v.y) / 2 * el.clientHeight) + "px";
  }

  let raf = 0;
  function frame() {
    raf = requestAnimationFrame(frame);
    if (!dragging) {
      velocity *= 0.94; rotY += velocity; idle++;
      if (Math.abs(velocity) < 0.0005) rotY += Math.sin(idle / 90) * 0.0016; // gentle sway
    }
    group.rotation.y = rotY;
    level += (targetLevel - level) * 0.08;
    const bottom = bulb.position.y + 0.3;
    mercCol.scale.y = Math.max(0.01, level - bottom);
    mercCol.position.y = (level + bottom) / 2;
    mercTop.position.y = level;
    if (minY != null) place(minLabel, minY);
    renderer.render(scene, camera);
  }
  frame();

  return {
    set({ insideF, minF, status, minText, ariaLabel }) {
      targetLevel = yFor(insideF);
      const col = COLORS[status] || COLORS.na;
      mercMat.color.setHex(col); mercMat.emissive.setHex(col);
      if (minF == null) { ring.visible = false; minY = null; minLabel.style.display = "none"; }
      else {
        ring.visible = true; minY = yFor(minF); ring.position.y = minY;
        minLabel.style.display = ""; minLabel.innerHTML = minText;
      }
      cv.setAttribute("aria-label", ariaLabel);
    },
    destroy() { cancelAnimationFrame(raf); renderer.dispose(); el.innerHTML = ""; },
  };
}
