/**
 * Run provider calls outside the request path in production. Tests await the
 * delivery so their assertions can inspect the captured message log.
 */
async function dispatchMessage(label, send) {
  const run = async () => {
    try {
      await send();
    } catch (err) {
      console.error(`[${label}]`, err.message);
    }
  };

  if (process.env.NODE_ENV === 'test') {
    await run();
    return;
  }

  setImmediate(() => {
    void run();
  });
}

module.exports = { dispatchMessage };
