import React, { useEffect, useState } from 'react';
import { PHOTO_SLOTS, REQUIRED_PHOTO_COUNT } from '../config/photoSlots';
import { buildPhotoFileName } from '../services/barcodeService';
import {
  captureOriginalImage,
  revokePreviewUrl,
  type CapturedImage,
} from '../services/cameraService';
import { makePhotoKey, saveCaptureWithPhotos } from '../services/localDatabase';
import { syncCapture } from '../services/syncService';
import type {
  CaptureRecord,
  PhotoSlotState,
  ProductCatalogItem,
  StoredPhotoBlob,
} from '../types';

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
  const [captured, setCaptured] = useState<Record<string, CapturedImage>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    return () => {
      Object.values(captured).forEach((img) => revokePreviewUrl(img.previewUrl));
    };
  }, []);

  const capturedCount = Object.keys(captured).length;
  const allCaptured = capturedCount === REQUIRED_PHOTO_COUNT;

  const handleFileSelect = (slotId: string, files: FileList | null) => {
    setError('');
    try {
      const next = captureOriginalImage(files);
      if (!next) return;

      setCaptured((prev) => {
        if (prev[slotId]) {
          revokePreviewUrl(prev[slotId].previewUrl);
        }
        return { ...prev, [slotId]: next };
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to capture image.');
    }
  };

  const handleSubmit = async () => {
    if (!allCaptured || saving) return;
    setSaving(true);
    setError('');

    try {
      const now = new Date().toISOString();
      const photosMeta: Record<string, PhotoSlotState> = {};
      const photoBlobs: StoredPhotoBlob[] = [];

      for (const slot of PHOTO_SLOTS) {
        const item = captured[slot.slotId];
        const standardizedFileName = buildPhotoFileName(
          product.brand,
          product.variant,
          slot.fileKey,
          item.file.name,
          item.file.type || 'image/jpeg'
        );

        photosMeta[slot.slotId] = {
          slotId: slot.slotId,
          label: slot.label,
          fileName: standardizedFileName,
          mimeType: item.file.type || 'image/jpeg',
          fileSize: item.file.size,
          status: 'pending',
          localBlobDeleted: false,
          updatedAt: now,
        };

        photoBlobs.push({
          id: makePhotoKey(product.barcode, slot.slotId),
          barcode: product.barcode,
          slotId: slot.slotId,
          blob: item.file,
          fileName: standardizedFileName,
          mimeType: photosMeta[slot.slotId].mimeType,
        });
      }

      const record: CaptureRecord = {
        barcode: product.barcode,
        operatorId,
        brand: product.brand,
        sku: product.sku,
        category: product.category,
        variant: product.variant,
        size: product.size,
        createdAt: now,
        photos: photosMeta,
      };

      await saveCaptureWithPhotos(record, photoBlobs);
      void syncCapture(record.barcode);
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
            <strong>{product.brand} — {product.variant}</strong> ({product.size}) • SKU: {product.sku} • <code>{product.barcode}</code>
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
          const previewFileName = item
            ? buildPhotoFileName(
                product.brand,
                product.variant,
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
                </>
              ) : (
                <div className="thumb placeholder">No Photo</div>
              )}

              <label className="btn secondary small">
                {item ? 'Retake' : 'Capture'}
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  hidden
                  onChange={(e) => {
                    handleFileSelect(slot.slotId, e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          );
        })}
      </div>

      <div className="row gap">
        <button type="button" className="btn secondary" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
        <button
          type="button"
          className="btn primary"
          onClick={() => void handleSubmit()}
          disabled={!allCaptured || saving}
        >
          {saving ? 'Saving to Device...' : 'Save & Upload All 6'}
        </button>
      </div>
    </div>
  );
};