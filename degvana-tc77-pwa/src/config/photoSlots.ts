export interface PhotoSlotConfig {
  slotId: string;
  fileKey: string;
  order: number;
  label: string;
}

export const REQUIRED_PHOTO_COUNT = 6;

export const PHOTO_SLOTS: PhotoSlotConfig[] = [
  { slotId: 'slot_1', fileKey: 'front', order: 1, label: 'Front' },
  { slotId: 'slot_2', fileKey: 'back', order: 2, label: 'Back' },
  { slotId: 'slot_3', fileKey: 'left', order: 3, label: 'Left' },
  { slotId: 'slot_4', fileKey: 'right', order: 4, label: 'Right' },
  { slotId: 'slot_5', fileKey: 'top', order: 5, label: 'Top' },
  { slotId: 'slot_6', fileKey: 'detail', order: 6, label: 'Detail' },
];

// Retention rule: delete local Blob after confirmed server receipt if false
export const RETAIN_LOCAL_PHOTOS_AFTER_RECEIPT = false;