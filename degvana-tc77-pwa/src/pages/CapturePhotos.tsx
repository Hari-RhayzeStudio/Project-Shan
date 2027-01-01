import React, { useEffect, useRef, useState } from 'react';
import { PHOTO_SLOTS, REQUIRED_PHOTO_COUNT } from '../config/photoSlots';
import { buildPhotoFileName } from '../services/barcodeService';
import {
  captureOriginalImage,
  revokePreviewUrl,
  type CapturedImage,
} from '../services/cameraService';
import { generateId } from '../services/captureIdentity';
import { calculateSHA256 } from '../services/imageHash';
import {
  getCaptureByBarcode,
  getPhotoBlob,
  makePhotoKey,
  saveCaptureWithPhotos,
} from '../services/localDatabase';
import { buildCaptureManifest } from '../services/manifestService';
import { syncCapture } from '../services/syncService';
import type {
  CaptureRecord,
  PhotoSlotState,
  ProductCatalogItem,
  StoredPhotoBlob,
} from '../types';

interface CapturedSlotItem extends CapturedImage {
  photoId: string;
  sha256: string;
  capturedAt: string;
}

interface CapturePhotosProps {
  operatorId: string;
  product: ProductCatalogItem;
  onComplete: () => void;
  onCancel: () => void;
}

export const CapturePhotos: React.FC<CapturePhotosProps> = ({
  operatorId,
  product,
  onComplete,
  onCancel,
}) => {
  const captureIdRef = useRef<string>(generateId());
  const [captured, setCaptured] = useState<Record<string, CapturedSlotItem>>({});
  const [hashingSlot, setHashingSlot] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Restore existing captureId and any saved draft photos + IDs + hashes
  useEffect(() => {
    let active = true;
    const loadedUrls: string[] = [];

    const loadDraft = async () => {
      const existingRecord = await getCaptureByBarcode(product.barcode);
      if (existingRecord?.captureId && active) {
        captureIdRef.current = existingRecord.captureId;
      }

      const restored: Record<string, CapturedSlotItem> = {};
      for (const slot of PHOTO_SLOTS) {
        const stored = await getPhotoBlob(product.barcode, slot.slotId);
        if (stored && active) {
          const existingMeta = existingRecord?.photos[slot.slotId];
          const file = new File([stored.blob], stored.fileName, {
            type: stored.mimeType,
          });
          const previewUrl = URL.createObjectURL(file);
          loadedUrls.push(previewUrl);

          restored[slot.slotId] = {
            file,
            previewUrl,
            photoId: existingMeta?.photoId || generateId(),
            sha256: existingMeta?.sha256 || (await calculateSHA256(file)),
            capturedAt: existingMeta?.capturedAt || new Date().toISOString(),
          };
        }
      }

      if (active && Object.keys(restored).length > 0) {
        setCaptured(restored);
      }
    };

    void loadDraft();

    return () => {
      active = false;
      loadedUrls.forEach((url) => revokePreviewUrl(url));
    };
  }, [product.barcode]);

  const capturedCount = Object.keys(captured).length;
  const allCaptured = capturedCount === REQUIRED_PHOTO_COUNT;

  const handleFileSelect = async (slotId: string, files: FileList | null) => {
    setError('');
    try {
      const next = captureOriginalImage(files);
      if (!next) return;

      setHashingSlot(slotId);
      const sha256 = await calculateSHA256(next.file);
      const photoId = generateId();
      const capturedAt = new Date().toISOString();

      setCaptured((prev) => {
        if (prev[slotId]) {
          revokePreviewUrl(prev[slotId].previewUrl);
        }
        return {
          ...prev,
          [slotId]: { ...next, photoId, sha256, capturedAt },
        };
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to capture or hash image.');
    } finally {
      setHashingSlot(null);
    }
  };

  const persistCapture = async (asDraft: boolean) => {
    if (saving || hashingSlot) return;
    if (!asDraft && !allCaptured) return;

    setSaving(true);
    setError('');

    try {
      const now = new Date().toISOString();
      const photosMeta: Record<string, PhotoSlotState> = {};
      const photoBlobs: StoredPhotoBlob[] = [];

      for (const slot of PHOTO_SLOTS) {
        const item = captured[slot.slotId];
        if (!item) continue;

        const standardizedFileName = buildPhotoFileName(
          product.name,
          product.description,
          slot.fileKey,
          item.file.name,
          item.file.type || 'image/jpeg'
        );

        photosMeta[slot.slotId] = {
          photoId: item.photoId,
          slotId: slot.slotId,
          view: slot.view, // Approved uppercase Contract V1 enum
          label: slot.label,
          fileName: standardizedFileName,
          mimeType: item.file.type || 'image/jpeg',
          fileSize: item.file.size,
          sha256: item.sha256,
          capturedAt: item.capturedAt,
          status: 'pending',
          localBlobDeleted: false,
          updatedAt: now,
        };

        photoBlobs.push({
          id: makePhotoKey(product.barcode, slot.slotId),
          barcode: product.barcode,
          slotId: slot.slotId,
          blob: item.file, // Original unmodified File/Blob
          fileName: standardizedFileName,
          mimeType: photosMeta[slot.slotId].mimeType,
        });
      }

      const record: CaptureRecord = {
        captureId: captureIdRef.current,
        barcode: product.barcode,
        operatorId,
        name: product.name,
        description: product.description,
        netWt: product.netWt,
        lookupSource: product.lookupSource ?? 'NOT_LOOKED_UP',
        lookupOutcome: product.lookupOutcome ?? null,
        createdAt: now,
        isDraft: asDraft,
        submissionStatus: asDraft ? 'LOCAL_DRAFT' : 'QUEUED',
        photos: photosMeta,
      };

      // Freeze the manifest on final submit so retries always reuse the exact same payload
      if (!asDraft) {
        record.manifest = buildCaptureManifest(record);
      }

      await saveCaptureWithPhotos(record, photoBlobs);

      if (!asDraft) {
        void syncCapture(record.barcode);
      }

      onComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save capture.');
      setSaving(false);
    }
  };

  return (
    <div className="card stack">
      <div className="row between wrap gap">
        <div>
          <h2>Capture 6 Original Photos</h2>
          <div className="muted">
            <strong>{product.name} — {product.description}</strong> • Net Wt.: {product.netWt} •{' '}
            <code>{product.barcode}</code>
          </div>
          <div className="muted small-text">
            Capture ID: <code>{captureIdRef.current}</code>
          </div>
        </div>
        <span className="badge">
          {capturedCount} / {REQUIRED_PHOTO_COUNT}
        </span>
      </div>

      {error && <div className="alert error">{error}</div>}

      <div className="slot-grid">
        {PHOTO_SLOTS.map((slot) => {
          const item = captured[slot.slotId];
          const isHashing = hashingSlot === slot.slotId;
          const previewFileName = item
            ? buildPhotoFileName(
                product.name,
                product.description,
                slot.fileKey,
                item.file.name,
                item.file.type
              )
            : '';

          return (
            <div key={slot.slotId} className="slot-card">
              <div className="slot-title">{slot.label}</div>

              {item ? (
                <>
                  <img src={item.previewUrl} alt={slot.label} className="thumb" />
                  <div className="file-meta" title={previewFileName}>
                    {previewFileName} ({(item.file.size / 1024 / 1024).toFixed(2)} MB)
                  </div>
                  <div className="file-meta" title={`SHA-256: ${item.sha256}`}>
                    SHA-256: <code>{item.sha256.slice(0, 12)}...</code>
                  </div>
                </>
              ) : (
                <div className="thumb placeholder">
                  {isHashing ? 'Calculating SHA-256...' : 'No Photo'}
                </div>
              )}

              <label className="btn secondary small">
                {isHashing ? 'Hashing...' : item ? 'Retake' : 'Capture'}
                <input
                  type="file"
                  accept="image/jpeg,image/png"
                  capture="environment"
                  hidden
                  disabled={!!hashingSlot || saving}
                  onChange={(e) => {
                    void handleFileSelect(slot.slotId, e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          );
        })}
      </div>

      <div className="row wrap gap">
        <button type="button" className="btn secondary" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
        <button
          type="button"
          className="btn secondary"
          onClick={() => void persistCapture(true)}
          disabled={saving || !!hashingSlot}
        >
          {saving ? 'Saving...' : 'Save as Draft'}
        </button>
        <button
          type="button"
          className="btn primary"
          onClick={() => void persistCapture(false)}
          disabled={!allCaptured || saving || !!hashingSlot}
        >
          {saving ? 'Saving to Device...' : 'Save & Upload All 6'}
        </button>
      </div>
    </div>
  );
};