import React, { useEffect, useRef, useState } from 'react';
import { lookupLocalCatalog, validateBarcode } from '../services/barcodeService';
import { getCaptureByBarcode } from '../services/localDatabase';
import type { CaptureRecord, ProductCatalogItem } from '../types';

interface ScanBarcodeProps {
  onProceedToCapture: (product: ProductCatalogItem) => void;
  onViewHistory: () => void;
}

export const ScanBarcode: React.FC<ScanBarcodeProps> = ({
  onProceedToCapture,
  onViewHistory,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [rawBarcode, setRawBarcode] = useState('');
  const [error, setError] = useState('');
  const [duplicateRecord, setDuplicateRecord] = useState<CaptureRecord | null>(null);

  const [foundProduct, setFoundProduct] = useState<ProductCatalogItem | null>(null);
  const [unlistedBarcode, setUnlistedBarcode] = useState<string | null>(null);

  // Manual entry fields (all required)
  const [brand, setBrand] = useState('');
  const [sku, setSku] = useState('');
  const [category, setCategory] = useState('');
  const [variant, setVariant] = useState('');
  const [size, setSize] = useState('');

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const resetLookupState = (clearInput = false) => {
    setError('');
    setDuplicateRecord(null);
    setFoundProduct(null);
    setUnlistedBarcode(null);
    setBrand('');
    setSku('');
    setCategory('');
    setVariant('');
    setSize('');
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

    // Keep the normalized barcode visible in the search input box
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

  const handleManualProductSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlistedBarcode) return;

    if (
      !brand.trim() ||
      !sku.trim() ||
      !category.trim() ||
      !variant.trim() ||
      !size.trim()
    ) {
      setError('All product fields (Barcode, Brand, SKU, Category, Variant, Size) are required.');
      return;
    }

    onProceedToCapture({
      barcode: unlistedBarcode,
      brand: brand.trim(),
      sku: sku.trim(),
      category: category.trim(),
      variant: variant.trim(),
      size: size.trim(),
    });
  };

  const getConfirmedCount = (record: CaptureRecord) =>
    Object.values(record.photos).filter((p) => p.status === 'confirmed').length;

  return (
    <div className="stack">
      <div className="card stack">
        <h2>Scan or Enter Barcode</h2>
        <p className="muted">
          Use the TC77 hardware scanner (DataWedge) or type a barcode string manually (e.g.{' '}
          <code>8901234567890</code>).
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

      {duplicateRecord && (
        <div className="card alert success stack">
          <div className="row between wrap gap">
            <strong>Already Captured &amp; Submitted</strong>
            <span className="pill confirmed">RECORDED</span>
          </div>

          <div>
            Barcode <code>{duplicateRecord.barcode}</code> has already been captured and
            submitted for evaluation on this device. No new capture is required.
          </div>

          <div className="details-grid">
            <div><span className="muted">Brand:</span> {duplicateRecord.brand}</div>
            <div><span className="muted">SKU:</span> {duplicateRecord.sku}</div>
            <div><span className="muted">Category:</span> {duplicateRecord.category}</div>
            <div><span className="muted">Variant:</span> {duplicateRecord.variant}</div>
            <div><span className="muted">Size:</span> {duplicateRecord.size}</div>
            <div>
              <span className="muted">Sync:</span> {getConfirmedCount(duplicateRecord)} / 6 confirmed
            </div>
          </div>

          <div className="row gap">
            <button type="button" className="btn secondary" onClick={() => resetLookupState(true)}>
              Scan Next Barcode
            </button>
            <button type="button" className="btn primary" onClick={onViewHistory}>
              View in Capture History
            </button>
          </div>
        </div>
      )}

      {foundProduct && (
        <div className="card stack">
          <div className="row between">
            <h3>Product Found</h3>
            <span className="pill confirmed">IN CATALOG</span>
          </div>

          <div className="details-grid">
            <div><span className="muted">Barcode:</span> <code>{foundProduct.barcode}</code></div>
            <div><span className="muted">Brand:</span> <strong>{foundProduct.brand}</strong></div>
            <div><span className="muted">SKU:</span> {foundProduct.sku}</div>
            <div><span className="muted">Category:</span> {foundProduct.category}</div>
            <div><span className="muted">Variant:</span> {foundProduct.variant}</div>
            <div><span className="muted">Size:</span> {foundProduct.size}</div>
          </div>

          <div className="row gap">
            <button type="button" className="btn secondary" onClick={() => resetLookupState(true)}>
              Scan Another
            </button>
            <button
              type="button"
              className="btn primary"
              onClick={() => onProceedToCapture(foundProduct)}
            >
              Capture 6 Photos
            </button>
          </div>
        </div>
      )}

      {unlistedBarcode && (
        <div className="card stack">
          <div className="row between">
            <h3>Product Not Found — Enter Details</h3>
            <span className="pill pending">NEW ITEM</span>
          </div>

          <form onSubmit={handleManualProductSubmit} className="stack">
            <label className="field">
              <span>Barcode *</span>
              <input type="text" value={unlistedBarcode} readOnly />
            </label>

            <label className="field">
              <span>Brand *</span>
              <input
                type="text"
                placeholder="e.g. Degvana"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                required
              />
            </label>

            <label className="field">
              <span>SKU *</span>
              <input
                type="text"
                placeholder="e.g. DGV-3005"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                required
              />
            </label>

            <label className="field">
              <span>Category *</span>
              <input
                type="text"
                placeholder="e.g. Hydraulics"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                required
              />
            </label>

            <label className="field">
              <span>Variant *</span>
              <input
                type="text"
                placeholder="e.g. Pump B2"
                value={variant}
                onChange={(e) => setVariant(e.target.value)}
                required
              />
            </label>

            <label className="field">
              <span>Size *</span>
              <input
                type="text"
                placeholder="e.g. 25mm / Large"
                value={size}
                onChange={(e) => setSize(e.target.value)}
                required
              />
            </label>

            <div className="row gap">
              <button
                type="button"
                className="btn secondary"
                onClick={() => resetLookupState(true)}
              >
                Cancel
              </button>
              <button type="submit" className="btn primary">
                Continue to 6 Photos
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};