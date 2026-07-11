class Utils {
  /**
   * Writes data anchored at origin's top-left cell. Clears origin's own
   * full extent first - not just the new data's size - since origin is
   * expected to reflect the previous write's actual footprint (see
   * ApiService.runJob, which resizes the destination named range to
   * match after every write). Without this, a write smaller than the
   * previous one would leave stale rows/columns behind past the new
   * data's edge, easily mistaken for current data.
   * @returns {?GoogleAppsScript.Spreadsheet.Range} The range the new
   *   data was written into (sized to the new data, anchored at
   *   origin's original top-left cell) - null if the write was refused
   *   (non-force call against a destination that isn't blank).
   */
  setDataRange(origin, data, force = false) {
    const dataX = data.length;
    const dataY = data[0].length;
    const newRange = origin.offset(0, 0, dataX, dataY);
    if (!force && !newRange.isBlank()) {
      origin.setValue(ReferenceError(`Result needs a ${dataX}×${dataY} empty range.`));
      return null;
    }
    origin.clear();
    newRange.setValues(data);
    return newRange;
  }
}

export { Utils };
