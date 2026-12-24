import { FormEvent, ReactNode, useEffect, useRef, useState } from 'react';
import { Modal } from './ui';

// Grocery and retail packages: EAN and UPC. Code 128 and 39 cover shipping labels, and ITF covers the 14-digit codes
// printed on cartons and cases.
const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf'] as const;
type Format = (typeof FORMATS)[number];

interface Reader {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}

// The phone's own reader when it has one (fast, no download), otherwise a small one that runs in the page.
async function makeReader(): Promise<Reader> {
  const native = (window as unknown as {
    BarcodeDetector?: { new (o: { formats: Format[] }): Reader; getSupportedFormats(): Promise<string[]> };
  }).BarcodeDetector;
  if (native) {
    try {
      const have = await native.getSupportedFormats();
      const formats = FORMATS.filter((f) => have.includes(f));
      if (formats.includes('ean_13')) return new native({ formats });
    } catch {
      // fall through to the reader that runs in the page
    }
  }
  const { makeReader: make } = await import('../lib/scanDetector');
  return make([...FORMATS]);
}

function beep() {
  try {
    navigator.vibrate?.(40);
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880;
    gain.gain.value = 0.08;
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.09);
    window.setTimeout(() => void ctx.close(), 250);
  } catch {
    // the sound is only a nicety
  }
}

// A camera that keeps looking for barcodes and reports each one once as it comes into view. The number can also be typed,
// or scanned with a handheld scanner, in the box underneath. `paused` stops reading while the parent asks something.
export function BarcodeScanner(props: {
  title: string;
  onCode: (code: string) => void;
  onClose: () => void;
  paused?: boolean;
  message?: string;
  children?: ReactNode;
}) {
  const { onCode, paused } = props;
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<'starting' | 'live' | 'denied' | 'none'>('starting');
  const [typed, setTyped] = useState('');
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    let timer = 0;
    // The same package held in front of the camera is read many times a second. It counts once, and again only after
    // it has been out of view for a moment.
    const seen = { code: '', at: 0 };

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) return setState('none');
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch {
        if (!stopped) setState('denied');
        return;
      }
      const video = videoRef.current;
      if (stopped || !video) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      video.srcObject = stream;
      await video.play().catch(() => undefined);
      let reader: Reader;
      try {
        reader = await makeReader();
      } catch {
        if (!stopped) setState('none');
        return;
      }
      if (stopped) return;
      setState('live');
      const tick = async () => {
        if (stopped) return;
        if (!pausedRef.current && video.readyState >= 2) {
          try {
            const found = await reader.detect(video);
            const code = found[0]?.rawValue?.trim();
            if (code) {
              const now = Date.now();
              const again = code === seen.code && now - seen.at < 1500;
              seen.code = code;
              seen.at = now;
              if (!again) {
                beep();
                onCodeRef.current(code);
              }
            }
          } catch {
            // a frame that cannot be read is skipped
          }
        }
        timer = window.setTimeout(() => void tick(), 120);
      };
      void tick();
    }
    void start();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  function submit(e: FormEvent) {
    e.preventDefault();
    const code = typed.trim();
    if (!code) return;
    setTyped('');
    onCode(code);
  }

  return (
    <Modal title={props.title} onClose={props.onClose}>
      <div className="scan-view">
        <video ref={videoRef} playsInline muted aria-label="Camera" />
        {state === 'live' && <div className="scan-frame" aria-hidden="true" />}
        {state !== 'live' && (
          <p className="scan-note" role="status">
            {state === 'starting' && 'Starting the camera…'}
            {state === 'denied' && 'The camera is blocked. Allow it for this site in the browser, or type the number below.'}
            {state === 'none' && 'This device cannot scan from here. Type the number below, or use a handheld scanner.'}
          </p>
        )}
      </div>
      {props.message && (
        <p className="notice scan-msg" role="status" aria-live="polite">
          {props.message}
        </p>
      )}
      <form onSubmit={submit} className="scan-type">
        <label htmlFor="scan-typed">Type or scan the number</label>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            id="scan-typed"
            inputMode="numeric"
            autoComplete="off"
            autoFocus={!('ontouchstart' in window)}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
          <button className="btn alt" disabled={!typed.trim()}>
            Add
          </button>
        </div>
      </form>
      {props.children}
      <button type="button" className="btn" style={{ marginTop: 14, width: '100%' }} onClick={props.onClose}>
        Done
      </button>
    </Modal>
  );
}
