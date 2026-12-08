export const EYE = { open: 0, happy: 1, sleep: 2, spiral: 3, squeeze: 4 } as const;

export interface Pose {
  x: number; z: number;
  hop: number;
  yaw: number;
  sq: number;
  pitch: number;
  roll: number;
  hornL: number; hornR: number;
  armL: number; armR: number;
  swingL: number; swingR: number;
  footL: [number, number, number];
  footR: [number, number, number];
  tail: number;
  tailLift: number;
  eyeOpen: number;
  eyeMode: number;
  eyeSize: number;
  lid: number;
  gazeX: number; gazeY: number;
  spin: number;
  mouthOpen: number;
  mouthCurve: number;
  mouthWide: number;
  tongue: number;
  blush: number;
  scale: number;
  wink: number;
  peek: number;
  stretchL: number; stretchR: number;
  sideL: number; sideR: number;
}

export interface Heart { on: boolean; x: number; y: number; z: number; size: number; age: number }

export interface Confetto { on: boolean; x: number; y: number; z: number; vx: number; vy: number; vz: number; rot: number; spin: number; flip: number; flipV: number; colour: number; landed: number; life: number; w: number; h: number }

export interface ShellPiece { x: number; y: number; z: number; rx: number; rz: number; px: number; py: number }

export interface Lolli { on: boolean; x: number; y: number; z: number; ax: number; ay: number; az: number; nx: number; ny: number; nz: number; size: number; spin: number; len: number }

export interface Brush { on: boolean; x: number; y: number; z: number; yaw: number; roll: number; pitch: number }

export interface Suds { x: number; y: number; z: number; r: number }

export interface Soap { on: boolean; x: number; y: number; z: number; r: number; vx: number; vy: number; vz: number; age: number; wob: number }

export interface Pop { age: number; x: number; y: number; z: number; r: number }

export interface Spark { on: boolean; x: number; y: number; z: number; age: number; size: number; life: number }

export interface Drop { on: boolean; x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number }

export const FOAM_MAX = 16;
export const SOAP_MAX = 6;
export const POP_MAX = 3;
export const SPARK_MAX = 6;
export const DROP_MAX = 10;

export interface Props {
  berry: { on: boolean; x: number; y: number; z: number; sq: number; bites: number; scale: number; biteYaw: number };
  ball: { on: boolean; x: number; y: number; z: number; r: number; rot: number[] };
  hearts: Heart[];
  bubble: number;
  bubblePop: number;
  dizzy: number;
  egg: number;
  burst: { age: number; x: number; y: number; z: number };
  shell: { on: boolean; s: number; cap: ShellPiece; cup: ShellPiece };
  puff: { age: number; x: number; y: number; z: number; size: number };
  confetti: Confetto[];
  flash: number;
  lolli: Lolli;
  brush: Brush;
  foam: Suds[];
  soap: Soap[];
  pops: Pop[];
  sparks: Spark[];
  drops: Drop[];
}

export const CONFETTI_MAX = 40;

export function neutralPose(): Pose {
  return {
    x: 0, z: 0, hop: 0, yaw: 0.35, sq: 1, pitch: 0, roll: 0,
    hornL: 0.45, hornR: 0.45, armL: 0, armR: 0, swingL: 0, swingR: 0,
    footL: [0, 0, 0], footR: [0, 0, 0], tail: 0, tailLift: 0,
    eyeOpen: 1, eyeMode: EYE.open, eyeSize: 1, lid: 0, gazeX: 0, gazeY: 0, spin: 0,
    mouthOpen: 0, mouthCurve: 0.2, mouthWide: 1, tongue: 0, blush: 0, scale: 1, wink: 0, peek: 0,
    stretchL: 1, stretchR: 1, sideL: 0, sideR: 0,
  };
}

export function neutralProps(): Props {
  return {
    berry: { on: false, x: 0, y: 0, z: 0, sq: 1, bites: 0, scale: 1, biteYaw: 0 },
    ball: { on: false, x: 0, y: 0, z: 0, r: 0.1, rot: [1, 0, 0, 0, 1, 0, 0, 0, 1] },
    hearts: [0, 1, 2].map(() => ({ on: false, x: 0, y: 0, z: 0, size: 0, age: 0 })),
    bubble: 0, bubblePop: 0, dizzy: 0, egg: 0,
    burst: { age: -1, x: 0, y: 0, z: 0 },
    shell: {
      on: false, s: 1,
      cap: { x: 0, y: 0, z: 0, rx: 0, rz: 0, px: 0, py: 0 },
      cup: { x: 0, y: 0, z: 0, rx: 0, rz: 0, px: 0, py: 0 },
    },
    puff: { age: -1, x: 0, y: 0, z: 0, size: 1 },
    confetti: Array.from({ length: CONFETTI_MAX }, () => ({
      on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rot: 0, spin: 0, flip: 0, flipV: 0, colour: 0, landed: -1, life: 8, w: 1, h: 1,
    })),
    flash: 0,
    lolli: { on: false, x: 0, y: 0, z: 0, ax: 0, ay: 1, az: 0, nx: 0, ny: 0, nz: 1, size: 1, spin: 0, len: 0.42 },
    brush: { on: false, x: 0, y: 0, z: 0, yaw: 0, roll: 0, pitch: 0 },
    foam: Array.from({ length: FOAM_MAX }, () => ({ x: 0, y: 0, z: 0, r: 0 })),
    soap: Array.from({ length: SOAP_MAX }, () => ({ on: false, x: 0, y: 0, z: 0, r: 0, vx: 0, vy: 0, vz: 0, age: 0, wob: 0 })),
    pops: Array.from({ length: POP_MAX }, () => ({ age: -1, x: 0, y: 0, z: 0, r: 0 })),
    sparks: Array.from({ length: SPARK_MAX }, () => ({ on: false, x: 0, y: 0, z: 0, age: 0, size: 0, life: 12 })),
    drops: Array.from({ length: DROP_MAX }, () => ({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0 })),
  };
}
