import { createApp } from './src/app.ts';

const port = Number(process.env.PORT ?? 7300);
createApp().listen(port, () => console.log(`Runway Desk on http://localhost:${port}`));
