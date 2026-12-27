"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { cities, type Constraints, type Profile, type Quote } from "../lib/types";

type Message = { role: "user" | "assistant"; content: string };
type Option = {
  id: string; name: string; restaurant_name: string; quantity: number; total: number; eta_minutes: number;
};
type Selection = { dish_id: string; quantity: number; constraints: Constraints; replace_cart?: boolean };
type Pending = { confirmation_id: string; second?: boolean };
type Preview = Quote & Pending & { requires_second_confirmation?: boolean };
type SearchResults = { options: Option[]; checks: Quote["checks"] };
type Order = { id: string; status: string; quote: Quote };
type Trace = { name: string; error?: boolean };
const starters = [
  { text: "Something spicy and veg under ₹300", preset: "spicy" },
  { text: "Find me a Jain lunch", preset: "jain" },
  { text: "What can get here in 30 minutes?", preset: "fast" },
] as const;
const labels: Record<string, string> = {
  search_restaurants: "Searching menus", get_menu: "Reading the menu", view_cart: "Checking the cart",
  add_to_cart: "Updating the cart", preview_order: "Preparing your preview", place_order: "Confirming the order",
  track_order: "Tracking delivery", cancel_order: "Cancelling the order",
};
const statusLabel = (value: string) => value.toLowerCase().replaceAll("_", " ").replace(/^./, (letter) => letter.toUpperCase());

export default function Home() {
  const [session, setSession] = useState<{ name: string } | null>();
  const [profile, setProfile] = useState<Profile | null>();
  const [settings, setSettings] = useState(false);
  const [signup, setSignup] = useState(true);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [streaming, setStreaming] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [cart, setCart] = useState<Quote>();
  const [preview, setPreview] = useState<Preview>();
  const [options, setOptions] = useState<SearchResults>();
  const [order, setOrder] = useState<Order>();
  const [trace, setTrace] = useState<Trace[]>([]);
  const [token, setToken] = useState("");
  const scroll = useRef<HTMLDivElement>(null);
  const busyRef = useRef(false);

  async function loadSession() {
    const response = await fetch("/api/auth/get-session");
    const result = await response.json();
    setSession(result?.user ?? null);
    if (result?.user) {
      const response = await fetch("/api/profile");
      const { profile } = await response.json();
      setProfile(profile);
      if (profile) {
        const existing = await fetch("/api/commerce/view_cart", { method: "POST", body: "{}" });
        if (existing.ok) setCart(await existing.json());
      }
    }
  }
  useEffect(() => { void loadSession().catch(() => { setSession(null); setError("Couldn’t load Twiggy. Refresh to try again."); }); }, []);
  useEffect(() => { scroll.current?.scrollTo({ top: scroll.current.scrollHeight, behavior: "smooth" }); }, [messages, streaming, options, busy]);

  async function authenticate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const fields = new FormData(event.currentTarget);
      const response = await fetch(`/api/auth/${signup ? "sign-up" : "sign-in"}/email`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(fields)),
      });
      if (!response.ok) throw new Error((await response.json()).message || "Couldn’t sign in.");
      await loadSession();
    } catch (issue) { setError(String((issue as Error).message)); }
    finally { setBusy(false); }
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const fields = new FormData(event.currentTarget);
      const city = String(fields.get("city")) as Profile["city"];
      const latitude = String(fields.get("lat")).trim();
      const longitude = String(fields.get("lng")).trim();
      if (Boolean(latitude) !== Boolean(longitude)) throw new Error("Enter both coordinates or leave both blank.");
      const response = await fetch("/api/profile", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          city, diet: fields.get("diet"), address: fields.get("address"), budget: Number(fields.get("budget")),
          allergens: String(fields.get("allergens")).split(",").map((value) => value.trim()).filter(Boolean),
          lat: latitude ? Number(latitude) : cities[city][0], lng: longitude ? Number(longitude) : cities[city][1],
        }),
      });
      if (!response.ok) throw new Error((await response.json()).message || "Couldn’t save the profile.");
      setSettings(false);
      setPreview(undefined);
      setOptions(undefined);
      await loadSession();
    } catch (issue) { setError((issue as Error).message); }
    finally { setBusy(false); }
  }

  async function send(content: string, selection?: Selection, quickSearch?: typeof starters[number]["preset"]) {
    content = content.trim();
    if (!content || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    setDraft("");
    if (!selection) setOptions(undefined);
    setTrace([]);
    setStreaming("");
    const next: Message[] = [...messages, { role: "user", content }];
    if (!/^(?:yes|confirm|place (?:it|the order)|go ahead|yeah|yep|haan|ha)\b/i.test(content)) setPreview(undefined);
    setMessages(next);
    let reply = "";
    try {
      const response = await fetch("/api/chat", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next.slice(-40), pending: preview && {
          confirmation_id: preview.confirmation_id, second: preview.second,
        }, selection, quick_search: quickSearch }),
      });
      if (!response.ok || !response.body) throw new Error("Genie couldn’t start that reply.");
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line) continue;
          const event = JSON.parse(line);
          if (event.type === "text") { reply += event.text; setStreaming(reply); }
          if (event.type === "error") setError(event.message);
          if (event.type === "clear_preview") setPreview(undefined);
          if (event.type !== "tool" || event.phase !== "result") continue;
          setTrace((current) => [...current, { name: event.name, error: event.error }]);
          if (event.error) continue;
          const data = event.data;
          if (event.name === "search_restaurants") setOptions(data);
          if (event.name === "add_to_cart") { setCart(data); setPreview(undefined); }
          if (event.name === "view_cart") setCart(data);
          if (event.name === "preview_order") { setPreview(data); setCart(data); }
          if (event.name === "place_order" && data.requires_second_confirmation) {
            setPreview((current) => current && { ...current, second: true });
          }
          if (event.name === "place_order" && data.order) {
            setOrder(data.order); setPreview(undefined); setCart(undefined);
          }
          if (event.name === "track_order" || event.name === "cancel_order") setOrder(data);
        }
      }
      if (reply) setMessages([...next, { role: "assistant", content: reply }]);
    } catch (issue) {
      setError((issue as Error).message || "Genie couldn’t finish that reply.");
      if (reply) setMessages([...next, { role: "assistant", content: reply }]);
    } finally {
      busyRef.current = false;
      setBusy(false);
      setStreaming("");
    }
  }

  async function refreshOrder() {
    if (!order) return;
    const response = await fetch("/api/commerce/track_order", { method: "POST", body: JSON.stringify({ order_id: order.id }) });
    if (response.ok) setOrder(await response.json());
    else setError("Couldn’t refresh tracking.");
  }
  async function signOut() {
    const response = await fetch("/api/auth/sign-out", { method: "POST", body: "{}", headers: { "Content-Type": "application/json" } });
    if (!response.ok) { setError("Couldn’t sign out."); return; }
    window.location.reload();
  }
  async function createToken() {
    const response = await fetch("/api/mcp-token", { method: "POST" });
    if (response.ok) setToken((await response.json()).token);
    else setError("Couldn’t create an MCP token.");
  }

  return (
    <main className="shell">
      <header className="header">
        <div className="brand"><span className="brand-icon" aria-hidden="true">✦</span><span>Twiggy <strong>Genie</strong></span></div>
        {session && <nav aria-label="Account">
          <button className="quiet" onClick={() => { setSettings(!settings); setToken(""); setError(""); }}>{settings ? "Back to chat" : "Profile"}</button>
          <button className="quiet" onClick={() => void signOut()}>Sign out</button>
        </nav>}
      </header>

      {session === undefined ? <p role="status" className="loading">Loading Twiggy…</p> : !session ? (
        <section className="entry">
          <div><p className="kicker">TWIGGY GENIE</p><h1>Dinner?<br />Let’s figure it out.</h1>
            <p className="intro">Tell Genie what you’re craving, when you need it, and what fits your budget.</p></div>
          <form key={signup ? "signup" : "signin"} className="form panel" onSubmit={authenticate}>
            <h2>{signup ? "Create your account" : "Welcome back"}</h2>
            {signup && <label>Name<input name="name" autoComplete="name" required /></label>}
            <label>Email<input name="email" type="email" autoComplete="email" required /></label>
            <label>Password<input name="password" type="password" minLength={8} autoComplete={signup ? "new-password" : "current-password"} required /></label>
            {error && <p role="alert" className="error">{error}</p>}
            <button className="primary" disabled={busy}>{signup ? "Get started" : "Sign in"}</button>
            <button type="button" className="quiet" onClick={() => { setSignup(!signup); setError(""); }}>{signup ? "Already have an account? Sign in" : "Create an account"}</button>
          </form>
        </section>
      ) : !profile || settings ? (
        <section className="entry">
          <div><h1>Your food preferences</h1><p className="intro">Genie uses these to check dishes and estimate delivery.</p></div>
          <form key="profile" className="form panel" onSubmit={save}>
            <label>Delivery address<input name="address" required minLength={3} defaultValue={profile?.address} /></label>
            <label>City<select name="city" defaultValue={profile?.city}>{Object.keys(cities).map((city) => <option key={city}>{city}</option>)}</select></label>
            <label>Diet<select name="diet" defaultValue={profile?.diet ?? "nonveg"}>
              <option value="nonveg">No dietary restriction</option><option value="veg">Vegetarian</option>
              <option value="jain">Jain</option><option value="eggetarian">Eggetarian</option>
            </select></label>
            <label>Allergens<input name="allergens" placeholder="e.g. peanut, gluten" defaultValue={profile?.allergens.join(", ")} /></label>
            <label>Default budget (₹)<input name="budget" type="number" min={1} max={100000} required defaultValue={profile?.budget ?? 500} /></label>
            <details><summary>Delivery coordinates</summary><p className="muted">Estimates use the city centre if you leave these blank.</p>
              <label>Latitude<input name="lat" type="number" step="any" min="-90" max="90" defaultValue={profile && profile.lat !== cities[profile.city][0] ? profile.lat : ""} /></label>
              <label>Longitude<input name="lng" type="number" step="any" min="-180" max="180" defaultValue={profile && profile.lng !== cities[profile.city][1] ? profile.lng : ""} /></label>
            </details>
            {error && <p role="alert" className="error">{error}</p>}
            <button className="primary" disabled={busy}>Save profile</button>
            {profile && <button type="button" className="quiet" onClick={() => void createToken()}>Get MCP token</button>}
            {token && <label>MCP bearer token · expires in 1 hour<input readOnly value={token} onFocus={(event) => event.currentTarget.select()} /></label>}
          </form>
        </section>
      ) : (
        <div className="workspace">
          <section className="chat" aria-label="Genie chat">
            <div className="timeline" ref={scroll} aria-live="polite">
              {!messages.length && <div className="welcome"><p className="kicker">DELIVERING IN {profile.city.toUpperCase()}</p>
                <h1>What are you<br />in the mood for?</h1>
                <p className="intro">Tell me what sounds good. I’ll find a pick and a couple of options that fit.</p>
                <div className="starters">{starters.map(({ text, preset }) => <button key={text} onClick={() => void send(text, undefined, preset)}>{text}</button>)}</div>
              </div>}
              {messages.map((message, index) => <p key={index} className={`message ${message.role}`}>{message.content}</p>)}
              {streaming && <p className="message assistant">{streaming}</p>}
              {busy && !streaming && <p className="muted" role="status">Genie is checking…</p>}
              {trace.length > 0 && <details className="trace"><summary>{trace.length} tool call{trace.length === 1 ? "" : "s"}</summary>
                <ul>{trace.map((item, index) => <li key={index}>{labels[item.name] ?? item.name}{item.error ? " · needs attention" : ""}</li>)}</ul>
              </details>}
              {options && options.options.length > 0 && <div className="options" aria-label="Meal options">
                {options.options.slice(0, 3).map((item, index) => (
                  <article className="option" key={item.id}>
                    <p className="option-label">{index === 0 ? "Genie’s pick" : item.eta_minutes < options.options[0].eta_minutes ? "Faster option" :
                      item.total < options.options[0].total ? "Lower total" : "Another option"}</p>
                    <h3>{item.name}</h3><p className="muted">{item.restaurant_name}</p>
                    <p>₹{item.total} · {item.eta_minutes} min</p>
                    <button disabled={busy || cart?.items.some((line) => line.dish_id === item.id)} className="quiet" onClick={() => void send(
                      cart?.items.length === 1 ? `Swap my cart to ${item.quantity} × ${item.name}` : `Add ${item.quantity} × ${item.name}`, {
                      dish_id: item.id, quantity: item.quantity, replace_cart: cart?.items.length === 1, constraints: {
                        allergens: options.checks.excluded_allergens, max_total: options.checks.max_total,
                        max_eta_minutes: options.checks.max_eta_minutes ?? undefined,
                        diet: options.checks.diets.find((diet) => diet !== profile.diet),
                      },
                    })}>{cart?.items.some((line) => line.dish_id === item.id) ? "In cart" :
                      cart?.items.length === 1 ? "Choose instead" : "Add to cart"}</button>
                  </article>
                ))}
              </div>}
              {error && <p role="alert" className="error">{error}</p>}
            </div>
            <form className="composer" onSubmit={(event) => { event.preventDefault(); void send(draft); }}>
              <label className="sr-only" htmlFor="chat">Message Genie</label>
              <input id="chat" placeholder="Ask Genie for a meal…" value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={6000} />
              <button className="primary" disabled={!draft.trim() || busy}>Send <span aria-hidden="true">↑</span></button>
            </form>
          </section>
          <aside className="side" aria-label="Cart and orders">
            <section className="panel cart">
              <div className="section-title"><h2>Your cart</h2><span>{cart?.items.reduce((total, item) => total + item.quantity, 0) ?? 0} items</span></div>
              {!cart?.items.length ? <p className="muted">Your picks will show up here.</p> : <>
                <p className="muted">{cart.restaurant_name}</p>
                <ul className="line-items">{cart.items.map((item) => <li key={item.dish_id}><span>{item.quantity} × {item.name}</span><strong>₹{item.line_total}</strong></li>)}</ul>
                <div className="total"><span>Total</span><strong>₹{cart.total}</strong></div>
                <div className="fit">
                  <h3>{cart.checks.matches ? "Why it fits" : "Needs a review"}</h3>
                  <p>Diet · {cart.checks.diets.map(statusLabel).join(", ")}</p>
                  {cart.checks.excluded_allergens.length > 0 && <p>Allergens checked · {cart.checks.excluded_allergens.map(statusLabel).join(", ")}</p>}
                  {cart.checks.matches && cart.checks.excluded_allergens.length > 0 && <p className="muted">None listed in the menu data.</p>}
                  <p>Budget · ₹{cart.total} of ₹{cart.checks.max_total}</p>
                  <p>Estimated delivery · {cart.eta_minutes} min{cart.checks.max_eta_minutes ? ` (limit ${cart.checks.max_eta_minutes} min)` : ""}</p>
                </div>
                {preview ? <button className="primary wide" disabled={busy} onClick={() => void send("Yes")}>
                  {preview.second ? `Confirm again · ₹${preview.total}` : `Place order · ₹${preview.total}`}
                </button> : <button className="quiet wide" disabled={busy} onClick={() => void send("Preview my current cart")}>Review checkout</button>}
              </>}
            </section>
            {order && <section className="panel cart">
              <div className="section-title"><h2>Your order</h2><span>{statusLabel(order.status)}</span></div>
              <p className="muted">{order.quote.restaurant_name} · ₹{order.quote.total}</p>
              <button className="quiet" onClick={() => void refreshOrder()}>Refresh tracking</button>
            </section>}
          </aside>
        </div>
      )}
    </main>
  );
}
