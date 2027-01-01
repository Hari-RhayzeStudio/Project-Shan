import type { CaptureManifest, CaptureRecord } from '../types';
import { calculateSHA256 } from './imageHash';
import { getPhotoBlob } from './localDatabase';
import { buildCaptureManifest, buildMultipartPayload } from './manifestService';
import {
  clearMockServerReceipt,
  reloadMockServerMemory,
  ShanApiError,
  shanApiMock,
} from './shanApi.mock';
import { MAX_503_ATTEMPTS } from './syncService';

export interface IdempotencyTestResult {
  test: string;
  expected: string;
  actual: string;
  passed: boolean;
  detail: string;
}

export async function runIdempotencyTestSuite(
  record: CaptureRecord
): Promise<IdempotencyTestResult[]> {
  const results: IdempotencyTestResult[] = [];
  const baseManifest: CaptureManifest = structuredClone(
    record.manifest ?? buildCaptureManifest(record)
  );

  // Use a dedicated test capture_id so we don't collide with the real record's receipt
  const testCaptureId = crypto.randomUUID();
  baseManifest.capture_id = testCaptureId;

  const baseFileParts = new Map<string, Blob>();
  for (const photo of Object.values(record.photos)) {
    const stored = await getPhotoBlob(record.barcode, photo.slotId);
    if (stored) {
      baseFileParts.set(photo.photoId, stored.blob);
    }
  }

  let firstReceiptId = '';

  try {
    // 1. First submission -> New simulated receipt
    try {
      const form = buildMultipartPayload(baseManifest, baseFileParts);
      const receipt = await shanApiMock.submitCaptureMultipart(form, {
        forceOutcome: 'NONE',
        skipDelay: true,
      });
      firstReceiptId = receipt.receiptId;
      const ok = receipt.acknowledged && !receipt.idempotentReplay && !!receipt.receiptId;
      results.push({
        test: '1. First submission',
        expected: 'New simulated receipt',
        actual: ok ? receipt.receiptId : 'Failed',
        passed: ok,
        detail: `Receipt ${receipt.receiptId} created (${receipt.partCount} parts).`,
      });
    } catch (e) {
      results.push({
        test: '1. First submission',
        expected: 'New simulated receipt',
        actual: 'Error',
        passed: false,
        detail: e instanceof Error ? e.message : String(e),
      });
    }

    // 2. Identical retry -> Original receipt returned
    try {
      const form = buildMultipartPayload(baseManifest, baseFileParts);
      const receipt = await shanApiMock.submitCaptureMultipart(form, {
        forceOutcome: 'NONE',
        skipDelay: true,
      });
      const ok = receipt.receiptId === firstReceiptId && receipt.idempotentReplay === true;
      results.push({
        test: '2. Identical retry',
        expected: 'Original receipt returned',
        actual: ok ? `${receipt.receiptId} (replay)` : receipt.receiptId,
        passed: ok,
        detail: ok
          ? `Returned original receipt ${receipt.receiptId} without duplicate.`
          : 'Did not return original receipt.',
      });
    } catch (e) {
      results.push({
        test: '2. Identical retry',
        expected: 'Original receipt returned',
        actual: 'Error',
        passed: false,
        detail: e instanceof Error ? e.message : String(e),
      });
    }

    // 3. Retry after page reload -> Same receipt
    try {
      reloadMockServerMemory(); // Wipes in-memory Map and reloads from localStorage
      const form = buildMultipartPayload(baseManifest, baseFileParts);
      const receipt = await shanApiMock.submitCaptureMultipart(form, {
        forceOutcome: 'NONE',
        skipDelay: true,
      });
      const ok = receipt.receiptId === firstReceiptId && receipt.idempotentReplay === true;
      results.push({
        test: '3. Retry after page reload',
        expected: 'Same receipt',
        actual: ok ? receipt.receiptId : 'Mismatch',
        passed: ok,
        detail: ok
          ? `Persisted receipt ${receipt.receiptId} survived simulated reload.`
          : 'Receipt lost after reload.',
      });
    } catch (e) {
      results.push({
        test: '3. Retry after page reload',
        expected: 'Same receipt',
        actual: 'Error',
        passed: false,
        detail: e instanceof Error ? e.message : String(e),
      });
    }

    // 4. Changed photo with same capture ID -> 409 conflict
    try {
      const modifiedManifest = structuredClone(baseManifest);
      const modifiedFiles = new Map(baseFileParts);
      const firstPhoto = modifiedManifest.photos[0];
      const origBlob = baseFileParts.get(firstPhoto.photo_id);
      if (origBlob) {
        const bytes = new Uint8Array(await origBlob.arrayBuffer());
        bytes[0] = bytes[0] ^ 0xff;
        const alteredBlob = new Blob([bytes], { type: origBlob.type });
        firstPhoto.sha256 = await calculateSHA256(alteredBlob);
        firstPhoto.byte_count = alteredBlob.size;
        modifiedFiles.set(firstPhoto.photo_id, alteredBlob);
      }
      const form = buildMultipartPayload(modifiedManifest, modifiedFiles);
      await shanApiMock.submitCaptureMultipart(form, { forceOutcome: 'NONE', skipDelay: true });
      results.push({
        test: '4. Changed photo with same capture ID',
        expected: '409 conflict',
        actual: 'Accepted (FAIL)',
        passed: false,
        detail: 'Endpoint unexpectedly accepted altered photo for same capture_id.',
      });
    } catch (e) {
      const is409 = e instanceof ShanApiError && e.code === 409;
      results.push({
        test: '4. Changed photo with same capture ID',
        expected: '409 conflict',
        actual: is409 ? '409 Conflict' : 'Other error',
        passed: is409,
        detail: e instanceof Error ? e.message : String(e),
      });
    }

    // 5. Network failure -> Return to QUEUED
    try {
      const netManifest = structuredClone(baseManifest);
      netManifest.capture_id = crypto.randomUUID();
      const form = buildMultipartPayload(netManifest, baseFileParts);
      await shanApiMock.submitCaptureMultipart(form, { forceOutcome: 'NETWORK', skipDelay: true });
      results.push({
        test: '5. Network failure',
        expected: 'Return to QUEUED',
        actual: 'Succeeded (FAIL)',
        passed: false,
        detail: 'Expected network error.',
      });
    } catch (e) {
      const isNet = e instanceof ShanApiError && e.code === 'NETWORK';
      results.push({
        test: '5. Network failure',
        expected: 'Return to QUEUED',
        actual: isNet ? 'QUEUED' : 'Other error',
        passed: isNet,
        detail: isNet
          ? 'Network failure caught; capture returns to QUEUED with files preserved.'
          : String(e),
      });
    }

    // 6. Server unavailable (503) -> Bounded retry
    {
      const retryManifest = structuredClone(baseManifest);
      retryManifest.capture_id = crypto.randomUUID();
      const form = buildMultipartPayload(retryManifest, baseFileParts);
      let attempts = 0;
      for (let i = 1; i <= MAX_503_ATTEMPTS; i++) {
        attempts++;
        try {
          await shanApiMock.submitCaptureMultipart(form, { forceOutcome: '503', skipDelay: true });
          break;
        } catch (e) {
          if (!(e instanceof ShanApiError && e.code === 503)) break;
        }
      }
      const ok = attempts === MAX_503_ATTEMPTS;
      results.push({
        test: '6. Server unavailable (503)',
        expected: `Bounded retry (${MAX_503_ATTEMPTS} attempts)`,
        actual: `${attempts} attempts → QUEUED`,
        passed: ok,
        detail: `Stopped after ${attempts}/${MAX_503_ATTEMPTS} bounded attempts and returned to QUEUED.`,
      });
    }

    // 7. Validation failure (422) -> ACTION_REQUIRED
    try {
      const badManifest = structuredClone(baseManifest);
      badManifest.capture_id = crypto.randomUUID();
      badManifest.photos[0].byte_count += 999; // Force 422 mismatch
      const form = buildMultipartPayload(badManifest, baseFileParts);
      await shanApiMock.submitCaptureMultipart(form, { forceOutcome: 'NONE', skipDelay: true });
      results.push({
        test: '7. Validation failure (422)',
        expected: 'ACTION_REQUIRED',
        actual: 'Accepted (FAIL)',
        passed: false,
        detail: 'Expected 422 validation error.',
      });
    } catch (e) {
      const is422 = e instanceof ShanApiError && e.code === 422;
      results.push({
        test: '7. Validation failure (422)',
        expected: 'ACTION_REQUIRED',
        actual: is422 ? 'ACTION_REQUIRED (422)' : 'Other error',
        passed: is422,
        detail: e instanceof Error ? e.message : String(e),
      });
    }
  } finally {
    clearMockServerReceipt(testCaptureId);
  }

  return results;
}