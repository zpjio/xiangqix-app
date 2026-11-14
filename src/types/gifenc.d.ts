declare module 'gifenc' {
  export type PaletteRGB = number[][];
  export interface GifEncoderInstance {
    reset: () => void;
    finish: () => void;
    bytes: () => Uint8Array;
    bytesView: () => Uint8Array;
    writeHeader: () => void;
    writeFrame: (
      index: Uint8Array,
      width: number,
      height: number,
      opts?: {
        transparent?: boolean;
        transparentIndex?: number;
        delay?: number;
        palette?: PaletteRGB | null;
        repeat?: number;
        colorDepth?: number;
        dispose?: number;
      }
    ) => void;
  }

  export function GIFEncoder(opt?: { initialCapacity?: number; auto?: boolean }): GifEncoderInstance;
  export function quantize(rgba: Uint8ClampedArray | Uint8Array, maxColors: number): PaletteRGB;
  export function applyPalette(rgba: Uint8ClampedArray | Uint8Array, palette: PaletteRGB): Uint8Array;
}
