import { useState, useRef } from "react";
import "./index.css";

export default function App() {
  const [desc, setDesc] = useState("");
  const [shortUrl, setShortUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const inputRef = useRef(null);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setCopied(false);
    const url = e.target[0].value;
    if (!url) return;
    setLoading(true);
    try {
      const response = await fetch("http://localhost:8080/api/v1/shorten", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ originalUrl: url }),
      });
      if (!response.ok) {
        if (response.status === 400) {
          setError(
            "That doesn't look like a valid URL. Check it and try again.",
          );
        } else {
          setError("The service is down. Try again in a moment.");
        }
        setShortUrl("");
      } else {
        const res = await response.json();
        setShortUrl(res.shortUrl);
      }
    } catch {
      setError(
        "Couldn't reach the service. Check your connection and try again.",
      );
      setShortUrl("");
    } finally {
      setLoading(false);
    }
  }

  function handleCopy() {
    if (!shortUrl) return;
    navigator.clipboard.writeText(shortUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    });
  }

  const longLen = desc.length;
  const shortLen = shortUrl ? shortUrl.replace(/^https?:\/\//, "").length : 0;
  const maxBar = 46;
  const longPct = Math.min(100, (Math.min(longLen, maxBar) / maxBar) * 100);
  const shortPct = shortUrl ? Math.min(100, (shortLen / maxBar) * 100) : 0;

  return (
    <div className="wrap">
      <div className="card">
        <div className="eyebrow">link compression tool</div>
        <h1>
          Make it <span>short.</span>
        </h1>
        <p className="sub">
          Paste a long URL below and get back something small enough to say out
          loud.
        </p>

        <div className="panel">
          <form onSubmit={handleSubmit}>
            <div className="input-row">
              <input
                ref={inputRef}
                type="text"
                placeholder="https://example.com/a/very/long/path?that=goes&on=forever"
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
              />
              <button type="submit" disabled={loading}>
                {loading ? "Shortening…" : "Shorten"}
              </button>
            </div>

            {(longLen > 0 || shortUrl) && (
              <div className="bars">
                <div className="bar-row">
                  <span className="bar-label">Before</span>
                  <div className="bar-track">
                    <div
                      className="bar-fill long"
                      style={{ width: `${longPct}%` }}
                    />
                  </div>
                  <span className="bar-count">{longLen}</span>
                </div>
                <div className="bar-row">
                  <span className="bar-label">After</span>
                  <div className="bar-track">
                    <div
                      className="bar-fill short"
                      style={{ width: `${shortPct}%` }}
                    />
                  </div>
                  <span className="bar-count">{shortUrl ? shortLen : "–"}</span>
                </div>
              </div>
            )}
          </form>

          {error && <p className="error">{error}</p>}

          {shortUrl && (
            <div className="result">
              <p className="result-label">Your shortened link</p>
              <div className="result-row">
                <span className="result-url">{shortUrl}</span>
                <button type="button" className="copy-btn" onClick={handleCopy}>
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
