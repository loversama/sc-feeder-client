import { ref } from 'vue';

/** The theme on this page ('' = Default), for the parts a theme draws differently and not only in other colours. One listener for all of them. */
export const themeId = ref('');
const read = () => { themeId.value = document.documentElement?.dataset.theme ?? ''; };
if (typeof window !== 'undefined') {
  window.addEventListener('voidlog:theme', read);
  read();
}
