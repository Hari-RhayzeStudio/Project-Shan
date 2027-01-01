import React, { useEffect, useRef, useState } from 'react';
import { lookupLocalCatalog, validateBarcode } from '../services/barcodeService';
import { getCaptureByBarcode } from '../services/localDatabase';
import type { CaptureRecord, CatalogEntry, ProductCatalogItem } from '../types';

interface ScanBarcodeProps {
  onProceedToCapture: (product: ProductCatalogItem) => void;
  onViewHistory: () => void;
}

export const ScanBarcode: React.FC<ScanBarcodeProps> = ({
  onProceedToCapture,
  onViewHistory,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const netWtRef = useRef<HTMLInputElement>(null);

  const [rawBarcode, setRawBarcode] = useState('');
  const [error, setError] = useState('');
  const [duplicateRecord, setDuplicateRecord] = useState<CaptureRecord | null>(null);

  const [foundProduct, setFoundProduct] = useState<CatalogEntry | null>(null);
  const [unlistedBarcode, setUnlistedBarcode] = useState<string | null>(null);

  // Mandatory Net Wt. (for both found and unlisted products)
  const [netWtValue, setNetWtValue] = useState('');
  const [netWtUnit, setNetWtUnit] = useState<'g' | 'kg'>('g');

  const parsedNetWt = Number(netWtValue);
  const isNetWtValid =
    netWtValue.trim() !== '' && Number.isFinite(parsedNetWt) && parsedNetWt > 0;

  // Manual entry field (when not found in catalog)
  const [manualDescription, setManualDescription] = useState('');

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (foundProduct) {
      netWtRef.current?.focus();
    }
  }, [foundProduct]);

  const resetLookupState = (clearInput = false) => {
    setError('');
    setDuplicateRecord(null);
    setFoundProduct(null);
    setUnlistedBarcode(null);
    setNetWtValue('');
    setNetWtUnit('g');
    setManualDescription('');
    if (clearInput) {
      setRawBarcode('');
      inputRef.current?.focus();
    }
  };

  const processScan = async (value: string) => {
    resetLookupState(false);

    const validation = validateBarcode(value);
    if (!validation.valid) {
      setError(validation.error ?? 'Invalid barcode.');
      return;
    }

    setRawBarcode(validation.normalized);

    try {
      const existing = await getCaptureByBarcode(validation.normalized);
      if (existing) {
        setDuplicateRecord(existing);
        return;
      }

      const product = lookupLocalCatalog(validation.normalized);
      if (product) {
        setFoundProduct(product);
      } else {
        setUnlistedBarcode(validation.normalized);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to check local records.');
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      void processScan(rawBarcode);
    }
  };

  const handleFoundProductSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!foundProduct) return;

    if (!isNetWtValid) {
      setError('Enter a valid numeric Net Wt. greater than 0.');
      netWtRef.current?.focus();
      return;
    }

    onProceedToCapture({
      ...foundProduct,
      netWt: `${netWtValue.trim()}${netWtUnit}`,
      lookupSource: 'OFFLINE',
      lookupOutcome: 'EXISTING_PRODUCT',
    });
  };

  const handleManualProductSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlistedBarcode) return;

    if (!manualDescription.trim() || !isNetWtValid) {
      setError('Barcode, Name, Description, and a valid numeric Net Wt. are mandatory.');
      return;
    }

    onProceedToCapture({
      barcode: unlistedBarcode,
      name: 'Shan',
      description: manualDescription.trim(),
      netWt: `${netWtValue.trim()}${netWtUnit}`,
      lookupSource: 'NOT_LOOKED_UP',
      lookupOutcome: null,
    });
  };

  const getConfirmedCount = (record: CaptureRecord) =>
    Object.values(record.photos).filter((p) => p.status === 'confirmed').length;

  const getDuplicateMeta = (rec: CaptureRecord) => {
    if (rec.isDraft || rec.submissionStatus === 'LOCAL_DRAFT') {
      return {
        alertClass: 'warning',
        title: 'Saved as Local Draft',
        pillClass: 'pending',
        pillText: `LOCAL_DRAFT (${Object.keys(rec.photos).length}/6)`,
        body: `Barcode ${rec.barcode} is saved as a local draft on this device. Resume it to finish capturing all 6 photos.`,
      };
    }
    if (rec.submissionStatus === 'ACKNOWLEDGED') {
      return {
        alertClass: 'success',
        title: 'Captured & Acknowledged (SIMULATED)',
        pillClass: 'confirmed',
        pillText: 'ACKNOWLEDGED',
        body: `Barcode ${rec.barcode} was acknowledged by the simulated endpoint (SIMULATED Receipt: ${rec.receiptId ?? 'N/A'}).`,
      };
    }
    if (rec.submissionStatus === 'ACTION_REQUIRED') {
      return {
        alertClass: 'error',
        title: 'Saved Locally — Action Required (422)',
        pillClass: 'failed',
        pillText: 'ACTION_REQUIRED',
        body: `Barcode ${rec.barcode} failed validation and requires operator action in Capture History.`,
      };
    }
    if (rec.submissionStatus === 'CONFLICT') {
      return {
        alertClass: 'error',
        title: 'Saved Locally — Capture Conflict (409)',
        pillClass: 'failed',
        pillText: 'CONFLICT',
        body: `Barcode ${rec.barcode} encountered a 409 conflict. Automatic retries are stopped.`,
      };
    }
    return {
      alertClass: 'warning',
      title: 'Saved Locally — Pending Submission',
      pillClass: 'pending',
      pillText: rec.submissionStatus === 'SUBMITTING' ? 'SUBMITTING...' : 'QUEUED',
      body: `Barcode ${rec.barcode} is saved locally on this device and queued for submission. It has not been acknowledged yet.`,
    };
  };

  const duplicateMeta = duplicateRecord ? getDuplicateMeta(duplicateRecord) : null;

  return (
    <div className="stack">
      <div className="card stack">
        <h2>Scan or Enter Barcode</h2>
        <p className="muted">
          Use the TC77 hardware scanner (DataWedge) or type a valid GS1 GTIN manually (e.g.{' '}
          <code>788821069016</code>).
        </p>

        <div className="stack">
          <input
            ref={inputRef}
            type="text"
            className="scan-input"
            placeholder="Scan or type barcode..."
            value={rawBarcode}
            onChange={(e) => setRawBarcode(e.target.value)}
            onKeyDown={handleKeyDown}
            autoComplete="off"
          />

          <div className="row gap">
            <button
              type="button"
              className="btn primary"
              style={{ flex: 1 }}
              onClick={() => void processScan(rawBarcode)}
            >
              Lookup Barcode
            </button>
            {rawBarcode && (
              <button
                type="button"
                className="btn secondary"
                onClick={() => resetLookupState(true)}
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {error && <div className="alert error">{error}</div>}
      </div>

      {duplicateRecord && duplicateMeta && (
        <div className={`card alert ${duplicateMeta.alertClass} stack`}>
          <div className="row between wrap gap">
            <strong>{duplicateMeta.title}</strong>
            <span className={`pill ${duplicateMeta.pillClass}`}>
              {duplicateMeta.pillText}
            </span>
          </div>

          <div>{duplicateMeta.body}</div>

          <div className="details-grid">
            <div><span className="muted">Barcode:</span> <code>{duplicateRecord.barcode}</code></div>
            <div><span className="muted">Name:</span> {duplicateRecord.name}</div>
            <div><span className="muted">Description:</span> {duplicateRecord.description}</div>
            <div><span className="muted">Net Wt.:</span> {duplicateRecord.netWt}</div>
            {!duplicateRecord.isDraft && (
              <div>
                <span className="muted">Sync:</span> {getConfirmedCount(duplicateRecord)} / 6 confirmed
              </div>
            )}
          </div>

          <div className="row gap">
            <button type="button" className="btn secondary" onClick={() => resetLookupState(true)}>
              Scan Next Barcode
            </button>
            {duplicateRecord.isDraft ? (
              <button
                type="button"
                className="btn primary"
                onClick={() =>
                  onProceedToCapture({
                    barcode: duplicateRecord.barcode,
                    name: duplicateRecord.name,
                    description: duplicateRecord.description,
                    netWt: duplicateRecord.netWt,
                    lookupSource: duplicateRecord.lookupSource,
                    lookupOutcome: duplicateRecord.lookupOutcome,
                  })
                }
              >
                Resume Draft
              </button>
            ) : (
              <button type="button" className="btn primary" onClick={onViewHistory}>
                View in Capture History
              </button>
            )}
          </div>
        </div>
      )}

      {foundProduct && (
        <form onSubmit={handleFoundProductSubmit} className="card stack">
          <div className="row between">
            <h3>Product Found</h3>
            <span className="pill confirmed">IN CATALOG</span>
          </div>

          <div className="details-grid">
            <div><span className="muted">Barcode:</span> <code>{foundProduct.barcode}</code></div>
            <div><span className="muted">Name:</span> <strong>{foundProduct.name}</strong></div>
            <div><span className="muted">Description:</span> <strong>{foundProduct.description}</strong></div>
          </div>

          <label className="field">
            <span>Net Weight</span>
            <div className="net-wt-group">
              <input
                ref={netWtRef}
                type="number"
                inputMode="decimal"
                min="0.01"
                step="any"
                placeholder="Enter weight (e.g. 50)"
                value={netWtValue}
                onChange={(e) => {
                  setNetWtValue(e.target.value);
                  if (error) setError('');
                }}
                required
              />
              <select
                aria-label="Net weight unit"
                value={netWtUnit}
                onChange={(e) => setNetWtUnit(e.target.value as 'g' | 'kg')}
              >
                <option value="g">g</option>
                <option value="kg">kg</option>
              </select>
            </div>
          </label>

          <div className="row gap">
            <button type="button" className="btn secondary" onClick={() => resetLookupState(true)}>
              Scan Another
            </button>
            <button
              type="submit"
              className="btn primary"
              disabled={!isNetWtValid}
            >
              Capture 6 Photos
            </button>
          </div>
        </form>
      )}

      {unlistedBarcode && (
        <div className="card stack">
          <div className="row between">
            <h3>Product Not Found — Enter Details</h3>
            <span className="pill pending">NEW ITEM</span>
          </div>

          <form onSubmit={handleManualProductSubmit} className="stack">
            <label className="field">
              <span>Barcode</span>
              <input type="text" value={unlistedBarcode} readOnly />
            </label>

            <label className="field">
              <span>Name</span>
              <input type="text" value="Shan" readOnly />
            </label>

            <label className="field">
              <span>Description</span>
              <input
                type="text"
                placeholder="e.g. DAAL MASALA"
                value={manualDescription}
                onChange={(e) => setManualDescription(e.target.value)}
                required
              />
            </label>

            <label className="field">
              <span>Net Weight</span>
              <div className="net-wt-group">
                <input
                  type="number"
                  inputMode="decimal"
                  min="0.01"
                  step="any"
                  placeholder="Enter weight (e.g. 50)"
                  value={netWtValue}
                  onChange={(e) => {
                    setNetWtValue(e.target.value);
                    if (error) setError('');
                  }}
                  required
                />
                <select
                  aria-label="Net weight unit"
                  value={netWtUnit}
                  onChange={(e) => setNetWtUnit(e.target.value as 'g' | 'kg')}
                >
                  <option value="g">g</option>
                  <option value="kg">kg</option>
                </select>
              </div>
            </label>

            <div className="row gap">
              <button
                type="button"
                className="btn secondary"
                onClick={() => resetLookupState(true)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn primary"
                disabled={!manualDescription.trim() || !isNetWtValid}
              >
                Continue to 6 Photos
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};