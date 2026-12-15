import type { ProductCatalogItem } from '../types';

const MOCK_PRODUCT_CATALOG: Record<string, ProductCatalogItem> = {
  '8901234567890': {
    barcode: '8901234567890',
    brand: 'Degvana',
    sku: 'DGV-1001',
    category: 'Hydraulics',
    variant: 'Valve Assembly A1',
    size: '25mm',
  },
  '8901234567891': {
    barcode: '8901234567891',
    brand: 'Degvana',
    sku: 'DGV-1002',
    category: 'Sensors',
    variant: 'Pressure Sensor HD',
    size: 'Standard',
  },
  '123456789012': {
    barcode: '123456789012',
    brand: 'AeroFit',
    sku: 'DGV-2040',
    category: 'Fittings',
    variant: 'Stainless Coupling',
    size: '32mm',
  },
  'TC77-TEST-001': {
    barcode: 'TC77-TEST-001',
    brand: 'ZebraDemo',
    sku: 'DGV-9999',
    category: 'Test',
    variant: 'Inspection Unit',
    size: 'Medium',
  },
  'TC77-TEST-002': {
    barcode: 'TC77-TEST-002',
    brand: 'ZebraDemo',
    sku: 'DGV-9999',
    category: 'Test',
    variant: 'Inspection Unit',
    size: 'Large',
  },
};

export interface BarcodeValidationResult {
  valid: boolean;
  normalized: string;
  error?: string;
}

export function validateBarcode(rawInput: string): BarcodeValidationResult {
  const normalized = String(rawInput).trim();

  if (!normalized) {
    return { valid: false, normalized: '', error: 'Barcode cannot be empty.' };
  }

  if (normalized.length < 4 || normalized.length > 64) {
    return {
      valid: false,
      normalized,
      error: 'Barcode must be between 4 and 64 characters.',
    };
  }

  if (!/^[A-Za-z0-9\-_./]+$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Barcode contains unsupported characters.',
    };
  }

  return { valid: true, normalized };
}

export function lookupLocalCatalog(barcode: string): ProductCatalogItem | null {
  return MOCK_PRODUCT_CATALOG[barcode] ?? null;
}

export function buildPhotoFileName(
  brand: string,
  variant: string,
  fileKey: string,
  originalFileName: string,
  mimeType: string
): string {
  const safeBase =
    `${brand}_${variant}`
      .trim()
      .replace(/[^A-Za-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'product';

  const extFromName = originalFileName.includes('.')
    ? originalFileName.split('.').pop()?.toLowerCase()
    : '';
  const extFromMime = mimeType.split('/')[1]?.toLowerCase().replace('jpeg', 'jpg');
  const ext = extFromName || extFromMime || 'jpg';

  return `${safeBase}_${fileKey}.${ext}`;
}