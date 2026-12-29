import type { CaptureManifest } from '../types';
import { validateCaptureManifestAndFiles } from './manifestService';

export interface ShanCaptureReceiptResponse {
  acknowledged: boolean;
  status: 'ACKNOWLEDGED';
  receiptId: string;
  captureId: string;
  receivedAt: string;
  partCount: number;
  photoCount: number;
}

export interface ShanApiClient {
  submitCaptureMultipart(formData: FormData): Promise<ShanCaptureReceiptResponse>;
}

let simulatedFailureRate = 0.25;

// Tracks accepted captures by capture_id -> { fingerprint, receipt } for idempotency & conflict checks
const acceptedCaptures = new Map<
  string,
  { fingerprint: string; receipt: ShanCaptureReceiptResponse }
>();

export function setSimulatedFailureRate(rate: number): void {
  simulatedFailureRate = Math.max(0, Math.min(1, rate));
}

export function getSimulatedFailureRate(): number {
  return simulatedFailureRate;
}

function buildCaptureFingerprint(manifest: CaptureManifest): string {
  const sortedPhotos = [...manifest.photos]
    .sort((a, b) => a.photo_id.localeCompare(b.photo_id))
    .map((p) => `${p.photo_id}:${p.sha256}:${p.byte_count}:${p.view}`);
  return `${manifest.capture_id}|${manifest.gtin_normalized}|${sortedPhotos.join('|')}`;
}

export const shanApiMock: ShanApiClient = {
  async submitCaptureMultipart(formData: FormData): Promise<ShanCaptureReceiptResponse> {
    if (!navigator.onLine) {
      throw new Error('Device is offline.');
    }

    // 1. Inspect all multipart FormData entries (expecting 1 'capture' + 6 'photo_{photo_id}')
    const entries = Array.from(formData.entries());
    const partCount = entries.length;

    const captureEntry = formData.get('capture');
    if (!(captureEntry instanceof Blob)) {
      throw new Error('400 Bad Request: Missing JSON multipart part named "capture".');
    }

    let manifest: CaptureManifest;
    try {
      const rawJson = await captureEntry.text();
      manifest = JSON.parse(rawJson) as CaptureManifest;
    } catch {
      throw new Error('400 Bad Request: "capture" part is not valid JSON.');
    }

    // 2. Extract all photo_{photo_id} file parts
    const fileParts = new Map<string, Blob>();
    for (const [fieldName, value] of entries) {
      if (fieldName === 'capture') continue;

      if (!fieldName.startsWith('photo_')) {
        throw new Error(
          `400 Bad Request: Unexpected multipart field "${fieldName}". Expected "photo_{photo_id}".`
        );
      }
      if (!(value instanceof Blob)) {
        throw new Error(`400 Bad Request: Part "${fieldName}" must be a binary image Blob.`);
      }

      const photoId = fieldName.slice('photo_'.length);
      if (fileParts.has(photoId)) {
        throw new Error(`400 Bad Request: Duplicate multipart file part "${fieldName}".`);
      }
      fileParts.set(photoId, value);
    }

    // 3. Enforce exact 7-part bundle (1 capture JSON + 6 original photos)
    if (manifest.photos.length !== 6 || fileParts.size !== 6 || partCount !== 7) {
      throw new Error(
        `400 Bad Request: Expected 7 multipart parts (1 capture + 6 photos), received ${partCount} parts (${fileParts.size} photos).`
      );
    }

    // 4. Server-side validation: manifest schema + exact 1-to-1 Blob size, MIME, and SHA-256
    const validation = await validateCaptureManifestAndFiles(manifest, fileParts);
    if (!validation.valid) {
      throw new Error(`422 Unprocessable Entity: ${validation.errors[0]}`);
    }

    // 5. Idempotency & 409 Conflict check
    const fingerprint = buildCaptureFingerprint(manifest);
    const existing = acceptedCaptures.get(manifest.capture_id);
    if (existing) {
      if (existing.fingerprint !== fingerprint) {
        throw new Error(
          `409 Conflict: capture_id ${manifest.capture_id} was already accepted with different content.`
        );
      }
      // Identical retry — return the original receipt idempotently
      return existing.receipt;
    }

    // Simulate network latency
    await new Promise((resolve) => setTimeout(resolve, 600 + Math.random() * 400));

    if (Math.random() < simulatedFailureRate) {
      throw new Error(
        `503 Simulated Shan submission failure for capture ${manifest.capture_id.slice(0, 8)}`
      );
    }

    const receipt: ShanCaptureReceiptResponse = {
      acknowledged: true,
      status: 'ACKNOWLEDGED',
      receiptId: `SHAN-CAP-${manifest.capture_id.slice(0, 8).toUpperCase()}`,
      captureId: manifest.capture_id,
      receivedAt: new Date().toISOString(),
      partCount,
      photoCount: fileParts.size,
    };

    acceptedCaptures.set(manifest.capture_id, { fingerprint, receipt });

    return receipt;
  },
};