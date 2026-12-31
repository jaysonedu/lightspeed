export const NEW_TAB_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>New Tab</title>
    <style>
      :root { color-scheme: dark; }
      html, body {
        margin: 0;
        height: 100%;
        background: #0f1419;
        color: #e8eef5;
        font-family: "Segoe UI", "Helvetica Neue", sans-serif;
      }
      main {
        min-height: 100%;
        display: grid;
        place-items: center;
        padding: 32px;
        background: radial-gradient(circle at top, rgba(77, 163, 255, 0.1), transparent 42%), #0f1419;
      }
      section { max-width: 440px; text-align: center; }
      h1 { margin: 0 0 8px; font-size: 28px; font-weight: 600; }
      p { margin: 0; color: #93a0b0; line-height: 1.5; }
    </style>
  </head>
  <body>
    <main>
      <section>
        <h1>Lightspeed</h1>
        <p>Enter an address or search the web from the toolbar. Each tab renders in its own page view.</p>
      </section>
    </main>
  </body>
</html>
`

export function newTabResponse(): Response {
  return new Response(NEW_TAB_HTML, {
    headers: {
      'content-type': 'text/html; charset=utf-8'
    }
  })
}
