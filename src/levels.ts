export type BlockMaterial = 'wood' | 'stone' | 'glass';

export interface BlockDef {
  /** Horizontal offset from structure origin X (pixels). */
  dx: number;
  /** Vertical offset of block center ABOVE groundTopY (pixels). */
  dyAboveGround: number;
  width: number;
  height: number;
  material: BlockMaterial;
}

export interface TargetDef {
  /** Horizontal offset from structure origin X (pixels). */
  dx: number;
  /** Vertical offset of target center ABOVE groundTopY (pixels). */
  dyAboveGround: number;
  radius: number;
}

export interface LevelDef {
  id: number;
  name: string;
  shots: number;
  blocks: BlockDef[];
  targets: TargetDef[];
}

export const LEVELS: LevelDef[] = [
  {
    id: 1,
    name: 'Timber Gate',
    shots: 4,
    // Ground pillars: h=90 -> center 45. Beam: h=20 -> center 100 (top 110).
    // Upper pillars: h=70 -> center 145 (top 180). Roof: h=18 -> center 189.
    blocks: [
      { dx: -75, dyAboveGround: 45, width: 22, height: 90, material: 'wood' },
      { dx: 75, dyAboveGround: 45, width: 22, height: 90, material: 'wood' },
      { dx: 0, dyAboveGround: 100, width: 186, height: 20, material: 'wood' },
      { dx: -48, dyAboveGround: 145, width: 20, height: 70, material: 'glass' },
      { dx: 48, dyAboveGround: 145, width: 20, height: 70, material: 'glass' },
      { dx: 0, dyAboveGround: 189, width: 130, height: 18, material: 'wood' },
    ],
    targets: [
      { dx: 0, dyAboveGround: 20, radius: 20 },
      { dx: 0, dyAboveGround: 130, radius: 20 },
    ],
  },
  {
    id: 2,
    name: 'Twin Pillars',
    shots: 4,
    // Left tower: 2 stone pillars h=80 (40) + wood beam h=18 (89) -> top 98.
    // Right tower: 2 wood pillars h=80 (40) + wood beam h=18 (89) -> top 98.
    // Sky bridge across both towers: width=230, h=18 -> center 107 (top 116).
    // Center crown: 2 glass pillars h=60 (146) + wood cap h=16 (184).
    blocks: [
      { dx: -95, dyAboveGround: 40, width: 22, height: 80, material: 'stone' },
      { dx: -35, dyAboveGround: 40, width: 22, height: 80, material: 'wood' },
      { dx: -65, dyAboveGround: 89, width: 96, height: 18, material: 'wood' },

      { dx: 35, dyAboveGround: 40, width: 22, height: 80, material: 'wood' },
      { dx: 95, dyAboveGround: 40, width: 22, height: 80, material: 'stone' },
      { dx: 65, dyAboveGround: 89, width: 96, height: 18, material: 'wood' },

      { dx: 0, dyAboveGround: 107, width: 226, height: 18, material: 'wood' },
      { dx: -36, dyAboveGround: 146, width: 18, height: 60, material: 'glass' },
      { dx: 36, dyAboveGround: 146, width: 18, height: 60, material: 'glass' },
      { dx: 0, dyAboveGround: 184, width: 104, height: 16, material: 'wood' },
    ],
    targets: [
      { dx: -65, dyAboveGround: 19, radius: 19 },
      { dx: 65, dyAboveGround: 19, radius: 19 },
      { dx: 0, dyAboveGround: 135, radius: 19 },
    ],
  },
  {
    id: 3,
    name: 'Citadel Keep',
    shots: 4,
    // Base tier: 4 pillars h=84 (center 42), stone front shield, 2 beams h=18 (center 93, top 102).
    // Mid tier: 2 wood pillars h=68 (center 136, top 170), beam h=18 (center 179, top 188).
    // Top tier: 2 glass pillars h=54 (center 215, top 242), stone cap h=16 (center 250).
    blocks: [
      { dx: -115, dyAboveGround: 32, width: 20, height: 64, material: 'stone' },
      { dx: -80, dyAboveGround: 42, width: 22, height: 84, material: 'wood' },
      { dx: -15, dyAboveGround: 42, width: 22, height: 84, material: 'wood' },
      { dx: 50, dyAboveGround: 42, width: 22, height: 84, material: 'wood' },
      { dx: 115, dyAboveGround: 42, width: 22, height: 84, material: 'stone' },

      { dx: -47.5, dyAboveGround: 93, width: 102, height: 18, material: 'wood' },
      { dx: 82.5, dyAboveGround: 93, width: 102, height: 18, material: 'wood' },

      { dx: -52, dyAboveGround: 136, width: 20, height: 68, material: 'wood' },
      { dx: 52, dyAboveGround: 136, width: 20, height: 68, material: 'wood' },
      { dx: 0, dyAboveGround: 179, width: 136, height: 18, material: 'wood' },

      { dx: -34, dyAboveGround: 215, width: 16, height: 54, material: 'glass' },
      { dx: 34, dyAboveGround: 215, width: 16, height: 54, material: 'glass' },
      { dx: 0, dyAboveGround: 250, width: 100, height: 16, material: 'stone' },
    ],
    targets: [
      { dx: -48, dyAboveGround: 18, radius: 18 },
      { dx: 82, dyAboveGround: 18, radius: 18 },
      { dx: 0, dyAboveGround: 120, radius: 18 },
      { dx: 0, dyAboveGround: 206, radius: 18 },
    ],
  },
];
