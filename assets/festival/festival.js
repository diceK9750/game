// Decode independently. Failure leaves the readable heading and original icons intact.
(() => {
  const base = document.currentScript.src;
  function reveal(name, key, width, height) {
    const image = new Image();
    image.src = new URL(name, base).href;
    const ready = () => {
      if (image.naturalWidth && (!width || (image.naturalWidth === width && image.naturalHeight === height))) {
        document.documentElement.dataset[key] = 'ready';
      }
    };
    if (image.decode) image.decode().then(ready, () => {});
    else image.onload = ready;
  }
  reveal('logo.webp', 'festivalLogo');
  reveal('pieces.webp', 'pieces', 1728, 1296);
})();
