export function renderErrorPage(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>CAVENHURST — Service Interrupted</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <style>
      body {
        font: 15px/1.6 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        background: #031323;
        color: #f4f6f9;
        display: grid;
        place-items: center;
        min-height: 100vh;
        margin: 0;
        padding: 1.5rem;
      }
      .card {
        max-width: 28rem;
        width: 100%;
        text-align: center;
        padding: 2.25rem 1.75rem;
        border-radius: 1rem;
        background: #061a2e;
        border: 1px solid rgba(199, 209, 223, 0.18);
        box-shadow: 0 20px 44px -18px rgba(0, 0, 0, 0.7);
      }
      .brand {
        font-size: 0.72rem;
        font-weight: 700;
        letter-spacing: 0.24em;
        text-transform: uppercase;
        color: #c7d1df;
        margin-bottom: 1rem;
      }
      h1 {
        font-size: 1.35rem;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        margin: 0 0 0.6rem;
      }
      p {
        color: #9bb0c9;
        font-size: 0.875rem;
        margin: 0 0 1.5rem;
      }
      .actions {
        display: flex;
        gap: 0.65rem;
        justify-content: center;
        flex-wrap: wrap;
      }
      a, button {
        padding: 0.65rem 1.25rem;
        border-radius: 0.5rem;
        font-size: 0.75rem;
        font-weight: 700;
        letter-spacing: 0.12em;
        text-transform: uppercase;
        cursor: pointer;
        text-decoration: none;
        border: 1px solid transparent;
      }
      .primary {
        background: #f4f6f9;
        color: #031323;
      }
      .secondary {
        background: transparent;
        color: #f4f6f9;
        border-color: rgba(199, 209, 223, 0.25);
      }
    </style>
  </head>
  <body>
    <div class="card" role="alert">
      <div class="brand">CAVENHURST</div>
      <h1>Unable to load this page</h1>
      <p>We are experiencing a temporary service interruption. Please refresh or return to the storefront.</p>
      <div class="actions">
        <button class="primary" type="button" onclick="location.reload()">Try again</button>
        <a class="secondary" href="/">Go home</a>
      </div>
    </div>
  </body>
</html>`;
}
