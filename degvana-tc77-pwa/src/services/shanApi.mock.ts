export interface ShanPhotoUploadRequest {
  barcode: string;
  slotId: string;
  operatorId: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  blob: Blob;
}

export interface ShanPhotoReceiptResponse {
  acknowledged: boolean;
  receiptId: string;
  receivedAt: string;
}

export interface ShanApiClient {
  uploadPhoto(req: ShanPhotoUploadRequest): Promise<ShanPhotoReceiptResponse>;
}

// Demo toggle to simulate partial upload failures (0 = never fail, 0.35 = 35% failure rate)
let simulatedFailureRate = 0.25;

export function setSimulatedFailureRate(rate: number): void {
  simulatedFailureRate = Math.max(0, Math.min(1, rate));
}

export function getSimulatedFailureRate(): number {
  return simulatedFailureRate;
}

export const shanApiMock: ShanApiClient = {
  async uploadPhoto(req: ShanPhotoUploadRequest): Promise<ShanPhotoReceiptResponse> {
    if (!navigator.onLine) {
      throw new Error('Device is offline.');
    }

    // Simulate network latency
    await new Promise((resolve) => setTimeout(resolve, 450 + Math.random() * 400));

    if (Math.random() < simulatedFailureRate) {
      throw new Error(`Simulated Shan upload failure for ${req.slotId}`);
    }

    return {
      acknowledged: true,
      receiptId: `SHAN-${req.barcode}-${req.slotId}-${Date.now().toString(36).toUpperCase()}`,
      receivedAt: new Date().toISOString(),
    };
  },
};