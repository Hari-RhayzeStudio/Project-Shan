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
  idempotentReplay?: boolean;
}

export type ShanErrorCode = 'NETWORK' | 400 | 409 | 422 | 503;

export class ShanApiError extends Error {
  code: ShanErrorCode;
  constructor(code: ShanErrorCode, message: string) {
    super(message);
    this.name = 'ShanApiError';
    this.code = code;
  }
}

export interface SubmitOptions {
  forceOutcome?: 'NONE' | 'NETWORK' | '503';
  skipDelay?: boolean;
}

export interface ShanApiClient {
  submitCaptureMultipart(
    formData: FormData,
    options?: SubmitOptions
  ): Promise<ShanCaptureReceiptResponse>;
}

const STORAGE_KEY = 'shan_mock_accepted_captures_v1';

interface StoredAcceptedCapture {
  fingerprint: string;
  receipt: ShanCaptureReceiptResponse;
}

let simulatedFailureRate = 0.25;

// Load persisted receipts from localStorage so retries after page reload return the same receipt
function loadPersistedReceipts(): Map<string, StoredAcceptedCapture> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return new Map();
    const parsed = JSON.parse(raw) as Record<string, StoredAcceptedCapture>;
    return new Map(Object.entries(parsed));
  } catch {
    return new Map();
  }
}

function savePersistedReceipts(map: Map<string, StoredAcceptedCapture>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(map)));
  } catch {
    // Ignore storage quota errors in mock
  }
}

let acceptedCaptures = loadPersistedReceipts();

/** Simulates a full page reload by discarding in-memory state and re-reading localStorage. */
export function reloadMockServerMemory(): void {
  acceptedCaptures = loadPersistedReceipts();
}

/** Removes a single synthetic test capture from the mock server store. */
export function clearMockServerReceipt(captureId: string): void {
  acceptedCaptures.delete(captureId);
  savePersistedReceipts(acceptedCaptures);
}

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
  async submitCaptureMultipart(
    formData: FormData,
    options?: SubmitOptions
  ): Promise<ShanCaptureReceiptResponse> {
    if (options?.forceOutcome === 'NETWORK' || !navigator.onLine) {
      throw new ShanApiError('NETWORK', 'Network connection lost. Capture returned to QUEUED.');
    }

    // 1. Inspect all multipart FormData entries (expecting 1 'capture' + 6 'photo_{photo_id}')
    const entries = Array.from(formData.entries());
    const partCount = entries.length;

    const captureEntry = formData.get('capture');
    if (!(captureEntry instanceof Blob)) {
      throw new ShanApiError(400, '400 Bad Request: Missing JSON multipart part named "capture".');
    }

    let manifest: CaptureManifest;
    try {
      const rawJson = await captureEntry.text();
      manifest = JSON.parse(rawJson) as CaptureManifest;
    } catch {
      throw new ShanApiError(400, '400 Bad Request: "capture" part is not valid JSON.');
    }

    // 2. Extract all photo_{photo_id} file parts
    const fileParts = new Map<string, Blob>();
    for (const [fieldName, value] of entries) {
      if (fieldName === 'capture') continue;

      if (!fieldName.startsWith('photo_')) {
        throw new ShanApiError(
          400,
          `400 Bad Request: Unexpected multipart field "${fieldName}". Expected "photo_{photo_id}".`
        );
      }
      if (!(value instanceof Blob)) {
        throw new ShanApiError(400, `400 Bad Request: Part "${fieldName}" must be a binary image Blob.`);
      }

      const photoId = fieldName.slice('photo_'.length);
      if (fileParts.has(photoId)) {
        throw new ShanApiError(400, `400 Bad Request: Duplicate multipart file part "${fieldName}".`);
      }
      fileParts.set(photoId, value);
    }

    // 3. Enforce exact 7-part bundle (1 capture JSON + 6 original photos)
    if (manifest.photos.length !== 6 || fileParts.size !== 6 || partCount !== 7) {
      throw new ShanApiError(
        422,
        `422 Unprocessable Entity: Expected 7 multipart parts (1 capture + 6 photos), received ${partCount}.`
      );
    }

    // 4. Server-side validation: manifest schema + exact 1-to-1 Blob size, MIME, and SHA-256
    const validation = await validateCaptureManifestAndFiles(manifest, fileParts);
    if (!validation.valid) {
      throw new ShanApiError(422, `422 Unprocessable Entity: ${validation.errors[0]}`);
    }

    // 5. Persistent Idempotency & 409 Conflict check
    const fingerprint = buildCaptureFingerprint(manifest);
    const existing = acceptedCaptures.get(manifest.capture_id);
    if (existing) {
      if (existing.fingerprint !== fingerprint) {
        throw new ShanApiError(
          409,
          `409 Conflict: capture_id ${manifest.capture_id} was already accepted with different photo content.`
        );
      }
      return { ...existing.receipt, idempotentReplay: true };
    }

    // Simulate network latency
    if (!options?.skipDelay) {
      await new Promise((resolve) => setTimeout(resolve, 400 + Math.random() * 300));
    }

    if (
      options?.forceOutcome === '503' ||
      (!options?.forceOutcome && Math.random() < simulatedFailureRate)
    ) {
      throw new ShanApiError(
        503,
        `503 Service Unavailable: Simulated Shan server unavailable for capture ${manifest.capture_id.slice(0, 8)}`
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
      idempotentReplay: false,
    };

    acceptedCaptures.set(manifest.capture_id, { fingerprint, receipt });
    savePersistedReceipts(acceptedCaptures);

    return receipt;
  },
};