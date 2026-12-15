import type { CaptureRecord, StoredPhotoBlob } from '../types';

const DB_NAME = 'degvana-tc77-db';
const DB_VERSION = 1;
const CAPTURES_STORE = 'captures';
const PHOTOS_STORE = 'photos';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(CAPTURES_STORE)) {
        db.createObjectStore(CAPTURES_STORE, { keyPath: 'barcode' });
      }
      if (!db.objectStoreNames.contains(PHOTOS_STORE)) {
        const photoStore = db.createObjectStore(PHOTOS_STORE, { keyPath: 'id' });
        photoStore.createIndex('by_barcode', 'barcode', { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(new Error(`IndexedDB open failed: ${request.error?.message ?? 'Unknown error'}`));
  });
}

export function makePhotoKey(barcode: string, slotId: string): string {
  return `${barcode}::${slotId}`;
}

export async function getCaptureByBarcode(barcode: string): Promise<CaptureRecord | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(CAPTURES_STORE, 'readonly');
    const req = tx.objectStore(CAPTURES_STORE).get(barcode);
    req.onsuccess = () => resolve(req.result as CaptureRecord | undefined);
    req.onerror = () => reject(req.error);
  });
}

export async function getAllCaptures(): Promise<CaptureRecord[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(CAPTURES_STORE, 'readonly');
    const req = tx.objectStore(CAPTURES_STORE).getAll();
    req.onsuccess = () => {
      const records = (req.result as CaptureRecord[]) || [];
      records.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      resolve(records);
    };
    req.onerror = () => reject(req.error);
  });
}

/**
 * Atomically saves the capture metadata and all 6 original photo Blobs.
 * Throws a clear error on QuotaExceededError so unsynced data is never silently lost.
 */
export async function saveCaptureWithPhotos(
  record: CaptureRecord,
  photoBlobs: StoredPhotoBlob[]
): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([CAPTURES_STORE, PHOTOS_STORE], 'readwrite');
    const captureStore = tx.objectStore(CAPTURES_STORE);
    const photoStore = tx.objectStore(PHOTOS_STORE);

    captureStore.put(record);
    for (const item of photoBlobs) {
      photoStore.put(item);
    }

    tx.oncomplete = () => resolve();
    tx.onerror = () => {
      const err = tx.error;
      if (err?.name === 'QuotaExceededError') {
        reject(
          new Error(
            'Device storage is full. Could not save the 6 original photos. Sync existing records or free space before retrying.'
          )
        );
      } else {
        reject(new Error(`Failed to save capture locally: ${err?.message ?? 'Unknown error'}`));
      }
    };
    tx.onabort = () => {
      reject(new Error(`Local save aborted: ${tx.error?.message ?? 'Storage error'}`));
    };
  });
}

export async function updateCaptureRecord(record: CaptureRecord): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(CAPTURES_STORE, 'readwrite');
    tx.objectStore(CAPTURES_STORE).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getPhotoBlob(
  barcode: string,
  slotId: string
): Promise<StoredPhotoBlob | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTOS_STORE, 'readonly');
    const req = tx.objectStore(PHOTOS_STORE).get(makePhotoKey(barcode, slotId));
    req.onsuccess = () => resolve(req.result as StoredPhotoBlob | undefined);
    req.onerror = () => reject(req.error);
  });
}

export async function deletePhotoBlob(barcode: string, slotId: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTOS_STORE, 'readwrite');
    tx.objectStore(PHOTOS_STORE).delete(makePhotoKey(barcode, slotId));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteCaptureRecord(barcode: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([CAPTURES_STORE, PHOTOS_STORE], 'readwrite');
    tx.objectStore(CAPTURES_STORE).delete(barcode);

    // Delete any remaining local photo Blobs for this barcode
    const photoStore = tx.objectStore(PHOTOS_STORE);
    const index = photoStore.index('by_barcode');
    const req = index.openKeyCursor(IDBKeyRange.only(barcode));

    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) {
        photoStore.delete(cursor.primaryKey);
        cursor.continue();
      }
    };

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearAllCaptures(): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([CAPTURES_STORE, PHOTOS_STORE], 'readwrite');
    tx.objectStore(CAPTURES_STORE).clear();
    tx.objectStore(PHOTOS_STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}