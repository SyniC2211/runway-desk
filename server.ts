import { createApp } from './src/app.ts';

const port = Number(process.env.PORT ?? 7300);
// Loopback only: the board has no sign in, so other machines must not reach it.
createApp().listen(port, '127.0.0.1', () => console.log(`Runway Desk on http://localhost:${port}`));
