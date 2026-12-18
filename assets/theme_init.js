(function () {
  "use strict";
  try {
    var t = localStorage.getItem("ywzdm_share_theme");
    if (t === "dark" || t === "eyecare") {
      document.documentElement.setAttribute("data-theme", t);
    }
  } catch (e) {}
})();
