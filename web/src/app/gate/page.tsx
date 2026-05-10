"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function GatePage() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(false);
    setLoading(true);

    try {
      const res = await fetch("/api/gate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });

      if (res.ok) {
        router.push("/");
        router.refresh();
      } else {
        setError(true);
        setPassword("");
      }
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        minHeight: "100dvh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        background: "linear-gradient(145deg, #0a0a0a 0%, #1a1a2e 50%, #0a0a0a 100%)",
        fontFamily: "'Inter', system-ui, sans-serif",
        padding: "24px",
      }}
    >
      {/* Ambient glow */}
      <div
        style={{
          position: "fixed",
          top: "30%",
          left: "50%",
          transform: "translate(-50%, -50%)",
          width: "400px",
          height: "400px",
          background: "radial-gradient(circle, rgba(99,102,241,0.08) 0%, transparent 70%)",
          pointerEvents: "none",
        }}
      />

      <form
        onSubmit={handleSubmit}
        style={{
          position: "relative",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: "32px",
          width: "100%",
          maxWidth: "340px",
        }}
      >
        {/* Brand */}
        <div style={{ textAlign: "center" }}>
          <div
            style={{
              width: "48px",
              height: "48px",
              borderRadius: "16px",
              background: "linear-gradient(135deg, #6366f1, #8b5cf6)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              margin: "0 auto 20px",
              boxShadow: "0 8px 32px rgba(99,102,241,0.3)",
            }}
          >
            <span
              className="material-symbols-outlined"
              style={{ color: "#fff", fontSize: "22px" }}
            >
              all_inclusive
            </span>
          </div>
          <h1
            style={{
              fontSize: "20px",
              fontWeight: 700,
              letterSpacing: "0.2em",
              color: "#f8f9fa",
              margin: 0,
            }}
          >
            SONDERA
          </h1>
          <p
            style={{
              fontSize: "11px",
              letterSpacing: "0.15em",
              color: "rgba(248,249,250,0.4)",
              marginTop: "6px",
              textTransform: "uppercase",
            }}
          >
            Özel Erişim
          </p>
        </div>

        {/* Password input */}
        <div style={{ width: "100%", position: "relative" }}>
          <input
            type="password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setError(false);
            }}
            placeholder="Şifre"
            autoFocus
            style={{
              width: "100%",
              height: "56px",
              borderRadius: "16px",
              border: error
                ? "1.5px solid rgba(239,68,68,0.6)"
                : "1.5px solid rgba(255,255,255,0.08)",
              background: "rgba(255,255,255,0.04)",
              backdropFilter: "blur(12px)",
              color: "#f8f9fa",
              fontSize: "15px",
              fontFamily: "'Inter', system-ui, sans-serif",
              padding: "0 20px",
              outline: "none",
              transition: "border-color 0.3s, box-shadow 0.3s",
              boxSizing: "border-box",
            }}
            onFocus={(e) => {
              if (!error) {
                e.currentTarget.style.borderColor = "rgba(99,102,241,0.5)";
                e.currentTarget.style.boxShadow =
                  "0 0 0 4px rgba(99,102,241,0.1)";
              }
            }}
            onBlur={(e) => {
              if (!error) {
                e.currentTarget.style.borderColor = "rgba(255,255,255,0.08)";
                e.currentTarget.style.boxShadow = "none";
              }
            }}
          />
          {error && (
            <p
              style={{
                fontSize: "12px",
                color: "#ef4444",
                marginTop: "8px",
                textAlign: "center",
              }}
            >
              Yanlış şifre. Tekrar deneyin.
            </p>
          )}
        </div>

        {/* Submit */}
        <button
          type="submit"
          disabled={loading || !password}
          style={{
            width: "100%",
            height: "52px",
            borderRadius: "14px",
            border: "none",
            background: loading
              ? "rgba(99,102,241,0.3)"
              : "linear-gradient(135deg, #6366f1, #8b5cf6)",
            color: "#fff",
            fontSize: "12px",
            fontWeight: 700,
            letterSpacing: "0.15em",
            textTransform: "uppercase",
            cursor: loading || !password ? "not-allowed" : "pointer",
            opacity: !password ? 0.4 : 1,
            transition: "opacity 0.3s, transform 0.15s, box-shadow 0.3s",
            boxShadow: "0 8px 24px rgba(99,102,241,0.2)",
            fontFamily: "'Inter', system-ui, sans-serif",
          }}
          onMouseDown={(e) => {
            if (!loading && password)
              (e.currentTarget as HTMLButtonElement).style.transform =
                "scale(0.97)";
          }}
          onMouseUp={(e) => {
            (e.currentTarget as HTMLButtonElement).style.transform =
              "scale(1)";
          }}
        >
          {loading ? "Doğrulanıyor..." : "Giriş"}
        </button>
      </form>
    </div>
  );
}
