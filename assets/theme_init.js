(function () {
  "use strict";
  try {
    var t = localStorage.getItem("ywzdm_share_theme");
    if (t === "dark" || t === "eyecare") {
      document.documentElement.setAttribute("data-theme", t);
    }
    if (localStorage.getItem("ywzdm_share_sidebar") === "1") {
      document.documentElement.setAttribute("data-sidebar", "collapsed");
    }
  } catch (e) {}
})();
