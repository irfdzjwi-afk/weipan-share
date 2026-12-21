/* ============================================================================
 * share_charts.js — 零 innerHTML 安全 DOM 工厂 + 统一 HiDPI Canvas 2D 可视化引擎
 * ============================================================================ */
(function (global) {
  "use strict";

  var FONT_STACK = "'ShareDinMed','ShareHarmonyMed','HarmonyOS Sans SC','Microsoft YaHei UI',sans-serif";
  var SVG_NS = "http://www.w3.org/2000/svg";
  var _redrawRegistry = [];
  var _globalHooksBound = false;

  function h(tag, props, children) {
    var el = document.createElement(tag);
    if (props) {
      var keys = Object.keys(props);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        var v = props[k];
        if (v === null || v === undefined || v === false) continue;
        if (k === "class" || k === "className") {
          el.className = String(v);
        } else if (k === "text") {
          el.textContent = String(v);
        } else if (k === "dataset" && typeof v === "object") {
          var dks = Object.keys(v);
          for (var j = 0; j < dks.length; j++) {
            el.dataset[dks[j]] = String(v[dks[j]]);
          }
        } else if (k === "style" && typeof v === "object") {
          var sks = Object.keys(v);
          for (var s = 0; s < sks.length; s++) {
            el.style[sks[s]] = String(v[sks[s]]);
          }
        } else if (k.indexOf("on") === 0 && typeof v === "function") {
          el.addEventListener(k.slice(2).toLowerCase(), v);
        } else if (k === "disabled" || k === "hidden" || k === "checked" || k === "selected") {
          el[k] = Boolean(v);
        } else if (k === "value") {
          el.value = String(v);
        } else if (k === "href") {
          var hrefStr = String(v);
          if (/^https:\/\//i.test(hrefStr)) {
            el.setAttribute("href", hrefStr);
            el.setAttribute("target", "_blank");
            el.setAttribute("rel", "noopener noreferrer");
          }
        } else {
          el.setAttribute(k, String(v));
        }
      }
    }
    appendChildren(el, children);
    return el;
  }

  function appendChildren(parent, children) {
    if (children === null || children === undefined || children === false) return;
    if (Array.isArray(children)) {
      for (var i = 0; i < children.length; i++) appendChildren(parent, children[i]);
      return;
    }
    if (typeof children === "string" || typeof children === "number") {
      parent.appendChild(document.createTextNode(String(children)));
      return;
    }
    if (children instanceof Node) {
      parent.appendChild(children);
    }
  }

  function svgEl(tag, attrs, children) {
    var el = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      var keys = Object.keys(attrs);
      for (var i = 0; i < keys.length; i++) {
        if (attrs[keys[i]] !== null && attrs[keys[i]] !== undefined) {
          el.setAttribute(keys[i], String(attrs[keys[i]]));
        }
      }
    }
    appendChildren(el, children);
    return el;
  }

  function clearEl(el) {
    if (!el) return;
    while (el.firstChild) el.removeChild(el.firstChild);
  }

  function num(v, fb) {
    if (v === null || v === undefined || v === "" || typeof v === "boolean") {
      return fb === undefined ? null : fb;
    }
    var n = Number(v);
    return Number.isFinite(n) ? n : (fb === undefined ? null : fb);
  }

  function fmt(v, d) {
    var n = num(v);
    if (n === null) return "—";
    return n.toFixed(d === undefined ? 2 : d);
  }

  function pct(v, d) {
    var n = num(v);
    if (n === null) return "—";
    var dec = d === undefined ? 2 : d;
    return (n > 0 ? "+" : "") + n.toFixed(dec) + "%";
  }

  function signCls(v) {
    var n = num(v);
    if (n === null || n === 0) return "mut";
    return n > 0 ? "up" : "dn";
  }

  function normCode6(code) {
    var m = String(code || "").match(/(\d{6})/);
    return m ? m[1] : "";
  }

  function safeHex(c, fb) {
    var s = String(c || "").trim();
    return /^#[0-9a-fA-F]{3,8}$/.test(s) ? s : (fb || "#38bdf8");
  }

  function getPalette() {
    var cs = getComputedStyle(document.documentElement);
    function g(name, fb) {
      var v = cs.getPropertyValue(name);
      return (v && v.trim()) ? v.trim() : fb;
    }
    return {
      bg: g("--bg", "#0a0f1e"),
      panel: g("--panel", "#11182c"),
      card: g("--card", "#131c33"),
      txt: g("--txt", "#e2e8f0"),
      txtStrong: g("--txt-strong", "#f8fafc"),
      mut: g("--mut", "#94a3b8"),
      dim: g("--dim", "#64748b"),
      up: g("--up", "#ff5f5c"),
      dn: g("--dn", "#34d399"),
      acc: g("--acc", "#38bdf8"),
      amber: g("--amber", "#fbbf24"),
      orange: g("--orange", "#fb923c"),
      purple: g("--purple", "#a78bfa"),
      ma5: g("--ma5", "#fbbf24"),
      ma10: g("--ma10", "#38bdf8"),
      ma20: g("--ma20", "#c084fc"),
      grid: g("--grid", "rgba(148,163,184,.12)"),
      line: g("--line", "rgba(148,163,184,.18)")
    };
  }

  function registerCanvasRedraw(canvas, fn) {
    canvas._shareRedraw = fn;
    if (!canvas._shareHooked) {
      canvas._shareHooked = true;
      _redrawRegistry.push(canvas);
    }
    if (!_globalHooksBound) {
      _globalHooksBound = true;
      var runAll = function () {
        var alive = [];
        for (var i = 0; i < _redrawRegistry.length; i++) {
          var c = _redrawRegistry[i];
          if (c && c.isConnected) {
            alive.push(c);
            if (c.offsetParent !== null) {
              try { if (typeof c._shareRedraw === "function") c._shareRedraw(); } catch (_) {}
            }
          }
        }
        _redrawRegistry = alive;
      };
      global.addEventListener("ywzdm:theme-changed", function () { requestAnimationFrame(runAll); });
      global.addEventListener("resize", function () { requestAnimationFrame(runAll); });
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(function () { requestAnimationFrame(runAll); });
      }
    }
  }

  function prepCanvas(canvas) {
    var rect = canvas.getBoundingClientRect();
    var w = Math.max(240, Math.round(rect.width || canvas.parentElement.clientWidth || 320));
    var ht = Math.max(160, Math.round(rect.height || canvas.parentElement.clientHeight || 260));
    var dpr = Math.min(global.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(ht * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(ht * dpr);
    }
    var ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx: ctx, w: w, h: ht };
  }

  function calcMA(closes, period) {
    var out = new Array(closes.length);
    var sum = 0;
    for (var i = 0; i < closes.length; i++) {
      sum += closes[i];
      if (i >= period) sum -= closes[i - period];
      out[i] = i >= period - 1 ? sum / period : null;
    }
    return out;
  }

  /* ==================== 1. 情绪半圆仪表盘（纯 SVG DOM） ==================== */
  function polarPt(cx, cy, r, deg) {
    var rad = (deg * Math.PI) / 180;
    return [cx + r * Math.cos(rad), cy - r * Math.sin(rad)];
  }
  function arcPath(cx, cy, r, startDeg, endDeg) {
    var p1 = polarPt(cx, cy, r, startDeg);
    var p2 = polarPt(cx, cy, r, endDeg);
    return "M " + p1[0].toFixed(2) + " " + p1[1].toFixed(2) + " A " + r + " " + r + " 0 0 1 " + p2[0].toFixed(2) + " " + p2[1].toFixed(2);
  }

  function buildSentimentGauge(s) {
    var sent = s || {};
    var score = Math.max(0, Math.min(100, num(sent.score, 50)));
    var tone = String(sent.tone || "mild");
    var cx = 110, cy = 104, r = 82;
    var segs = [
      { a: 180, b: 144, c: "#16a34a" },
      { a: 144, b: 108, c: "#84cc16" },
      { a: 108, b: 72, c: "#f59e0b" },
      { a: 72, b: 36, c: "#f97316" },
      { a: 36, b: 0, c: "#ef4444" }
    ];
    var deg = 180 - score * 1.8;
    var tip = polarPt(cx, cy, r - 12, deg);
    var svg = svgEl("svg", { class: "gauge-svg", viewBox: "0 0 220 122", role: "img", "aria-label": "情绪评分" });
    for (var i = 0; i < segs.length; i++) {
      svg.appendChild(svgEl("path", {
        d: arcPath(cx, cy, r, segs[i].a, segs[i].b),
        fill: "none",
        stroke: segs[i].c,
        "stroke-width": "13",
        "stroke-linecap": "butt",
        opacity: "0.86"
      }));
    }
    svg.appendChild(svgEl("line", {
      x1: cx, y1: cy, x2: tip[0].toFixed(1), y2: tip[1].toFixed(1),
      stroke: "var(--txt-strong)", "stroke-width": "2.6", "stroke-linecap": "round"
    }));
    svg.appendChild(svgEl("circle", { cx: cx, cy: cy, r: "4.5", fill: "var(--txt-strong)" }));
    svg.appendChild(svgEl("text", {
      x: cx, y: cy - 18, "text-anchor": "middle", fill: "var(--txt-strong)",
      "font-size": "24", "font-weight": "800"
    }, fmt(score, 1)));
    svg.appendChild(svgEl("text", {
      x: cx, y: cy - 3, "text-anchor": "middle", fill: "var(--mut)", "font-size": "10.5", "font-weight": "700"
    }, String(sent.tier || "中性") + " · " + String(sent.formula_label || "情绪分")));

    var sub = h("div", { class: "gauge-sub" }, [
      h("span", null, ["涨停 ", h("b", { class: "up mono" }, String(sent.zt_count != null ? sent.zt_count : "—"))]),
      h("span", null, ["跌停 ", h("b", { class: "dn mono" }, String(sent.dt_count != null ? sent.dt_count : "—"))]),
      h("span", null, ["红盘 ", h("b", { class: "mono" }, sent.up_ratio_pct != null ? fmt(sent.up_ratio_pct, 1) + "%" : "—")]),
      h("span", null, ["最高板 ", h("b", { class: "amber mono" }, sent.hmax != null ? sent.hmax + "板" : "—")])
    ]);
    return h("div", { class: "gauge-card" }, [
      svg,
      h("div", { class: "gauge-posture " + tone }, String(sent.posture || "中性观望")),
      sub
    ]);
  }

  /* ==================== 2. 日 K 线 + 均线 + 量能 + 十字光标 Canvas ==================== */
  function drawKlineCanvas(canvas, rawBars, opts) {
    if (!canvas) return;
    var o = opts || {};
    var blind = Boolean(o.blind);
    // 标准化为 {label, o, h, l, c, v, pct}
    var bars = [];
    for (var i = 0; i < (rawBars || []).length; i++) {
      var b = rawBars[i];
      if (!Array.isArray(b)) continue;
      if (blind) {
        var prevC = i > 0 ? rawBars[i - 1][3] : b[0];
        var p = prevC > 0 ? ((b[3] / prevC) - 1) * 100 : 0;
        bars.push({ label: "Day " + (i + 1), o: b[0], h: b[1], l: b[2], c: b[3], v: b[4], pct: p });
      } else {
        var ds = String(b[0]);
        var lbl = ds.length === 8 ? (ds.slice(0, 4) + "-" + ds.slice(4, 6) + "-" + ds.slice(6, 8)) : ds;
        bars.push({ label: lbl, o: b[1], h: b[2], l: b[3], c: b[4], v: b[5], pct: b[6] });
      }
    }

    var state = canvas._klState || { viewCount: 60, hoverIdx: -1 };
    if (o.resetView) {
      state.viewCount = Math.min(Math.max(o.defaultView || 60, 25), Math.max(bars.length, 25));
      state.hoverIdx = -1;
    }
    canvas._klState = state;
    canvas._klBars = bars;
    canvas._klOpts = o;

    function render() {
      var curBars = canvas._klBars || [];
      var curOpts = canvas._klOpts || {};
      var pal = getPalette();
      var dim = prepCanvas(canvas);
      var ctx = dim.ctx, W = dim.w, H = dim.h;

      ctx.fillStyle = pal.panel;
      ctx.fillRect(0, 0, W, H);
      if (!curBars.length) {
        ctx.fillStyle = pal.mut;
        ctx.font = "600 13px " + FONT_STACK;
        ctx.textAlign = "center";
        ctx.fillText("暂无 K 线数据", W / 2, H / 2);
        return;
      }

      var closesAll = curBars.map(function (x) { return x.c; });
      var volsAll = curBars.map(function (x) { return x.v; });
      var ma5All = calcMA(closesAll, 5);
      var ma10All = calcMA(closesAll, 10);
      var ma20All = calcMA(closesAll, 20);
      var vma5All = calcMA(volsAll, 5);

      var nVis = Math.min(curBars.length, Math.max(20, state.viewCount || 60));
      var startIdx = Math.max(0, curBars.length - nVis);
      var padL = 10, padR = 56, padT = 14, padB = 22;
      var plotW = W - padL - padR;
      var mainH = Math.round((H - padT - padB) * 0.70);
      var volTop = padT + mainH + 10;
      var volH = Math.max(36, H - padB - volTop);

      var hi = -Infinity, lo = Infinity, maxV = 0;
      for (var i = startIdx; i < curBars.length; i++) {
        var b = curBars[i];
        if (b.h > hi) hi = b.h;
        if (b.l < lo) lo = b.l;
        if (ma5All[i] !== null) { hi = Math.max(hi, ma5All[i]); lo = Math.min(lo, ma5All[i]); }
        if (ma10All[i] !== null) { hi = Math.max(hi, ma10All[i]); lo = Math.min(lo, ma10All[i]); }
        if (ma20All[i] !== null) { hi = Math.max(hi, ma20All[i]); lo = Math.min(lo, ma20All[i]); }
        if (b.v > maxV) maxV = b.v;
      }
      if (!Number.isFinite(hi) || hi <= lo) { hi = lo + 1; }
      var span = (hi - lo) * 0.08;
      hi += span; lo = Math.max(0.01, lo - span);
      if (maxV <= 0) maxV = 1;

      function yPrice(p) { return padT + ((hi - p) / (hi - lo)) * mainH; }
      function yVol(v) { return volTop + volH - (v / maxV) * volH; }
      var step = plotW / Math.max(nVis, 1);
      var barW = Math.max(2, Math.min(11, Math.floor(step * 0.68)));

      // 网格与右轴价格刻度
      ctx.strokeStyle = pal.grid;
      ctx.lineWidth = 1;
      ctx.font = "600 10.5px " + FONT_STACK;
      ctx.fillStyle = pal.dim;
      ctx.textAlign = "left";
      for (var g = 0; g <= 4; g++) {
        var gy = Math.round(padT + (mainH * g) / 4) + 0.5;
        ctx.beginPath(); ctx.moveTo(padL, gy); ctx.lineTo(W - padR, gy); ctx.stroke();
        var gp = hi - ((hi - lo) * g) / 4;
        ctx.fillText(gp.toFixed(2), W - padR + 5, gy + 3.5);
      }
      // 分隔线
      ctx.beginPath(); ctx.moveTo(padL, Math.round(volTop - 4) + 0.5); ctx.lineTo(W - padR, Math.round(volTop - 4) + 0.5); ctx.stroke();

      // 可选结算分割线（爆竹复盘后 10 根）
      if (typeof curOpts.splitIdx === "number" && curOpts.splitIdx >= startIdx && curOpts.splitIdx < curBars.length) {
        var sx = Math.round(padL + (curOpts.splitIdx - startIdx) * step) + 0.5;
        ctx.save();
        ctx.fillStyle = "rgba(251,191,36,0.08)";
        ctx.fillRect(sx, padT, W - padR - sx, H - padT - padB);
        ctx.strokeStyle = pal.amber;
        ctx.setLineDash([4, 3]);
        ctx.beginPath(); ctx.moveTo(sx, padT); ctx.lineTo(sx, H - padB); ctx.stroke();
        ctx.fillStyle = pal.amber;
        ctx.font = "700 10px " + FONT_STACK;
        ctx.fillText("结算后走势", Math.min(sx + 4, W - padR - 56), padT + 11);
        ctx.restore();
      }

      // 蜡烛 + 量柱
      for (var j = startIdx; j < curBars.length; j++) {
        var k = curBars[j];
        var cx = padL + (j - startIdx + 0.5) * step;
        var isUp = k.c >= k.o;
        var col = isUp ? pal.up : pal.dn;
        var yo = yPrice(k.o), yc = yPrice(k.c), yh = yPrice(k.h), yl = yPrice(k.l);

        ctx.strokeStyle = col;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(Math.round(cx) + 0.5, yh);
        ctx.lineTo(Math.round(cx) + 0.5, yl);
        ctx.stroke();

        var topY = Math.min(yo, yc);
        var bodyH = Math.max(1.5, Math.abs(yc - yo));
        ctx.fillStyle = col;
        ctx.fillRect(Math.round(cx - barW / 2), topY, barW, bodyH);

        // 成交量柱
        var vy = yVol(k.v);
        ctx.globalAlpha = 0.72;
        ctx.fillRect(Math.round(cx - barW / 2), vy, barW, Math.max(1, volTop + volH - vy));
        ctx.globalAlpha = 1.0;
      }

      // 均线 MA5 / MA10 / MA20
      var maDefs = [
        { arr: ma5All, col: pal.ma5 },
        { arr: ma10All, col: pal.ma10 },
        { arr: ma20All, col: pal.ma20 }
      ];
      for (var m = 0; m < maDefs.length; m++) {
        ctx.strokeStyle = maDefs[m].col;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        var started = false;
        for (var idx = startIdx; idx < curBars.length; idx++) {
          var mv = maDefs[m].arr[idx];
          if (mv === null) continue;
          var mx = padL + (idx - startIdx + 0.5) * step;
          var my = yPrice(mv);
          if (!started) { ctx.moveTo(mx, my); started = true; } else { ctx.lineTo(mx, my); }
        }
        ctx.stroke();
      }

      // 量均线 VOL-MA5
      ctx.strokeStyle = pal.amber;
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      var vStart = false;
      for (var vi = startIdx; vi < curBars.length; vi++) {
        if (vma5All[vi] === null) continue;
        var vx = padL + (vi - startIdx + 0.5) * step;
        var vy2 = yVol(vma5All[vi]);
        if (!vStart) { ctx.moveTo(vx, vy2); vStart = true; } else { ctx.lineTo(vx, vy2); }
      }
      ctx.stroke();

      // 爆竹 B/S 交易标记
      if (Array.isArray(curOpts.markers)) {
        for (var t = 0; t < curOpts.markers.length; t++) {
          var mk = curOpts.markers[t];
          if (mk.idx < startIdx || mk.idx >= curBars.length) continue;
          var bx = padL + (mk.idx - startIdx + 0.5) * step;
          var kb = curBars[mk.idx];
          var isBuy = mk.side === "B";
          var by = isBuy ? Math.min(padT + mainH - 6, yPrice(kb.l) + 12) : Math.max(padT + 10, yPrice(kb.h) - 10);
          ctx.fillStyle = isBuy ? pal.up : pal.dn;
          ctx.beginPath();
          ctx.arc(bx, by, 7, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#ffffff";
          ctx.font = "800 9.5px " + FONT_STACK;
          ctx.textAlign = "center";
          ctx.fillText(mk.side, bx, by + 3.3);
        }
      }

      // 底部日期/序号刻度
      ctx.fillStyle = pal.dim;
      ctx.font = "600 10px " + FONT_STACK;
      ctx.textAlign = "center";
      var tickCount = Math.min(5, curBars.length - startIdx);
      for (var ti = 0; ti < tickCount; ti++) {
        var bIdx = startIdx + Math.floor(((curBars.length - 1 - startIdx) * ti) / Math.max(1, tickCount - 1));
        var tx = padL + (bIdx - startIdx + 0.5) * step;
        var tLbl = curBars[bIdx].label;
        ctx.fillText(tLbl.length > 5 && !blind ? tLbl.slice(5) : tLbl, Math.max(padL + 22, Math.min(W - padR - 22, tx)), H - 6);
      }

      // 十字光标
      var hIdx = state.hoverIdx;
      var activeIdx = (hIdx >= startIdx && hIdx < curBars.length) ? hIdx : (curBars.length - 1);
      if (hIdx >= startIdx && hIdx < curBars.length) {
        var hx = Math.round(padL + (hIdx - startIdx + 0.5) * step) + 0.5;
        var hy = Math.round(yPrice(curBars[hIdx].c)) + 0.5;
        ctx.save();
        ctx.strokeStyle = pal.acc;
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(hx, padT); ctx.lineTo(hx, H - padB); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(padL, hy); ctx.lineTo(W - padR, hy); ctx.stroke();
        ctx.restore();
      }

      if (typeof curOpts.onHover === "function" && curBars[activeIdx]) {
        curOpts.onHover({
          idx: activeIdx,
          bar: curBars[activeIdx],
          ma5: ma5All[activeIdx],
          ma10: ma10All[activeIdx],
          ma20: ma20All[activeIdx]
        });
      }
    }

    if (!canvas._klEventsBound) {
      canvas._klEventsBound = true;
      var updateHover = function (clientX) {
        var curBars = canvas._klBars || [];
        if (!curBars.length) return;
        var rect = canvas.getBoundingClientRect();
        var x = clientX - rect.left;
        var nVis = Math.min(curBars.length, Math.max(20, state.viewCount || 60));
        var startIdx = Math.max(0, curBars.length - nVis);
        var plotW = Math.max(1, rect.width - 66);
        var rel = Math.floor(((x - 10) / plotW) * nVis);
        if (rel >= 0 && rel < nVis) {
          state.hoverIdx = startIdx + rel;
          render();
        }
      };
      canvas.addEventListener("mousemove", function (e) { updateHover(e.clientX); });
      canvas.addEventListener("mouseleave", function () { state.hoverIdx = -1; render(); });
      canvas.addEventListener("touchmove", function (e) {
        if (e.touches && e.touches[0]) { updateHover(e.touches[0].clientX); }
      }, { passive: true });
      canvas.addEventListener("wheel", function (e) {
        e.preventDefault();
        var curBars = canvas._klBars || [];
        var delta = e.deltaY > 0 ? 8 : -8;
        state.viewCount = Math.max(22, Math.min(Math.max(curBars.length, 22), (state.viewCount || 60) + delta));
        render();
      }, { passive: false });
    }

    registerCanvasRedraw(canvas, render);
    render();
  }

  /* ==================== 3. 通用四象限散点 Canvas（板块轮动 / 资金四象限） ==================== */
  function drawScatterQuadrant(canvas, points, opts) {
    if (!canvas) return;
    var o = opts || {};
    canvas._sqPts = points || [];
    canvas._sqOpts = o;
    var hoverPt = null;

    function render() {
      var pts = canvas._sqPts || [];
      var curOpts = canvas._sqOpts || {};
      var pal = getPalette();
      var dim = prepCanvas(canvas);
      var ctx = dim.ctx, W = dim.w, H = dim.h;

      ctx.fillStyle = pal.card;
      ctx.fillRect(0, 0, W, H);
      if (!pts.length) {
        ctx.fillStyle = pal.mut;
        ctx.font = "600 12.5px " + FONT_STACK;
        ctx.textAlign = "center";
        ctx.fillText("暂无四象限数据", W / 2, H / 2);
        return;
      }

      var padL = 42, padR = 16, padT = 20, padB = 28;
      var pw = W - padL - padR, ph = H - padT - padB;
      var xs = pts.map(function (p) { return num(p[curOpts.xKey || "x"], 0); });
      var ys = pts.map(function (p) { return num(p[curOpts.yKey || "y"], 0); });
      var maxAbsX = Math.max(1.5, Math.max.apply(null, xs.map(Math.abs)) * 1.15);
      var maxAbsY = Math.max(1.5, Math.max.apply(null, ys.map(Math.abs)) * 1.15);

      function toX(v) { return padL + ((v + maxAbsX) / (2 * maxAbsX)) * pw; }
      function toY(v) { return padT + ((maxAbsY - v) / (2 * maxAbsY)) * ph; }
      var zx = Math.round(toX(0)) + 0.5;
      var zy = Math.round(toY(0)) + 0.5;

      // 象限背景水印
      var ql = curOpts.quadLabels || ["主升强势", "逆势抗跌", "弱势双杀", "跟涨乏力"];
      ctx.font = "700 11px " + FONT_STACK;
      ctx.fillStyle = pal.dim;
      ctx.globalAlpha = 0.65;
      ctx.textAlign = "right"; ctx.fillText(ql[0], W - padR - 4, padT + 13);
      ctx.textAlign = "left"; ctx.fillText(ql[1], padL + 6, padT + 13);
      ctx.textAlign = "left"; ctx.fillText(ql[2], padL + 6, H - padB - 6);
      ctx.textAlign = "right"; ctx.fillText(ql[3], W - padR - 4, H - padB - 6);
      ctx.globalAlpha = 1;

      // 坐标零轴
      ctx.strokeStyle = pal.line;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(padL, zy); ctx.lineTo(W - padR, zy); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(zx, padT); ctx.lineTo(zx, H - padB); ctx.stroke();

      // 轴标签
      ctx.fillStyle = pal.dim;
      ctx.font = "600 10px " + FONT_STACK;
      ctx.textAlign = "center";
      ctx.fillText(curOpts.xLabel || "X", padL + pw / 2, H - 7);
      ctx.textAlign = "left";
      ctx.fillText(curOpts.yLabel || "Y", 4, padT - 6);

      var screenPts = [];
      for (var i = 0; i < pts.length; i++) {
        var p = pts[i];
        var xv = num(p[curOpts.xKey || "x"], 0);
        var yv = num(p[curOpts.yKey || "y"], 0);
        var sx = toX(xv), sy = toY(yv);
        var r = (xv >= 0 && yv >= 0) ? 5.2 : 4.2;
        var col = (xv >= 0 && yv >= 0) ? pal.up : (xv < 0 && yv >= 0 ? pal.amber : (xv < 0 && yv < 0 ? pal.dn : pal.acc));
        screenPts.push({ p: p, sx: sx, sy: sy, r: r, col: col, xv: xv, yv: yv });

        ctx.fillStyle = col;
        ctx.globalAlpha = (hoverPt && hoverPt.p === p) ? 1.0 : 0.78;
        ctx.beginPath();
        ctx.arc(sx, sy, (hoverPt && hoverPt.p === p) ? r + 2.5 : r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // 标注最极端 12 个板块名，避免重叠
      var ranked = screenPts.slice().sort(function (a, b) {
        return (Math.abs(b.xv) / maxAbsX + Math.abs(b.yv) / maxAbsY) - (Math.abs(a.xv) / maxAbsX + Math.abs(a.yv) / maxAbsY);
      });
      ctx.font = "700 10px " + FONT_STACK;
      ctx.textAlign = "left";
      var placed = [];
      for (var k = 0; k < ranked.length && placed.length < 14; k++) {
        var sp = ranked[k];
        var tooClose = false;
        for (var u = 0; u < placed.length; u++) {
          if (Math.abs(placed[u].sx - sp.sx) < 54 && Math.abs(placed[u].sy - sp.sy) < 14) { tooClose = true; break; }
        }
        if (tooClose) continue;
        placed.push(sp);
        ctx.fillStyle = pal.txt;
        var tx = sp.sx + 7 > W - padR - 46 ? sp.sx - 46 : sp.sx + 7;
        ctx.fillText(String(sp.p.name || "").slice(0, 6), tx, sp.sy + 3.5);
      }

      if (hoverPt) {
        ctx.strokeStyle = pal.txtStrong;
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(hoverPt.sx, hoverPt.sy, hoverPt.r + 3.5, 0, Math.PI * 2); ctx.stroke();
      }
      canvas._sqScreen = screenPts;
    }

    if (!canvas._sqBound) {
      canvas._sqBound = true;
      canvas.addEventListener("mousemove", function (e) {
        var list = canvas._sqScreen || [];
        var rect = canvas.getBoundingClientRect();
        var mx = e.clientX - rect.left, my = e.clientY - rect.top;
        var best = null, bestD = 18;
        for (var i = 0; i < list.length; i++) {
          var d = Math.hypot(list[i].sx - mx, list[i].sy - my);
          if (d < bestD) { bestD = d; best = list[i]; }
        }
        hoverPt = best;
        render();
        if (typeof canvas._sqOpts.onHover === "function") {
          canvas._sqOpts.onHover(best ? best.p : null, mx, my);
        }
      });
      canvas.addEventListener("mouseleave", function () {
        hoverPt = null;
        render();
        if (typeof canvas._sqOpts.onHover === "function") canvas._sqOpts.onHover(null, 0, 0);
      });
      canvas.addEventListener("touchstart", function (e) {
        if (!e.touches || !e.touches[0]) return;
        var list = canvas._sqScreen || [];
        var rect = canvas.getBoundingClientRect();
        var mx = e.touches[0].clientX - rect.left, my = e.touches[0].clientY - rect.top;
        var best = null, bestD = 26;
        for (var i = 0; i < list.length; i++) {
          var d = Math.hypot(list[i].sx - mx, list[i].sy - my);
          if (d < bestD) { bestD = d; best = list[i]; }
        }
        hoverPt = best;
        render();
        if (typeof canvas._sqOpts.onHover === "function") {
          canvas._sqOpts.onHover(best ? best.p : null, mx, my);
        }
      }, { passive: true });
      canvas.addEventListener("click", function () {
        if (hoverPt && typeof canvas._sqOpts.onSelect === "function") {
          canvas._sqOpts.onSelect(hoverPt.p);
        }
      });
    }

    registerCanvasRedraw(canvas, render);
    render();
  }

  /* ==================== 4. 板块成交额涨跌热力图 Treemap Canvas ==================== */
  function drawTreemapHeatmap(canvas, boards, onSelect) {
    if (!canvas) return;
    canvas._tmBoards = (boards || []).slice(0, 42);
    canvas._tmOnSelect = onSelect;

    function layoutStrip(items, x, y, w, h, out) {
      if (!items.length || w <= 2 || h <= 2) return;
      var total = items.reduce(function (a, b) { return a + Math.max(1, num(b.amt_yi, 1)); }, 0);
      var horizontal = w >= h;
      var cursor = 0;
      // 分成行/列切片，控制长宽比
      var idx = 0;
      while (idx < items.length) {
        var remaining = items.slice(idx);
        var remTotal = remaining.reduce(function (a, b) { return a + Math.max(1, num(b.amt_yi, 1)); }, 0);
        var take = Math.max(1, Math.min(remaining.length, Math.round(Math.sqrt(remaining.length) * 1.15)));
        var slice = remaining.slice(0, take);
        var sliceSum = slice.reduce(function (a, b) { return a + Math.max(1, num(b.amt_yi, 1)); }, 0);
        var ratio = sliceSum / Math.max(remTotal, 1);
        if (horizontal) {
          var remW = Math.max(0, w - cursor);
          var stripW = (idx + take >= items.length) ? remW : Math.min(remW, Math.max(24, remW * ratio));
          var sy = y;
          for (var i = 0; i < slice.length; i++) {
            var it = slice[i];
            var bh = (i === slice.length - 1) ? (y + h - sy) : (h * (Math.max(1, num(it.amt_yi, 1)) / sliceSum));
            out.push({ b: it, x: x + cursor, y: sy, w: stripW, h: bh });
            sy += bh;
          }
          cursor += stripW;
        } else {
          var remH = Math.max(0, h - cursor);
          var stripH = (idx + take >= items.length) ? remH : Math.min(remH, Math.max(24, remH * ratio));
          var sx = x;
          for (var j = 0; j < slice.length; j++) {
            var it2 = slice[j];
            var bw = (j === slice.length - 1) ? (x + w - sx) : (w * (Math.max(1, num(it2.amt_yi, 1)) / sliceSum));
            out.push({ b: it2, x: sx, y: y + cursor, w: bw, h: stripH });
            sx += bw;
          }
          cursor += stripH;
        }
        idx += take;
      }
      return total;
    }

    function pctColor(p) {
      if (p >= 3.5) return "#c81e1e";
      if (p >= 2.0) return "#dc2626";
      if (p >= 0.8) return "#b91c1c";
      if (p > 0.05) return "#7f1d1d";
      if (p <= -3.5) return "#047857";
      if (p <= -2.0) return "#059669";
      if (p <= -0.8) return "#065f46";
      if (p < -0.05) return "#064e3b";
      return "#334155";
    }

    function render() {
      var list = canvas._tmBoards || [];
      var pal = getPalette();
      var dim = prepCanvas(canvas);
      var ctx = dim.ctx, W = dim.w, H = dim.h;
      ctx.fillStyle = pal.bg;
      ctx.fillRect(0, 0, W, H);
      if (!list.length) {
        ctx.fillStyle = pal.mut;
        ctx.font = "600 12.5px " + FONT_STACK;
        ctx.textAlign = "center";
        ctx.fillText("暂无板块热力图数据", W / 2, H / 2);
        return;
      }
      var rects = [];
      layoutStrip(list, 2, 2, W - 4, H - 4, rects);
      canvas._tmRects = rects;

      for (var i = 0; i < rects.length; i++) {
        var r = rects[i];
        var p = num(r.b.pct, 0);
        ctx.fillStyle = pctColor(p);
        ctx.fillRect(r.x + 1, r.y + 1, Math.max(0, r.w - 2), Math.max(0, r.h - 2));
        ctx.strokeStyle = pal.bg;
        ctx.lineWidth = 1;
        ctx.strokeRect(r.x + 0.5, r.y + 0.5, Math.max(0, r.w - 1), Math.max(0, r.h - 1));

        if (r.w >= 46 && r.h >= 28) {
          ctx.fillStyle = "#f8fafc";
          ctx.textAlign = "center";
          ctx.font = "700 " + (r.w > 90 && r.h > 46 ? "12" : "10.5") + "px " + FONT_STACK;
          var nm = String(r.b.name || "");
          if (nm.length > 6 && r.w < 78) nm = nm.slice(0, 5);
          ctx.fillText(nm, r.x + r.w / 2, r.y + r.h / 2 - (r.h >= 40 ? 2 : -4));
          if (r.h >= 40) {
            ctx.font = "700 10.5px " + FONT_STACK;
            ctx.fillText((p > 0 ? "+" : "") + p.toFixed(2) + "%", r.x + r.w / 2, r.y + r.h / 2 + 13);
          }
        }
      }
    }

    if (!canvas._tmBound) {
      canvas._tmBound = true;
      canvas.addEventListener("click", function (e) {
        var rects = canvas._tmRects || [];
        var rect = canvas.getBoundingClientRect();
        var mx = e.clientX - rect.left, my = e.clientY - rect.top;
        for (var i = 0; i < rects.length; i++) {
          var r = rects[i];
          if (mx >= r.x && mx <= r.x + r.w && my >= r.y && my <= r.y + r.h) {
            if (typeof canvas._tmOnSelect === "function") canvas._tmOnSelect(r.b);
            break;
          }
        }
      });
    }

    registerCanvasRedraw(canvas, render);
    render();
  }

  /* ==================== 5. 神经雷达 6 维态势多边形 Canvas ==================== */
  function drawNeuralRadar(canvas, nr) {
    if (!canvas) return;
    canvas._nrData = nr || {};

    function render() {
      var data = canvas._nrData || {};
      var pal = getPalette();
      var dim = prepCanvas(canvas);
      var ctx = dim.ctx, W = dim.w, H = dim.h;
      ctx.fillStyle = pal.card;
      ctx.fillRect(0, 0, W, H);

      var scores = data.scores || [];
      var reg = data.regime || {};
      if (!scores.length) {
        ctx.fillStyle = pal.mut;
        ctx.font = "600 12.5px " + FONT_STACK;
        ctx.textAlign = "center";
        ctx.fillText("暂无神经雷达数据", W / 2, H / 2);
        return;
      }

      var top5 = scores.slice(0, 5);
      var avgCont = top5.reduce(function (a, s) { return a + num(s.p_continue, 0.35); }, 0) / top5.length;
      var avgBreadth = top5.reduce(function (a, s) { return a + num(s.breadth_ma20, 50); }, 0) / top5.length;
      var avgBleed = top5.reduce(function (a, s) { return a + num(s.p_bleed, 0.3); }, 0) / top5.length;
      var ztCnt = num(reg.zt_cnt, 35);
      var zbRaw = num(reg.zb_rate, 35);
      var zbPct = zbRaw <= 1 ? zbRaw * 100 : zbRaw;
      var liq = 65 + Math.max(-40, Math.min(35, num(reg.shortfall_pct, 0) * 1.5));

      var axes = [
        { k: "主线延续", v: Math.min(100, Math.max(10, avgCont * 160)) },
        { k: "趋势广度", v: Math.min(100, Math.max(10, avgBreadth)) },
        { k: "涨停动能", v: Math.min(100, Math.max(10, (ztCnt / 80) * 100)) },
        { k: "增量流动", v: Math.min(100, Math.max(10, liq)) },
        { k: "封板稳度", v: Math.min(100, Math.max(10, 100 - zbPct)) },
        { k: "抗抽血力", v: Math.min(100, Math.max(10, (1 - avgBleed) * 100)) }
      ];

      var cx = W / 2, cy = H / 2 + 4;
      var rad = Math.min(W, H) * 0.34;
      var N = axes.length;

      // 同心六边形网格
      for (var ring = 1; ring <= 4; ring++) {
        var rr = (rad * ring) / 4;
        ctx.strokeStyle = pal.grid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (var i = 0; i < N; i++) {
          var ang = -Math.PI / 2 + (i * 2 * Math.PI) / N;
          var px = cx + rr * Math.cos(ang), py = cy + rr * Math.sin(ang);
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
      }
      for (var j = 0; j < N; j++) {
        var a2 = -Math.PI / 2 + (j * 2 * Math.PI) / N;
        ctx.strokeStyle = pal.grid;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + rad * Math.cos(a2), cy + rad * Math.sin(a2)); ctx.stroke();
        var lx = cx + (rad + 22) * Math.cos(a2);
        var ly = cy + (rad + 18) * Math.sin(a2);
        ctx.fillStyle = pal.txt;
        ctx.font = "700 11px " + FONT_STACK;
        ctx.textAlign = "center";
        ctx.fillText(axes[j].k + " " + Math.round(axes[j].v), lx, ly + 4);
      }

      // 实心多边形
      ctx.beginPath();
      for (var k = 0; k < N; k++) {
        var a3 = -Math.PI / 2 + (k * 2 * Math.PI) / N;
        var vr = (axes[k].v / 100) * rad;
        var vx = cx + vr * Math.cos(a3), vy = cy + vr * Math.sin(a3);
        if (k === 0) ctx.moveTo(vx, vy); else ctx.lineTo(vx, vy);
      }
      ctx.closePath();
      ctx.fillStyle = "rgba(56,189,248,0.22)";
      ctx.fill();
      ctx.strokeStyle = pal.acc;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    registerCanvasRedraw(canvas, render);
    render();
  }

  /* ==================== 6. A200 净值 vs 中证 1000 双曲线 Canvas ==================== */
  function drawA200Equity(canvas, eodHistory, summary, benchmark) {
    if (!canvas) return;
    canvas._eqArgs = { eod: eodHistory || [], summary: summary || {}, bm: benchmark || {} };

    function render() {
      var args = canvas._eqArgs || {};
      var pal = getPalette();
      var dim = prepCanvas(canvas);
      var ctx = dim.ctx, W = dim.w, H = dim.h;
      ctx.fillStyle = pal.card;
      ctx.fillRect(0, 0, W, H);

      var pts = (args.eod || []).slice();
      if (!pts.length) {
        pts = [{ date: "起始", nav: 1.0, csi1000_eq_nav: 1.0 }];
      }
      // 始终前置净值 1.0000 基点，保证单日/双日也有直观折线
      if (pts.length === 1 || num(pts[0].nav, 1) !== 1) {
        pts.unshift({ date: "基期", nav: 1.0, csi1000_eq_nav: 1.0 });
      }
      // 追加当前实时净值点（若日期更新）
      var curNav = num(args.summary.nav);
      var curBm = num(args.bm.equal_exposure_nav);
      if (curNav !== null && pts[pts.length - 1].nav !== curNav) {
        pts.push({ date: "实时", nav: curNav, csi1000_eq_nav: curBm !== null ? curBm : 1.0 });
      }

      var padL = 52, padR = 26, padT = 22, padB = 26;
      var pw = W - padL - padR, ph = H - padT - padB;
      var vals = [];
      for (var i = 0; i < pts.length; i++) {
        vals.push(num(pts[i].nav, 1.0));
        if (num(pts[i].csi1000_eq_nav) !== null) vals.push(num(pts[i].csi1000_eq_nav, 1.0));
      }
      var hi = Math.max.apply(null, vals);
      var lo = Math.min.apply(null, vals);
      var pad = Math.max(0.008, (hi - lo) * 0.25);
      hi += pad; lo -= pad;

      function xOf(idx) { return padL + (idx / Math.max(1, pts.length - 1)) * pw; }
      function yOf(v) { return padT + ((hi - v) / Math.max(0.0001, hi - lo)) * ph; }

      // 网格 + 1.0000 基准线
      ctx.strokeStyle = pal.grid;
      ctx.lineWidth = 1;
      ctx.font = "600 10.5px " + FONT_STACK;
      ctx.fillStyle = pal.dim;
      ctx.textAlign = "right";
      for (var g = 0; g <= 4; g++) {
        var gy = Math.round(padT + (ph * g) / 4) + 0.5;
        ctx.beginPath(); ctx.moveTo(padL, gy); ctx.lineTo(W - padR, gy); ctx.stroke();
        var gv = hi - ((hi - lo) * g) / 4;
        ctx.fillText(gv.toFixed(4), padL - 6, gy + 3.5);
      }

      // 中证 1000 等仓基准虚线
      ctx.save();
      ctx.strokeStyle = pal.mut;
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (var j = 0; j < pts.length; j++) {
        var bv = num(pts[j].csi1000_eq_nav, 1.0);
        if (j === 0) ctx.moveTo(xOf(j), yOf(bv)); else ctx.lineTo(xOf(j), yOf(bv));
      }
      ctx.stroke();
      ctx.restore();

      // A200 实线 + 渐变面积
      ctx.beginPath();
      for (var k = 0; k < pts.length; k++) {
        var nv = num(pts[k].nav, 1.0);
        if (k === 0) ctx.moveTo(xOf(k), yOf(nv)); else ctx.lineTo(xOf(k), yOf(nv));
      }
      ctx.strokeStyle = pal.acc;
      ctx.lineWidth = 2.4;
      ctx.stroke();

      ctx.lineTo(xOf(pts.length - 1), padT + ph);
      ctx.lineTo(xOf(0), padT + ph);
      ctx.closePath();
      ctx.fillStyle = "rgba(56,189,248,0.12)";
      ctx.fill();

      // 顶点圆点与底部日期
      ctx.fillStyle = pal.dim;
      ctx.font = "600 10px " + FONT_STACK;
      ctx.textAlign = "center";
      for (var d = 0; d < pts.length; d++) {
        var px = xOf(d), py = yOf(num(pts[d].nav, 1.0));
        ctx.fillStyle = pal.acc;
        ctx.beginPath(); ctx.arc(px, py, 3.2, 0, Math.PI * 2); ctx.fill();
        if (pts.length <= 8 || d === 0 || d === pts.length - 1 || d % Math.ceil(pts.length / 6) === 0) {
          ctx.fillStyle = pal.dim;
          ctx.fillText(String(pts[d].date || "").slice(-5), px, H - 7);
        }
      }

      // 图例
      ctx.textAlign = "left";
      ctx.font = "700 11px " + FONT_STACK;
      ctx.fillStyle = pal.acc; ctx.fillText("● A200 模拟净值", padL + 4, 14);
      ctx.fillStyle = pal.mut; ctx.fillText("--- 中证1000等仓基准", padL + 114, 14);
    }

    registerCanvasRedraw(canvas, render);
    render();
  }

  global.ShareUI = {
    h: h,
    svgEl: svgEl,
    clearEl: clearEl,
    num: num,
    fmt: fmt,
    pct: pct,
    signCls: signCls,
    normCode6: normCode6,
    safeHex: safeHex,
    buildSentimentGauge: buildSentimentGauge,
    drawKlineCanvas: drawKlineCanvas,
    drawScatterQuadrant: drawScatterQuadrant,
    drawTreemapHeatmap: drawTreemapHeatmap,
    drawNeuralRadar: drawNeuralRadar,
    drawA200Equity: drawA200Equity
  };
})(window);
