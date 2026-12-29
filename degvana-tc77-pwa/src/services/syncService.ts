import { RETAIN_LOCAL_PHOTOS_AFTER_RECEIPT } from '../config/photoSlots';
import type { CaptureRecord } from '../types';
import {
  deletePhotoBlob,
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
import { shanApiMock } from './shanApi.mock';

const activeBarcodes = new Set<string>();

export async function syncCapture(
  barcode: string,
  onProgress?: (updated: CaptureRecord) => void
): Promise<CaptureRecord | undefined> {
  console.log('[syncCapture] start:', barcode, 'active:', activeBarcodes.has(barcode));
  if (activeBarcodes.has(barcode)) return getCaptureByBarcode(barcode);
  activeBarcodes.add(barcode);

  try {
    const record = await getCaptureByBarcode(barcode);
    console.log('[syncCapture] loaded record:', {
      found: !!record,
      isDraft: record?.isDraft,
      submissionStatus: record?.submissionStatus,
      photoCount: record ? Object.keys(record.photos).length : 0,
    });
    if (!record || record.isDraft) return record;

    if (record.submissionStatus === 'ACKNOWLEDGED') {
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
    console.log('[syncCapture] loaded blobs:', fileParts.size);

    const validation = await validateCaptureManifestAndFiles(manifest, fileParts);
    console.log('[syncCapture] validation:', validation);
    if (!validation.valid) {
      const errMsg = `Validation failed: ${validation.errors[0]}`;
      const now = new Date().toISOString();
      record.submissionStatus = 'FAILED';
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

    // Mark as submitting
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

    // 3. Build 7-part FormData (1 'capture' JSON + 6 'photo_{photo_id}' Blobs)
    const formData = buildMultipartPayload(manifest, fileParts);

    // 4. Submit single multipart request to simulated Shan endpoint
    try {
      const receipt = await shanApiMock.submitCaptureMultipart(formData);

      if (receipt.acknowledged) {
        record.submissionStatus = 'ACKNOWLEDGED';
        record.receiptId = receipt.receiptId;
        record.acknowledgedAt = receipt.receivedAt;
        record.submissionError = undefined;

        for (const [slotId, slot] of Object.entries(record.photos)) {
          slot.status = 'confirmed';
          slot.receiptId = receipt.receiptId;
          slot.errorMessage = undefined;
          slot.updatedAt = receipt.receivedAt;

          if (!RETAIN_LOCAL_PHOTOS_AFTER_RECEIPT) {
            await deletePhotoBlob(barcode, slotId);
            slot.localBlobDeleted = true;
          }
        }
      } else {
        throw new Error('Simulated endpoint did not acknowledge capture.');
      }
    } catch (err) {
      // Preserve all local files and queue data on failure
      const errMsg = err instanceof Error ? err.message : 'Multipart submission failed.';
      const failNow = new Date().toISOString();
      record.submissionStatus = 'FAILED';
      record.submissionError = errMsg;

      for (const slot of Object.values(record.photos)) {
        slot.status = 'failed';
        slot.errorMessage = errMsg;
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
    if (record.submissionStatus !== 'ACKNOWLEDGED') {
      await syncCapture(record.barcode, onProgress);
    }
  }
}