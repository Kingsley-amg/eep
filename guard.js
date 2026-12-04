// Refuse to run inside another site's frame (clickjacking), before anything else loads.
(function () {
  if (window.top !== window.self) {
    try { window.top.location = window.self.location.href; } catch (e) {
      document.documentElement.innerHTML = '<body style="font-family:sans-serif;padding:24px">The Electronic Examination Portal cannot be shown inside another website. <a href="' + location.href.replace(/"/g, '') + '" target="_top">Open it directly</a>.</body>';
      throw new Error('Framed');
    }
  }
})();
