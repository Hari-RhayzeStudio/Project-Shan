import type { CaptureRecord } from '../types';
import {
  getAllCaptures,
  getCaptureByBarcode,
  getPhotoBlob,
  updateCaptureRecord,
} from './localDatabase';
import {
  buildCaptureManifest,
  buildMultipartPayload,
  validateCaptureManifestAndFiles,
} from './manifestService';
import { ShanApiError, shanApiMock } from './shanApi.mock';

const activeBarcodes = new Set<string>();
export const MAX_503_ATTEMPTS = 3;
const BASE_BACKOFF_MS = 350;

export async function syncCapture(
  barcode: string,
  onProgress?: (updated: CaptureRecord) => void
): Promise<CaptureRecord | undefined> {
  if (activeBarcodes.has(barcode)) return getCaptureByBarcode(barcode);
  activeBarcodes.add(barcode);

  try {
    const record = await getCaptureByBarcode(barcode);
    if (!record || record.isDraft) return record;

    // Already acknowledged — sync UI state and exit
    if (record.submissionStatus === 'ACKNOWLEDGED') {
      onProgress?.({ ...record });
      return record;
    }

    // 1. Read frozen manifest + all 6 original Blobs from IndexedDB
    const manifest = record.manifest ?? buildCaptureManifest(record);
    const fileParts = new Map<string, Blob>();

    for (const slot of Object.values(record.photos)) {
      const storedBlob = await getPhotoBlob(barcode, slot.slotId);
      if (storedBlob) {
        fileParts.set(slot.photoId, storedBlob.blob);
      }
    }

    // 2. Client-side validation (422 equivalent -> ACTION_REQUIRED)
    const validation = await validateCaptureManifestAndFiles(manifest, fileParts);
    if (!validation.valid) {
      const errMsg = `Validation failed (422): ${validation.errors[0]}`;
      const now = new Date().toISOString();
      record.submissionStatus = 'ACTION_REQUIRED';
      record.submissionError = errMsg;
      for (const slot of Object.values(record.photos)) {
        slot.status = 'failed';
        slot.errorMessage = errMsg;
        slot.updatedAt = now;
      }
      await updateCaptureRecord(record);
      onProgress?.({ ...record });
      return record;
    }

    // 3. Transition QUEUED -> SUBMITTING
    const startNow = new Date().toISOString();
    record.submissionStatus = 'SUBMITTING';
    record.submissionError = undefined;
    for (const slot of Object.values(record.photos)) {
      slot.status = 'uploading';
      slot.errorMessage = undefined;
      slot.updatedAt = startNow;
    }
    await updateCaptureRecord(record);
    onProgress?.({ ...record });

    // 4. Build 7-part FormData (1 'capture' JSON + 6 'photo_{photo_id}' Blobs)
    const formData = buildMultipartPayload(manifest, fileParts);

    // 5. Submit with bounded retry for 503 Service Unavailable
    let lastError: unknown;
    for (let attempt = 1; attempt <= MAX_503_ATTEMPTS; attempt++) {
      try {
        const receipt = await shanApiMock.submitCaptureMultipart(formData);

        if (receipt.acknowledged) {
          record.submissionStatus = 'ACKNOWLEDGED';
          record.receiptId = receipt.receiptId;
          record.acknowledgedAt = receipt.receivedAt;
          record.submissionError = undefined;
          record.retryCount = attempt - 1;

          // Original photos are intentionally retained after acknowledgement
          for (const slot of Object.values(record.photos)) {
            slot.status = 'confirmed';
            slot.receiptId = receipt.receiptId;
            slot.errorMessage = undefined;
            slot.updatedAt = receipt.receivedAt;
          }

          await updateCaptureRecord(record);
          onProgress?.({ ...record });
          return record;
        }
      } catch (err) {
        lastError = err;

        // Only retry automatically on 503 (Server Unavailable)
        if (err instanceof ShanApiError && err.code === 503 && attempt < MAX_503_ATTEMPTS) {
          record.retryCount = attempt;
          await new Promise((resolve) => setTimeout(resolve, BASE_BACKOFF_MS * attempt));
          continue;
        }

        break;
      }
    }

    // 6. Classify final failure and preserve all local files
    const failNow = new Date().toISOString();
    const errMsg = lastError instanceof Error ? lastError.message : 'Multipart submission failed.';

    if (lastError instanceof ShanApiError && (lastError.code === 422 || lastError.code === 409)) {
      record.submissionStatus = 'ACTION_REQUIRED';
      record.submissionError = errMsg;
      for (const slot of Object.values(record.photos)) {
        slot.status = 'failed';
        slot.errorMessage = errMsg;
        slot.updatedAt = failNow;
      }
    } else {
      // Network failure or 503 retries exhausted -> return safely to QUEUED
      record.submissionStatus = 'QUEUED';
      record.submissionError =
        lastError instanceof ShanApiError && lastError.code === 503
          ? `${errMsg} (after ${MAX_503_ATTEMPTS} bounded attempts — returned to QUEUED)`
          : errMsg;
      for (const slot of Object.values(record.photos)) {
        slot.status = 'pending';
        slot.errorMessage = record.submissionError;
        slot.updatedAt = failNow;
      }
    }

    await updateCaptureRecord(record);
    onProgress?.({ ...record });
    return record;
  } finally {
    activeBarcodes.delete(barcode);
  }
}

export async function syncAllPending(
  onProgress?: (updated: CaptureRecord) => void
): Promise<void> {
  if (!navigator.onLine) return;
  const records = await getAllCaptures();

  for (const record of records) {
    if (record.isDraft) continue;
    // Skip ACKNOWLEDGED and ACTION_REQUIRED (validation errors need operator fix)
    if (
      record.submissionStatus !== 'ACKNOWLEDGED' &&
      record.submissionStatus !== 'ACTION_REQUIRED'
    ) {
      await syncCapture(record.barcode, onProgress);
    }
  }
}