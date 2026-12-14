// lib/store.js for the GitHub version: everything is kept in this browser.
export const userId = () => "";
export const withUser = (id, fn) => fn();
export const read = (name, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(`qt-${name}`)) ?? fallback;
  } catch {
    return fallback;
  }
};
export const write = (name, value) => localStorage.setItem(`qt-${name}`, JSON.stringify(value));
