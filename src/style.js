// Phones (and phones turned sideways) get the full-screen layout.
export const NARROW = "(max-width: 700px), (max-height: 500px)";

export const CSS = `
.mwia-launcher {
  position: fixed; right: 44px; bottom: 74px; z-index: 999;
  width: 36px; height: 36px; padding: 0; border-radius: 50%; border: 1px solid #5b6bb0;
  display: flex; align-items: center; justify-content: center;
  background: rgba(38,44,74,.85); color: #e8ebff; font: 18px/1 sans-serif; cursor: pointer;
  box-shadow: 0 2px 8px rgba(0,0,0,.4); touch-action: none; user-select: none; -webkit-user-select: none;
}
.mwia-launcher:hover { background: #333b63; }
.mwia-launcher.mwia-has-alert::after {
  content: ""; position: absolute; top: -2px; right: -2px; width: 11px; height: 11px;
  border-radius: 50%; background: #e5484d; border: 2px solid #171b2e;
}
.mwia-launcher.mwia-has-news::before {
  content: ""; position: absolute; top: -2px; left: -2px; width: 11px; height: 11px;
  border-radius: 50%; background: #3e8ef7; border: 2px solid #171b2e;
}
.mwia-alert-row td { background: rgba(229,72,77,.08); }
.mwia-horizon-best { border: 1px solid #3e8ef7; border-radius: 6px; padding: 4px 10px; margin: 6px 0 10px; background: rgba(62,142,247,.07); }
.mwia-horizon-plan { border-top: 1px solid rgba(255,255,255,.08); padding: 6px 0; }
.mwia-horizon-plan > summary { cursor: pointer; }
.mwia-horizon-spark { width: 160px; height: 24px; vertical-align: middle; color: #3e8ef7; }
.mwia-version {
  align-self: center; margin-left: 5px; font: 400 9px/1 sans-serif; color: #aab3d9; opacity: .6;
  text-decoration: none; white-space: nowrap; cursor: default;
}
.mwia-version-old {
  color: #ff5c5c; opacity: 1; font-weight: 700; cursor: pointer; text-shadow: 0 0 5px rgba(255,70,70,.8);
  animation: mwia-version-glow 2s ease-in-out infinite alternate;
}
@keyframes mwia-version-glow { from { text-shadow: 0 0 2px rgba(255,70,70,.4); } to { text-shadow: 0 0 7px rgba(255,70,70,.95); } }
.mwia-panel {
  position: fixed; top: 48px; right: 44px; z-index: 1000;
  width: min(880px, calc(100vw - 58px)); max-height: calc(100vh - 64px);
  display: flex; flex-direction: column;
  background: #171b2e; color: #dfe3f5; border: 1px solid #3c4677; border-radius: 10px;
  box-shadow: 0 8px 30px rgba(0,0,0,.55); font: 13px/1.45 sans-serif;
}
.mwia-hidden { display: none; }
.mwia-header { display: flex; justify-content: space-between; align-items: center; padding: 10px 14px; border-bottom: 1px solid #2c3459; }
.mwia-tabs { display: flex; gap: 0; padding: 4px 4px 0; border-bottom: 1px solid #2c3459; flex-wrap: nowrap; }
.mwia-tab { background: none; border: none; color: #aab2d8; padding: 6px 0; cursor: pointer; border-bottom: 2px solid transparent; font: inherit; font-size: 18px; line-height: 1.2; flex: 1 1 0; min-width: 0; opacity: .55; }
.mwia-tab.mwia-active { opacity: 1; }
/* 🏠 The start page: everything on one iPhone screen. */
.mwia-home-now { display: flex; flex-direction: column; gap: 5px; margin-bottom: 4px; }
.mwia-home-line { display: flex; align-items: center; gap: 8px; width: 100%; text-align: left; background: #232a4f; color: #e8ebff; border: none; border-left: 3px solid #3c4677; border-radius: 9px; padding: 6px 9px; font: inherit; font-size: 13px; cursor: pointer; }
.mwia-home-line .mwia-home-t { flex: 1; min-width: 0; }
.mwia-home-red { border-left-color: #f47067; }
.mwia-home-new { border-left-color: #f2c25b; }
.mwia-home-run { border-left-color: #7d8fe0; }
.mwia-home-group { margin: 7px 2px 4px; font-size: 10px; letter-spacing: .08em; text-transform: uppercase; color: #8790b8; font-weight: 600; }
.mwia-home-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
.mwia-home-grid4 { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 5px; }
.mwia-home-grid4 .mwia-home-tile { padding: 7px 5px 6px; }
.mwia-home-tile { position: relative; display: flex; flex-direction: column; align-items: stretch; gap: 2px; height: 62px; overflow: hidden; box-sizing: border-box; padding: 7px 7px 6px; text-align: left; background: #232a4f; color: #e8ebff; border: 1px solid #333c6b; border-radius: 10px; font: inherit; cursor: pointer; }
.mwia-home-top { display: flex; align-items: center; gap: 5px; padding-right: 9px; min-width: 0; }
.mwia-home-i { font-size: 17px; line-height: 1; }
.mwia-home-n { font-size: 12px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mwia-home-s { font-size: 11px; color: #9aa3c7; line-height: 1.25; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.mwia-home-s.mwia-bad { color: #f47067; }
.mwia-home-s.mwia-warn { color: #f2c25b; }
.mwia-home-s.mwia-ok { color: #6fd38f; }
.mwia-home-dot { position: absolute; top: 5px; right: 5px; width: 9px; height: 9px; border-radius: 50%; }
.mwia-home-dot.mwia-home-red { background: #f47067; border: none; }
.mwia-home-dot.mwia-home-new { background: #f2c25b; box-shadow: 0 0 6px #f2c25b; border: none; }
.mwia-home-spin { position: absolute; top: 4px; right: 4px; width: 9px; height: 9px; border: 2px solid #3c4677; border-top-color: #8fa2ff; border-radius: 50%; animation: mwia-spin 1s linear infinite; }
.mwia-home-clock { position: absolute; top: 3px; right: 4px; font-size: 10px; }
@keyframes mwia-spin { to { transform: rotate(360deg); } }
.mwia-tab.mwia-active { color: #fff; border-bottom-color: #7c8cff; }
.mwia-body { padding: 12px 14px 16px; overflow: auto; }
.mwia-body h3 { margin: 14px 0 6px; font-size: 14px; color: #c9d0ff; }
.mwia-body p { margin: 6px 0; }
.mwia-body ul, .mwia-body ol { margin: 4px 0 8px; padding-left: 20px; }
.mwia-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
.mwia-table { border-collapse: collapse; width: 100%; }
.mwia-table td, .mwia-table th { padding: 3px 6px; border-bottom: 1px solid #262d4d; text-align: left; vertical-align: top; }
.mwia-table th { color: #9aa3cf; font-weight: 600; }
.mwia-wide { font-size: 12px; margin-bottom: 6px; }
/* Lists of two-line rows (name · numbers, then what to do; buttons on the right): the same on a phone and a computer. */
.mwia-rows { margin-bottom: 6px; }
.mwia-row { display: flex; align-items: center; gap: 8px; padding: 5px 2px; border-bottom: 1px solid #262d4d; }
.mwia-row-main { flex: 1; min-width: 0; }
.mwia-row-l1 { display: flex; align-items: baseline; gap: 8px; }
.mwia-row-name { flex: 1; min-width: 0; font-weight: 600; color: #e8ebff; overflow-wrap: anywhere; }
.mwia-row-num { white-space: nowrap; font-variant-numeric: tabular-nums; }
.mwia-row-l2 { font-size: 12px; line-height: 1.35; margin-top: 1px; }
.mwia-row-btns { display: flex; gap: 4px; flex: none; }
.mwia-oneoff-more summary { cursor: pointer; list-style: none; color: #aab3d9; }
.mwia-oneoff-more summary::-webkit-details-marker { display: none; }
.mwia-oneoff-more[open] summary { margin-bottom: 2px; }
.mwia-oneoff-more p { margin: 2px 0 0; text-indent: 0; color: #c9cfee; }
.mwia-oneoffs-tab section + section { margin-top: 10px; }
.mwia-oneoff-sum { margin: 2px 0 6px; }
.mwia-oneoff-done .mwia-row-name { opacity: .85; }
.mwia-row.mwia-alert-row { background: rgba(229,72,77,.08); }
.mwia-row.mwia-faded { opacity: .55; }
.mwia-num { text-align: right !important; white-space: nowrap; font-variant-numeric: tabular-nums; }
.mwia-sum td { font-weight: 700; }
.mwia-best td { background: #1f3326; }
.mwia-faded td { opacity: .55; }
.mwia-settings { display: flex; flex-wrap: wrap; gap: 8px 14px; margin: 8px 0; }
.mwia-settings label { display: flex; flex-direction: column; gap: 2px; font-size: 12px; color: #9aa3cf; }
.mwia-settings select, .mwia-settings input { background: #0f1222; color: #e8ebff; border: 1px solid #3c4677; border-radius: 5px; padding: 3px 6px; font: inherit; max-width: 260px; }
.mwia-focus-row { display: flex; align-items: center; gap: 6px; color: #aab2d8; }
.mwia-settings .mwia-focus-row input { width: 130px; padding: 0; border: none; background: none; accent-color: #f2c25b; }
.mwia-focus-text { color: #e8ebff; }
.mwia-settings input.mwia-invalid { border-color: #ff7b7b; }
.mwia-cart-btn { background: #1e3a33; color: #8fe0c0; border: 1px solid #2f6b5a; border-radius: 4px; padding: 0 6px; font: 11px/1.6 sans-serif; cursor: pointer; white-space: nowrap; }
.mwia-cart-btn:hover { background: #26493f; }
.mwia-notice { padding: 6px 10px; border-radius: 6px; margin-bottom: 8px; border: 1px solid #3c4677; background: #1d2440; }
.mwia-notice-ok { border-color: #2f6b5a; background: #17302a; }
.mwia-notice-warn { border-color: #7a6a2a; background: #2e2a17; }
.mwia-notice-bad { border-color: #a03a4c; background: #4a1f28; }
.mwia-notice-copy { display: block; margin-top: 4px; }
.mwia-notice-diag { margin-top: 6px; font: 11px/1.35 monospace; opacity: .8; overflow-wrap: anywhere; user-select: text; -webkit-user-select: text; }
.mwia-btn { background: #4c5bd4; color: #fff; border: none; border-radius: 6px; padding: 7px 14px; font: 600 13px sans-serif; cursor: pointer; margin: 4px 0 8px; }
.mwia-btn:disabled { opacity: .5; cursor: default; }
.mwia-link { background: none; border: none; color: #9aa3cf; cursor: pointer; font: inherit; padding: 2px 6px; }
.mwia-link:hover { color: #fff; }
.mwia-dim { color: #8189b0; }
.mwia-ok { color: #6fdc8c; }
.mwia-warn { color: #f2c25b; }
.mwia-bad { color: #ff7b7b; }
.mwia-enh { color: #7fd0ff; }
.mwia-tier { color: #f2a65b; font-weight: 700; }
.mwia-error { background: #4a1f28; border: 1px solid #a03a4c; padding: 8px 10px; border-radius: 6px; margin-bottom: 8px; }
.mwia-laby-guide { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 6px; margin: 8px 0; }
.mwia-laby-tile { background: #1a2036; border-left: 4px solid #3c4677; border-radius: 4px; padding: 6px 8px; font-size: 12px; }
.mwia-laby-tile-name { color: #e8ebff; font-weight: 600; }
.mwia-laby-tile-action { font-size: 13px; margin: 2px 0; }
.mwia-laby-ok { border-left-color: #6fdc8c; } .mwia-laby-ok .mwia-laby-tile-action { color: #6fdc8c; }
.mwia-laby-warn { border-left-color: #f2c25b; } .mwia-laby-warn .mwia-laby-tile-action { color: #f2c25b; }
.mwia-laby-bad { border-left-color: #ff7b7b; } .mwia-laby-bad .mwia-laby-tile-action { color: #ff7b7b; }
.mwia-reco { background: #1d2b45; border-left: 3px solid #7c8cff; padding: 8px 10px; border-radius: 4px; margin: 8px 0; }
.mwia-progress { margin: 6px 0 10px; }
.mwia-progress-label { display: flex; justify-content: space-between; font-size: 12px; color: #aab2d8; }
.mwia-bar { height: 6px; background: #262d4d; border-radius: 3px; overflow: hidden; }
.mwia-bar div { height: 100%; background: #7c8cff; transition: width .2s; }
.mwia-tips li { margin: 3px 0; }
.mwia-tip-bad::marker { content: "✖ "; color: #ff7b7b; }
.mwia-tip-warn::marker { content: "⚠ "; color: #f2c25b; }
.mwia-tip-info::marker { content: "ℹ "; color: #7fd0ff; }
.mwia-tip-ok::marker { content: "✔ "; color: #6fdc8c; }
.mwia-plan li { margin: 3px 0; }
.mwia-guide p, .mwia-guide li { max-width: 72ch; }
.mwia-train {
  position: fixed; right: 44px; bottom: 112px; z-index: 1500;
  width: min(330px, calc(100vw - 58px)); max-height: 55vh; overflow: auto;
  padding: 8px 10px; background: #171b2e; color: #dfe3f5; border: 1px solid #3c4677; border-radius: 10px;
  box-shadow: 0 8px 30px rgba(0,0,0,.55); font: 12px/1.45 sans-serif;
}
.mwia-train p { margin: 5px 0; }
.mwia-loop { bottom: auto; top: 70px; }
.mwia-launcher.mwia-loop-icon { bottom: 122px; }
.mwia-launcher.mwia-achain-icon { bottom: 172px; }
.mwia-launcher.mwia-cart-icon { bottom: 222px; }
.mwia-progress-ranges { display: flex; gap: 4px; margin-bottom: 8px; }
.mwia-progress-ranges .mwia-link { border: 1px solid #2c3459; border-radius: 6px; padding: 4px 10px; }
.mwia-progress-ranges .mwia-progress-on { border-color: #7c8cff; color: #fff; background: #232a48; }
.mwia-progress-heroes { display: flex; gap: 24px; flex-wrap: wrap; margin: 4px 0 10px; }
.mwia-progress-hero { font-size: 24px; font-weight: 600; color: #e8ebff; line-height: 1.2; }
.mwia-up { color: #56d364; }
.mwia-down { color: #f47067; }
.mwia-pchart-box { margin: 8px 0 14px; }
.mwia-pchart-title { font-weight: 600; color: #c9d0ff; margin-bottom: 4px; }
.mwia-pchart { position: relative; padding-left: 46px; user-select: none; -webkit-user-select: none; touch-action: pan-y; cursor: crosshair; }
.mwia-pchart-plot { position: relative; height: 150px; }
.mwia-pchart-plot svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.mwia-pchart-plot path { fill: none; stroke: #3e8ef7; stroke-width: 2px; stroke-linejoin: round; stroke-linecap: round; }
.mwia-pchart-grid { position: absolute; left: 0; right: 0; border-top: 1px solid rgba(255,255,255,.07); }
.mwia-pchart-grid span { position: absolute; right: calc(100% + 6px); transform: translateY(-50%); font-size: 10px; color: #8189b0; white-space: nowrap; }
.mwia-pchart-x { position: relative; height: 16px; margin-top: 4px; font-size: 10px; color: #8189b0; }
.mwia-pchart-x span { position: absolute; transform: translateX(-50%); white-space: nowrap; }
.mwia-pchart-x span:first-child { transform: none; }
.mwia-pchart-x span:last-child { transform: translateX(-100%); }
.mwia-pchart-cross { position: absolute; top: 0; bottom: 0; width: 0; border-left: 1px dashed rgba(255,255,255,.35); pointer-events: none; }
.mwia-pchart-dot { position: absolute; width: 8px; height: 8px; margin: -4px 0 0 -4px; border-radius: 50%; background: #3e8ef7; box-shadow: 0 0 0 2px #171b2e; pointer-events: none; }
.mwia-pchart-tip { position: absolute; top: -6px; transform: translate(-50%, -100%); padding: 3px 8px; border-radius: 6px; background: #0f1222; border: 1px solid #3c4677; font-size: 11px; white-space: nowrap; pointer-events: none; z-index: 2; }
.mwia-pchart-tip-in { top: 2px; transform: none; z-index: 2; line-height: 1.45; }
.mwia-pchart-tip-in > div { display: flex; align-items: center; gap: 5px; }
.mwia-pchart-plot path.mwia-pchart-ghost { stroke-width: 1px; opacity: .7; }
.mwia-pchart-plot path.mwia-pchart-ring { stroke: #171b2e; stroke-width: 5px; }
.mwia-pchart-tall .mwia-pchart-plot { height: 180px; }
.mwia-pchart-labels { padding-right: 84px; }
.mwia-pchart-end { position: absolute; left: calc(100% + 6px); transform: translateY(-50%); font-size: 11px; font-weight: 600; color: #e8ebff; white-space: nowrap; max-width: 80px; overflow: hidden; text-overflow: ellipsis; pointer-events: none; }
.mwia-pchart-zero { border-top-color: rgba(255,255,255,.2); }
.mwia-pchart-head { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; margin-bottom: 6px; }
.mwia-pchart-head .mwia-pchart-title { margin: 0; }
.mwia-pseg { display: inline-flex; gap: 4px; }
.mwia-pseg .mwia-link, .mwia-pgaps { border: 1px solid #2c3459; border-radius: 6px; padding: 2px 8px; font-size: 12px; }
.mwia-pseg .mwia-progress-on { border-color: #7c8cff; color: #fff; background: #232a48; }
.mwia-plegend { display: flex; flex-wrap: wrap; gap: 2px 14px; font-size: 12px; }
.mwia-plegend .mwia-link { display: inline-flex; align-items: center; gap: 5px; padding: 2px 0; color: #c9cfee; }
.mwia-plegend .mwia-poff { opacity: .45; text-decoration: line-through; }
.mwia-pswatch { width: 10px; height: 10px; border-radius: 3px; flex: none; }
.mwia-pkey { display: inline-block; width: 12px; height: 3px; border-radius: 2px; margin-right: 6px; vertical-align: middle; flex: none; }
.mwia-pskill { cursor: pointer; padding: 4px 2px; }
.mwia-pskill .mwia-row-name { font-weight: 400; color: #c9cfee; }
.mwia-pskill-on .mwia-row-name { font-weight: 600; color: #e8ebff; }
.mwia-pskill .mwia-pkey { opacity: .45; }
.mwia-pskill-on .mwia-pkey { opacity: 1; }
.mwia-pbar { display: inline-block; width: 56px; height: 4px; border-radius: 2px; background: #262d4d; overflow: hidden; vertical-align: middle; margin-right: 6px; }
.mwia-pbar i { display: block; height: 100%; background: #7c8cff; border-radius: 2px; }
.mwia-plevels-head { display: flex; justify-content: space-between; align-items: baseline; }
.mwia-plevel { display: flex; gap: 10px; padding: 3px 0; border-bottom: 1px solid #262d4d; font-size: 12px; }
.mwia-plevel > .mwia-dim { flex: 0 0 48px; }
.mwia-pchip { display: inline-block; border: 1px solid #2c3459; background: #1d2440; border-radius: 5px; padding: 0 5px; margin: 1px 4px 1px 0; }
.mwia-progress-table { border-collapse: collapse; margin: 2px 0 8px; }
.mwia-progress-table th, .mwia-progress-table td { padding: 3px 12px 3px 0; text-align: right; white-space: nowrap; }
.mwia-progress-table th:first-child, .mwia-progress-table td:first-child { text-align: left; }
.mwia-progress-table td[colspan] { text-align: left; white-space: normal; }
.mwia-progress-table th { color: #8189b0; font-weight: 400; font-size: 11px; }
.mwia-cart-list { list-style: none; padding: 0; margin: 4px 0; }
.mwia-cart-list li { display: flex; align-items: center; gap: 4px; padding: 2px 0; border-bottom: 1px solid rgba(255,255,255,.06); }
.mwia-cart-list li.mwia-cart-current { background: rgba(242,194,91,.09); }
.mwia-cart-list .mwia-link:disabled { opacity: .3; cursor: default; }
.mwia-cart-name { flex: 1; min-width: 0; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mwia-cart-qty { width: 64px; box-sizing: border-box; background: #0f1222; color: #e8ebff; border: 1px solid #3c4677; border-radius: 4px; padding: 2px 4px; font: inherit; }
.mwia-cart-cost { min-width: 54px; text-align: right; white-space: nowrap; }
.mwia-cart-bar {
  position: fixed; left: 50%; transform: translateX(-50%); bottom: calc(10px + env(safe-area-inset-bottom)); z-index: 1450;
  display: flex; gap: 4px; width: min(560px, calc(100vw - 16px)); box-sizing: border-box; padding: 4px;
  background: #171b2e; border: 1px solid #f2c25b; border-radius: 10px; box-shadow: 0 6px 24px rgba(0,0,0,.6); font: 12px/1.3 sans-serif;
}
.mwia-cart-bar button { background: #232a48; color: #e8ebff; border: 1px solid #3c4677; border-radius: 6px; padding: 7px 10px; font: inherit; cursor: pointer; touch-action: manipulation; }
.mwia-cart-bar .mwia-cart-bar-item { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; padding: 4px 8px; text-align: left; white-space: nowrap; }
.mwia-cart-bar-icon { flex: none; width: 28px; height: 28px; line-height: 28px; text-align: center; }
.mwia-cart-bar-text { flex: 1; min-width: 0; line-height: 1.3; }
.mwia-cart-bar-top { display: flex; gap: 5px; }
.mwia-cart-bar-top > span { flex: none; }
.mwia-cart-bar-top > .mwia-cart-bar-name { flex: 0 1 auto; }
.mwia-cart-bar-name, .mwia-cart-bar-qty { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.mwia-cart-max { display: inline-block; padding: 0 6px; border-radius: 8px; background: #1f7a4c; color: #fff; font-size: 11px; font-weight: 700; white-space: nowrap; }
.mwia-cart-max.mwia-cart-over { background: #8a5a12; }
.mwia-cart-note.mwia-cart-note-max { border-color: #ffb84d; color: #ffd9a0; }
.mwia-oneoff-check small { margin-left: 3px; }
.mwia-cart-bar-next { flex: none; display: flex; align-items: center; gap: 4px; color: #c9f5e0; font-weight: 700; }
.mwia-cart-bar-next .mwia-cart-bar-icon { width: 24px; height: 24px; line-height: 24px; }
.mwia-cart-bar.mwia-hidden { display: none; }
.mwia-cart-bar.mwia-cart-bar-flash { border-color: #3fb950; }
.mwia-cart-bar.mwia-cart-bar-flash .mwia-cart-bar-item { background: #17302a; border-color: #2f6b5a; }
.mwia-cart-target { outline: 2px solid #f2c25b !important; outline-offset: -2px; border-radius: 4px; }
.mwia-cart-note { margin: 4px 8px; padding: 4px 8px; border-radius: 6px; background: #2e2a17; color: #ffe2a0; font: 12px/1.35 sans-serif; }
.mwia-dots { grid-area: 1/1; justify-self: start; align-self: center; display: flex; flex-direction: column; gap: 2px; margin-left: 2px; pointer-events: none; z-index: 1; }
.mwia-dot { display: block; width: 7px; height: 7px; border-radius: 50%; box-shadow: 0 0 0 1px #0b0e1a; }
.mwia-dot-keep { background: #3fb950; }
.mwia-dot-alchemy { background: #b083f0; }
.mwia-dot-sell { background: #f0883e; }
.mwia-inv-sort { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; margin: 4px 0 6px; color: #cfd5ee; font: 12px/1.3 sans-serif; }
.mwia-inv-sort button { background: #232a48; color: #e8ebff; border: 1px solid #3c4677; border-radius: 6px; padding: 3px 9px; font: inherit; cursor: pointer; touch-action: manipulation; }
.mwia-inv-sort button.mwia-on { background: #2f3d74; border-color: #7d8fe0; color: #fff; }
.mwia-inv-sort .mwia-inv-total { color: #f2c25b; }
.mwia-inv-value { position: absolute; top: 2px; right: 2px; z-index: 1; padding: 0 2px; border-radius: 3px; background: rgba(11, 14, 26, 0.72); color: #f2c25b; font: 600 9px/1.15 sans-serif; -webkit-text-size-adjust: none; text-size-adjust: none; pointer-events: none; white-space: nowrap; }
.mwia-lvl { position: absolute; left: 2px; bottom: 2px; z-index: 1; padding: 0 2px; border-radius: 3px; background: rgba(11, 14, 26, 0.72); color: #8fd3ff; font: 600 9px/1.15 sans-serif; -webkit-text-size-adjust: none; text-size-adjust: none; pointer-events: none; }
.mwia-lvl.mwia-lvl-short { color: #f47067; }
.mwia-lvl-why { margin: 4px 6px 2px; font: 11px/1.35 sans-serif; color: #f47067; max-width: 240px; }
.mwia-mkt-filter { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; margin: 4px 0 6px; color: #cfd5ee; font: inherit; font-size: 13px; }
.mwia-mkt-filter .mwia-mkt-roles { display: flex; flex-wrap: wrap; gap: 4px; }
.mwia-mkt-filter button { background: #232a48; color: #e8ebff; border: 1px solid #3c4677; border-radius: 6px; padding: 3px 8px; font: inherit; cursor: pointer; touch-action: manipulation; }
.mwia-mkt-filter button.mwia-on { background: #2f3d74; border-color: #7d8fe0; color: #fff; }
.mwia-mkt-filter input { width: 3.2em; background: #1b2140; color: #e8ebff; border: 1px solid #3c4677; border-radius: 6px; padding: 3px 4px; font: inherit; font-size: 16px; -moz-appearance: textfield; }
.mwia-mkt-filter input::-webkit-inner-spin-button, .mwia-mkt-filter input::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
.mwia-mkt-filter .mwia-mkt-count { color: #f2c25b; }
.mwia-inv-cat { margin-left: 6px; color: #f2c25b; font-weight: 400; }
.mwia-eta { margin-left: 6px; color: #8fd3ff; font: 400 0.85em/1.2 sans-serif; white-space: nowrap; }
.mwia-queue-fix { position: relative; flex: 0 0 auto; align-self: center; height: 22px; padding: 0 7px; border: 1px solid #ff7a7a; border-radius: 11px; background: #5a1f2c; color: #fff; font: 700 12px/20px sans-serif; white-space: nowrap; cursor: pointer; -webkit-text-size-adjust: 100%; text-size-adjust: 100%; animation: mwia-tea-wrong 1.6s ease-in-out infinite; }
.mwia-queue-fix::after { content: ""; position: absolute; inset: -8px -6px -1px; }
.mwia-queue-fix i { position: absolute; top: -6px; right: -5px; min-width: 14px; height: 14px; border-radius: 7px; background: #ff4d4d; font: 700 10px/14px sans-serif; text-align: center; }
@media (max-width: 700px) { .mwia-queue-fix > span { display: none; } }
.mwia-gear-tea { margin-top: 4px; }
.mwia-gear-back { margin-top: 6px; }
.mwia-eta-row { display: block; contain: inline-size; margin-top: 1px; color: #8fd3ff; font: 400 11px/1.3 sans-serif; white-space: normal; }
.mwia-target { box-sizing: border-box; width: 100%; flex: 0 0 auto; align-self: stretch; grid-column: 1 / -1; display: flex; align-items: center; gap: 6px; margin: 4px 0; color: #8fd3ff; font: 400 12px/1.3 sans-serif; -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
.mwia-target label { white-space: nowrap; }
.mwia-target input { width: 3.6em; margin-left: 2px; padding: 1px 4px; border: 1px solid #3c4677; border-radius: 4px; background: #1d2440; color: #dde2ff; font: 400 16px/1.2 sans-serif; }
.mwia-target input::-webkit-inner-spin-button, .mwia-target input::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
.mwia-target input[type=number] { -moz-appearance: textfield; appearance: textfield; }
.mwia-target-fill { padding: 1px 6px; border: 1px solid #3c4677; border-radius: 4px; background: #2a3466; color: #dde2ff; font: 600 12px/1.3 sans-serif; cursor: pointer; }
.mwia-eta-total { margin: 4px 6px; color: #8fd3ff; font: 600 12px/1.3 sans-serif; }
.mwia-laby-live { margin: 1px 0 0; padding: 0 2px; font: 400 12px/1.3 sans-serif; color: #dfe6ff; border: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mwia-laby-live.mwia-laby-ok b { color: #7ee2b0; } .mwia-laby-live.mwia-laby-warn b { color: #ffd479; } .mwia-laby-live.mwia-laby-bad b { color: #ff8f8f; }
.mwia-laby-live .mwia-dim { opacity: 0.75; }
.mwia-dot-why { margin: 4px 6px 2px; font: 11px/1.35 sans-serif; color: #cfd5ee; max-width: 240px; }
.mwia-loop-count {
  position: absolute; bottom: -7px; left: 50%; transform: translateX(-50%);
  padding: 0 4px; border-radius: 6px; background: #171b2e; border: 1px solid #5b6bb0;
  font: 600 9px/1.4 sans-serif; color: #e8ebff; white-space: nowrap; pointer-events: none;
}
.mwia-train-head { display: flex; align-items: center; gap: 4px; }
.mwia-train-head b { flex: 1; }
.mwia-train-now { margin: 4px 0; padding: 4px 8px; border-radius: 6px; background: #1d2b45; border-left: 3px solid #f2c25b; font-weight: 600; }
.mwia-train-buttons { display: flex; gap: 6px; margin: 4px 0 6px; }
.mwia-train-buttons button:disabled { opacity: .5; cursor: default; }
.mwia-train-stops { margin: 4px 0; padding-left: 22px; }
.mwia-train-stops li { margin: 1px 0; }
.mwia-train-stops .mwia-num { color: #c9d0ff; }
.mwia-train-done { opacity: .5; text-decoration: line-through; }
.mwia-train-current { color: #ffe27a; font-weight: 600; }
.mwia-train-start {
  margin-left: 8px; padding: 5px 10px; border-radius: 6px; border: 1px solid #f2c25b;
  background: #43351f; color: #ffe2a0; font: 600 12px sans-serif; cursor: pointer; white-space: nowrap;
}
/* MWITools lays rows out as grids or flex rows; the cost line takes a whole row of its own.
   The planning-tab prefix outweighs MWITools' own rules for text in a row. */
.planning-step .mwia-plan-cost, .planning-stage .mwia-plan-costs {
  grid-column: 1 / -1; flex-basis: 100%; width: 100%; box-sizing: border-box; text-align: left;
  font: 400 12px/1.4 sans-serif; color: #aab3dc;
}
.planning-step .mwia-plan-cost { margin-top: 4px; }
.planning-stage .mwia-plan-costs { margin: 6px 0; padding: 6px 10px; border: 1px solid #3c4677; border-radius: 6px; background: #1d2440; color: #dde2ff; }
.planning-step .mwia-plan-cost-best, .planning-stage .mwia-plan-cost-best { color: #7ee2b0; font-weight: 600; }
.mwia-skill-list { display: flex; flex-direction: column; }
.mwia-skill-row { border-bottom: 1px solid #262d4d; }
.mwia-skill-row.mwia-best { background: #1f3326; }
.mwia-skill-row.mwia-faded > summary { opacity: .6; }
.mwia-skill-row > summary { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; padding: 6px 4px; cursor: pointer; list-style: none; }
.mwia-skill-row > summary::-webkit-details-marker { display: none; }
.mwia-skill-row > summary::before { content: "▸"; color: #5b6bb0; flex: none; }
.mwia-skill-row[open] > summary::before { content: "▾"; }
.mwia-skill-name { flex: 1; min-width: 0; }
.mwia-skill-name small, .mwia-skill-hint { display: block; color: #8189b0; font-size: 11px; }
.mwia-skill-hint { color: #7ee2b0; }
.mwia-skill-needtea { color: #f0b860; }
.mwia-skill-nums { display: flex; flex-direction: column; align-items: flex-end; white-space: nowrap; font-variant-numeric: tabular-nums; }
.mwia-skill-nums .mwia-dim { font-size: 11px; }
.mwia-skill-full { font-size: 11px; color: #8189b0; }
.mwia-export { margin: 4px 0; }
.mwia-export-btn { font: inherit; font-size: 12px; padding: 3px 8px; border-radius: 6px; border: 1px solid #4b5585; background: #1d2240; color: #dfe3ff; cursor: pointer; }
.mwia-skill-full.mwia-warn { color: #f2c25b; }
.mwia-skill-detail { padding: 2px 8px 8px 20px; font-size: 12px; color: #c3c9e8; overflow-wrap: anywhere; }
.mwia-skill-detail p { margin: 4px 0; }
.mwia-skill-buttons { display: flex; flex-wrap: wrap; gap: 6px; margin: 2px 0 6px; }
.mwia-skill-buttons .mwia-btn { margin: 0; }
.mwia-book-check { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; margin: 4px 0 8px; }
.mwia-book-check .mwia-btn { margin: 0; }
.mwia-btn-quiet { background: #2a3150; border: 1px solid #3c4677; }
.mwia-upgrade { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 6px 4px; border-bottom: 1px solid #262d4d; }
.mwia-quick { border: 1px solid #3a4478; border-radius: 6px; margin: 6px 0; padding: 0 8px; }
.mwia-quick > summary { padding: 7px 0; cursor: pointer; }
.mwia-quick-more { margin: 4px 0; font-size: 12px; }
.mwia-quick-more > summary { cursor: pointer; padding: 4px 0; }
.mwia-upgrade small { display: block; color: #8189b0; font-size: 11px; }
.mwia-skill-sec { border-top: 1px solid #232a48; }
.mwia-skill-sec > summary { padding: 5px 0; cursor: pointer; list-style: none; }
.mwia-skill-sec > summary::-webkit-details-marker { display: none; }
.mwia-skill-sec > summary::before { content: "▸ "; color: #5b6bb0; }
.mwia-skill-sec[open] > summary::before { content: "▾ "; }
.mwia-laby-sec > summary > .mwia-dim { font-weight: normal; }
.mwia-laby-sec-body { padding: 2px 0 8px 14px; }
.mwia-laby-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; flex-wrap: wrap; }
.mwia-laby-top > .mwia-laby-info { order: -1; flex: 1; }
.mwia-laby-info { margin: 2px 0 6px; font-size: 0.92em; }
.mwia-laby-info > summary { cursor: pointer; color: #8a96c8; list-style: none; }
.mwia-laby-info > summary::-webkit-details-marker { display: none; }
.mwia-laby-info[open] > summary { margin-bottom: 4px; }
.mwia-skill-sec > p { margin: 2px 0 6px 14px; }
.mwia-history { box-sizing: border-box; width: 100%; height: auto; flex: 0 0 auto; align-self: stretch; grid-column: 1 / -1; -webkit-text-size-adjust: 100%; text-size-adjust: 100%; margin: 6px 0; padding: 6px 10px; border: 1px solid #3c4677; border-radius: 6px; background: #1d2440; color: #dde2ff; font: 400 12px/1.4 sans-serif; text-align: left; }
.mwia-history-head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 8px; }
.mwia-history-head span, .mwia-history-note, .mwia-history-scale { color: #8189b0; font-size: 11px; }
.mwia-history-high { color: #ff9b7b; }
.mwia-history-low { color: #7ee2b0; }
/* Unfolded, the box takes the room the game gives its order book (which shrinks to nothing); kept at its full
   height, the game's own tab scrolls past the box instead. */
.mwia-history-open ~ [class*="MarketplacePanel_orderBook__"], .mwia-history-open ~ [class*="MarketplacePanel_itemSummary__"] { flex-shrink: 0; }
.mwia-history-chart { display: block; width: 100%; height: 64px; }
.mwia-history-volume { display: block; width: 100%; height: 18px; margin-top: 2px; }
.mwia-history-volume rect { fill: #6c78c9; opacity: 0.7; }
.mwia-history-vol-scale { justify-content: flex-start; }
i.mwia-history-vol { background: #6c78c9; height: 6px !important; }
.mwia-history-medians { margin: 2px 0 4px; min-height: 2.8em; font-variant-numeric: tabular-nums; color: #b7bee3; font-size: 11px; }
.mwia-history-chart polyline { fill: none; stroke-width: 1.5; vector-effect: non-scaling-stroke; }
polyline.mwia-history-ask { stroke: #f2a65b; }
polyline.mwia-history-bid { stroke: #7ee2b0; }
.mwia-history-scale { display: flex; justify-content: space-between; }
.mwia-history-cross { position: absolute; top: 0; width: 1px; background: #dde2ff; opacity: 0.7; pointer-events: none; }
.mwia-history-cross[hidden] { display: none; }
.mwia-history-plot { position: relative; touch-action: pan-y; cursor: crosshair; -webkit-user-select: none; user-select: none; display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 0 6px; }
.mwia-history-y { flex-direction: column; text-align: right; }
.mwia-history-ranges { display: flex; align-items: center; gap: 6px; margin-top: 2px; }
.mwia-history-ranges button { background: #2a3150; color: #dde2ff; border: 1px solid #3c4677; border-radius: 4px; padding: 2px 8px; font: 11px sans-serif; cursor: pointer; }
.mwia-history-ranges button.mwia-active { background: #4c5bd4; }
.mwia-history-export { flex-wrap: wrap; margin-top: 6px; }
.mwia-history-export span { order: 3; margin-left: 0 !important; flex-basis: 100%; }
.mwia-history-ranges span { margin-left: auto; color: #8189b0; font-size: 11px; }
.mwia-history-ranges i { display: inline-block; width: 10px; height: 2px; margin: 0 3px 3px 6px; vertical-align: middle; }
i.mwia-history-ask { background: #f2a65b; }
i.mwia-history-bid { background: #7ee2b0; }
.mwia-history-sum { margin: 2px 0; font-variant-numeric: tabular-nums; }
.mwia-history-sum span { white-space: nowrap; }
.mwia-history-more summary { cursor: pointer; color: #9aa3cf; font-size: 11px; margin-top: 2px; }
.mwia-history-more[open] summary { margin-bottom: 4px; }
.mwia-history-head .mwia-history-prelim { color: #ffd479; font-weight: 600; }
.mwia-guide-box, .mwia-loadout-box, .mwia-gear-box, .mwia-tool-box, .mwia-plan-box { box-sizing: border-box; width: 100%; height: auto; flex: 0 0 auto; align-self: stretch; grid-column: 1 / -1; -webkit-text-size-adjust: 100%; text-size-adjust: 100%; margin: 6px 0; padding: 6px 10px; border: 1px solid #3c4677; border-radius: 6px; background: #1d2440; color: #dde2ff; font: 400 12px/1.4 sans-serif; text-align: left; }
.mwia-guide-head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 8px; }
.mwia-guide-head span, .mwia-guide-list li span, .mwia-guide-status { color: #8189b0; font-size: 11px; }
.mwia-guide-line { justify-content: flex-start; align-items: center; }
.mwia-guide-line .mwia-guide-cart { margin: 0 0 0 auto; padding: 1px 8px; }
.mwia-guide-head span .mwia-guide-low { font-size: inherit; }
.mwia-guide-head span.mwia-guide-low { color: #ffd479; font-weight: 600; }
.mwia-guide-pick { max-width: 60%; margin-top: 4px; padding: 1px 4px; background: #2a3150; color: #dde2ff; border: 1px solid #3c4677; border-radius: 4px; font: 16px sans-serif; }
.mwia-guide-sub { margin-top: 4px; color: #9aa3cf; font-size: 11px; }
.mwia-guide-list { list-style: none; margin: 2px 0; padding: 0; }
.mwia-guide-list li { margin: 1px 0; }
.mwia-guide-keep { color: #7ee2b0; }
.mwia-guide-add { color: #ffd479; font-weight: 600; }
.mwia-guide-remove { color: #ff9b7b; }
.mwia-guide-list li span .mwia-guide-low, .mwia-guide-low { color: #ffd479; font-weight: 600; }
.mwia-guide-note { margin: 2px 0; }
.mwia-guide-cart { margin-top: 4px; background: #2a3150; color: #dde2ff; border: 1px solid #3c4677; border-radius: 4px; padding: 3px 10px; font: 12px sans-serif; cursor: pointer; }
.mwia-listprice { position: relative; margin: 6px 0; padding: 6px 8px; border: 1px solid #3c4677; border-radius: 6px; background: #1d2440; color: #dde2ff; font: 400 12px/1.4 sans-serif; text-align: left; }
.mwia-listprice-buttons { display: flex; flex-wrap: wrap; gap: 4px; justify-content: center; }
.mwia-listprice-buttons button { display: flex; flex-direction: column; align-items: center; flex: 1 1 0; min-width: 44px; max-width: 80px; padding: 3px 2px; white-space: nowrap; background: #2a3150; color: #dde2ff; border: 1px solid #3c4677; border-radius: 4px; font: 600 12px sans-serif; cursor: pointer; }
.mwia-listprice-buttons button small { font-weight: 400; font-size: 11px; color: #9aa3cf; }
.mwia-listprice-buttons button.mwia-off { opacity: .5; cursor: help; }
.mwia-jobline { margin-top: 6px; padding: 4px 8px; border: 1px solid #3c4677; border-radius: 6px; background: #1d2440; color: #dde2ff; font: 400 13px/1.45 sans-serif; text-align: left; }
.mwia-jobline summary { cursor: pointer; }
.mwia-jobline p { margin: 4px 0; font-size: 12px; }
.mwia-jobline .mwia-ok { color: #6fdc8c; }
.mwia-jobline .mwia-bad { color: #ff7b7b; }
.mwia-jobline .mwia-dim { color: #9aa3cf; }
.mwia-listprice-limit { display: flex; flex-direction: column; align-items: center; width: 100%; margin-bottom: 4px; padding: 4px; background: #1e3a33; color: #8fe0c0; border: 1px solid #2f6b5a; border-radius: 4px; font: 600 12px sans-serif; cursor: pointer; }
.mwia-listprice-limit small { font-weight: 400; font-size: 11px; color: #9fcfbd; }
.mwia-listprice-limit.mwia-off { opacity: .5; cursor: help; }
.mwia-listprice-info { margin-top: 4px; color: #9aa3cf; font-size: 11px; text-align: center; }
.mwia-listprice-info:not(:last-child) { padding: 0 22px; }
.mwia-listprice-why { position: absolute; right: 0; bottom: 0; padding: 6px 9px; color: #8fd3ff; font-size: 15px; line-height: 1; cursor: pointer; }
.mwia-listprice-buttons button small.mwia-slow { color: #e8b86a; }
.mwia-listprice-note { margin-bottom: 5px; padding: 4px 6px; border-radius: 4px; background: #24324f; color: #cfe0ff; font-size: 12px; text-align: center; }
.mwia-listprice-note.mwia-warn { background: #4a3520; color: #ffd9a0; }
.mwia-quicksell { margin-top: 2px; }
.mwia-guide-hours { display: flex; flex-wrap: wrap; gap: 4px; margin: 2px 0 4px; }
.mwia-guide-hour { min-width: 32px; padding: 4px 6px; background: #2a3150; color: #dde2ff; border: 1px solid #3c4677; border-radius: 4px; font: 600 12px sans-serif; cursor: pointer; }
.mwia-guide-hour.mwia-guide-picked { background: #4a5bb8; border-color: #8a98e8; }
.mwia-guide-dim { color: #8189b0; font-size: 11px; }
.mwia-tool-box { margin: 10px 0; }
.mwia-tool-box > summary { cursor: pointer; list-style: none; display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.mwia-tool-box > summary::-webkit-details-marker { display: none; }
.mwia-tool-box > summary b::before { content: "▸ "; color: #8189b0; }
.mwia-tool-box[open] > summary b::before { content: "▾ "; }
.mwia-tool-hide { padding: 0 4px; margin-left: 4px; }
.mwia-task-box { box-sizing: border-box; width: auto; flex: 0 0 auto; margin: 0 8px 8px; padding: 3px 8px; border: 1px solid #3c4677; border-radius: 6px; background: #1d2440; color: #dde2ff; font: 400 12px/1.45 sans-serif; text-align: left; -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
.mwia-task-box summary { cursor: pointer; }
.mwia-task-box details[open] summary { margin-bottom: 2px; }
.mwia-task-box .mwia-guide-cart { margin: 2px 0; }
.mwia-task-row { display: flex; align-items: flex-start; gap: 6px; }
.mwia-task-row details { flex: 1 1 auto; min-width: 0; }
.mwia-task-box .mwia-task-cart { flex: 0 0 auto; margin: 0; padding: 1px 8px; }
.mwia-task-bar { margin: 6px 4px 0; color: #dde2ff; font: 400 12px/1.4 sans-serif; text-align: left; }
.mwia-task-bar input { vertical-align: middle; margin: 0 4px 0 0; }
.mwia-task-bar .mwia-dim { color: #8189b0; }
.mwia-task-list { margin: 2px 0 4px; padding-left: 16px; }
.mwia-task-list li { margin: 1px 0; }
.mwia-task-box .mwia-dim { color: #8189b0; }
.mwia-task-box .mwia-guide-cart[disabled] { opacity: 0.6; cursor: default; }
.mwia-plan-box { margin: 8px 0; }
.mwia-plan-table { margin: 4px 0 2px; font-variant-numeric: tabular-nums; }
.mwia-plan-grid { display: grid; grid-template-columns: 2.6em 3.6em 1fr 1fr 1fr; gap: 0 6px; align-items: baseline; padding: 3px 2px; }
.mwia-plan-grid span:nth-child(n+3) { text-align: right; white-space: nowrap; }
.mwia-plan-header { color: #8189b0; font-size: 11px; border-bottom: 1px solid #3c4677; }
.mwia-plan-row { border-bottom: 1px solid #2a3150; }
.mwia-plan-row > summary { cursor: pointer; list-style: none; }
.mwia-plan-row > summary::-webkit-details-marker { display: none; }
.mwia-plan-row[open] { background: #232b4d; padding-bottom: 4px; }
.mwia-plan-row[open] > :not(summary) { margin-left: 6px; margin-right: 6px; }
.mwia-plan-dear > summary { color: #8189b0; }
.mwia-plan-avg > summary span:nth-child(3) { font-style: italic; }
.mwia-plan-reach > summary { color: #7ee2b0; }
.mwia-plan-more > summary { cursor: pointer; color: #9aa3cf; font-size: 11px; padding: 3px 2px; }
.mwia-plan-buttons { display: flex; flex-wrap: wrap; gap: 4px; }
.mwia-plan-buttons .mwia-guide-cart { margin-top: 2px; }
.mwia-plan-box .mwia-ok { color: #7ee2b0; }
.mwia-plan-busy { color: #ffd479; }
.mwia-tool-list { list-style: none; margin: 4px 0; padding: 0; }
.mwia-tool-list li { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 3px 0; border-top: 1px solid #2a3150; }
.mwia-tool-list li .mwia-guide-cart { margin-top: 0; flex: 0 0 auto; }
[data-mwia-tea="wrong"] { outline: 3px solid #ff4d4d !important; outline-offset: -3px; border-radius: 4px; animation: mwia-tea-wrong 1.2s ease-in-out infinite; }
[data-mwia-slot="wrong"] { outline: 3px solid #ff4d4d !important; outline-offset: -3px; border-radius: 4px; animation: mwia-tea-wrong 1.2s ease-in-out infinite; }
.mwia-cp-next { margin: 6px 0 10px; }
.mwia-cp-next h4 { margin: 10px 0 4px; font-size: 13px; }
.mwia-cp-head-ok { color: #3ddc84; }
.mwia-cp-head-no { color: #ff7a7a; }
.mwia-cp-list { list-style: none; margin: 0 0 6px; padding: 0; }
.mwia-cp-list li { margin: 2px 0; padding: 3px 6px; border-left: 4px solid transparent; border-radius: 3px; }
.mwia-cp-green { border-left-color: #3ddc84 !important; background: rgba(61, 220, 132, 0.10); }
.mwia-cp-red { border-left-color: #ff4d4d !important; background: rgba(255, 77, 77, 0.14); }
.mwia-cp-ok { color: #3ddc84; font-weight: 700; }
.mwia-cp-no { color: #ff4d4d; font-weight: 700; }
.mwia-pf-box { margin: 6px 0 8px; padding: 8px 10px; border: 1px solid #4a5a9a; border-radius: 6px; background: rgba(40, 50, 100, 0.55); color: #e8ecff; font-size: 13px; line-height: 1.35; }
.mwia-pf-head { display: flex; justify-content: space-between; margin-bottom: 4px; }
.mwia-pf-head span { color: #9aa6d8; font-size: 11px; }
.mwia-pf-line { margin-bottom: 4px; }
.mwia-pf-label { margin: 6px 0 4px; color: #c9d4ff; }
.mwia-pf-dim { margin-top: 6px; color: #9aa6d8; font-size: 12px; }
.mwia-pf-warn { color: #ffb366; }
.mwia-pf-chips { display: flex; flex-wrap: wrap; gap: 4px; }
.mwia-pf-chip { display: inline-flex; align-items: center; gap: 4px; padding: 3px 7px; border: 1px solid #5b6aa8; border-radius: 4px; background: #2a3366; color: #e8ecff; font-size: 12px; cursor: pointer; }
.mwia-pf-chip small { color: #9aa6d8; }
.mwia-pf-chip.mwia-pf-room { border-color: #3ddc84; }
.mwia-pf-chip.mwia-pf-noroom { opacity: 0.6; }
.mwia-pf-chip.mwia-pf-here { box-shadow: 0 0 0 2px #7f9bff; }
.mwia-pf-ok { color: #3ddc84; font-weight: 700; }
.mwia-pf-none { color: #9aa6d8; }
.mwia-pf-all { margin-top: 6px; }
.mwia-pf-all summary { cursor: pointer; color: #c9d4ff; }
.mwia-pf-row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin: 4px 0; }
.mwia-pf-zone { min-width: 9em; }
.mwia-pf-zone small { color: #9aa6d8; }
[data-mwia-party="fit"] { outline: 2px solid #3ddc84 !important; outline-offset: -2px; }
[data-mwia-party="nofit"] { opacity: 0.45; }
[data-mwia-slot-fit] { outline: 2px solid #3ddc84 !important; outline-offset: -2px; border-radius: 4px; }
.mwia-pf-tag { margin: 2px 4px; font-size: 12px; font-weight: 700; color: #3ddc84; }
[data-mwia-party="nofit"] .mwia-pf-tag { color: #9aa6d8; font-weight: 400; }
.mwia-pf-better { color: #3ddc84 !important; font-weight: 700; }
.mwia-pf-dimtext { color: #9aa6d8; font-weight: 400; }
.mwia-pf-fights { margin-top: 6px; }
.mwia-pf-fights summary { cursor: pointer; color: #c9d4ff; }
.mwia-pf-table { width: 100%; border-collapse: collapse; margin-top: 4px; font-size: 12px; }
.mwia-pf-table th, .mwia-pf-table td { padding: 2px 4px; text-align: left; border-bottom: 1px solid rgba(127, 155, 255, 0.2); }
.mwia-cp-gain { display: inline-block; min-width: 3.2em; padding: 0 4px; margin-right: 2px; border-radius: 3px; background: rgba(127, 155, 255, 0.22); color: #c9d4ff; font-size: 0.85em; font-weight: 700; text-align: center; font-variant-numeric: tabular-nums; }
[data-mwia-slot="right"] { outline: 3px solid #3ddc84 !important; outline-offset: -3px; border-radius: 4px; }
[data-mwia-slot="moved"] { outline: 3px solid #ffb84d !important; outline-offset: -3px; border-radius: 4px; }
[data-mwia-slot="buy"] { outline: 3px solid #ffe14d !important; outline-offset: -3px; border-radius: 4px; }
[data-mwia-slot="advised"] { outline: 3px solid #3ddc84 !important; outline-offset: -3px; border-radius: 4px; animation: mwia-tea-right 1.2s ease-in-out infinite; }
.mwia-loadout-box .mwia-guide-cart[disabled] { opacity: 0.6; cursor: default; }
.mwia-gear-box li { display: block; }
.mwia-gear-box li.mwia-gear-buy { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.mwia-gear-box li .mwia-guide-cart { flex: 0 0 auto; margin: 2px 0; padding: 3px 10px; }
.mwia-guide-cart.mwia-gear-teas { display: block; margin: 2px 0 4px; }
.mwia-guide-cart.mwia-gear-open { display: block; margin: 4px 0 0; border-color: #ff7a7a; }
.mwia-guide-cart.mwia-gear-default { border-color: #ffe14d; }
.mwia-loadout-purpose { align-items: center; margin-bottom: 6px; }
.mwia-loadout-purpose .mwia-guide-cart { margin-top: 0; }
.mwia-loadout-box .mwia-guide-cart.mwia-purpose-on { background: #3a5bd9; border-color: #7f9bff; color: #fff; font-weight: bold; }
[data-mwia-tea="right"] { outline: 3px solid #3ddc84 !important; outline-offset: -3px; border-radius: 4px; animation: mwia-tea-right 1.2s ease-in-out infinite; }
@keyframes mwia-tea-wrong { 0%, 100% { box-shadow: 0 0 4px 1px rgba(255, 77, 77, 0.5); } 50% { box-shadow: 0 0 12px 4px rgba(255, 77, 77, 0.95); } }
@keyframes mwia-tea-right { 0%, 100% { box-shadow: 0 0 4px 1px rgba(61, 220, 132, 0.5); } 50% { box-shadow: 0 0 12px 4px rgba(61, 220, 132, 0.95); } }
.mwia-trig-bar { margin: 0 0 6px; padding: 4px 6px; border: 1px solid #3c4677; border-radius: 6px; background: #1d2440; color: #dde2ff; font: 400 12px/1.4 sans-serif; }
.mwia-trig-line { margin-bottom: 3px; }
.mwia-trig-bar button { padding: 3px 8px; border: 0; border-radius: 4px; background: #4f5bd5; color: #fff; font: 600 12px/1.4 sans-serif; cursor: pointer; }
.mwia-laby-note { margin: 4px 0 6px; padding: 5px 8px; border: 1px solid #3c4677; border-radius: 6px; background: #1d2440; color: #dde2ff; font: 400 12px/1.4 sans-serif; text-align: left; }
[class*="LabyrinthPanel_roomCell"] { position: relative; }
.mwia-laby-cellmark { position: absolute; inset: 0; box-sizing: border-box; border: 3px solid currentColor; border-radius: 3px; pointer-events: none; }
.mwia-laby-cellmark span { position: absolute; top: 50%; right: 0; transform: translateY(-50%); padding: 0 1px; border-radius: 2px 0 0 2px; background: rgba(16, 20, 40, 0.8); font: 700 7px/1.1 sans-serif; }
.mwia-laby-cellmark.mwia-laby-ok { color: #7ee2b0; }
.mwia-laby-cellmark.mwia-laby-warn { color: #ffd479; }
.mwia-laby-cellmark.mwia-laby-bad { color: #ff8f8f; }
.mwia-laby-mark { margin-top: 3px; font: 400 11px/1.3 sans-serif; text-align: left; white-space: normal; }
.mwia-laby-mark.mwia-laby-ok { color: #7ee2b0; }
.mwia-laby-mark.mwia-laby-warn { color: #ffd479; }
.mwia-laby-mark.mwia-laby-bad { color: #ff8f8f; }
.mwia-laby-mark.mwia-laby-pick:not(.mwia-laby-bad) { font-weight: 700; color: #ffd479; }
.mwia-laby-skipbar { margin: 0 0 6px; padding: 5px 8px; border: 1px solid #3c4677; border-radius: 6px; background: #1d2440; color: #dde2ff; font: 400 12px/1.4 sans-serif; text-align: left; }
.mwia-laby-skipbar:empty { display: none; }
.mwia-laby-skipbar .mwia-btn { margin: 4px 4px 0 0; padding: 4px 10px; font-size: 12px; }
.mwia-laby-skip { margin-top: 2px; font: 700 11px/1.3 sans-serif; text-align: right; white-space: nowrap; }
.mwia-laby-skip.mwia-laby-ok { color: #7ee2b0; }
.mwia-laby-skip.mwia-laby-pick { color: #ffd479; }
.mwia-tea-note { margin: 6px 4px 2px; padding: 5px 8px; border: 1px solid #3c4677; border-radius: 6px; background: #1d2440; color: #dde2ff; font: 400 12px/1.4 sans-serif; text-align: left; }
.mwia-tea-note { position: relative; }
.mwia-tea-note:has(.mwia-tea-buttons) { contain: inline-size; min-width: 170px; }
.mwia-tea-buttons { display: flex; flex-wrap: wrap; gap: 4px; }
.mwia-tea-more { width: max-content; position: absolute; left: 0; bottom: calc(100% + 4px); z-index: 2; padding: 6px 8px; border: 1px solid #5b6bb0; border-radius: 6px; background: #0f1222; box-shadow: 0 4px 16px rgba(0,0,0,.6); }
.mwia-tea-more .mwia-tea-buttons { flex-wrap: nowrap; }
.mwia-tea-more .mwia-guide-cart { padding: 6px 7px; white-space: nowrap; }
.mwia-tea-more .mwia-guide-cart[disabled] { opacity: 0.6; cursor: default; }
.mwia-train-target { outline: 3px solid #ffd257 !important; outline-offset: 2px; border-radius: 4px; }
.mwia-narrow-only { display: none; }
.mwia-tip-pop {
  position: fixed; z-index: 2000; max-width: min(300px, calc(100vw - 16px)); padding: 6px 9px; border-radius: 6px;
  background: #0f1222; color: #e8ebff; border: 1px solid #5b6bb0; box-shadow: 0 4px 16px rgba(0,0,0,.6); font: 12px/1.4 sans-serif;
}

/* Touch screens: bigger targets, and 16px inputs so iOS doesn't zoom in on focus. */
@media (hover: none), (pointer: coarse) {
  .mwia-panel button, .mwia-train button, .mwia-train-start { touch-action: manipulation; }
  .mwia-launcher { width: 44px; height: 44px; font-size: 22px; }
  .mwia-tab { padding: 10px 0; }
  .mwia-link { padding: 6px 10px; }
  .mwia-btn { padding: 10px 16px; }
  .mwia-cart-btn { font-size: 13px; padding: 4px 10px; min-height: 32px; }
  .mwia-cart-qty { font-size: 16px; width: 72px; }
  .mwia-cart-bar { font-size: 13px; }
  .mwia-cart-bar button { padding: 9px 12px; }
  .mwia-cart-bar .mwia-cart-bar-item { padding: 4px 8px; }
  .mwia-settings select, .mwia-settings input[type="text"] { font-size: 16px; padding: 6px 8px; }
  .mwia-settings input[type="checkbox"] { width: 22px; height: 22px; }
  .mwia-panel th[title], .mwia-panel span[title], .mwia-panel label[title] { text-decoration: underline dotted #5b6bb0; }
}

@media ${NARROW} {
  .mwia-panel {
    top: 0; right: 0; bottom: 0; left: 0; width: auto; max-height: none; z-index: 1400;
    border: none; border-radius: 0; box-sizing: border-box;
    padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
  }
  .mwia-header .mwia-link { font-size: 20px; }
  /* The tabs at the bottom, in reach of a thumb. */
  .mwia-header { order: 1; }
  .mwia-body { order: 2; }
  .mwia-tabs { order: 3; flex-wrap: nowrap; overflow: hidden; padding: 0 2px 2px; border-bottom: none; border-top: 1px solid #2c3459; }
  .mwia-tab { white-space: nowrap; padding: 10px 0 8px; font-size: 19px; border-bottom: none; border-top: 2px solid transparent; }
  .mwia-tab.mwia-active { border-top-color: #7c8cff; }
  .mwia-body { flex: 1; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; padding: 10px 12px 24px; }
  .mwia-settings label { flex: 1 1 140px; }
  .mwia-settings select, .mwia-settings input[type="text"] { max-width: none; width: 100%; box-sizing: border-box; }

  /* Wide tables become one card per row. */
  .mwia-wide, .mwia-wide tbody { display: block; }
  .mwia-wide thead { display: none; }
  .mwia-wide tr { display: grid; grid-template-columns: 1fr 1fr; gap: 3px 14px; padding: 8px 4px; border-bottom: 1px solid #2c3459; }
  .mwia-wide td { display: flex; justify-content: space-between; gap: 8px; padding: 0; border: none; text-align: left !important; }
  .mwia-wide td::before { content: attr(data-label); color: #8189b0; white-space: nowrap; }
  .mwia-wide td[data-label=""]::before, .mwia-wide td.mwia-card-title::before { content: none; }
  .mwia-wide td[data-label=""] { grid-column: 1 / -1; justify-content: flex-start; }
  .mwia-wide td[data-label=""]:empty { display: none; }
  .mwia-wide td.mwia-card-title { display: block; grid-column: 1 / -1; order: -1; font-size: 13px; font-weight: 600; color: #e8ebff; }
  .mwia-best { background: #1f3326; }
  .mwia-faded { opacity: .55; }
  .mwia-faded td { opacity: 1; }

  .mwia-train {
    top: calc(8px + env(safe-area-inset-top)); right: 8px; bottom: auto; left: 8px;
    width: auto; max-height: 45vh; font-size: 13px;
  }
  .mwia-train-buttons button { flex: 1; }
  .mwia-train-slim { display: flex; align-items: center; gap: 5px; }
  .mwia-train-slim .mwia-cart-btn { flex: none; margin: 0; min-height: 36px; }
  .mwia-train-slim button:disabled { opacity: .5; }
  .mwia-train-line { flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; min-height: 36px; padding: 0; border: none; background: none; color: inherit; font: 600 13px/1.25 sans-serif; text-align: left; }
  .mwia-train-line span { overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
  .mwia-train:has(.mwia-train-slim) { padding: 4px 8px; }
  /* The game's windows beside the train, not under it (train-ui.js makeRoom): the frame gives up the train's strip. */
  .mwia-train-room-top [class*="Modal_modalContainer"] { box-sizing: border-box; padding-top: var(--mwia-train-room, 0px); }
  .mwia-train-room-low [class*="Modal_modalContainer"] { box-sizing: border-box; padding-bottom: var(--mwia-train-room, 0px); }
  .mwia-train.mwia-train-low { top: auto; bottom: calc(8px + env(safe-area-inset-bottom)); }
  .mwia-narrow-only { display: inline-block; }
}
/* 🔨 Make */
.mwia-make-tip { margin-top: 4px; padding-top: 3px; border-top: 1px solid currentColor; font-size: 12px; font-weight: 400; line-height: 1.35; color: inherit; width: 0; min-width: 100%; box-sizing: border-box; overflow-wrap: anywhere; } /* width 0 + min-width 100%: never widens the tooltip the game has placed, wraps within it */
.mwia-food-tip { margin-top: 4px; padding-top: 3px; border-top: 1px solid currentColor; font-size: 12px; font-weight: 400; line-height: 1.35; color: inherit; width: 0; min-width: 100%; box-sizing: border-box; overflow-wrap: anywhere; } /* as .mwia-make-tip: never widens the game's tooltip */
.mwia-food-tip + .mwia-make-tip { border-top: 0; margin-top: 2px; padding-top: 0; }
.mwia-spell-tip { margin-top: 4px; padding-top: 3px; border-top: 1px solid currentColor; font-weight: 400; line-height: 1.35; color: inherit; width: 0; min-width: 100%; box-sizing: border-box; overflow-wrap: anywhere; } /* as .mwia-make-tip: never widens the game's tooltip */
.mwia-spell-tip small { display: block; font-size: 85%; opacity: 0.75; }
.mwia-make-yes { display: inline-block; padding: 0 6px; border-radius: 8px; background: #1f7a4c; color: #fff; font-weight: 700; white-space: nowrap; }
.mwia-make-locked { display: inline-block; padding: 0 6px; border-radius: 8px; background: #8a5a12; color: #fff; font-weight: 700; white-space: nowrap; }
.mwia-make-action { display: flex; align-items: center; gap: 8px; margin: 6px 0; padding: 6px 8px; border-radius: 8px; background: #1d2440; border: 1px solid #3c4677; color: #e6e9f5; font: 13px/1.35 sans-serif; }
.mwia-make-action > span { flex: 1; }
.mwia-make-plan { flex: none; background: #4c5bd4; color: #fff; border: none; border-radius: 6px; padding: 6px 10px; font: 600 13px sans-serif; cursor: pointer; }
.mwia-make-menu small { display: block; font-size: 10px; opacity: .8; font-weight: 400; }
.mwia-make-menu.mwia-make-worth { box-shadow: 0 0 0 2px #7ee2b0, 0 0 10px #7ee2b088; }
.mwia-make-time { display: block; margin: 4px 0; }
.mwia-make .mwia-make-time input { width: 80px; }
.mwia-make-search { width: 100%; box-sizing: border-box; margin: 6px 0 2px; padding: 6px 8px; border-radius: 6px; border: 1px solid #3c4677; background: #151a2e; color: #e6e9f5; font-size: 14px; }
.mwia-make-results { display: flex; flex-direction: column; gap: 2px; margin-bottom: 6px; }
.mwia-make-hit { text-align: left; background: #1d2440; color: #e6e9f5; border: 1px solid #2f3760; border-radius: 5px; padding: 5px 8px; cursor: pointer; font: 13px sans-serif; }
.mwia-make-hit.mwia-make-worth { border-color: #7ee2b0; }
.mwia-make-targets { margin: 6px 0; }
.mwia-make-target { margin: 4px 0; }
.mwia-make-extra { font-size: 12px; color: #aab2d5; cursor: pointer; }
.mwia-make-extra input { vertical-align: middle; margin: 0 4px 0 0; }
.mwia-make .mwia-make-target input { width: 64px; box-sizing: border-box; }
.mwia-make .mwia-make-target input.mwia-make-level { width: 44px; }
.mwia-make-routes { display: flex; flex-direction: column; gap: 3px; margin: 4px 0; }
.mwia-make-route { text-align: left; background: #1d2440; color: #e6e9f5; border: 1px solid #2f3760; border-radius: 5px; padding: 4px 8px; cursor: pointer; font: 12px sans-serif; }
.mwia-make-route.mwia-make-cheapest { border-color: #7ee2b0; }
.mwia-make-route.mwia-make-chosen { background: #1f4a3a; border-color: #7ee2b0; color: #c9f5e0; }
.mwia-make-tree { margin: 6px 0; border-top: 1px solid #2f3760; padding-top: 4px; }
.mwia-make-row { margin: 3px 0; padding: 2px 4px; border-left: 3px solid transparent; border-radius: 3px; }
.mwia-make-row.mwia-make-done { border-left-color: #3ddc84; background: rgba(61, 220, 132, 0.09); }
.mwia-make-done > .mwia-make-detail { display: none; }
.mwia-make-have { display: inline-block; padding: 0 6px; border-radius: 8px; background: #1f7a4c; color: #fff; font-size: 12px; font-weight: 700; white-space: nowrap; }
.mwia-make-part { display: inline-block; padding: 0 6px; border-radius: 8px; background: #4a3a18; color: #ffd479; font-size: 12px; white-space: nowrap; }
.mwia-item-icon { width: 22px; height: 22px; margin-right: 3px; vertical-align: -6px; }
.mwia-make-detail { font-size: 11px; margin-left: 52px; }
.mwia-make-todo { white-space: nowrap; color: #c9d0ff; }
.mwia-make-todo.mwia-make-rest { display: block; white-space: normal; }
.mwia-make-choice { display: inline-block; min-width: 44px; text-align: center; padding: 1px 6px; border-radius: 10px; border: 1px solid #3c4677; background: #262d4d; color: #cfd5ee; font: 11px sans-serif; cursor: pointer; }
.mwia-make-choice.mwia-make-made { background: #1f4a3a; border-color: #7ee2b0; color: #c9f5e0; }
.mwia-make-choice.mwia-make-own { font-weight: 700; }
.mwia-make-sum { margin: 8px 0 4px; }
.mwia-make-buttons { display: flex; gap: 6px; flex-wrap: wrap; }
.mwia-make-buttons button:disabled { opacity: .5; cursor: default; }
/* 🧮 Tiers: a matrix of tiers × +levels; the first column stays while the rest scrolls on a phone. */
.mwia-tiers-search { width: 100%; box-sizing: border-box; margin: 2px 0; padding: 6px 8px; border-radius: 6px; border: 1px solid #3c4677; background: #151a2e; color: #e6e9f5; font-size: 16px; }
.mwia-tiers-results { display: flex; flex-direction: column; gap: 2px; margin-bottom: 4px; }
.mwia-tiers-hit { text-align: left; background: #1d2440; color: #e6e9f5; border: 1px solid #2f3760; border-radius: 5px; padding: 5px 8px; cursor: pointer; font: 13px sans-serif; }
.mwia-tiers-mine, .mwia-tiers-stats { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; margin: 4px 0; }
.mwia-tiers-chip { background: #1d2440; color: #cfd5ee; border: 1px solid #2f3760; border-radius: 10px; padding: 2px 8px; cursor: pointer; font: 12px sans-serif; }
.mwia-tiers-chip.mwia-tiers-on { background: #2e3a78; border-color: #7c8cff; color: #fff; }
.mwia-tiers h3 { margin: 8px 0 4px; }
.mwia-tiers-scroll { overflow-x: auto; -webkit-overflow-scrolling: touch; margin: 4px 0; }
.mwia-tiers-grid { border-collapse: separate; border-spacing: 2px; font-variant-numeric: tabular-nums; }
.mwia-tiers-grid th { color: #9aa3cf; font-weight: 600; font-size: 11px; padding: 0 3px; text-align: center; white-space: nowrap; }
.mwia-tiers-grid tr > th:first-child { position: sticky; left: 0; z-index: 1; background: #171b2e; text-align: left; padding-right: 4px; }
.mwia-tiers-grid th small { margin-left: 2px; }
.mwia-tiers-grid td { padding: 0; }
.mwia-tiers-locked > th:first-child { opacity: .6; }
.mwia-tiers-cell { display: flex; flex-direction: column; align-items: center; justify-content: center; min-width: 46px; width: 100%; padding: 3px 2px; border-radius: 5px; border: 1px solid transparent; cursor: pointer; font: 12px/1.2 sans-serif; color: #e6e9f5; }
.mwia-tiers-cell small { font-size: 10px; color: #aab2d5; }
.mwia-tiers-cell.mwia-tiers-made b { font-style: italic; font-weight: 500; }
.mwia-tiers-front { background: #1f4a3a; }
.mwia-tiers-near { background: #2a3150; }
.mwia-tiers-far { background: #3d2230; }
.mwia-tiers-none { background: #1a1f36; color: #5f678c; }
.mwia-tiers-cell.mwia-tiers-eq { border-color: #f2c25b; }
.mwia-tiers-cell.mwia-tiers-pick { border-color: #fff; box-shadow: 0 0 0 1px #fff; }
.mwia-tiers-yours small { color: #fff; }
.mwia-tiers-answer { margin: 6px 0; line-height: 1.45; }
.mwia-tiers-more summary { cursor: pointer; list-style: none; }
.mwia-tiers-more summary::-webkit-details-marker { display: none; }
.mwia-tiers-more > div { font-size: 12px; margin-left: 8px; }
.mwia-tiers-key { font-size: 11px; }
.mwia-tiers-swatch { display: inline-block; width: 10px; height: 10px; border-radius: 3px; vertical-align: -1px; }
.mwia-tiers-locked .mwia-tiers-cell { opacity: .7; }
`;
