class Utils {
  setDataRange(origin, data, force = false) {
    const dataX = data.length;
    const dataY = data[0].length;
    const rng = origin.offset(0, 0, dataX, dataY);
    if (rng.isBlank() || force) {
      rng.clear();
      rng.setValues(data);
    } else {
      origin.setValue(ReferenceError(`Result needs a ${dataX}×${dataY} empty range.`));
    }
  }
}

export { Utils };
