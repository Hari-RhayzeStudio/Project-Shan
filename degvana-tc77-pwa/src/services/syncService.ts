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
const BASE_BACKOFF_MS = 400;

/**
 * Recovers any capture left in SUBMITTING state if the app closed or crashed mid-upload.
 * Call this on app startup and before syncAllPending().
 */
export async function recoverInterruptedSubmissions(): Promise<number> {
  const records = await getAllCaptures();
  let recovered = 0;

  for (const record of records) {
    if (!record.isDraft && record.submissionStatus === 'SUBMITTING') {
      record.submissionStatus = 'QUEUED';
      record.submissionError = 'Previous submission was interrupted. Returned to QUEUED.';
      const now = new Date().toISOString();
      for (const slot of Object.values(record.photos)) {
        if (slot.status === 'uploading') {
          slot.status = 'pending';
          slot.updatedAt = now;
        }
      }
      await updateCaptureRecord(record);
      recovered++;
    }
  }

  return recovered;
}

export async function syncCapture(
  barcode: string,
  onProgress?: (updated: CaptureRecord) => void
): Promise<CaptureRecord | undefined> {
  if (activeBarcodes.has(barcode)) return getCaptureByBarcode(barcode);
  activeBarcodes.add(barcode);

  try {
    const record = await getCaptureByBarcode(barcode);
    if (!record || record.isDraft) return record;

    if (record.submissionStatus === 'ACKNOWLEDGED') {
      onProgress?.({ ...record });
      return record;
    }

    // Device offline -> keep QUEUED without failing
    if (!navigator.onLine) {
      record.submissionStatus = 'QUEUED';
      record.submissionError = 'Device is offline. Capture remains QUEUED.';
      await updateCaptureRecord(record);
      onProgress?.({ ...record });
      return record;
    }

    const manifest = record.manifest ?? buildCaptureManifest(record);
    const fileParts = new Map<string, Blob>();

    for (const slot of Object.values(record.photos)) {
      const storedBlob = await getPhotoBlob(barcode, slot.slotId);
      if (storedBlob) {
        fileParts.set(slot.photoId, storedBlob.blob);
      }
    }

    // Client-side validation (422 -> ACTION_REQUIRED)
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

    // Transition QUEUED -> SUBMITTING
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

    const formData = buildMultipartPayload(manifest, fileParts);

    // Submit with bounded exponential backoff for 503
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
        if (err instanceof ShanApiError && err.code === 503 && attempt < MAX_503_ATTEMPTS) {
          record.retryCount = attempt;
          const delayMs = BASE_BACKOFF_MS * Math.pow(2, attempt - 1); // 400ms, 800ms
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          continue;
        }
        break;
      }
    }

    // Classify failure and preserve all local files
    const failNow = new Date().toISOString();
    const errMsg = lastError instanceof Error ? lastError.message : 'Multipart submission failed.';

    if (lastError instanceof ShanApiError && lastError.code === 409) {
      record.submissionStatus = 'CONFLICT';
      record.submissionError = errMsg;
      for (const slot of Object.values(record.photos)) {
        slot.status = 'failed';
        slot.errorMessage = errMsg;
        slot.updatedAt = failNow;
      }
    } else if (lastError instanceof ShanApiError && lastError.code === 422) {
      record.submissionStatus = 'ACTION_REQUIRED';
      record.submissionError = errMsg;
      for (const slot of Object.values(record.photos)) {
        slot.status = 'failed';
        slot.errorMessage = errMsg;
        slot.updatedAt = failNow;
      }
    } else {
      // Network interruption or 503 limit reached -> return to QUEUED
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
  await recoverInterruptedSubmissions();
  if (!navigator.onLine) return;

  const records = await getAllCaptures();
  for (const record of records) {
    if (record.isDraft) continue;
    // Skip ACKNOWLEDGED, ACTION_REQUIRED (422), and CONFLICT (409)
    if (
      record.submissionStatus !== 'ACKNOWLEDGED' &&
      record.submissionStatus !== 'ACTION_REQUIRED' &&
      record.submissionStatus !== 'CONFLICT'
    ) {
      await syncCapture(record.barcode, onProgress);
    }
  }
}