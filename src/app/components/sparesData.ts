/**
 * Whether the browser asks to spare the visitor's data: Save-Data is on, or the connection is
 * slower than 4G, where large downloads (the Skills section's live models) are better left out.
 * Only Chromium tells; elsewhere this is false.
 */
export function sparesData(): boolean {
  const { connection } = navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  };
  if (!connection) return false;
  return !!connection.saveData || (connection.effectiveType !== undefined && connection.effectiveType !== '4g');
}
