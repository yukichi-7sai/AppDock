/** A requesting view no longer needs the file. */
export class AssetReadCancelled extends Error {}
/** The confirmed bytes or file generation changed. */
export class AssetReadConflict extends Error {}
