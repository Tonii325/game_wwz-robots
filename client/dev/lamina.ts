/**
 * Lámina de personajes, para mirar los robots sin jugar. Sólo existe con `npm run dev`:
 *   /dev/lamina.html                      los 12 de frente
 *   ?r=nomada,estoque                     sólo esos
 *   ?giro=2.6 &paso=12 &arma=1 &equipo=1  de espaldas, corriendo, segundo armamento, equipo rojo
 *   ?silueta                              a contraluz: si no se reconocen así, el diseño no sirve
 *   ?cerca=2                              acerca la cámara a la cara
 */
import * as THREE from 'three';
import { ROBOTS } from '../../shared/robots.ts';
import { ambience } from '../render/paint.ts';
import { RobotView } from '../render/robots.ts';
import { Stage } from '../render/stage.ts';
import { MOODS, TEAM, applyMood } from '../render/world.ts';

const q = new URLSearchParams(location.search), num = (k: string, d: number) => Number(q.get(k) ?? d);
const stage = new Stage(document.getElementById('lienzo')!);
stage.setQuality('alta');
const ids = q.get('r')?.split(',') ?? ROBOTS.map((r) => r.id);
const cols = Math.min(ids.length, num('cols', ids.length > 4 ? 4 : ids.length)), rows = Math.ceil(ids.length / cols);
const giro = num('giro', 0.5), paso = num('paso', 0), dark = q.has('silueta');

// Cada robot se dibuja en su propia escena y se copia a un lienzo común.
const out = document.createElement('canvas'), W = Math.floor(innerWidth / cols), H = Math.floor(innerHeight / rows);
out.width = innerWidth; out.height = innerHeight;
out.style.cssText = 'position:fixed;inset:0';
document.body.append(out);
const g = out.getContext('2d')!;
stage.fixedSize(W, H);
let tris = 0;
const views = ids.map((id) => {
  const scene = new THREE.Scene(), v = new RobotView(id, num('arma', 0) ? 1 : 0, num('equipo', 0) ? TEAM.enemy : TEAM.ally);
  applyMood(scene, MOODS.cenit, stage, 14);
  scene.fog = null;
  scene.background = new THREE.Color(dark ? 0xf0e2c4 : 0x6f7f8c);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(9, 40).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x9c8a7a }));
  floor.receiveShadow = true;
  if (!dark) scene.add(floor);
  scene.add(v.root);
  if (dark) v.root.traverse((o) => { if (o instanceof THREE.Mesh) o.material = new THREE.MeshBasicMaterial({ color: 0x1a1622 }); });
  v.root.traverse((o) => { if (o instanceof THREE.Mesh) tris += o.geometry.attributes.position.count / 3; });
  return { v, scene };
});
Object.assign(window, { __tris: Math.round(tris / ids.length) });
const cam = stage.camera;
const draw = (t: number, dt: number) => {
  ambience.uTime.value = t;
  views.forEach(({ v, scene }, i) => {
    v.update(dt, { x: 0, y: 0, z: 0, yaw: giro, vx: Math.sin(giro) * paso, vz: Math.cos(giro) * paso, air: q.has('aire'), aim: 0 });
    const h = v.def.height, near = num('cerca', 1);
    cam.fov = 26 / near; cam.updateProjectionMatrix();
    const y = near > 1 ? h * 0.82 : h * 0.57;
    cam.position.set(0, y + 1.2, h * 2.45 + 2.5); cam.lookAt(0, y, 0); cam.updateMatrixWorld();
    stage.scene = scene;
    stage.render(t);
    g.drawImage(stage.renderer.domElement, (i % cols) * W, Math.floor(i / cols) * H, W, H);
    g.font = '700 18px sans-serif'; g.fillStyle = dark ? '#1a1622' : '#fff'; g.fillText(v.def.name, (i % cols) * W + 12, Math.floor(i / cols) * H + 26);
  });
};
for (let i = 0; i < 90; i++) for (const { v } of views) v.update(1 / 60, { x: 0, y: 0, z: 0, yaw: giro, vx: Math.sin(giro) * paso, vz: Math.cos(giro) * paso, air: q.has('aire'), aim: 0 });
let last = performance.now();
const loop = (now: number) => { draw(now / 1000, Math.min(0.05, Math.max(0.001, (now - last) / 1000))); last = now; requestAnimationFrame(loop); };
requestAnimationFrame(loop);
