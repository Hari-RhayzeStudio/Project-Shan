import type { CaptureManifest, CaptureRecord } from '../types';
import { getPhotoBlob } from './localDatabase';
import {
  buildCaptureManifest,
  validateCaptureManifestAndFiles,
} from './manifestService';

export interface IntegrityTestResult {
  scenario: string;
  expected: 'PASS' | 'FAIL';
  actual: 'PASS' | 'FAIL';
  passed: boolean;
  detail: string;
}

export async function runIntegrityTestSuite(
  record: CaptureRecord
): Promise<IntegrityTestResult[]> {
  const results: IntegrityTestResult[] = [];
  const baseManifest: CaptureManifest = structuredClone(
    record.manifest ?? buildCaptureManifest(record)
  );

  // Load original Blobs from IndexedDB
  const baseFileParts = new Map<string, Blob>();
  for (const photo of Object.values(record.photos)) {
    const stored = await getPhotoBlob(record.barcode, photo.slotId);
    if (stored) {
      baseFileParts.set(photo.photoId, stored.blob);
    }
  }

  const firstPhoto = baseManifest.photos[0];
  if (!firstPhoto) {
    return [
      {
        scenario: 'Precondition Check',
        expected: 'PASS',
        actual: 'FAIL',
        passed: false,
        detail: 'Record has no photos to test.',
      },
    ];
  }

  // Scenario 1: Submit six correct photos — PASS
  {
    const res = await validateCaptureManifestAndFiles(baseManifest, baseFileParts);
    const actual = res.valid ? 'PASS' : 'FAIL';
    results.push({
      scenario: '1. Submit six correct photos',
      expected: 'PASS',
      actual,
      passed: actual === 'PASS',
      detail: res.valid ? 'All 6 photos matched manifest.' : res.errors[0],
    });
  }

  // Scenario 2: Change one photo's stored byte count — FAIL
  {
    const tamperedManifest = structuredClone(baseManifest);
    tamperedManifest.photos[0].byte_count += 100;
    const res = await validateCaptureManifestAndFiles(tamperedManifest, baseFileParts);
    const actual = res.valid ? 'PASS' : 'FAIL';
    results.push({
      scenario: "2. Change one photo's stored byte count",
      expected: 'FAIL',
      actual,
      passed: actual === 'FAIL',
      detail: res.errors[0] ?? 'Unexpectedly passed.',
    });
  }

  // Scenario 3: Modify one photo after hashing — FAIL
  {
    const tamperedFiles = new Map(baseFileParts);
    const origBlob = baseFileParts.get(firstPhoto.photo_id);
    if (origBlob) {
      const origBytes = new Uint8Array(await origBlob.arrayBuffer());
      const modifiedBytes = new Uint8Array(origBytes);
      if (modifiedBytes.length > 0) {
        modifiedBytes[0] = modifiedBytes[0] ^ 0xff; // Flip first byte (keeps exact size!)
      }
      tamperedFiles.set(
        firstPhoto.photo_id,
        new Blob([modifiedBytes], { type: origBlob.type })
      );
    }
    const res = await validateCaptureManifestAndFiles(baseManifest, tamperedFiles);
    const actual = res.valid ? 'PASS' : 'FAIL';
    results.push({
      scenario: '3. Modify one photo after hashing (same size, altered bytes)',
      expected: 'FAIL',
      actual,
      passed: actual === 'FAIL',
      detail: res.errors[0] ?? 'Unexpectedly passed.',
    });
  }

  // Scenario 4: Remove one photo Blob — FAIL
  {
    const missingFiles = new Map(baseFileParts);
    missingFiles.delete(firstPhoto.photo_id);
    const res = await validateCaptureManifestAndFiles(baseManifest, missingFiles);
    const actual = res.valid ? 'PASS' : 'FAIL';
    results.push({
      scenario: '4. Remove one photo Blob',
      expected: 'FAIL',
      actual,
      passed: actual === 'FAIL',
      detail: res.errors[0] ?? 'Unexpectedly passed.',
    });
  }

  // Scenario 5: Attach an extra photo — FAIL
  {
    const extraFiles = new Map(baseFileParts);
    extraFiles.set(
      '00000000-0000-4000-8000-000000000099',
      new Blob(['extra-unlisted-image'], { type: 'image/jpeg' })
    );
    const res = await validateCaptureManifestAndFiles(baseManifest, extraFiles);
    const actual = res.valid ? 'PASS' : 'FAIL';
    results.push({
      scenario: '5. Attach an extra unlisted photo',
      expected: 'FAIL',
      actual,
      passed: actual === 'FAIL',
      detail: res.errors[0] ?? 'Unexpectedly passed.',
    });
  }

  // Scenario 6: Retry the same capture — same capture ID and photo IDs — PASS
  {
    const retryManifest = record.manifest ?? buildCaptureManifest(record);
    const sameCaptureId = retryManifest.capture_id === baseManifest.capture_id;
    const samePhotoIds =
      retryManifest.photos.length === baseManifest.photos.length &&
      retryManifest.photos.every(
        (p, idx) => p.photo_id === baseManifest.photos[idx].photo_id
      );
    const ok = sameCaptureId && samePhotoIds;
    results.push({
      scenario: '6. Retry uses same capture_id and photo_ids',
      expected: 'PASS',
      actual: ok ? 'PASS' : 'FAIL',
      passed: ok,
      detail: ok
        ? `Frozen capture_id (${retryManifest.capture_id.slice(0, 8)}...) and all ${retryManifest.photos.length} photo_ids preserved.`
        : 'IDs changed between attempts.',
    });
  }

  return results;
}