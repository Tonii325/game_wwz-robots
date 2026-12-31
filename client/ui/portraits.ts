/** Retratos de los 12 robots, dibujados una vez al arrancar con el mismo motor del juego. De paso quedan listas sus mallas. */
import * as THREE from 'three';
import { ROBOTS } from '../../shared/robots.ts';
import { RobotView } from '../render/robots.ts';
import { MOODS, TEAM, applyMood } from '../render/world.ts';
import type { Stage } from '../render/stage.ts';

export const portraits: Record<string, string> = {};
const BACK: Record<string, number> = { tanque: 0x47607a, explorador: 0x3d7a70, asalto: 0x8a4149, equilibrado: 0x8a7142 };

export function makePortraits(stage: Stage) {
  const S = 256, keep = stage.scene, cam = stage.camera;
  stage.fixedSize(S, S);
  const fov = cam.fov;
  for (const r of ROBOTS) {
    const scene = new THREE.Scene();
    applyMood(scene, MOODS.cenit, stage, 14);
    scene.fog = null;
    scene.background = new THREE.Color(BACK[r.role]);
    const v = new RobotView(r.id, 0, TEAM.ally);
    scene.add(v.root);
    for (let i = 0; i < 50; i++) v.update(1 / 60, { x: 0, y: 0, z: 0, yaw: 0.5, vx: 0, vz: 0, air: false });
    cam.fov = 26;
    cam.updateProjectionMatrix();
    // Plano medio: manda la cara, no las piernas.
    const y = r.height * 0.7;
    cam.position.set(0, y + 0.9, r.height * 1.55 + 1.6);
    cam.lookAt(0, y, 0);
    cam.updateMatrixWorld();
    stage.scene = scene;
    stage.render(0);
    const c = document.createElement('canvas');
    c.width = c.height = S;
    c.getContext('2d')!.drawImage(stage.renderer.domElement, 0, 0, S, S);
    portraits[r.id] = c.toDataURL('image/webp', 0.88);
    v.dispose();
  }
  cam.fov = fov;
  stage.scene = keep;
  stage.fixedSize(0, 0);
}
