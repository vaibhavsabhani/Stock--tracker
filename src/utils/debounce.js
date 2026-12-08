/**
 * Debounce helper with cancel method
 *
 * @param {Function} func Function to debounce
 * @param {number} wait Wait time in milliseconds
 * @param {boolean} [immediate=false] Whether to invoke immediately on the leading edge
 * @returns {Function & { cancel: Function }}
 */
export function debounce(func, wait = 350, immediate = false) {
  let timeout = null;
  let lastArgs = null;
  let lastThis = null;

  function debounced(...args) {
    lastArgs = args;
    lastThis = this;

    const callNow = immediate && !timeout;

    if (timeout) {
      clearTimeout(timeout);
    }

    timeout = setTimeout(() => {
      timeout = null;
      if (!immediate) {
        func.apply(lastThis, lastArgs);
      }
    }, wait);

    if (callNow) {
      func.apply(lastThis, lastArgs);
    }
  }

  debounced.cancel = () => {
    if (timeout) {
      clearTimeout(timeout);
      timeout = null;
    }
  };

  return debounced;
}
