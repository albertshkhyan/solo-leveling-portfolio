/**
 * Pixel rect of the *visible* image inside an <img> using object-contain + object-bottom.
 * Kept free of three.js so the hero can use it without pulling in the 3D chunk.
 */
export function containedImageRect(img: HTMLImageElement): DOMRect {
  const box = img.getBoundingClientRect();
  const aspect = img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : box.width / box.height;
  let w = box.width;
  let h = box.height;
  if (w / h > aspect) w = h * aspect;
  else h = w / aspect;
  return new DOMRect(box.left + (box.width - w) / 2, box.bottom - h, w, h);
}
