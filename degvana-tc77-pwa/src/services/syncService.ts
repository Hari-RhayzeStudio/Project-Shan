import { RETAIN_LOCAL_PHOTOS_AFTER_RECEIPT } from '../config/photoSlots';
import type { CaptureRecord } from '../types';
import {
  deletePhotoBlob,
  getAllCaptures,
  getCaptureByBarcode,
  getPhotoBlob,
  updateCaptureRecord,
} from './localDatabase';
import { shanApiMock } from './shanApi.mock';

const activeBarcodes = new Set<string>();

export async function syncCapture(
  barcode: string,
  onProgress?: (updated: CaptureRecord) => void
): Promise<CaptureRecord | undefined> {
  if (activeBarcodes.has(barcode)) return getCaptureByBarcode(barcode);
  activeBarcodes.add(barcode);

  try {
    const record = await getCaptureByBarcode(barcode);
    if (!record) return undefined;

    const slotIds = Object.keys(record.photos);

    for (const slotId of slotIds) {
      const slot = record.photos[slotId];

      // Never re-upload already confirmed photos
      if (slot.status === 'confirmed') continue;

      const storedBlob = await getPhotoBlob(barcode, slotId);
      if (!storedBlob) {
        slot.status = 'failed';
        slot.errorMessage = 'Local image file missing.';
        slot.updatedAt = new Date().toISOString();
        await updateCaptureRecord(record);
        onProgress?.({ ...record });
        continue;
      }

      slot.status = 'uploading';
      slot.errorMessage = undefined;
      slot.updatedAt = new Date().toISOString();
      await updateCaptureRecord(record);
      onProgress?.({ ...record });

      try {
        const receipt = await shanApiMock.uploadPhoto({
          barcode: record.barcode,
          slotId,
          operatorId: record.operatorId,
          fileName: storedBlob.fileName,
          mimeType: storedBlob.mimeType,
          fileSize: storedBlob.blob.size,
          blob: storedBlob.blob,
        });

        if (receipt.acknowledged) {
          slot.status = 'confirmed';
          slot.receiptId = receipt.receiptId;
          slot.errorMessage = undefined;
          slot.updatedAt = receipt.receivedAt;

          // Delete local photo Blob only after confirmed receipt and if retention is not required
          if (!RETAIN_LOCAL_PHOTOS_AFTER_RECEIPT) {
            await deletePhotoBlob(barcode, slotId);
            slot.localBlobDeleted = true;
          }
        } else {
          slot.status = 'failed';
          slot.errorMessage = 'Server did not acknowledge receipt.';
          slot.updatedAt = new Date().toISOString();
        }
      } catch (err) {
        slot.status = 'failed';
        slot.errorMessage = err instanceof Error ? err.message : 'Upload failed.';
        slot.updatedAt = new Date().toISOString();
      }

      await updateCaptureRecord(record);
      onProgress?.({ ...record });
    }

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
    const hasPendingOrFailed = Object.values(record.photos).some(
      (p) => p.status === 'pending' || p.status === 'failed'
    );
    if (hasPendingOrFailed) {
      await syncCapture(record.barcode, onProgress);
    }
  }
}