/** Copies of the page's images over the darkened canvas, so dark pages keep images in their original colors. */
export class ImageRegions {
  /** pageView.imageCoordinates appears after rendering if imagesRightClickMinSize is set. */
  static attachTo(pageView) {
    const { canvas, imageCoordinates: coordinates } = pageView;
    if (!canvas || !coordinates?.length || pageView.div.querySelector(":scope > .imageRegions")) {
      return;
    }
    const layer = document.createElement("div");
    layer.className = "imageRegions";
    for (let index = 0; index < coordinates.length; index += 6) {
      layer.append(ImageRegions.#copy(canvas, coordinates.subarray(index, index + 6)));
    }
    pageView.div.append(layer);
  }

  /** An image is given by three corners of a parallelogram, as fractions of the page canvas. */
  static #copy(pageCanvas, [x0, y0, x1, y1, x2, y2]) {
    const xs = [x0, x1, x2, x1 + x2 - x0];
    const ys = [y0, y1, y2, y1 + y2 - y0];
    const { width, height } = pageCanvas;
    const left = Math.max(0, Math.floor(Math.min(...xs) * width));
    const top = Math.max(0, Math.floor(Math.min(...ys) * height));
    const right = Math.min(width, Math.ceil(Math.max(...xs) * width));
    const bottom = Math.min(height, Math.ceil(Math.max(...ys) * height));
    const copy = document.createElement("canvas");
    copy.width = right - left;
    copy.height = bottom - top;
    copy.getContext("2d").drawImage(pageCanvas, left, top, copy.width, copy.height, 0, 0, copy.width, copy.height);
    Object.assign(copy.style, {
      left: `${(left / width) * 100}%`,
      top: `${(top / height) * 100}%`,
      width: `${(copy.width / width) * 100}%`,
      height: `${(copy.height / height) * 100}%`,
    });
    return copy;
  }
}
