// For browser tests whose pages read what the advisor's 🛒 buttons put in the
// cart: window.cart lists the advisor's own cart (cart-ui.js, kept in
// localStorage) as [{ itemHrid, enhancementLevel, quantity }] in cart order,
// and window.cart = [] empties it the way you would (🛒 → Empty the cart, twice).
export const CART_SHIM = `
Object.defineProperty(window, "cart", { configurable: true,
  get() {
    const out = [];
    for (const k of Object.keys(localStorage)) {
      if (!/^mwia-cart:/.test(k)) continue;
      const c = JSON.parse(localStorage.getItem(k) || "{}");
      for (const e of Object.values(c.items || {})) if (!e.deleted && e.quantity > 0) out.push({ itemHrid: e.itemHrid, enhancementLevel: e.level, quantity: e.quantity, order: e.order });
    }
    return out.sort((a, b) => a.order - b.order).map(({ order, ...x }) => x);
  },
  set(v) {
    if (!Array.isArray(v) || v.length) return;
    const icon = document.querySelector(".mwia-cart-icon"), panel = document.querySelector(".mwia-cart-panel");
    if (!icon || !panel) return;
    if (panel.classList.contains("mwia-hidden")) icon.click();
    for (let i = 0; i < 2; i++) panel.querySelector('[data-cart="clear"]')?.click();
    panel.querySelector('[data-cart="close"]')?.click();
  } });
`;
