import "reflect-metadata";

import { decorate, injectable } from 'inversify';

class Utils {
  flatten(obj) {
    const output = {};
    const rtnFlatten = (objIn, parentKey = '') => {
      for (const key in objIn) {
        const newParent = parentKey + key;
        const value = objIn[key];
        if (typeof value === 'object') {
          rtnFlatten(value, `${newParent}.`);
        } else {
          output[newParent] = value;
        }
      }
    };
    rtnFlatten(obj);
    return output;
  }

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

  getCallbackUri() {
    const uri = `https://script.google.com/macros/d/${ScriptApp.getScriptId()}/usercallback`;
    Logger.log(uri);
    return uri;
  }
}

decorate(injectable(), Utils);
export { Utils };
