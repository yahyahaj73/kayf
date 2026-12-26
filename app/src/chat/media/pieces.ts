/** Runs `fn(0..count-1)`, a few at the same time; the first failure stops the rest. */
export async function inParallel(count: number, fn: (i: number) => Promise<void>, lanes = 3) {
  let next = 0;
  let failed = false;
  const lane = async () => {
    while (!failed && next < count) {
      const i = next;
      next += 1;
      try {
        await fn(i);
      } catch (e) {
        failed = true;
        throw e;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(lanes, count) }, lane));
}
