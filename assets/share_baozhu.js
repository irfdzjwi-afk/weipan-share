/* ============================================================================
 * share_baozhu.js — 爆竹离线 60 题真双盲历史 K 线训练器（纯前端零后端 · localStorage 存档）
 * 严格实战规则：FIFO T+1 锁仓 · 涨跌停封死判定 · 双边 20bp 真实费率（买7.5bp + 卖12.5bp）
 * ============================================================================ */
(function (global) {
  "use strict";

  var STORAGE_KEY = "ywzdm_baozhu_v2_profile";
  var INIT_ROUND_CASH = 100000;
  var BUY_FEE_RATE = 0.00075;
  var SELL_FEE_RATE = 0.00125;

  var RANKS = [
    { min: 0, title: "青铜散户", cls: "mut" },
    { min: 9500, title: "纪律新兵", cls: "acc" },
    { min: 10500, title: "铁血短线", cls: "ok" },
    { min: 12000, title: "游资新锐", cls: "watch" },
    { min: 14500, title: "打板宗师", cls: "purple" },
    { min: 18000, title: "龙头舵主", cls: "main" },
    { min: 24000, title: "爆竹传说", cls: "ace" }
  ];

  function loadProfile() {
    var def = { points: 10000, solved: {}, totalRounds: 0, wins: 0 };
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return def;
      var parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        return {
          points: Number.isFinite(Number(parsed.points)) ? Number(parsed.points) : 10000,
          solved: (parsed.solved && typeof parsed.solved === "object") ? parsed.solved : {},
          totalRounds: Number(parsed.totalRounds) || 0,
          wins: Number(parsed.wins) || 0
        };
      }
    } catch (_) {}
    return def;
  }

  function saveProfile(prof) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(prof)); } catch (_) {}
  }

  function getRank(pts) {
    var cur = RANKS[0];
    for (var i = 0; i < RANKS.length; i++) {
      if (pts >= RANKS[i].min) cur = RANKS[i];
    }
    return cur;
  }

  function decodeReveal(b64) {
    try {
      var bin = atob(String(b64 || ""));
      var bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      var txt = new TextDecoder("utf-8").decode(bytes);
      return JSON.parse(txt);
    } catch (_) {
      return { code_masked: "***", name: "历史样本", sector: "未知", period: "—" };
    }
  }

  function isLimitSealedUp(bar, prevClose, limitPct) {
    if (!prevClose || prevClose <= 0) return false;
    var pct = ((bar[3] / prevClose) - 1) * 100;
    // 收盘撮合口径：收盘封死涨停（收=高且触及涨停板）不可买入
    return (pct >= limitPct - 0.35) && (Math.abs(bar[1] - bar[3]) < 0.02);
  }

  function isLimitSealedDown(bar, prevClose, limitPct) {
    if (!prevClose || prevClose <= 0) return false;
    var pct = ((bar[3] / prevClose) - 1) * 100;
    // 收盘撮合口径：收盘封死跌停（收=低且触及跌停板）不可卖出
    return (pct <= -(limitPct - 0.35)) && (Math.abs(bar[2] - bar[3]) < 0.02);
  }

  function mount(container, pack) {
    var UI = global.ShareUI;
    var h = UI.h;
    var puzzles = (pack && Array.isArray(pack.puzzles)) ? pack.puzzles : [];
    var profile = loadProfile();
    var state = {
      catFilter: "全部",
      puzzle: null,
      barIdx: 0,
      cash: INIT_ROUND_CASH,
      lots: [],        // [{shares, cost, buyIdx}] 严格 FIFO T+1
      markers: [],     // [{idx, side, price}]
      logs: [],
      finished: false,
      reveal: null,
      autoTimer: null,
      toast: ""
    };

    function stopAuto() {
      if (state.autoTimer) {
        clearInterval(state.autoTimer);
        state.autoTimer = null;
      }
    }

    function totalShares() {
      var s = 0;
      for (var i = 0; i < state.lots.length; i++) s += state.lots[i].shares;
      return s;
    }

    function sellableShares() {
      var s = 0;
      for (var i = 0; i < state.lots.length; i++) {
        if (state.lots[i].buyIdx < state.barIdx) s += state.lots[i].shares;
      }
      return s;
    }

    function curBar() { return state.puzzle ? state.puzzle.bars[state.barIdx] : null; }
    function prevBar() { return (state.puzzle && state.barIdx > 0) ? state.puzzle.bars[state.barIdx - 1] : null; }

    function roundEquity() {
      var b = curBar();
      var px = b ? b[3] : 0;
      return state.cash + totalShares() * px;
    }

    function startPuzzle(p) {
      stopAuto();
      state.puzzle = p;
      state.barIdx = p.warmup - 1;
      state.cash = INIT_ROUND_CASH;
      state.lots = [];
      state.markers = [];
      state.logs = ["进入盲测 " + p.id + "（" + p.board + " · " + p.mv_bucket + "），当前显示预热 " + p.warmup + " 根，可随时下单或按 Space 推进。"];
      state.finished = false;
      state.reveal = null;
      state.toast = "";
      render();
    }

    function doBuy(fraction) {
      if (!state.puzzle || state.finished) return;
      var b = curBar(), pb = prevBar();
      var px = b[3];
      if (pb && isLimitSealedUp(b, pb[3], state.puzzle.limit_pct)) {
        state.toast = "⚠ 一字涨停封死，按 A 股真实撮合规则无法买入！";
        render();
        return;
      }
      var budget = state.cash * fraction;
      var unitCost = px * (1 + BUY_FEE_RATE);
      var shares = Math.floor(budget / unitCost / 100) * 100;
      if (shares < 100) {
        state.toast = "可用现金不足 1 手（100股）";
        render();
        return;
      }
      var gross = shares * px;
      var fee = gross * BUY_FEE_RATE;
      state.cash -= (gross + fee);
      state.lots.push({ shares: shares, cost: px, buyIdx: state.barIdx });
      state.markers.push({ idx: state.barIdx, side: "B", price: px });
      state.logs.unshift("Day " + (state.barIdx + 1) + " 买入 " + shares + " 股 @ " + px.toFixed(2) + "（费 " + fee.toFixed(1) + "）");
      state.toast = "买入成功（已触发 T+1 锁仓，次日可卖）";
      render();
    }

    function doSell(fraction) {
      if (!state.puzzle || state.finished) return;
      var avail = sellableShares();
      if (avail < 100) {
        state.toast = totalShares() > 0 ? "🔒 T+1 锁仓中：今日买入筹码须次日方可卖出！" : "当前空仓，无可卖股数";
        render();
        return;
      }
      var b = curBar(), pb = prevBar();
      var px = b[3];
      if (pb && isLimitSealedDown(b, pb[3], state.puzzle.limit_pct)) {
        state.toast = "⚠ 一字跌停封死，按 A 股真实规则今日无法卖出！";
        render();
        return;
      }
      var want = fraction >= 0.99 ? avail : Math.max(100, Math.floor((avail * fraction) / 100) * 100);
      want = Math.min(want, avail);
      var rem = want;
      var nextLots = [];
      for (var i = 0; i < state.lots.length; i++) {
        var lot = state.lots[i];
        if (lot.buyIdx < state.barIdx && rem > 0) {
          var take = Math.min(lot.shares, rem);
          rem -= take;
          if (lot.shares > take) nextLots.push({ shares: lot.shares - take, cost: lot.cost, buyIdx: lot.buyIdx });
        } else {
          nextLots.push(lot);
        }
      }
      state.lots = nextLots;
      var gross = want * px;
      var fee = gross * SELL_FEE_RATE;
      state.cash += (gross - fee);
      state.markers.push({ idx: state.barIdx, side: "S", price: px });
      state.logs.unshift("Day " + (state.barIdx + 1) + " 卖出 " + want + " 股 @ " + px.toFixed(2) + "（税费 " + fee.toFixed(1) + "）");
      state.toast = "卖出成功";
      render();
    }

    function settleRound(isForcedEnd) {
      if (!state.puzzle || state.finished) return;
      var sh = totalShares();
      var locked = sh - sellableShares();
      var b = curBar(), pb = prevBar();
      var sealedDn = pb && isLimitSealedDown(b, pb[3], state.puzzle.limit_pct);
      // 提前结算严禁穿透 T+1 锁仓或收盘跌停封死！
      if (!isForcedEnd && sh > 0) {
        if (locked > 0) {
          state.toast = "🔒 存在 T+1 锁仓筹码，须推进至少 1 个交易日解锁后方可结算！";
          render();
          return;
        }
        if (sealedDn) {
          state.toast = "⚠ 当日跌停封死不可强平，请推进至开板交易日再结算！";
          render();
          return;
        }
      }
      stopAuto();
      // 末日若跌停封死则顺延至后 10 根中首个未封死跌停日收盘平仓
      var settleIdx = state.barIdx;
      if (sh > 0 && sealedDn) {
        for (var k = state.barIdx + 1; k < state.puzzle.bars.length; k++) {
          settleIdx = k;
          if (!isLimitSealedDown(state.puzzle.bars[k], state.puzzle.bars[k - 1][3], state.puzzle.limit_pct)) break;
        }
        state.barIdx = settleIdx;
      }
      if (sh > 0) {
        var px = state.puzzle.bars[settleIdx][3];
        var gross = sh * px;
        var fee = gross * SELL_FEE_RATE;
        state.cash += (gross - fee);
        state.lots = [];
        state.markers.push({ idx: settleIdx, side: "S", price: px });
        state.logs.unshift("Day " + (settleIdx + 1) + " 结算平仓 " + sh + " 股 @ " + px.toFixed(2));
      }
      state.finished = true;
      state.reveal = decodeReveal(state.puzzle.reveal_b64);
      // 按实际参与区间精确计算同期死拿收益率与短线 T+1 / 1+1日盘中最高冲高基准
      var c0 = state.puzzle.bars[state.puzzle.warmup - 1][3];
      var c1 = state.puzzle.bars[state.barIdx][3];
      state.reveal.bh_pct = c0 > 0 ? Number((((c1 / c0) - 1) * 100).toFixed(2)) : 0;

      var firstBuy = state.markers.find(function (m) { return m.side === "B"; });
      var entryIdx = firstBuy ? firstBuy.idx : (state.puzzle.warmup - 1);
      var entryPx = firstBuy ? firstBuy.price : c0;
      if (entryPx > 0 && state.puzzle.bars[entryIdx + 1]) {
        var h1 = Number(state.puzzle.bars[entryIdx + 1][1]) || 0;
        var h2 = state.puzzle.bars[entryIdx + 2] ? (Number(state.puzzle.bars[entryIdx + 2][1]) || 0) : h1;
        if (state.reveal.t1_high_pct == null && h1 > 0) {
          state.reveal.t1_high_pct = Number((((h1 / entryPx) - 1) * 100).toFixed(2));
        }
        if (state.reveal.t12_high_pct == null && Math.max(h1, h2) > 0) {
          state.reveal.t12_high_pct = Number((((Math.max(h1, h2) / entryPx) - 1) * 100).toFixed(2));
        }
        state.reveal.surge_anchor_label = firstBuy ? ("买点Day " + (entryIdx + 1)) : "基准买点";
      }

      var retPct = ((state.cash / INIT_ROUND_CASH) - 1) * 100;
      var ptsDelta = Math.round(retPct * 35);
      var prevSolved = profile.solved[state.puzzle.id];
      if (!prevSolved) {
        profile.points = Math.max(1000, profile.points + ptsDelta);
        profile.totalRounds += 1;
        if (retPct > 0) profile.wins += 1;
      }
      profile.solved[state.puzzle.id] = {
        retPct: Number(retPct.toFixed(2)),
        bestPct: prevSolved ? Math.max(prevSolved.bestPct, Number(retPct.toFixed(2))) : Number(retPct.toFixed(2)),
        at: new Date().toISOString().slice(0, 10)
      };
      saveProfile(profile);
      state.toast = "结算完成！已揭晓真实标的并展开后续 10 日走势";
      render();
    }

    function stepBar() {
      if (!state.puzzle || state.finished) return;
      var maxPlayIdx = state.puzzle.warmup + state.puzzle.play - 1;
      if (state.barIdx >= maxPlayIdx) {
        settleRound(true);
        return;
      }
      state.barIdx += 1;
      state.toast = state.barIdx === maxPlayIdx ? "已达最后 1 个交易日，可操作后再次按 Space 或点结算揭晓" : "";
      render();
    }

    function toggleAuto() {
      if (!state.puzzle || state.finished) return;
      if (state.autoTimer) {
        stopAuto();
        render();
        return;
      }
      state.autoTimer = setInterval(function () {
        if (!container.isConnected || !container.classList.contains("on") || state.finished) { stopAuto(); return; }
        stepBar();
      }, 650);
      render();
    }

    function onKeyDown(e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (!container.classList.contains("on") || !state.puzzle || state.finished) return;
      var tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : "";
      if (tag === "input" || tag === "textarea") return;
      if (e.code === "Space") { e.preventDefault(); stepBar(); }
      else if (e.key === "b" || e.key === "B") { doBuy(1.0); }
      else if (e.key === "1") { doBuy(0.5); }
      else if (e.key === "s" || e.key === "S") { doSell(1.0); }
      else if (e.key === "2") { doSell(0.5); }
      else if (e.key === "e" || e.key === "E") { settleRound(false); }
    }
    if (!container._bzKeyBound) {
      container._bzKeyBound = true;
      global.addEventListener("keydown", onKeyDown);
    }

    function render() {
      UI.clearEl(container);
      var solvedKeys = Object.keys(profile.solved);
      var rank = getRank(profile.points);
      var wr = profile.totalRounds > 0 ? ((profile.wins / profile.totalRounds) * 100).toFixed(1) + "%" : "—";

      // 顶部玩家战绩条
      var topBar = h("div", { class: "bz-top" }, [
        h("div", { class: "kpi-box" }, [
          h("span", { class: "kl" }, "爆竹积分"),
          h("span", { class: "kv amber mono" }, String(profile.points)),
          h("span", { class: "ks" }, h("span", { class: "sb " + rank.cls }, rank.title))
        ]),
        h("div", { class: "kpi-box" }, [
          h("span", { class: "kl" }, "盲测进度"),
          h("span", { class: "kv mono" }, solvedKeys.length + " / " + puzzles.length),
          h("span", { class: "ks" }, "离线 60 题 · 零后端")
        ]),
        h("div", { class: "kpi-box" }, [
          h("span", { class: "kl" }, "实战胜率"),
          h("span", { class: "kv mono" }, wr),
          h("span", { class: "ks" }, "严守 T+1 与 20bp 成本")
        ]),
        h("div", { class: "kpi-box" }, [
          h("span", { class: "kl" }, "快捷操作"),
          h("div", { style: { display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "4px" } }, [
            h("button", {
              type: "button", class: "tbtn on",
              onClick: function () {
                var un = puzzles.filter(function (x) { return !profile.solved[x.id]; });
                var pool = un.length ? un : puzzles;
                if (pool.length) startPuzzle(pool[Math.floor(Math.random() * pool.length)]);
              }
            }, "🎲 随机开局"),
            h("button", {
              type: "button", class: "tbtn",
              onClick: function () {
                if (global.confirm("确定清空本地爆竹练盘战绩与积分吗？")) {
                  profile = { points: 10000, solved: {}, totalRounds: 0, wins: 0 };
                  saveProfile(profile);
                  render();
                }
              }
            }, "重置存档")
          ])
        ])
      ]);
      container.appendChild(topBar);

      // 当前对局区
      if (state.puzzle) {
        var p = state.puzzle;
        var eq = roundEquity();
        var retPct = ((eq / INIT_ROUND_CASH) - 1) * 100;
        var sh = totalShares(), sellSh = sellableShares();
        var posPct = eq > 0 ? ((sh * curBar()[3]) / eq) * 100 : 0;
        var playStep = Math.max(0, state.barIdx - (p.warmup - 1));
        var klHud = h("div", { class: "kl-hud mono" }, "移动鼠标查看 OHLCV 与 MA5/10/20");
        var klCanvas = h("canvas", { style: { width: "100%", height: "100%", display: "block" } });

        var leftPane = h("div", { class: "blk" }, [
          h("div", { class: "blk-hd" }, [
            h("span", { class: "blk-tt" }, "🧨 双盲实战 · " + p.id),
            h("span", { class: "sb acc" }, p.board),
            h("span", { class: "sb mut" }, "流通 " + p.mv_bucket),
            h("span", { class: "sb " + (state.finished ? "watch" : "ok") }, state.finished ? "已揭晓 · " + p.cat : ("进度 " + playStep + "/" + p.play)),
            h("button", {
              type: "button", class: "tbtn", style: { marginLeft: "auto" },
              onClick: function () { stopAuto(); state.puzzle = null; render(); }
            }, "返回题库墙")
          ]),
          klHud,
          h("div", { class: "chart-box tall", style: { borderRadius: "0", border: "none" } }, klCanvas)
        ]);

        var rightBody = [
          h("div", { class: "mw-grid" }, [
            h("div", { class: "mw-cell" }, [
              h("span", { class: "k" }, "局内总资产"),
              h("span", { class: "v mono " + UI.signCls(retPct) }, eq.toFixed(0) + " (" + UI.pct(retPct, 2) + ")")
            ]),
            h("div", { class: "mw-cell" }, [
              h("span", { class: "k" }, "仓位 / 可卖"),
              h("span", { class: "v mono" }, posPct.toFixed(0) + "% (" + sellSh + "/" + sh + ")")
            ])
          ])
        ];
        if (state.toast) {
          rightBody.push(h("div", { class: "sb watch", style: { whiteSpace: "normal", width: "100%", marginBottom: "6px" } }, state.toast));
        }

        if (!state.finished) {
          rightBody.push(h("div", { class: "bz-controls" }, [
            h("button", { type: "button", class: "tbtn up-btn", onClick: function () { doBuy(0.5); } }, "买入半仓 (1)"),
            h("button", { type: "button", class: "tbtn up-btn", onClick: function () { doBuy(1.0); } }, "全仓买入 (B)"),
            h("button", { type: "button", class: "tbtn dn-btn", disabled: sellSh < 100, onClick: function () { doSell(0.5); } }, "卖出一半 (2)"),
            h("button", { type: "button", class: "tbtn dn-btn", disabled: sellSh < 100, onClick: function () { doSell(1.0); } }, "清仓卖出 (S)"),
            h("button", { type: "button", class: "tbtn on bz-btn-main", onClick: stepBar }, "▶ 推进下一交易日 (Space)"),
            h("button", { type: "button", class: "tbtn", onClick: toggleAuto }, state.autoTimer ? "⏸ 暂停自动" : "⏩ 自动播放"),
            h("button", { type: "button", class: "tbtn amber-btn", onClick: function () { settleRound(false); } }, "🏁 结算揭晓 (E)")
          ]));
        } else if (state.reveal) {
          var rv = state.reveal;
          function parseFiniteNum(v) {
            if (v === null || v === undefined || typeof v === "boolean") return null;
            if (typeof v === "string" && v.trim() === "") return null;
            var n = Number(v);
            return Number.isFinite(n) ? n : null;
          }
          var bhPct = parseFiniteNum(rv.bh_pct) || 0;
          var alpha = retPct - bhPct;
          var t1Hi = parseFiniteNum(rv.t1_high_pct);
          if (t1Hi === null && p.surge_eval) t1Hi = parseFiniteNum(p.surge_eval.t1_high_pct);
          var t12Hi = parseFiniteNum(rv.t12_high_pct);
          if (t12Hi === null && p.surge_eval) t12Hi = parseFiniteNum(p.surge_eval.t12_high_pct);
          var bestSurge = t12Hi !== null ? t12Hi : t1Hi;
          var surgeTierText = bestSurge === null ? "" : (bestSurge >= 7 ? "≥+7% 强冲高" : (bestSurge >= 5 ? "≥+5% 达标冲高" : (bestSurge >= 3 ? "≥+3% 合格冲高" : "<+3% 偏弱")));
          var surgeTierCls = bestSurge === null ? "mut" : (bestSurge >= 7 ? "ok" : (bestSurge >= 3 ? "watch" : "mut"));
          var rvName = rv.name || "—";
          var rvSector = rv.sector || "—";
          var rvPeriod = rv.period || "—";
          var revealChildren = [
            h("div", { style: { fontWeight: "800", fontSize: "14px", color: "var(--txt-strong)", marginBottom: "4px" } }, "🎯 真身揭晓：" + rvName + " (" + (rv.code_masked || "***") + ")"),
            h("div", { class: "mut", style: { fontSize: "12px" } }, "行业：" + rvSector + " · 区间：" + rvPeriod + " · 预热结构：" + (p.cat || "—")),
            h("div", { class: "mono", style: { marginTop: "6px", fontSize: "12.5px" } }, [
              "你的收益 ", h("b", { class: UI.signCls(retPct) }, UI.pct(retPct, 2)),
              " ｜ 死拿 ", h("b", { class: UI.signCls(bhPct) }, UI.pct(bhPct, 2)),
              " ｜ 超额 ", h("b", { class: UI.signCls(alpha) }, UI.pct(alpha, 2))
            ])
          ];
          if (t1Hi !== null || t12Hi !== null) {
            revealChildren.push(h("div", { class: "mono", style: { marginTop: "5px", fontSize: "12px", display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" } }, [
              h("span", { class: "mut" }, (rv.surge_anchor_label || "买点") + "冲高:"),
              t1Hi !== null ? h("span", null, ["T+1 ", h("b", { class: UI.signCls(t1Hi) }, UI.pct(t1Hi, 2))]) : null,
              t12Hi !== null ? h("span", null, ["1+1日 ", h("b", { class: UI.signCls(t12Hi) }, UI.pct(t12Hi, 2))]) : null,
              surgeTierText ? h("span", { class: "sb " + surgeTierCls }, surgeTierText) : null
            ]));
          }
          revealChildren.push(h("div", { style: { display: "flex", gap: "6px", marginTop: "8px" } }, [
            h("button", { type: "button", class: "tbtn on", onClick: function () { startPuzzle(p); } }, "再练一次"),
            h("button", {
              type: "button", class: "tbtn amber-btn",
              onClick: function () {
                var idx = puzzles.indexOf(p);
                var nxt = puzzles[(idx + 1) % puzzles.length];
                if (nxt) startPuzzle(nxt);
              }
            }, "下一题 →")
          ]));
          rightBody.push(h("div", { class: "bz-reveal" }, revealChildren));
        }

        rightBody.push(h("div", { class: "bz-log mono" }, state.logs.slice(0, 12).map(function (lg) {
          return h("div", { class: "mut" }, lg);
        })));

        var rightPane = h("div", { class: "blk" }, [
          h("div", { class: "blk-hd" }, [h("span", { class: "blk-tt" }, "操作台（T+1 / 20bp）")]),
          h("div", { class: "blk-bd" }, rightBody)
        ]);

        container.appendChild(h("div", { class: "bz-arena" }, [leftPane, rightPane]));

        // 渲染 K 线（未结算只给到 barIdx，结算后展开至后 10 根）
        var endVis = state.finished ? Math.min(p.bars.length, state.barIdx + 1 + (p.after || 10)) : (state.barIdx + 1);
        var visibleBars = p.bars.slice(0, endVis);
        UI.drawKlineCanvas(klCanvas, visibleBars, {
          blind: true,
          resetView: true,
          defaultView: Math.max(55, endVis),
          markers: state.markers,
          splitIdx: state.finished ? (state.barIdx + 1) : null,
          onHover: function (info) {
            UI.clearEl(klHud);
            var kb = info.bar;
            klHud.appendChild(h("span", { class: "txt-strong" }, kb.label));
            klHud.appendChild(h("span", null, "开 " + kb.o.toFixed(2)));
            klHud.appendChild(h("span", null, "高 " + kb.h.toFixed(2)));
            klHud.appendChild(h("span", null, "低 " + kb.l.toFixed(2)));
            klHud.appendChild(h("span", { class: UI.signCls(kb.pct) }, "收 " + kb.c.toFixed(2) + " (" + UI.pct(kb.pct, 2) + ")"));
            klHud.appendChild(h("span", { class: "amber" }, "量比 " + kb.v.toFixed(2) + "x"));
            if (info.ma5 !== null) klHud.appendChild(h("span", { style: { color: "var(--ma5)" } }, "MA5 " + info.ma5.toFixed(2)));
            if (info.ma20 !== null) klHud.appendChild(h("span", { style: { color: "var(--ma20)" } }, "MA20 " + info.ma20.toFixed(2)));
          }
        });
      }

      // 60 题关卡选择墙（预热形态均严格零前视）
      var cats = ["全部", "放量突破", "缩量回踩", "多头趋势", "震荡蓄势"];
      var filterBar = h("div", { class: "subtabs" }, cats.map(function (c) {
        return h("button", {
          type: "button",
          class: "tbtn" + (state.catFilter === c ? " on" : ""),
          onClick: function () { state.catFilter = c; render(); }
        }, c);
      }));

      var filtered = puzzles.filter(function (x) {
        return state.catFilter === "全部" || x.cat === state.catFilter;
      });
      var wall = h("div", { class: "bz-wall" }, filtered.map(function (item) {
        var rec = profile.solved[item.id];
        var cls = "bz-tile";
        if (state.puzzle && state.puzzle.id === item.id) cls += " active";
        else if (rec) cls += (rec.retPct >= 0 ? " done-win" : " done-loss");
        return h("button", {
          type: "button",
          class: cls,
          onClick: function () { startPuzzle(item); }
        }, [
          h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center" } }, [
            h("b", { class: "mono" }, item.id),
            h("span", { class: "sb " + (item.limit_pct === 20 ? "purple" : "mut") }, item.limit_pct + "%")
          ]),
          h("span", { class: "mut", style: { fontSize: "11px" } }, item.cat + " · " + item.mv_bucket),
          h("span", { class: "mono " + (rec ? UI.signCls(rec.retPct) : "dim"), style: { fontSize: "11px", fontWeight: "700" } }, rec ? ("历史 " + UI.pct(rec.retPct, 1)) : "未挑战")
        ]);
      }));

      container.appendChild(h("div", { class: "blk" }, [
        h("div", { class: "blk-hd" }, [
          h("span", { class: "blk-tt" }, "📚 脱敏历史双盲题库（60 题 · 主板 30~150亿 / 双创 50~300亿 真历史行情）"),
          h("span", { class: "sb mut" }, "防剧透：价格归一化 + 隐藏日期，结算后揭晓真身")
        ]),
        h("div", { class: "blk-bd" }, [filterBar, wall])
      ]));
    }

    // 默认直接开第一道未挑战题，零学习门槛
    if (puzzles.length) {
      var firstUnsolved = puzzles.find(function (x) { return !profile.solved[x.id]; }) || puzzles[0];
      startPuzzle(firstUnsolved);
    } else {
      render();
    }
  }

  global.ShareBaozhu = { mount: mount };
})(window);
