/* Broadside sign-up widget. No dependencies, about 4 KB.

   Embed on any site:
     <div id="broadside-signup"></div>
     <script src="https://newsletter.example.com/widget/newsletter-signup.js"
             data-source="blog-footer"
             data-title="Get the weekly email"
             data-description="One short email every Friday."
             data-button="Subscribe"
             data-color="#111827"
             data-tags="blog"></script>

   Every data-* attribute is optional. The form posts to /api/newsletter/subscribe on the
   origin the script was loaded from. Several widgets on one page: give each its own
   data-target="element-id".
*/
(function () {
  "use strict"
  var script = document.currentScript || (function () {
    var ss = document.getElementsByTagName("script")
    return ss[ss.length - 1]
  })()
  function attr(name, fallback) {
    var v = script && script.getAttribute("data-" + name)
    return v == null || v === "" ? fallback : v
  }
  var targetId = attr("target", "broadside-signup")
  var source = attr("source", "widget")
  var color = /^#[0-9a-f]{3,8}$/i.test(attr("color", "")) ? attr("color") : "#111827"
  var origin = ""
  try { origin = new URL(script.src).origin } catch (e) {}

  function elt(tag, attrs, children) {
    var n = document.createElement(tag)
    for (var k in attrs || {}) {
      if (k === "style") for (var s in attrs.style) n.style[s] = attrs.style[s]
      else if (k.indexOf("on") === 0) n[k] = attrs[k]
      else n.setAttribute(k, attrs[k])
    }
    ;(children || []).forEach(function (c) {
      if (c) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c)
    })
    return n
  }
  function setStyle(node, style) { node.removeAttribute("style"); for (var k in style) node.style[k] = style[k] }

  var S = {
    box: { fontFamily: "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif", background: "#fff",
      border: "1px solid #e5e7eb", borderRadius: "12px", padding: "20px", maxWidth: "440px", color: "#111827", position: "relative" },
    h: { fontSize: "18px", fontWeight: "700", margin: "0 0 4px 0", color: color },
    p: { color: "#6b7280", fontSize: "14px", margin: "0 0 14px 0", lineHeight: "1.5" },
    input: { display: "block", width: "100%", boxSizing: "border-box", padding: "10px 12px", margin: "0 0 8px 0",
      border: "1px solid #d1d5db", borderRadius: "8px", fontSize: "14px", background: "#fff", color: "#111827" },
    btn: { display: "block", width: "100%", padding: "11px", background: color, color: "#fff", border: "0",
      borderRadius: "8px", fontWeight: "600", cursor: "pointer", fontSize: "14px" },
    ok: { color: "#15803d", fontSize: "13px", marginTop: "10px" },
    err: { color: "#b91c1c", fontSize: "13px", marginTop: "10px" },
    note: { color: "#9ca3af", fontSize: "12px", marginTop: "10px" },
  }

  function render(host) {
    var label = attr("button", "Subscribe")
    var name = elt("input", { type: "text", placeholder: "First name", autocomplete: "given-name", "aria-label": "First name", style: S.input })
    var email = elt("input", { type: "email", placeholder: "you@example.com", autocomplete: "email", required: "required", "aria-label": "Email address", style: S.input })
    var honeypot = elt("input", { type: "text", name: "_gotcha", tabindex: "-1", autocomplete: "off", "aria-hidden": "true",
      style: { position: "absolute", left: "-9999px", width: "1px", height: "1px" } })
    var btn = elt("button", { type: "submit", style: S.btn }, [label])
    var msg = elt("div", { role: "status", "aria-live": "polite" })
    if (attr("name", "true") === "false") name = null

    function done(text, style) { btn.disabled = false; btn.textContent = label; msg.textContent = text; setStyle(msg, style) }

    var form = elt("form", {
      novalidate: "novalidate",
      style: S.box,
      onsubmit: function (e) {
        e.preventDefault()
        msg.textContent = ""
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) return done("Please enter a valid email address.", S.err)
        if (typeof fetch !== "function") return done("Your browser cannot sign up here. Please use a newer browser.", S.err)
        btn.disabled = true
        btn.textContent = "Subscribing..."
        fetch(origin + "/api/newsletter/subscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "omit",
          body: JSON.stringify({ email: email.value, name: name ? name.value : "", source: source, tags: attr("tags", ""), _gotcha: honeypot.value }),
        })
          .then(function (r) { return r.json().catch(function () { return { ok: r.ok } }) })
          .then(function (json) {
            if (json.error) return done(json.error, S.err)
            done(json.confirm ? "Almost there: check your inbox to confirm." : attr("success", "You are subscribed. Thank you!"), S.ok)
            email.value = ""
            if (name) name.value = ""
          })
          .catch(function () { done("Something went wrong. Please try again.", S.err) })
      },
    }, [
      elt("h3", { style: S.h }, [attr("title", "Subscribe to the newsletter")]),
      attr("description", "") ? elt("p", { style: S.p }, [attr("description")]) : null,
      name, email, honeypot, btn, msg,
      elt("div", { style: S.note }, [attr("note", "No spam. Unsubscribe at any time.")]),
    ])
    host.innerHTML = ""
    host.appendChild(form)
  }

  function ready() {
    var host = document.getElementById(targetId)
    if (!host) {
      host = elt("div", { id: targetId })
      ;(script.parentNode || document.body).insertBefore(host, script)
    }
    render(host)
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ready)
  else ready()
})()
