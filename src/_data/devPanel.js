// Whether the pages show the Spec Explorer: only while Eleventy serves and only when the panel is asked for
// (`WE_DEV_PANEL=1 npm run dev`), which is also when vite.config.mts loads what answers it.
module.exports = {
  on: process.env.WE_DEV_PANEL === '1' && process.env.ELEVENTY_RUN_MODE !== 'build',
};
