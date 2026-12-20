// The parts of Electron the feed path touches. userData points at a temp folder the test chooses.
export const app = { getPath: () => process.env.FEED_TEST_DIR as string, getVersion: () => '0.0.0', isPackaged: false, on: () => {} };
/** Save dialog (Spending "Save as CSV"): FEED_TEST_SAVE_PATH, or cancelled. */
export const dialog = {
  showSaveDialog: async (..._a: unknown[]) => (process.env.FEED_TEST_SAVE_PATH ? { canceled: false, filePath: process.env.FEED_TEST_SAVE_PATH } : { canceled: true }),
};
