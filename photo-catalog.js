globalThis.memoryPhotos = Object.freeze(Array.from({ length: 44 }, (_, index) =>
  "photos/memory-" + String(index + 1).padStart(2, "0") + ".jpg"
));
