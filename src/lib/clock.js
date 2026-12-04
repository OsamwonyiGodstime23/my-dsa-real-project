export function createClock({ now = () => Date.now() } = {}) {
  if (typeof now !== "function") {
    throw new TypeError("Clock now must be a function");
  }
  return Object.freeze({
    now() {
      const currentTime = now();
      if (!Number.isSafeInteger(currentTime)) {
        throw new TypeError("Clock must return a whole number of milliseconds");
      }
      return currentTime;
    }
  });
}

export function createManualClock(initialTime = Date.now()) {
  if (!Number.isSafeInteger(initialTime)) {
    throw new TypeError("Initial clock time must be a whole number of milliseconds");
  }

  let currentTime = initialTime;
  return {
    now: () => currentTime,
    set(time) {
      if (!Number.isSafeInteger(time)) {
        throw new TypeError("Clock time must be a whole number of milliseconds");
      }
      currentTime = time;
    },
    advance(milliseconds) {
      if (!Number.isSafeInteger(milliseconds)) {
        throw new TypeError("Clock advance must be a whole number of milliseconds");
      }
      currentTime += milliseconds;
    }
  };
}
