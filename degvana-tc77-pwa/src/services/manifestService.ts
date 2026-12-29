import type {
    CaptureManifest,
    CaptureRecord,
    ContractLookupOutcome,
    ContractLookupSource,
    ContractPhotoView,
    ManifestValidationResult,
} from '../types';
import { calculateSHA256 } from './imageHash';

const ACCEPTED_MEDIA_TYPES = new Set(['image/jpeg', 'image/png']);
const MAX_PHOTOS = 6;
const SHA256_REGEX = /^[a-f0-9]{64}$/i;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const APPROVED_LOOKUP_SOURCES = new Set<ContractLookupSource>([
    'ONLINE',
    'OFFLINE',
    'NOT_LOOKED_UP',
]);

const APPROVED_LOOKUP_OUTCOMES = new Set<Exclude<ContractLookupOutcome, null>>([
    'EXISTING_PRODUCT',
    'EXISTING_CANDIDATE',
    'NEW_GTIN',
    'HOLD',
]);

const APPROVED_VIEWS = new Set<ContractPhotoView>([
    'PRIMARY_BARCODE',
    'FRONT',
    'INGREDIENTS',
    'ALLERGENS',
    'NUTRITION',
    'INSTRUCTIONS',
    'OTHER',
]);

/**
 * Validates the GS1 Modulo-10 check digit for GTIN-8, GTIN-12 (UPC-A),
 * GTIN-13 (EAN-13), or GTIN-14.
 */
export function isValidGs1CheckDigit(digits: string): boolean {
    if (!/^\d+$/.test(digits) || ![8, 12, 13, 14].includes(digits.length)) {
        return false;
    }

    const padded = digits.padStart(14, '0');
    let sum = 0;

    // Positions 0..12 (left to right): alternate weights 3, 1, 3, 1...
    for (let i = 0; i < 13; i++) {
        const num = Number(padded[i]);
        sum += i % 2 === 0 ? num * 3 : num;
    }

    const expectedCheckDigit = (10 - (sum % 10)) % 10;
    const actualCheckDigit = Number(padded[13]);

    return expectedCheckDigit === actualCheckDigit;
}

/**
 * Normalizes a valid GS1 barcode to 14-digit GTIN.
 * Returns null if the length or GS1 check digit is invalid.
 */
export function normalizeGtin(barcodeRaw: string): string | null {
    const digits = barcodeRaw.replace(/\D/g, '');
    if (!isValidGs1CheckDigit(digits)) {
        return null;
    }
    return digits.padStart(14, '0');
}

export function buildCaptureManifest(record: CaptureRecord): CaptureManifest {
    return {
        capture_id: record.captureId,
        created_at: record.createdAt,
        barcode_raw: record.barcode,
        gtin_normalized: normalizeGtin(record.barcode),
        lookup_context: {
            source: record.lookupSource ?? 'NOT_LOOKED_UP',
            outcome: record.lookupOutcome ?? null,
            snapshot_version: null,
        },
        photos: Object.values(record.photos).map((p) => ({
            photo_id: p.photoId,
            original_filename: p.fileName,
            media_type: p.mimeType,
            byte_count: p.fileSize,
            sha256: p.sha256,
            captured_at: p.capturedAt,
            view: p.view,
        })),
    };
}

/**
 * Validates the manifest against Integration Contract V1 AND verifies
 * exact 1-to-1 matching against the actual image Blobs (keyed by photo_id).
 */
export async function validateCaptureManifestAndFiles(
    manifest: CaptureManifest,
    fileParts: Map<string, Blob>
): Promise<ManifestValidationResult> {
    const errors: string[] = [];

    if (!manifest.capture_id?.trim()) errors.push('Missing capture_id.');
    if (!manifest.created_at?.trim()) errors.push('Missing created_at.');
    if (!manifest.barcode_raw?.trim()) errors.push('Missing barcode_raw.');

    // GS1 GTIN check digit validation
    if (!manifest.gtin_normalized || !isValidGs1CheckDigit(manifest.gtin_normalized)) {
        errors.push(
            `Invalid GTIN check digit for barcode "${manifest.barcode_raw}". Check the label or use a valid GS1 GTIN.`
        );
    }

    // lookup_context validation
    if (!manifest.lookup_context) {
        errors.push('Missing lookup_context.');
    } else {
        if (!APPROVED_LOOKUP_SOURCES.has(manifest.lookup_context.source)) {
            errors.push(`Invalid lookup_context.source: "${manifest.lookup_context.source}".`);
        }
        if (
            manifest.lookup_context.outcome !== null &&
            !APPROVED_LOOKUP_OUTCOMES.has(manifest.lookup_context.outcome)
        ) {
            errors.push(`Invalid lookup_context.outcome: "${manifest.lookup_context.outcome}".`);
        }
    }

    // Photo count check
    if (manifest.photos.length === 0) {
        errors.push('Manifest must contain at least 1 photo.');
    } else if (manifest.photos.length > MAX_PHOTOS) {
        errors.push(`Manifest exceeds maximum of ${MAX_PHOTOS} photos.`);
    }

    const seenPhotoIds = new Set<string>();

    for (const photo of manifest.photos) {
        if (!photo.photo_id?.trim() || !UUID_REGEX.test(photo.photo_id)) {
            errors.push(`Invalid or non-UUID photo_id: "${photo.photo_id}"`);
            continue;
        }

        if (seenPhotoIds.has(photo.photo_id)) {
            errors.push(`Duplicate photo_id in manifest: ${photo.photo_id}`);
        }
        seenPhotoIds.add(photo.photo_id);

        if (!APPROVED_VIEWS.has(photo.view)) {
            errors.push(
                `Photo ${photo.photo_id} has unapproved view "${photo.view}". Must be one of: ${Array.from(APPROVED_VIEWS).join(', ')}.`
            );
        }

        if (!photo.original_filename?.trim()) {
            errors.push(`Photo ${photo.photo_id} is missing original_filename.`);
        }

        if (!ACCEPTED_MEDIA_TYPES.has(photo.media_type)) {
            errors.push(
                `Photo ${photo.photo_id} has unsupported media_type "${photo.media_type}". Only image/jpeg and image/png are accepted.`
            );
        }

        if (!photo.captured_at?.trim()) {
            errors.push(`Photo ${photo.photo_id} is missing captured_at.`);
        }

        if (!SHA256_REGEX.test(photo.sha256)) {
            errors.push(`Photo ${photo.photo_id} has an invalid SHA-256 hash.`);
        }

        // Exact file-part matching
        const blob = fileParts.get(photo.photo_id);
        if (!blob) {
            errors.push(`Missing file part for photo_${photo.photo_id} (${photo.view}).`);
            continue;
        }

        if (blob.size !== photo.byte_count) {
            errors.push(
                `Byte count mismatch for photo_${photo.photo_id}: manifest=${photo.byte_count}, file=${blob.size}`
            );
        }

        if (blob.type !== photo.media_type) {
            errors.push(
                `MIME type mismatch for photo_${photo.photo_id}: manifest="${photo.media_type}", blob="${blob.type || 'unknown'}"`
            );
        }

        const actualHash = await calculateSHA256(blob);
        if (actualHash !== photo.sha256) {
            errors.push(`SHA-256 mismatch for photo_${photo.photo_id}: file bytes do not match manifest.`);
        }
    }

    // Ensure no extra/unlisted file parts exist outside the manifest
    for (const partKey of fileParts.keys()) {
        if (!seenPhotoIds.has(partKey)) {
            errors.push(`Extra unlisted file part found: photo_${partKey}`);
        }
    }

    return { valid: errors.length === 0, errors };
}

/**
 * Packages 1 JSON capture part and up to 6 file parts named photo_{photo_id}.
 */
export function buildMultipartPayload(
    manifest: CaptureManifest,
    fileParts: Map<string, Blob>
): FormData {
    const formData = new FormData();
    formData.append(
        'capture',
        new Blob([JSON.stringify(manifest)], { type: 'application/json' }),
        'capture.json'
    );

    for (const photo of manifest.photos) {
        const blob = fileParts.get(photo.photo_id);
        if (blob) {
            formData.append(`photo_${photo.photo_id}`, blob, photo.original_filename);
        }
    }

    return formData;
}