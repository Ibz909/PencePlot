import { createApp } from './app';

/** The Durable Object class, which Cloudflare finds by its exported name. */
export { DemoStore } from './store/demoStore';

/** The Worker's entry point: Cloudflare calls `fetch` for every request. */
export default createApp();
