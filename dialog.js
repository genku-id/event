/* Dialog aplikasi: pengganti alert/confirm/prompt bawaan browser.
   Tampil di tengah, satu tema (hitam/abu/putih), antre satu per satu.
   API:
     appDialog.alert(pesan, opsi)            -> Promise<true>
     appDialog.confirm(pesan, opsi)          -> Promise<boolean>
     appDialog.prompt(pesan, nilai, opsi)    -> Promise<string|null>
   Opsi: { title, okText, cancelText } */
(function () {
  "use strict";
  if (window.appDialog) return;

  var CSS = `
    :host { all: initial; }
    :host([hidden]) { display: none !important; }
    .root {
      position: fixed;
      inset: 0;
      z-index: 2147483000;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      font-family: "Raleway", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      font-size: 13px;
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
      opacity: 0;
      transition: opacity .16s ease;
    }
    .root.open { opacity: 1; }
    .backdrop {
      position: absolute;
      inset: 0;
      background: rgba(0, 0, 0, .68);
      touch-action: none;
    }
    .card {
      position: relative;
      width: min(92vw, 360px);
      max-height: calc(100dvh - 40px);
      overflow-y: auto;
      overscroll-behavior: contain;
      background: #161616;
      color: #f4f4f4;
      border: 1px solid #2e2e2e;
      border-radius: 16px;
      padding: 20px 20px 16px;
      box-shadow: 0 24px 70px rgba(0, 0, 0, .65), inset 0 1px 0 rgba(255, 255, 255, .04);
      transform: translateY(6px) scale(.98);
      transition: transform .16s ease;
    }
    .root.open .card { transform: none; }
    .title {
      margin: 0 0 6px;
      font-size: 14px;
      font-weight: 800;
      line-height: 1.3;
      color: #ffffff;
      letter-spacing: .01em;
    }
    .title:empty { display: none; }
    .message {
      margin: 0;
      font-size: 13px;
      line-height: 1.55;
      color: #b9b9b9;
      white-space: pre-line;
      overflow-wrap: anywhere;
    }
    .input {
      display: block;
      width: 100%;
      margin-top: 14px;
      padding: 10px 12px;
      font: inherit;
      font-size: 13px;
      color: #ffffff;
      background: #0f0f0f;
      border: 1px solid #333333;
      border-radius: 10px;
      outline: none;
    }
    .input:focus {
      border-color: #7a7a7a;
      box-shadow: 0 0 0 3px rgba(255, 255, 255, .06);
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      margin-top: 18px;
    }
    .btn {
      min-height: 38px;
      padding: 0 16px;
      font: inherit;
      font-size: 12.5px;
      font-weight: 700;
      letter-spacing: .01em;
      border-radius: 10px;
      border: 1px solid transparent;
      cursor: pointer;
      transition: background .14s ease, border-color .14s ease, color .14s ease;
    }
    .btn:focus-visible { outline: 2px solid #8a8a8a; outline-offset: 2px; }
    .btn-secondary {
      background: #232323;
      color: #e4e4e4;
      border-color: #343434;
    }
    .btn-secondary:hover { background: #2c2c2c; }
    .btn-primary {
      background: #f2f2f2;
      color: #101010;
      border-color: #f2f2f2;
    }
    .btn-primary:hover { background: #ffffff; }
    @media (prefers-reduced-motion: reduce) {
      .root, .card { transition: none; }
    }
  `;

  var HTML = `
    <div class="root">
      <div class="backdrop" data-backdrop></div>
      <div class="card" role="dialog" aria-modal="true" aria-labelledby="dlg-title" aria-describedby="dlg-message">
        <h2 class="title" id="dlg-title"></h2>
        <p class="message" id="dlg-message"></p>
        <input class="input" type="text" autocomplete="off" spellcheck="false" />
        <div class="actions">
          <button type="button" class="btn btn-secondary" data-cancel></button>
          <button type="button" class="btn btn-primary" data-ok></button>
        </div>
      </div>
    </div>
  `;

  var host = document.createElement("div");
  host.id = "app-dialog-root";
  host.setAttribute("hidden", "");
  var shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = "<style>" + CSS + "</style>" + HTML;

  function mount() {
    if (!host.isConnected) document.body.appendChild(host);
  }

  var rootEl = shadow.querySelector(".root");
  var titleEl = shadow.getElementById("dlg-title");
  var msgEl = shadow.getElementById("dlg-message");
  var inputEl = shadow.querySelector(".input");
  var okBtn = shadow.querySelector("[data-ok]");
  var cancelBtn = shadow.querySelector("[data-cancel]");
  var backdropEl = shadow.querySelector("[data-backdrop]");

  var queue = [];
  var current = null;
  var busy = false;
  var lastFocus = null;

  function focusable() {
    return Array.prototype.slice
      .call(shadow.querySelectorAll("button, input"))
      .filter(function (el) {
        return !el.disabled && el.getClientRects().length > 0;
      });
  }

  function cancelValue() {
    if (!current) return null;
    return current.opts.type === "confirm" ? false : current.opts.type === "alert" ? true : null;
  }

  function finish(result) {
    if (!current) return;
    var job = current;
    current = null;
    rootEl.classList.remove("open");
    setTimeout(function () {
      host.setAttribute("hidden", "");
      busy = false;
      job.resolve(result);
      try {
        if (lastFocus && typeof lastFocus.focus === "function") lastFocus.focus();
      } catch (e) { /* abaikan */ }
      pump();
    }, 140);
  }

  function pump() {
    if (busy) return;
    var job = queue.shift();
    if (!job) {
      host.setAttribute("hidden", "");
      return;
    }
    busy = true;
    current = job;
    mount();
    lastFocus = document.activeElement;

    var opts = job.opts;
    var type = opts.type;
    titleEl.textContent = opts.title || (type === "confirm" ? "Konfirmasi" : type === "prompt" ? "Input" : "Informasi");
    msgEl.textContent = opts.message == null ? "" : String(opts.message);
    inputEl.style.display = type === "prompt" ? "block" : "none";
    inputEl.value = type === "prompt" ? (opts.value == null ? "" : String(opts.value)) : "";
    cancelBtn.style.display = type === "alert" ? "none" : "";
    cancelBtn.textContent = opts.cancelText || "Batal";
    okBtn.textContent = opts.okText || (type === "prompt" ? "Simpan" : "OK");

    host.removeAttribute("hidden");
    requestAnimationFrame(function () { rootEl.classList.add("open"); });
    setTimeout(function () {
      if (type === "prompt") {
        inputEl.focus();
        inputEl.select();
      } else {
        okBtn.focus();
      }
    }, 40);
  }

  function enqueue(opts) {
    return new Promise(function (resolve) {
      queue.push({ opts: opts, resolve: resolve });
      pump();
    });
  }

  okBtn.addEventListener("click", function () {
    if (!current) return;
    finish(current.opts.type === "prompt" ? inputEl.value : true);
  });

  cancelBtn.addEventListener("click", function () {
    finish(cancelValue());
  });

  backdropEl.addEventListener("click", function () {
    finish(cancelValue());
  });

  inputEl.addEventListener("keydown", function (event) {
    if (event.key === "Enter") {
      event.preventDefault();
      finish(inputEl.value);
    }
  });

  shadow.addEventListener("keydown", function (event) {
    if (!current) return;
    if (event.key === "Escape") {
      event.preventDefault();
      finish(cancelValue());
      return;
    }
    if (event.key === "Enter" && current.opts.type !== "prompt") {
      event.preventDefault();
      finish(true);
      return;
    }
    if (event.key === "Tab") {
      var list = focusable();
      if (!list.length) return;
      var first = list[0];
      var last = list[list.length - 1];
      var active = shadow.activeElement;
      if (event.shiftKey && (active === first || !active)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });

  // Cadangan: kalau fokus keluar dari dialog (mis. di mobile), Escape/Enter
  // tetap menutup dialog dan tidak memicu handler halaman di belakangnya.
  document.addEventListener("keydown", function (event) {
    if (!current) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      finish(cancelValue());
    } else if (event.key === "Enter" && current.opts.type !== "prompt") {
      event.preventDefault();
      event.stopPropagation();
      finish(true);
    }
  }, true);

  function merge(base, extra) {
    if (!extra) return base;
    Object.keys(extra).forEach(function (key) { base[key] = extra[key]; });
    return base;
  }

  window.appDialog = {
    alert: function (message, options) {
      return enqueue(merge({ type: "alert", message: message }, options)).then(function () { return true; });
    },
    confirm: function (message, options) {
      return enqueue(merge({ type: "confirm", message: message }, options));
    },
    prompt: function (message, value, options) {
      return enqueue(merge({ type: "prompt", message: message, value: value }, options));
    }
  };
})();
