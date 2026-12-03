// The barcode reader that runs where the phone or browser has none built in (iPhones, iPads, desktop Chrome). It is
// loaded only when the scanner is opened. Its engine file is served from this site, never from another host.
import { BarcodeDetector, prepareZXingModule, type BarcodeFormat } from 'barcode-detector/ponyfill';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';

prepareZXingModule({
  overrides: {
    locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path),
  },
});

export const makeReader = (formats: BarcodeFormat[]) => new BarcodeDetector({ formats });
