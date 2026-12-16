/**
 * Trigger a file download from a Blob.
 *
 * Safari can fail to save a download when the object URL is revoked right
 * after the click, so the revoke is delayed well past the start of the
 * download.
 */
export const DOWNLOAD_REVOKE_DELAY_MS = 60_000;

export function downloadBlob(
  blob: Blob,
  filename: string,
  revokeDelayMs: number = DOWNLOAD_REVOKE_DELAY_MS,
): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), revokeDelayMs);
}

export default downloadBlob;
