import type { ContractPhotoView } from '../types';

export interface PhotoSlotConfig {
  slotId: string;
  fileKey: string;
  view: ContractPhotoView;
  label: string;
}

export const PHOTO_SLOTS: PhotoSlotConfig[] = [
  { slotId: 'slot_1', fileKey: 'front', view: 'FRONT', label: 'Front' },
  { slotId: 'slot_2', fileKey: 'primary_barcode', view: 'PRIMARY_BARCODE', label: 'Primary Barcode' },
  { slotId: 'slot_3', fileKey: 'ingredients', view: 'INGREDIENTS', label: 'Ingredients' },
  { slotId: 'slot_4', fileKey: 'allergens', view: 'ALLERGENS', label: 'Allergens' },
  { slotId: 'slot_5', fileKey: 'nutrition', view: 'NUTRITION', label: 'Nutrition' },
  { slotId: 'slot_6', fileKey: 'instructions', view: 'INSTRUCTIONS', label: 'Instructions' },
];

export const REQUIRED_PHOTO_COUNT = PHOTO_SLOTS.length;
export const RETAIN_LOCAL_PHOTOS_AFTER_RECEIPT = true;