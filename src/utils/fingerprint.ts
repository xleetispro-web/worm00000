const FP_STORAGE_KEY = 'tpt_device_fp_v1';

function getCanvasSignature(): string {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 240;
    canvas.height = 60;
    const ctx = canvas.getContext('2d');
    if (!ctx) return 'no-canvas';
    ctx.textBaseline = 'top';
    ctx.font = '14px "Arial"';
    ctx.fillStyle = '#09090B';
    ctx.fillRect(0, 0, 240, 60);
    ctx.fillStyle = '#EF4444';
    ctx.fillRect(10, 10, 90, 20);
    ctx.fillStyle = '#FAFAFA';
    ctx.fillText('TPT-FP-92041-ΔΩ', 14, 14);
    ctx.strokeStyle = '#10B981';
    ctx.beginPath();
    ctx.arc(170, 30, 18, 0, Math.PI * 1.5);
    ctx.stroke();
    return canvas.toDataURL();
  } catch {
    return 'canvas-blocked';
  }
}

function fnv1aHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

async function sha256Hex(input: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      const encoded = new TextEncoder().encode(input);
      const digest = await crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, 24);
    } catch {
      // Fallback for non-secure contexts
    }
  }
  return fnv1aHex(input) + fnv1aHex(input.split('').reverse().join('')).slice(0, 8);
}

/**
 * Generates a stable, deterministic device fingerprint combining:
 * - Canvas hash
 * - Screen resolution & color depth
 * - Timezone
 * - User-agent & language
 * - Hardware concurrency & platform
 *
 * Clearing localStorage will regenerate the exact same deterministic fingerprint.
 */
export async function getDeviceFingerprint(): Promise<string> {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const screenInfo = `${window.screen?.width ?? 0}x${window.screen?.height ?? 0}x${window.screen?.colorDepth ?? 0}`;
  const ua = navigator.userAgent || '';
  const lang = navigator.language || '';
  const cores = String(navigator.hardwareConcurrency ?? 0);
  const platform = navigator.platform || '';
  const canvasSig = getCanvasSignature();

  const rawMaterial = [canvasSig, screenInfo, tz, ua, lang, cores, platform].join('|');
  const hash = await sha256Hex(rawMaterial);
  const fp = `fp_${hash}`;

  try {
    localStorage.setItem(FP_STORAGE_KEY, fp);
  } catch {
    // Storage may be restricted in private mode
  }

  return fp;
}
