import { Vector3 } from 'three';
import { LCD_CELLS } from '../contract';
import type { Cam, Projected } from './scenes';
import { ASPECT, groundAt, project, rayAt } from './scenes';

export const WALK_MARGIN = { x: 0.36, z: 0.24 };
export const HOME = { u: 0.5, v: 0.68 };

export class World {
  constructor(public cam: Cam) {}

  get patch() { return this.cam.patch; }

  clampWalk(x: number, z: number, mx = WALK_MARGIN.x, mz = WALK_MARGIN.z): [number, number] {
    const p = this.cam.patch;
    const cz = Math.min(p.z1 - mz, Math.max(p.z0 + mz, z));
    const x0 = Math.max(p.x0 + mx, this.offscreenX(-1, 0.3, cz, -0.34));
    const x1 = Math.min(p.x1 - mx, this.offscreenX(1, 0.3, cz, -0.34));
    return [x0 < x1 ? Math.min(x1, Math.max(x0, x)) : (x0 + x1) / 2, cz];
  }

  inside(x: number, z: number, m = 0): boolean {
    const p = this.cam.patch;
    return x > p.x0 + m && x < p.x1 - m && z > p.z0 + m && z < p.z1 - m;
  }

  toPatch(x: number, z: number): [number, number] {
    const p = this.cam.patch;
    return [(x - p.x0) / (p.x1 - p.x0), (z - p.z0) / (p.z1 - p.z0)];
  }

  fromPatch(u: number, v: number): [number, number] {
    const p = this.cam.patch;
    return [p.x0 + (p.x1 - p.x0) * u, p.z0 + (p.z1 - p.z0) * v];
  }

  home(): [number, number] { return this.clampWalk(...this.fromPatch(HOME.u, HOME.v)); }

  get camPos(): Vector3 { return this.cam.pos; }

  project(p: Vector3, out?: Projected) { return project(this.cam, p, out); }

  ground(u: number, v: number) { return groundAt(this.cam, u, v); }

  ray(u: number, v: number, out?: Vector3) { return rayAt(this.cam, u, v, out); }

  offscreenX(side: number, y: number, z: number, margin: number): number {
    const c = this.cam;
    const zc = Math.max(0.1, (y - c.pos.y) * c.fwd.y + (z - c.pos.z) * c.fwd.z);
    return c.pos.x + side * (((ASPECT / 2) * zc) / c.focal + margin);
  }

  topY(z: number, cells: number): number {
    const c = this.cam;
    const st = -c.fwd.y, ct = c.up.y, f = c.focal;
    const k = 0.5 + cells / LCD_CELLS.y;
    const dz = z - c.pos.z;
    return c.pos.y + (dz * (f * st - k * ct)) / (f * ct + k * st);
  }

  onScreen(p: Vector3, r: number): boolean {
    const pr = project(this.cam, p);
    const rc = r * pr.cells;
    return pr.x > -rc && pr.x < LCD_CELLS.x + rc && pr.y > -rc && pr.y < LCD_CELLS.y + rc;
  }
}
