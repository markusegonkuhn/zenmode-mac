/**
 * Message types shared by background (work-pass.js), content script and blocked page.
 * Loaded as a plain script in every context, so it only defines one global.
 */
// eslint-disable-next-line no-unused-vars
const WORK_PASS_MESSAGE = Object.freeze({
  GET_INFO: 'workPass/getInfo',
  GRANT: 'workPass/grant',
  CHECK: 'workPass/check'
});
