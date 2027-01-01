export type PhotoUploadStatus = 'pending' | 'uploading' | 'confirmed' | 'failed';

// Contract V1 Approved Enums
export type ContractLookupSource = 'ONLINE' | 'OFFLINE' | 'NOT_LOOKED_UP';
export type ContractLookupOutcome =
  | 'EXISTING_PRODUCT'
  | 'EXISTING_CANDIDATE'
  | 'NEW_GTIN'
  | 'HOLD'
  | null;

export type ContractPhotoView =
  | 'PRIMARY_BARCODE'
  | 'FRONT'
  | 'INGREDIENTS'
  | 'ALLERGENS'
  | 'NUTRITION'
  | 'INSTRUCTIONS'
  | 'OTHER';

export interface CatalogEntry {
  barcode: string;
  name: string;
  description: string;
}

export interface ProductCatalogItem extends CatalogEntry {
  netWt: string;
  lookupSource?: ContractLookupSource;
  lookupOutcome?: ContractLookupOutcome;
}

export interface PhotoSlotState {
  photoId: string;
  slotId: string;
  view: ContractPhotoView;
  label: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  sha256: string;
  capturedAt: string;
  status: PhotoUploadStatus;
  receiptId?: string;
  errorMessage?: string;
  localBlobDeleted: boolean;
  updatedAt: string;
}

export interface CaptureRecord {
  captureId: string;
  barcode: string;
  operatorId: string;
  name: string;
  description: string;
  netWt: string;
  lookupSource?: ContractLookupSource;
  lookupOutcome?: ContractLookupOutcome;
  createdAt: string;
  isDraft?: boolean;
  manifest?: CaptureManifest;
  submissionStatus?: CaptureSubmissionStatus;
  receiptId?: string;
  acknowledgedAt?: string;
  submissionError?: string;
  retryCount?: number;
  photos: Record<string, PhotoSlotState>;
}

export interface StoredPhotoBlob {
  id: string;
  barcode: string;
  slotId: string;
  blob: Blob;
  fileName: string;
  mimeType: string;
}

// Integration Contract V1 Manifest Schema
export interface CaptureManifestLookupContext {
  source: ContractLookupSource;
  outcome: ContractLookupOutcome;
  snapshot_version: string | null;
}

export interface CaptureManifestPhoto {
  photo_id: string;
  original_filename: string;
  media_type: string;
  byte_count: number;
  sha256: string;
  captured_at: string;
  view: ContractPhotoView;
}

export interface CaptureManifest {
  capture_id: string;
  created_at: string;
  barcode_raw: string;
  gtin_normalized: string | null;
  lookup_context: CaptureManifestLookupContext;
  photos: CaptureManifestPhoto[];
}

export interface ManifestValidationResult {
  valid: boolean;
  errors: string[];
}

export type CaptureSubmissionStatus =
  | 'LOCAL_DRAFT'
  | 'QUEUED'
  | 'SUBMITTING'
  | 'ACKNOWLEDGED'
  | 'ACTION_REQUIRED'
  | 'CONFLICT';