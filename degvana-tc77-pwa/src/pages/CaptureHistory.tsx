import React, { useEffect, useState } from 'react';
import {
  clearAllCaptures,
  deleteCaptureRecord,
  getAllCaptures,
  getPhotoBlob,
} from '../services/localDatabase';
import { getSimulatedFailureRate, setSimulatedFailureRate } from '../services/shanApi.mock';
import { syncAllPending, syncCapture } from '../services/syncService';
import type { CaptureRecord } from '../types';

interface PreviewState {
  url: string;
  label: string;
  fileName: string;
}

export const CaptureHistory: React.FC = () => {
  const [records, setRecords] = useState<CaptureRecord[]>([]);
  const [expandedBarcodes, setExpandedBarcodes] = useState<Record<string, boolean>>({});
  const [syncing, setSyncing] = useState(false);
  const [failRate, setFailRate] = useState(getSimulatedFailureRate());
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [previewError, setPreviewError] = useState('');

  const loadRecords = async () => {
    const all = await getAllCaptures();
    setRecords(all);
  };

  useEffect(() => {
    void loadRecords();
  }, []);

  // Clean up object URL when modal closes or component unmounts
  useEffect(() => {
    return () => {
      if (preview?.url) {
        URL.revokeObjectURL(preview.url);
      }
    };
  }, [preview]);

  const openPhotoPreview = async (
    barcode: string,
    slotId: string,
    label: string,
    fileName: string
  ) => {
    setPreviewError('');
    try {
      const stored = await getPhotoBlob(barcode, slotId);
      if (!stored) {
        setPreviewError(`Local image for ${label} is no longer on this device.`);
        return;
      }
      const url = URL.createObjectURL(stored.blob);
      setPreview({ url, label, fileName });
    } catch {
      setPreviewError('Could not load image from local storage.');
    }
  };

  const closePhotoPreview = () => {
    if (preview?.url) {
      URL.revokeObjectURL(preview.url);
    }
    setPreview(null);
  };

  const toggleExpand = (barcode: string) => {
    setExpandedBarcodes((prev) => ({ ...prev, [barcode]: !prev[barcode] }));
  };

  const handleProgress = (updated: CaptureRecord) => {
    setRecords((prev) =>
      prev.map((r) => (r.barcode === updated.barcode ? updated : r))
    );
  };

  const handleRetryRecord = async (barcode: string) => {
    setSyncing(true);
    await syncCapture(barcode, handleProgress);
    setSyncing(false);
  };

  const handleSyncAll = async () => {
    setSyncing(true);
    await syncAllPending(handleProgress);
    await loadRecords();
    setSyncing(false);
  };

  const handleDeleteRecord = async (barcode: string) => {
    if (!window.confirm(`Delete record for barcode ${barcode}?`)) return;
    await deleteCaptureRecord(barcode);
    setRecords((prev) => prev.filter((r) => r.barcode !== barcode));
  };

  const handleClearAll = async () => {
    if (!window.confirm('Delete ALL local capture records from this device?')) return;
    await clearAllCaptures();
    setRecords([]);
  };

  const handleFailRateChange = (val: number) => {
    setFailRate(val);
    setSimulatedFailureRate(val);
  };

  const fullySyncedCount = records.filter((r) =>
    Object.values(r.photos).every((p) => p.status === 'confirmed')
  ).length;
  const needsAttentionCount = records.length - fullySyncedCount;

  return (
    <div className="stack">
      <div className="card stack">
        <div className="row between wrap gap">
          <div>
            <h2>Capture History</h2>
            <p className="muted">All captured products and per-photo sync status.</p>
          </div>

          <div className="row gap">
            <button
              type="button"
              className="btn secondary small"
              onClick={() => void handleClearAll()}
              disabled={syncing || records.length === 0}
            >
              Clear All
            </button>
            <button
              type="button"
              className="btn primary small"
              onClick={() => void handleSyncAll()}
              disabled={syncing || needsAttentionCount === 0}
            >
              {syncing ? 'Syncing...' : 'Sync / Retry All'}
            </button>
          </div>
        </div>

        <div className="summary-strip">
          <div className="stat-box">
            <span className="stat-value">{records.length}</span>
            <span className="stat-label">Total Products</span>
          </div>
          <div className="stat-box">
            <span className="stat-value synced">{fullySyncedCount}</span>
            <span className="stat-label">Fully Synced</span>
          </div>
          <div className="stat-box">
            <span className="stat-value pending">{needsAttentionCount}</span>
            <span className="stat-label">Pending / Failed</span>
          </div>
        </div>

        <div className="row between wrap gap small-text muted">
          <span>Demo Controls (Mock Shan):</span>
          <label className="row gap">
            <span>Mock Fail Rate:</span>
            <select
              value={failRate}
              onChange={(e) => handleFailRateChange(Number(e.target.value))}
            >
              <option value={0}>0% (Always Succeed)</option>
              <option value={0.25}>25% (Default)</option>
              <option value={0.5}>50% (Stress Test)</option>
              <option value={1}>100% (All Fail)</option>
            </select>
          </label>
        </div>

        {previewError && <div className="alert error">{previewError}</div>}
      </div>

      {records.length === 0 ? (
        <div className="card muted">No products captured on this device yet.</div>
      ) : (
        records.map((rec) => {
          const photos = Object.values(rec.photos);
          const confirmedCount = photos.filter((p) => p.status === 'confirmed').length;
          const failedCount = photos.filter((p) => p.status === 'failed').length;
          const isComplete = confirmedCount === photos.length;
          const isExpanded = !!expandedBarcodes[rec.barcode];
          const progressPct = Math.round((confirmedCount / photos.length) * 100);

          return (
            <div key={rec.barcode} className="card history-card stack">
              <div className="row between wrap gap">
                <div>
                  <div className="product-title">
                    {rec.brand} — {rec.variant} ({rec.size})
                  </div>
                  <div className="muted small-text">
                    Barcode: <code>{rec.barcode}</code> • SKU: {rec.sku} • Category: {rec.category}
                  </div>
                  <div className="muted small-text">
                    Operator: {rec.operatorId} • {new Date(rec.createdAt).toLocaleString()}
                  </div>
                </div>

                <span
                  className={`pill ${
                    isComplete ? 'confirmed' : failedCount > 0 ? 'failed' : 'pending'
                  }`}
                >
                  {isComplete
                    ? 'SYNCED (6/6)'
                    : failedCount > 0
                      ? `${failedCount} FAILED`
                      : `${confirmedCount}/6 SYNCED`}
                </span>
              </div>

              <div className="progress-track">
                <div
                  className={`progress-fill ${isComplete ? 'complete' : ''}`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>

              <div className="row between wrap gap">
                <div className="row gap">
                  <button
                    type="button"
                    className="btn secondary small"
                    onClick={() => toggleExpand(rec.barcode)}
                  >
                    {isExpanded ? 'Hide Photo Details' : `Show Photo Details (${photos.length})`}
                  </button>
                  <button
                    type="button"
                    className="btn secondary small"
                    onClick={() => void handleDeleteRecord(rec.barcode)}
                    disabled={syncing}
                  >
                    Delete
                  </button>
                </div>

                {!isComplete && (
                  <button
                    type="button"
                    className="btn primary small"
                    onClick={() => void handleRetryRecord(rec.barcode)}
                    disabled={syncing}
                  >
                    Retry Failed Photos
                  </button>
                )}
              </div>

              {isExpanded && (
                <div className="photo-status-list">
                  {photos.map((p) => (
                    <div key={p.slotId} className="status-row">
                      <div className="photo-info">
                        <strong>{p.label}</strong> — <code>{p.fileName}</code> (
                        {(p.fileSize / 1024).toFixed(0)} KB)
                        {p.errorMessage && (
                          <div className="error-text">{p.errorMessage}</div>
                        )}
                        {p.receiptId && (
                          <div className="small-text muted">
                            Receipt: {p.receiptId}{' '}
                            {p.localBlobDeleted ? '• Local file deleted' : '• Local file retained'}
                          </div>
                        )}
                      </div>

                      <div className="row gap">
                        {!p.localBlobDeleted && (
                          <button
                            type="button"
                            className="btn secondary small"
                            onClick={() =>
                              void openPhotoPreview(rec.barcode, p.slotId, p.label, p.fileName)
                            }
                          >
                            View
                          </button>
                        )}
                        <span className={`pill ${p.status}`}>{p.status.toUpperCase()}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })
      )}

      {preview && (
        <div className="modal-backdrop" onClick={closePhotoPreview}>
          <div className="modal-content card stack" onClick={(e) => e.stopPropagation()}>
            <div className="row between gap">
              <div>
                <strong>{preview.label}</strong>
                <div className="muted small-text">{preview.fileName}</div>
              </div>
              <button type="button" className="btn secondary small" onClick={closePhotoPreview}>
                Close
              </button>
            </div>
            <img src={preview.url} alt={preview.label} className="modal-image" />
          </div>
        </div>
      )}
    </div>
  );
};