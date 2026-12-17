import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

export default {
  preprocess: vitePreprocess(),
  onwarn: (warning, handler) => {
    // Suppress a11y warnings — the original HTML didn't have ARIA roles either
    if (warning.code?.startsWith('a11y')) return;
    handler(warning);
  },
};
