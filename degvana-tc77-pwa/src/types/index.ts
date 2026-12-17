export type PhotoUploadStatus = 'pending' | 'uploading' | 'confirmed' | 'failed';

export interface CatalogEntry {
  barcode: string;
  name: string;
  description: string;
}

export interface ProductCatalogItem extends CatalogEntry {
  netWt: string;
}

export interface PhotoSlotState {
  slotId: string;
  label: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  status: PhotoUploadStatus;
  receiptId?: string;
  errorMessage?: string;
  localBlobDeleted: boolean;
  updatedAt: string;
}

export interface CaptureRecord {
  barcode: string; // Primary key for local duplicate detection
  operatorId: string;
  name: string;
  description: string;
  netWt: string;
  createdAt: string;
  photos: Record<string, PhotoSlotState>; // Keyed by slotId
}

export interface StoredPhotoBlob {
  id: string; // `${barcode}::${slotId}`
  barcode: string;
  slotId: string;
  blob: Blob;
  fileName: string;
  mimeType: string;
}