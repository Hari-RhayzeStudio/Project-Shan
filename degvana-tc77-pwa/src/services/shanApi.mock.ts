import type { CaptureManifest } from '../types';
import { validateCaptureManifestAndFiles } from './manifestService';

export interface ShanCaptureReceiptResponse {
  acknowledged: boolean;
  simulated: true;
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

interface StoredAcceptedCapture {
  captureId: string;
  fingerprint: string;
  receipt: ShanCaptureReceiptResponse;
}

const MOCK_DB_NAME = 'shan-mock-server-db';
const MOCK_DB_VERSION = 1;
const RECEIPTS_STORE = 'accepted_captures';

let simulatedFailureRate = 0.25;

export function setSimulatedFailureRate(rate: number): void {
  simulatedFailureRate = Math.max(0, Math.min(1, rate));
}

export function getSimulatedFailureRate(): number {
  return simulatedFailureRate;
}

function openMockServerDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(MOCK_DB_NAME, MOCK_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(RECEIPTS_STORE)) {
        db.createObjectStore(RECEIPTS_STORE, { keyPath: 'captureId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getStoredReceipt(captureId: string): Promise<StoredAcceptedCapture | undefined> {
  const db = await openMockServerDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(RECEIPTS_STORE, 'readonly');
    const req = tx.objectStore(RECEIPTS_STORE).get(captureId);
    req.onsuccess = () => resolve(req.result as StoredAcceptedCapture | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function saveStoredReceipt(entry: StoredAcceptedCapture): Promise<void> {
  const db = await openMockServerDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(RECEIPTS_STORE, 'readwrite');
    tx.objectStore(RECEIPTS_STORE).put(entry);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearMockServerReceipt(captureId: string): Promise<void> {
  const db = await openMockServerDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(RECEIPTS_STORE, 'readwrite');
    tx.objectStore(RECEIPTS_STORE).delete(captureId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Accounts for all immutable Contract V1 manifest fields:
 * capture_id, created_at, barcode_raw, gtin_normalized, lookup_context,
 * and every photo's id, filename, media_type, byte_count, sha256, captured_at, and view.
 */
function buildCaptureFingerprint(manifest: CaptureManifest): string {
  const sortedPhotos = [...manifest.photos]
    .sort((a, b) => a.photo_id.localeCompare(b.photo_id))
    .map((p) => ({
      photo_id: p.photo_id,
      original_filename: p.original_filename,
      media_type: p.media_type,
      byte_count: p.byte_count,
      sha256: p.sha256,
      captured_at: p.captured_at,
      view: p.view,
    }));

  return JSON.stringify({
    capture_id: manifest.capture_id,
    created_at: manifest.created_at,
    barcode_raw: manifest.barcode_raw,
    gtin_normalized: manifest.gtin_normalized,
    lookup_context: {
      source: manifest.lookup_context?.source ?? null,
      outcome: manifest.lookup_context?.outcome ?? null,
      snapshot_version: manifest.lookup_context?.snapshot_version ?? null,
    },
    photos: sortedPhotos,
  });
}

export const shanApiMock: ShanApiClient = {
  async submitCaptureMultipart(
    formData: FormData,
    options?: SubmitOptions
  ): Promise<ShanCaptureReceiptResponse> {
    if (options?.forceOutcome === 'NETWORK' || !navigator.onLine) {
      throw new ShanApiError('NETWORK', 'Network connection lost. Capture returned to QUEUED.');
    }

    const entries = Array.from(formData.entries());
    const partCount = entries.length;

    const captureEntry = formData.get('capture');
    if (!(captureEntry instanceof Blob)) {
      throw new ShanApiError(400, '400 Bad Request: Missing JSON multipart part named "capture".');
    }

    let manifest: CaptureManifest;
    try {
      manifest = JSON.parse(await captureEntry.text()) as CaptureManifest;
    } catch {
      throw new ShanApiError(400, '400 Bad Request: "capture" part is not valid JSON.');
    }

    const fileParts = new Map<string, Blob>();
    for (const [fieldName, value] of entries) {
      if (fieldName === 'capture') continue;
      if (!fieldName.startsWith('photo_')) {
        throw new ShanApiError(400, `400 Bad Request: Unexpected part "${fieldName}".`);
      }
      if (!(value instanceof Blob)) {
        throw new ShanApiError(400, `400 Bad Request: Part "${fieldName}" must be a Blob.`);
      }
      const photoId = fieldName.slice('photo_'.length);
      if (fileParts.has(photoId)) {
        throw new ShanApiError(400, `400 Bad Request: Duplicate part "${fieldName}".`);
      }
      fileParts.set(photoId, value);
    }

    if (manifest.photos.length !== 6 || fileParts.size !== 6 || partCount !== 7) {
      throw new ShanApiError(
        422,
        `422 Unprocessable Entity: Expected 7 multipart parts (1 capture + 6 photos), received ${partCount}.`
      );
    }

    const validation = await validateCaptureManifestAndFiles(manifest, fileParts);
    if (!validation.valid) {
      throw new ShanApiError(422, `422 Unprocessable Entity: ${validation.errors[0]}`);
    }

    // Persistent IndexedDB Idempotency & 409 Conflict check
    const fingerprint = buildCaptureFingerprint(manifest);
    const existing = await getStoredReceipt(manifest.capture_id);
    if (existing) {
      if (existing.fingerprint !== fingerprint) {
        throw new ShanApiError(
          409,
          `409 Conflict: capture_id ${manifest.capture_id} was already accepted with different content.`
        );
      }
      return { ...existing.receipt, idempotentReplay: true };
    }

    if (!options?.skipDelay) {
      await new Promise((resolve) => setTimeout(resolve, 400 + Math.random() * 300));
    }

    if (
      options?.forceOutcome === '503' ||
      (!options?.forceOutcome && Math.random() < simulatedFailureRate)
    ) {
      throw new ShanApiError(
        503,
        `503 Service Unavailable: Simulated Shan server unavailable for ${manifest.capture_id.slice(0, 8)}`
      );
    }

    const receipt: ShanCaptureReceiptResponse = {
      acknowledged: true,
      simulated: true,
      status: 'ACKNOWLEDGED',
      receiptId: `SIMULATED-SHAN-CAP-${manifest.capture_id.slice(0, 8).toUpperCase()}`,
      captureId: manifest.capture_id,
      receivedAt: new Date().toISOString(),
      partCount,
      photoCount: fileParts.size,
      idempotentReplay: false,
    };

    await saveStoredReceipt({
      captureId: manifest.capture_id,
      fingerprint,
      receipt,
    });

    return receipt;
  },
};