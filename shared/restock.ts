export const restockLimit = 1000;

export function* restockBatches(ids: string[], size: number) {
  if (!Number.isInteger(size) || size < 1) throw new RangeError("Invalid batch size");
  for (let start = 0; start < ids.length; start += size) {
    yield ids.slice(start, start + size);
  }
}
