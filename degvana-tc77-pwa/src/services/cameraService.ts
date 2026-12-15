export interface CapturedImage {
  file: File;
  previewUrl: string;
}

export function captureOriginalImage(fileList: FileList | null): CapturedImage | null {
  if (!fileList || fileList.length === 0) return null;

  const originalFile = fileList[0];
  if (!originalFile.type.startsWith('image/')) {
    throw new Error('Selected file is not a valid image.');
  }

  // Object URL is used only for UI preview; originalFile is stored untouched
  const previewUrl = URL.createObjectURL(originalFile);
  return { file: originalFile, previewUrl };
}

export function revokePreviewUrl(url?: string): void {
  if (url) {
    URL.revokeObjectURL(url);
  }
}