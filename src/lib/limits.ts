/**
 * Shared limits for the preview storage bridge. Client, runtime script and
 * server validation all read these values from here.
 */
export const MAX_STORAGE_BYTES = 200_000;
export const MAX_STORAGE_ENTRIES = 300;
export const MAX_STORAGE_KEY_CHARS = 200;
export const MAX_STORAGE_VALUE_CHARS = 200_000;
