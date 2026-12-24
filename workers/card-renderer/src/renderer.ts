// Rust WASM SVG -> PNG / JPEG Renderer for Cloudflare Workers
// Static WASM import + bundled Inter TTF fonts (zero external font fetch latency).
import wasmModule from '@resvg/resvg-wasm/index_bg.wasm';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import jpeg from 'jpeg-js';
import interBoldFont from './fonts/Inter-Bold.ttf';

let wasmInitPromise: Promise<void> | null = null;

async function ensureWasmInitialized(): Promise<void> {
  if (!wasmInitPromise) {
    wasmInitPromise = initWasm(wasmModule).catch((err) => {
      wasmInitPromise = null;
      throw err;
    });
  }
  await wasmInitPromise;
}

const BUNDLED_FONT_BUFFERS = [new Uint8Array(interBoldFont)];

export async function renderSvgCard(
  svg: string,
  format: 'png' | 'jpg'
): Promise<{
  bytes: Uint8Array<ArrayBuffer>;
  contentType: 'image/png' | 'image/jpeg';
  width: number;
  height: number;
}> {
  await ensureWasmInitialized();

  const resvg = new Resvg(svg, {
    fitTo: {
      mode: 'width',
      value: 800,
    },
    font: {
      loadSystemFonts: false,
      fontBuffers: BUNDLED_FONT_BUFFERS,
      defaultFontFamily: 'Inter',
    },
  });

  const rendered = resvg.render();
  const width = rendered.width;
  const height = rendered.height;

  if (format === 'jpg') {
    const encoded = jpeg.encode(
      {
        data: rendered.pixels,
        width,
        height,
      },
      90
    );
    const out = new Uint8Array(encoded.data.byteLength);
    out.set(encoded.data);
    return {
      bytes: out,
      contentType: 'image/jpeg',
      width,
      height,
    };
  }

  const png = rendered.asPng();
  const out = new Uint8Array(png.byteLength);
  out.set(png);
  return {
    bytes: out,
    contentType: 'image/png',
    width,
    height,
  };
}
