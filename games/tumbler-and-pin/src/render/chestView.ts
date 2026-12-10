// The payoff for chest jobs: once the last mechanism opens, the customer's
// chest (a Sculta model) pops its lid and glows.

import * as THREE from 'three';
import { View, animate, ease } from './view';
import { geom, MAT, blobShadow } from './assets';
import type { MechState } from '../locks/mech';

export class ChestView extends View {
  private lid = new THREE.Group();
  private glow: THREE.MeshBasicMaterial;

  constructor() {
    super({ family: 'dial', n: 12, gates: [0], slack: [1], start: [0] });
    this.camYaw = 0.42;
    this.camPitch = 0.34;
    this.margin = 1.25;
    const wood = MAT.wood();
    const band = MAT.brass();
    this.group.add(new THREE.Mesh(geom('chest_body'), wood), new THREE.Mesh(geom('chest_bands'), band));
    // The lid hinges on the back top edge.
    this.lid.position.set(0, 1.7, -0.9);
    const lid = new THREE.Mesh(geom('chest_lid'), wood);
    const lidBands = new THREE.Mesh(geom('lid_bands'), band);
    for (const m of [lid, lidBands]) {
      m.position.set(0, -1.7, 0.9);
      this.lid.add(m);
    }
    this.group.add(this.lid);
    // Lock plate on the front.
    const plate = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.62, 0.72, 0.08)), MAT.brass());
    plate.position.set(0, 1.45, 0.88);
    const hole = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.07, 0.07, 0.1, 16)), MAT.dark());
    hole.rotation.x = Math.PI / 2;
    hole.position.set(0, 1.5, 0.92);
    this.group.add(plate, hole);
    // Warm light from inside, once the lid is up.
    this.glow = MAT.glow(0xffd36b, 0);
    const inner = new THREE.Mesh(this.track(new THREE.PlaneGeometry(4.2, 1.4)), this.glow);
    inner.rotation.x = -Math.PI / 2;
    inner.position.set(0, 1.62, 0);
    this.group.add(inner);
    const shadow = blobShadow(6, 3);
    shadow.position.y = 0.01;
    this.group.add(shadow);
  }

  bounds(): THREE.Box3 {
    return new THREE.Box3(new THREE.Vector3(-2.5, 0, -2.2), new THREE.Vector3(2.5, 3.6, 1.1));
  }

  sync(_s: MechState) {}
  step() {}
  hint() {}

  async open() {
    await animate(this, 0.9, (t) => {
      this.lid.rotation.x = -1.95 * ease.outBack(t);
      this.glow.opacity = Math.min(1, t * 1.6) * 0.85;
    });
  }
}
