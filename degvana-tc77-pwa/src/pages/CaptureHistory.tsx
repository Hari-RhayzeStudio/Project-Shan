import React, { useEffect, useState } from 'react';
import {
  clearAllCaptures,
  deleteCaptureRecord,
  getAllCaptures,
  getPhotoBlob,
} from '../services/localDatabase';
import {
  runIntegrityTestSuite,
  type IntegrityTestResult,
} from '../services/integrityTestRunner';
import {
  runIdempotencyTestSuite,
  type IdempotencyTestResult,
} from '../services/idempotencyTestRunner';
import {
  buildCaptureManifest,
  validateCaptureManifestAndFiles,
} from '../services/manifestService';
import { getSimulatedFailureRate, setSimulatedFailureRate } from '../services/shanApi.mock';
import { syncAllPending, syncCapture } from '../services/syncService';
import type { CaptureRecord, ProductCatalogItem } from '../types';

interface PreviewState {
  url: string;
  label: string;
  fileName: string;
}

interface ManifestModalState {
  json: string;
  valid: boolean;
  errors: string[];
}

interface CaptureHistoryProps {
  onResumeDraft: (product: ProductCatalogItem) => void;
}

export const CaptureHistory: React.FC<CaptureHistoryProps> = ({ onResumeDraft }) => {
  const [records, setRecords] = useState<CaptureRecord[]>([]);
  const [expandedBarcodes, setExpandedBarcodes] = useState<Record<string, boolean>>({});
  const [syncing, setSyncing] = useState(false);
  const [failRate, setFailRate] = useState(getSimulatedFailureRate());
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [previewError, setPreviewError] = useState('');
  const [manifestModal, setManifestModal] = useState<ManifestModalState | null>(null);

  const [idempotencyResults, setIdempotencyResults] = useState<{
    barcode: string;
    items: IdempotencyTestResult[];
  } | null>(null);

  const handleRunIdempotencyTests = async (rec: CaptureRecord) => {
    const items = await runIdempotencyTestSuite(rec);
    setIdempotencyResults({ barcode: rec.barcode, items });
  };

  const loadRecords = async () => {
    const all = await getAllCaptures();
    setRecords(all);
  };

  useEffect(() => {
    void loadRecords();
  }, []);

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

  const [testResults, setTestResults] = useState<{
    barcode: string;
    items: IntegrityTestResult[];
  } | null>(null);

  const handleRunIntegrityTests = async (rec: CaptureRecord) => {
    const items = await runIntegrityTestSuite(rec);
    setTestResults({ barcode: rec.barcode, items });
  };

  const handleViewManifest = async (rec: CaptureRecord) => {
    const manifest = rec.manifest ?? buildCaptureManifest(rec);
    const fileParts = new Map<string, Blob>();

    for (const photo of Object.values(rec.photos)) {
      const stored = await getPhotoBlob(rec.barcode, photo.slotId);
      if (stored) {
        fileParts.set(photo.photoId, stored.blob);
      }
    }

    const result = await validateCaptureManifestAndFiles(manifest, fileParts);
    setManifestModal({
      json: JSON.stringify(manifest, null, 2),
      valid: result.valid,
      errors: result.errors,
    });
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
    try {
      await syncCapture(barcode, handleProgress);
      await loadRecords();
    } finally {
      setSyncing(false);
    }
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

  const fullySyncedCount = records.filter(
    (r) =>
      !r.isDraft &&
      Object.values(r.photos).length === 6 &&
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
          const isDraft = !!rec.isDraft;
          const confirmedCount = photos.filter((p) => p.status === 'confirmed').length;
          // const failedCount = photos.filter((p) => p.status === 'failed').length;
          const isComplete =
            !isDraft &&
            (rec.submissionStatus === 'ACKNOWLEDGED' ||
              (photos.length === 6 && confirmedCount === 6)); const isExpanded = !!expandedBarcodes[rec.barcode];
          const progressPct = isDraft
            ? Math.round((photos.length / 6) * 100)
            : photos.length > 0
              ? Math.round((confirmedCount / photos.length) * 100)
              : 0;

          return (
            <div key={rec.barcode} className="card history-card stack">
              <div className="row between wrap gap">
                <div>
                  <div className="product-title">
                    {rec.name} — {rec.description}
                  </div>
                  <div className="muted small-text">
                    Barcode: <code>{rec.barcode}</code> • Net Wt.: <strong>{rec.netWt}</strong>
                  </div>
                  <div className="muted small-text">
                    Operator: {rec.operatorId} • {new Date(rec.createdAt).toLocaleString()}
                  </div>
                  {rec.receiptId && (
                    <div className="muted small-text">
                      Capture Receipt: <code>{rec.receiptId}</code> •{' '}
                      {rec.acknowledgedAt ? new Date(rec.acknowledgedAt).toLocaleString() : ''}
                    </div>
                  )}
                  {rec.submissionError && (
                    <div className="error-text small-text">{rec.submissionError}</div>
                  )}
                </div>

                <span
                  className={`pill ${isDraft
                    ? 'pending'
                    : isComplete
                      ? 'confirmed'
                      : rec.submissionStatus === 'ACTION_REQUIRED'
                        ? 'failed'
                        : 'pending'
                    }`}
                >
                  {isDraft
                    ? `LOCAL_DRAFT (${photos.length}/6)`
                    : isComplete
                      ? 'ACKNOWLEDGED'
                      : rec.submissionStatus === 'SUBMITTING'
                        ? 'SUBMITTING...'
                        : rec.submissionStatus === 'ACTION_REQUIRED'
                          ? 'ACTION_REQUIRED'
                          : 'QUEUED'}
                </span>
              </div>

              <div className="progress-track">
                <div
                  className={`progress-fill ${isComplete ? 'complete' : ''}`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>

              <div className="row between wrap gap">
                <div className="row wrap gap">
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
                    onClick={() => void handleViewManifest(rec)}
                  >
                    Manifest
                  </button>
                  <button
                    type="button"
                    className="btn secondary small"
                    onClick={() => void handleRunIntegrityTests(rec)}
                  >
                    Test Integrity
                  </button>
                  <button
                    type="button"
                    className="btn secondary small"
                    onClick={() => void handleRunIdempotencyTests(rec)}
                  >
                    Test Idempotency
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

                {isDraft ? (
                  <button
                    type="button"
                    className="btn primary small"
                    onClick={() =>
                      onResumeDraft({
                        barcode: rec.barcode,
                        name: rec.name,
                        description: rec.description,
                        netWt: rec.netWt,
                        lookupSource: rec.lookupSource,
                      })
                    }
                  >
                    Resume Draft
                  </button>
                ) : (
                  !isComplete && (
                    <button
                      type="button"
                      className="btn primary small"
                      onClick={() => void handleRetryRecord(rec.barcode)}
                      disabled={syncing}
                    >
                      Retry Failed Photos
                    </button>
                  )
                )}
              </div>

              {isExpanded && (
                <div className="photo-status-list">
                  {photos.map((p) => (
                    <div key={p.slotId} className="status-row">
                      <div className="photo-info">
                        <strong>{p.label}</strong> — <code>{p.fileName}</code> (
                        {(p.fileSize / 1024).toFixed(0)} KB)
                        {p.sha256 && (
                          <div
                            className="small-text muted"
                            title={`Photo ID: ${p.photoId}\nSHA-256: ${p.sha256}`}
                          >
                            Photo ID: <code>{p.photoId?.slice(0, 8)}</code> • SHA-256:{' '}
                            <code>{p.sha256.slice(0, 16)}...</code>
                          </div>
                        )}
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

      {manifestModal && (
        <div className="modal-backdrop" onClick={() => setManifestModal(null)}>
          <div className="modal-content card stack" onClick={(e) => e.stopPropagation()}>
            <div className="row between gap">
              <div className="row gap">
                <strong>Capture Manifest (V1)</strong>
                <span className={`pill ${manifestModal.valid ? 'confirmed' : 'failed'}`}>
                  {manifestModal.valid ? 'VALID' : 'INVALID'}
                </span>
              </div>
              <button
                type="button"
                className="btn secondary small"
                onClick={() => setManifestModal(null)}
              >
                Close
              </button>
            </div>

            {manifestModal.errors.length > 0 && (
              <div className="alert error">
                {manifestModal.errors.map((err, i) => (
                  <div key={i}>{err}</div>
                ))}
              </div>
            )}

            <pre
              style={{
                fontSize: '12px',
                background: '#0f172a',
                color: '#e2e8f0',
                padding: '12px',
                borderRadius: '6px',
                overflow: 'auto',
                maxHeight: '55vh',
                margin: 0,
              }}
            >
              {manifestModal.json}
            </pre>
          </div>
        </div>
      )}
      {testResults && (
        <div className="modal-backdrop" onClick={() => setTestResults(null)}>
          <div className="modal-content card stack" onClick={(e) => e.stopPropagation()}>
            <div className="row between gap">
              <strong>Integrity Validation Tests ({testResults.barcode})</strong>
              <button
                type="button"
                className="btn secondary small"
                onClick={() => setTestResults(null)}
              >
                Close
              </button>
            </div>

            <div className="photo-status-list">
              {testResults.items.map((t, i) => (
                <div key={i} className="status-row">
                  <div className="photo-info">
                    <strong>{t.scenario}</strong>
                    <div className="small-text muted">
                      Expected: {t.expected} • Actual: {t.actual}
                    </div>
                    <div className="small-text">{t.detail}</div>
                  </div>
                  <span className={`pill ${t.passed ? 'confirmed' : 'failed'}`}>
                    {t.passed ? 'OK' : 'ERR'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      {idempotencyResults && (
        <div className="modal-backdrop" onClick={() => setIdempotencyResults(null)}>
          <div className="modal-content card stack" onClick={(e) => e.stopPropagation()}>
            <div className="row between gap">
              <strong>Idempotency & Retry Tests ({idempotencyResults.barcode})</strong>
              <button
                type="button"
                className="btn secondary small"
                onClick={() => setIdempotencyResults(null)}
              >
                Close
              </button>
            </div>

            <div className="photo-status-list">
              {idempotencyResults.items.map((t, i) => (
                <div key={i} className="status-row">
                  <div className="photo-info">
                    <strong>{t.test}</strong>
                    <div className="small-text muted">
                      Expected: {t.expected} • Actual: {t.actual}
                    </div>
                    <div className="small-text">{t.detail}</div>
                  </div>
                  <span className={`pill ${t.passed ? 'confirmed' : 'failed'}`}>
                    {t.passed ? 'OK' : 'ERR'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};