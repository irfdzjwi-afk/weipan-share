/* ============================================================================
 * share_app.js — 实战行情分享版 v2 主应用（7大内核Tab · 零innerHTML · 按需分片加载）
 * ============================================================================ */
(function (global) {
  "use strict";

  var UI = global.ShareUI;
  var h = UI.h;
  var TABS = ["auction", "realtime", "rotation", "picking", "review", "a200", "baozhu"];

  var appState = {
    tab: "picking",
    manifest: null,
    core: null,
    sector: null,
    a200: null,
    review: null,
    kline: null,
    baozhu: null,
    baozhuMounted: false,
    // 选股页状态
    pkModeId: "all",
    pkLayout: "cards",
    pkSearch: "",
    pkWindOpen: false,
    // 实时页状态
    rtAnomCat: "all",
    rtOnly500: true,
    // 板块页状态
    rotSub: "clusters", // clusters | quadrants | matrix
    rotZone: "leading",
    rotBoard: null,
    rotOnly500: true,
    // 复盘页状态
    revNewsTab: "cn",
    // 抽屉状态
    drawerOpen: false,
    drawerCode: "",
    // 分片防风暴状态
    inflight: {},
    failed: {}
  };

  /* ==================== 数据按需加载与 SWR 缓存 ==================== */
  function shardUrl(name) {
    var m = appState.manifest && appState.manifest.shards && appState.manifest.shards[name];
    var ver = m && m.sha8 ? ("?v=" + encodeURIComponent(m.sha8)) : ("?t=" + Math.floor(Date.now() / 30000));
    return "./data/" + name + ".json" + ver;
  }

  function fetchJson(url) {
    return fetch(url, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    });
  }

  function loadManifest() {
    return fetchJson("./data/manifest.json?t=" + Date.now()).then(function (m) {
      appState.manifest = m;
      return m;
    }).catch(function () { return appState.manifest; });
  }

  function ensureShard(name, forceRetry) {
    var mapKey = {
      core_live: "core",
      sector_pack: "sector",
      a200_state: "a200",
      review_pack: "review",
      kline_pack: "kline",
      baozhu_pack: "baozhu"
    }[name];
    if (!mapKey) return Promise.resolve(null);
    if (!forceRetry && appState[mapKey]) return Promise.resolve(appState[mapKey]);
    if (appState.inflight[name]) return appState.inflight[name];
    delete appState.failed[name];
    var p = fetchJson(shardUrl(name)).then(function (d) {
      delete appState.inflight[name];
      appState[mapKey] = d;
      return d;
    }).catch(function () {
      delete appState.inflight[name];
      appState.failed[name] = true;
      return null;
    });
    appState.inflight[name] = p;
    return p;
  }

  function renderShardRetry(box, name, label, renderFn) {
    UI.clearEl(box);
    box.appendChild(h("div", { class: "empty" }, [
      h("div", { style: { marginBottom: "8px" } }, label + "加载失败，请检查网络后重试"),
      h("button", {
        type: "button",
        class: "tbtn on",
        onClick: function () {
          ensureShard(name, true).then(function (d) { if (d) renderFn(); else renderShardRetry(box, name, label, renderFn); });
        }
      }, "↻ 重新加载")
    ]));
  }

  function ensureBaozhuScript() {
    if (global.ShareBaozhu) return Promise.resolve(global.ShareBaozhu);
    return new Promise(function (resolve, reject) {
      var sc = document.createElement("script");
      sc.src = "./assets/share_baozhu.js";
      sc.onload = function () { resolve(global.ShareBaozhu); };
      sc.onerror = reject;
      document.body.appendChild(sc);
    });
  }

  /* ==================== 通用 UI 组件（纯 DOM） ==================== */
  function stockTrigger(code, name, extraNote) {
    var c6 = UI.normCode6(code);
    var label = (name || c6 || "—") + (c6 ? (" " + c6) : "");
    if (!c6) return h("span", null, label);
    return h("button", {
      type: "button",
      class: "stk-link",
      title: "点击查看 60 日 K 线图",
      onClick: function (e) {
        e.stopPropagation();
        openKlineDrawer(c6, name || c6, extraNote || "");
      }
    }, [h("span", null, name || c6), h("span", { class: "dim mono", style: { fontSize: "11px" } }, c6)]);
  }

  function stockPill(code, name, extraNote, extraCls) {
    var c6 = UI.normCode6(code);
    return h("button", {
      type: "button",
      class: "stk-pill" + (extraCls ? (" " + extraCls) : ""),
      title: "点击看 K 线",
      onClick: function (e) {
        e.stopPropagation();
        if (c6) openKlineDrawer(c6, name || c6, extraNote || "");
      }
    }, [
      h("span", null, name || c6 || "—"),
      c6 ? h("span", { class: "dim mono" }, c6) : null
    ]);
  }

  function windLevelCls(lv) {
    var s = String(lv || "").toUpperCase();
    if (s.indexOf("GREEN") >= 0) return "lv-green";
    if (s.indexOf("YELLOW") >= 0) return "lv-yellow";
    if (s.indexOf("ORANGE") >= 0) return "lv-orange";
    if (s.indexOf("RED") >= 0) return "lv-red";
    return "";
  }

  function buildWindHero(core) {
    var mw = core.market_wind || {};
    var v = mw.verdict || {};
    var gate = core.market_gate || {};
    var idxs = mw.indices || [];
    var lvCls = windLevelCls(v.level);

    var strip = h("div", { class: "kpi-strip " + lvCls }, [
      h("span", { class: "kpi-it" }, [h("b", null, (v.lamp || "●") + " " + (v.label || "大盘风向"))]),
      gate.label ? h("span", { class: "sb " + (gate.gate_open ? "ok" : "err") }, gate.label) : null,
      mw.volume && mw.volume.label ? h("span", { class: "kpi-it" }, ["量能 ", h("b", { class: "mono" }, mw.volume.label)]) : null,
      mw.breadth && mw.breadth.up_ratio_pct != null ? h("span", { class: "kpi-it" }, ["红盘 ", h("b", { class: "mono" }, UI.fmt(mw.breadth.up_ratio_pct, 1) + "%")]) : null,
      v.position_hint ? h("span", { class: "kpi-it" }, ["节奏 ", h("b", null, v.position_hint)]) : null,
      h("button", {
        type: "button",
        class: "tbtn kpi-toggle",
        onClick: function () { appState.pkWindOpen = !appState.pkWindOpen; renderPicking(); }
      }, appState.pkWindOpen ? "收起风向详卡 ▲" : "展开风向详卡 ▼")
    ]);

    var wrap = h("div", null, [strip]);
    if (appState.pkWindOpen && mw.ok) {
      var idxChips = idxs.map(function (ix) {
        return h("span", { class: "mw-idx mono" }, [
          ix.name + " ",
          h("b", { class: UI.signCls(ix.pct) }, UI.fmt(ix.price, 2) + " (" + UI.pct(ix.pct, 2) + ")")
        ]);
      });
      var cells = [
        h("div", { class: "mw-cell" }, [h("span", { class: "k" }, "市场定调"), h("span", { class: "v" }, v.regime || "—")]),
        h("div", { class: "mw-cell" }, [h("span", { class: "k" }, "主线领涨 ETF"), h("span", { class: "v up" }, (mw.mainline && mw.mainline.top_text) || "—")]),
        h("div", { class: "mw-cell" }, [h("span", { class: "k" }, "走弱板块 ETF"), h("span", { class: "v dn" }, (mw.mainline && mw.mainline.bottom_text) || "—")]),
        h("div", { class: "mw-cell" }, [h("span", { class: "k" }, "大小盘剪刀差"), h("span", { class: "v mono" }, mw.scissors ? UI.pct(mw.scissors.spread_pct, 2) : "—")])
      ];
      wrap.appendChild(h("div", { class: "mw " + lvCls }, [
        h("div", { class: "mw-top" }, [
          h("span", { class: "mw-lamp" }, (v.lamp || "") + " " + (v.label || "")),
          h("span", { class: "sb watch" }, v.position_hint || ""),
          h("span", { class: "dim mono", style: { marginLeft: "auto", fontSize: "11px" } }, "更新 " + (mw.asof || ""))
        ]),
        h("div", { class: "mw-idxs" }, idxChips),
        h("div", { class: "mw-grid" }, cells),
        h("div", { class: "mw-adv" }, "行动纪律：" + (v.action_advice || "按既定纪律执行"))
      ]));
    }
    return h("div", { class: "hero-grid" }, [UI.buildSentimentGauge(core.sentiment), wrap]);
  }

  /* ==================== 全局个股 K 线抽屉 ==================== */
  function closeKlineDrawer() {
    appState.drawerOpen = false;
    var bd = document.getElementById("klineBackdrop");
    var dr = document.getElementById("klineDrawer");
    if (bd) bd.hidden = true;
    if (dr) dr.hidden = true;
  }

  function openKlineDrawer(code6, name, contextNote) {
    appState.drawerOpen = true;
    appState.drawerCode = code6;
    var bd = document.getElementById("klineBackdrop");
    var dr = document.getElementById("klineDrawer");
    var titleEl = document.getElementById("klTitle");
    var codeEl = document.getElementById("klCode");
    var badgeEl = document.getElementById("klBadge");
    var hudEl = document.getElementById("klHud");
    var metaEl = document.getElementById("klMeta");
    var canvas = document.getElementById("klCanvas");

    if (bd) bd.hidden = false;
    if (dr) dr.hidden = false;
    if (titleEl) titleEl.textContent = name || code6;
    if (codeEl) codeEl.textContent = code6;
    if (badgeEl) { badgeEl.hidden = true; }
    if (hudEl) hudEl.textContent = "正在加载近 60 日前复权日 K 线…";
    UI.clearEl(metaEl);
    if (contextNote) {
      metaEl.appendChild(h("div", { class: "mw-cell" }, [
        h("span", { class: "k" }, "关联策略 / 信号说明"),
        h("span", { class: "v", style: { fontWeight: "500" } }, contextNote)
      ]));
    }

    ensureShard("kline_pack").then(function (pack) {
      if (!appState.drawerOpen || appState.drawerCode !== code6) return;
      var stocks = (pack && pack.stocks) || {};
      var rec = stocks[code6];
      UI.clearEl(metaEl);
      if (contextNote) {
        metaEl.appendChild(h("div", { class: "mw-cell" }, [
          h("span", { class: "k" }, "关联策略 / 信号说明"),
          h("span", { class: "v", style: { fontWeight: "500" } }, contextNote)
        ]));
      }
      if (!rec || !Array.isArray(rec.bars) || !rec.bars.length) {
        if (hudEl) hudEl.textContent = "该标的暂未纳入本期 60 日预烘 K 线包（仅预烘选股/竞价/A200/异动公开重点标的）。";
        UI.drawKlineCanvas(canvas, [], { resetView: true });
        return;
      }
      if (rec.name && titleEl && (!name || name === code6)) titleEl.textContent = rec.name;
      var last = rec.bars[rec.bars.length - 1];
      if (badgeEl && last) {
        badgeEl.hidden = false;
        badgeEl.className = "sb " + (last[6] >= 0 ? "main" : "ok");
        badgeEl.textContent = UI.fmt(last[4], 2) + " (" + UI.pct(last[6], 2) + ")";
      }
      UI.drawKlineCanvas(canvas, rec.bars, {
        blind: false,
        resetView: true,
        defaultView: 60,
        onHover: function (info) {
          if (!hudEl) return;
          UI.clearEl(hudEl);
          var kb = info.bar;
          hudEl.appendChild(h("span", { style: { color: "var(--txt-strong)", fontWeight: "700" } }, kb.label));
          hudEl.appendChild(h("span", null, "开 " + UI.fmt(kb.o, 2)));
          hudEl.appendChild(h("span", null, "高 " + UI.fmt(kb.h, 2)));
          hudEl.appendChild(h("span", null, "低 " + UI.fmt(kb.l, 2)));
          hudEl.appendChild(h("span", { class: UI.signCls(kb.pct) }, "收 " + UI.fmt(kb.c, 2) + " (" + UI.pct(kb.pct, 2) + ")"));
          hudEl.appendChild(h("span", null, "量 " + UI.fmt(kb.v, 1) + "万手"));
          if (info.ma5 !== null) hudEl.appendChild(h("span", { style: { color: "var(--ma5)" } }, "MA5 " + UI.fmt(info.ma5, 2)));
          if (info.ma10 !== null) hudEl.appendChild(h("span", { style: { color: "var(--ma10)" } }, "MA10 " + UI.fmt(info.ma10, 2)));
          if (info.ma20 !== null) hudEl.appendChild(h("span", { style: { color: "var(--ma20)" } }, "MA20 " + UI.fmt(info.ma20, 2)));
        }
      });

      // 补充 60 日区间统计卡
      var closes = rec.bars.map(function (b) { return b[4]; });
      var hi60 = Math.max.apply(null, rec.bars.map(function (b) { return b[2]; }));
      var lo60 = Math.min.apply(null, rec.bars.map(function (b) { return b[3]; }));
      var ret20 = closes.length >= 21 ? ((closes[closes.length - 1] / closes[closes.length - 21]) - 1) * 100 : null;
      var pos60 = hi60 > lo60 ? ((closes[closes.length - 1] - lo60) / (hi60 - lo60)) * 100 : 50;
      metaEl.appendChild(h("div", { class: "mw-grid" }, [
        h("div", { class: "mw-cell" }, [h("span", { class: "k" }, "60日最高 / 最低"), h("span", { class: "v mono" }, UI.fmt(hi60, 2) + " / " + UI.fmt(lo60, 2))]),
        h("div", { class: "mw-cell" }, [h("span", { class: "k" }, "60日区间分位"), h("span", { class: "v mono" }, UI.fmt(pos60, 1) + "%")]),
        h("div", { class: "mw-cell" }, [h("span", { class: "k" }, "近20日涨跌幅"), h("span", { class: "v mono " + UI.signCls(ret20) }, UI.pct(ret20, 2))]),
        h("div", { class: "mw-cell" }, [h("span", { class: "k" }, "K线样本数"), h("span", { class: "v mono" }, rec.bars.length + " 交易日（滚轮缩放）")])
      ]));
    });
  }

  /* ==================== TAB 4: ◈ 选股 ==================== */
  function renderPicking() {
    var box = document.getElementById("page-picking");
    if (!box) return;
    var core = appState.core;
    if (!core) {
      UI.clearEl(box);
      box.appendChild(h("div", { class: "empty" }, "正在加载选股数据…"));
      return;
    }

    // 复用顶栏搜索框，避免每敲一字重建 <input> 导致失焦与打断中文 IME
    var listHost = document.getElementById("pkListHost");
    if (!listHost || !box.contains(listHost)) {
      UI.clearEl(box);
      var heroHost = h("div", { id: "pkHeroHost" });
      var inp = h("input", {
        type: "search",
        id: "pkSearchInput",
        class: "sinp",
        placeholder: "搜代码 / 名称 / 板块…",
        value: appState.pkSearch,
        style: { marginLeft: "auto" },
        onInput: function (e) { appState.pkSearch = e.target.value; renderPickingBody(); }
      });
      var bar = h("div", { class: "subtabs", id: "pkToolBar" }, [
        h("button", { type: "button", class: "tbtn", dataset: { pkl: "cards" }, onClick: function () { appState.pkLayout = "cards"; renderPickingBody(); } }, "高密卡墙"),
        h("button", { type: "button", class: "tbtn", dataset: { pkl: "table" }, onClick: function () { appState.pkLayout = "table"; renderPickingBody(); } }, "紧凑表格"),
        h("button", { type: "button", class: "tbtn", dataset: { pkl: "tree" }, onClick: function () { appState.pkLayout = "tree"; renderPickingBody(); } }, "🌳 现役战法树"),
        inp
      ]);
      listHost = h("div", { id: "pkListHost" });
      box.appendChild(heroHost);
      box.appendChild(bar);
      box.appendChild(listHost);
    }
    var heroHostEl = document.getElementById("pkHeroHost");
    if (heroHostEl) {
      UI.clearEl(heroHostEl);
      heroHostEl.appendChild(buildWindHero(core));
    }
    renderPickingBody();
  }

  function renderPickingBody() {
    var box = document.getElementById("pkListHost");
    var core = appState.core;
    if (!box || !core) return;
    UI.clearEl(box);
    var tBtns = document.querySelectorAll("#pkToolBar [data-pkl]");
    for (var ti = 0; ti < tBtns.length; ti++) {
      tBtns[ti].classList.toggle("on", tBtns[ti].getAttribute("data-pkl") === appState.pkLayout);
    }

    var modes = core.modes || [];
    if (appState.pkLayout === "tree") {
      renderStrategyTree(box, core.strategy_tree);
      return;
    }

    var totalRows = 0;
    for (var i = 0; i < modes.length; i++) totalRows += (modes[i].rows || []).length;
    var pills = [
      h("button", {
        type: "button",
        class: "mpill" + (appState.pkModeId === "all" ? " on" : ""),
        onClick: function () { appState.pkModeId = "all"; renderPickingBody(); }
      }, ["全部现役模式", h("span", { class: "cnt mono" }, String(totalRows))])
    ];
    for (var j = 0; j < modes.length; j++) {
      (function (m) {
        var n = (m.rows || []).length;
        var cls = "mpill" + (m.tier === "main" || m.tier === "ace_watch" ? " is-ace" : "") + (appState.pkModeId === m.id ? " on" : "");
        pills.push(h("button", {
          type: "button",
          class: cls,
          onClick: function () { appState.pkModeId = m.id; renderPickingBody(); }
        }, [
          m.name || m.id,
          h("span", { class: "cnt mono" }, String(n))
        ]));
      })(modes[j]);
    }
    box.appendChild(h("div", { class: "mode-pills" }, pills));

    var q = appState.pkSearch.trim().toLowerCase();
    var activeModes = modes.filter(function (m) {
      return appState.pkModeId === "all" || m.id === appState.pkModeId;
    });

    var anyRendered = false;
    for (var mi = 0; mi < activeModes.length; mi++) {
      var m = activeModes[mi];
      var rows = (m.rows || []).filter(function (r) {
        if (!q) return true;
        return (String(r.code || "") + String(r.name || "") + String(r.sw_board || "") + String(r.why || "")).toLowerCase().indexOf(q) >= 0;
      });
      if (appState.pkModeId === "all" && !rows.length && q) continue;
      anyRendered = true;

      var tierCls = m.tier === "main" ? "main" : (m.tier === "ace_watch" ? "ace" : "watch");
      var blk = h("div", { class: "blk" }, [
        h("div", { class: "blk-hd" }, [
          h("span", { class: "sb " + tierCls }, m.tier_short || m.tier || "观察"),
          h("span", { class: "blk-tt" }, m.name || m.id),
          m.schedule ? h("span", { class: "sb acc" }, m.schedule) : null,
          m.forward_progress ? h("span", { class: "sb mut mono" }, m.forward_progress) : null,
          h("span", { class: "sb " + (m.is_today_fresh ? "ok" : "mut"), style: { marginLeft: "auto" } }, (m.pick_time || m.date || "待机"))
        ])
      ]);

      if (!rows.length) {
        blk.appendChild(h("div", { class: "blk-bd" }, [
          h("div", { class: "mut", style: { fontSize: "12px" } }, m.empty_msg || "今日按纪律空仓观望"),
          m.audit_tag ? h("div", { class: "dim", style: { fontSize: "11px", marginTop: "4px" } }, "验真口径：" + m.audit_tag) : null
        ]));
      } else if (appState.pkLayout === "table") {
        var tbody = h("tbody", null, rows.map(function (r) {
          return h("tr", null, [
            h("td", null, stockTrigger(r.code, r.name, (m.name || "") + " · " + (r.why || ""))),
            h("td", { class: "mono " + UI.signCls(r.pct_chg) }, UI.fmt(r.close, 2) + " (" + UI.pct(r.pct_chg, 2) + ")"),
            h("td", { class: "mono" }, r.mv_yi != null ? UI.fmt(r.mv_yi, 1) + "亿" : "—"),
            h("td", { class: "mono" }, r.turnover_pct != null ? UI.fmt(r.turnover_pct, 2) + "%" : "—"),
            h("td", null, [r.sw_board || "—", r.board_badge ? (" " + r.board_badge) : ""]),
            h("td", { class: "mut", style: { whiteSpace: "normal", minWidth: "220px" } }, r.why || "—")
          ]);
        }));
        blk.appendChild(h("div", { class: "tblwrap" }, [
          h("table", null, [
            h("thead", null, h("tr", null, [
              h("th", null, "标的（点看K线）"), h("th", null, "现价/涨幅"), h("th", null, "市值"),
              h("th", null, "换手"), h("th", null, "申万板块"), h("th", null, "入选理由")
            ])),
            tbody
          ])
        ]));
      } else {
        var grid = h("div", { class: "pro-grid" }, rows.map(function (r) {
          var cardCls = "pcard" + (m.tier === "main" ? " is-main" : (m.tier === "ace_watch" ? " is-ace" : ""));
          var noteText = (m.name || "") + "｜" + (r.why || "") + (r.plan ? ("\n纪律：" + r.plan) : "");
          return h("div", { class: cardCls }, [
            h("div", { class: "pch" }, [
              stockTrigger(r.code, r.name, noteText),
              r.board_badge ? h("span", { class: "sb " + (r.board_zone === "leading" ? "main" : (r.board_zone === "warning" ? "watch" : "ok")) }, r.board_badge) : null,
              h("button", {
                type: "button",
                class: "tbtn on",
                style: { marginLeft: "auto", padding: "2px 8px", fontSize: "11px" },
                onClick: function () { openKlineDrawer(UI.normCode6(r.code), r.name, noteText); }
              }, "📈 K线")
            ]),
            h("div", { class: "pmetrics mono" }, [
              h("span", { class: "pprice " + UI.signCls(r.pct_chg) }, UI.fmt(r.close, 2)),
              h("span", { class: UI.signCls(r.pct_chg) }, UI.pct(r.pct_chg, 2)),
              r.mv_yi != null ? h("span", { class: "mut" }, "市值 " + UI.fmt(r.mv_yi, 1) + "亿") : null,
              r.turnover_pct != null ? h("span", { class: "mut" }, "换手 " + UI.fmt(r.turnover_pct, 2) + "%") : null,
              r.sw_board ? h("span", { class: "sb mut" }, r.sw_board) : null
            ]),
            r.sub_leg ? h("div", { class: "sb ok", style: { alignSelf: "flex-start", whiteSpace: "normal" } }, r.sub_leg) : null,
            r.why ? h("div", { class: "pwhy" }, r.why) : null,
            r.plan ? h("div", { class: "pplan" }, "🎯 " + r.plan) : null
          ]);
        }));
        blk.appendChild(grid);
        if (m.buy_point || m.sell_rule) {
          blk.appendChild(h("div", { class: "blk-bd", style: { paddingTop: "0", fontSize: "11.5px" } }, [
            h("div", { class: "dim" }, "买点：" + (m.buy_point || "—") + " ｜ 卖法：" + (m.sell_rule || "—"))
          ]));
        }
      }
      box.appendChild(blk);
    }
    if (!anyRendered) box.appendChild(h("div", { class: "empty" }, "无匹配标的"));
  }

  function renderStrategyTree(box, tree) {
    if (!tree) { box.appendChild(h("div", { class: "empty" }, "暂无战法树数据")); return; }
    box.appendChild(h("div", { class: "blk" }, [
      h("div", { class: "blk-hd" }, [
        h("span", { class: "blk-tt" }, "🌳 " + (tree.version || "现役战法全景树")),
        h("span", { class: "sb mut" }, "严格 5 年真 PIT 验真")
      ]),
      h("div", { class: "blk-bd mut", style: { fontSize: "12px" } }, tree.subtitle || "")
    ]));
    var branches = tree.branches || [];
    for (var i = 0; i < branches.length; i++) {
      var br = branches[i];
      var col = UI.safeHex(br.color, "#38bdf8");
      var nodes = (br.nodes || []).map(function (nd) {
        return h("div", { class: "tree-node" }, [
          h("div", { style: { display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" } }, [
            h("b", { style: { color: "var(--txt-strong)" } }, nd.name || ""),
            nd.status ? h("span", { class: "sb " + (nd.status_cls || "mut") }, nd.status) : null,
            nd.side ? h("span", { class: "dim", style: { fontSize: "11px" } }, nd.side) : null
          ]),
          nd.metric ? h("div", { class: "mono acc", style: { fontSize: "11.5px", marginTop: "3px" } }, nd.metric) : null,
          nd.desc ? h("div", { class: "mut", style: { fontSize: "11.5px", marginTop: "2px" } }, nd.desc) : null
        ]);
      });
      box.appendChild(h("div", { class: "tree-branch", style: { borderLeftColor: col } }, [
        h("div", { style: { display: "flex", alignItems: "center", gap: "8px", marginBottom: "6px", flexWrap: "wrap" } }, [
          h("b", { style: { fontSize: "13.5px", color: "var(--txt-strong)" } }, (br.no || "") + " " + (br.title || "")),
          br.tag ? h("span", { class: "sb mut" }, br.tag) : null
        ]),
        nodes
      ]));
    }
  }

  /* ==================== TAB 1: ◐ 竞价指挥台 ==================== */
  function renderAuction() {
    var box = document.getElementById("page-auction");
    if (!box) return;
    UI.clearEl(box);
    var core = appState.core;
    var auc = core && core.auction;
    if (!auc || !auc.ok) { box.appendChild(h("div", { class: "empty" }, "暂无今日竞价指挥台快照")); return; }

    var macro = auc.macro || {};
    var sent = auc.sentiment || {};
    var cap = auc.capital || {};
    var lamp = macro.position_lamp || {};
    var ad = auc.action_desk || {};

    // 四格顶栏 KPI
    box.appendChild(h("div", { class: "kpi-grid" }, [
      h("div", { class: "kpi-box" }, [
        h("span", { class: "kl" }, "仓位闸门 · " + (auc.date_str || "") + " " + (auc.asof || "")),
        h("span", { class: "kv amber" }, lamp.label || "—"),
        h("span", { class: "ks" }, "上限 " + (lamp.max_pos_pct != null ? lamp.max_pos_pct + "%" : "—") + " · " + ((macro.sh_ma20_gate && macro.sh_ma20_gate.label) || ""))
      ]),
      h("div", { class: "kpi-box" }, [
        h("span", { class: "kl" }, "全市场红开率 / 涨跌停"),
        h("span", { class: "kv up mono" }, sent.red_rate_pct != null ? UI.fmt(sent.red_rate_pct, 1) + "%" : "—"),
        h("span", { class: "ks mono" }, "红 " + (sent.up || 0) + " / 绿 " + (sent.down || 0) + " · 竞价板 " + (sent.auc_zt_cnt || 0) + " / 核 " + (sent.nuke_all_cnt || 0))
      ]),
      h("div", { class: "kpi-box" }, [
        h("span", { class: "kl" }, "全市场竞价量能"),
        h("span", { class: "kv mono" }, cap.amt_yi != null ? UI.fmt(cap.amt_yi, 1) + "亿" : "—"),
        h("span", { class: "ks mono " + UI.signCls(cap.yoy_pct) }, "同比昨 " + UI.pct(cap.yoy_pct, 1) + " · ≥1亿 " + (cap.ge_100m_cnt || 0) + "只")
      ]),
      h("div", { class: "kpi-box" }, [
        h("span", { class: "kl" }, "昨涨停溢价 / 连板高度"),
        h("span", { class: "kv mono " + UI.signCls(sent.prev_zt && sent.prev_zt.avg_prem_pct) }, sent.prev_zt ? UI.pct(sent.prev_zt.avg_prem_pct, 2) : "—"),
        h("span", { class: "ks mono" }, "最高 " + ((sent.prev_lb && sent.prev_lb.max_lbc) || 0) + "板 · 红开 " + ((sent.prev_zt && sent.prev_zt.red_ratio_pct) || 0) + "%")
      ])
    ]));

    // 09:26 出手台（兼容真实键 main_force / ace_watch + gap_pct / mode_name）
    var mainRows = ad.main_force || ad.main_rows || [];
    var watchRows = ad.ace_watch || ad.watch_rows || [];
    var deskBody = [];
    if (!mainRows.length) {
      deskBody.push(h("div", { class: "mw-cell", style: { marginBottom: "8px" } }, ad.empty_headline || "今日 09:26 一线主力无出手标的 · 严格管住手"));
    } else {
      deskBody.push(h("div", { class: "pro-grid", style: { padding: "0 0 8px" } }, mainRows.map(function (r) {
        var gPct = r.gap_pct != null ? r.gap_pct : (r.open_pct != null ? r.open_pct : r.chg);
        return h("div", { class: "pcard is-main" }, [
          h("div", { class: "pch" }, [
            stockTrigger(r.code, r.name, (r.mode_name || "竞价主力") + " · " + (r.book_note || r.reason || r.why || "")),
            h("span", { class: "sb main" }, r.pos_limit_badge || r.mode_name || r.tag || "一线主力")
          ]),
          h("div", { class: "pmetrics mono" }, [
            h("span", { class: UI.signCls(gPct) }, "开 " + UI.pct(gPct, 2)),
            r.open_px != null ? h("span", null, UI.fmt(r.open_px, 2)) : null,
            r.mv_yi != null ? h("span", { class: "mut" }, UI.fmt(r.mv_yi, 1) + "亿") : null,
            r.sw_l2 ? h("span", { class: "sb mut" }, r.sw_l2) : null
          ]),
          h("div", { class: "pwhy" }, r.book_note || r.reason || r.why || "")
        ]);
      })));
    }
    if (watchRows.length) {
      deskBody.push(h("div", { class: "mut", style: { fontSize: "12px", fontWeight: "700", margin: "6px 0" } }, "前向王牌观察 (" + watchRows.length + ")"));
      deskBody.push(h("div", { class: "pro-grid", style: { padding: "0" } }, watchRows.slice(0, 16).map(function (r) {
        var gPct = r.gap_pct != null ? r.gap_pct : (r.open_pct != null ? r.open_pct : r.chg);
        return h("div", { class: "pcard is-ace" }, [
          h("div", { class: "pch" }, [
            stockTrigger(r.code, r.name, (r.mode_name || "王牌观察") + " · " + (r.book_note || r.why || "")),
            h("span", { class: "sb watch" }, r.pos_limit_badge || r.mode_name || "观察")
          ]),
          h("div", { class: "pmetrics mono" }, [
            h("span", { class: UI.signCls(gPct) }, "开 " + UI.pct(gPct, 2)),
            r.open_px != null ? h("span", null, UI.fmt(r.open_px, 2)) : null,
            r.mv_yi != null ? h("span", { class: "mut" }, UI.fmt(r.mv_yi, 1) + "亿") : null,
            r.sw_l2 ? h("span", { class: "sb mut" }, r.sw_l2) : null
          ]),
          h("div", { class: "pwhy" }, r.book_note || r.reason || r.why || "")
        ]);
      })));
    }
    box.appendChild(h("div", { class: "blk" }, [
      h("div", { class: "blk-hd" }, [
        h("span", { class: "blk-tt" }, "🎯 09:26 竞价出手台"),
        h("span", { class: "sb main" }, "主力 " + mainRows.length),
        h("span", { class: "sb watch" }, "观察 " + watchRows.length)
      ]),
      h("div", { class: "blk-bd" }, deskBody)
    ]));

    // SW-L2 真风口 Top5 + 连板身位龙头
    var hotTop = (auc.sw_l2_hot && auc.sw_l2_hot.top5) || [];
    var leaders = (sent.prev_lb && sent.prev_lb.leaders) || [];
    box.appendChild(h("div", { class: "grid-2" }, [
      h("div", { class: "blk" }, [
        h("div", { class: "blk-hd" }, [h("span", { class: "blk-tt" }, "🔥 申万 L2 竞价真风口 Top5")]),
        h("div", { class: "blk-bd" }, hotTop.length ? hotTop.map(function (ht) {
          return h("div", { class: "tree-node" }, [
            h("div", { style: { display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" } }, [
              h("b", { style: { color: "var(--txt-strong)" } }, ht.l2_name || ""),
              h("span", { class: "sb mut" }, ht.prev_state || ""),
              h("span", { class: "mono " + UI.signCls(ht.avg_chg_pct) }, "均开 " + UI.pct(ht.avg_chg_pct, 2)),
              h("span", { class: "dim mono" }, "红盘 " + UI.fmt(ht.up_ratio_pct, 0) + "% · 额 " + UI.fmt(ht.amt_red_yi, 1) + "亿")
            ]),
            h("div", { class: "tl-codes", style: { marginTop: "5px" } }, (ht.leaders || []).map(function (ld) {
              return stockPill(ld.code, ld.name + " " + UI.pct(ld.chg, 1), ht.l2_name + " 领涨");
            }))
          ]);
        }) : h("div", { class: "empty" }, "暂无风口数据"))
      ]),
      h("div", { class: "blk" }, [
        h("div", { class: "blk-hd" }, [h("span", { class: "blk-tt" }, "🪜 昨连板身位反馈 & 盘前计划")]),
        h("div", { class: "blk-bd" }, [
          leaders.length ? h("div", { class: "tl-codes", style: { marginBottom: "10px" } }, leaders.map(function (ld) {
            return stockPill(ld.code, ld.name + " " + ld.lbc + "板 " + UI.pct(ld.chg, 1), "连板身位反馈");
          })) : null,
          ((auc.plan && auc.plan.items) || []).map(function (it) {
            return h("div", { class: "news-row", style: { marginBottom: "5px" } }, [
              h("span", { class: "sb " + (it.tone === "warn" ? "watch" : "acc") }, it.tag || "要点"),
              h("span", null, it.text || "")
            ]);
          })
        ])
      ])
    ]));
  }

  /* ==================== TAB 2: ◉ 实时 + 🐉龙队全景穿透 + ⚡高质量异动流 ==================== */
  function renderRealtime() {
    var box = document.getElementById("page-realtime");
    if (!box) return;
    UI.clearEl(box);
    var core = appState.core;
    if (!core) { box.appendChild(h("div", { class: "empty" }, "正在加载实时数据…")); return; }

    var rt = core.realtime || {};
    var dr = core.dragon || {};
    var anoms = core.anomalies || [];

    // 顶部：情绪仪 + 龙队全景穿透主卡
    var ep = dr.elephant_pull || {};
    var off = dr.official_shares || {};
    var drCard = h("div", { class: "blk", style: { marginBottom: "0" } }, [
      h("div", { class: "blk-hd" }, [
        h("span", { class: "blk-tt" }, "🐉 龙队全景穿透（宽基ETF护盘/压盘监测 + 大象失真剥离）"),
        h("span", { class: "sb purple" }, dr.regime_label || "正常"),
        dr.updated_at ? h("span", { class: "dim mono", style: { marginLeft: "auto", fontSize: "11px" } }, dr.updated_at) : null
      ]),
      h("div", { class: "blk-bd" }, dr.ready ? [
        h("div", { class: "mw-grid" }, [
          h("div", { class: "mw-cell" }, [
            h("span", { class: "k" }, "上证指数 vs 剥离12大象真实涨跌"),
            h("span", { class: "v mono" }, [
              h("span", { class: UI.signCls(ep.index_pct) }, UI.pct(ep.index_pct, 2)),
              " → 真实 ",
              h("span", { class: UI.signCls(ep.ex_elephant_pct) }, UI.pct(ep.ex_elephant_pct, 2)),
              "（大象拉动 " + UI.pct(ep.elephant_pull_pct, 2) + "）"
            ])
          ]),
          h("div", { class: "mw-cell" }, [
            h("span", { class: "k" }, "官方 ETF 净申购（" + (off.official_trade_date || "—") + "）"),
            h("span", { class: "v mono " + UI.signCls(off.total_net_yi) }, (off.total_net_yi != null ? (off.total_net_yi > 0 ? "+" : "") + UI.fmt(off.total_net_yi, 1) + "亿" : "—") + "（申 " + (off.up_count || 0) + " / 赎 " + (off.down_count || 0) + "）")
          ]),
          h("div", { class: "mw-cell" }, [
            h("span", { class: "k" }, "市场量比 / 状态"),
            h("span", { class: "v mono" }, (dr.mkt_vol_ratio != null ? UI.fmt(dr.mkt_vol_ratio, 2) + "x" : "—") + " · " + (dr.market_session || ""))
          ])
        ]),
        h("div", { class: "mut", style: { fontSize: "11.5px", marginTop: "4px" } }, dr.action_hint || ""),
        h("div", { class: "dim", style: { fontSize: "11px", marginTop: "3px" } }, "🛡 " + (dr.elephant_notice || "严格只监不买 ≥500亿大象权重"))
      ] : h("div", { class: "empty" }, "龙队监测快照待更新"))
    ]);

    box.appendChild(h("div", { class: "hero-grid" }, [UI.buildSentimentGauge(core.sentiment), drCard]));

    // 龙队 12 只宽基 ETF 实时脉冲矩阵 + SW-L2 穿透
    if (dr.ready && ((dr.etf_matrix && dr.etf_matrix.length) || (off.sw_l2_penetration && off.sw_l2_penetration.length))) {
      var etfTbl = h("div", { class: "tblwrap" }, [
        h("table", null, [
          h("thead", null, h("tr", null, [
            h("th", null, "宽基 ETF"), h("th", null, "分组"), h("th", null, "涨跌"),
            h("th", null, "5m额(亿)"), h("th", null, "量比"), h("th", null, "折溢价"), h("th", null, "脉冲")
          ])),
          h("tbody", null, (dr.etf_matrix || []).map(function (e) {
            return h("tr", null, [
              h("td", null, [h("b", null, e.name || e.code), h("span", { class: "dim mono", style: { marginLeft: "4px", fontSize: "11px" } }, e.code)]),
              h("td", { class: "mut" }, e.group || "—"),
              h("td", { class: "mono " + UI.signCls(e.pct) }, UI.pct(e.pct, 2)),
              h("td", { class: "mono" }, UI.fmt(e.amt_5m_yi, 2)),
              h("td", { class: "mono" }, e.rel_vol != null ? UI.fmt(e.rel_vol, 2) + "x" : "—"),
              h("td", { class: "mono " + UI.signCls(e.premium_pct) }, UI.pct(e.premium_pct, 2)),
              h("td", null, h("span", { class: "sb " + (e.pulse_level && e.pulse_level !== "NONE" && e.pulse_level !== "NORMAL" ? "main" : "mut") }, e.pulse_level || "正常"))
            ]);
          }))
        ])
      ]);
      var penList = (off.sw_l2_penetration || []).filter(function (sw) {
        return sw && sw.name && sw.net_yi != null;
      }).map(function (sw) {
        return h("div", { class: "news-row", style: { justifyContent: "space-between" } }, [
          h("span", { style: { fontWeight: "700" } }, sw.name),
          h("span", { class: "mono " + UI.signCls(sw.net_yi) }, (sw.net_yi > 0 ? "+" : "") + UI.fmt(sw.net_yi, 2) + "亿" + (sw.weight_pct != null ? (" (" + UI.fmt(sw.weight_pct, 1) + "%)") : ""))
        ]);
      });
      box.appendChild(h("div", { class: "grid-2" }, [
        h("div", { class: "blk" }, [h("div", { class: "blk-hd" }, [h("span", { class: "blk-tt" }, "📊 宽基 ETF 盘中量能脉冲矩阵")]), etfTbl]),
        h("div", { class: "blk" }, [
          h("div", { class: "blk-hd" }, [h("span", { class: "blk-tt" }, "🧬 龙队申万 L2 行业穿透（官方份额折算）")]),
          h("div", { class: "blk-bd" }, penList.length ? h("div", { class: "news-list" }, penList) : h("div", { class: "empty" }, "暂无穿透明细"))
        ])
      ]));
    }

    // 高质量实时异动时间轴 + 今日新鲜入选 & 快讯
    var catDefs = [
      { k: "all", lbl: "全部情报 (" + anoms.length + ")" },
      { k: "dragon_penetration", lbl: "🐉 龙队穿透" },
      { k: "intraday_anomaly", lbl: "⚡ 盘口异动" },
      { k: "breaking_news", lbl: "📰 财经电报" }
    ];
    var filteredAnoms = anoms.filter(function (a) {
      return appState.rtAnomCat === "all" || a.category === appState.rtAnomCat;
    });
    var tl = h("div", { class: "timeline" }, filteredAnoms.length ? filteredAnoms.map(function (ev) {
      var lv = String(ev.level || "P2").toLowerCase();
      var itemCls = "tl-item" + (lv === "p0" ? " lv-p0" : (lv === "p1" ? " lv-p1" : "")) + (ev.category === "dragon_penetration" ? " cat-dragon" : "");
      return h("div", { class: itemCls }, [
        h("div", { class: "tl-top" }, [
          h("span", { class: "mono", style: { fontWeight: "700", color: "var(--txt-strong)" } }, String(ev.event_time || "").slice(-8)),
          h("span", { class: "sb " + (lv === "p0" ? "main" : (lv === "p1" ? "watch" : "acc")) }, ev.level || "P2"),
          h("span", { class: "sb mut" }, ev.source_label || "情报"),
          ev.tags && ev.tags.length ? h("span", { class: "dim" }, ev.tags.join(" · ")) : null
        ]),
        h("div", { class: "tl-title" }, ev.title),
        ev.summary && ev.summary !== ev.title ? h("div", { class: "tl-sum" }, ev.summary) : null,
        ev.codes && ev.codes.length ? h("div", { class: "tl-codes" }, ev.codes.map(function (c) {
          var lbl = (c.name || c.code) + (c.mv_yi ? (" " + UI.fmt(c.mv_yi, 0) + "亿") : "") + (c.is_elephant ? " 🐘" : "");
          return stockPill(c.code, lbl, ev.title);
        })) : null
      ]);
    }) : [h("div", { class: "empty" }, "当前分类暂无高质量异动信号")]);

    var newsItems = (rt.news || []).slice(0, 20).map(function (nw) {
      return h("div", { class: "news-row" }, [
        h("span", { class: "dim mono" }, nw.time || ""),
        nw.sector ? h("span", { class: "sb acc" }, nw.sector) : null,
        h("span", null, nw.title || "")
      ]);
    });

    box.appendChild(h("div", { class: "grid-2" }, [
      h("div", { class: "blk" }, [
        h("div", { class: "blk-hd" }, [
          h("span", { class: "blk-tt" }, "⚡ 实时盘中异动与情报时间轴")
        ]),
        h("div", { class: "blk-bd" }, [
          h("div", { class: "subtabs" }, catDefs.map(function (cd) {
            return h("button", {
              type: "button",
              class: "tbtn" + (appState.rtAnomCat === cd.k ? " on" : ""),
              onClick: function () { appState.rtAnomCat = cd.k; renderRealtime(); }
            }, cd.lbl);
          })),
          tl
        ])
      ]),
      h("div", { class: "blk" }, [
        h("div", { class: "blk-hd" }, [h("span", { class: "blk-tt" }, "📰 实时市场快讯 & 今日入选")]),
        h("div", { class: "blk-bd" }, [
          (rt.today_picks && rt.today_picks.length) ? h("div", { style: { marginBottom: "10px" } }, [
            h("div", { class: "mut", style: { fontSize: "11.5px", fontWeight: "700", marginBottom: "5px" } }, "今日信号标的（点击看 K 线）"),
            h("div", { class: "tl-codes" }, rt.today_picks.map(function (pk) {
              return stockPill(pk.code, (pk.name || pk.code) + (pk.pct_chg != null ? (" " + UI.pct(pk.pct_chg, 1)) : ""), pk.why || pk.mode_name || "");
            }))
          ]) : null,
          (rt.alerts && rt.alerts.length) ? h("div", { style: { marginBottom: "10px" } }, [
            h("div", { class: "mut", style: { fontSize: "11.5px", fontWeight: "700", marginBottom: "5px" } }, "盘中突破提示"),
            h("div", { class: "tl-codes" }, rt.alerts.map(function (al) {
              return stockPill(al.code, al.name + " " + UI.pct(al.pct, 1), al.reason || "");
            }))
          ]) : null,
          h("div", { class: "news-list" }, newsItems.length ? newsItems : [h("div", { class: "empty" }, "暂无快讯")])
        ])
      ])
    ]));
  }

  /* ==================== TAB 3: ◎ 板块深度内核 ==================== */
  function renderRotation() {
    var box = document.getElementById("page-rotation");
    if (!box) return;
    UI.clearEl(box);
    var core = appState.core;
    if (!core) { box.appendChild(h("div", { class: "empty" }, "正在加载板块数据…")); return; }

    var subDefs = [
      { k: "clusters", lbl: "🔥 热度集群卡（默认）" },
      { k: "quadrants", lbl: "🧭 四象限 · 资金 · AMV · ETF" },
      { k: "matrix", lbl: "🧬 10日矩阵 · 热力图 · 神经雷达" }
    ];
    box.appendChild(h("div", { class: "subtabs" }, subDefs.map(function (sd) {
      return h("button", {
        type: "button",
        class: "tbtn" + (appState.rotSub === sd.k ? " on" : ""),
        onClick: function () {
          appState.rotSub = sd.k;
          if (sd.k !== "clusters" && !appState.sector) {
            ensureShard("sector_pack").then(renderRotation);
          } else {
            renderRotation();
          }
        }
      }, sd.lbl);
    })));

    if (appState.rotSub === "clusters") {
      renderRotationClusters(box, core.rotation || {});
      return;
    }

    if (!appState.sector) {
      if (appState.failed.sector_pack) {
        renderShardRetry(box, "sector_pack", "板块深度数据包", renderRotation);
        return;
      }
      box.appendChild(h("div", { class: "empty" }, "正在按需加载板块深度数据包…"));
      ensureShard("sector_pack").then(function (d) {
        if (d) renderRotation();
        else renderShardRetry(box, "sector_pack", "板块深度数据包", renderRotation);
      });
      return;
    }

    if (appState.rotSub === "quadrants") {
      renderRotationQuadrants(box, appState.sector);
    } else {
      renderRotationMatrixAndRadar(box, appState.sector);
    }
  }

  function renderRotationClusters(box, rot) {
    var zones = [
      { k: "leading", lbl: "🔥 主升领涨 (" + ((rot.leading || []).length) + ")", cls: "main" },
      { k: "lurking", lbl: "🌱 潜伏蓄势 (" + ((rot.lurking || []).length) + ")", cls: "ok" },
      { k: "warning", lbl: "⚠ 分歧警示 (" + ((rot.warning || []).length) + ")", cls: "watch" }
    ];
    var list = rot[appState.rotZone] || [];
    if (!appState.rotBoard && list.length) appState.rotBoard = list[0].board || list[0].name;

    box.appendChild(h("div", { class: "subtabs" }, zones.map(function (z) {
      return h("button", {
        type: "button",
        class: "tbtn" + (appState.rotZone === z.k ? " on" : ""),
        onClick: function () {
          appState.rotZone = z.k;
          var arr = rot[z.k] || [];
          appState.rotBoard = arr.length ? (arr[0].board || arr[0].name) : null;
          renderRotation();
        }
      }, z.lbl);
    })));

    var cards = h("div", { class: "pro-grid" }, list.length ? list.map(function (b) {
      var bname = b.board || b.name || "";
      var chgVal = b.rt_chg != null ? b.rt_chg : (b.chg_pct != null ? b.chg_pct : b.d1);
      var isSel = appState.rotBoard === bname;
      return h("div", {
        class: "pcard" + (isSel ? " is-ace" : ""),
        style: { cursor: "pointer" },
        onClick: function () { appState.rotBoard = bname; renderRotation(); }
      }, [
        h("div", { class: "pch" }, [
          h("span", { class: "pnm" }, bname),
          chgVal != null ? h("span", { class: "mono " + UI.signCls(chgVal), style: { marginLeft: "auto", fontWeight: "800" } }, UI.pct(chgVal, 2)) : null
        ]),
        h("div", { class: "pmetrics mono" }, [
          b.score != null ? h("span", { class: "acc" }, "强度 " + UI.fmt(b.score, 1)) : null,
          b.net_yi != null ? h("span", { class: UI.signCls(b.net_yi) }, "净额 " + (b.net_yi > 0 ? "+" : "") + UI.fmt(b.net_yi, 2) + "亿") : null,
          b.pctile != null ? h("span", { class: "mut" }, "水位 " + UI.fmt(b.pctile, 0) + "%") : null,
          b.fq_type ? h("span", { class: "sb mut" }, b.fq_type) : null
        ]),
        (Array.isArray(b.tags) && b.tags.length) ? h("div", { class: "pwhy" }, b.tags.join(" · ")) : (b.reason || b.note ? h("div", { class: "pwhy" }, b.reason || b.note) : null)
      ]);
    }) : [h("div", { class: "empty" }, "当前分区暂无板块")]);
    box.appendChild(h("div", { class: "blk" }, [
      h("div", { class: "blk-hd" }, [h("span", { class: "blk-tt" }, "申万 L2 热度集群（点击板块下钻成分股）")]),
      cards
    ]));

    // 成分股下钻
    var membersMap = rot.members || {};
    var memRows = (appState.rotBoard && membersMap[appState.rotBoard]) || [];
    if (appState.rotOnly500) {
      memRows = memRows.filter(function (r) { return r.mv_yi == null || Number(r.mv_yi) < 500; });
    }
    box.appendChild(h("div", { class: "blk" }, [
      h("div", { class: "blk-hd" }, [
        h("span", { class: "blk-tt" }, "🧩 成分股下钻 · " + (appState.rotBoard || "请选择板块")),
        h("button", {
          type: "button",
          class: "tbtn" + (appState.rotOnly500 ? " on" : ""),
          style: { marginLeft: "auto" },
          onClick: function () { appState.rotOnly500 = !appState.rotOnly500; renderRotation(); }
        }, appState.rotOnly500 ? "✓ 严滤 <500亿" : "全部市值")
      ]),
      memRows.length ? h("div", { class: "tblwrap" }, [
        h("table", null, [
          h("thead", null, h("tr", null, [
            h("th", null, "标的（点看K线）"), h("th", null, "现价"), h("th", null, "涨跌"),
            h("th", null, "市值"), h("th", null, "换手"), h("th", null, "标签")
          ])),
          h("tbody", null, memRows.slice(0, 30).map(function (r) {
            return h("tr", null, [
              h("td", null, stockTrigger(r.code, r.name, (appState.rotBoard || "") + " 成分股")),
              h("td", { class: "mono" }, UI.fmt(r.price != null ? r.price : r.close, 2)),
              h("td", { class: "mono " + UI.signCls(r.pct != null ? r.pct : r.pct_chg) }, UI.pct(r.pct != null ? r.pct : r.pct_chg, 2)),
              h("td", { class: "mono" }, r.mv_yi != null ? UI.fmt(r.mv_yi, 1) + "亿" : "—"),
              h("td", { class: "mono" }, r.turnover_pct != null ? UI.fmt(r.turnover_pct, 2) + "%" : "—"),
              h("td", { class: "mut" }, r.role || r.tag || "—")
            ]);
          }))
        ])
      ]) : h("div", { class: "empty" }, "该板块暂无公开成分股明细")
    ]));
  }

  function renderRotationQuadrants(box, sec) {
    var rq = sec.quadrant || {};
    var fq = sec.fund_quadrant || {};
    var amv = sec.amv_live || {};
    var ef = sec.etf_share || {};

    var rqTip = h("div", { class: "chart-tip", hidden: true });
    var rqCanvas = h("canvas");
    var fqTip = h("div", { class: "chart-tip", hidden: true });
    var fqCanvas = h("canvas");

    box.appendChild(h("div", { class: "grid-2" }, [
      h("div", { class: "blk" }, [
        h("div", { class: "blk-hd" }, [
          h("span", { class: "blk-tt" }, "🧭 板块轮动四象限（涨幅 vs 超额上证）"),
          h("span", { class: "sb mut mono" }, rq.date || "")
        ]),
        h("div", { class: "blk-bd" }, [h("div", { class: "chart-box" }, [rqCanvas, rqTip])])
      ]),
      h("div", { class: "blk" }, [
        h("div", { class: "blk-hd" }, [
          h("span", { class: "blk-tt" }, "💰 资金四象限（AMV变幅% vs 主力净额亿）"),
          h("span", { class: "sb ok" }, "机会 " + ((fq.counts && fq.counts.chance) || 0)),
          h("span", { class: "sb watch" }, "警示 " + ((fq.counts && fq.counts.warn) || 0))
        ]),
        h("div", { class: "blk-bd" }, [h("div", { class: "chart-box" }, [fqCanvas, fqTip])])
      ])
    ]));

    UI.drawScatterQuadrant(rqCanvas, rq.points || [], {
      xKey: "x", yKey: "y", xLabel: "板块日涨幅 %", yLabel: "超额上证 %",
      quadLabels: ["真强主升", "逆势抗跌", "弱势双杀", "跟涨乏力"],
      onHover: function (pt, mx, my) {
        if (!pt) { rqTip.hidden = true; return; }
        rqTip.hidden = false;
        rqTip.textContent = pt.name + " ｜ 涨跌 " + UI.pct(pt.x, 2) + " ｜ 超额 " + UI.pct(pt.y, 2) + " (" + (pt.q || "") + ")";
        var maxL = Math.max(8, (rqCanvas.clientWidth || 300) - (rqTip.offsetWidth || 180) - 8);
        rqTip.style.left = Math.max(8, Math.min(mx + 12, maxL)) + "px";
        rqTip.style.top = Math.max(8, my - 36) + "px";
      }
    });
    UI.drawScatterQuadrant(fqCanvas, fq.points || [], {
      xKey: "amv_chg", yKey: "net_yi", xLabel: "活跃市值 AMV 变幅 %", yLabel: "主力净额(亿)",
      quadLabels: ["量价齐升", "缩量吸筹/回流", "双杀退潮", "换手出货"],
      onHover: function (pt, mx, my) {
        if (!pt) { fqTip.hidden = true; return; }
        fqTip.hidden = false;
        fqTip.textContent = pt.name + " [" + (pt.type || "") + "] ｜ AMV " + UI.pct(pt.amv_chg, 2) + " ｜ 净额 " + UI.fmt(pt.net_yi, 2) + "亿";
        var maxL = Math.max(8, (fqCanvas.clientWidth || 300) - (fqTip.offsetWidth || 180) - 8);
        fqTip.style.left = Math.max(8, Math.min(mx + 12, maxL)) + "px";
        fqTip.style.top = Math.max(8, my - 36) + "px";
      }
    });

    // 活跃市值 AMV 排行 + 宽基 ETF 官方份额申赎表
    box.appendChild(h("div", { class: "grid-2" }, [
      h("div", { class: "blk" }, [
        h("div", { class: "blk-hd" }, [
          h("span", { class: "blk-tt" }, "⚡ 全市场活跃市值 AMV"),
          h("span", { class: "sb acc mono" }, amv.total_yi != null ? UI.fmt(amv.total_yi, 0) + "亿" : "—"),
          amv.as_of ? h("span", { class: "dim mono", style: { marginLeft: "auto" } }, amv.as_of) : null
        ]),
        h("div", { class: "blk-bd" }, [
          h("div", { class: "grid-2" }, [
            h("div", null, [
              h("div", { class: "up", style: { fontSize: "11.5px", fontWeight: "800", marginBottom: "5px" } }, "领涨 AMV 板块"),
              h("div", { class: "news-list" }, (amv.top_boards || []).slice(0, 8).map(function (b) {
                return h("div", { class: "news-row", style: { justifyContent: "space-between" } }, [
                  h("span", null, b.name),
                  h("span", { class: "mono " + UI.signCls(b.pct) }, UI.pct(b.pct, 2))
                ]);
              }))
            ]),
            h("div", null, [
              h("div", { class: "dn", style: { fontSize: "11.5px", fontWeight: "800", marginBottom: "5px" } }, "走弱 AMV 板块"),
              h("div", { class: "news-list" }, (amv.bot_boards || []).slice(0, 8).map(function (b) {
                return h("div", { class: "news-row", style: { justifyContent: "space-between" } }, [
                  h("span", null, b.name),
                  h("span", { class: "mono " + UI.signCls(b.pct) }, UI.pct(b.pct, 2))
                ]);
              }))
            ])
          ])
        ])
      ]),
      h("div", { class: "blk" }, [
        h("div", { class: "blk-hd" }, [
          h("span", { class: "blk-tt" }, "🏦 宽基 ETF 份额申赎（" + (ef.date || "—") + "）"),
          h("span", { class: "sb " + (ef.net_subscribe_yi >= 0 ? "main" : "ok") + " mono" }, "净申购 " + (ef.net_subscribe_yi > 0 ? "+" : "") + UI.fmt(ef.net_subscribe_yi, 1) + "亿")
        ]),
        h("div", { class: "tblwrap" }, [
          h("table", null, [
            h("thead", null, h("tr", null, [
              h("th", null, "ETF"), h("th", null, "净申购(亿)"), h("th", null, "份额变幅"), h("th", null, "规模(亿)")
            ])),
            h("tbody", null, (ef.items || []).slice(0, 14).map(function (it) {
              return h("tr", null, [
                h("td", null, it.name || it.code),
                h("td", { class: "mono " + UI.signCls(it.net_yi) }, (it.net_yi > 0 ? "+" : "") + UI.fmt(it.net_yi, 2)),
                h("td", { class: "mono " + UI.signCls(it.share_chg_pct) }, UI.pct(it.share_chg_pct, 2)),
                h("td", { class: "mono dim" }, UI.fmt(it.value_yi, 0))
              ]);
            }))
          ])
        ])
      ])
    ]));
  }

  function renderRotationMatrixAndRadar(box, sec) {
    var mx = sec.matrix || {};
    var hm = sec.heatmap || {};
    var nr = sec.neural_radar || {};

    // 板块热力图 Treemap + 6维神经雷达
    var tmCanvas = h("canvas");
    var nrCanvas = h("canvas");
    var tmTip = h("span", { class: "sb mut", style: { marginLeft: "auto" } }, "面积=成交额 · 色深=涨跌幅");

    box.appendChild(h("div", { class: "grid-2" }, [
      h("div", { class: "blk" }, [
        h("div", { class: "blk-hd" }, [h("span", { class: "blk-tt" }, "🟩 板块成交额涨跌热力图（" + (hm.date || "") + "）"), tmTip]),
        h("div", { class: "blk-bd" }, [h("div", { class: "chart-box" }, tmCanvas)])
      ]),
      h("div", { class: "blk" }, [
        h("div", { class: "blk-hd" }, [
          h("span", { class: "blk-tt" }, "🧠 次日主线神经雷达"),
          nr.regime && nr.regime.cn ? h("span", { class: "sb acc" }, nr.regime.cn) : null
        ]),
        h("div", { class: "blk-bd" }, [h("div", { class: "chart-box" }, nrCanvas)])
      ])
    ]));

    UI.drawTreemapHeatmap(tmCanvas, hm.boards || [], function (b) {
      tmTip.textContent = b.name + " · 额 " + UI.fmt(b.amt_yi, 1) + "亿 · " + UI.pct(b.pct, 2);
    });
    UI.drawNeuralRadar(nrCanvas, nr);

    // 神经雷达延续打分 + 跷跷板切换/抽血警示
    box.appendChild(h("div", { class: "grid-2" }, [
      h("div", { class: "blk" }, [
        h("div", { class: "blk-hd" }, [h("span", { class: "blk-tt" }, "🎯 次日主线延续打分 Top15")]),
        h("div", { class: "tblwrap" }, [
          h("table", null, [
            h("thead", null, h("tr", null, [
              h("th", null, "板块"), h("th", null, "今涨"), h("th", null, "延续概率"), h("th", null, "抽血风险"), h("th", null, "定性")
            ])),
            h("tbody", null, (nr.scores || []).slice(0, 15).map(function (s) {
              return h("tr", null, [
                h("td", { style: { fontWeight: "700" } }, s.name),
                h("td", { class: "mono " + UI.signCls(s.ret_today) }, UI.pct(s.ret_today, 2)),
                h("td", { class: "mono up" }, s.p_continue != null ? UI.fmt(s.p_continue * 100, 1) + "%" : "—"),
                h("td", { class: "mono " + (s.p_bleed > 0.35 ? "amber" : "dim") }, s.p_bleed != null ? UI.fmt(s.p_bleed * 100, 1) + "%" : "—"),
                h("td", null, h("span", { class: "sb " + (s.action_tag && s.action_tag.indexOf("加分") >= 0 ? "ok" : "mut") }, s.action_tag || "—"))
              ]);
            }))
          ])
        ])
      ]),
      h("div", { class: "blk" }, [
        h("div", { class: "blk-hd" }, [h("span", { class: "blk-tt" }, "⚖ 跷跷板切换路径 & 抽血预警")]),
        h("div", { class: "blk-bd" }, [
          h("div", { class: "mut", style: { fontSize: "11.5px", fontWeight: "700", marginBottom: "5px" } }, "高频轮动切换路径"),
          h("div", { class: "news-list", style: { marginBottom: "10px" } }, (nr.transitions || []).map(function (t) {
            return h("div", { class: "news-row", style: { justifyContent: "space-between" } }, [
              h("span", null, t.from + " → " + t.to),
              h("span", { class: "mono acc" }, UI.fmt((t.prob || 0) * 100, 1) + "% · " + (t.cond || ""))
            ]);
          })),
          h("div", { class: "amber", style: { fontSize: "11.5px", fontWeight: "700", marginBottom: "5px" } }, "抽血警示"),
          h("div", { class: "news-list" }, (nr.bleed_alerts || []).map(function (al) {
            return h("div", { class: "news-row" }, [
              h("span", { class: "sb watch" }, al.name),
              h("span", { class: "mut", style: { fontSize: "11.5px" } }, al.reason || ("风险 " + UI.fmt((al.p_bleed || 0) * 100, 0) + "%"))
            ]);
          }))
        ])
      ])
    ]));

    // 10 日轮动热力矩阵表
    var dates = mx.dates || [];
    var rows = mx.rows || [];
    function mxCls(v) {
      if (v >= 3) return "mx-cell mx-up3";
      if (v >= 1.5) return "mx-cell mx-up2";
      if (v > 0.15) return "mx-cell mx-up1";
      if (v <= -3) return "mx-cell mx-dn3";
      if (v <= -1.5) return "mx-cell mx-dn2";
      if (v < -0.15) return "mx-cell mx-dn1";
      return "mx-cell mx-flat";
    }
    box.appendChild(h("div", { class: "blk" }, [
      h("div", { class: "blk-hd" }, [
        h("span", { class: "blk-tt" }, "📅 申万 L2 近 10 日轮动热力矩阵（强 26 + 弱 10 对照）")
      ]),
      rows.length ? h("div", { class: "tblwrap" }, [
        h("table", null, [
          h("thead", null, h("tr", null, [
            h("th", null, "板块"),
            h("th", null, "5日累计")
          ].concat(dates.map(function (d) { return h("th", { class: "mono", style: { textAlign: "center" } }, d.slice(-5)); })))),
          h("tbody", null, rows.map(function (r) {
            return h("tr", null, [
              h("td", { style: { fontWeight: "700" } }, r.name),
              h("td", { class: "mono " + UI.signCls(r.sum5), style: { fontWeight: "800" } }, UI.pct(r.sum5, 1))
            ].concat((r.p || []).map(function (pv) {
              return h("td", null, h("div", { class: mxCls(pv) + " mono" }, (pv > 0 ? "+" : "") + UI.fmt(pv, 1)));
            })));
          }))
        ])
      ]) : h("div", { class: "empty" }, "暂无轮动矩阵数据")
    ]));
  }

  /* ==================== TAB 5: ▤ 每日复盘 ==================== */
  function renderReview() {
    var box = document.getElementById("page-review");
    if (!box) return;
    UI.clearEl(box);
    if (!appState.review) {
      if (appState.failed.review_pack) {
        renderShardRetry(box, "review_pack", "每日复盘数据包", renderReview);
        return;
      }
      box.appendChild(h("div", { class: "empty" }, "正在按需加载每日复盘数据包…"));
      ensureShard("review_pack").then(function (d) {
        if (d) renderReview();
        else renderShardRetry(box, "review_pack", "每日复盘数据包", renderReview);
      });
      return;
    }

    var pack = appState.review;
    var rv = pack.review || {};
    var br = pack.brief || {};
    var mkt = br.market || {};
    var bias = rv.bias || {};
    var rMetrics = Array.isArray(rv.metrics) ? rv.metrics : [];

    // 复盘定调 + 复盘当日结构统计（不混用过期简报日期）
    var metricSummary = rMetrics.slice(0, 4).map(function (m) { return (m.label || "") + " " + (m.value || ""); }).join(" · ");
    box.appendChild(h("div", { class: "kpi-grid" }, [
      h("div", { class: "kpi-box" }, [
        h("span", { class: "kl" }, "盘后定调 · " + (rv.date || pack.date || "")),
        h("span", { class: "kv amber" }, bias.tone || "中性"),
        h("span", { class: "ks" }, bias.reason || "—")
      ]),
      h("div", { class: "kpi-box" }, [
        h("span", { class: "kl" }, "盘面结构指标（" + (rv.date || "") + "）"),
        h("span", { class: "kv mono", style: { fontSize: "14px" } }, metricSummary || ((mkt.up || 0) + "涨停 / " + (mkt.down || 0) + "跌停")),
        h("span", { class: "ks mono" }, (br.date && br.date !== rv.date) ? ("简报归档日 " + br.date) : ("最高连板 " + (mkt.max_lb || 0) + " 板"))
      ]),
      h("div", { class: "kpi-box" }, [
        h("span", { class: "kl" }, "主线聚焦板块"),
        h("span", { class: "kv mono" }, String((rv.focus_sectors || []).length) + " 个"),
        h("span", { class: "ks" }, (rv.focus_sectors || []).slice(0, 3).map(function (x) { return x.name; }).join(" / ") || "—")
      ]),
      h("div", { class: "kpi-box" }, [
        h("span", { class: "kl" }, "风险提示项"),
        h("span", { class: "kv mono" }, String((rv.risk_points || []).length) + " 条"),
        h("span", { class: "ks" }, "大盘与主线风控摘要")
      ])
    ]));

    box.appendChild(h("div", { class: "grid-2" }, [
      h("div", { class: "blk" }, [
        h("div", { class: "blk-hd" }, [h("span", { class: "blk-tt" }, "🔥 复盘主线板块 & 焦点股")]),
        h("div", { class: "blk-bd" }, [
          (rv.focus_sectors || []).length ? (rv.focus_sectors || []).map(function (fs) {
            return h("div", { class: "tree-node" }, [
              h("div", { style: { display: "flex", gap: "6px", alignItems: "center" } }, [
                h("b", { style: { color: "var(--txt-strong)" } }, fs.name),
                fs.tag ? h("span", { class: "sb acc" }, fs.tag) : null
              ]),
              fs.reason ? h("div", { class: "mut", style: { fontSize: "12px", marginTop: "2px" } }, fs.reason) : null
            ]);
          }) : h("div", { class: "empty" }, "暂无板块复盘记录"),
          (rv.focus_stocks || []).length ? h("div", { class: "tl-codes", style: { marginTop: "10px" } }, rv.focus_stocks.map(function (st) {
            return stockPill(st.code, st.name, st.reason || st.sector || "");
          })) : null
        ])
      ]),
      h("div", { class: "blk" }, [
        h("div", { class: "blk-hd" }, [h("span", { class: "blk-tt" }, "🛡 指数关键位 & 风险提示")]),
        h("div", { class: "blk-bd" }, [
          (rv.index_levels || []).map(function (lv) {
            var supTxt = (lv.support != null && Number(lv.support) > 0) ? UI.fmt(lv.support, 2) : "—";
            var resTxt = (lv.resist != null && Number(lv.resist) > 0) ? UI.fmt(lv.resist, 2) : "—";
            return h("div", { class: "mw-cell", style: { marginBottom: "6px" } }, [
              h("span", { class: "k" }, lv.name + " (" + lv.code + ")"),
              h("span", { class: "v mono" }, "支撑 " + supTxt + " ｜ 压力 " + resTxt),
              lv.note ? h("div", { class: "mut", style: { fontSize: "11.5px", marginTop: "2px" } }, lv.note) : null
            ]);
          }),
          (rv.risk_points || []).map(function (rp) {
            return h("div", { class: "news-row", style: { marginBottom: "5px" } }, [
              h("span", { class: "sb watch" }, "风险"),
              h("span", null, rp)
            ]);
          })
        ])
      ])
    ]));

    // 内外盘重要简报
    var list = appState.revNewsTab === "cn" ? (br.cn || []) : (br.ov || []);
    box.appendChild(h("div", { class: "blk" }, [
      h("div", { class: "blk-hd" }, [
        h("span", { class: "blk-tt" }, "🌐 盘后重要资讯简报（" + (br.date || "") + "）"),
        h("button", { type: "button", class: "tbtn" + (appState.revNewsTab === "cn" ? " on" : ""), onClick: function () { appState.revNewsTab = "cn"; renderReview(); } }, "国内要闻 (" + (br.cn || []).length + ")"),
        h("button", { type: "button", class: "tbtn" + (appState.revNewsTab === "ov" ? " on" : ""), onClick: function () { appState.revNewsTab = "ov"; renderReview(); } }, "海外隔夜 (" + (br.ov || []).length + ")")
      ]),
      h("div", { class: "blk-bd" }, [
        h("div", { class: "news-list" }, list.length ? list.map(function (nw) {
          return h("div", { class: "news-row" }, [
            h("span", { class: "dim mono" }, nw.time || ""),
            nw.sector ? h("span", { class: "sb acc" }, nw.sector) : null,
            nw.score >= 8 ? h("span", { class: "sb main mono" }, "★" + nw.score) : null,
            h("span", null, nw.title || "")
          ]);
        }) : [h("div", { class: "empty" }, "暂无简报")])
      ])
    ]));
  }

  /* ==================== TAB 6: 🏆 A200 公开模拟盘只读实证 ==================== */
  function renderA200() {
    var box = document.getElementById("page-a200");
    if (!box) return;
    UI.clearEl(box);
    if (!appState.a200) {
      if (appState.failed.a200_state) {
        renderShardRetry(box, "a200_state", "A200 公开模拟盘数据", renderA200);
        return;
      }
      box.appendChild(h("div", { class: "empty" }, "正在按需加载 A200 公开模拟盘数据…"));
      ensureShard("a200_state").then(function (d) {
        if (d) renderA200();
        else renderShardRetry(box, "a200_state", "A200 公开模拟盘数据", renderA200);
      });
      return;
    }

    var d = appState.a200;
    if (!d.ready) { box.appendChild(h("div", { class: "empty" }, "A200 公开模拟盘快照暂未就绪")); return; }
    var s = d.summary || {};
    var bm = d.csi1000_benchmark || {};
    var th = d.thermometer || {};

    box.appendChild(h("div", { class: "kpi-strip lv-green" }, [
      h("span", { class: "sb ok" }, "只读公开实证"),
      h("span", null, d.disclaimer || "公开 200 万正向短线模拟盘，虚拟资金非实盘"),
      d.session && d.session.label ? h("span", { class: "sb acc", style: { marginLeft: "auto" } }, d.session.label) : null
    ]));

    // 6 核心 KPI
    box.appendChild(h("div", { class: "kpi-grid" }, [
      h("div", { class: "kpi-box" }, [
        h("span", { class: "kl" }, "总权益（起始 200 万）"),
        h("span", { class: "kv mono" }, UI.fmt((s.total_equity || 0) / 10000, 2) + " 万"),
        h("span", { class: "ks mono " + UI.signCls(s.cum_pnl) }, "累计 " + (s.cum_pnl > 0 ? "+" : "") + UI.fmt(s.cum_pnl, 0) + " 元")
      ]),
      h("div", { class: "kpi-box" }, [
        h("span", { class: "kl" }, "累计净值 / 收益率"),
        h("span", { class: "kv mono " + UI.signCls(s.cum_pct) }, UI.fmt(s.nav, 4)),
        h("span", { class: "ks mono " + UI.signCls(s.cum_pct) }, UI.pct(s.cum_pct, 2) + " · 第 " + (s.day_index || 1) + " 日")
      ]),
      h("div", { class: "kpi-box" }, [
        h("span", { class: "kl" }, "超额中证 1000（等仓）"),
        h("span", { class: "kv mono " + UI.signCls(bm.alpha_pct) }, UI.pct(bm.alpha_pct, 2)),
        h("span", { class: "ks mono" }, "基准净值 " + UI.fmt(bm.equal_exposure_nav, 4))
      ]),
      h("div", { class: "kpi-box" }, [
        h("span", { class: "kl" }, "当前仓位 / 在途持仓"),
        h("span", { class: "kv mono" }, UI.fmt(s.exposure_pct, 1) + "%"),
        h("span", { class: "ks mono" }, (s.position_count || 0) + " 只在途 · 可用 " + UI.fmt((s.total_cash || 0) / 10000, 1) + "万")
      ]),
      h("div", { class: "kpi-box" }, [
        h("span", { class: "kl" }, "成交与闭合统计"),
        h("span", { class: "kv mono" }, (s.fills_count || 0) + " 笔成交"),
        h("span", { class: "ks mono" }, "已结 " + (s.closed_trades_count || 0) + " 笔 · 费用 " + UI.fmt(s.total_fees_paid, 1) + "元")
      ]),
      h("div", { class: "kpi-box" }, [
        h("span", { class: "kl" }, "A200 情绪温度计"),
        h("span", { class: "kv amber mono" }, th.score != null ? UI.fmt(th.score, 1) : "—"),
        h("span", { class: "ks" }, th.tier || th.regime || "—")
      ])
    ]));

    // 净值双曲线 + 4 策略分池
    var eqCanvas = h("canvas");
    var poolCards = (d.pools || []).map(function (pl) {
      return h("div", { class: "mw-cell" }, [
        h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center" } }, [
          h("b", { style: { color: "var(--txt-strong)" } }, pl.name),
          h("span", { class: "sb acc mono" }, "配额 " + UI.fmt((pl.quota || 0) / 10000, 0) + "万")
        ]),
        h("div", { class: "mono mut", style: { fontSize: "11.5px", marginTop: "4px" } },
          "净值 " + UI.fmt(pl.nav, 4) + " · 仓位 " + UI.fmt(pl.used_pct, 1) + "% · 持仓 " + (pl.position_count || 0) + " 只"),
        pl.exit_rule ? h("div", { class: "dim", style: { fontSize: "11px", marginTop: "3px" } }, "纪律：" + pl.exit_rule) : null
      ]);
    });

    box.appendChild(h("div", { class: "grid-2" }, [
      h("div", { class: "blk" }, [
        h("div", { class: "blk-hd" }, [h("span", { class: "blk-tt" }, "📈 A200 净值 vs 中证 1000 等仓基准")]),
        h("div", { class: "blk-bd" }, [h("div", { class: "chart-box short" }, eqCanvas)])
      ]),
      h("div", { class: "blk" }, [
        h("div", { class: "blk-hd" }, [h("span", { class: "blk-tt" }, "🧱 策略分池配额与纪律")]),
        h("div", { class: "blk-bd" }, [h("div", { class: "grid-2" }, poolCards)])
      ])
    ]));
    UI.drawA200Equity(eqCanvas, d.eod_history || [], s, bm);

    // 公开持仓表 + 近期成交记录
    var positions = d.positions || [];
    var fills = d.fills || [];
    box.appendChild(h("div", { class: "blk" }, [
      h("div", { class: "blk-hd" }, [
        h("span", { class: "blk-tt" }, "📌 A200 公开模拟持仓（" + positions.length + " 只 · 点击看 K 线）")
      ]),
      positions.length ? h("div", { class: "tblwrap" }, [
        h("table", null, [
          h("thead", null, h("tr", null, [
            h("th", null, "标的"), h("th", null, "所属池"), h("th", null, "题材/标签"),
            h("th", null, "买入日"), h("th", null, "成本 / 现价"), h("th", null, "盈亏%"),
            h("th", null, "浮盈(元)"), h("th", null, "市值")
          ])),
          h("tbody", null, positions.map(function (pos) {
            return h("tr", null, [
              h("td", null, stockTrigger(pos.code, pos.name, "A200 公开模拟持仓 · " + (pos.strategy_tag || pos.pool))),
              h("td", { class: "mut" }, pos.pool || "—"),
              h("td", { class: "mut" }, pos.strategy_tag || "—"),
              h("td", { class: "mono dim" }, pos.buy_date || "—"),
              h("td", { class: "mono" }, UI.fmt(pos.avg_cost, 2) + " / " + UI.fmt(pos.last_price, 2)),
              h("td", { class: "mono " + UI.signCls(pos.unrealized_pct), style: { fontWeight: "800" } }, UI.pct(pos.unrealized_pct, 2)),
              h("td", { class: "mono " + UI.signCls(pos.unrealized_pnl) }, (pos.unrealized_pnl > 0 ? "+" : "") + UI.fmt(pos.unrealized_pnl, 0)),
              h("td", { class: "mono dim" }, pos.total_mcap_yi != null ? UI.fmt(pos.total_mcap_yi, 1) + "亿" : "—")
            ]);
          }))
        ])
      ]) : h("div", { class: "empty" }, "当前 A200 公开模拟盘空仓")
    ]));

    box.appendChild(h("div", { class: "grid-2" }, [
      h("div", { class: "blk" }, [
        h("div", { class: "blk-hd" }, [h("span", { class: "blk-tt" }, "🧾 近 30 笔公开模拟成交")]),
        fills.length ? h("div", { class: "tblwrap" }, [
          h("table", null, [
            h("thead", null, h("tr", null, [
              h("th", null, "时间"), h("th", null, "方向"), h("th", null, "标的"), h("th", null, "成交价"), h("th", null, "金额(万)")
            ])),
            h("tbody", null, fills.map(function (fl) {
              var isBuy = String(fl.side || "").toUpperCase() === "BUY";
              return h("tr", null, [
                h("td", { class: "mono dim" }, (fl.trade_date || "") + " " + (fl.fill_time || "")),
                h("td", null, h("span", { class: "sb " + (isBuy ? "main" : "ok") }, isBuy ? "买入" : "卖出")),
                h("td", null, stockTrigger(fl.code, fl.name, "A200 模拟成交")),
                h("td", { class: "mono" }, UI.fmt(fl.exec_price, 2)),
                h("td", { class: "mono" }, UI.fmt((fl.gross_amount || 0) / 10000, 2))
              ]);
            }))
          ])
        ]) : h("div", { class: "empty" }, "暂无成交流水")
      ]),
      h("div", { class: "blk" }, [
        h("div", { class: "blk-hd" }, [
          h("span", { class: "blk-tt" }, "🛡 模拟盘自检 & 当日排雷拦截"),
          d.self_audit && d.self_audit.verdict ? h("span", { class: "sb ok", style: { marginLeft: "auto" } }, d.self_audit.verdict) : null
        ]),
        h("div", { class: "blk-bd" }, [
          h("div", { class: "news-list" }, ((d.self_audit && d.self_audit.checks) || []).map(function (ck) {
            return h("div", { class: "news-row" }, [
              h("span", { class: "sb " + (ck.passed ? "ok" : "err") }, ck.passed ? "PASS" : "FAIL"),
              h("span", null, ck.title || ck.id)
            ]);
          })),
          (d.blocked_mines && d.blocked_mines.length) ? h("div", { style: { marginTop: "10px" } }, [
            h("div", { class: "amber", style: { fontSize: "11.5px", fontWeight: "700", marginBottom: "5px" } }, "已拦雷区标的"),
            h("div", { class: "news-list" }, d.blocked_mines.map(function (bmItem) {
              return h("div", { class: "news-row" }, [
                h("b", null, bmItem.name + " " + bmItem.code),
                h("span", { class: "mut" }, bmItem.reason)
              ]);
            }))
          ]) : null
        ])
      ])
    ]));
  }

  /* ==================== TAB 7: 🧨 爆竹 60 题离线训练 ==================== */
  function renderBaozhu() {
    var box = document.getElementById("page-baozhu");
    if (!box || appState.baozhuMounted) return;
    UI.clearEl(box);
    box.appendChild(h("div", { class: "empty" }, "正在加载 60 题脱敏历史双盲题库与训练引擎…"));
    Promise.all([ensureBaozhuScript(), ensureShard("baozhu_pack")]).then(function (res) {
      var mod = res[0], pack = res[1];
      if (!mod || !pack) {
        UI.clearEl(box);
        box.appendChild(h("div", { class: "empty" }, "爆竹题库加载失败，请刷新重试"));
        return;
      }
      appState.baozhuMounted = true;
      mod.mount(box, pack);
    }).catch(function () {
      UI.clearEl(box);
      box.appendChild(h("div", { class: "empty" }, "爆竹训练模块初始化异常"));
    });
  }

  /* ==================== 顶栏同步、路由切换与静默 60s 轮询 ==================== */
  function syncHeaderCounts() {
    var core = appState.core;
    if (!core) return;
    var modes = core.modes || [];
    var pkCnt = 0;
    for (var i = 0; i < modes.length; i++) pkCnt += (modes[i].rows || []).length;
    var ad = (core.auction && core.auction.action_desk) || {};
    var aucCnt = (ad.main_force || ad.main_rows || []).length + (ad.ace_watch || ad.watch_rows || []).length;
    var rtCnt = (core.anomalies || []).length;
    var rotCnt = ((core.rotation && core.rotation.leading) || []).length;

    function setTxt(id, txt) { var el = document.getElementById(id); if (el) el.textContent = String(txt); }
    setTxt("cnt-picking", pkCnt);
    setTxt("cnt-auction", aucCnt);
    setTxt("cnt-realtime", rtCnt);
    setTxt("cnt-rotation", rotCnt);
    if (appState.a200 && appState.a200.summary) setTxt("cnt-a200", appState.a200.summary.position_count || 0);
    if (appState.review && appState.review.date) setTxt("cnt-review", String(appState.review.date).slice(-4));

    var rt = core.realtime || {};
    var sp = document.getElementById("sessPill");
    if (sp) {
      sp.textContent = rt.session_label || "盘后快照";
      sp.className = "sess" + (rt.trading_now ? " live" : "");
    }
    var ts = document.getElementById("updTs");
    if (ts) ts.textContent = String(core.exported_at || "").slice(-8);
    if (core.date) document.title = "鱼丸蒸蛋面 · 内核分享版 v2 (" + core.date + ")";
  }

  function renderActiveTab() {
    if (appState.tab === "picking") renderPicking();
    else if (appState.tab === "auction") renderAuction();
    else if (appState.tab === "realtime") renderRealtime();
    else if (appState.tab === "rotation") renderRotation();
    else if (appState.tab === "review") renderReview();
    else if (appState.tab === "a200") renderA200();
    else if (appState.tab === "baozhu") renderBaozhu();
  }

  function switchTab(tab, pushHash) {
    if (TABS.indexOf(tab) < 0) tab = "picking";
    appState.tab = tab;
    var btns = document.querySelectorAll("#navTabs .ntab");
    for (var i = 0; i < btns.length; i++) {
      var on = btns[i].getAttribute("data-tab") === tab;
      btns[i].classList.toggle("on", on);
      if (on && typeof btns[i].scrollIntoView === "function") {
        try { btns[i].scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" }); } catch (_) {}
      }
    }
    for (var j = 0; j < TABS.length; j++) {
      var pg = document.getElementById("page-" + TABS[j]);
      if (pg) pg.classList.toggle("on", TABS[j] === tab);
    }
    if (pushHash !== false) {
      try { history.replaceState(null, "", "#/" + tab); } catch (_) {}
    }
    renderActiveTab();
  }

  function applyTheme(th) {
    var mode = th === "eyecare" ? "eyecare" : "dark";
    document.documentElement.setAttribute("data-theme", mode);
    try { localStorage.setItem("ywzdm_share_theme", mode); } catch (_) {}
    var btns = document.querySelectorAll(".th-btn");
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle("on", btns[i].getAttribute("data-th") === mode);
    }
    global.dispatchEvent(new CustomEvent("ywzdm:theme-changed", { detail: { theme: mode } }));
  }

  function silentRefresh(force) {
    var prevShards = (appState.manifest && appState.manifest.shards) || {};
    loadManifest().then(function (m) {
      var nextShards = (m && m.shards) || {};
      var prevCoreSha = prevShards.core_live && prevShards.core_live.sha8;
      var nextCoreSha = nextShards.core_live && nextShards.core_live.sha8;
      // 同步失效已更新的非 core_live 分片缓存
      var cacheMap = { sector_pack: "sector", a200_state: "a200", review_pack: "review", kline_pack: "kline" };
      Object.keys(cacheMap).forEach(function (sn) {
        var oldS = prevShards[sn] && prevShards[sn].sha8;
        var newS = nextShards[sn] && nextShards[sn].sha8;
        if (force || (oldS && newS && oldS !== newS)) {
          appState[cacheMap[sn]] = null;
        }
      });
      if (!force && prevCoreSha && nextCoreSha === prevCoreSha) return;
      return fetchJson(shardUrl("core_live")).then(function (freshCore) {
        appState.core = freshCore;
        syncHeaderCounts();
        var activeEl = document.activeElement;
        var typing = activeEl && (activeEl.tagName === "INPUT" || activeEl.tagName === "TEXTAREA");
        if (!typing && !appState.drawerOpen && appState.tab !== "baozhu") {
          renderActiveTab();
        }
      });
    }).catch(function () {});
  }

  function boot() {
    // 主题初始化状态同步
    var curTh = document.documentElement.getAttribute("data-theme") || "dark";
    applyTheme(curTh);

    // 导航事件绑定
    var nav = document.getElementById("navTabs");
    if (nav) {
      nav.addEventListener("click", function (e) {
        var btn = e.target.closest(".ntab");
        if (btn) switchTab(btn.getAttribute("data-tab"));
      });
    }
    var thBtns = document.querySelectorAll(".th-btn");
    for (var i = 0; i < thBtns.length; i++) {
      thBtns[i].addEventListener("click", function () { applyTheme(this.getAttribute("data-th")); });
    }
    var rfBtn = document.getElementById("btnRefresh");
    if (rfBtn) {
      rfBtn.addEventListener("click", function () {
        appState.sector = null;
        appState.a200 = null;
        appState.review = null;
        appState.kline = null;
        silentRefresh(true);
      });
    }

    // K 线抽屉关闭与复制按钮
    var klClose = document.getElementById("klCloseBtn");
    var klBd = document.getElementById("klineBackdrop");
    var klCopy = document.getElementById("klCopyBtn");
    if (klClose) klClose.addEventListener("click", closeKlineDrawer);
    if (klBd) klBd.addEventListener("click", closeKlineDrawer);
    if (klCopy) {
      klCopy.addEventListener("click", function () {
        var code = appState.drawerCode;
        if (!code) return;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(code).then(function () {
            klCopy.textContent = "✓ 已复制";
            setTimeout(function () { klCopy.textContent = "复制代码"; }, 1200);
          }).catch(function () {});
        }
      });
    }
    global.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && appState.drawerOpen) closeKlineDrawer();
    });

    // 解析初始 Hash 路由
    var hashTab = String(location.hash || "").replace(/^#\/?/, "").trim();
    if (TABS.indexOf(hashTab) >= 0) appState.tab = hashTab;
    global.addEventListener("hashchange", function () {
      var ht = String(location.hash || "").replace(/^#\/?/, "").trim();
      if (TABS.indexOf(ht) >= 0 && ht !== appState.tab) switchTab(ht, false);
    });

    // 首屏拉取 manifest + core_live（并行预热 a200/review 角标）
    loadManifest().then(function () {
      return ensureShard("core_live");
    }).then(function () {
      syncHeaderCounts();
      switchTab(appState.tab, false);
      // 空闲时顺带更新角标
      ensureShard("a200_state").then(syncHeaderCounts);
      ensureShard("review_pack").then(syncHeaderCounts);
    });

    // 交易时段 60s 静默热更新（彻底告别 location.reload() 打断体验）
    setInterval(function () {
      if (appState.core && appState.core.realtime && appState.core.realtime.trading_now) {
        silentRefresh(false);
      }
    }, 60000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})(window);
