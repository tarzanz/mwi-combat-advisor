// 📊 Progress tab at phone size (390×844, tabs at the bottom): progress-browser-test.mjs with MOBILE=1,
// so CI checks and screenshots the phone layout too.
// Usage: node test/progress-mobile-browser-test.mjs <screenshot-dir>
process.env.MOBILE = "1";
await import("./progress-browser-test.mjs");
