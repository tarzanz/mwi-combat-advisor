// The Labyrinth tab's folding sections: each shows one line of what is inside and opens on a
// tap; the explanations sit behind an ⓘ. Which ones are open is kept in this browser (a
// viewer's convenience), so a new render – a finished check, a Pi result – keeps them as they
// were. "*" opens everything (▾ Open all); "-key" is one closed again while everything is open.

const KEY = "mwia-laby-open";
let open = null;

function opened() {
    if (open) return open;
    try {
        const list = JSON.parse(localStorage.getItem(KEY) || "[]");
        open = new Set(Array.isArray(list) ? list : []);
    } catch {
        open = new Set();
    }
    return open;
}

function save() {
    try {
        localStorage.setItem(KEY, JSON.stringify([...opened()]));
    } catch {
        // kept for this page only
    }
}

export const isOpen = (key) => {
    const s = opened();
    return !s.has("-" + key) && (s.has("*") || s.has(key));
};
export const allOpen = () => opened().has("*");

export function setAllOpen(on) {
    open = new Set(on ? ["*"] : []);
    save();
}

function onToggle(event) {
    const key = event.target?.dataset?.labySec;
    if (!key || event.target.open === isOpen(key)) return;
    const s = opened();
    if (event.target.open) {
        s.delete("-" + key);
        if (!s.has("*")) s.add(key);
    } else {
        s.delete(key);
        if (s.has("*")) s.add("-" + key);
    }
    save();
}

let listening = false;
function listen() {
    if (listening || typeof document === "undefined") return;
    listening = true;
    document.addEventListener("toggle", onToggle, true); // toggle doesn't bubble
}

// A section: its title and, folded, a line of what is in it.
export function labySection(key, title, line, body) {
    listen();
    return `<details class="mwia-skill-sec mwia-laby-sec" data-laby-sec="${key}"${isOpen(key) ? " open" : ""}><summary><b>${title}</b>${line ? ` <span class="mwia-dim">· ${line}</span>` : ""}</summary>
      <div class="mwia-laby-sec-body">${body}</div></details>`;
}

// An explanation behind an ⓘ.
export function labyInfo(key, body, label = "How it works") {
    listen();
    const k = "i-" + key;
    return `<details class="mwia-laby-info" data-laby-sec="${k}"${isOpen(k) ? " open" : ""}><summary>ⓘ ${label}</summary><div class="mwia-dim">${body}</div></details>`;
}
