"use client";

/**
 * Last-resort boundary for root-layout failures. globals.css is not
 * guaranteed to be loaded here, so keep styling inline and dependency-free.
 */
export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body
        style={{
          fontFamily: "system-ui, sans-serif",
          display: "flex",
          minHeight: "100dvh",
          alignItems: "center",
          justifyContent: "center",
          margin: 0,
        }}
      >
        <div style={{ textAlign: "center", padding: "2rem" }}>
          <h1 style={{ fontSize: "1.25rem", fontWeight: 700, margin: "0 0 0.5rem" }}>bakaiti</h1>
          <p style={{ margin: "0 0 1rem" }}>Something went wrong. Please try again.</p>
          <button
            type="button"
            onClick={() => reset()}
            style={{
              borderRadius: "9999px",
              border: "1px solid currentColor",
              padding: "0.5rem 1.25rem",
              background: "transparent",
              cursor: "pointer",
              font: "inherit",
            }}
          >
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
