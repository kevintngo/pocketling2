import type { CharmId, Look, PetScreen, SceneId, Toy } from '../contract';

class UrlCache {
  private readonly map = new Map<string, Promise<string>>();
  constructor(private readonly max: number) {}

  get(key: string, make: () => Promise<Blob>): Promise<string> {
    const hit = this.map.get(key);
    if (hit) {
      this.map.delete(key);
      this.map.set(key, hit);
      return hit;
    }
    const p = make().then((b) => URL.createObjectURL(b));
    p.catch(() => this.map.delete(key));
    this.map.set(key, p);
    while (this.map.size > this.max) {
      const [k, old] = this.map.entries().next().value as [string, Promise<string>];
      this.map.delete(k);
      old.then((u) => setTimeout(() => URL.revokeObjectURL(u), 4000), () => undefined);
    }
    return p;
  }
}

export class Thumbs {
  private readonly looks = new UrlCache(24);
  private readonly charms = new UrlCache(30);
  private pet: PetScreen | null = null;
  private toy: Toy | null = null;

  attach(toy: Toy, pet: PetScreen) { this.toy = toy; this.pet = pet; }

  monster(look: Look, px: number): Promise<string> {
    const pet = this.pet;
    if (!pet) return Promise.reject(new Error('no pet'));
    const size = Math.round(px);
    return this.looks.get(`${JSON.stringify(look)}@${size}`, () => pet.thumb(look, size));
  }

  charm(id: CharmId, px: number): Promise<string> {
    const toy = this.toy;
    if (!toy) return Promise.reject(new Error('no toy'));
    const size = Math.round(px);
    return this.charms.get(`${id}@${size}`, () => toy.charmThumb(id, size));
  }

  scene(id: SceneId): string {
    return new URL(`assets/scenes/${id}-thumb.webp`, document.baseURI).href;
  }
}

export const thumbPx = (css: number) => Math.min(512, Math.round(css * Math.min(3, Math.max(1, devicePixelRatio || 1))));
