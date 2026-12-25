declare module '@resvg/resvg-wasm/index_bg.wasm' {
  const wasmModule: WebAssembly.Module;
  export default wasmModule;
}

declare module '*.ttf' {
  const fontBuffer: ArrayBuffer;
  export default fontBuffer;
}

declare module '*.png' {
  const pngBuffer: ArrayBuffer;
  export default pngBuffer;
}

declare module '*.jpg' {
  const jpgBuffer: ArrayBuffer;
  export default jpgBuffer;
}

declare module 'jpeg-js' {
  export interface RawImageData<T> {
    data: T;
    width: number;
    height: number;
  }
  export interface EncodedImage {
    data: Uint8Array;
    width: number;
    height: number;
  }
  export function encode(imgData: RawImageData<Uint8Array>, quality?: number): EncodedImage;
}
