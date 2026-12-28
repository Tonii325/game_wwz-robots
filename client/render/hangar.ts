/** El taller: el robot elegido sobre su plataforma, con la ciudad de fondo. */
import * as THREE from 'three';
import type { DeckEntry } from '../../shared/robots.ts';
import { Sculpt, ambience, paintMaterial } from './paint.ts';
import { Fx } from './fx.ts';
import { RobotView } from './robots.ts';
import type { Stage } from './stage.ts';
import { MOODS, TEAM, WorldView } from './world.ts';

export class Hangar {
  private world: WorldView;
  private fx = new Fx();
  private robot: RobotView | null = null;
  private spin = 0;
  private vel = 0;
  private drop = 0;
  private stage: Stage;
  /** Dónde está la plataforma: una terraza con vista a la plaza. */
  private at = new THREE.Vector3(-85, 0, 2);

  constructor(stage: Stage) {
    this.stage = stage;
    this.world = new WorldView('cenit', stage, false);
    const s = new Sculpt(), m = MOODS.cenit;
    s.cyl(5.6, 6.2, 0.9, m.trims[1], { at: [0, 0.45, 0], n: 20 });
    s.cyl(5.1, 5.2, 0.35, m.walls[0], { at: [0, 0.95, 0], n: 20 });
    s.ring(4.5, 0.1, 0xffcf8a, { at: [0, 1.15, 0], rot: [Math.PI / 2, 0, 0], n: 36, glow: 0.6 });
    for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; s.box(0.7, 0.7, 0.9, m.trims[0], { at: [Math.sin(a) * 6.3, 0.45, Math.cos(a) * 6.3], rot: [0, a, 0], k: 0.1 }); }
    const base = s.mesh(paintMaterial({ scale: 0.15 }));
    base.position.copy(this.at);
    this.world.scene.add(base, this.fx.group);
    this.enter();
  }
  enter() {
    this.stage.scene = this.world.scene;
    const m = MOODS.cenit, g = this.stage.grade.uniforms;
    ambience.uRim.value.set(m.rim); ambience.uShade.value.set(m.shade);
    g.lift.value.set(m.lift); g.gain.value.set(m.gain); g.exposure.value = m.exposure; g.hurt.value = 0; g.gray.value = 0;
  }
  show(e: DeckEntry) {
    this.robot?.dispose();
    this.robot = new RobotView(e.robot, e.loadout, TEAM.ally);
    this.world.scene.add(this.robot.root);
    this.drop = 1;
  }
  drag(dx: number) { this.vel = dx * 0.6; this.spin += dx * 0.01; }
  update(dt: number, t: number) {
    const { at, robot } = this, cam = this.stage.camera;
    this.vel *= Math.exp(-dt * 4);
    this.spin += this.vel * dt * 0.35;
    if (robot) {
      const was = this.drop;
      this.drop = Math.max(0, this.drop - dt * 3.4);
      const y = 1.12 + this.drop * this.drop * 5;
      robot.update(dt, { x: at.x, y, z: at.z, yaw: 0, vx: 0, vz: 0, air: this.drop > 0 });
      robot.root.rotation.y = -1.0 + this.spin;
      if (was > 0 && this.drop === 0) for (let i = 0; i < 9; i++) this.fx.step(at.x + Math.sin(i) * 3, 1.2, at.z + Math.cos(i) * 3, 1.6);
      robot.root.updateMatrixWorld();
      for (const p of robot.smoke) if (Math.random() < dt * 4) { const q = robot.torso.localToWorld(new THREE.Vector3(...p)); this.fx.chimney(q.x, q.y, q.z); }
    }
    const h = robot?.def.height ?? 7;
    // El robot queda en el centro libre entre los dos paneles.
    cam.position.set(at.x - 14.2 - h * 0.3, 5 + Math.sin(t * 0.3) * 0.12, at.z + 3.4);
    cam.lookAt(at.x, 3.1 + h * 0.13, at.z);
    if (cam.fov !== 42) { cam.fov = 42; cam.updateProjectionMatrix(); }
    this.fx.beginStreaks(); this.fx.update(dt);
    this.world.update(dt, t, at, cam);
  }
}
