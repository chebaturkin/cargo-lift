import { createLiftServer } from '../server/index.mjs';

const port = Number(process.env.PORT ?? 4392);
createLiftServer({ serverlessPreview: true }).listen(port, '127.0.0.1', () => console.log(`Лифт · http://127.0.0.1:${port}/`));
